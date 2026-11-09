import { format, parseISO } from 'date-fns'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Kpi } from '../../components/PageHeader'
import { useApp } from '../../lib/AppContext'
import { downloadCsv } from '../../lib/csv'
import { dateLocale, mad, todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import type { CashMovement } from '../../lib/types'

export function Expenses() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const [rows, setRows] = useState<CashMovement[]>([])

  useEffect(() => {
    if (!property) return
    const [y, m] = month.split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
    supabase
      .from('cash_movements')
      .select('*')
      .eq('property_id', property.id)
      .eq('kind', 'expense')
      .gte('occurred_on', `${month}-01`)
      .lt('occurred_on', next)
      .order('occurred_on')
      .then(({ data }) => setRows(data ?? []))
  }, [property, month])

  const vatOf = (r: CashMovement) => (r.vat_rate ? Number(r.amount_mad) - Number(r.amount_mad) / (1 + Number(r.vat_rate) / 100) : 0)
  const total = rows.reduce((s, r) => s + Number(r.amount_mad), 0)
  const vat = rows.filter((r) => r.doc_type === 'invoice').reduce((s, r) => s + vatOf(r), 0)
  const unpaid = rows.filter((r) => r.invoice_paid === false).reduce((s, r) => s + Number(r.amount_mad), 0)
  const byCat = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of rows) m[r.category ?? 'other'] = (m[r.category ?? 'other'] ?? 0) + Number(r.amount_mad)
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [rows])

  function exportCsv() {
    downloadCsv(`depenses-${month}.csv`, [
      ['Date', 'Libellé', 'Catégorie', 'Moyen', 'Justificatif', 'TVA %', 'Montant TTC', 'TVA', 'Payée'],
      ...rows.map((r) => [
        r.occurred_on,
        r.label,
        r.category ? t(`cat.${r.category}`) : '',
        t(`cash.${r.method}`),
        t(`cash.${r.doc_type}`),
        r.vat_rate ?? '',
        Number(r.amount_mad).toFixed(2),
        vatOf(r).toFixed(2),
        r.invoice_paid == null ? '' : r.invoice_paid ? 'oui' : 'non',
      ]),
    ])
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input type="month" className="input w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <span className="text-sm text-stone-500 capitalize">{format(parseISO(`${month}-01`), 'MMMM yyyy', { locale: dateLocale(i18n.language) })}</span>
        <button className="btn-ghost ms-auto" onClick={exportCsv} disabled={!rows.length}>
          ⤓ {t('acc.exportCsv')}
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi tone="dark" label={t('acc.expenses')} value={mad(total)} hint={`${rows.length} ${t('cash.journal').toLowerCase()}`} />
        <Kpi label={`${t('acc.totalVat')} (factures)`} value={mad(vat)} />
        <Kpi label={`${t('cash.invoice')} ${t('cash.no').toLowerCase()} ${t('cash.paid').toLowerCase().replace('?', '')}`} value={mad(unpaid)} tone={unpaid ? 'danger' : 'default'} />
      </div>
      <div className="card">
        <div className="eyebrow mb-3">{t('cash.category')}</div>
        {byCat.length === 0 ? (
          <p className="text-sm text-stone-400">{t('cash.empty')}</p>
        ) : (
          <ul className="space-y-2">
            {byCat.map(([c, v]) => (
              <li key={c} className="flex items-center gap-3 text-sm">
                <span className="w-36">{t(`cat.${c}`)}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-sand-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${(v / total) * 100}%` }} />
                </div>
                <span className="w-28 text-end tabular-nums">{mad(v)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
