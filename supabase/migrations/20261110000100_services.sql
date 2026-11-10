-- Extras & services : catalogue proposé aux voyageurs (livret d'accueil) et demandes de réservation de services
create table public.services (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  kind text not null default 'other' check (kind in ('transfer', 'dinner', 'hammam', 'excursion', 'cooking', 'breakfast', 'other')),
  name jsonb not null default '{}',          -- { fr, en, ar }
  description jsonb not null default '{}',   -- { fr, en, ar }
  price_mad numeric(10,2) not null default 0 check (price_mad >= 0),
  per_person boolean not null default true,  -- prix par personne (sinon prix fixe)
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index services_property on public.services (property_id, position);
alter table public.services enable row level security;
create policy "members read services" on public.services for select using (private.is_member(property_id));
create policy "owners write services" on public.services for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  service_name text not null,
  reservation_id uuid references public.reservations(id) on delete set null,
  guest_name text not null check (length(guest_name) between 1 and 120),
  guest_contact text check (guest_contact is null or length(guest_contact) <= 120),
  wanted_date date,
  wanted_time text check (wanted_time is null or length(wanted_time) <= 10),
  persons int not null default 1 check (persons between 1 and 50),
  note text check (note is null or length(note) <= 500),
  total_mad numeric(10,2) not null default 0,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'done')),
  extra_id uuid references public.reservation_extras(id) on delete set null,
  created_at timestamptz not null default now()
);
create index service_requests_property on public.service_requests (property_id, created_at desc);
create index service_requests_reservation on public.service_requests (reservation_id);
create index service_requests_service on public.service_requests (service_id);
create index service_requests_extra on public.service_requests (extra_id);
alter table public.service_requests enable row level security;
create policy "members manage service requests" on public.service_requests for all using (private.is_member(property_id)) with check (private.is_member(property_id));

-- Livret public : + services actifs
create or replace function public.guidebook_public(p_token text)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object('property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone, 'content', g.content,
    'services', coalesce((select json_agg(json_build_object('id', s.id, 'kind', s.kind, 'name', s.name, 'description', s.description,
                                                             'price_mad', s.price_mad, 'per_person', s.per_person) order by s.position, s.created_at)
                          from services s where s.property_id = p.id and s.active), '[]'::json))
  from guidebooks g join properties p on p.id = g.property_id
  where g.token = p_token and g.published and length(p_token) >= 16
$$;

-- Demande d'un service par le voyageur (sans compte, via le lien du livret)
create or replace function public.guidebook_order(p_token text, p_service uuid, p_reservation uuid, p_name text, p_contact text,
                                                  p_date date, p_time text, p_persons int, p_note text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_property uuid; s services; v_res uuid; v_id uuid;
begin
  select g.property_id into v_property from guidebooks g where g.token = p_token and g.published;
  if v_property is null then raise exception 'guide not found'; end if;
  select * into s from services where id = p_service and property_id = v_property and active;
  if s.id is null then raise exception 'service not found'; end if;
  if length(coalesce(trim(p_name), '')) < 2 then raise exception 'invalid name'; end if;
  if p_date is not null and (p_date < current_date - 1 or p_date > current_date + 400) then raise exception 'invalid date'; end if;
  -- anti-abus : 20 demandes par heure et par riad
  if (select count(*) from service_requests where property_id = v_property and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many requests' using hint = 'rate_limited';
  end if;
  -- réservation liée seulement si elle appartient bien au riad
  select id into v_res from reservations where id = p_reservation and property_id = v_property and status in ('confirmed', 'pending');
  insert into service_requests (property_id, service_id, service_name, reservation_id, guest_name, guest_contact, wanted_date, wanted_time,
                                persons, note, total_mad)
  values (v_property, s.id, coalesce(s.name->>'fr', s.name->>'en', s.name->>'ar', 'Service'), v_res, left(trim(p_name), 120),
          nullif(left(trim(coalesce(p_contact, '')), 120), ''), p_date, nullif(left(trim(coalesce(p_time, '')), 10), ''),
          greatest(1, least(coalesce(p_persons, 1), 50)), nullif(left(trim(coalesce(p_note, '')), 500), ''),
          s.price_mad * case when s.per_person then greatest(1, least(coalesce(p_persons, 1), 50)) else 1 end)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.guidebook_order(text, uuid, uuid, text, text, date, text, int, text) from public;
grant execute on function public.guidebook_order(text, uuid, uuid, text, text, date, text, int, text) to anon, authenticated;

-- Notification de l'équipe à chaque nouvelle demande
create or replace function private.notify_service_request()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform private.notify_property(new.property_id, 'service_request',
    jsonb_build_object('service', new.service_name, 'guest', new.guest_name, 'persons', new.persons, 'date', new.wanted_date), '/services');
  return new;
end $$;
create trigger service_requests_notify after insert on public.service_requests
  for each row execute function private.notify_service_request();
