-- Nouvelle panne : notification dans l'app (et push) + alerte WhatsApp au propriétaire (API WhatsApp Business de Meta).

-- Réglages WhatsApp du riad (propriétaire)
create table public.whatsapp_settings (
  property_id uuid primary key references public.properties(id) on delete cascade,
  enabled boolean not null default false,
  phone text check (phone is null or phone ~ '^[1-9][0-9]{7,14}$'),   -- format international sans « + » (ex. 212612345678)
  notify_maintenance boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_settings enable row level security;
create policy "owners manage whatsapp settings" on public.whatsapp_settings for all
  using (private.is_owner(property_id)) with check (private.is_owner(property_id));

-- Journal des envois (pour voir si l'alerte est bien partie)
create table public.whatsapp_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  event text not null,
  status text not null check (status in ('sent', 'error')),
  detail text,
  created_at timestamptz not null default now()
);
create index whatsapp_log_property on public.whatsapp_log (property_id, created_at desc);
alter table public.whatsapp_log enable row level security;
create policy "owners read whatsapp log" on public.whatsapp_log for select using (private.is_owner(property_id));

-- Appel de la fonction serveur send-whatsapp (même secret que les notifications push)
create or replace function private.whatsapp_call(p_property uuid, p_event text, p_ticket uuid)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare v_cfg push_config;
begin
  select * into v_cfg from push_config where id = 1;
  if v_cfg.hook_secret is null then return; end if;
  perform net.http_post(
    url := replace(v_cfg.function_url, '/send-push', '/send-whatsapp'),
    body := jsonb_build_object('property_id', p_property, 'event', p_event, 'ticket_id', p_ticket),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    timeout_milliseconds := 10000
  );
end $$;

-- Nouvelle panne
create or replace function private.maintenance_ticket_new()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_room text; ws whatsapp_settings;
begin
  select name into v_room from rooms where id = new.room_id;
  -- notification dans l'app (celles de l'app ménage sont déjà signalées par « Réclamation »)
  if new.hk_photo_id is null then
    perform private.notify_property(new.property_id, 'maintenance_new',
      jsonb_build_object('title', new.title, 'room', coalesce(v_room, new.area, ''), 'priority', new.priority, 'author', coalesce(new.reported_by, '')),
      '/maintenance?ticket=' || new.id);
  end if;
  -- WhatsApp au propriétaire, sauf s'il a créé la panne lui-même
  select * into ws from whatsapp_settings where property_id = new.property_id;
  if ws.enabled and ws.notify_maintenance and ws.phone is not null
     and not exists (select 1 from property_members where property_id = new.property_id and user_id = auth.uid() and role = 'owner') then
    perform private.whatsapp_call(new.property_id, 'maintenance_new', new.id);
  end if;
  return new;
end $$;
create trigger maintenance_tickets_new after insert on public.maintenance_tickets
  for each row execute function private.maintenance_ticket_new();

-- Bouton « Envoyer un test » (propriétaire)
create or replace function public.whatsapp_test(p_property uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  if not exists (select 1 from whatsapp_settings where property_id = p_property and phone is not null) then raise exception 'no phone'; end if;
  perform private.whatsapp_call(p_property, 'test', null);
end $$;
revoke execute on function public.whatsapp_test(uuid) from public, anon;
grant execute on function public.whatsapp_test(uuid) to authenticated;

-- La nouvelle panne va aux personnes qui ont la maintenance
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
    when p_type = 'maintenance_new' then 'maintenance'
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
