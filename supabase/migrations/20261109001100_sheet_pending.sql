-- Une modification faite dans RiadDesk rend la réservation "en attente" pour la feuille (sheet_synced_at = null)
-- jusqu'à ce que le script l'ait écrite (ack). Pendant ce temps, la feuille ne peut pas l'écraser.
create or replace function private.reset_sheet_sync()
returns trigger language plpgsql set search_path = public
as $$
begin
  if coalesce(nullif(current_setting('app.origin', true), ''), 'app') <> 'sheet'
     and (old.room_id, old.check_in, old.check_out, old.guest_name, old.status, old.source)
         is distinct from (new.room_id, new.check_in, new.check_out, new.guest_name, new.status, new.source) then
    new.sheet_synced_at := null;
  end if;
  return new;
end $$;

create trigger reservations_reset_sheet before update on public.reservations
  for each row execute function private.reset_sheet_sync();
