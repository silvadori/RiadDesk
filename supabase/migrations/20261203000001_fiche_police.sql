-- Riadivo : fiche de police (fiche d'hébergement DGSN)
-- Une ligne par voyageur hébergé, rattachée à la réservation.
-- Données personnelles (loi 09-08) : accès limité par RLS aux membres du riad.

create type public.id_document_type as enum ('cin', 'passport', 'other');

create table public.reservation_guests (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  birth_date date,
  birth_place text,
  nationality text,
  profession text,
  home_address text,
  id_type public.id_document_type not null default 'passport',
  id_number text,
  id_issued_date date,
  id_issued_place text,
  is_main boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index reservation_guests_reservation on public.reservation_guests (reservation_id, position);

create trigger reservation_guests_touch before update on public.reservation_guests
  for each row execute function public.touch_updated_at();

alter table public.reservation_guests enable row level security;

-- même règle que les réservations : tout membre (réception) peut lire et écrire
create policy "members all reservation guests" on public.reservation_guests
  for all using (private.is_member(property_id)) with check (private.is_member(property_id));
