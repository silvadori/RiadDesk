-- Riadivo : déclaration quotidienne STDN (loi 80-14, art. 36)
-- L'hébergeur télédéclare chaque jour avant 8 h les arrivées, nuitées et départs.
-- Cette migration ajoute :
--   1. les champs du bulletin officiel qui manquaient (décret 2-15-865) :
--      sexe, pays de résidence, nombre d'enfants de moins de 18 ans ;
--   2. la table des déclarations (une ligne par riad et par jour) ;
--   3. un rappel automatique chaque matin à 7 h (heure locale marocaine, GMT+0)
--      pour les riads ayant des arrivées ou départs du jour non encore déclarés.

-- ---------------------------------------------------------------------------
-- 1. Champs manquants du bulletin individuel d'hébergement
-- ---------------------------------------------------------------------------
alter table public.reservation_guests
  add column gender text check (gender in ('M', 'F')),
  add column residence_country text,
  add column children_count int check (children_count is null or children_count >= 0);

-- ---------------------------------------------------------------------------
-- 2. Déclarations quotidiennes STDN
-- ---------------------------------------------------------------------------
create table public.stdn_declarations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  declaration_date date not null,
  declared_at timestamptz not null default now(),
  declared_by uuid references auth.users(id) on delete set null,
  guests_count int not null default 0,
  created_at timestamptz not null default now(),
  unique (property_id, declaration_date)
);

create index stdn_declarations_property_date on public.stdn_declarations (property_id, declaration_date desc);

alter table public.stdn_declarations enable row level security;

-- même règle que les réservations et les fiches : les membres du riad lisent et écrivent
create policy "members all stdn declarations" on public.stdn_declarations
  for all using (private.is_member(property_id)) with check (private.is_member(property_id));

-- ---------------------------------------------------------------------------
-- 3. Rappel du matin (avant l'échéance légale de 8 h)
-- ---------------------------------------------------------------------------
-- Notifications : le rappel STDN va aux collaborateurs du module planning (réception)
create or replace function private.notify_property(p_property uuid, p_type text, p_data jsonb, p_link text, p_scope text default 'members')
returns void language plpgsql security definer set search_path = public
as $$
declare r record; v_module text;
begin
  v_module := case
    when p_type in ('booking_request', 'sheet_booking', 'booking_cancelled', 'sync_error', 'stdn_reminder') then 'planning'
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

-- Pour chaque riad ayant des arrivées ou des départs aujourd'hui et pas encore
-- de déclaration pour la journée : une notification à l'équipe (module planning).
create or replace function private.stdn_reminders()
returns void language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  for r in
    select p.id as property_id,
           count(*) filter (where res.check_in = current_date) as arrivals,
           count(*) filter (where res.check_out = current_date) as departures
    from properties p
    join reservations res
      on res.property_id = p.id
     and res.status not in ('cancelled', 'blocked')
     and (res.check_in = current_date or res.check_out = current_date)
    where not exists (
      select 1 from stdn_declarations d
      where d.property_id = p.id and d.declaration_date = current_date
    )
    group by p.id
  loop
    perform private.notify_property(
      r.property_id,
      'stdn_reminder',
      jsonb_build_object('date', current_date::text, 'arrivals', r.arrivals, 'departures', r.departures),
      '/stdn'
    );
  end loop;
end $$;

revoke execute on function private.stdn_reminders() from public, anon, authenticated;

-- 7 h 00 UTC = 7 h 00 au Maroc (GMT+0 toute l'année) : une heure avant l'échéance de 8 h
select cron.schedule('riadivo-stdn-rappel', '0 7 * * *', 'select private.stdn_reminders()');
