import { formatDistanceToNow, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { dateLocale, todayIso } from '../lib/dates'
import { CATEGORY_ICON, PRIORITIES, PRIORITY_DOT, TICKET_STATUSES, type Ticket, type TicketStatus } from '../lib/maintenance'
import { supabase } from '../lib/supabase'

export const STATUS_CHIP: Record<TicketStatus, string> = {
  todo: 'bg-red-50 text-red-700 ring-red-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  waiting: 'bg-sand-100 text-stone-600 ring-sand-200',
  done: 'bg-zellige-50 text-zellige-700 ring-zellige-500/30',
}

/** Tableau de bord : pannes en cours et réparées aujourd'hui, pour le gérant */
export function MaintenanceAlerts() {
  const { t, i18n } = useTranslation()
  const { property, rooms } = useApp()
  const [tickets, setTickets] = useState<Ticket[] | null>(null)
  const locale = dateLocale(i18n.language)
  const today = todayIso()

  const load = useCallback(async () => {
    if (!property) return
    const startOfDay = new Date(`${today}T00:00:00`).toISOString()
    const { data } = await supabase
      .from('maintenance_tickets')
      .select('*')
      .eq('property_id', property.id)
      .or(`status.neq.done,resolved_at.gte.${startOfDay}`)
      .order('created_at', { ascending: false })
      .limit(50)
    setTickets((data ?? []) as Ticket[])
  }, [property, today])

  // chargement puis mise à jour toutes les minutes (nouvelles pannes de l'app ménage)
  useEffect(() => {
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])

  if (!tickets) return null
  const sorted = [...tickets].sort(
    (a, b) =>
      Number(a.status === 'done') - Number(b.status === 'done') ||
      PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
      TICKET_STATUSES.indexOf(a.status) - TICKET_STATUSES.indexOf(b.status) ||
      b.created_at.localeCompare(a.created_at),
  )
  const open = tickets.filter((x) => x.status !== 'done')
  const urgent = open.filter((x) => x.priority === 'urgent').length
  const counts = TICKET_STATUSES.map((s) => ({ s, n: tickets.filter((x) => x.status === s).length }))

  return (
    <section className={`card ${urgent ? 'ring-2 ring-red-200' : ''}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div>
          <div className="section-title">🔧 {t('dashboard.maintAlerts')}</div>
          <div className="text-xs text-stone-500">{t('dashboard.maintAlertsSub')}</div>
        </div>
        {urgent > 0 && <span className="chip bg-red-600 text-white ring-red-600">{t('dashboard.maintUrgent', { count: urgent })}</span>}
        <div className="ms-auto flex flex-wrap gap-1.5 text-xs">
          {counts.map(({ s, n }) => (
            <span key={s} className={`chip ${STATUS_CHIP[s]}`}>
              {t(`maint.status_${s}`)} · {n}
            </span>
          ))}
        </div>
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-zellige-700">✓ {t('dashboard.maintNone')}</p>
      ) : (
        <ul className="divide-y divide-sand-100">
          {sorted.slice(0, 8).map((tk) => {
            const isNew = tk.created_at.slice(0, 10) === today && tk.status !== 'done'
            return (
              <li key={tk.id}>
                <Link to={`/maintenance?ticket=${tk.id}`} className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-sand-50">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PRIORITY_DOT[tk.priority]}`} title={t(`maint.priority_${tk.priority}`)} />
                  <span className="text-lg">{CATEGORY_ICON[tk.category]}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`truncate text-sm font-medium ${tk.status === 'done' ? 'text-stone-500 line-through' : 'text-ink'}`}>{tk.title}</span>
                      {isNew && <span className="rounded bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{t('dashboard.maintNew')}</span>}
                    </div>
                    <div className="text-xs text-stone-500">
                      {rooms.find((r) => r.id === tk.room_id)?.name ?? tk.area ?? t('maint.common')} ·{' '}
                      {formatDistanceToNow(parseISO(tk.status === 'done' && tk.resolved_at ? tk.resolved_at : tk.created_at), { addSuffix: true, locale })}
                    </div>
                  </div>
                  <span className={`chip shrink-0 ${STATUS_CHIP[tk.status]}`}>{t(`maint.status_${tk.status}`)}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-2 flex justify-between text-xs">
        <span className="text-stone-500">{sorted.length > 8 ? t('dashboard.maintMore', { count: sorted.length - 8 }) : ''}</span>
        <Link to="/maintenance" className="font-medium text-brand-600 hover:underline">
          {t('dashboard.maintSeeAll')} →
        </Link>
      </div>
    </section>
  )
}
