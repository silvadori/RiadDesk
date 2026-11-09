import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Segmented } from '../../components/PageHeader'
import { useApp } from '../../lib/AppContext'
import { parseStatement } from '../../lib/csv'
import { mad } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import type { CashMovement, Reservation, StatementLine } from '../../lib/types'

type Candidate = { kind: 'cash'; item: CashMovement } | { kind: 'res'; item: Reservation }

export function Reconcile() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [source, setSource] = useState<'bank' | 'cmi'>('cmi')
  const [lines, setLines] = useState<StatementLine[]>([])
  const [cash, setCash] = useState<CashMovement[]>([])
  const [res, setRes] = useState<Reservation[]>([])
  const [info, setInfo] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    const [l, c, r] = await Promise.all([
      supabase.from('statement_lines').select('*').eq('property_id', property.id).eq('source', source).order('occurred_on', { ascending: false }),
      supabase.from('cash_movements').select('*').eq('property_id', property.id).neq('kind', 'float'),
      supabase.from('reservations').select('*').eq('property_id', property.id).neq('status', 'blocked'),
    ])
    setLines(l.data ?? [])
    setCash(c.data ?? [])
    setRes(r.data ?? [])
  }, [property, source])

  useEffect(() => {
    load()
  }, [load])

  async function importFile(file: File) {
    if (!property) return
    const parsed = parseStatement(await file.text())
    if (!parsed.length) return setInfo(t('acc.imported', { count: 0 }))
    const { data, error } = await supabase
      .from('statement_lines')
      .upsert(
        parsed.map((p) => ({ property_id: property.id, source, occurred_on: p.date, label: p.label, amount_mad: p.amount })),
        { onConflict: 'property_id,source,occurred_on,amount_mad,label', ignoreDuplicates: true },
      )
      .select()
    if (error) return setInfo(error.message)
    setInfo(t('acc.imported', { count: data?.length ?? 0 }))
    load()
  }

  const usedCash = new Set(lines.map((l) => l.matched_cash_id).filter(Boolean))
  const usedRes = new Set(lines.map((l) => l.matched_reservation_id).filter(Boolean))

  // Correspondance : même montant, à 5 jours près
  function suggest(l: StatementLine): Candidate | null {
    const amount = Math.abs(Number(l.amount_mad))
    const near = (d: string) => Math.abs(differenceInCalendarDays(parseISO(d), parseISO(l.occurred_on))) <= 5
    const c = cash.find(
      (m) =>
        !usedCash.has(m.id) &&
        Math.abs(Number(m.amount_mad) - amount) < 0.01 &&
        near(m.occurred_on) &&
        (l.amount_mad > 0 ? m.kind === 'income' && m.method === 'card' : m.kind === 'expense'),
    )
    if (c) return { kind: 'cash', item: c }
    if (l.amount_mad > 0) {
      const r = res.find(
        (x) =>
          !usedRes.has(x.id) &&
          (Math.abs(Number(x.amount_mad) - amount) < 0.01 || Math.abs(Number(x.deposit_paid_mad) - amount) < 0.01) &&
          Math.abs(differenceInCalendarDays(parseISO(x.check_in), parseISO(l.occurred_on))) <= 30,
      )
      if (r) return { kind: 'res', item: r }
    }
    return null
  }

  async function update(id: string, patch: Partial<StatementLine>) {
    await supabase.from('statement_lines').update(patch).eq('id', id)
    load()
  }

  const describe = (l: StatementLine) => {
    if (l.matched_cash_id) return cash.find((c) => c.id === l.matched_cash_id)?.label ?? '—'
    if (l.matched_reservation_id) {
      const r = res.find((x) => x.id === l.matched_reservation_id)
      return r ? `${r.guest_name} · ${format(parseISO(r.check_in), 'dd/MM')}` : '—'
    }
    return ''
  }

  const todo = lines.filter((l) => !l.matched_cash_id && !l.matched_reservation_id && !l.ignored)
  const done = lines.filter((l) => l.matched_cash_id || l.matched_reservation_id || l.ignored)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={source}
          onChange={setSource}
          options={[
            { value: 'cmi', label: t('acc.cmi') },
            { value: 'bank', label: t('acc.bank') },
          ]}
        />
        <span className="text-sm text-stone-500">
          {todo.length} {t('acc.toMatch').toLowerCase()} · {done.length} {t('acc.matched').toLowerCase()}
        </span>
        <label className="btn-primary ms-auto cursor-pointer">
          ⤒ {t('acc.import')}
          <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </label>
      </div>
      <p className="text-xs text-stone-500">
        {t('acc.importHelp')} {info && <span className="ms-2 font-medium text-zellige-700">{info}</span>}
      </p>

      <div className="card p-0">
        <div className="eyebrow border-b border-sand-100 p-4">{t('acc.toMatch')}</div>
        {todo.length === 0 ? (
          <p className="p-8 text-center text-sm text-stone-400">{t('acc.noLines')}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {todo.map((l) => {
              const s = suggest(l)
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="w-14 text-xs text-stone-400">{format(parseISO(l.occurred_on), 'dd/MM')}</span>
                  <span className="min-w-0 flex-1 truncate">{l.label}</span>
                  <span className={`w-32 text-end font-semibold tabular-nums ${l.amount_mad < 0 ? 'text-red-700' : 'text-zellige-700'}`}>{mad(Number(l.amount_mad))}</span>
                  <span className="w-64 truncate text-xs text-stone-500">
                    {s ? `${t('acc.suggestion')} : ${s.kind === 'cash' ? s.item.label : `${s.item.guest_name} (${format(parseISO(s.item.check_in), 'dd/MM')})`}` : t('acc.noSuggestion')}
                  </span>
                  {s && (
                    <button
                      className="btn-ghost px-3 py-1 text-xs"
                      onClick={() => update(l.id, s.kind === 'cash' ? { matched_cash_id: s.item.id } : { matched_reservation_id: s.item.id })}
                    >
                      {t('acc.match')}
                    </button>
                  )}
                  <button className="text-xs text-stone-500 hover:underline" onClick={() => update(l.id, { ignored: true })}>
                    {t('acc.ignore')}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {done.length > 0 && (
        <div className="card p-0">
          <div className="eyebrow border-b border-sand-100 p-4">{t('acc.matched')}</div>
          <ul className="divide-y divide-sand-100">
            {done.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-sm text-stone-600">
                <span className="w-14 text-xs text-stone-400">{format(parseISO(l.occurred_on), 'dd/MM')}</span>
                <span className="flex-1 truncate">{l.label}</span>
                <span className="w-56 truncate text-xs">{l.ignored ? t('acc.ignore') : `✓ ${describe(l)}`}</span>
                <span className="w-32 text-end tabular-nums">{mad(Number(l.amount_mad))}</span>
                <button className="text-xs text-stone-400 hover:underline" onClick={() => update(l.id, { matched_cash_id: null, matched_reservation_id: null, ignored: false })}>
                  {t('acc.unmatch')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
