-- Essai gratuit : chaque nouveau riad démarre avec 15 jours de pack Pro offerts.
-- À la fin de l'essai, le riad repasse automatiquement aux limites du pack Gratuit
-- (is_pro devient faux dès que current_period_end est dépassée).

alter table public.subscriptions add column is_trial boolean not null default false;

-- Pro actif = payé ou en essai ; pendant l'essai, une demande de paiement en attente ne coupe pas l'accès
create or replace function private.is_pro(p_property uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from subscriptions
    where property_id = p_property and plan = 'pro'
      and (status = 'active' or (is_trial and status = 'pending_payment'))
      and (current_period_end is null or current_period_end >= current_date)
  )
$$;

-- Nouveau riad -> essai Pro de 15 jours (aujourd'hui inclus)
create or replace function private.start_trial()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into subscriptions (property_id, plan, status, is_trial, current_period_end, activated_at, admin_note)
  values (new.id, 'pro', 'active', true, current_date + 14, now(), 'Essai gratuit 15 jours')
  on conflict (property_id) do nothing;
  return new;
end $$;
create trigger properties_start_trial after insert on public.properties
  for each row execute function private.start_trial();

-- Passage au Pro payant : possible pendant l'essai
create or replace function public.request_pro(p_property uuid, p_billing public.billing_cycle, p_method public.payment_method)
returns json language plpgsql security definer set search_path = public
as $$
declare
  v_pricing jsonb := (select value from platform_settings where key = 'pricing');
  v_amount numeric := case when p_billing = 'yearly' then (v_pricing->>'pro_yearly_mad')::numeric else (v_pricing->>'pro_monthly_mad')::numeric end;
  v_ref text;
  v_trial boolean := coalesce((select is_trial from subscriptions where property_id = p_property), false);
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if private.is_pro(p_property) and not v_trial then raise exception 'already pro'; end if;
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

-- Annuler la demande : retour à l'essai s'il court encore, sinon au Gratuit
create or replace function public.cancel_pro_request(p_property uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  update subscriptions
     set plan = case when is_trial and current_period_end >= current_date then 'pro'::public.plan else 'free'::public.plan end,
         status = 'active'
   where property_id = p_property and status = 'pending_payment';
end $$;

-- Validation du paiement : fin de l'essai, les jours d'essai restants sont conservés
create or replace function public.admin_activate_pro(p_property uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare v_billing public.billing_cycle; v_end date;
begin
  if not private.is_platform_admin() then raise exception 'forbidden'; end if;
  select billing, current_period_end into v_billing, v_end from subscriptions where property_id = p_property;
  v_end := greatest(coalesce(v_end, current_date), current_date) + case when v_billing = 'yearly' then interval '1 year' else interval '1 month' end;
  update subscriptions set plan = 'pro', status = 'active', is_trial = false, current_period_end = v_end, activated_at = now(),
                           activated_by = auth.uid(), admin_note = p_note
  where property_id = p_property;
end $$;

create or replace function public.admin_set_free(p_property uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_platform_admin() then raise exception 'forbidden'; end if;
  update subscriptions set plan = 'free', status = 'active', is_trial = false, admin_note = p_note where property_id = p_property;
end $$;

-- Liste Admin : + essai et date d'inscription
drop function public.admin_subscriptions();
create function public.admin_subscriptions()
returns table (property_id uuid, property_name text, city text, owner_email text, rooms bigint, plan public.plan, status public.sub_status,
               billing public.billing_cycle, payment_method public.payment_method, amount_mad numeric, payment_reference text,
               proof_path text, proof_uploaded_at timestamptz, requested_at timestamptz, current_period_end date, admin_note text,
               is_trial boolean, signed_up_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.city,
         (select u.email from property_members m join auth.users u on u.id = m.user_id where m.property_id = p.id and m.role = 'owner' limit 1)::text,
         (select count(*) from rooms r where r.property_id = p.id),
         coalesce(s.plan, 'free'), coalesce(s.status, 'active'), s.billing, s.payment_method, s.amount_mad, s.payment_reference,
         s.proof_path, s.proof_uploaded_at, s.requested_at, s.current_period_end, s.admin_note,
         coalesce(s.is_trial, false), p.created_at
  from properties p left join subscriptions s on s.property_id = p.id
  where private.is_platform_admin()
  order by (s.status = 'pending_payment') desc nulls last, s.requested_at desc nulls last, p.created_at desc
$$;
revoke execute on function public.admin_subscriptions() from public, anon;
grant execute on function public.admin_subscriptions() to authenticated;
