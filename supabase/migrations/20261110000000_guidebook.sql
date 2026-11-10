-- Livret d'accueil numérique : une page par riad, ouverte par le voyageur via un lien secret
create table public.guidebooks (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  published boolean not null default true,
  content jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.guidebooks enable row level security;
create policy "members read guidebook" on public.guidebooks for select using (private.is_member(property_id));
create policy "owners write guidebook" on public.guidebooks for insert with check (private.is_owner(property_id));
create policy "owners update guidebook" on public.guidebooks for update using (private.is_owner(property_id)) with check (private.is_owner(property_id));
create trigger guidebooks_touch before update on public.guidebooks for each row execute function public.touch_updated_at();

-- Lecture publique (sans compte) : uniquement avec le lien secret et si le livret est publié
create or replace function public.guidebook_public(p_token text)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object('property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone, 'content', g.content)
  from guidebooks g join properties p on p.id = g.property_id
  where g.token = p_token and g.published and length(p_token) >= 16
$$;
revoke execute on function public.guidebook_public(text) from public;
grant execute on function public.guidebook_public(text) to anon, authenticated;
