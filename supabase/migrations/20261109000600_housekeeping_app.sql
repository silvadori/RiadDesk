-- Web app Ménage : lien secret (QR code) sans compte, suivi des tâches, photos, validation par un responsable (PIN)

-- ---------------------------------------------------------------------------
-- Lien secret par riad + PIN du responsable
-- ---------------------------------------------------------------------------
create table public.housekeeping_links (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  active boolean not null default true,
  supervisor_pin_hash text,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.housekeeping_links enable row level security;
-- lecture par le propriétaire (sans le hash : on ne le sélectionne jamais côté app)
create policy "owners read hk link" on public.housekeeping_links
  for select using (private.is_owner(property_id));

-- ---------------------------------------------------------------------------
-- Tâches de ménage (une par chambre et par jour) et photos
-- ---------------------------------------------------------------------------
create type public.hk_result as enum ('approved', 'rejected');

create table public.hk_tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  task_date date not null,
  cleaner_name text,
  started_at timestamptz,
  finished_at timestamptz,
  supervisor_name text,
  inspected_at timestamptz,
  result public.hk_result,
  supervisor_note text,
  created_at timestamptz not null default now(),
  unique (room_id, task_date)
);
create index hk_tasks_property_date on public.hk_tasks (property_id, task_date);
alter table public.hk_tasks enable row level security;
create policy "members read hk tasks" on public.hk_tasks
  for select using (private.is_member(property_id));

create type public.hk_photo_kind as enum ('clean', 'issue');

create table public.hk_photos (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.hk_tasks(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  kind public.hk_photo_kind not null,
  category text check (category is null or category in ('leak', 'broken', 'missing', 'stain', 'electric', 'other')),
  note text check (note is null or length(note) <= 500),
  path text not null,
  author_name text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index hk_photos_task on public.hk_photos (task_id);
alter table public.hk_photos enable row level security;
create policy "members read hk photos" on public.hk_photos
  for select using (private.is_member(property_id));
create policy "members resolve hk photos" on public.hk_photos
  for update using (private.is_member(property_id)) with check (private.is_member(property_id));

-- Photos : bucket privé. Chemin = <property_id>/<token>/<fichier>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hk-photos', 'hk-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- vérification du dossier via une fonction (la table des liens n'est pas lisible par les visiteurs)
create or replace function private.hk_valid_folder(p_property text, p_token text)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from housekeeping_links where active and property_id::text = p_property and token = p_token) $$;
revoke execute on function private.hk_valid_folder(text, text) from public;
grant execute on function private.hk_valid_folder(text, text) to anon, authenticated;

create policy "hk link uploads photos" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'hk-photos'
    and private.hk_valid_folder((storage.foldername(name))[1], (storage.foldername(name))[2])
  );
create policy "members read hk photos files" on storage.objects
  for select to authenticated
  using (bucket_id = 'hk-photos' and private.is_member(((storage.foldername(name))[1])::uuid));

-- ---------------------------------------------------------------------------
-- Fonctions internes
-- ---------------------------------------------------------------------------
create or replace function private.hk_today()
returns date language sql stable as $$ select (now() at time zone 'Africa/Casablanca')::date $$;

create or replace function private.hk_property(p_token text)
returns uuid language sql stable security definer set search_path = public
as $$ select property_id from housekeeping_links where token = p_token and active $$;

create or replace function private.hk_set_status(p_room uuid, p_status public.clean_status)
returns void language sql security definer set search_path = public
as $$
  insert into room_cleaning (room_id, status, updated_at) values (p_room, p_status, now())
  on conflict (room_id) do update set status = excluded.status, updated_at = now();
$$;

create or replace function private.hk_task(p_property uuid, p_room uuid)
returns public.hk_tasks language plpgsql security definer set search_path = public
as $$
declare v public.hk_tasks;
begin
  if not exists (select 1 from rooms where id = p_room and property_id = p_property) then
    raise exception 'room not found';
  end if;
  insert into hk_tasks (property_id, room_id, task_date) values (p_property, p_room, private.hk_today())
  on conflict (room_id, task_date) do nothing;
  select * into v from hk_tasks where room_id = p_room and task_date = private.hk_today();
  return v;
end $$;

create or replace function private.hk_clean_name(p text)
returns text language plpgsql immutable as $$
begin
  p := trim(coalesce(p, ''));
  if length(p) < 2 or length(p) > 60 then raise exception 'invalid name'; end if;
  return p;
end $$;

-- ---------------------------------------------------------------------------
-- Fonctions publiques (appelées par la web app avec le jeton)
-- ---------------------------------------------------------------------------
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
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  v := private.hk_task(v_property, p_room);
  update hk_tasks set cleaner_name = private.hk_clean_name(p_name),
                      started_at = coalesce(case when result = 'rejected' then null else started_at end, now()),
                      finished_at = null, result = case when result = 'rejected' then null else result end
  where id = v.id;
  perform private.hk_set_status(p_room, 'in_progress');
end $$;

create or replace function public.hk_add_photo(p_token text, p_room uuid, p_path text, p_kind public.hk_photo_kind,
                                               p_category text, p_note text, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  if p_path not like v_property::text || '/' || p_token || '/%' then raise exception 'invalid path'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'hk-photos' and name = p_path) then
    raise exception 'photo not uploaded';
  end if;
  v := private.hk_task(v_property, p_room);
  insert into hk_photos (task_id, property_id, kind, category, note, path, author_name)
  values (v.id, v_property, p_kind, case when p_kind = 'issue' then coalesce(p_category, 'other') end,
          nullif(trim(coalesce(p_note, '')), ''), p_path, private.hk_clean_name(p_name));
end $$;

create or replace function public.hk_finish(p_token text, p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  v := private.hk_task(v_property, p_room);
  update hk_tasks set finished_at = now(),
                      started_at = coalesce(started_at, now()),
                      cleaner_name = coalesce(cleaner_name, private.hk_clean_name(p_name))
  where id = v.id;
  perform private.hk_set_status(p_room, 'clean');
end $$;

create or replace function public.hk_inspect(p_token text, p_room uuid, p_supervisor text, p_pin text, p_ok boolean, p_note text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_property uuid := private.hk_property(p_token);
  l public.housekeeping_links;
  v public.hk_tasks;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  select * into l from housekeeping_links where property_id = v_property for update;
  if l.supervisor_pin_hash is null then raise exception 'no supervisor pin'; end if;
  if l.locked_until is not null and l.locked_until > now() then raise exception 'locked'; end if;
  if crypt(coalesce(p_pin, ''), l.supervisor_pin_hash) <> l.supervisor_pin_hash then
    -- 5 erreurs => blocage 15 minutes
    update housekeeping_links
      set failed_attempts = failed_attempts + 1,
          locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' end
      where property_id = v_property;
    return; -- l'appelant relit le tableau : rien n'a changé
  end if;
  update housekeeping_links set failed_attempts = 0, locked_until = null where property_id = v_property;

  v := private.hk_task(v_property, p_room);
  if v.finished_at is null then raise exception 'not finished'; end if;
  update hk_tasks set supervisor_name = private.hk_clean_name(p_supervisor), inspected_at = now(),
                      result = case when p_ok then 'approved'::hk_result else 'rejected'::hk_result end,
                      supervisor_note = nullif(trim(coalesce(p_note, '')), '')
  where id = v.id;
  perform private.hk_set_status(p_room, case when p_ok then 'inspected'::clean_status else 'dirty'::clean_status end);
end $$;

-- Vérification du PIN côté app (pour afficher une erreur claire)
create or replace function public.hk_check_pin(p_token text, p_pin text)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare l public.housekeeping_links;
begin
  select * into l from housekeeping_links where token = p_token and active;
  if l is null then return 'invalid'; end if;
  if l.supervisor_pin_hash is null then return 'no_pin'; end if;
  if l.locked_until is not null and l.locked_until > now() then return 'locked'; end if;
  if crypt(coalesce(p_pin, ''), l.supervisor_pin_hash) = l.supervisor_pin_hash then
    update housekeeping_links set failed_attempts = 0, locked_until = null where property_id = l.property_id;
    return 'ok';
  end if;
  update housekeeping_links
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' end
    where property_id = l.property_id;
  return 'wrong';
end $$;

-- ---------------------------------------------------------------------------
-- Fonctions propriétaire : créer / régénérer le lien, définir le PIN
-- ---------------------------------------------------------------------------
create or replace function public.hk_link(p_property uuid, p_regenerate boolean default false)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_token text;
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  insert into housekeeping_links (property_id) values (p_property) on conflict (property_id) do nothing;
  if p_regenerate then
    update housekeeping_links set token = encode(gen_random_bytes(18), 'hex') where property_id = p_property;
  end if;
  select token into v_token from housekeeping_links where property_id = p_property;
  return v_token;
end $$;

create or replace function public.hk_set_pin(p_property uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if p_pin !~ '^\d{4,8}$' then raise exception 'pin must be 4 to 8 digits'; end if;
  insert into housekeeping_links (property_id) values (p_property) on conflict (property_id) do nothing;
  update housekeeping_links set supervisor_pin_hash = crypt(p_pin, gen_salt('bf')), failed_attempts = 0, locked_until = null
  where property_id = p_property;
end $$;

-- Droits
revoke execute on function private.hk_today() from public;
revoke execute on function private.hk_property(text) from public, anon, authenticated;
revoke execute on function private.hk_set_status(uuid, public.clean_status) from public, anon, authenticated;
revoke execute on function private.hk_task(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.hk_clean_name(text) from public, anon, authenticated;

revoke execute on function public.hk_board(text) from public;
revoke execute on function public.hk_start(text, uuid, text) from public;
revoke execute on function public.hk_add_photo(text, uuid, text, public.hk_photo_kind, text, text, text) from public;
revoke execute on function public.hk_finish(text, uuid, text) from public;
revoke execute on function public.hk_inspect(text, uuid, text, text, boolean, text) from public;
revoke execute on function public.hk_check_pin(text, text) from public;
grant execute on function public.hk_board(text) to anon, authenticated;
grant execute on function public.hk_start(text, uuid, text) to anon, authenticated;
grant execute on function public.hk_add_photo(text, uuid, text, public.hk_photo_kind, text, text, text) to anon, authenticated;
grant execute on function public.hk_finish(text, uuid, text) to anon, authenticated;
grant execute on function public.hk_inspect(text, uuid, text, text, boolean, text) to anon, authenticated;
grant execute on function public.hk_check_pin(text, text) to anon, authenticated;

revoke execute on function public.hk_link(uuid, boolean) from public, anon;
revoke execute on function public.hk_set_pin(uuid, text) from public, anon;
grant execute on function public.hk_link(uuid, boolean) to authenticated;
grant execute on function public.hk_set_pin(uuid, text) to authenticated;
