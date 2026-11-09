-- Synchronisation bidirectionnelle Planning <-> Google Sheet (via Google Apps Script)

-- Lien secret par riad (le jeton est collé dans le script de la feuille)
create table public.sheet_links (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  last_push_at timestamptz,
  last_pull_at timestamptz
);
alter table public.sheet_links enable row level security;
create policy "owners read sheet link" on public.sheet_links
  for select using (private.is_owner(property_id));

create table public.sheet_sync_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  direction text not null check (direction in ('sheet_to_app', 'app_to_sheet', 'setup')),
  ok boolean not null,
  message text not null,
  created_at timestamptz not null default now()
);
create index sheet_sync_log_property on public.sheet_sync_log (property_id, created_at desc);
alter table public.sheet_sync_log enable row level security;
create policy "owners read sheet log" on public.sheet_sync_log
  for select using (private.is_owner(property_id));

-- Réservation déjà présente dans la feuille (écrite par la feuille ou recopiée vers elle)
alter table public.reservations add column sheet_synced_at timestamptz;
-- Les réservations importées du Google Sheet de novembre y sont déjà
update public.reservations set sheet_synced_at = now() where notes = 'Import démo — Google Sheet novembre 2026';

-- Journal des changements de réservations (lu par la feuille). origin = 'sheet' pour les écritures venant de la feuille (anti-écho)
create table public.reservation_changes (
  id bigserial primary key,
  property_id uuid not null,
  reservation_id uuid not null,
  op text not null check (op in ('insert', 'update', 'delete')),
  origin text not null,
  old_room_id uuid,
  old_check_in date,
  old_check_out date,
  old_guest text,
  created_at timestamptz not null default now()
);
create index reservation_changes_property on public.reservation_changes (property_id, id);
alter table public.reservation_changes enable row level security;

create or replace function private.log_reservation_change()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_origin text := coalesce(nullif(current_setting('app.origin', true), ''), 'app');
begin
  if tg_op = 'UPDATE' and (old.room_id, old.check_in, old.check_out, old.guest_name, old.status, old.source)
                       is not distinct from (new.room_id, new.check_in, new.check_out, new.guest_name, new.status, new.source) then
    return new; -- rien qui concerne la feuille
  end if;
  insert into reservation_changes (property_id, reservation_id, op, origin, old_room_id, old_check_in, old_check_out, old_guest)
  values (coalesce(new.property_id, old.property_id), coalesce(new.id, old.id), lower(tg_op), v_origin,
          case when tg_op <> 'INSERT' then old.room_id end, case when tg_op <> 'INSERT' then old.check_in end,
          case when tg_op <> 'INSERT' then old.check_out end, case when tg_op <> 'INSERT' then old.guest_name end);
  return coalesce(new, old);
end $$;

create trigger reservations_log_change after insert or update or delete on public.reservations
  for each row execute function private.log_reservation_change();

-- Écritures venant de la feuille (appelées uniquement par l'Edge Function avec la clé service)
create or replace function public.sheet_upsert_reservation(
  p_property uuid, p_id uuid, p_room uuid, p_guest text, p_check_in date, p_check_out date,
  p_source public.booking_source, p_status public.reservation_status
) returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  perform set_config('app.origin', 'sheet', true);
  if p_id is null then
    insert into reservations (property_id, room_id, guest_name, check_in, check_out, source, status, amount_mad, notes, sheet_synced_at)
    select p_property, p_room, p_guest, p_check_in, p_check_out, p_source, p_status,
           r.base_price_mad * (p_check_out - p_check_in), 'Ajoutée depuis le Google Sheet', now()
    from rooms r where r.id = p_room and r.property_id = p_property
    returning id into v_id;
  else
    update reservations set room_id = p_room, guest_name = p_guest, check_in = p_check_in, check_out = p_check_out,
                            source = p_source, status = p_status, sheet_synced_at = now()
    where id = p_id and property_id = p_property
    returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.sheet_cancel_reservation(p_property uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.origin', 'sheet', true);
  update reservations set status = 'cancelled', sheet_synced_at = now() where id = p_id and property_id = p_property;
end $$;

create or replace function public.sheet_mark_synced(p_property uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.origin', 'sheet', true);
  update reservations set sheet_synced_at = now() where property_id = p_property and id = any(p_ids);
end $$;

revoke execute on function public.sheet_upsert_reservation(uuid, uuid, uuid, text, date, date, public.booking_source, public.reservation_status) from public, anon, authenticated;
revoke execute on function public.sheet_cancel_reservation(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.sheet_mark_synced(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.sheet_upsert_reservation(uuid, uuid, uuid, text, date, date, public.booking_source, public.reservation_status) to service_role;
grant execute on function public.sheet_cancel_reservation(uuid, uuid) to service_role;
grant execute on function public.sheet_mark_synced(uuid, uuid[]) to service_role;

-- Propriétaire : créer / régénérer le lien
create or replace function public.sheet_link(p_property uuid, p_regenerate boolean default false)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v text;
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  insert into sheet_links (property_id) values (p_property) on conflict (property_id) do nothing;
  if p_regenerate then update sheet_links set token = encode(gen_random_bytes(24), 'hex') where property_id = p_property; end if;
  select token into v from sheet_links where property_id = p_property;
  return v;
end $$;
revoke execute on function public.sheet_link(uuid, boolean) from public, anon;
grant execute on function public.sheet_link(uuid, boolean) to authenticated;
