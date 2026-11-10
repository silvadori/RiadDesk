-- Maintenance : registre des pannes (tickets), artisans, entretien périodique.
-- Lien avec les réclamations de l'app ménage, le blocage des chambres et la caisse.

create table public.contractors (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  trade text not null default 'other' check (trade in ('plumber', 'electrician', 'ac', 'carpenter', 'painter', 'mason', 'locksmith', 'appliance', 'other')),
  phone text check (phone is null or length(phone) <= 40),
  notes text check (notes is null or length(notes) <= 500),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index contractors_property on public.contractors (property_id);
alter table public.contractors enable row level security;
create policy "members manage contractors" on public.contractors for all using (private.is_member(property_id)) with check (private.is_member(property_id));

create table public.maintenance_tickets (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  area text check (area is null or length(area) <= 80),                 -- parties communes : patio, terrasse…
  category text not null default 'other' check (category in ('leak', 'plumbing', 'electric', 'ac', 'water_heater', 'broken', 'appliance', 'painting', 'wifi', 'other')),
  title text not null check (length(title) between 1 and 160),
  description text check (description is null or length(description) <= 2000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'urgent')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'waiting', 'done')),
  contractor_id uuid references public.contractors(id) on delete set null,
  cost_mad numeric(10,2) check (cost_mad is null or cost_mad >= 0),
  due_on date,
  reported_by text check (reported_by is null or length(reported_by) <= 120),
  hk_photo_id uuid unique references public.hk_photos(id) on delete set null,   -- réclamation d'origine (app ménage)
  block_id uuid references public.reservations(id) on delete set null,           -- chambre bloquée pendant la réparation
  cash_movement_id uuid references public.cash_movements(id) on delete set null, -- dépense enregistrée en caisse
  resolution text check (resolution is null or length(resolution) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  resolved_at timestamptz
);
create index maintenance_tickets_property on public.maintenance_tickets (property_id, status, created_at desc);
create index maintenance_tickets_room on public.maintenance_tickets (room_id);
create index maintenance_tickets_contractor on public.maintenance_tickets (contractor_id);
create index maintenance_tickets_block on public.maintenance_tickets (block_id);
create index maintenance_tickets_cash on public.maintenance_tickets (cash_movement_id);
alter table public.maintenance_tickets enable row level security;
create policy "members manage tickets" on public.maintenance_tickets for all using (private.is_member(property_id)) with check (private.is_member(property_id));

-- Dates de début / de résolution tenues à jour selon le statut
create or replace function private.maintenance_ticket_touch()
returns trigger language plpgsql set search_path = public
as $$
begin
  new.updated_at := now();
  if new.status = 'in_progress' and new.started_at is null then new.started_at := now(); end if;
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then new.resolved_at := now(); end if;
  if new.status <> 'done' then new.resolved_at := null; end if;
  return new;
end $$;
create trigger maintenance_tickets_touch before insert or update on public.maintenance_tickets
  for each row execute function private.maintenance_ticket_touch();

-- Ticket réparé : la réclamation de l'app ménage d'origine est close
create or replace function private.maintenance_ticket_done()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.status = 'done' and old.status <> 'done' and new.hk_photo_id is not null then
    update hk_photos set resolved = true where id = new.hk_photo_id;
  end if;
  return new;
end $$;
create trigger maintenance_tickets_done after update of status on public.maintenance_tickets
  for each row execute function private.maintenance_ticket_done();

-- Réclamation technique dans l'app ménage (fuite, casse, électricité, autre) => ticket automatique
create or replace function private.hk_issue_to_ticket()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_room uuid;
begin
  if new.kind <> 'issue' or coalesce(new.category, 'other') not in ('leak', 'broken', 'electric', 'other') then return new; end if;
  select room_id into v_room from hk_tasks where id = new.task_id;
  insert into maintenance_tickets (property_id, room_id, category, title, description, priority, reported_by, hk_photo_id)
  values (new.property_id, v_room, coalesce(new.category, 'other'),
          case coalesce(new.category, 'other') when 'leak' then 'Fuite' when 'broken' then 'Casse' when 'electric' then 'Électricité' else 'Réclamation' end
            || coalesce(' — ' || left(nullif(trim(new.note), ''), 100), ''),
          nullif(trim(new.note), ''), case when new.category in ('leak', 'electric') then 'urgent' else 'normal' end,
          new.author_name, new.id)
  on conflict (hk_photo_id) do nothing;
  return new;
end $$;
create trigger hk_photos_to_ticket after insert on public.hk_photos
  for each row execute function private.hk_issue_to_ticket();

-- Entretien périodique (filtres de clim, détartrage du chauffe-eau, traitement des boiseries…)
create table public.maintenance_plans (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  title text not null check (length(title) between 1 and 160),
  room_id uuid references public.rooms(id) on delete set null,
  every_days int not null check (every_days between 1 and 1095),
  last_done date,
  notes text check (notes is null or length(notes) <= 500),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index maintenance_plans_property on public.maintenance_plans (property_id);
create index maintenance_plans_room on public.maintenance_plans (room_id);
alter table public.maintenance_plans enable row level security;
create policy "members manage plans" on public.maintenance_plans for all using (private.is_member(property_id)) with check (private.is_member(property_id));
