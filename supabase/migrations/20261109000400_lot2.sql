-- Lot 2 : comptabilité, RH, pricing dynamique, site de réservation directe

-- ---------------------------------------------------------------------------
-- Mentions légales du riad (factures)
-- ---------------------------------------------------------------------------
alter table public.properties
  add column legal_name text,
  add column address text,
  add column ice text,
  add column if_number text,
  add column rc text,
  add column patente text;

-- ---------------------------------------------------------------------------
-- Extras consommés pendant un séjour
-- ---------------------------------------------------------------------------
create table public.reservation_extras (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  occurred_on date not null default current_date,
  label text not null,
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_price_mad numeric(10,2) not null check (unit_price_mad >= 0),
  vat_rate numeric(5,2) not null default 10 check (vat_rate >= 0 and vat_rate <= 100),
  created_at timestamptz not null default now()
);
create index reservation_extras_res on public.reservation_extras (reservation_id);
alter table public.reservation_extras enable row level security;
create policy "members all extras" on public.reservation_extras
  for all using (private.is_member(property_id)) with check (private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- Factures (numérotation continue par riad et par année)
-- ---------------------------------------------------------------------------
create table public.invoice_counters (
  property_id uuid not null references public.properties(id) on delete cascade,
  year int not null,
  last int not null default 0,
  primary key (property_id, year)
);
alter table public.invoice_counters enable row level security; -- accès via la fonction uniquement

create type public.invoice_status as enum ('issued', 'paid', 'cancelled');

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  number text not null,
  issued_on date not null default current_date,
  reservation_id uuid references public.reservations(id) on delete set null,
  customer_name text not null,
  customer_address text,
  -- [{label, quantity, unit_ttc, vat_rate}]
  lines jsonb not null default '[]',
  total_ht numeric(12,2) not null,
  total_vat numeric(12,2) not null,
  tourist_tax numeric(12,2) not null default 0,
  total_ttc numeric(12,2) not null,
  status public.invoice_status not null default 'issued',
  notes text,
  created_at timestamptz not null default now(),
  unique (property_id, number)
);
alter table public.invoices enable row level security;
create policy "members read invoices" on public.invoices
  for select using (private.is_member(property_id));
create policy "members insert invoices" on public.invoices
  for insert with check (private.is_member(property_id));
-- une facture émise ne se supprime pas : on change seulement son statut
create policy "members update invoices" on public.invoices
  for update using (private.is_member(property_id)) with check (private.is_member(property_id));

create or replace function public.next_invoice_number(p_property uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_year int := extract(year from current_date);
  v_last int;
begin
  if not private.is_member(p_property) then
    raise exception 'forbidden';
  end if;
  insert into invoice_counters (property_id, year, last) values (p_property, v_year, 1)
  on conflict (property_id, year) do update set last = invoice_counters.last + 1
  returning last into v_last;
  return format('F%s-%s', v_year, lpad(v_last::text, 4, '0'));
end $$;
revoke execute on function public.next_invoice_number(uuid) from public, anon;
grant execute on function public.next_invoice_number(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Relevés bancaires et CMI (rapprochement)
-- ---------------------------------------------------------------------------
create type public.statement_source as enum ('bank', 'cmi');

create table public.statement_lines (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  source public.statement_source not null,
  occurred_on date not null,
  label text not null,
  amount_mad numeric(12,2) not null, -- crédit > 0, débit < 0
  matched_cash_id uuid references public.cash_movements(id) on delete set null,
  matched_reservation_id uuid references public.reservations(id) on delete set null,
  ignored boolean not null default false,
  created_at timestamptz not null default now(),
  unique (property_id, source, occurred_on, amount_mad, label)
);
alter table public.statement_lines enable row level security;
create policy "owners all statements" on public.statement_lines
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- ---------------------------------------------------------------------------
-- RH : équipe et congés (salaires = données sensibles, propriétaire seulement)
-- ---------------------------------------------------------------------------
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  full_name text not null,
  role text,
  phone text,
  cnss_number text,
  monthly_salary_mad numeric(10,2),
  hired_on date not null default current_date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.staff enable row level security;
create policy "owners all staff" on public.staff
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

create type public.leave_kind as enum ('paid', 'sick', 'unpaid', 'other');

create table public.staff_leaves (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  kind public.leave_kind not null default 'paid',
  start_date date not null,
  end_date date not null,
  note text,
  check (end_date >= start_date)
);
alter table public.staff_leaves enable row level security;
create policy "owners all leaves" on public.staff_leaves
  for all using (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)))
  with check (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)));

-- ---------------------------------------------------------------------------
-- Pricing dynamique : règles du riad
-- ---------------------------------------------------------------------------
create table public.pricing_settings (
  property_id uuid primary key references public.properties(id) on delete cascade,
  settings jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create trigger pricing_settings_touch before update on public.pricing_settings
  for each row execute function public.touch_updated_at();
alter table public.pricing_settings enable row level security;
create policy "members read pricing" on public.pricing_settings
  for select using (private.is_member(property_id));
create policy "owners write pricing" on public.pricing_settings
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- ---------------------------------------------------------------------------
-- Site de réservation directe
-- ---------------------------------------------------------------------------
create table public.websites (
  property_id uuid primary key references public.properties(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  published boolean not null default false,
  title text,
  tagline text,
  description text,
  hero_url text,
  contact_email text,
  contact_phone text,
  updated_at timestamptz not null default now()
);
create trigger websites_touch before update on public.websites
  for each row execute function public.touch_updated_at();
alter table public.websites enable row level security;
create policy "members read website" on public.websites
  for select using (private.is_member(property_id));
create policy "owners write website" on public.websites
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- Images du site : bucket public en lecture, écriture par les propriétaires
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-assets', 'site-assets', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "owners upload site assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-assets' and private.is_owner(((storage.foldername(name))[1])::uuid));
create policy "owners delete site assets" on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-assets' and private.is_owner(((storage.foldername(name))[1])::uuid));

-- Prix d'une nuit (tarif du jour sinon prix de base)
create or replace function private.night_price(p_room uuid, p_date date)
returns numeric language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select price_mad from room_rates where room_id = p_room and date = p_date),
    (select base_price_mad from rooms where id = p_room)
  );
$$;

-- Fonctions publiques (visiteurs non connectés) : uniquement pour un site publié
create or replace function public.site_info(p_slug text)
returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'name', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone, 'language', p.default_language,
    'title', w.title, 'tagline', w.tagline, 'description', w.description, 'hero_url', w.hero_url,
    'email', w.contact_email, 'phone', w.contact_phone,
    'rooms', coalesce((select json_agg(json_build_object('id', r.id, 'name', r.name, 'capacity', r.capacity, 'price', r.base_price_mad) order by r.position, r.name)
                       from rooms r where r.property_id = p.id), '[]'::json)
  )
  from websites w join properties p on p.id = w.property_id
  where w.slug = p_slug and w.published;
$$;

create or replace function public.site_quote(p_slug text, p_check_in date, p_check_out date, p_guests int)
returns table (room_id uuid, name text, capacity int, nights int, total_mad numeric)
language sql stable security definer set search_path = public
as $$
  select r.id, r.name, r.capacity, (p_check_out - p_check_in),
         (select sum(private.night_price(r.id, d::date)) from generate_series(p_check_in, p_check_out - 1, interval '1 day') d)
  from websites w
  join rooms r on r.property_id = w.property_id
  where w.slug = p_slug and w.published
    and p_check_in >= current_date and p_check_out > p_check_in and p_check_out - p_check_in <= 30
    and r.capacity >= greatest(p_guests, 1)
    and not exists (
      select 1 from reservations x
      where x.room_id = r.id and x.status <> 'cancelled'
        and daterange(x.check_in, x.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
    )
  order by r.position, r.name;
$$;

create or replace function public.site_book(
  p_slug text, p_room uuid, p_check_in date, p_check_out date, p_guests int,
  p_name text, p_email text, p_phone text, p_language public.lang, p_notes text
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_property uuid;
  v_total numeric;
  v_id uuid;
begin
  select w.property_id into v_property from websites w where w.slug = p_slug and w.published;
  if v_property is null then raise exception 'site not found'; end if;

  if length(coalesce(trim(p_name), '')) < 2 or length(p_name) > 120 then raise exception 'invalid name'; end if;
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_email) > 200 then raise exception 'invalid email'; end if;
  if length(coalesce(p_phone, '')) > 40 or length(coalesce(p_notes, '')) > 1000 then raise exception 'invalid input'; end if;

  select q.total_mad into v_total
  from public.site_quote(p_slug, p_check_in, p_check_out, p_guests) q
  where q.room_id = p_room;
  if v_total is null then raise exception 'room not available'; end if;

  -- demande "en attente" : le riad confirme ; la contrainte anti-chevauchement protège le calendrier
  insert into reservations (property_id, room_id, source, status, guest_name, guest_email, guest_phone, guests, language,
                            check_in, check_out, amount_mad, notes)
  values (v_property, p_room, 'direct', 'pending', trim(p_name), p_email, nullif(p_phone, ''), greatest(p_guests, 1),
          coalesce(p_language, 'fr'), p_check_in, p_check_out, v_total, nullif(p_notes, ''))
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.site_info(text) from public;
revoke execute on function public.site_quote(text, date, date, int) from public;
revoke execute on function public.site_book(text, uuid, date, date, int, text, text, text, public.lang, text) from public;
grant execute on function public.site_info(text) to anon, authenticated;
grant execute on function public.site_quote(text, date, date, int) to anon, authenticated;
grant execute on function public.site_book(text, uuid, date, date, int, text, text, text, public.lang, text) to anon, authenticated;
revoke execute on function private.night_price(uuid, date) from public, anon, authenticated;
