-- App ménage (QR code) : seule une personne de l'équipe qui travaille aujourd'hui peut commencer,
-- terminer ou photographier une chambre (anti-triche). Le prénom n'est plus libre : il est choisi
-- dans la liste de l'équipe du jour, et vérifié côté serveur.
-- Riad sans aucun employé enregistré dans Équipe & RH : ancien fonctionnement (prénom libre).

-- Nom affiché dans l'app ménage : « Prénom N. »
create or replace function private.staff_label(s public.staff)
returns text language sql immutable set search_path = public
as $$ select trim(coalesce(nullif(s.first_name, ''), s.full_name) || coalesce(' ' || left(nullif(s.last_name, ''), 1) || '.', '')) $$;

-- L'employé travaille-t-il ce jour-là ? (actif, embauché, pas en congé, pas en repos, changements ponctuels inclus)
create or replace function private.staff_works_on(s public.staff, d date)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare o public.staff_shift_overrides;
begin
  if not s.active or s.hired_on > d then return false; end if;
  if exists (select 1 from staff_leaves l where l.staff_id = s.id and d between l.start_date and l.end_date) then return false; end if;
  select * into o from staff_shift_overrides where staff_id = s.id and date = d;
  if found then return not o.off; end if;
  return extract(dow from d)::int <> s.rest_day;
end $$;

-- Équipe du jour d'un riad (null = aucun employé enregistré : prénom libre)
create or replace function private.hk_team_today(p_property uuid)
returns text[] language sql stable security definer set search_path = public
as $$
  select case when not exists (select 1 from staff where property_id = p_property and active) then null
    else coalesce((select array_agg(private.staff_label(s) order by private.staff_label(s))
                   from staff s where s.property_id = p_property and private.staff_works_on(s, private.hk_today())), '{}') end
$$;

-- Vérifie le prénom choisi et renvoie le nom à enregistrer
create or replace function private.hk_cleaner(p_property uuid, p_name text)
returns text language plpgsql stable security definer set search_path = public
as $$
declare v_team text[] := private.hk_team_today(p_property); v_name text := private.hk_clean_name(p_name);
begin
  if v_team is null then return v_name; end if;
  if not (v_name = any (v_team)) then
    raise exception 'not on duty today' using hint = 'hk_not_on_duty';
  end if;
  return v_name;
end $$;

revoke execute on function private.staff_label(public.staff) from public, anon, authenticated;
revoke execute on function private.staff_works_on(public.staff, date) from public, anon, authenticated;
revoke execute on function private.hk_team_today(uuid) from public, anon, authenticated;
revoke execute on function private.hk_cleaner(uuid, text) from public, anon, authenticated;

-- Tableau de l'app : + équipe du jour
create or replace function public.hk_board(p_token text)
returns json language plpgsql stable security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v_today date := private.hk_today();
begin
  if v_property is null then return null; end if;
  return (
    select json_build_object(
      'property_id', p.id,
      'property', p.name,
      'date', v_today,
      'has_pin', l.supervisor_pin_hash is not null,
      'team', private.hk_team_today(p.id),
      'rooms', coalesce((
        select json_agg(json_build_object(
          'id', r.id,
          'name', r.name,
          'status', coalesce(c.status, 'clean'),
          'departure', exists (select 1 from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_out = v_today),
          'arrival', exists (select 1 from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_in = v_today),
          'stayover', exists (select 1 from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_in < v_today and x.check_out > v_today),
          'task', (select json_build_object(
                     'cleaner', t.cleaner_name, 'started_at', t.started_at, 'finished_at', t.finished_at,
                     'supervisor', t.supervisor_name, 'inspected_at', t.inspected_at, 'result', t.result, 'note', t.supervisor_note,
                     'clean_photos', (select count(*) from hk_photos ph where ph.task_id = t.id and ph.kind = 'clean'),
                     'issues', (select count(*) from hk_photos ph where ph.task_id = t.id and ph.kind = 'issue'))
                   from hk_tasks t where t.room_id = r.id and t.task_date = v_today)
        ) order by r.position, r.name)
        from rooms r left join room_cleaning c on c.room_id = r.id
        where r.property_id = p.id), '[]'::json)
    )
    from properties p join housekeeping_links l on l.property_id = p.id
    where p.id = v_property
  );
end $$;

create or replace function public.hk_start(p_token text, p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks; v_name text;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  v_name := private.hk_cleaner(v_property, p_name);
  v := private.hk_task(v_property, p_room);
  update hk_tasks set cleaner_name = v_name,
                      started_at = coalesce(case when result = 'rejected' then null else started_at end, now()),
                      finished_at = null, result = case when result = 'rejected' then null else result end
  where id = v.id;
  perform private.hk_set_status(p_room, 'in_progress');
end $$;

create or replace function public.hk_finish(p_token text, p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks; v_name text;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  v_name := private.hk_cleaner(v_property, p_name);
  v := private.hk_task(v_property, p_room);
  update hk_tasks set finished_at = now(),
                      started_at = coalesce(started_at, now()),
                      cleaner_name = coalesce(cleaner_name, v_name)
  where id = v.id;
  perform private.hk_set_status(p_room, 'clean');
end $$;

create or replace function public.hk_add_photo(p_token text, p_room uuid, p_path text, p_kind public.hk_photo_kind, p_category text, p_note text, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks; v_name text;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  if p_path not like v_property::text || '/' || p_token || '/%' then raise exception 'invalid path'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'hk-photos' and name = p_path) then
    raise exception 'photo not uploaded';
  end if;
  v_name := private.hk_cleaner(v_property, p_name);
  v := private.hk_task(v_property, p_room);
  insert into hk_photos (task_id, property_id, kind, category, note, path, author_name)
  values (v.id, v_property, p_kind, case when p_kind = 'issue' then coalesce(p_category, 'other') end,
          nullif(trim(coalesce(p_note, '')), ''), p_path, v_name);
end $$;
