-- Aide & support : demandes envoyées depuis l'app, traitées par l'éditeur (écran Admin)

create type public.support_status as enum ('open', 'answered', 'closed');
create type public.support_topic as enum ('bug', 'question', 'billing', 'channels', 'feature', 'other');

create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete set null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_email text,
  topic public.support_topic not null default 'question',
  subject text not null check (length(subject) between 3 and 140),
  message text not null check (length(message) between 5 and 4000),
  page text,
  status public.support_status not null default 'open',
  admin_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger support_requests_touch before update on public.support_requests
  for each row execute function public.touch_updated_at();
create index support_requests_status on public.support_requests (status, created_at desc);
alter table public.support_requests enable row level security;

create policy "users create support requests" on public.support_requests
  for insert to authenticated
  with check (user_id = auth.uid() and (property_id is null or private.is_member(property_id)));
create policy "users read own support requests" on public.support_requests
  for select using (user_id = auth.uid() or private.is_platform_admin());
create policy "admins update support requests" on public.support_requests
  for update using (private.is_platform_admin()) with check (private.is_platform_admin());

-- Coordonnées du support (affichées dans Aide & support)
insert into public.platform_settings (key, value) values
  ('support', '{"email": "", "whatsapp": "", "hours": "Lun – Sam · 9 h – 19 h"}')
on conflict (key) do nothing;
