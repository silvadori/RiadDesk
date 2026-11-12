-- Pointage des employés : arrivée / départ par QR code (lien secret du riad) + code personnel.
-- Le gérant (module « staff ») voit les heures, retards et absences, et corrige les oublis.

alter table public.staff
  add column clock_pin_hash text,
  add column clock_failed int not null default 0,
  add column clock_locked_until timestamptz;

-- Lien secret de la borne de pointage (QR code affiché à la réception)
create table public.clock_links (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now()
);
alter table public.clock_links enable row level security;
create policy "staff module reads clock link" on public.clock_links for select using (private.can(property_id, 'staff'));

-- Pointages
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  clock_in timestamptz not null,
  clock_out timestamptz,
  source text not null default 'qr' check (source in ('qr', 'manual')),
  note text check (note is null or length(note) <= 300),
  edited_by uuid,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  check (clock_out is null or clock_out >= clock_in)
);
create index time_entries_property on public.time_entries (property_id, clock_in desc);
create index time_entries_staff on public.time_entries (staff_id, clock_in desc);
-- un seul pointage ouvert (arrivée sans départ) par employé
create unique index time_entries_one_open on public.time_entries (staff_id) where clock_out is null;
alter table public.time_entries enable row level security;
create policy "staff module manages time entries" on public.time_entries for all
  using (private.can(property_id, 'staff')) with check (private.can(property_id, 'staff'));

-- Lien de la borne (création au premier appel, nouveau lien sur demande)
create or replace function public.clock_link(p_property uuid, p_regenerate boolean default false)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_token text;
begin
  if not private.can(p_property, 'staff') then raise exception 'forbidden'; end if;
  insert into clock_links (property_id) values (p_property) on conflict (property_id) do nothing;
  if p_regenerate then
    update clock_links set token = encode(gen_random_bytes(18), 'hex') where property_id = p_property;
  end if;
  select token into v_token from clock_links where property_id = p_property;
  return v_token;
end $$;
revoke execute on function public.clock_link(uuid, boolean) from public, anon;
grant execute on function public.clock_link(uuid, boolean) to authenticated;

-- Code personnel de pointage (4 à 6 chiffres), choisi par le gérant
create or replace function public.clock_set_pin(p_staff uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare v_property uuid;
begin
  select property_id into v_property from staff where id = p_staff;
  if v_property is null or not private.can(v_property, 'staff') then raise exception 'forbidden'; end if;
  if p_pin is null then
    update staff set clock_pin_hash = null, clock_failed = 0, clock_locked_until = null where id = p_staff;
    return;
  end if;
  if p_pin !~ '^\d{4,6}$' then raise exception 'pin must be 4 to 6 digits'; end if;
  update staff set clock_pin_hash = crypt(p_pin, gen_salt('bf')), clock_failed = 0, clock_locked_until = null where id = p_staff;
end $$;
revoke execute on function public.clock_set_pin(uuid, text) from public, anon;
grant execute on function public.clock_set_pin(uuid, text) to authenticated;

-- Borne : riad + employés actifs (prénom, équipe, en service depuis…)
create or replace function public.clock_board(p_token text)
returns json language plpgsql stable security definer set search_path = public
as $$
declare v_property uuid; r json;
begin
  select property_id into v_property from clock_links where token = p_token and length(p_token) >= 24;
  if v_property is null then return null; end if;
  select json_build_object(
    'property', p.name,
    'now', now(),
    'staff', coalesce((
      select json_agg(json_build_object(
        'id', s.id,
        'name', trim(coalesce(nullif(s.first_name, ''), split_part(s.full_name, ' ', 1)) || coalesce(' ' || left(nullif(s.last_name, ''), 1) || '.', '')),
        'team', s.team,
        'has_pin', s.clock_pin_hash is not null,
        'open_since', (select e.clock_in from time_entries e where e.staff_id = s.id and e.clock_out is null)
      ) order by s.team, coalesce(s.first_name, s.full_name))
      from staff s where s.property_id = p.id and s.active), '[]'::json)
  ) into r
  from properties p where p.id = v_property;
  return r;
end $$;
revoke execute on function public.clock_board(text) from public;
grant execute on function public.clock_board(text) to anon, authenticated;

-- Pointer : arrivée si aucun pointage ouvert, départ sinon
create or replace function public.clock_punch(p_token text, p_staff uuid, p_pin text)
returns json language plpgsql security definer set search_path = public, extensions
as $$
declare v_property uuid; s staff; e time_entries; v_last timestamptz; v_forgot boolean := false;
begin
  select property_id into v_property from clock_links where token = p_token and length(p_token) >= 24;
  if v_property is null then raise exception 'not found'; end if;
  select * into s from staff where id = p_staff and property_id = v_property and active for update;
  if s.id is null then raise exception 'not found'; end if;
  if s.clock_pin_hash is null then raise exception 'no pin'; end if;
  if s.clock_locked_until is not null and s.clock_locked_until > now() then raise exception 'locked'; end if;
  if crypt(coalesce(p_pin, ''), s.clock_pin_hash) <> s.clock_pin_hash then
    update staff set clock_failed = clock_failed + 1,
      clock_locked_until = case when clock_failed + 1 >= 5 then now() + interval '15 minutes' else clock_locked_until end
    where id = s.id;
    return json_build_object('error', 'bad pin', 'remaining', greatest(0, 4 - s.clock_failed));
  end if;
  update staff set clock_failed = 0, clock_locked_until = null where id = s.id;

  -- double appui involontaire
  select greatest(max(clock_in), max(clock_out)) into v_last from time_entries where staff_id = s.id;
  if v_last is not null and v_last > now() - interval '1 minute' then raise exception 'too soon'; end if;

  select * into e from time_entries where staff_id = s.id and clock_out is null;
  if e.id is not null and e.clock_in > now() - interval '16 hours' then
    update time_entries set clock_out = now() where id = e.id returning * into e;
    return json_build_object('action', 'out', 'at', e.clock_out, 'since', e.clock_in,
      'minutes', round(extract(epoch from (e.clock_out - e.clock_in)) / 60));
  end if;
  -- arrivée ; un pointage resté ouvert plus de 16 h est clos « départ oublié » pour correction par le gérant
  if e.id is not null then
    update time_entries set clock_out = clock_in, note = 'Départ non pointé — à corriger' where id = e.id;
    v_forgot := true;
  end if;
  insert into time_entries (property_id, staff_id, clock_in) values (v_property, s.id, now()) returning * into e;
  return json_build_object('action', 'in', 'at', e.clock_in, 'forgot', v_forgot);
end $$;
revoke execute on function public.clock_punch(text, uuid, text) from public;
grant execute on function public.clock_punch(text, uuid, text) to anon, authenticated;
