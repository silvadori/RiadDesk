-- WhatsApp Business voyageurs : messages automatiques aux voyageurs via l'API
-- WhatsApp Business Cloud de Meta (confirmation, rappel d'enregistrement,
-- bienvenue, demande d'avis).
--
-- Prérequis : déployer la fonction avant d'appliquer cette migration :
--   supabase functions deploy send-whatsapp --no-verify-jwt
-- et définir les secrets WHATSAPP_TOKEN (+ APP_BASE_URL si différent du défaut).
-- Guide complet : docs/whatsapp-business-setup.md

-- ---------------------------------------------------------------------------
-- 1. Activation par riad
-- ---------------------------------------------------------------------------
-- whatsapp_enabled : interrupteur des messages voyageurs (indépendant des
-- alertes propriétaire de whatsapp_settings).
-- whatsapp_phone_number_id : identifiant du numéro WhatsApp Business du riad
-- (Meta). Si vide, la fonction utilise le secret global WHATSAPP_PHONE_NUMBER_ID.
alter table public.properties
  add column whatsapp_enabled boolean not null default false,
  add column whatsapp_phone_number_id text;

-- ---------------------------------------------------------------------------
-- 2. Journal des envois : colonnes voyageurs
-- ---------------------------------------------------------------------------
-- whatsapp_log existe déjà (alertes propriétaire : event, status, detail).
-- On ajoute de quoi tracer les envois aux voyageurs et éviter les doublons.
alter table public.whatsapp_log
  add column reservation_id uuid references public.reservations(id) on delete set null,
  add column phone text,
  add column template text,
  add column error text;

create index whatsapp_log_reservation on public.whatsapp_log (reservation_id, event);

-- Les membres du riad peuvent lire le journal (la politique existante ne couvre
-- que les propriétaires) : utile pour vérifier qu'un message est bien parti.
create policy "members read whatsapp log" on public.whatsapp_log
  for select using (private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- 3. Appel de la fonction serveur (même secret que les notifications push)
-- ---------------------------------------------------------------------------
create or replace function private.whatsapp_guest_call(p_property uuid, p_type text, p_reservation uuid)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare v_cfg push_config;
begin
  select * into v_cfg from push_config where id = 1;
  if v_cfg.hook_secret is null then return; end if;
  perform net.http_post(
    url := replace(v_cfg.function_url, '/send-push', '/send-whatsapp'),
    body := jsonb_build_object('property_id', p_property, 'event', 'guest', 'type', p_type, 'reservation_id', p_reservation),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    timeout_milliseconds := 10000
  );
end $$;
revoke execute on function private.whatsapp_guest_call(uuid, text, uuid) from public, anon, authenticated;

-- Un message déjà envoyé (statut 'sent') pour cette réservation et ce type ?
create or replace function private.whatsapp_already_sent(p_reservation uuid, p_type text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from whatsapp_log
    where reservation_id = p_reservation and event = p_type and status = 'sent'
  );
$$;
revoke execute on function private.whatsapp_already_sent(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Confirmation à la création d'une réservation directe confirmée
-- ---------------------------------------------------------------------------
-- Les réservations OTA reçoivent déjà la confirmation de la plateforme :
-- on ne confirme par WhatsApp que les réservations directes.
create or replace function private.reservation_whatsapp_confirmation()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.status = 'confirmed' and new.source = 'direct' and new.guest_phone is not null
     and (tg_op = 'INSERT' or old.status is distinct from 'confirmed')
     and exists (select 1 from properties where id = new.property_id and whatsapp_enabled)
     and not private.whatsapp_already_sent(new.id, 'booking_confirmation') then
    perform private.whatsapp_guest_call(new.property_id, 'booking_confirmation', new.id);
  end if;
  return new;
end $$;
create trigger reservations_whatsapp_confirmation
  after insert or update of status on public.reservations
  for each row execute function private.reservation_whatsapp_confirmation();

-- ---------------------------------------------------------------------------
-- 5. Envois quotidiens (rappel veille d'arrivée, bienvenue, demande d'avis)
-- ---------------------------------------------------------------------------
create or replace function private.whatsapp_daily()
returns void language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  -- Rappel d'enregistrement : arrivées de demain
  for r in
    select res.id, res.property_id
    from reservations res
    join properties p on p.id = res.property_id and p.whatsapp_enabled
    where res.status = 'confirmed'
      and res.guest_phone is not null
      and res.check_in = current_date + 1
      and not private.whatsapp_already_sent(res.id, 'checkin_reminder')
  loop
    perform private.whatsapp_guest_call(r.property_id, 'checkin_reminder', r.id);
  end loop;

  -- Bienvenue : arrivées du jour
  for r in
    select res.id, res.property_id
    from reservations res
    join properties p on p.id = res.property_id and p.whatsapp_enabled
    where res.status = 'confirmed'
      and res.guest_phone is not null
      and res.check_in = current_date
      and not private.whatsapp_already_sent(res.id, 'welcome')
  loop
    perform private.whatsapp_guest_call(r.property_id, 'welcome', r.id);
  end loop;

  -- Demande d'avis : départs d'hier, si le voyageur n'a pas déjà laissé d'avis
  for r in
    select res.id, res.property_id
    from reservations res
    join properties p on p.id = res.property_id and p.whatsapp_enabled
    where res.status = 'confirmed'
      and res.guest_phone is not null
      and res.check_out = current_date - 1
      and not exists (select 1 from reviews rv where rv.reservation_id = res.id)
      and not private.whatsapp_already_sent(res.id, 'review_request')
  loop
    perform private.whatsapp_guest_call(r.property_id, 'review_request', r.id);
  end loop;
end $$;
revoke execute on function private.whatsapp_daily() from public, anon, authenticated;

-- Tous les jours à 8 h UTC (9 h au Maroc)
select cron.schedule('riadivo-whatsapp-daily', '0 8 * * *', 'select private.whatsapp_daily()');

-- ---------------------------------------------------------------------------
-- 6. Envoi manuel de test (propriétaire) : vérifier un modèle Meta approuvé
-- ---------------------------------------------------------------------------
create or replace function public.whatsapp_guest_test(p_property uuid, p_reservation uuid, p_type text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if p_type not in ('booking_confirmation', 'checkin_reminder', 'welcome', 'review_request') then
    raise exception 'unknown type';
  end if;
  if not exists (select 1 from reservations where id = p_reservation and property_id = p_property and guest_phone is not null) then
    raise exception 'no phone';
  end if;
  perform private.whatsapp_guest_call(p_property, p_type, p_reservation);
end $$;
revoke execute on function public.whatsapp_guest_test(uuid, uuid, text) from public, anon;
grant execute on function public.whatsapp_guest_test(uuid, uuid, text) to authenticated;
