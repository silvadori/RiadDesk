-- Comptes collaborateurs : rôle (gérant, réception, comptable, gouvernante) et accès par module,
-- invitations par lien, droits appliqués par la base (RLS) et pas seulement par le menu.
--
-- Modules : planning (tableau de bord, planning, réservations), messages (messages, livret),
-- cash, housekeeping, maintenance, accounting, staff (RH, salaires), rooms, services, reviews,
-- pricing, website, stats. Le propriétaire a tout, plus utilisateurs, réglages du riad et abonnement.

alter table public.property_members
  add column job text check (job is null or job in ('manager', 'reception', 'accountant', 'housekeeping', 'custom')),
  add column permissions text[] not null default '{}' check (permissions <@ array[
    'planning', 'messages', 'cash', 'housekeeping', 'maintenance', 'accounting', 'staff', 'rooms',
    'services', 'reviews', 'pricing', 'website', 'stats']::text[]);

-- Accès d'un utilisateur à un module du riad
create or replace function private.can(p_property uuid, p_module text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from property_members
    where property_id = p_property and user_id = (select auth.uid())
      and (role = 'owner' or p_module = any(permissions))
  );
$$;
revoke execute on function private.can(uuid, text) from public, anon;
grant execute on function private.can(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------
create table public.property_invites (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  full_name text check (full_name is null or length(full_name) <= 120),
  job text not null check (job in ('manager', 'reception', 'accountant', 'housekeeping', 'custom')),
  permissions text[] not null default '{}' check (permissions <@ array[
    'planning', 'messages', 'cash', 'housekeeping', 'maintenance', 'accounting', 'staff', 'rooms',
    'services', 'reviews', 'pricing', 'website', 'stats']::text[]),
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid
);
create index property_invites_property on public.property_invites (property_id);
alter table public.property_invites enable row level security;
create policy "owners manage invites" on public.property_invites for all
  using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- Page d'invitation (avant connexion) : riad, rôle, e-mail attendu
create or replace function public.invite_info(p_token text)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object('property', p.name, 'city', p.city, 'job', i.job, 'email', i.email, 'full_name', i.full_name,
                           'expired', i.expires_at < now(), 'accepted', i.accepted_at is not null)
  from property_invites i join properties p on p.id = i.property_id
  where i.token = p_token and length(p_token) >= 24
$$;
revoke execute on function public.invite_info(text) from public;
grant execute on function public.invite_info(text) to anon, authenticated;

-- Acceptation : réservée au compte dont l'e-mail est celui de l'invitation
create or replace function public.accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare i property_invites; v_email text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into i from property_invites where token = p_token and length(p_token) >= 24 for update;
  if i.id is null then raise exception 'invite not found'; end if;
  if i.accepted_at is not null then
    if i.accepted_by = auth.uid() then return i.property_id; end if;
    raise exception 'invite already used';
  end if;
  if i.expires_at < now() then raise exception 'invite expired'; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is distinct from lower(i.email) then raise exception 'wrong account' using hint = i.email; end if;
  -- déjà propriétaire de ce riad : on ne réduit pas ses droits
  if exists (select 1 from property_members where property_id = i.property_id and user_id = auth.uid() and role = 'owner') then
    raise exception 'already owner';
  end if;
  insert into property_members (property_id, user_id, role, job, permissions)
  values (i.property_id, auth.uid(), 'staff', i.job, i.permissions)
  on conflict (property_id, user_id) do update set job = excluded.job, permissions = excluded.permissions;
  update property_invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
  return i.property_id;
end $$;
revoke execute on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;

-- Liste des utilisateurs du riad avec leur e-mail (propriétaire seulement)
create or replace function public.team_members(p_property uuid)
returns table (user_id uuid, email text, full_name text, role text, job text, permissions text[], created_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  return query
    select m.user_id, u.email::text,
           nullif(trim(coalesce(u.raw_user_meta_data->>'first_name', '') || ' ' || coalesce(u.raw_user_meta_data->>'last_name', '')), ''),
           m.role::text, m.job, m.permissions, m.created_at
    from property_members m join auth.users u on u.id = m.user_id
    where m.property_id = p_property
    order by (m.role = 'owner') desc, m.created_at;
end $$;
revoke execute on function public.team_members(uuid) from public, anon;
grant execute on function public.team_members(uuid) to authenticated;

-- Modifier le rôle / les accès d'un collaborateur (jamais ceux d'un propriétaire)
create or replace function public.set_member_access(p_property uuid, p_user uuid, p_job text, p_permissions text[])
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  update property_members set job = p_job, permissions = coalesce(p_permissions, '{}')
  where property_id = p_property and user_id = p_user and role <> 'owner';
  if not found then raise exception 'member not found'; end if;
end $$;
revoke execute on function public.set_member_access(uuid, uuid, text, text[]) from public, anon;
grant execute on function public.set_member_access(uuid, uuid, text, text[]) to authenticated;

-- Retirer un collaborateur (jamais un propriétaire, ni soi-même)
create or replace function public.remove_member(p_property uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'cannot remove yourself'; end if;
  delete from property_members where property_id = p_property and user_id = p_user and role <> 'owner';
  if not found then raise exception 'member not found'; end if;
end $$;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

-- Le collaborateur peut quitter un riad de lui-même
create or replace function public.leave_property(p_property uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from property_members where property_id = p_property and user_id = auth.uid() and role <> 'owner';
end $$;
revoke execute on function public.leave_property(uuid) from public, anon;
grant execute on function public.leave_property(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Droits par module dans la base
-- ---------------------------------------------------------------------------
-- Les membres ne gèrent plus les membres directement (fonctions ci-dessus) ; les propriétaires si.

-- Réservations : lecture pour tous les membres, écriture planning (ou maintenance pour les blocages)
drop policy "members all reservations" on public.reservations;
create policy "members read reservations" on public.reservations for select using (private.is_member(property_id));
create policy "planning writes reservations" on public.reservations for insert
  with check (private.can(property_id, 'planning') or (status = 'blocked' and private.can(property_id, 'maintenance')));
create policy "planning updates reservations" on public.reservations for update
  using (private.can(property_id, 'planning') or (status = 'blocked' and private.can(property_id, 'maintenance')))
  with check (private.can(property_id, 'planning') or (status = 'blocked' and private.can(property_id, 'maintenance')));
create policy "planning deletes reservations" on public.reservations for delete
  using (private.can(property_id, 'planning') or (status = 'blocked' and private.can(property_id, 'maintenance')));

-- Caisse
drop policy "members all cash" on public.cash_movements;
create policy "cash module" on public.cash_movements for all
  using (private.can(property_id, 'cash') or private.can(property_id, 'accounting'))
  with check (private.can(property_id, 'cash') or private.can(property_id, 'accounting'));

-- Factures : comptabilité, caisse ou réception (facture au départ)
drop policy "members insert invoices" on public.invoices;
drop policy "members read invoices" on public.invoices;
drop policy "members update invoices" on public.invoices;
create policy "invoices read" on public.invoices for select
  using (private.can(property_id, 'accounting') or private.can(property_id, 'cash') or private.can(property_id, 'planning'));
create policy "invoices insert" on public.invoices for insert
  with check (private.can(property_id, 'accounting') or private.can(property_id, 'cash') or private.can(property_id, 'planning'));
create policy "invoices update" on public.invoices for update
  using (private.can(property_id, 'accounting') or private.can(property_id, 'cash'))
  with check (private.can(property_id, 'accounting') or private.can(property_id, 'cash'));

-- Relevés bancaires
drop policy "owners all statements" on public.statement_lines;
create policy "accounting statements" on public.statement_lines for all
  using (private.can(property_id, 'accounting')) with check (private.can(property_id, 'accounting'));

-- RH et salaires
drop policy "owners all staff" on public.staff;
create policy "staff module" on public.staff for all using (private.can(property_id, 'staff')) with check (private.can(property_id, 'staff'));
drop policy "owners all leaves" on public.staff_leaves;
create policy "staff module leaves" on public.staff_leaves for all
  using (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')))
  with check (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')));
drop policy "owners all shift overrides" on public.staff_shift_overrides;
create policy "staff module overrides" on public.staff_shift_overrides for all
  using (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')))
  with check (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')));
drop policy "owners all payroll adjustments" on public.payroll_adjustments;
create policy "staff module payroll" on public.payroll_adjustments for all
  using (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')))
  with check (exists (select 1 from staff s where s.id = staff_id and private.can(s.property_id, 'staff')));
drop policy "owners write holidays" on public.holidays;
create policy "staff module holidays" on public.holidays for all
  using (private.can(property_id, 'staff')) with check (private.can(property_id, 'staff'));

-- Messages et livret
drop policy "owners write templates" on public.message_templates;
create policy "messages module templates" on public.message_templates for all
  using (private.can(property_id, 'messages')) with check (private.can(property_id, 'messages'));
drop policy "owners update guidebook" on public.guidebooks;
drop policy "owners write guidebook" on public.guidebooks;
create policy "messages module guidebook insert" on public.guidebooks for insert with check (private.can(property_id, 'messages'));
create policy "messages module guidebook update" on public.guidebooks for update
  using (private.can(property_id, 'messages')) with check (private.can(property_id, 'messages'));

-- Services
drop policy "owners write services" on public.services;
create policy "services module" on public.services for all
  using (private.can(property_id, 'services')) with check (private.can(property_id, 'services'));
drop policy "members manage service requests" on public.service_requests;
create policy "members read service requests" on public.service_requests for select using (private.is_member(property_id));
create policy "services module requests" on public.service_requests for update
  using (private.can(property_id, 'services')) with check (private.can(property_id, 'services'));
create policy "services module requests delete" on public.service_requests for delete using (private.can(property_id, 'services'));

-- Avis
drop policy "owners write review settings" on public.review_settings;
create policy "reviews module settings" on public.review_settings for all
  using (private.can(property_id, 'reviews')) with check (private.can(property_id, 'reviews'));
drop policy "members handle reviews" on public.reviews;
create policy "reviews module handle" on public.reviews for update
  using (private.can(property_id, 'reviews')) with check (private.can(property_id, 'reviews'));

-- Maintenance (la gouvernante crée des pannes depuis le ménage)
drop policy "members manage tickets" on public.maintenance_tickets;
create policy "maintenance module tickets" on public.maintenance_tickets for all
  using (private.can(property_id, 'maintenance') or private.can(property_id, 'housekeeping'))
  with check (private.can(property_id, 'maintenance') or private.can(property_id, 'housekeeping'));
drop policy "members manage plans" on public.maintenance_plans;
create policy "maintenance module plans" on public.maintenance_plans for all
  using (private.can(property_id, 'maintenance')) with check (private.can(property_id, 'maintenance'));
drop policy "members manage contractors" on public.contractors;
create policy "maintenance module contractors" on public.contractors for all
  using (private.can(property_id, 'maintenance')) with check (private.can(property_id, 'maintenance'));

-- Chambres, tarifs, site
drop policy "owners write rooms" on public.rooms;
create policy "rooms module" on public.rooms for all using (private.can(property_id, 'rooms')) with check (private.can(property_id, 'rooms'));
drop policy "owners write rates" on public.room_rates;
create policy "pricing module rates" on public.room_rates for all
  using (exists (select 1 from rooms r where r.id = room_id and private.can(r.property_id, 'pricing')))
  with check (exists (select 1 from rooms r where r.id = room_id and private.can(r.property_id, 'pricing')));
drop policy "owners write pricing" on public.pricing_settings;
create policy "pricing module settings" on public.pricing_settings for all
  using (private.can(property_id, 'pricing')) with check (private.can(property_id, 'pricing'));
drop policy "owners write website" on public.websites;
create policy "website module" on public.websites for all using (private.can(property_id, 'website')) with check (private.can(property_id, 'website'));

-- Lien et code de l'app ménage : propriétaire ou module ménage
create or replace function public.hk_link(p_property uuid, p_regenerate boolean default false)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_token text;
begin
  if not private.can(p_property, 'housekeeping') then raise exception 'forbidden'; end if;
  insert into housekeeping_links (property_id) values (p_property) on conflict (property_id) do nothing;
  if p_regenerate then
    update housekeeping_links set token = encode(gen_random_bytes(18), 'hex') where property_id = p_property;
  end if;
  select token into v_token from housekeeping_links where property_id = p_property;
  return v_token;
end $$;

create or replace function public.hk_set_pin(p_property uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not private.can(p_property, 'housekeeping') then raise exception 'forbidden'; end if;
  if p_pin !~ '^\d{4,8}$' then raise exception 'pin must be 4 to 8 digits'; end if;
  insert into housekeeping_links (property_id) values (p_property) on conflict (property_id) do nothing;
  update housekeeping_links set supervisor_pin_hash = crypt(p_pin, gen_salt('bf')), failed_attempts = 0, locked_until = null
  where property_id = p_property;
end $$;

create or replace function public.services_seed(p_property uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.can(p_property, 'services') then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext('services_seed:' || p_property::text));
  if exists (select 1 from services where property_id = p_property) then return; end if;
  insert into services (property_id, kind, name, description, price_mad, per_person, active, position)
  select p_property, x.kind, x.name, x.description, x.price_mad, x.per_person, x.active, x.position
  from jsonb_to_recordset(p_items) as x(kind text, name jsonb, description jsonb, price_mad numeric, per_person boolean, active boolean, position int)
  limit 20;
end $$;

-- Notifications : chaque collaborateur ne reçoit que celles de ses modules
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
