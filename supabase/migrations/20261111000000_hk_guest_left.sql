-- Ménage synchronisé avec les arrivées et départs :
-- une chambre en départ n'est libre (et donc faisable) qu'une fois le client parti.

alter table public.reservations add column if not exists checked_out_at timestamptz;

-- Tableau de l'app ménage : on ajoute "client parti" et le nombre de personnes attendues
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
          'guest_left', not exists (select 1 from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_out = v_today and x.checked_out_at is null),
          'arrival', exists (select 1 from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_in = v_today),
          'arrival_guests', (select sum(x.guests) from reservations x where x.room_id = r.id and x.status in ('confirmed','pending') and x.check_in = v_today),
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

-- La femme de chambre constate que le client est parti
create or replace function public.hk_guest_left(p_token text, p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token);
begin
  if v_property is null then raise exception 'invalid link'; end if;
  perform private.hk_cleaner(v_property, p_name);
  update reservations set checked_out_at = now()
  where property_id = v_property and room_id = p_room
    and status in ('confirmed','pending') and check_out = private.hk_today() and checked_out_at is null;
end $$;

-- Commencer le ménage d'une chambre en départ vaut constat de départ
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
  update reservations set checked_out_at = now()
  where property_id = v_property and room_id = p_room
    and status in ('confirmed','pending') and check_out = private.hk_today() and checked_out_at is null;
  perform private.hk_set_status(p_room, 'in_progress');
end $$;

revoke execute on function public.hk_guest_left(text, uuid, text) from public;
grant execute on function public.hk_guest_left(text, uuid, text) to anon, authenticated;
