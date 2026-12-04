-- Riadivo : attribution des réservations par catégorie
-- Certains riads vendent des catégories (ex. « Suite » ×4, « Chambre double
-- supérieure » ×3) plutôt que des chambres nommées : le voyageur réserve une
-- catégorie, le manager attribue ensuite la chambre précise.
-- Cette migration ajoute :
--   1. la table des catégories de chambres + le rattachement des chambres ;
--   2. la possibilité d'une réservation sans chambre (room_id null) portant
--      une catégorie en attente d'attribution ;
--   3. une notification « unassigned_booking » quand une réservation arrive
--      sans chambre.
--
-- La contrainte no_double_booking (exclusion GiST sur room_id = et plage de
-- dates) tolère room_id null : en Postgres, les contraintes d'exclusion
-- considèrent les NULL comme distincts (comportement par défaut), donc une
-- réservation non attribuée ne conflit jamais ; dès l'attribution, la
-- contrainte protège la chambre physique comme avant.

-- ---------------------------------------------------------------------------
-- 1. Catégories de chambres
-- ---------------------------------------------------------------------------
create table public.room_categories (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index room_categories_property on public.room_categories (property_id, position);

alter table public.room_categories enable row level security;

-- mêmes règles que les chambres : les membres lisent, les propriétaires écrivent
create policy "members read room categories" on public.room_categories
  for select using (private.is_member(property_id));
create policy "owners write room categories" on public.room_categories
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

alter table public.rooms
  add column category_id uuid references public.room_categories(id) on delete set null;

create index rooms_category on public.rooms (category_id);

-- ---------------------------------------------------------------------------
-- 2. Réservations sans chambre (à attribuer)
-- ---------------------------------------------------------------------------
alter table public.reservations alter column room_id drop not null;

alter table public.reservations
  add column category_id uuid references public.room_categories(id) on delete set null;

-- une réservation a toujours soit une chambre, soit une catégorie à attribuer
alter table public.reservations
  add constraint reservation_room_or_category
  check (room_id is not null or category_id is not null);

create index reservations_unassigned on public.reservations (property_id, check_in)
  where room_id is null;

-- ---------------------------------------------------------------------------
-- 3. Notification « unassigned_booking »
-- ---------------------------------------------------------------------------
-- Le type rejoint le module planning (réception), comme les autres alertes
-- de réservation.
create or replace function private.notify_property(p_property uuid, p_type text, p_data jsonb, p_link text, p_scope text default 'members')
returns void language plpgsql security definer set search_path = public
as $$
declare r record; v_module text;
begin
  v_module := case
    when p_type in ('booking_request', 'sheet_booking', 'booking_cancelled', 'sync_error', 'stdn_reminder', 'unassigned_booking') then 'planning'
    when p_type in ('hk_issue', 'hk_done', 'hk_rejected') then 'housekeeping'
    when p_type = 'service_request' then 'services'
    when p_type in ('review', 'review_low') then 'reviews'
    else null end;
  for r in select user_id, role, permissions from property_members
           where property_id = p_property and (p_scope = 'members' or role = 'owner')
             and user_id is distinct from auth.uid()
  loop
    if r.role = 'owner' or v_module is null or v_module = any(r.permissions)
       or (p_type = 'hk_issue' and 'maintenance' = any(r.permissions)) then
      perform private.notify_user(r.user_id, p_property, p_type, p_data, p_link);
    end if;
  end loop;
end $$;

-- Réservations : demande du site web, ajout depuis le Google Sheet,
-- annulation, et arrivée sans chambre (à attribuer)
create or replace function private.notify_reservation()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_room text := (select name from rooms where id = new.room_id);
  v_data jsonb := jsonb_build_object('guest', new.guest_name, 'room', v_room, 'check_in', new.check_in, 'check_out', new.check_out);
  v_origin text := coalesce(nullif(current_setting('app.origin', true), ''), 'app');
begin
  if tg_op = 'INSERT' then
    if new.room_id is null and new.status not in ('cancelled', 'blocked') then
      perform private.notify_property(new.property_id, 'unassigned_booking',
        jsonb_build_object('guest', new.guest_name,
                           'category', (select name from room_categories where id = new.category_id),
                           'check_in', new.check_in, 'check_out', new.check_out),
        '/attribution');
    elsif v_origin = 'sheet' then
      perform private.notify_property(new.property_id, 'sheet_booking', v_data, '/planning');
    elsif auth.uid() is null and new.status = 'pending' then
      -- créée sans utilisateur connecté = demande du site de réservation directe
      perform private.notify_property(new.property_id, 'booking_request', v_data, '/reservations');
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' and new.guest_name <> '' then
    perform private.notify_property(new.property_id, 'booking_cancelled', v_data, '/reservations');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Enregistrement en ligne : le lien doit fonctionner avant l'attribution
-- ---------------------------------------------------------------------------
-- La jointure interne sur rooms faisait disparaître les réservations sans
-- chambre ; on affiche le nom de la catégorie tant que la chambre n'est pas
-- attribuée.
create or replace function public.checkin_public(p_token uuid)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone,
    'guest', split_part(r.guest_name, ' ', 1),
    'room', coalesce(rm.name, rc.name, ''),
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
  left join rooms rm on rm.id = r.room_id
  left join room_categories rc on rc.id = r.category_id
where r.checkin_token=<redacted>
$$;
