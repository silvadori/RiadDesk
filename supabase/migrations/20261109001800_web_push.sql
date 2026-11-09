-- Web Push : alertes même navigateur fermé.
-- Chaque notification insérée déclenche l'Edge Function send-push (via pg_net),
-- qui chiffre et envoie le message aux appareils abonnés de l'utilisateur.

create extension if not exists pg_net with schema extensions;

-- Appareils abonnés (un navigateur = un endpoint)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  lang text not null default 'fr',
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "users manage own push subscriptions" on public.push_subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Configuration serveur (clés VAPID privées, secret du déclencheur) : aucune politique,
-- lisible uniquement par la clé service (Edge Functions) et les fonctions security definer.
create table public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_keys jsonb,            -- { publicKey: JWK, privateKey: JWK }
  hook_secret text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  function_url text not null default 'https://sqqsumrmwtanutwbirrk.supabase.co/functions/v1/send-push'
);
alter table public.push_config enable row level security;
insert into public.push_config (id) values (1) on conflict do nothing;

-- Clé publique VAPID lisible par l'app (renseignée avec les clés)
insert into public.platform_settings (key, value) values ('push', '{"public_key": ""}')
on conflict (key) do nothing;

-- Envoi : uniquement si l'utilisateur a au moins un appareil abonné
create or replace function private.push_notification()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_cfg push_config;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select * into v_cfg from push_config where id = 1;
  if v_cfg.vapid_keys is null then return new; end if;
  perform net.http_post(
    url := v_cfg.function_url,
    body := jsonb_build_object('id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    timeout_milliseconds := 10000
  );
  return new;
end $$;
create trigger notifications_push after insert on public.notifications
  for each row execute function private.push_notification();

-- Notification de test envoyée à soi-même (bouton dans Paramètres → Notifications)
create or replace function public.send_test_push()
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into notifications (user_id, type, data, link)
  values (auth.uid(), 'push_test', '{}', '/settings?tab=notifications');
end $$;
revoke execute on function public.send_test_push() from public, anon;
grant execute on function public.send_test_push() to authenticated;

-- Enregistre l'appareil pour l'utilisateur connecté (un navigateur partagé passe au dernier compte connecté)
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_lang text, p_user_agent text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, lang, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, coalesce(nullif(p_lang, ''), 'fr'), left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        lang = excluded.lang, user_agent = excluded.user_agent;
end $$;
revoke execute on function public.register_push_subscription(text, text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text, text) to authenticated;
