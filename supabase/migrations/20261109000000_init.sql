-- RiadDesk : schéma initial (multi-riads, RLS)
-- Chaque riad (property) a ses membres ; un utilisateur ne voit que les riads dont il est membre.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role as enum ('owner', 'staff');
create type public.booking_source as enum ('direct', 'airbnb', 'booking', 'expedia', 'other');
create type public.reservation_status as enum ('confirmed', 'pending', 'cancelled', 'blocked');
create type public.lang as enum ('fr', 'ar', 'en');
create type public.template_kind as enum ('confirmation', 'arrival', 'reminder', 'review');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null default 'Marrakech',
  whatsapp_phone text,
  default_language public.lang not null default 'fr',
  created_at timestamptz not null default now()
);

create table public.property_members (
  property_id uuid not null references public.properties(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (property_id, user_id)
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null,
  capacity int not null default 2 check (capacity > 0),
  base_price_mad numeric(10,2) not null default 0 check (base_price_mad >= 0),
  -- jeton secret pour l'URL d'export iCal (à coller dans Airbnb / Booking)
  ical_export_token uuid not null default gen_random_uuid() unique,
  position int not null default 0,
  created_at timestamptz not null default now()
);

-- Calendriers iCal importés (Airbnb, Booking…) pour une chambre
create table public.ical_feeds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  source public.booking_source not null,
  url text not null,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  source public.booking_source not null default 'direct',
  external_uid text, -- UID iCal pour les réservations importées
  status public.reservation_status not null default 'confirmed',
  guest_name text not null default '',
  guest_phone text,
  guest_email text,
  nationality text,
  id_document text, -- donnée personnelle (loi 09-08) : accès limité par RLS
  guests int not null default 1 check (guests > 0),
  language public.lang not null default 'fr',
  check_in date not null,
  check_out date not null,
  amount_mad numeric(10,2) not null default 0,
  deposit_paid_mad numeric(10,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  unique (room_id, external_uid),
  -- Cœur du produit : impossible d'avoir deux séjours actifs qui se chevauchent sur une chambre
  constraint no_double_booking exclude using gist (
    room_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status <> 'cancelled')
);

create index reservations_property_dates on public.reservations (property_id, check_in, check_out);

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  kind public.template_kind not null,
  language public.lang not null,
  body text not null,
  updated_at timestamptz not null default now(),
  unique (property_id, kind, language)
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_member(p_property uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.property_members
    where property_id = p_property and user_id = auth.uid()
  );
$$;

create or replace function public.is_owner(p_property uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.property_members
    where property_id = p_property and user_id = auth.uid() and role = 'owner'
  );
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger reservations_touch before update on public.reservations
  for each row execute function public.touch_updated_at();
create trigger templates_touch before update on public.message_templates
  for each row execute function public.touch_updated_at();

-- La chambre doit appartenir au même riad que la réservation
create or replace function public.check_reservation_room()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.rooms r where r.id = new.room_id and r.property_id = new.property_id) then
    raise exception 'room % does not belong to property %', new.room_id, new.property_id;
  end if;
  return new;
end $$;

create trigger reservations_room_check before insert or update on public.reservations
  for each row execute function public.check_reservation_room();

-- Création d'un riad : le créateur devient propriétaire, et les modèles de messages par défaut sont créés
create or replace function public.create_property(p_name text, p_city text, p_whatsapp text, p_language public.lang)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  insert into properties (name, city, whatsapp_phone, default_language)
  values (p_name, coalesce(nullif(p_city, ''), 'Marrakech'), p_whatsapp, coalesce(p_language, 'fr'))
  returning id into v_id;

  insert into property_members (property_id, user_id, role) values (v_id, auth.uid(), 'owner');

  insert into message_templates (property_id, kind, language, body) values
  (v_id, 'confirmation', 'fr', 'Bonjour {guest_name}, merci pour votre réservation au {property_name} du {check_in} au {check_out}. Nous avons hâte de vous accueillir !'),
  (v_id, 'confirmation', 'en', 'Hello {guest_name}, thank you for booking {property_name} from {check_in} to {check_out}. We look forward to welcoming you!'),
  (v_id, 'confirmation', 'ar', 'مرحبا {guest_name}، شكرا على حجزكم في {property_name} من {check_in} إلى {check_out}. نتطلع لاستقبالكم!'),
  (v_id, 'arrival', 'fr', 'Bonjour {guest_name}, voici les informations pour votre arrivée au {property_name} le {check_in} : …'),
  (v_id, 'arrival', 'en', 'Hello {guest_name}, here is how to reach {property_name} on {check_in}: …'),
  (v_id, 'arrival', 'ar', 'مرحبا {guest_name}، إليكم معلومات الوصول إلى {property_name} يوم {check_in}: …'),
  (v_id, 'reminder', 'fr', 'Bonjour {guest_name}, petit rappel : nous vous attendons demain ({check_in}) au {property_name}. À quelle heure pensez-vous arriver ?'),
  (v_id, 'reminder', 'en', 'Hello {guest_name}, a quick reminder: we are expecting you tomorrow ({check_in}) at {property_name}. What time will you arrive?'),
  (v_id, 'reminder', 'ar', 'مرحبا {guest_name}، تذكير: ننتظركم غدا ({check_in}) في {property_name}. في أي ساعة ستصلون؟'),
  (v_id, 'review', 'fr', 'Merci {guest_name} pour votre séjour au {property_name} ! Un avis de votre part nous aiderait beaucoup.'),
  (v_id, 'review', 'en', 'Thank you {guest_name} for staying at {property_name}! A review would help us a lot.'),
  (v_id, 'review', 'ar', 'شكرا {guest_name} على إقامتكم في {property_name}! رأيكم يساعدنا كثيرا.');

  return v_id;
end $$;

grant execute on function public.create_property(text, text, text, public.lang) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.properties enable row level security;
alter table public.property_members enable row level security;
alter table public.rooms enable row level security;
alter table public.ical_feeds enable row level security;
alter table public.reservations enable row level security;
alter table public.message_templates enable row level security;

-- properties : création via create_property() uniquement
create policy "members read property" on public.properties
  for select using (public.is_member(id));
create policy "owners update property" on public.properties
  for update using (public.is_owner(id)) with check (public.is_owner(id));
create policy "owners delete property" on public.properties
  for delete using (public.is_owner(id));

-- membres
create policy "members read members" on public.property_members
  for select using (public.is_member(property_id));
create policy "owners manage members" on public.property_members
  for all using (public.is_owner(property_id)) with check (public.is_owner(property_id));

-- chambres
create policy "members read rooms" on public.rooms
  for select using (public.is_member(property_id));
create policy "owners write rooms" on public.rooms
  for all using (public.is_owner(property_id)) with check (public.is_owner(property_id));

-- flux iCal
create policy "members read feeds" on public.ical_feeds
  for select using (exists (select 1 from public.rooms r where r.id = room_id and public.is_member(r.property_id)));
create policy "owners write feeds" on public.ical_feeds
  for all using (exists (select 1 from public.rooms r where r.id = room_id and public.is_owner(r.property_id)))
  with check (exists (select 1 from public.rooms r where r.id = room_id and public.is_owner(r.property_id)));

-- réservations : tout membre (réception) peut lire et écrire
create policy "members all reservations" on public.reservations
  for all using (public.is_member(property_id)) with check (public.is_member(property_id));

-- modèles de messages
create policy "members read templates" on public.message_templates
  for select using (public.is_member(property_id));
create policy "owners write templates" on public.message_templates
  for all using (public.is_owner(property_id)) with check (public.is_owner(property_id));
