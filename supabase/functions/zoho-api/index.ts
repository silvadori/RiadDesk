// API Zoho Books de RiadDesk (appelée par l'app, utilisateur connecté et propriétaire du riad).
// Actions : status-config | auth-url | accounts | organizations | save-settings | sync | disconnect
// Secrets requis : ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const REDIRECT_URI = Deno.env.get('ZOHO_REDIRECT_URI') ?? `${SUPABASE_URL}/functions/v1/zoho-callback`
const SCOPES = [
  'ZohoBooks.contacts.CREATE',
  'ZohoBooks.contacts.READ',
  'ZohoBooks.invoices.CREATE',
  'ZohoBooks.invoices.READ',
  'ZohoBooks.invoices.UPDATE',
  'ZohoBooks.customerpayments.CREATE',
  'ZohoBooks.expenses.CREATE',
  'ZohoBooks.expenses.UPDATE',
  'ZohoBooks.settings.READ',
  'ZohoBooks.accountants.READ',
].join(',')
const BATCH = 25 // limite par synchronisation (Zoho : ~100 requêtes / minute)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

interface Conn {
  property_id: string
  accounts_server: string
  api_domain: string
  refresh_token: string
  access_token: string | null
  access_expires_at: string | null
  organization_id: string | null
  expense_account_id: string | null
  cash_account_id: string | null
  bank_account_id: string | null
  deposit_account_id: string | null
}

class ZohoError extends Error {}

async function accessToken(admin: SupabaseClient, c: Conn) {
  if (c.access_token && c.access_expires_at && new Date(c.access_expires_at).getTime() > Date.now() + 60_000) return c.access_token
  const res = await fetch(`${c.accounts_server}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: c.refresh_token,
      client_id: Deno.env.get('ZOHO_CLIENT_ID')!,
      client_secret: Deno.env.get('ZOHO_CLIENT_SECRET')!,
    }),
  })
  const tok = await res.json().catch(() => ({}))
  if (!tok.access_token) throw new ZohoError(`Zoho refuse le renouvellement du jeton (${tok.error ?? res.status}). Reconnectez Zoho Books.`)
  c.access_token = tok.access_token
  c.access_expires_at = new Date(Date.now() + (Number(tok.expires_in ?? 3600) - 60) * 1000).toISOString()
  await admin.from('zoho_connections').update({ access_token: c.access_token, access_expires_at: c.access_expires_at }).eq('property_id', c.property_id)
  return c.access_token
}

async function zoho(
  admin: SupabaseClient,
  c: Conn,
  method: string,
  path: string,
  opts: { query?: Record<string, string>; body?: unknown; form?: FormData; noOrg?: boolean } = {},
) {
  const token = await accessToken(admin, c)
  const url = new URL(`${c.api_domain}/books/v3${path}`)
  if (!opts.noOrg) {
    if (!c.organization_id) throw new ZohoError('Aucune organisation Zoho Books sélectionnée')
    url.searchParams.set('organization_id', c.organization_id)
  }
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v)
  const headers: Record<string, string> = { Authorization: `Zoho-oauthtoken ${token}` }
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  const res = await fetch(url, { method, headers, body })
  const data = await res.json().catch(() => ({ code: res.status, message: res.statusText }))
  if (data.code !== 0) throw new ZohoError(data.message ?? `Erreur Zoho ${res.status}`)
  return data
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: auth } = await admin.auth.getUser(jwt)
    if (!auth.user) return json({ error: 'non connecté' }, 401)

    const body = await req.json().catch(() => ({}))
    const action: string = body.action
    const propertyId: string = body.property_id
    const { data: member } = await admin
      .from('property_members')
      .select('role')
      .eq('property_id', propertyId)
      .eq('user_id', auth.user.id)
      .maybeSingle()
    if (member?.role !== 'owner') return json({ error: 'réservé au propriétaire du riad' }, 403)

    const configured = !!Deno.env.get('ZOHO_CLIENT_ID') && !!Deno.env.get('ZOHO_CLIENT_SECRET')
    if (action === 'status-config') return json({ configured, redirect_uri: REDIRECT_URI })
    if (!configured) return json({ error: 'ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET non configurés sur Supabase' }, 400)

    if (action === 'auth-url') {
      const returnUrl = String(body.return_url ?? '')
      if (!/^https?:\/\/[^\s]+$/.test(returnUrl)) return json({ error: 'return_url invalide' }, 400)
      const state = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '')
      await admin.from('zoho_oauth_states').delete().lt('created_at', new Date(Date.now() - 3600_000).toISOString())
      const { error } = await admin.from('zoho_oauth_states').insert({ state, property_id: propertyId, user_id: auth.user.id, return_url: returnUrl })
      if (error) return json({ error: error.message }, 500)
      const u = new URL('https://accounts.zoho.com/oauth/v2/auth')
      u.search = new URLSearchParams({
        scope: SCOPES,
        client_id: Deno.env.get('ZOHO_CLIENT_ID')!,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        access_type: 'offline',
        prompt: 'consent',
        state,
      }).toString()
      return json({ url: u.toString() })
    }

    const { data: conn } = await admin.from('zoho_connections').select('*').eq('property_id', propertyId).maybeSingle()
    if (!conn) return json({ error: 'Zoho Books non connecté' }, 400)
    const c = conn as Conn

    if (action === 'organizations') {
      const data = await zoho(admin, c, 'GET', '/organizations', { noOrg: true })
      return json({ organizations: (data.organizations ?? []).map((o: { organization_id: string; name: string; currency_code: string }) => ({ id: o.organization_id, name: o.name, currency: o.currency_code })) })
    }

    if (action === 'accounts') {
      const data = await zoho(admin, c, 'GET', '/chartofaccounts', { query: { filter_by: 'AccountType.Active' } })
      return json({
        accounts: (data.chartofaccounts ?? []).map((a: { account_id: string; account_name: string; account_type: string }) => ({
          id: a.account_id,
          name: a.account_name,
          type: a.account_type,
        })),
      })
    }

    if (action === 'save-settings') {
      const patch: Record<string, string | null> = {}
      for (const k of ['organization_id', 'organization_name', 'expense_account_id', 'cash_account_id', 'bank_account_id', 'deposit_account_id']) {
        if (k in body) patch[k] = body[k] ? String(body[k]) : null
      }
      const { error } = await admin.from('zoho_connections').update(patch).eq('property_id', propertyId)
      return error ? json({ error: error.message }, 500) : json({ ok: true })
    }

    if (action === 'disconnect') {
      await fetch(`${c.accounts_server}/oauth/v2/token/revoke?token=${encodeURIComponent(c.refresh_token)}`, { method: 'POST' }).catch(() => null)
      await admin.from('zoho_connections').delete().eq('property_id', propertyId)
      await admin.from('zoho_sync_log').insert({ property_id: propertyId, entity: 'connection', ok: true, message: 'déconnecté' })
      return json({ ok: true })
    }

    if (action === 'sync') return json(await sync(admin, c))
    return json({ error: 'action inconnue' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, e instanceof ZohoError ? 400 : 500)
  }
})

// ---------------------------------------------------------------------------
// Synchronisation RiadDesk -> Zoho Books
// ---------------------------------------------------------------------------
async function sync(admin: SupabaseClient, c: Conn) {
  const pid = c.property_id
  const result = { invoices: 0, payments: 0, voids: 0, expenses: 0, errors: 0, remaining: false }
  const log = (entity: string, entity_id: string, label: string, ok: boolean, message: string) =>
    admin.from('zoho_sync_log').insert({ property_id: pid, entity, entity_id, label, ok, message })

  // Taxes Zoho : taux % -> tax_id
  const taxData = await zoho(admin, c, 'GET', '/settings/taxes')
  const taxes = new Map<number, string>()
  for (const t of taxData.taxes ?? []) taxes.set(Number(t.tax_percentage), String(t.tax_id))
  const taxFor = (rate: number | null) => (rate ? taxes.get(Number(rate)) : undefined)

  const customerCache = new Map<string, string>()
  async function customerId(name: string, address: string | null) {
    const key = name.trim().toLowerCase()
    if (customerCache.has(key)) return customerCache.get(key)!
    const found = await zoho(admin, c, 'GET', '/contacts', { query: { contact_name: name.trim(), contact_type: 'customer' } })
    let id = found.contacts?.[0]?.contact_id as string | undefined
    if (!id) {
      const created = await zoho(admin, c, 'POST', '/contacts', {
        body: { contact_name: name.trim(), contact_type: 'customer', ...(address ? { billing_address: { address } } : {}) },
      })
      id = created.contact.contact_id as string
    }
    customerCache.set(key, id)
    return id
  }

  // 1. Factures émises / payées pas encore envoyées
  const { data: invoices } = await admin
    .from('invoices')
    .select('*')
    .eq('property_id', pid)
    .neq('status', 'cancelled')
    .is('zoho_invoice_id', null)
    .order('issued_on')
    .limit(BATCH)
  for (const inv of invoices ?? []) {
    try {
      const cust = await customerId(inv.customer_name, inv.customer_address)
      const missingTax = new Set<number>()
      const lineItems = (inv.lines as { label: string; quantity: number; unit_ttc: number; vat_rate: number }[]).map((l) => {
        const tax_id = taxFor(l.vat_rate)
        if (l.vat_rate && !tax_id) missingTax.add(l.vat_rate)
        return { name: l.label.slice(0, 100), description: l.label, rate: Number(l.unit_ttc), quantity: Number(l.quantity), ...(tax_id ? { tax_id } : {}) }
      })
      if (Number(inv.tourist_tax) > 0) lineItems.push({ name: 'Taxe de séjour', description: 'Taxe de séjour', rate: Number(inv.tourist_tax), quantity: 1 })
      const created = await zoho(admin, c, 'POST', '/invoices', {
        query: { ignore_auto_number_generation: 'true' },
        body: { customer_id: cust, invoice_number: inv.number, date: inv.issued_on, is_inclusive_tax: true, reference_number: 'RiadDesk', line_items: lineItems, notes: inv.notes ?? undefined },
      })
      const zid = created.invoice.invoice_id as string
      await zoho(admin, c, 'POST', `/invoices/${zid}/status/sent`)
      await admin.from('invoices').update({ zoho_invoice_id: zid, zoho_customer_id: cust, zoho_synced_at: new Date().toISOString() }).eq('id', inv.id)
      inv.zoho_invoice_id = zid
      inv.zoho_customer_id = cust
      result.invoices++
      await log('invoice', inv.id, inv.number, true, missingTax.size ? `envoyée — taux TVA absents dans Zoho : ${[...missingTax].join(', ')} %` : 'envoyée')
    } catch (e) {
      result.errors++
      await log('invoice', inv.id, inv.number, false, (e as Error).message)
    }
  }

  // 2. Paiements des factures payées
  const { data: paid } = await admin
    .from('invoices')
    .select('*')
    .eq('property_id', pid)
    .eq('status', 'paid')
    .not('zoho_invoice_id', 'is', null)
    .is('zoho_payment_id', null)
    .limit(BATCH)
  for (const inv of paid ?? []) {
    try {
      const pay = await zoho(admin, c, 'POST', '/customerpayments', {
        body: {
          customer_id: inv.zoho_customer_id,
          payment_mode: 'cash',
          amount: Number(inv.total_ttc),
          date: inv.issued_on,
          reference_number: inv.number,
          invoices: [{ invoice_id: inv.zoho_invoice_id, amount_applied: Number(inv.total_ttc) }],
          ...(c.deposit_account_id ? { account_id: c.deposit_account_id } : {}),
        },
      })
      await admin.from('invoices').update({ zoho_payment_id: pay.payment.payment_id, zoho_synced_at: new Date().toISOString() }).eq('id', inv.id)
      result.payments++
      await log('payment', inv.id, inv.number, true, 'paiement enregistré')
    } catch (e) {
      result.errors++
      await log('payment', inv.id, inv.number, false, (e as Error).message)
    }
  }

  // 3. Factures annulées déjà envoyées -> "void" dans Zoho
  const { data: cancelled } = await admin
    .from('invoices')
    .select('*')
    .eq('property_id', pid)
    .eq('status', 'cancelled')
    .not('zoho_invoice_id', 'is', null)
    .eq('zoho_voided', false)
    .limit(BATCH)
  for (const inv of cancelled ?? []) {
    try {
      await zoho(admin, c, 'POST', `/invoices/${inv.zoho_invoice_id}/status/void`)
      await admin.from('invoices').update({ zoho_voided: true, zoho_synced_at: new Date().toISOString() }).eq('id', inv.id)
      result.voids++
      await log('void', inv.id, inv.number, true, 'annulée (void)')
    } catch (e) {
      result.errors++
      await log('void', inv.id, inv.number, false, (e as Error).message)
    }
  }

  // 4. Dépenses de la caisse
  const { data: expenses } = await admin
    .from('cash_movements')
    .select('*')
    .eq('property_id', pid)
    .eq('kind', 'expense')
    .is('zoho_expense_id', null)
    .order('occurred_on')
    .limit(BATCH)
  if ((expenses ?? []).length && !c.expense_account_id) {
    await log('expense', pid, '—', false, 'Choisissez le compte de dépenses Zoho avant de synchroniser les dépenses')
    result.errors++
  } else {
    for (const m of expenses ?? []) {
      try {
        const paidThrough = m.method === 'card' ? c.bank_account_id : c.cash_account_id
        const tax_id = taxFor(m.vat_rate)
        const created = await zoho(admin, c, 'POST', '/expenses', {
          body: {
            account_id: c.expense_account_id,
            ...(paidThrough ? { paid_through_account_id: paidThrough } : {}),
            date: m.occurred_on,
            amount: Number(m.amount_mad),
            description: String(m.label).slice(0, 100),
            reference_number: (m.category ?? 'RiadDesk').slice(0, 100),
            ...(tax_id ? { tax_id, is_inclusive_tax: true } : {}),
          },
        })
        const zid = created.expense.expense_id as string
        // justificatif (photo) si présent
        if (m.receipt_path) {
          const file = await admin.storage.from('receipts').download(m.receipt_path)
          if (file.data) {
            const form = new FormData()
            form.append('receipt', file.data, m.receipt_path.split('/').pop() ?? 'receipt.jpg')
            await zoho(admin, c, 'POST', `/expenses/${zid}/receipt`, { form }).catch(() => null)
          }
        }
        await admin.from('cash_movements').update({ zoho_expense_id: zid, zoho_synced_at: new Date().toISOString() }).eq('id', m.id)
        result.expenses++
        await log('expense', m.id, m.label, true, 'dépense créée')
      } catch (e) {
        result.errors++
        await log('expense', m.id, m.label, false, (e as Error).message)
      }
    }
  }

  result.remaining = [invoices, paid, cancelled, expenses].some((x) => (x ?? []).length === BATCH)
  await admin
    .from('zoho_connections')
    .update({ last_sync_at: new Date().toISOString(), last_error: result.errors ? `${result.errors} erreur(s) — voir le journal` : null })
    .eq('property_id', pid)
  return result
}
