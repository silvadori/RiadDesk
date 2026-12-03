import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '../components/Modal'
import { Kpi, PageHeader, Segmented } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, mad, todayIso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { autoSyncZoho } from '../lib/zoho'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type CashMethod, type CashMovement, type DocType } from '../lib/types'
import { confirmDialog } from '../lib/dialog'

type EntryKind = 'income' | 'expense'

export function Cash() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [day, setDay] = useState(todayIso())
  const [all, setAll] = useState<CashMovement[]>([])
  const [view, setView] = useState<'all' | 'month'>('month')
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const [adjustOpen, setAdjustOpen] = useState(false)

  // formulaire
  const [kind, setKind] = useState<EntryKind>('expense')
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<CashMethod>('cash')
  const [category, setCategory] = useState('')
  const [doc, setDoc] = useState<DocType>('invoice')
  const [vat, setVat] = useState('20')
  const [paid, setPaid] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    const { data } = await supabase
      .from('cash_movements')
      .select('*')
      .eq('property_id', property.id)
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
    setAll(data ?? [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const sum = (rows: CashMovement[]) => rows.reduce((s, r) => s + Number(r.amount_mad), 0)
  const ofDay = all.filter((m) => m.occurred_on === day)
  const cashIn = sum(ofDay.filter((m) => m.kind === 'income' && m.method === 'cash'))
  const cardIn = sum(ofDay.filter((m) => m.kind === 'income' && m.method === 'card'))
  const out = sum(ofDay.filter((m) => m.kind === 'expense'))

  // Fond de caisse au jour choisi (inclus) : apports + encaissements espèces − dépenses espèces
  const upTo = all.filter((m) => m.occurred_on <= day && m.method === 'cash')
  const floatSum = sum(upTo.filter((m) => m.kind === 'float'))
  const incomeSum = sum(upTo.filter((m) => m.kind === 'income'))
  const expenseSum = sum(upTo.filter((m) => m.kind === 'expense'))
  const balance = floatSum + incomeSum - expenseSum

  const journal = useMemo(() => (view === 'all' ? all : all.filter((m) => m.occurred_on.startsWith(month))), [all, view, month])
  const months = useMemo(() => Array.from(new Set([todayIso().slice(0, 7), ...all.map((m) => m.occurred_on.slice(0, 7))])).sort().reverse(), [all])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    setBusy(true)
    setError(null)
    let receipt_path: string | null = null
    if (file) {
      const ext = file.name.split('.').pop() ?? 'jpg'
      receipt_path = `${property.id}/${crypto.randomUUID()}.${ext}`
      const up = await supabase.storage.from('receipts').upload(receipt_path, file)
      if (up.error) {
        setBusy(false)
        return setError(up.error.message)
      }
    }
    const { error } = await supabase.from('cash_movements').insert({
      property_id: property.id,
      occurred_on: day,
      kind,
      method,
      amount_mad: Number(amount),
      label,
      category: category || null,
      doc_type: doc,
      vat_rate: doc === 'invoice' && vat !== '' ? Number(vat) : null,
      invoice_paid: doc === 'invoice' ? paid : null,
      receipt_path,
    })
    setBusy(false)
    if (error) return setError(error.message)
    setLabel('')
    setAmount('')
    setFile(null)
    load()
    if (kind === 'expense') autoSyncZoho(property.id).then(load) // dépense envoyée à Zoho Books si connecté
  }

  async function remove(m: CashMovement) {
    if (!(await confirmDialog(t('common.confirmDelete'), { danger: true, okLabel: t('common.delete') }))) return
    if (m.receipt_path) await supabase.storage.from('receipts').remove([m.receipt_path])
    await supabase.from('cash_movements').delete().eq('id', m.id)
    load()
  }

  async function openReceipt(path: string) {
    const { data } = await supabase.storage.from('receipts').createSignedUrl(path, 60)
    if (data) window.open(data.signedUrl, '_blank', 'noopener')
  }

  const categories = kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES
  const locale = dateLocale(i18n.language)

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${t('cash.title')} · ${property?.name}`}
        subtitle={`${format(parseISO(day), 'EEEE d MMMM yyyy', { locale })} · ${t('cash.tagline')}`}
        actions={<input type="date" className="input w-auto" value={day} max={todayIso()} onChange={(e) => e.target.value && setDay(e.target.value)} />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label={t('cash.cashToday')} value={mad(cashIn)} />
        <Kpi label={t('cash.cardToday')} value={mad(cardIn)} />
        <Kpi label={t('cash.expensesToday')} value={mad(out)} tone={out > 0 ? 'danger' : 'default'} />
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-ink p-6 text-white">
        <div className="flex-1">
          <div className="text-[13px] font-bold tracking-[0.08em] uppercase text-sand-100">{t('cash.float')}</div>
          <div className="mt-1 font-display text-4xl font-semibold tabular-nums">{mad(balance)}</div>
          <div className="mt-1 text-xs text-stone-400">
            {t('cash.floatDetail', { float: Math.round(floatSum), income: Math.round(incomeSum), expense: Math.round(expenseSum) })}
          </div>
        </div>
        <button className="btn bg-white text-ink hover:bg-sand-100" onClick={() => setAdjustOpen(true)}>
          ± {t('cash.adjust')}
        </button>
      </div>

      <form onSubmit={submit} className="card space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="eyebrow me-auto">{t('cash.newEntry')}</div>
          <Segmented
            value={kind}
            onChange={(v) => {
              setKind(v)
              setCategory('')
              setDoc(v === 'expense' ? 'invoice' : 'none')
            }}
            options={[
              { value: 'expense', label: t('cash.expense') },
              { value: 'income', label: t('cash.income') },
            ]}
          />
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_160px_auto]">
          <input className="input" required placeholder={`${t('cash.label')} (${t('cash.labelPh')})`} value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="input" required type="number" min="0.01" step="0.01" placeholder={t('cash.amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Segmented
            value={method}
            onChange={setMethod}
            options={[
              { value: 'cash', label: t('cash.cash') },
              { value: 'card', label: t('cash.card') },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select className="input w-48" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t('cash.category')}…</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {t(`cat.${c}`)}
              </option>
            ))}
          </select>
          <select className="input w-40" value={doc} onChange={(e) => setDoc(e.target.value as DocType)}>
            {(['invoice', 'receipt', 'none'] as DocType[]).map((d) => (
              <option key={d} value={d}>
                {t(`cash.${d}`)}
              </option>
            ))}
          </select>
          {doc === 'invoice' && (
            <>
              <label className="flex items-center gap-2 text-sm text-stone-600">
                {t('cash.vat')}
                <input className="input w-20" type="number" min={0} max={100} value={vat} onChange={(e) => setVat(e.target.value)} />
              </label>
              <span className="text-sm text-stone-600">{t('cash.paid')}</span>
              <Segmented
                value={paid ? 'yes' : 'no'}
                onChange={(v) => setPaid(v === 'yes')}
                options={[
                  { value: 'yes', label: t('cash.yes') },
                  { value: 'no', label: t('cash.no') },
                ]}
              />
            </>
          )}
          <label className="btn-ghost cursor-pointer px-3 py-2 text-xs">
            📷 {file ? file.name.slice(0, 18) : t('cash.photo')}
            <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button className="btn-primary ms-auto" disabled={busy}>
            {t('cash.save')}
          </button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <p className="text-xs text-stone-400">{t('cash.help')}</p>
      </form>

      <section className="card p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-sand-100 p-5">
          <div className="eyebrow me-auto">{t('cash.journal')}</div>
          {view === 'month' && (
            <select className="input w-40" value={month} onChange={(e) => setMonth(e.target.value)}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {format(parseISO(`${m}-01`), 'MMMM yyyy', { locale })}
                </option>
              ))}
            </select>
          )}
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'all', label: t('cash.all') },
              { value: 'month', label: t('cash.byMonth') },
            ]}
          />
        </div>
        {journal.length === 0 ? (
          <p className="p-10 text-center text-sm text-stone-400">{t('cash.empty')}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {journal.map((m) => {
              const sign = m.kind === 'expense' || (m.kind === 'float' && m.amount_mad < 0) ? '−' : '+'
              const color = sign === '−' ? 'text-red-700' : 'text-zellige-700'
              return (
                <li key={m.id} className="group flex items-center gap-4 px-5 py-3">
                  <div className="w-14 text-xs text-stone-400 tabular-nums">{format(parseISO(m.occurred_on), 'dd/MM')}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{m.label}</div>
                    <div className="text-xs text-stone-500">
                      {m.kind === 'float' ? t('cash.adjust') : t(`cash.${m.kind}`)}
                      {m.category && ` · ${t(`cat.${m.category}`)}`} · {t(`cash.${m.method}`)}
                      {m.doc_type !== 'none' && ` · ${t(`cash.${m.doc_type}`)}`}
                      {m.vat_rate != null && ` · TVA ${Number(m.vat_rate)} %`}
                      {m.invoice_paid === false && <span className="ms-1 text-amber-700">· {t('cash.no')} {t('cash.paid').toLowerCase()}</span>}
                    </div>
                  </div>
                  {m.receipt_path && (
                    <button className="text-xs text-brand-600 hover:underline" onClick={() => openReceipt(m.receipt_path!)}>
                      📎 {t('cash.view')}
                    </button>
                  )}
                  <div className={`w-32 text-end text-sm font-semibold tabular-nums ${color}`}>
                    {sign} {mad(Math.abs(Number(m.amount_mad)))}
                  </div>
                  <button className="text-stone-300 opacity-0 transition group-hover:opacity-100 hover:text-red-600" onClick={() => remove(m)} aria-label="delete">
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {adjustOpen && (
        <AdjustModal
          onClose={() => setAdjustOpen(false)}
          onSaved={() => {
            setAdjustOpen(false)
            load()
          }}
          day={day}
        />
      )}
    </div>
  )
}

function AdjustModal({ onClose, onSaved, day }: { onClose: () => void; onSaved: () => void; day: string }) {
  const { t } = useTranslation()
  const { property } = useApp()
  const [dir, setDir] = useState<'deposit' | 'withdraw'>('deposit')
  const [amount, setAmount] = useState('')
  const [label, setLabel] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const value = Number(amount) * (dir === 'withdraw' ? -1 : 1)
    const { error } = await supabase.from('cash_movements').insert({
      property_id: property.id,
      occurred_on: day,
      kind: 'float',
      method: 'cash',
      amount_mad: value,
      label: label || t(`cash.${dir}`),
    })
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <Modal title={t('cash.adjust')} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Segmented
          value={dir}
          onChange={setDir}
          options={[
            { value: 'deposit', label: t('cash.deposit') },
            { value: 'withdraw', label: t('cash.withdraw') },
          ]}
        />
        <input className="input" required type="number" min="0.01" step="0.01" placeholder={t('cash.amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input className="input" placeholder={t('cash.label')} value={label} onChange={(e) => setLabel(e.target.value)} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary">{t('cash.save')}</button>
      </form>
    </Modal>
  )
}
