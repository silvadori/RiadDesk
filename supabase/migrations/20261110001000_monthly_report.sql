-- Rapport mensuel : occupation, chiffre d'affaires, prix moyen, RevPAR, dépenses, résultat, avis, maintenance.
-- Calculé à la demande (page Rapports) ; le 1er de chaque mois, notification « rapport disponible ».

create or replace function public.monthly_report(p_property uuid, p_month date)
returns json language plpgsql stable security definer set search_path = public
as $$
declare
  ms date := date_trunc('month', p_month)::date;
  me date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_days int := (me - ms);
  v_rooms int;
  r json;
begin
  if not (private.can(p_property, 'stats') or private.can(p_property, 'accounting')) then raise exception 'forbidden'; end if;
  select count(*) into v_rooms from rooms where property_id = p_property;

  with stays as (
    select r.*, greatest(0, least(r.check_out, me) - greatest(r.check_in, ms)) as nights_in,
           (r.check_out - r.check_in) as nights_total
    from reservations r
    where r.property_id = p_property and r.status = 'confirmed' and r.check_in < me and r.check_out > ms
  ),
  rev as (
    select coalesce(sum(nights_in), 0) as nights,
           coalesce(sum(amount_mad * nights_in / nullif(nights_total, 0)), 0) as revenue,
           count(*) filter (where check_in >= ms and check_in < me) as arrivals,
           coalesce(avg(nights_total) filter (where check_in >= ms and check_in < me), 0) as avg_stay,
           coalesce(sum(guests) filter (where check_in >= ms and check_in < me), 0) as guests
    from stays
  ),
  blocked as (
    select coalesce(sum(greatest(0, least(check_out, me) - greatest(check_in, ms))), 0) as nights
    from reservations where property_id = p_property and status = 'blocked' and check_in < me and check_out > ms
  ),
  by_source as (
    select coalesce(json_agg(json_build_object('source', source, 'revenue', round(rv, 2), 'nights', n) order by rv desc), '[]'::json) as j
    from (select source::text, sum(amount_mad * nights_in / nullif(nights_total, 0)) as rv, sum(nights_in) as n from stays group by source) s
  ),
  by_room as (
    select coalesce(json_agg(json_build_object('room', name, 'revenue', round(rv, 2), 'nights', n,
                                               'occupancy', round(100.0 * n / nullif(v_days, 0), 1)) order by rv desc), '[]'::json) as j
    from (select rm.name, coalesce(sum(s.amount_mad * s.nights_in / nullif(s.nights_total, 0)), 0) as rv, coalesce(sum(s.nights_in), 0) as n
          from rooms rm left join stays s on s.room_id = rm.id where rm.property_id = p_property group by rm.id, rm.name) x
  ),
  extras as (
    select coalesce(sum(quantity * unit_price_mad), 0) as total
    from reservation_extras where property_id = p_property and occurred_on >= ms and occurred_on < me
  ),
  cash as (
    select coalesce(sum(amount_mad) filter (where kind = 'expense'), 0) as expenses,
           coalesce(sum(amount_mad) filter (where kind = 'income'), 0) as income
    from cash_movements where property_id = p_property and occurred_on >= ms and occurred_on < me
  ),
  exp_cat as (
    select coalesce(json_agg(json_build_object('category', coalesce(category, 'other'), 'amount', a) order by a desc), '[]'::json) as j
    from (select category, sum(amount_mad) as a from cash_movements
          where property_id = p_property and kind = 'expense' and occurred_on >= ms and occurred_on < me group by category) c
  ),
  payroll as (
    select coalesce(sum(monthly_salary_mad), 0) as total from staff
    where property_id = p_property and active and (hired_on is null or hired_on < me)
  ),
  rv as (
    select count(*) as n, round(avg(rating), 2) as avg,
           count(*) filter (where rating >= 4) as happy, count(*) filter (where rating < 4) as unhappy
    from reviews where property_id = p_property and created_at >= ms and created_at < me
  ),
  mt as (
    select count(*) filter (where created_at >= ms and created_at < me) as opened,
           count(*) filter (where resolved_at >= ms and resolved_at < me) as resolved,
           coalesce(sum(cost_mad) filter (where resolved_at >= ms and resolved_at < me), 0) as cost,
           count(*) filter (where status <> 'done') as open_now
    from maintenance_tickets where property_id = p_property
  ),
  canc as (
    select count(*) as n from reservations
    where property_id = p_property and status = 'cancelled' and check_in >= ms and check_in < me
  )
  select json_build_object(
    'month', to_char(ms, 'YYYY-MM'), 'days', v_days, 'rooms', v_rooms,
    'available_nights', v_rooms * v_days - (select nights from blocked),
    'blocked_nights', (select nights from blocked),
    'nights', (select nights from rev),
    'occupancy', round(100.0 * (select nights from rev) / nullif(v_rooms * v_days - (select nights from blocked), 0), 1),
    'room_revenue', round((select revenue from rev), 2),
    'adr', round((select revenue from rev) / nullif((select nights from rev), 0), 2),
    'revpar', round((select revenue from rev) / nullif(v_rooms * v_days, 0), 2),
    'arrivals', (select arrivals from rev), 'guests', (select guests from rev),
    'avg_stay', round((select avg_stay from rev), 1), 'cancellations', (select n from canc),
    'extras', round((select total from extras), 2),
    'expenses', round((select expenses from cash), 2), 'cash_income', round((select income from cash), 2),
    'payroll', round((select total from payroll), 2),
    'result', round((select revenue from rev) + (select total from extras) - (select expenses from cash) - (select total from payroll), 2),
    'by_source', (select j from by_source), 'by_room', (select j from by_room), 'expenses_by_category', (select j from exp_cat),
    'reviews', (select json_build_object('count', n, 'avg', avg, 'happy', happy, 'unhappy', unhappy) from rv),
    'maintenance', (select json_build_object('opened', opened, 'resolved', resolved, 'cost', cost, 'open_now', open_now) from mt)
  ) into r;
  return r;
end $$;
revoke execute on function public.monthly_report(uuid, date) from public, anon;
grant execute on function public.monthly_report(uuid, date) to authenticated;

-- Le 1er du mois : notification « rapport du mois précédent disponible » (propriétaires et accès statistiques)
create or replace function private.send_monthly_reports()
returns void language plpgsql security definer set search_path = public
as $$
declare p record; v_month date := (date_trunc('month', now()) - interval '1 month')::date; v_rev numeric; v_occ numeric; v_rooms int;
begin
  for p in select id from properties loop
    select count(*) into v_rooms from rooms where property_id = p.id;
    if v_rooms = 0 then continue; end if;
    select coalesce(sum(r.amount_mad * greatest(0, least(r.check_out, (v_month + interval '1 month')::date) - greatest(r.check_in, v_month))
                        / nullif(r.check_out - r.check_in, 0)), 0),
           coalesce(sum(greatest(0, least(r.check_out, (v_month + interval '1 month')::date) - greatest(r.check_in, v_month))), 0)
      into v_rev, v_occ
    from reservations r
    where r.property_id = p.id and r.status = 'confirmed' and r.check_in < (v_month + interval '1 month')::date and r.check_out > v_month;
    perform private.notify_property(p.id, 'monthly_report',
      jsonb_build_object('month', to_char(v_month, 'YYYY-MM'), 'revenue', round(v_rev),
                         'occupancy', round(100.0 * v_occ / nullif(v_rooms * extract(day from (v_month + interval '1 month' - interval '1 day'))::int, 0))),
      '/reports?month=' || to_char(v_month, 'YYYY-MM'));
  end loop;
end $$;

-- Notifications : le rapport va aux personnes qui ont les statistiques
create or replace function private.notify_property(p_property uuid, p_type text, p_data jsonb, p_link text, p_scope text default 'members')
returns void language plpgsql security definer set search_path = public
as $$
declare r record; v_module text;
begin
  v_module := case
    when p_type in ('booking_request', 'sheet_booking', 'booking_cancelled', 'sync_error') then 'planning'
    when p_type in ('hk_issue', 'hk_done', 'hk_rejected') then 'housekeeping'
    when p_type = 'service_request' then 'services'
    when p_type in ('review', 'review_low') then 'reviews'
    when p_type = 'stock_low' then 'stock'
    when p_type = 'monthly_report' then 'stats'
    else null end;
  for r in select user_id, role, permissions from property_members
           where property_id = p_property and (p_scope = 'members' or role = 'owner')
             and user_id is distinct from auth.uid()
  loop
    if r.role = 'owner' or v_module is null or v_module = any(r.permissions)
       or (p_type = 'hk_issue' and 'maintenance' = any(r.permissions)) then
      perform private.notify_user(r.user_id, p_property, p_type, p_data, p_link);
    end if;
  end loop;
end $$;

-- Tâche planifiée : le 1er de chaque mois à 8 h UTC (9 h au Maroc)
create extension if not exists pg_cron;
select cron.schedule('riaddesk-monthly-report', '0 8 1 * *', 'select private.send_monthly_reports()');
