-- Connexion Zoho Books (synchronisation RiadDesk -> Zoho : factures, paiements, dépenses)

-- Jetons Zoho : jamais lisibles depuis l'app (aucune policy) ; seules les Edge Functions (service role) y accèdent
create table public.zoho_connections (
  property_id uuid primary key references public.properties(id) on delete cascade,
  accounts_server text not null,
  api_domain text not null,
  refresh_token text not null,
  access_token text,
  access_expires_at timestamptz,
  organization_id text,
  organization_name text,
  -- correspondances de comptes (plan comptable Zoho)
  expense_account_id text,
  cash_account_id text,       -- "payé par" pour les dépenses en espèces
  bank_account_id text,       -- "payé par" pour les dépenses par carte / TPE
  deposit_account_id text,    -- compte de dépôt des paiements clients
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text
);
alter table public.zoho_connections enable row level security;

create table public.zoho_oauth_states (
  state text primary key,
  property_id uuid not null references public.properties(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  return_url text not null,
  created_at timestamptz not null default now()
);
alter table public.zoho_oauth_states enable row level security;

create table public.zoho_sync_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  entity text not null,          -- invoice | payment | expense | void | connection
  entity_id uuid,
  label text,
  ok boolean not null,
  message text,
  created_at timestamptz not null default now()
);
create index zoho_sync_log_property on public.zoho_sync_log (property_id, created_at desc);
alter table public.zoho_sync_log enable row level security;
create policy "owners read zoho log" on public.zoho_sync_log
  for select using (private.is_owner(property_id));

-- Identifiants Zoho sur nos objets
alter table public.invoices
  add column zoho_invoice_id text,
  add column zoho_customer_id text,
  add column zoho_payment_id text,
  add column zoho_voided boolean not null default false,
  add column zoho_synced_at timestamptz;
alter table public.cash_movements
  add column zoho_expense_id text,
  add column zoho_synced_at timestamptz;

-- État de la connexion pour l'app (sans aucun jeton)
create or replace function public.zoho_status(p_property uuid)
returns json language sql stable security definer set search_path = public
as $$
  select case when not private.is_owner(p_property) then null else (
    select json_build_object(
      'connected', true,
      'organization_id', c.organization_id,
      'organization_name', c.organization_name,
      'accounts_server', c.accounts_server,
      'expense_account_id', c.expense_account_id,
      'cash_account_id', c.cash_account_id,
      'bank_account_id', c.bank_account_id,
      'deposit_account_id', c.deposit_account_id,
      'connected_at', c.connected_at,
      'last_sync_at', c.last_sync_at,
      'last_error', c.last_error,
      'pending_invoices', (select count(*) from invoices i where i.property_id = p_property and i.status <> 'cancelled' and i.zoho_invoice_id is null),
      'pending_payments', (select count(*) from invoices i where i.property_id = p_property and i.status = 'paid' and i.zoho_payment_id is null),
      'pending_expenses', (select count(*) from cash_movements m where m.property_id = p_property and m.kind = 'expense' and m.zoho_expense_id is null)
    ) from zoho_connections c where c.property_id = p_property
  ) end;
$$;
revoke execute on function public.zoho_status(uuid) from public, anon;
grant execute on function public.zoho_status(uuid) to authenticated;
