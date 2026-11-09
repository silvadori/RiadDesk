-- Support : conversation sur un même ticket (le client peut répondre, le ticket se rouvre)

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.support_requests(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null default auth.uid(),
  is_admin boolean not null default false,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_messages_request on public.support_messages (request_id, created_at);
alter table public.support_messages enable row level security;

create policy "read thread" on public.support_messages for select using (
  private.is_platform_admin()
  or exists (select 1 from support_requests r where r.id = request_id and r.user_id = auth.uid())
);
-- client : uniquement sur ses propres tickets, jamais en tant qu'admin
create policy "customer replies" on public.support_messages for insert to authenticated with check (
  not is_admin and author_id = auth.uid()
  and exists (select 1 from support_requests r where r.id = request_id and r.user_id = auth.uid())
);
create policy "admin replies" on public.support_messages for insert to authenticated with check (
  is_admin and author_id = auth.uid() and private.is_platform_admin()
);

-- Reprise des réponses déjà envoyées
insert into public.support_messages (request_id, author_id, is_admin, body, created_at)
select id, null, true, admin_reply, updated_at from public.support_requests where admin_reply is not null;

-- Nouveau message : statut du ticket + notification de l'autre partie
create or replace function private.on_support_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare r support_requests;
begin
  select * into r from support_requests where id = new.request_id;
  if new.is_admin then
    update support_requests set status = 'answered', admin_reply = new.body where id = r.id;
  else
    update support_requests set status = 'open' where id = r.id;
    perform private.notify_admins('support_new', jsonb_build_object('subject', r.subject, 'email', r.user_email), '/admin');
  end if;
  return new;
end $$;
create trigger support_messages_after_insert after insert on public.support_messages
  for each row execute function private.on_support_message();
