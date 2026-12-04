-- Intégration HotelRunner (App Manager API, REST JSON) : Riadivo (PMS maître)
-- se connecte au compte HotelRunner du riad (moteur de réservation + canaux).
--
-- MODE PAR DÉFAUT = LECTURE SEULE : seule la récupération des réservations
-- (pull_reservations + acknowledge) est active. L'envoi des disponibilités /
-- tarifs vers HotelRunner est derrière l'interrupteur séparé
-- hotelrunner_push_enabled (défaut FALSE) : le push écrase les valeurs côté
-- HotelRunner, à n'activer qu'après validation (voir docs/hotelrunner-setup.md).
--
-- Prérequis : déployer la fonction avant d'appliquer cette migration :
--   supabase functions deploy hotelrunner --no-verify-jwt
-- Guide complet : docs/hotelrunner-setup.md
-- API : https://developers.hotelrunner.com (Custom Apps REST API v2)

-- ---------------------------------------------------------------------------
-- 1. Activation par riad (HR_ID non sensible ; le TOKEN est dans
--    hotelrunner_credentials, jamais lisible depuis l'app)
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists hotelrunner_hr_id text,
  add column if not exists hotelrunner_enabled boolean not null default false,
  add column if not exists hotelrunner_push_enabled boolean not null default false;

comment on column public.properties.hotelrunner_hr_id is 'Identifiant de l''établissement chez HotelRunner (HR_ID)';
comment on column public.properties.hotelrunner_enabled is 'Récupération des réservations HotelRunner active (lecture seule)';
comment on column public.properties.hotelrunner_push_enabled is 'Envoi disponibilités/tarifs vers HotelRunner actif (écrase les valeurs HotelRunner — à valider avant activation)';

-- ---------------------------------------------------------------------------
-- 2. Jeton API HotelRunner : jamais lisible depuis l'app (aucune policy,
--    même schéma que zoho_connections) ; seules les Edge Functions
--    (service role) y accèdent. Écrit via l'action save_credentials.
-- ---------------------------------------------------------------------------
create table if not exists public.hotelrunner_credentials (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null,
  last_sync_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

alter table public.hotelrunner_credentials enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Correspondance chambre Riadivo <-> chambre / tarif HotelRunner
--    hotelrunner_room_id = inv_code HotelRunner (ex. « HR:1903 »)
--    hotelrunner_rate_id = rate_code du tarif maître (optionnel)
-- ---------------------------------------------------------------------------
create table if not exists public.hotelrunner_room_mappings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  hotelrunner_room_id text not null,
  hotelrunner_rate_id text,
  created_at timestamptz not null default now(),
  unique (room_id)
);

alter table public.hotelrunner_room_mappings enable row level security;
create policy "members read hotelrunner mappings" on public.hotelrunner_room_mappings
  for select using (private.is_member(property_id));
create policy "owners write hotelrunner mappings" on public.hotelrunner_room_mappings
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- ---------------------------------------------------------------------------
-- 4. Journal de synchronisation (écrit par l'Edge Function en service role)
-- ---------------------------------------------------------------------------
create table if not exists public.hotelrunner_sync_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete cascade,
  action text not null,
  status text not null check (status in ('ok', 'error')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists hotelrunner_sync_log_property_created
  on public.hotelrunner_sync_log (property_id, created_at desc);

alter table public.hotelrunner_sync_log enable row level security;
create policy "members read hotelrunner log" on public.hotelrunner_sync_log
  for select using (property_id is not null and private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- 5. Appel interne de la fonction (pg_net, même schéma que ical-import)
-- ---------------------------------------------------------------------------
create or replace function private.hotelrunner_call(p_body jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_cfg push_config;
begin
  select * into v_cfg from push_config where id = 1;
  if v_cfg is null then return; end if;
  perform net.http_post(
    url := replace(v_cfg.function_url, 'send-push', 'hotelrunner'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    body := p_body,
    timeout_milliseconds := 55000
  );
end;
$$;

revoke execute on function private.hotelrunner_call(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Déclencheur PUSH (phase 2 uniquement) : toute création / modification /
--    annulation de réservation pousse les disponibilités de la chambre,
--    UNIQUEMENT si hotelrunner_push_enabled est vrai. Les réservations
--    importées de HotelRunner portent un external_uid « HR-… » : exclues
--    pour éviter les boucles.
-- ---------------------------------------------------------------------------
create or replace function private.hotelrunner_push_on_reservation()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.reservations;
  v_from date;
  v_to date;
begin
  v_row := coalesce(new, old);
  -- Réservation venant de HotelRunner : déjà synchronisée, ne pas reboucler
  if coalesce(v_row.external_uid, '') like 'HR-%' then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1 from public.properties p
    where p.id = v_row.property_id
      and p.hotelrunner_enabled
      and p.hotelrunner_push_enabled
      and p.hotelrunner_hr_id is not null
  ) then
    return coalesce(new, old);
  end if;
  if not exists (select 1 from public.hotelrunner_room_mappings m where m.room_id = v_row.room_id) then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    v_from := least(old.check_in, new.check_in);
    v_to := greatest(old.check_out, new.check_out) - 1; -- dernière nuit concernée
  else
    v_from := v_row.check_in;
    v_to := v_row.check_out - 1;
  end if;

  perform private.hotelrunner_call(jsonb_build_object(
    'action', 'push_availability_rates',
    'property_id', v_row.property_id,
    'room_id', v_row.room_id,
    'date_from', v_from,
    'date_to', v_to
  ));
  return coalesce(new, old);
end;
$$;

drop trigger if exists hotelrunner_push_on_reservation on public.reservations;
create trigger hotelrunner_push_on_reservation
  after insert or update of check_in, check_out, status, room_id or delete on public.reservations
  for each row execute function private.hotelrunner_push_on_reservation();

-- ---------------------------------------------------------------------------
-- 7. Récupération des réservations toutes les 10 minutes (quasi temps réel).
--    Budget API HotelRunner : 250 requêtes/jour/propriété.
--    144 pulls/jour + les acknowledge (1 par réservation livrée) laissent
--    une marge confortable pour les tests et synchros manuelles.
--    Détail du budget : docs/hotelrunner-setup.md
-- ---------------------------------------------------------------------------
create or replace function private.hotelrunner_pull_call()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.properties where hotelrunner_enabled and hotelrunner_hr_id is not null) then
    return;
  end if;
  perform private.hotelrunner_call(jsonb_build_object('action', 'pull_reservations'));
end;
$$;

revoke execute on function private.hotelrunner_pull_call() from public, anon, authenticated;

select cron.schedule('riadivo-hotelrunner-pull', '*/10 * * * *', 'select private.hotelrunner_pull_call()');
