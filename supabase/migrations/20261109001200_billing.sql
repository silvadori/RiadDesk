-- Abonnements RiadDesk : pack Gratuit / Pro, paiement par virement bancaire ou CashPlus, validation manuelle

-- ---------------------------------------------------------------------------
-- Administrateurs de la plateforme (l'éditeur de RiadDesk) et réglages publics
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from platform_admins where user_id = auth.uid()) $$;
grant execute on function private.is_platform_admin() to authenticated, anon;

create policy "admins read admins" on public.platform_admins for select using (private.is_platform_admin());

-- Coordonnées de paiement (RIB, CashPlus) et tarifs, lisibles par les utilisateurs connectés
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
create policy "signed-in read settings" on public.platform_settings for select to authenticated using (true);
create policy "admins write settings" on public.platform_settings for all using (private.is_platform_admin()) with check (private.is_platform_admin());

insert into public.platform_settings (key, value) values
  ('pricing', '{"pro_monthly_mad": 299, "pro_yearly_mad": 2990, "free_max_rooms": 3}'),
  ('payment', '{"bank_name": "", "account_holder": "", "rib": "", "swift": "", "cashplus_name": "", "cashplus_phone": "", "whatsapp": ""}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Abonnement par riad (pas de ligne = pack Gratuit)
-- ---------------------------------------------------------------------------
create type public.plan as enum ('free', 'pro');
create type public.sub_status as enum ('active', 'pending_payment', 'expired');
create type public.billing_cycle as enum ('monthly', 'yearly');
create type public.payment_method as enum ('transfer', 'cashplus');

create table public.subscriptions (
  property_id uuid primary key references public.properties(id) on delete cascade,
  plan public.plan not null default 'free',
  status public.sub_status not null default 'active',
  billing public.billing_cycle,
  payment_method public.payment_method,
  amount_mad numeric(10,2),
  payment_reference text unique,
  proof_path text,
  proof_uploaded_at timestamptz,
  requested_at timestamptz,
  current_period_end date,
  activated_at timestamptz,
  activated_by uuid references auth.users(id) on delete set null,
  admin_note text,
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();
alter table public.subscriptions enable row level security;
create policy "members read subscription" on public.subscriptions
  for select using (private.is_member(property_id) or private.is_platform_admin());

-- Le riad a-t-il le pack Pro actif ?
create or replace function private.is_pro(p_property uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from subscriptions
    where property_id = p_property and plan = 'pro' and status = 'active'
      and (current_period_end is null or current_period_end >= current_date)
  )
$$;
grant execute on function private.is_pro(uuid) to authenticated, anon;

-- Demande de passage au Pro (le propriétaire choisit la période et le moyen de paiement)
create or replace function public.request_pro(p_property uuid, p_billing public.billing_cycle, p_method public.payment_method)
returns json language plpgsql security definer set search_path = public
as $$
declare
  v_pricing jsonb := (select value from platform_settings where key = 'pricing');
  v_amount numeric := case when p_billing = 'yearly' then (v_pricing->>'pro_yearly_mad')::numeric else (v_pricing->>'pro_monthly_mad')::numeric end;
  v_ref text;
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if private.is_pro(p_property) then raise exception 'already pro'; end if;
  select payment_reference into v_ref from subscriptions where property_id = p_property;
  v_ref := coalesce(v_ref, 'RD-' || upper(substr(md5(p_property::text || clock_timestamp()::text), 1, 6)));
  insert into subscriptions (property_id, plan, status, billing, payment_method, amount_mad, payment_reference, requested_at)
  values (p_property, 'pro', 'pending_payment', p_billing, p_method, v_amount, v_ref, now())
  on conflict (property_id) do update
    set plan = 'pro', status = 'pending_payment', billing = excluded.billing, payment_method = excluded.payment_method,
        amount_mad = excluded.amount_mad, payment_reference = coalesce(subscriptions.payment_reference, excluded.payment_reference),
        requested_at = now();
  return (select row_to_json(s) from subscriptions s where s.property_id = p_property);
end $$;

-- Reçu de paiement envoyé (le fichier est déjà dans le bucket payment-proofs)
create or replace function public.submit_payment_proof(p_property uuid, p_path text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if p_path not like p_property::text || '/%' then raise exception 'invalid path'; end if;
  update subscriptions set proof_path = p_path, proof_uploaded_at = now()
  where property_id = p_property and status = 'pending_payment';
end $$;

-- Revenir au pack Gratuit (annuler une demande en attente)
create or replace function public.cancel_pro_request(p_property uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  update subscriptions set plan = 'free', status = 'active' where property_id = p_property and status = 'pending_payment';
end $$;

-- Validation par l'éditeur de RiadDesk après réception du virement / CashPlus
create or replace function public.admin_activate_pro(p_property uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare v_billing public.billing_cycle; v_end date;
begin
  if not private.is_platform_admin() then raise exception 'forbidden'; end if;
  select billing, current_period_end into v_billing, v_end from subscriptions where property_id = p_property;
  v_end := greatest(coalesce(v_end, current_date), current_date) + case when v_billing = 'yearly' then interval '1 year' else interval '1 month' end;
  update subscriptions set plan = 'pro', status = 'active', current_period_end = v_end, activated_at = now(),
                           activated_by = auth.uid(), admin_note = p_note
  where property_id = p_property;
end $$;

create or replace function public.admin_set_free(p_property uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_platform_admin() then raise exception 'forbidden'; end if;
  update subscriptions set plan = 'free', status = 'active', admin_note = p_note where property_id = p_property;
end $$;

-- Liste pour l'écran d'administration
create or replace function public.admin_subscriptions()
returns table (property_id uuid, property_name text, city text, owner_email text, rooms bigint, plan public.plan, status public.sub_status,
               billing public.billing_cycle, payment_method public.payment_method, amount_mad numeric, payment_reference text,
               proof_path text, proof_uploaded_at timestamptz, requested_at timestamptz, current_period_end date, admin_note text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.city,
         (select u.email from property_members m join auth.users u on u.id = m.user_id where m.property_id = p.id and m.role = 'owner' limit 1)::text,
         (select count(*) from rooms r where r.property_id = p.id),
         coalesce(s.plan, 'free'), coalesce(s.status, 'active'), s.billing, s.payment_method, s.amount_mad, s.payment_reference,
         s.proof_path, s.proof_uploaded_at, s.requested_at, s.current_period_end, s.admin_note
  from properties p left join subscriptions s on s.property_id = p.id
  where private.is_platform_admin()
  order by (s.status = 'pending_payment') desc nulls last, s.requested_at desc nulls last, p.created_at desc
$$;

revoke execute on function public.request_pro(uuid, public.billing_cycle, public.payment_method) from public, anon;
revoke execute on function public.submit_payment_proof(uuid, text) from public, anon;
revoke execute on function public.cancel_pro_request(uuid) from public, anon;
revoke execute on function public.admin_activate_pro(uuid, text) from public, anon;
revoke execute on function public.admin_set_free(uuid, text) from public, anon;
revoke execute on function public.admin_subscriptions() from public, anon;
grant execute on function public.request_pro(uuid, public.billing_cycle, public.payment_method) to authenticated;
grant execute on function public.submit_payment_proof(uuid, text) to authenticated;
grant execute on function public.cancel_pro_request(uuid) to authenticated;
grant execute on function public.admin_activate_pro(uuid, text) to authenticated;
grant execute on function public.admin_set_free(uuid, text) to authenticated;
grant execute on function public.admin_subscriptions() to authenticated;

-- Reçus de paiement : bucket privé, dossier = property_id
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
create policy "owners upload payment proofs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'payment-proofs' and private.is_owner(((storage.foldername(name))[1])::uuid));
create policy "owners and admins read payment proofs" on storage.objects
  for select to authenticated
  using (bucket_id = 'payment-proofs' and (private.is_owner(((storage.foldername(name))[1])::uuid) or private.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- Limites du pack Gratuit
-- ---------------------------------------------------------------------------
-- 1. Connexion Booking.com / Expedia (calendriers importés) : Pro uniquement
drop policy "owners write feeds" on public.ical_feeds;
create policy "owners write feeds (pro)" on public.ical_feeds
  for all using (exists (select 1 from public.rooms r where r.id = room_id and private.is_owner(r.property_id)))
  with check (exists (select 1 from public.rooms r where r.id = room_id and private.is_owner(r.property_id) and private.is_pro(r.property_id)));

-- 2. Nombre de chambres limité en Gratuit
create or replace function private.check_room_limit()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_max int := coalesce((select (value->>'free_max_rooms')::int from platform_settings where key = 'pricing'), 3);
begin
  if not private.is_pro(new.property_id)
     and (select count(*) from rooms where property_id = new.property_id) >= v_max then
    raise exception 'free plan room limit (%)', v_max using errcode = 'P0001', hint = 'upgrade_pro';
  end if;
  return new;
end $$;
create trigger rooms_free_limit before insert on public.rooms
  for each row execute function private.check_room_limit();

-- ---------------------------------------------------------------------------
-- Premier client : Riad Dar EL Assafir passe en Pro (12 mois) ; son propriétaire administre la plateforme
-- ---------------------------------------------------------------------------
insert into public.subscriptions (property_id, plan, status, billing, current_period_end, activated_at, admin_note)
select id, 'pro', 'active', 'yearly', current_date + interval '1 year', now(), 'Premier client — offert'
from public.properties where name = 'Riad Dar EL Assafir'
on conflict (property_id) do nothing;

insert into public.platform_admins (user_id)
select id from auth.users where email = 'adilyounes1@gmail.com'
on conflict do nothing;
