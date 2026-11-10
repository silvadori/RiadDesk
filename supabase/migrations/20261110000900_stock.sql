-- Stock et achats : linge, produits d'accueil, ménage, petit-déjeuner.
-- Seuil d'alerte, liste de courses, mouvements (achats, consommations, inventaires).

-- Nouveau module de droits « stock »
alter table public.property_members drop constraint property_members_permissions_check;
alter table public.property_members add constraint property_members_permissions_check check (permissions <@ array[
  'planning', 'messages', 'cash', 'housekeeping', 'maintenance', 'stock', 'accounting', 'staff', 'rooms',
  'services', 'reviews', 'pricing', 'website', 'stats']::text[]);
alter table public.property_invites drop constraint property_invites_permissions_check;
alter table public.property_invites add constraint property_invites_permissions_check check (permissions <@ array[
  'planning', 'messages', 'cash', 'housekeeping', 'maintenance', 'stock', 'accounting', 'staff', 'rooms',
  'services', 'reviews', 'pricing', 'website', 'stats']::text[]);
-- gérants : accès au nouveau module ; gouvernantes : le linge et les produits
update public.property_members set permissions = array_append(permissions, 'stock')
where job in ('manager', 'housekeeping') and not ('stock' = any(permissions));

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  category text not null default 'other' check (category in ('linen', 'amenities', 'cleaning', 'breakfast', 'kitchen', 'other')),
  unit text not null default 'piece' check (unit in ('piece', 'kg', 'l', 'pack', 'box', 'roll', 'bottle')),
  quantity numeric(10,2) not null default 0,
  min_quantity numeric(10,2) not null default 0 check (min_quantity >= 0),
  target_quantity numeric(10,2) check (target_quantity is null or target_quantity >= 0),
  unit_cost_mad numeric(10,2) check (unit_cost_mad is null or unit_cost_mad >= 0),
  supplier text check (supplier is null or length(supplier) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stock_items_property on public.stock_items (property_id, category, name);
alter table public.stock_items enable row level security;
create policy "stock module items" on public.stock_items for all
  using (private.can(property_id, 'stock')) with check (private.can(property_id, 'stock'));

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  item_id uuid not null references public.stock_items(id) on delete cascade,
  kind text not null check (kind in ('in', 'out', 'count')),   -- achat / consommation / inventaire
  quantity numeric(10,2) not null check (quantity >= 0),         -- inventaire : quantité comptée
  unit_cost_mad numeric(10,2) check (unit_cost_mad is null or unit_cost_mad >= 0),
  note text check (note is null or length(note) <= 300),
  cash_movement_id uuid references public.cash_movements(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index stock_movements_item on public.stock_movements (item_id, created_at desc);
create index stock_movements_property on public.stock_movements (property_id, created_at desc);
create index stock_movements_cash on public.stock_movements (cash_movement_id);
alter table public.stock_movements enable row level security;
create policy "stock module movements read" on public.stock_movements for select using (private.can(property_id, 'stock'));
create policy "stock module movements insert" on public.stock_movements for insert with check (private.can(property_id, 'stock'));

-- Chaque mouvement met la quantité à jour (le prix d'achat devient le dernier prix connu)
create or replace function private.stock_apply_movement()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from stock_items where id = new.item_id and property_id = new.property_id) then
    raise exception 'item not found';
  end if;
  update stock_items set
    quantity = case new.kind when 'in' then quantity + new.quantity when 'out' then greatest(0, quantity - new.quantity) else new.quantity end,
    unit_cost_mad = case when new.kind = 'in' and new.unit_cost_mad is not null then new.unit_cost_mad else unit_cost_mad end,
    updated_at = now()
  where id = new.item_id;
  return new;
end $$;
create trigger stock_movements_apply after insert on public.stock_movements
  for each row execute function private.stock_apply_movement();

-- Passage sous le seuil : notification (une fois, au franchissement)
create or replace function private.stock_low_notify()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.active and new.min_quantity > 0 and new.quantity <= new.min_quantity and old.quantity > old.min_quantity then
    perform private.notify_property(new.property_id, 'stock_low',
      jsonb_build_object('item', new.name, 'quantity', trim(to_char(new.quantity, 'FM999999990.##')), 'min', trim(to_char(new.min_quantity, 'FM999999990.##'))),
      '/stock?tab=shopping');
  end if;
  return new;
end $$;
create trigger stock_items_low after update of quantity, min_quantity on public.stock_items
  for each row execute function private.stock_low_notify();

-- Notifications : le stock bas va aux personnes qui ont le module stock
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
