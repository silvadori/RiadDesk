-- Pointage sécurisé : téléphone personnel lié à l'employé (clé secrète), position GPS au riad,
-- une seule arrivée et un seul départ par jour.

-- Réglages de la borne
alter table public.clock_links
  add column require_device boolean not null default true,
  add column require_gps boolean not null default false,
  add column lat double precision check (lat is null or lat between -90 and 90),
  add column lng double precision check (lng is null or lng between -180 and 180),
  add column radius_m int not null default 150 check (radius_m between 30 and 2000),
  add column one_per_day boolean not null default true;
create policy "staff module updates clock link" on public.clock_links for update
  using (private.can(property_id, 'staff')) with check (private.can(property_id, 'staff'));

-- Téléphone lié à l'employé (empreinte de la clé, jamais la clé elle-même)
alter table public.staff
  add column clock_device_hash text,
  add column clock_device_label text check (clock_device_label is null or length(clock_device_label) <= 120),
  add column clock_device_at timestamptz,
  add column clock_activation_hash text,
  add column clock_activation_expires timestamptz;

-- Trace de chaque pointage : téléphone et position
alter table public.time_entries
  add column in_device text, add column out_device text,
  add column in_lat double precision, add column in_lng double precision, add column in_distance_m int,
  add column out_lat double precision, add column out_lng double precision, add column out_distance_m int;

-- Distance en mètres entre deux points GPS
create or replace function private.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns int language sql immutable
as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))::int
$$;

-- Gérant : lien d'activation à usage unique pour lier le téléphone d'un employé (valable 48 h)
create or replace function public.clock_device_invite(p_staff uuid)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_property uuid; v_code text := encode(gen_random_bytes(12), 'hex');
begin
  select property_id into v_property from staff where id = p_staff and active;
  if v_property is null or not private.can(v_property, 'staff') then raise exception 'forbidden'; end if;
  update staff set clock_activation_hash = encode(digest(v_code, 'sha256'), 'hex'), clock_activation_expires = now() + interval '48 hours'
  where id = p_staff;
  return v_code;
end $$;
revoke execute on function public.clock_device_invite(uuid) from public, anon;
grant execute on function public.clock_device_invite(uuid) to authenticated;

-- Gérant : délier le téléphone d'un employé
create or replace function public.clock_device_unlink(p_staff uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid;
begin
  select property_id into v_property from staff where id = p_staff;
  if v_property is null or not private.can(v_property, 'staff') then raise exception 'forbidden'; end if;
  update staff set clock_device_hash = null, clock_device_label = null, clock_device_at = null,
    clock_activation_hash = null, clock_activation_expires = null where id = p_staff;
end $$;
revoke execute on function public.clock_device_unlink(uuid) from public, anon;
grant execute on function public.clock_device_unlink(uuid) to authenticated;

-- Employé : activation du téléphone avec le lien reçu (la clé est générée sur le téléphone)
create or replace function public.clock_device_activate(p_token text, p_code text, p_device_key text, p_label text)
returns json language plpgsql security definer set search_path = public, extensions
as $$
declare v_property uuid; s staff;
begin
  select property_id into v_property from clock_links where token = p_token and length(p_token) >= 24;
  if v_property is null then raise exception 'not found'; end if;
  if length(coalesce(p_device_key, '')) < 32 then raise exception 'bad key'; end if;
  select * into s from staff
  where property_id = v_property and active and clock_activation_hash = encode(digest(coalesce(p_code, ''), 'sha256'), 'hex')
  for update;
  if s.id is null then raise exception 'invalid code'; end if;
  if s.clock_activation_expires < now() then raise exception 'expired'; end if;
  update staff set clock_device_hash = encode(digest(p_device_key, 'sha256'), 'hex'),
    clock_device_label = left(nullif(trim(coalesce(p_label, '')), ''), 120), clock_device_at = now(),
    clock_activation_hash = null, clock_activation_expires = null
  where id = s.id;
  return json_build_object('staff_id', s.id, 'name', coalesce(nullif(s.first_name, ''), split_part(s.full_name, ' ', 1)));
end $$;
revoke execute on function public.clock_device_activate(text, text, text, text) from public;
grant execute on function public.clock_device_activate(text, text, text, text) to anon, authenticated;

-- Borne : réglages + employés ; avec la clé du téléphone, « moi » (l'employé lié à ce téléphone)
drop function if exists public.clock_board(text);
create or replace function public.clock_board(p_token text, p_device_key text default null)
returns json language plpgsql stable security definer set search_path = public, extensions
as $$
declare v_property uuid; c clock_links; r json; v_me json := null;
begin
  select * into c from clock_links where token = p_token and length(p_token) >= 24;
  if c.property_id is null then return null; end if;
  v_property := c.property_id;
  if p_device_key is not null and length(p_device_key) >= 32 then
    select json_build_object('id', s.id, 'name', coalesce(nullif(s.first_name, ''), split_part(s.full_name, ' ', 1)),
      'has_pin', s.clock_pin_hash is not null,
      'open_since', (select e.clock_in from time_entries e where e.staff_id = s.id and e.clock_out is null),
      'done_today', exists (select 1 from time_entries e where e.staff_id = s.id and e.clock_out is not null
                            and (e.clock_in at time zone 'Africa/Casablanca')::date = (now() at time zone 'Africa/Casablanca')::date))
      into v_me
    from staff s where s.property_id = v_property and s.active and s.clock_device_hash = encode(digest(p_device_key, 'sha256'), 'hex');
  end if;
  select json_build_object(
    'property', p.name,
    'now', now(),
    'require_device', c.require_device,
    'require_gps', c.require_gps and c.lat is not null,
    'me', v_me,
    'staff', case when c.require_device then '[]'::json else coalesce((
      select json_agg(json_build_object(
        'id', s.id,
        'name', trim(coalesce(nullif(s.first_name, ''), split_part(s.full_name, ' ', 1)) || coalesce(' ' || left(nullif(s.last_name, ''), 1) || '.', '')),
        'team', s.team,
        'has_pin', s.clock_pin_hash is not null,
        'open_since', (select e.clock_in from time_entries e where e.staff_id = s.id and e.clock_out is null)
      ) order by s.team, coalesce(s.first_name, s.full_name))
      from staff s where s.property_id = p.id and s.active), '[]'::json) end
  ) into r
  from properties p where p.id = v_property;
  return r;
end $$;
revoke execute on function public.clock_board(text, text) from public;
grant execute on function public.clock_board(text, text) to anon, authenticated;

-- Pointer : contrôles code, téléphone, position, une arrivée / un départ par jour
drop function if exists public.clock_punch(text, uuid, text);
create or replace function public.clock_punch(p_token text, p_staff uuid, p_pin text, p_device_key text default null,
                                              p_lat double precision default null, p_lng double precision default null, p_accuracy double precision default null)
returns json language plpgsql security definer set search_path = public, extensions
as $$
declare c clock_links; s staff; e time_entries; v_last timestamptz; v_forgot boolean := false; v_dist int := null;
  v_today date := (now() at time zone 'Africa/Casablanca')::date;
begin
  select * into c from clock_links where token = p_token and length(p_token) >= 24;
  if c.property_id is null then raise exception 'not found'; end if;
  select * into s from staff where id = p_staff and property_id = c.property_id and active for update;
  if s.id is null then raise exception 'not found'; end if;

  -- téléphone lié
  if c.require_device then
    if s.clock_device_hash is null then raise exception 'no device'; end if;
    if s.clock_device_hash is distinct from encode(digest(coalesce(p_device_key, ''), 'sha256'), 'hex') then raise exception 'wrong device'; end if;
  end if;

  -- code personnel
  if s.clock_pin_hash is null then raise exception 'no pin'; end if;
  if s.clock_locked_until is not null and s.clock_locked_until > now() then raise exception 'locked'; end if;
  if crypt(coalesce(p_pin, ''), s.clock_pin_hash) <> s.clock_pin_hash then
    update staff set clock_failed = clock_failed + 1,
      clock_locked_until = case when clock_failed + 1 >= 5 then now() + interval '15 minutes' else clock_locked_until end
    where id = s.id;
    return json_build_object('error', 'bad pin', 'remaining', greatest(0, 4 - s.clock_failed));
  end if;
  update staff set clock_failed = 0, clock_locked_until = null where id = s.id;

  -- position au riad
  if p_lat is not null and p_lng is not null and c.lat is not null then
    v_dist := private.distance_m(c.lat, c.lng, p_lat, p_lng);
  end if;
  if c.require_gps and c.lat is not null then
    if v_dist is null then raise exception 'no gps'; end if;
    -- tolérance : imprécision du GPS (plafonnée à 100 m)
    if v_dist > c.radius_m + least(coalesce(p_accuracy, 0), 100) then
      return json_build_object('error', 'too far', 'distance', v_dist, 'radius', c.radius_m);
    end if;
  end if;

  -- double appui involontaire
  select greatest(max(clock_in), max(clock_out)) into v_last from time_entries where staff_id = s.id;
  if v_last is not null and v_last > now() - interval '1 minute' then raise exception 'too soon'; end if;

  select * into e from time_entries where staff_id = s.id and clock_out is null;
  if e.id is not null and e.clock_in > now() - interval '16 hours' then
    update time_entries set clock_out = now(), out_device = s.clock_device_label, out_lat = p_lat, out_lng = p_lng, out_distance_m = v_dist
    where id = e.id returning * into e;
    return json_build_object('action', 'out', 'at', e.clock_out, 'since', e.clock_in,
      'minutes', round(extract(epoch from (e.clock_out - e.clock_in)) / 60));
  end if;

  -- une seule arrivée par jour
  if c.one_per_day and exists (select 1 from time_entries x where x.staff_id = s.id and x.id is distinct from e.id
      and (x.clock_in at time zone 'Africa/Casablanca')::date = v_today) then
    raise exception 'already today';
  end if;

  if e.id is not null then
    update time_entries set clock_out = clock_in, note = 'Départ non pointé — à corriger' where id = e.id;
    v_forgot := true;
  end if;
  insert into time_entries (property_id, staff_id, clock_in, in_device, in_lat, in_lng, in_distance_m)
  values (c.property_id, s.id, now(), s.clock_device_label, p_lat, p_lng, v_dist) returning * into e;
  return json_build_object('action', 'in', 'at', e.clock_in, 'forgot', v_forgot);
end $$;
revoke execute on function public.clock_punch(text, uuid, text, text, double precision, double precision, double precision) from public;
grant execute on function public.clock_punch(text, uuid, text, text, double precision, double precision, double precision) to anon, authenticated;
