-- Riadivo : enregistrement en ligne (le voyageur remplit sa fiche de police avant l'arrivée)
-- Lien privé par réservation (jeton), photos de pièces d'identité dans un bucket privé,
-- suppression automatique des photos après le séjour.

-- ---------------------------------------------------------------------------
-- Jeton d'enregistrement par réservation + champs de vérification
-- ---------------------------------------------------------------------------
alter table public.reservations
  add column checkin_token uuid not null default gen_random_uuid() unique;

alter table public.reservation_guests
  add column photo_path text,
  add column verified boolean not null default false,
  add column submitted_at timestamptz;

-- ---------------------------------------------------------------------------
-- Bucket privé des photos de pièces d'identité
-- Chemin : <checkin_token>/<fichier>. Le voyageur (anon) peut déposer une photo
-- uniquement dans le dossier de son propre jeton, pendant la fenêtre du séjour.
-- L'équipe du riad lit et supprime via l'appartenance au riad de la réservation.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guest-ids', 'guest-ids', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "guest uploads own id photo" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'guest-ids'
    and exists (
      select 1 from public.reservations r
      where r.checkin_token = ((storage.foldername(name))[1])::uuid
        and r.status <> 'cancelled'
        and r.check_out >= current_date - 1
    )
  );

create policy "members read guest id photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'guest-ids'
    and exists (
      select 1 from public.reservations r
      where r.checkin_token = ((storage.foldername(name))[1])::uuid
        and private.is_member(r.property_id)
    )
  );

create policy "members update guest id photos" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'guest-ids'
    and exists (
      select 1 from public.reservations r
      where r.checkin_token = ((storage.foldername(name))[1])::uuid
        and private.is_member(r.property_id)
    )
  )
  with check (
    bucket_id = 'guest-ids'
    and exists (
      select 1 from public.reservations r
      where r.checkin_token = ((storage.foldername(name))[1])::uuid
        and private.is_member(r.property_id)
    )
  );

create policy "members delete guest id photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'guest-ids'
    and exists (
      select 1 from public.reservations r
      where r.checkin_token = ((storage.foldername(name))[1])::uuid
        and private.is_member(r.property_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Page publique d'enregistrement : infos du séjour + voyageurs déjà saisis
-- ---------------------------------------------------------------------------
create or replace function public.checkin_public(p_token uuid)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone,
    'guest', split_part(r.guest_name, ' ', 1),
    'room', rm.name,
    'check_in', r.check_in, 'check_out', r.check_out, 'guests', r.guests,
    'language', r.language,
    'submitted', exists (select 1 from reservation_guests g where g.reservation_id = r.id and g.submitted_at is not null),
    'travellers', coalesce((
      select json_agg(json_build_object(
        'first_name', g.first_name, 'last_name', g.last_name,
        'birth_date', g.birth_date, 'birth_place', g.birth_place,
        'nationality', g.nationality, 'profession', g.profession,
        'home_address', g.home_address, 'id_type', g.id_type,
        'id_number', g.id_number, 'id_issued_date', g.id_issued_date,
        'id_issued_place', g.id_issued_place,
        'has_photo', g.photo_path is not null
      ) order by g.position)
      from reservation_guests g where g.reservation_id = r.id
    ), '[]'::json)
  )
  from reservations r
  join properties p on p.id = r.property_id
  join rooms rm on rm.id = r.room_id
  where r.checkin_token = p_token and r.status <> 'cancelled'
$$;
revoke execute on function public.checkin_public(uuid) from public;
grant execute on function public.checkin_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Envoi de l'enregistrement par le voyageur (remplace la liste des voyageurs)
-- ---------------------------------------------------------------------------
create or replace function public.checkin_submit(p_token uuid, p_guests jsonb)
returns json language plpgsql security definer set search_path = public
as $$
declare r reservations; g jsonb; i int := 0; v_count int;
begin
  select * into r from reservations where checkin_token = p_token and status <> 'cancelled';
  if r.id is null then raise exception 'not found'; end if;
  if r.check_out < current_date - 1 then raise exception 'stay over'; end if;
  if jsonb_typeof(p_guests) <> 'array' then raise exception 'invalid guests'; end if;
  v_count := jsonb_array_length(p_guests);
  if v_count < 1 or v_count > 12 then raise exception 'invalid guests count'; end if;
  -- anti-abus : 10 envois par heure et par réservation
  if (select count(*) from reservation_guests where reservation_id = r.id and submitted_at > now() - interval '1 hour') >= 10 * v_count then
    raise exception 'too many requests' using hint = 'rate_limited';
  end if;

  delete from reservation_guests where reservation_id = r.id;
  for g in select * from jsonb_array_elements(p_guests) loop
    insert into reservation_guests (
      reservation_id, property_id, first_name, last_name, birth_date, birth_place,
      nationality, profession, home_address, id_type, id_number,
      id_issued_date, id_issued_place, photo_path, is_main, position, submitted_at
    ) values (
      r.id, r.property_id,
      left(coalesce(g->>'first_name', ''), 120),
      left(coalesce(g->>'last_name', ''), 120),
      nullif(g->>'birth_date', '')::date,
      nullif(left(coalesce(g->>'birth_place', ''), 160), ''),
      nullif(left(coalesce(g->>'nationality', ''), 80), ''),
      nullif(left(coalesce(g->>'profession', ''), 120), ''),
      nullif(left(coalesce(g->>'home_address', ''), 300), ''),
      case when g->>'id_type' in ('cin', 'passport', 'other') then (g->>'id_type')::public.id_document_type else 'passport' end,
      nullif(left(coalesce(g->>'id_number', ''), 60), ''),
      nullif(g->>'id_issued_date', '')::date,
      nullif(left(coalesce(g->>'id_issued_place', ''), 160), ''),
      case when (g->>'photo_path') like (p_token::text || '/%') then g->>'photo_path' else null end,
      i = 0, i, now()
    );
    i := i + 1;
  end loop;

  perform private.notify_property(r.property_id, 'checkin',
    jsonb_build_object('guest', r.guest_name, 'count', v_count),
    '/reservations');
  return json_build_object('ok', true, 'count', v_count);
end $$;
revoke execute on function public.checkin_submit(uuid, jsonb) from public;
grant execute on function public.checkin_submit(uuid, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Suppression automatique des photos après le séjour (chaque nuit à 3 h)
-- ---------------------------------------------------------------------------
create or replace function private.purge_guest_id_photos()
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from storage.objects o
  using public.reservations r
  where o.bucket_id = 'guest-ids'
    and ((storage.foldername(o.name))[1])::uuid = r.checkin_token
    and r.check_out < current_date - 1;
  update public.reservation_guests g
  set photo_path = null
  from public.reservations r
  where g.reservation_id = r.id
    and g.photo_path is not null
    and r.check_out < current_date - 1;
end $$;

select cron.schedule('riadivo-purge-photos-identite', '0 3 * * *', 'select private.purge_guest_id_photos()')
where not exists (select 1 from cron.job where jobname = 'riadivo-purge-photos-identite');
