-- Droit « Ajouter des réservations » séparé du planning : un collaborateur peut consulter et modifier les
-- séjours sans pouvoir en créer de nouveaux (les fermetures à la vente restent possibles).

alter table public.property_members drop constraint property_members_permissions_check;
alter table public.property_members add constraint property_members_permissions_check check (permissions <@ array[
  'planning', 'bookings_create', 'messages', 'cash', 'housekeeping', 'maintenance', 'stock', 'accounting', 'staff', 'rooms',
  'services', 'reviews', 'pricing', 'website', 'stats']::text[]);
alter table public.property_invites drop constraint property_invites_permissions_check;
alter table public.property_invites add constraint property_invites_permissions_check check (permissions <@ array[
  'planning', 'bookings_create', 'messages', 'cash', 'housekeeping', 'maintenance', 'stock', 'accounting', 'staff', 'rooms',
  'services', 'reviews', 'pricing', 'website', 'stats']::text[]);

-- comportement inchangé pour les accès déjà donnés (planning => peut ajouter), sauf réglage contraire
update public.property_members set permissions = array_append(permissions, 'bookings_create')
where 'planning' = any(permissions) and not ('bookings_create' = any(permissions));
update public.property_invites set permissions = array_append(permissions, 'bookings_create')
where accepted_at is null and 'planning' = any(permissions) and not ('bookings_create' = any(permissions));

drop policy "planning writes reservations" on public.reservations;
create policy "planning writes reservations" on public.reservations for insert
  with check (
    (private.can(property_id, 'planning') and (status = 'blocked' or private.can(property_id, 'bookings_create')))
    or (status = 'blocked' and private.can(property_id, 'maintenance'))
  );
