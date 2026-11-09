-- Admin : fixer librement le pack d'un riad (Gratuit, Essai Pro, Pro) et sa date de fin
create or replace function public.admin_set_plan(
  p_property uuid,
  p_plan text,                         -- 'free' | 'trial' | 'pro'
  p_end date default null,             -- fin de l'essai ou du Pro (null = sans fin pour le Pro)
  p_billing public.billing_cycle default null,
  p_note text default null
)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_plan not in ('free', 'trial', 'pro') then raise exception 'invalid plan'; end if;
  if p_plan = 'trial' and p_end is null then raise exception 'trial needs an end date'; end if;

  insert into subscriptions (property_id, plan, status, is_trial, billing, current_period_end, activated_at, activated_by, admin_note)
  values (p_property,
          case when p_plan = 'free' then 'free'::public.plan else 'pro'::public.plan end,
          'active', p_plan = 'trial', p_billing,
          case when p_plan = 'free' then null else p_end end,
          now(), auth.uid(), nullif(trim(p_note), ''))
  on conflict (property_id) do update
    set plan = excluded.plan, status = 'active', is_trial = excluded.is_trial,
        billing = coalesce(excluded.billing, subscriptions.billing),
        current_period_end = excluded.current_period_end,
        activated_at = now(), activated_by = auth.uid(), admin_note = excluded.admin_note;
end $$;
revoke execute on function public.admin_set_plan(uuid, text, date, public.billing_cycle, text) from public, anon;
grant execute on function public.admin_set_plan(uuid, text, date, public.billing_cycle, text) to authenticated;
