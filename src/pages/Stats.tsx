import { differenceInCalendarDays, format, getDaysInMonth, max as maxDate, min as minDate, parseISO } from 'date-fns'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Kpi, PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, mad } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { SOURCE_HEX, SOURCES, type BookingSource, type Reservation } from '../lib/types'

export function Stats() {
  const { t, i18n } = useTranslation()
  const { property, rooms } = useApp()
  const [year, setYear] = useState(new Date().getFullYear())
  const [rows, setRows] = useState<Reservation[]>([])
  const locale = dateLocale(i18n.language)

  useEffect(() => {
    if (!property) return
    supabase
      .from('reservations')
      .select('*')
      .eq('property_id', property.id)
      .in('status', ['confirmed', 'pending'])
      .lt('check_in', `${year + 1}-01-01`)
      .gt('check_out', `${year}-01-01`)
      .then(({ data }) => setRows(data ?? []))
  }, [property, year])

  const stats = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, m) => ({ m, nights: 0, revenue: 0 }))
    const byRoom: Record<string, number[]> = Object.fromEntries(rooms.map((r) => [r.id, Array(12).fill(0)]))
    const bySource: Record<string, number> = {}
    const countBySource: Record<string, number> = {}
    for (const r of rows) {
      countBySource[r.source] = (countBySource[r.source] ?? 0) + 1
      const ci = parseISO(r.check_in)
      const co = parseISO(r.check_out)
      const total = differenceInCalendarDays(co, ci)
      const perNight = total > 0 ? Number(r.amount_mad) / total : 0
      for (let m = 0; m < 12; m++) {
        const ms = new Date(year, m, 1)
        const me = new Date(year, m + 1, 1)
        const n = Math.max(0, differenceInCalendarDays(minDate([co, me]), maxDate([ci, ms])))
        if (!n) continue
        months[m].nights += n
        months[m].revenue += n * perNight
        if (r.room_id && byRoom[r.room_id]) byRoom[r.room_id][m] += n
        bySource[r.source] = (bySource[r.source] ?? 0) + n * perNight
      }
    }
    const capacity = (m: number) => rooms.length * getDaysInMonth(new Date(year, m, 1))
    const nights = months.reduce((s, x) => s + x.nights, 0)
    const revenue = months.reduce((s, x) => s + x.revenue, 0)
    const cap = months.reduce((s, x) => s + capacity(x.m), 0)
    return { months, byRoom, bySource, countBySource, capacity, nights, revenue, cap }
  }, [rows, rooms, year])

  const occ = stats.cap ? Math.round((stats.nights / stats.cap) * 100) : 0
  const adr = stats.nights ? stats.revenue / stats.nights : 0
  const maxRev = Math.max(1, ...stats.months.map((m) => m.revenue))
  const totalSource = Object.values(stats.bySource).reduce((s, v) => s + v, 0)
  const heat = (pct: number) =>
    pct === 0 ? 'bg-sand-50 text-stone-300' : pct < 40 ? 'bg-brand-50 text-brand-700' : pct < 70 ? 'bg-brand-100 text-brand-700' : 'bg-brand-500 text-white'

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('stats.title')}
        subtitle={property?.name}
        actions={
          <select className="input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2, 3].map((d) => {
              const y = new Date().getFullYear() - d
              return (
                <option key={y} value={y}>
                  {y}
                </option>
              )
            })}
          </select>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi tone="dark" label={t('stats.occupancy')} value={`${occ} %`} hint={`${stats.nights} ${t('stats.nights').toLowerCase()}`} />
        <Kpi label={t('stats.revenue')} value={mad(stats.revenue)} />
        <Kpi label={t('stats.adr')} value={mad(adr)} />
        <Kpi label={t('stats.revpar')} value={mad(stats.cap ? stats.revenue / stats.cap : 0)} />
      </div>

      {rows.length === 0 && <p className="card text-center text-sm text-stone-500">{t('stats.noData')}</p>}

      <section className="card">
        <div className="eyebrow mb-4">
          {t('stats.revenue')} · {t('stats.byMonth')}
        </div>
        <div className="flex h-56 items-end gap-1 sm:gap-2" dir="ltr">
          {stats.months.map((m) => {
            const pct = stats.capacity(m.m) ? Math.round((m.nights / stats.capacity(m.m)) * 100) : 0
            return (
              <div key={m.m} className="group flex min-w-0 flex-1 flex-col items-center gap-1">
                <div className="text-[10px] text-stone-500 opacity-0 transition group-hover:opacity-100 tabular-nums">
                  {Math.round(m.revenue).toLocaleString('fr-FR')}
                </div>
                <div className="flex h-40 w-full items-end rounded-lg bg-sand-50">
                  <div
                    className="w-full rounded-lg bg-brand-500 transition-all group-hover:bg-brand-600"
                    style={{ height: `${(m.revenue / maxRev) * 100}%` }}
                  />
                </div>
                <div className="text-[11px] font-medium text-stone-600 capitalize">{format(new Date(year, m.m, 1), 'MMM', { locale })}</div>
                <div className="text-[10px] text-zellige-700 tabular-nums">{pct}%</div>
              </div>
            )
          })}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <section className="card overflow-x-auto p-0">
          <div className="eyebrow p-5 pb-3">
            {t('stats.occupancy')} · {t('stats.byRoom')}
          </div>
          <table className="w-full text-xs" dir="ltr">
            <thead>
              <tr className="text-stone-500">
                <th className="px-5 py-2 text-start font-medium">{t('stats.room')}</th>
                {stats.months.map((m) => (
                  <th key={m.m} className="px-1 py-2 font-medium capitalize">
                    {format(new Date(year, m.m, 1), 'MMM', { locale })}
                  </th>
                ))}
                <th className="px-3 py-2 font-medium">{t('stats.total')}</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((room) => {
                const arr = stats.byRoom[room.id] ?? []
                const total = arr.reduce((s, x) => s + x, 0)
                const days = stats.months.reduce((s, m) => s + getDaysInMonth(new Date(year, m.m, 1)), 0)
                return (
                  <tr key={room.id} className="border-t border-sand-100">
                    <td className="px-5 py-1.5 font-medium whitespace-nowrap">{room.name}</td>
                    {arr.map((n, m) => {
                      const pct = Math.round((n / getDaysInMonth(new Date(year, m, 1))) * 100)
                      return (
                        <td key={m} className="p-0.5">
                          <div className={`rounded-md py-1.5 text-center tabular-nums ${heat(pct)}`}>{pct}</div>
                        </td>
                      )
                    })}
                    <td className="px-3 text-center font-semibold tabular-nums">{Math.round((total / days) * 100)}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        <section className="card">
          <div className="eyebrow mb-4">
            {t('stats.revenue')} · {t('stats.bySource')}
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <SourcePie values={SOURCES.map((s) => ({ key: s, value: stats.bySource[s] ?? 0 }))} total={totalSource} count={stats.countBySource} />
            <ul className="min-w-56 flex-1 space-y-3">
              {SOURCES.filter((s) => (stats.bySource[s] ?? 0) > 0 || (stats.countBySource[s] ?? 0) > 0).map((s: BookingSource) => (
                <li key={s} className="flex items-center gap-2.5 text-sm">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: SOURCE_HEX[s] }} />
                  <span className="flex-1">
                    {t(`source.${s}`)}
                    <span className="ms-1.5 text-xs text-stone-400">· {t('stats.bookings', { count: stats.countBySource[s] ?? 0 })}</span>
                  </span>
                  <span className="w-12 text-end font-bold tabular-nums">{totalSource ? Math.round(((stats.bySource[s] ?? 0) / totalSource) * 100) : 0} %</span>
                  <span className="w-28 text-end text-stone-500 tabular-nums">{mad(stats.bySource[s] ?? 0)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  )
}

/** Camembert (anneau) du chiffre d'affaires par source, total au centre */
function SourcePie({ values, total, count }: { values: { key: BookingSource; value: number }[]; total: number; count: Record<string, number> }) {
  const { t } = useTranslation()
  const R = 54
  const C = 2 * Math.PI * R
  const bookings = Object.values(count).reduce((a, b) => a + b, 0)
  let offset = 0
  return (
    <div className="relative h-40 w-40 shrink-0">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--color-sand-100)" strokeWidth="22" />
        {total > 0 &&
          values
            .filter((v) => v.value > 0)
            .map((v) => {
              const len = (v.value / total) * C
              const seg = (
                <circle
                  key={v.key}
                  cx="70"
                  cy="70"
                  r={R}
                  fill="none"
                  stroke={SOURCE_HEX[v.key]}
                  strokeWidth="22"
                  strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`}
                  strokeDashoffset={-offset}
                >
                  <title>{`${t(`source.${v.key}`)} · ${Math.round((v.value / total) * 100)} %`}</title>
                </circle>
              )
              offset += len
              return seg
            })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="font-display text-2xl font-semibold text-ink tabular-nums">{bookings}</div>
        <div className="text-[11px] text-stone-500">{t('stats.bookingsLabel')}</div>
      </div>
    </div>
  )
}
