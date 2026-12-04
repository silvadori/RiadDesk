-- Riadivo : correctif attribution par catégorie
-- La migration 20261204000005 a rendu reservations.room_id nullable, mais le
-- trigger de validation historique reservations_room_check (fonction
-- public.check_reservation_room, migration 20261109000000) rejetait toute
-- réservation sans chambre avec :
--   « room <NULL> does not belong to property … »
-- On redéfinit la fonction pour autoriser room_id null quand category_id est
-- renseigné (réservation « à attribuer »), en vérifiant alors que la
-- catégorie appartient au même riad. Le comportement est inchangé quand
-- room_id est renseigné.

create or replace function public.check_reservation_room()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.room_id is not null then
    -- cas historique : la chambre doit appartenir au même riad
    if not exists (select 1 from public.rooms r where r.id = new.room_id and r.property_id = new.property_id) then
      raise exception 'room % does not belong to property %', new.room_id, new.property_id;
    end if;
  elsif new.category_id is not null then
    -- réservation à attribuer : la catégorie doit appartenir au même riad
    if not exists (select 1 from public.room_categories c where c.id = new.category_id and c.property_id = new.property_id) then
      raise exception 'category % does not belong to property %', new.category_id, new.property_id;
    end if;
  end if;
  -- room_id et category_id tous deux null : déjà interdit par la contrainte
  -- reservation_room_or_category (migration 20261204000005)
  return new;
end $$;
