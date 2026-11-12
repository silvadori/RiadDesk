import { addMonths, format, parseISO } from 'date-fns'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { dateLocale, mad } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { SOURCE_HEX, type BookingSource } from '../lib/types'

interface Report {
  month: string
  days: number
  rooms: number
  available_nights: number
  blocked_nights: number
  nights: number
  occupancy: number | null
  room_revenue: number
  adr: number | null
  revpar: number | null
  arrivals: number
  guests: number
  avg_stay: number
  cancellations: number
  extras: number
  expenses: number
  payroll: number
  result: number
  by_source: { source: BookingSource; revenue: number; nights: number }[]
  by_room: { room: string; revenue: number; nights: number; occupancy: number }[]
  expenses_by_category: { category: string; amount: number }[]
  reviews: { count: number; avg: number | null; happy: number; unhappy: number }
  maintenance: { opened: number; resolved: number; cost: number; open_now: number }
}

const lastMonth = () => format(addMonths(new Date(), -1), 'yyyy-MM')

/** Rapport mensuel : à consulter, imprimer ou enregistrer en PDF */
export function Reports() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [params, setParams] = useSearchParams()
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : lastMonth()
  const [cur, setCur] = useState<Report | null>(null)
  const [prev, setPrev] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)
  const date = parseISO(`${month}-01`)

  useEffect(() => {
    if (!property) return
    setCur(null)
    const prevMonth = format(addMonths(date, -1), 'yyyy-MM-dd')
    Promise.all([
      supabase.rpc('monthly_report', { p_property: property.id, p_month: `${month}-01` }),
      supabase.rpc('monthly_report', { p_property: property.id, p_month: prevMonth }),
    ]).then(([a, b]) => {
      if (a.error) return setError(a.error.message)
      setError(null)
      setCur(a.data as Report)
      setPrev(b.data as Report)
    })
  }, [property, month]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (n: number) => setParams({ month: format(addMonths(date, n), 'yyyy-MM') })
  const title = format(date, 'MMMM yyyy', { locale })

  /** Évolution par rapport au mois précédent */
  const delta = (a: number | null | undefined, b: number | null | undefined, pts = false) => {
    if (a == null || b == null || (!pts && Number(b) === 0)) return null
    const d = pts ? Number(a) - Number(b) : ((Number(a) - Number(b)) / Math.abs(Number(b))) * 100
    if (!isFinite(d)) return null
    const up = d >= 0
    return (
      <span className={`text-xs font-medium ${up ? 'text-zellige-700' : 'text-red-600'}`}>
        {up ? '▲' : '▼'} {Math.abs(d).toFixed(1)}
        {pts ? ' pts' : ' %'}
      </span>
    )
  }

  const kpi = (label: string, value: string, d: ReactNode, tone = 'text-ink') => (
    <div className="rounded-2xl border border-sand-200/70 bg-white p-4 print:break-inside-avoid">
      <div className="text-[12px] font-bold tracking-[0.08em] text-ink uppercase">{label}</div>
      <div className={`mt-1 font-display text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      <div className="mt-0.5 h-4">{d}</div>
    </div>
  )

  const maxSource = Math.max(1, ...(cur?.by_source ?? []).map((s) => Number(s.revenue)))
  const maxExp = Math.max(1, ...(cur?.expenses_by_category ?? []).map((s) => Number(s.amount)))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <div className="eyebrow">{t('reports.eyebrow', { property: property?.name })}</div>
          <h1 className="font-display text-3xl font-semibold tracking-tight capitalize">{title}</h1>
          <p className="mt-1 text-sm text-stone-500 print:hidden">{t('reports.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <button className="btn-ghost px-3" onClick={() => go(-1)} aria-label="‹">
            ‹
          </button>
          <input
            type="month"
            className="input w-40"
            value={month}
            max={format(new Date(), 'yyyy-MM')}
            onChange={(e) => e.target.value && setParams({ month: e.target.value })}
          />
          <button className="btn-ghost px-3" onClick={() => go(1)} disabled={month >= format(new Date(), 'yyyy-MM')} aria-label="›">
            ›
          </button>
          <button className="btn-primary" onClick={() => window.print()}>
            ⬇ {t('reports.pdf')}
          </button>
        </div>
      </div>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!cur ? (
        !error && <p className="text-stone-400">{t('common.loading')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {kpi(t('reports.occupancy'), cur.occupancy == null ? '—' : `${cur.occupancy} %`, delta(cur.occupancy, prev?.occupancy, true))}
            {kpi(t('reports.roomRevenue'), mad(cur.room_revenue), delta(cur.room_revenue, prev?.room_revenue))}
            {kpi(t('reports.adr'), cur.adr == null ? '—' : mad(cur.adr), delta(cur.adr, prev?.adr))}
            {kpi(t('reports.revpar'), cur.revpar == null ? '—' : mad(cur.revpar), delta(cur.revpar, prev?.revpar))}
            {kpi(t('reports.extras'), mad(cur.extras), delta(cur.extras, prev?.extras))}
            {kpi(t('reports.expenses'), mad(cur.expenses), delta(cur.expenses, prev?.expenses))}
            {kpi(t('reports.payroll'), mad(cur.payroll), null)}
            {kpi(t('reports.result'), mad(cur.result), delta(cur.result, prev?.result), Number(cur.result) >= 0 ? 'text-zellige-700' : 'text-red-600')}
          </div>

          <div className="card grid grid-cols-2 gap-4 text-center sm:grid-cols-5 print:break-inside-avoid">
            {[
              [t('reports.nights'), `${cur.nights} / ${cur.available_nights}`],
              [t('reports.arrivals'), cur.arrivals],
              [t('reports.guests'), cur.guests],
              [t('reports.avgStay'), `${cur.avg_stay} ${t('reports.nightsShort')}`],
              [t('reports.cancellations'), cur.cancellations],
            ].map(([l, v]) => (
              <div key={String(l)}>
                <div className="font-display text-xl font-semibold text-ink">{v}</div>
                <div className="text-xs text-stone-500">{l}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card space-y-3 print:break-inside-avoid">
              <h2 className="section-title">{t('reports.bySource')}</h2>
              {cur.by_source.length === 0 ? (
                <p className="text-sm text-stone-400">—</p>
              ) : (
                cur.by_source.map((s) => (
                  <div key={s.source}>
                    <div className="flex justify-between text-sm">
                      <span className="text-ink">{t(`source.${s.source}`)}</span>
                      <span className="font-semibold text-ink">
                        {mad(s.revenue)}{' '}
                        <span className="text-xs font-normal text-stone-500">
                          · {s.nights} {t('reports.nightsShort')}
                        </span>
                      </span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-sand-100">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(Number(s.revenue) / maxSource) * 100}%`, background: SOURCE_HEX[s.source] ?? '#888' }}
                      />
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="card space-y-3 print:break-inside-avoid">
              <h2 className="section-title">{t('reports.expensesByCat')}</h2>
              {cur.expenses_by_category.length === 0 ? (
                <p className="text-sm text-stone-400">{t('reports.noExpenses')}</p>
              ) : (
                cur.expenses_by_category.map((e) => (
                  <div key={e.category}>
                    <div className="flex justify-between text-sm">
                      <span className="text-ink">{t(`cat.${e.category}`, { defaultValue: e.category })}</span>
                      <span className="font-semibold text-ink">{mad(e.amount)}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-sand-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${(Number(e.amount) / maxExp) * 100}%` }} />
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>

          <section className="card p-0 print:break-inside-avoid">
            <h2 className="section-title border-b border-sand-100 px-5 py-3">{t('reports.byRoom')}</h2>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('reports.byRoom')}>
              <table className="w-full text-sm">
                <thead className="text-xs text-stone-500">
                  <tr>
                    <th className="px-5 py-2 text-start font-medium">{t('reports.room')}</th>
                    <th className="px-3 py-2 text-end font-medium">{t('reports.nights')}</th>
                    <th className="px-3 py-2 text-end font-medium">{t('reports.occupancy')}</th>
                    <th className="px-5 py-2 text-end font-medium">{t('reports.roomRevenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-100">
                  {cur.by_room.map((r) => (
                    <tr key={r.room}>
                      <td className="px-5 py-2 text-ink">{r.room}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{r.nights}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{r.occupancy} %</td>
                      <td className="px-5 py-2 text-end font-semibold tabular-nums">{mad(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className="card space-y-2 print:break-inside-avoid">
              <h2 className="section-title">⭐ {t('reports.reviews')}</h2>
              {cur.reviews.count === 0 ? (
                <p className="text-sm text-stone-400">{t('reports.noReviews')}</p>
              ) : (
                <p className="text-sm text-ink-soft">
                  {t('reports.reviewsLine', { count: cur.reviews.count, avg: cur.reviews.avg, happy: cur.reviews.happy, unhappy: cur.reviews.unhappy })}
                </p>
              )}
            </section>
            <section className="card space-y-2 print:break-inside-avoid">
              <h2 className="section-title">🔧 {t('reports.maintenance')}</h2>
              <p className="text-sm text-ink-soft">
                {t('reports.maintLine', {
                  opened: cur.maintenance.opened,
                  resolved: cur.maintenance.resolved,
                  cost: mad(cur.maintenance.cost),
                  open: cur.maintenance.open_now,
                })}
              </p>
            </section>
          </div>
          <p className="text-xs text-stone-500">{t('reports.notes')}</p>
        </>
      )}
    </div>
  )
}
