-- Lot 1 : agences, tarifs par nuit, caisse, ménage, justificatifs

-- Source "Agence" (tour-opérateurs, agences de voyage)
alter type public.booking_source add value if not exists 'agency';

-- ---------------------------------------------------------------------------
-- Tarifs par nuit (surchargent rooms.base_price_mad)
-- ---------------------------------------------------------------------------
create table public.room_rates (
  room_id uuid not null references public.rooms(id) on delete cascade,
  date date not null,
  price_mad numeric(10,2) not null check (price_mad >= 0),
  primary key (room_id, date)
);

alter table public.room_rates enable row level security;
create policy "members read rates" on public.room_rates
  for select using (exists (select 1 from public.rooms r where r.id = room_id and private.is_member(r.property_id)));
create policy "owners write rates" on public.room_rates
  for all using (exists (select 1 from public.rooms r where r.id = room_id and private.is_owner(r.property_id)))
  with check (exists (select 1 from public.rooms r where r.id = room_id and private.is_owner(r.property_id)));

-- ---------------------------------------------------------------------------
-- Caisse : encaissements, dépenses, apports / retraits du fond de caisse
-- ---------------------------------------------------------------------------
create type public.cash_kind as enum ('income', 'expense', 'float');
create type public.cash_method as enum ('cash', 'card');
create type public.doc_type as enum ('invoice', 'receipt', 'none');

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  occurred_on date not null default current_date,
  kind public.cash_kind not null,
  method public.cash_method not null default 'cash',
  -- positif ; pour "float", négatif = retrait
  amount_mad numeric(10,2) not null check (amount_mad <> 0),
  label text not null,
  category text,
  doc_type public.doc_type not null default 'none',
  vat_rate numeric(5,2) check (vat_rate is null or (vat_rate >= 0 and vat_rate <= 100)),
  invoice_paid boolean,
  reservation_id uuid references public.reservations(id) on delete set null,
  receipt_path text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind = 'float' or amount_mad > 0),
  check (kind <> 'float' or method = 'cash')
);
create index cash_movements_property_date on public.cash_movements (property_id, occurred_on);

alter table public.cash_movements enable row level security;
create policy "members all cash" on public.cash_movements
  for all using (private.is_member(property_id)) with check (private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- Ménage : état courant de chaque chambre
-- ---------------------------------------------------------------------------
create type public.clean_status as enum ('dirty', 'in_progress', 'clean', 'inspected');

create table public.room_cleaning (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  status public.clean_status not null default 'clean',
  note text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users(id) on delete set null
);

create trigger room_cleaning_touch before update on public.room_cleaning
  for each row execute function public.touch_updated_at();

alter table public.room_cleaning enable row level security;
create policy "members all cleaning" on public.room_cleaning
  for all using (exists (select 1 from public.rooms r where r.id = room_id and private.is_member(r.property_id)))
  with check (exists (select 1 from public.rooms r where r.id = room_id and private.is_member(r.property_id)));

-- ---------------------------------------------------------------------------
-- Justificatifs (photos de factures) : bucket privé, dossier = property_id
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "members read receipts" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and private.is_member(((storage.foldername(name))[1])::uuid));
create policy "members upload receipts" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and private.is_member(((storage.foldername(name))[1])::uuid));
create policy "members delete receipts" on storage.objects
  for delete to authenticated
  using (bucket_id = 'receipts' and private.is_member(((storage.foldername(name))[1])::uuid));
