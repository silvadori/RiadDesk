import { format } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Kpi } from '../../components/PageHeader'
import { useApp } from '../../lib/AppContext'
import { supabase } from '../../lib/supabase'
import { confirmDialog } from '../../lib/dialog'

interface Status {
  connected: boolean
  organization_id: string | null
  organization_name: string | null
  accounts_server: string
  expense_account_id: string | null
  cash_account_id: string | null
  bank_account_id: string | null
  deposit_account_id: string | null
  connected_at: string
  last_sync_at: string | null
  last_error: string | null
  pending_invoices: number
  pending_payments: number
  pending_expenses: number
}
interface Account {
  id: string
  name: string
  type: string
}
interface LogRow {
  id: string
  entity: string
  label: string | null
  ok: boolean
  message: string | null
  created_at: string
}

/** Appelle l'Edge Function zoho-api et renvoie le message d'erreur lisible */
async function zohoApi<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('zoho-api', { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const detail = ctx ? await ctx.json().catch(() => null) : null
    throw new Error(detail?.error ?? error.message)
  }
  return data as T
}

const MAPPINGS = [
  { key: 'expense_account_id', types: ['expense', 'cost_of_goods_sold', 'other_expense'] },
  { key: 'cash_account_id', types: ['cash', 'bank', 'other_current_asset'] },
  { key: 'bank_account_id', types: ['bank', 'cash', 'credit_card', 'other_current_asset'] },
  { key: 'deposit_account_id', types: ['bank', 'cash', 'other_current_asset'] },
] as const

export function Zoho() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [params, setParams] = useSearchParams()
  const [config, setConfig] = useState<{ configured: boolean; redirect_uri: string } | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [log, setLog] = useState<LogRow[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [justConnected, setJustConnected] = useState(false)

  const load = useCallback(async () => {
    if (!property) return
    const [cfg, st, lg] = await Promise.all([
      zohoApi<{ configured: boolean; redirect_uri: string }>({ action: 'status-config', property_id: property.id }).catch(() => null),
      supabase.rpc('zoho_status', { p_property: property.id }),
      supabase.from('zoho_sync_log').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(30),
    ])
    setConfig(cfg)
    const s = (st.data as Status) ?? null
    setStatus(s)
    setLog(lg.data ?? [])
    if (s) {
      setMapping({
        expense_account_id: s.expense_account_id ?? '',
        cash_account_id: s.cash_account_id ?? '',
        bank_account_id: s.bank_account_id ?? '',
        deposit_account_id: s.deposit_account_id ?? '',
      })
      zohoApi<{ accounts: Account[] }>({ action: 'accounts', property_id: property.id })
        .then((r) => setAccounts(r.accounts))
        .catch((e) => setMsg({ ok: false, text: e.message }))
    }
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  // Retour de Zoho après l'autorisation
  useEffect(() => {
    const z = params.get('zoho')
    if (!z) return
    setMsg({ ok: z === 'connected', text: t(`zoho.back_${z}`, { defaultValue: z }) })
    if (z === 'connected') setJustConnected(true)
    params.delete('zoho')
    setParams(params, { replace: true })
  }, [params, setParams, t])

  async function connect() {
    if (!property) return
    setBusy('connect')
    try {
      const { url } = await zohoApi<{ url: string }>({
        action: 'auth-url',
        property_id: property.id,
        return_url: `${window.location.origin}/accounting?tab=zoho`,
      })
      window.location.href = url
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
      setBusy(null)
    }
  }

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (!property) return
    setBusy(action)
    setMsg(null)
    try {
      const r = await zohoApi<Record<string, unknown>>({ action, property_id: property.id, ...extra })
      if (action === 'sync') {
        setMsg({
          ok: !r.errors,
          text: t('zoho.syncResult', { invoices: r.invoices, payments: r.payments, voids: r.voids, expenses: r.expenses, errors: r.errors }) + (r.remaining ? ` ${t('zoho.remaining')}` : ''),
        })
      } else setMsg({ ok: true, text: t('acc.saved') })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    }
    setBusy(null)
    load()
  }

  // Juste après la connexion : on envoie tout de suite ce qui existe déjà (factures, dépenses)
  useEffect(() => {
    if (justConnected && status) {
      setJustConnected(false)
      act('sync')
    }
  }, [justConnected, status]) // eslint-disable-line react-hooks/exhaustive-deps

  const banner = msg && (
    <p className={`rounded-xl px-4 py-3 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>
  )

  // 1. Pas encore configuré côté serveur (identifiants Zoho)
  if (config && !config.configured) {
    return (
      <div className="space-y-4">
        {banner}
        <section className="card max-w-3xl space-y-4">
          <ZohoTitle />
          <p className="text-sm text-stone-600">{t('zoho.setupIntro')}</p>
          <ol className="list-decimal space-y-2 ps-5 text-sm text-stone-700">
            <li>
              {t('zoho.step1')}{' '}
              <a className="text-brand-600 underline" href="https://api-console.zoho.com/" target="_blank" rel="noreferrer">
                api-console.zoho.com
              </a>
            </li>
            <li>{t('zoho.step2')}</li>
            <li>
              {t('zoho.step3')}
              <code className="mt-1 block rounded-lg bg-sand-50 px-3 py-2 text-xs break-all" dir="ltr">
                {config.redirect_uri}
              </code>
            </li>
            <li>{t('zoho.step4')}</li>
            <li>
              {t('zoho.step5')}
              <code className="mt-1 block rounded-lg bg-sand-50 px-3 py-2 text-xs" dir="ltr">
                ZOHO_CLIENT_ID · ZOHO_CLIENT_SECRET
              </code>
            </li>
          </ol>
        </section>
      </div>
    )
  }

  // 2. Configuré mais pas connecté
  if (!status) {
    return (
      <div className="space-y-4">
        {banner}
        <section className="card max-w-3xl space-y-4">
          <ZohoTitle />
          <p className="text-sm text-stone-600">{t('zoho.intro')}</p>
          <ul className="space-y-1 text-sm text-stone-700">
            <li>✓ {t('zoho.what1')}</li>
            <li>✓ {t('zoho.what2')}</li>
            <li>✓ {t('zoho.what3')}</li>
          </ul>
          <button className="btn-brand" disabled={!config || busy === 'connect'} onClick={connect}>
            {t('zoho.connect')}
          </button>
        </section>
        <LogList log={log} />
      </div>
    )
  }

  // 3. Connecté
  const accountOptions = (types: readonly string[]) => {
    const preferred = accounts.filter((a) => types.includes(a.type))
    return preferred.length ? preferred : accounts
  }
  const mappingDirty = MAPPINGS.some((m) => (mapping[m.key] ?? '') !== ((status[m.key] as string | null) ?? ''))

  return (
    <div className="space-y-4">
      {banner}
      <section className="card flex flex-wrap items-center gap-4">
        <ZohoTitle />
        <div className="flex-1 text-sm">
          <div className="font-medium">
            ✓ {t('zoho.connectedTo', { org: status.organization_name ?? '—' })}
          </div>
          <div className="text-xs text-stone-500">
            {status.accounts_server.replace('https://', '')} · {t('zoho.lastSync')} :{' '}
            {status.last_sync_at ? format(new Date(status.last_sync_at), 'dd/MM/yyyy HH:mm') : t('rooms.never')}
          </div>
          {status.last_error && <div className="text-xs text-red-600">{status.last_error}</div>}
        </div>
        <button className="btn-brand" disabled={!!busy} onClick={() => act('sync')}>
          {busy === 'sync' ? t('common.loading') : `⟳ ${t('zoho.syncNow')}`}
        </button>
        <button className="btn text-stone-500 hover:text-red-600" disabled={!!busy} onClick={async () => (await confirmDialog(t('zoho.disconnectConfirm'), { danger: true })) && act('disconnect')}>
          {t('zoho.disconnect')}
        </button>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label={t('zoho.pendingInvoices')} value={status.pending_invoices} />
        <Kpi label={t('zoho.pendingPayments')} value={status.pending_payments} />
        <Kpi label={t('zoho.pendingExpenses')} value={status.pending_expenses} />
      </div>

      <section className="card space-y-4">
        <div>
          <div className="font-medium">{t('zoho.mapping')}</div>
          <p className="text-xs text-stone-500">{t('zoho.mappingHelp')}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {MAPPINGS.map((m) => (
            <label key={m.key} className="block">
              <span className="label">{t(`zoho.${m.key}`)}</span>
              <select className="input" value={mapping[m.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [m.key]: e.target.value })}>
                <option value="">—</option>
                {accountOptions(m.types).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <button className="btn-primary" disabled={!mappingDirty || !!busy} onClick={() => act('save-settings', mapping)}>
          {t('common.save')}
        </button>
        <p className="text-xs text-stone-400">{t('zoho.taxNote')}</p>
      </section>

      <LogList log={log} />
    </div>
  )
}

function ZohoTitle() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e42527] text-sm font-bold text-white">Z</div>
      <div className="font-display text-xl font-semibold">Zoho Books</div>
    </div>
  )
}

function LogList({ log }: { log: LogRow[] }) {
  const { t } = useTranslation()
  if (!log.length) return null
  return (
    <section className="card p-0">
      <div className="eyebrow border-b border-sand-100 p-4">{t('zoho.log')}</div>
      <ul className="divide-y divide-sand-100 text-sm">
        {log.map((l) => (
          <li key={l.id} className="flex items-center gap-3 px-5 py-2">
            <span className={l.ok ? 'text-zellige-700' : 'text-red-600'}>{l.ok ? '✓' : '✖'}</span>
            <span className="w-28 text-xs text-stone-400">{format(new Date(l.created_at), 'dd/MM HH:mm')}</span>
            <span className="w-24 text-xs text-stone-500">{t(`zoho.entity_${l.entity}`, { defaultValue: l.entity })}</span>
            <span className="w-40 truncate font-medium">{l.label ?? ''}</span>
            <span className="min-w-0 flex-1 truncate text-stone-600">{l.message}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
