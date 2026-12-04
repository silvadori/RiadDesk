-- Riadivo : champs décret STDN dans l'enregistrement en ligne
-- Le formulaire public (/enregistrement/:token) collecte désormais aussi
-- le sexe, le pays de résidence et le nombre d'enfants de moins de 18 ans
-- (colonnes ajoutées par la migration 20261204000001_declarations_stdn).
-- Champs optionnels côté voyageur : vides = null, l'envoi n'est pas bloqué.
-- checkin_public renvoie aussi ces 3 champs pour pré-remplir le formulaire
-- quand le voyageur rouvre son lien (évite qu'un renvoi les efface).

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
        'gender', g.gender, 'residence_country', g.residence_country,
        'children_count', g.children_count,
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
-- Validations inchangées : jeton, fenêtre de séjour, photo_path, anti-abus.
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
      id_issued_date, id_issued_place, gender, residence_country, children_count,
      photo_path, is_main, position, submitted_at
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
      case when g->>'gender' in ('M', 'F') then g->>'gender' else null end,
      nullif(left(coalesce(g->>'residence_country', ''), 80), ''),
      case when g->>'children_count' ~ '^[0-9]{1,2}$' then (g->>'children_count')::int else null end,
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
