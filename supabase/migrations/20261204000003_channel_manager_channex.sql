-- Channel manager Channex (sandbox) : mapping chambres, journal de synchro,
-- envoi des disponibilités sur changement de réservation + filet de sécurité pull.
-- Prérequis : déployer la fonction avant d'appliquer cette migration :
--   supabase functions deploy channex --no-verify-jwt
-- Secrets Supabase : CHANNEX_API_KEY (+ CHANNEX_BASE_URL, CHANNEX_WEBHOOK_SECRET).
-- Guide complet : docs/channex-setup.md

-- ---------------------------------------------------------------------------
-- 1. Activation par riad
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists channex_property_id text,
  add column if not exists channex_enabled boolean not null default false;

comment on column public.properties.channex_property_id is 'UUID de la property correspondante chez Channex';
comment on column public.properties.channex_enabled is 'Channel manager Channex actif pour ce riad';

-- ---------------------------------------------------------------------------
-- 2. Correspondance chambre Riadivo <-> room type / rate plan Channex
-- ---------------------------------------------------------------------------
create table if not exists public.channex_room_mappings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  channex_room_type_id text not null,
  channex_rate_plan_id text,
  created_at timestamptz not null default now(),
  unique (room_id)
);

alter table public.channex_room_mappings enable row level security;
create policy "members read channex mappings" on public.channex_room_mappings
  for select using (private.is_member(property_id));
create policy "owners write channex mappings" on public.channex_room_mappings
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- ---------------------------------------------------------------------------
-- 3. Journal de synchronisation (écrit par l'Edge Function en service role)
-- ---------------------------------------------------------------------------
create table if not exists public.channex_sync_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete cascade,
  action text not null,
  status text not null check (status in ('ok', 'error')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists channex_sync_log_property_created
  on public.channex_sync_log (property_id, created_at desc);

alter table public.channex_sync_log enable row level security;
create policy "members read channex log" on public.channex_sync_log
  for select using (property_id is not null and private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- 4. Appel interne de la fonction (pg_net, même schéma que ical-import)
-- ---------------------------------------------------------------------------
create or replace function private.channex_call(p_body jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_cfg push_config;
begin
  select * into v_cfg from push_config where id = 1;
  if v_cfg is null then return; end if;
  perform net.http_post(
    url := replace(v_cfg.function_url, 'send-push', 'channex'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    body := p_body,
    timeout_milliseconds := 55000
  );
end;
$$;

revoke execute on function private.channex_call(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Déclencheur : toute création / modification / annulation de réservation
--    (sauf celles venant de Channex) pousse les disponibilités de la chambre.
--    Les réservations Channex portent un external_uid « XXX-… » (code canal
--    sur 3 lettres, ex. BDC-1556013801) : on les exclut pour éviter les boucles.
-- ---------------------------------------------------------------------------
create or replace function private.channex_push_on_reservation()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.reservations;
  v_from date;
  v_to date;
begin
  v_row := coalesce(new, old);
  -- Réservation venant de Channex : déjà synchronisée, ne pas reboucler
  if coalesce(v_row.external_uid, '') ~ '^[A-Z]{3}-' then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1 from public.properties p
    where p.id = v_row.property_id and p.channex_enabled and p.channex_property_id is not null
  ) then
    return coalesce(new, old);
  end if;
  if not exists (select 1 from public.channex_room_mappings m where m.room_id = v_row.room_id) then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    v_from := least(old.check_in, new.check_in);
    v_to := greatest(old.check_out, new.check_out) - 1; -- dernière nuit concernée
  else
    v_from := v_row.check_in;
    v_to := v_row.check_out - 1;
  end if;

  perform private.channex_call(jsonb_build_object(
    'action', 'push_availability',
    'property_id', v_row.property_id,
    'room_id', v_row.room_id,
    'date_from', v_from,
    'date_to', v_to
  ));
  return coalesce(new, old);
end;
$$;

drop trigger if exists channex_push_on_reservation on public.reservations;
create trigger channex_push_on_reservation
  after insert or update of check_in, check_out, status, room_id or delete on public.reservations
  for each row execute function private.channex_push_on_reservation();

-- ---------------------------------------------------------------------------
-- 6. Filet de sécurité : récupération des réservations toutes les 15 minutes
--    (le webhook reste le canal temps réel ; le feed rattrape ce qui a échappé)
-- ---------------------------------------------------------------------------
create or replace function private.channex_pull_call()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.properties where channex_enabled and channex_property_id is not null) then
    return;
  end if;
  perform private.channex_call(jsonb_build_object('action', 'pull_bookings'));
end;
$$;

revoke execute on function private.channex_pull_call() from public, anon, authenticated;

select cron.schedule('riadivo-channex-pull', '*/15 * * * *', 'select private.channex_pull_call()');
