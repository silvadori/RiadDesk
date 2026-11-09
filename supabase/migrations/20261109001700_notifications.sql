-- Notifications in-app : une ligne par destinataire, rendue côté client dans sa langue (type + data)

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid references public.properties(id) on delete cascade,
  type text not null,
  data jsonb not null default '{}',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;
alter table public.notifications enable row level security;
create policy "users read own notifications" on public.notifications for select using (user_id = auth.uid());
create policy "users mark own notifications" on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "users delete own notifications" on public.notifications for delete using (user_id = auth.uid());

-- Préférences : types désactivés par utilisateur
create table public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  disabled_types text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
create policy "users manage own prefs" on public.notification_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Temps réel (les règles d'accès s'appliquent aussi aux abonnements realtime)
alter publication supabase_realtime add table public.notifications;

-- ---------------------------------------------------------------------------
-- Envoi
-- ---------------------------------------------------------------------------
create or replace function private.notify_user(p_user uuid, p_property uuid, p_type text, p_data jsonb, p_link text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_user is null then return; end if;
  if exists (select 1 from notification_prefs where user_id = p_user and p_type = any(disabled_types)) then return; end if;
  -- anti-rafale : même type, même contenu, non lu, dans l'heure
  if exists (select 1 from notifications where user_id = p_user and type = p_type and data = p_data and read_at is null
             and created_at > now() - interval '1 hour') then return; end if;
  insert into notifications (user_id, property_id, type, data, link) values (p_user, p_property, p_type, p_data, p_link);
end $$;

-- p_scope : 'members' (tout le riad) ou 'owners' ; l'auteur de l'action n'est pas notifié
create or replace function private.notify_property(p_property uuid, p_type text, p_data jsonb, p_link text, p_scope text default 'members')
returns void language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  for r in select user_id from property_members
           where property_id = p_property and (p_scope = 'members' or role = 'owner')
             and user_id is distinct from auth.uid()
  loop
    perform private.notify_user(r.user_id, p_property, p_type, p_data, p_link);
  end loop;
end $$;

create or replace function private.notify_admins(p_type text, p_data jsonb, p_link text)
returns void language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  for r in select user_id from platform_admins loop
    perform private.notify_user(r.user_id, null, p_type, p_data, p_link);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Déclencheurs
-- ---------------------------------------------------------------------------
-- Réservations : demande du site web, ajout depuis le Google Sheet, annulation
create or replace function private.notify_reservation()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_room text := (select name from rooms where id = new.room_id);
  v_data jsonb := jsonb_build_object('guest', new.guest_name, 'room', v_room, 'check_in', new.check_in, 'check_out', new.check_out);
  v_origin text := coalesce(nullif(current_setting('app.origin', true), ''), 'app');
begin
  if tg_op = 'INSERT' then
    if v_origin = 'sheet' then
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
create trigger reservations_notify after insert or update of status on public.reservations
  for each row execute function private.notify_reservation();

-- Ménage : réclamation, chambre terminée, chambre refusée au contrôle
create or replace function private.notify_hk_photo()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.kind = 'issue' then
    perform private.notify_property(new.property_id, 'hk_issue',
      jsonb_build_object('room', (select r.name from hk_tasks t join rooms r on r.id = t.room_id where t.id = new.task_id),
                         'category', new.category, 'note', new.note, 'author', new.author_name),
      '/housekeeping');
  end if;
  return new;
end $$;
create trigger hk_photos_notify after insert on public.hk_photos
  for each row execute function private.notify_hk_photo();

create or replace function private.notify_hk_task()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_room text := (select name from rooms where id = new.room_id);
begin
  if new.finished_at is not null and old.finished_at is null then
    perform private.notify_property(new.property_id, 'hk_done', jsonb_build_object('room', v_room, 'cleaner', new.cleaner_name), '/housekeeping');
  end if;
  if new.result = 'rejected' and old.result is distinct from 'rejected' then
    perform private.notify_property(new.property_id, 'hk_rejected',
      jsonb_build_object('room', v_room, 'supervisor', new.supervisor_name, 'note', new.supervisor_note), '/housekeeping');
  end if;
  return new;
end $$;
create trigger hk_tasks_notify after update on public.hk_tasks
  for each row execute function private.notify_hk_task();

-- Erreurs de synchronisation (Google Sheet, Zoho Books) : propriétaires
create or replace function private.notify_sync_error()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not new.ok then
    perform private.notify_property(new.property_id, 'sync_error',
      jsonb_build_object('source', case when tg_table_name = 'zoho_sync_log' then 'zoho' else 'sheet' end),
      case when tg_table_name = 'zoho_sync_log' then '/accounting?tab=zoho' else '/planning' end, 'owners');
  end if;
  return new;
end $$;
create trigger sheet_sync_log_notify after insert on public.sheet_sync_log for each row execute function private.notify_sync_error();
create trigger zoho_sync_log_notify after insert on public.zoho_sync_log for each row execute function private.notify_sync_error();

-- Support : nouvelle demande (admins), réponse (auteur)
create or replace function private.notify_support()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_admins('support_new', jsonb_build_object('subject', new.subject, 'email', new.user_email), '/admin');
  elsif new.admin_reply is not null and new.admin_reply is distinct from old.admin_reply then
    perform private.notify_user(new.user_id, new.property_id, 'support_reply', jsonb_build_object('subject', new.subject), '/support');
  end if;
  return new;
end $$;
create trigger support_requests_notify after insert or update on public.support_requests
  for each row execute function private.notify_support();

-- Abonnement : reçu envoyé (admins), Pro activé (propriétaires)
create or replace function private.notify_subscription()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_name text := (select name from properties where id = new.property_id);
begin
  if new.proof_uploaded_at is not null and new.proof_uploaded_at is distinct from old.proof_uploaded_at then
    perform private.notify_admins('payment_proof', jsonb_build_object('property', v_name, 'reference', new.payment_reference, 'amount', new.amount_mad), '/admin');
  end if;
  if new.plan = 'pro' and new.status = 'active' and (old.status is distinct from 'active' or old.plan is distinct from 'pro'
     or new.current_period_end is distinct from old.current_period_end) then
    perform private.notify_property(new.property_id, 'pro_activated', jsonb_build_object('until', new.current_period_end), '/settings?tab=subscription', 'owners');
  end if;
  return new;
end $$;
create trigger subscriptions_notify after update on public.subscriptions
  for each row execute function private.notify_subscription();

revoke execute on function private.notify_user(uuid, uuid, text, jsonb, text) from public, anon, authenticated;
revoke execute on function private.notify_property(uuid, text, jsonb, text, text) from public, anon, authenticated;
revoke execute on function private.notify_admins(text, jsonb, text) from public, anon, authenticated;
