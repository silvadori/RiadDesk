import { format } from 'date-fns'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Kpi } from '../components/PageHeader'
import { TeamToday } from '../components/TeamToday'
import { MaintenanceAlerts } from '../components/MaintenanceAlerts'
import { StockAlert } from '../components/StockAlert'
import { useApp } from '../lib/AppContext'
import { stayLabel } from '../lib/assign'
import { dateLocale, mad, todayIso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { SOURCE_CHIPS, type Reservation } from '../lib/types'

interface Data {
  inHouse: Reservation[]
  arrivals: Reservation[]
  departures: Reservation[]
  upcoming: number
  next: Reservation | null
  feeds: number
  templatesEdited: boolean
  reservations: number
  cashToday: number
  lastCheckout: string | null
}

export function Dashboard() {
  const { t, i18n } = useTranslation()
  const { property, rooms, categories, session, can } = useApp()
  const [data, setData] = useState<Data | null>(null)
  const [hideChecklist, setHideChecklist] = useState(localStorage.getItem('hideChecklist') === '1')
  const today = todayIso()

  useEffect(() => {
    if (!property) return
    const pid = property.id
    const active = ['confirmed', 'pending']
    Promise.all([
      supabase.from('reservations').select('*').eq('property_id', pid).in('status', active).lte('check_in', today).gte('check_out', today),
      supabase.from('reservations').select('*', { count: 'exact' }).eq('property_id', pid).in('status', active).gt('check_in', today).order('check_in').limit(1),
      supabase.from('ical_feeds').select('id', { count: 'exact', head: true }).in('room_id', rooms.map((r) => r.id)),
      supabase.from('message_templates').select('updated_at').eq('property_id', pid),
      supabase.from('reservations').select('id', { count: 'exact', head: true }).eq('property_id', pid).neq('status', 'blocked'),
      supabase.from('cash_movements').select('amount_mad').eq('property_id', pid).eq('kind', 'income').eq('occurred_on', today),
      // dernière date réservée du planning (fin de la dernière réservation à venir)
      supabase.from('reservations').select('check_out').eq('property_id', pid).in('status', active).gt('check_in', today).order('check_out', { ascending: false }).limit(1),
    ]).then(([around, upcoming, feeds, tpl, all, cash, last]) => {
      const rows = around.data ?? []
      const created = (tpl.data ?? []).map((x) => x.updated_at).sort()
      setData({
        inHouse: rows.filter((r) => r.check_in <= today && r.check_out > today),
        arrivals: rows.filter((r) => r.check_in === today),
        departures: rows.filter((r) => r.check_out === today),
        upcoming: upcoming.count ?? 0,
        next: upcoming.data?.[0] ?? null,
        feeds: feeds.count ?? 0,
        templatesEdited: created.length > 0 && created[0] !== created[created.length - 1],
        reservations: all.count ?? 0,
        cashToday: (cash.data ?? []).reduce((s, x) => s + Number(x.amount_mad), 0),
        lastCheckout: (last.data?.[0]?.check_out as string | undefined) ?? null,
      })
    })
  }, [property, rooms, today])

  const roomName = (r: Reservation) => stayLabel(r, rooms, categories, t('assign.toAssign'))
  const occupiedIds = new Set(data?.inHouse.map((r) => r.room_id))
  // « Bonjour … » : prénom du gérant du riad, sinon celui du compte, sinon l'e-mail
  const firstName =
    property?.manager_first_name?.trim() ||
    (session?.user.user_metadata?.first_name as string | undefined)?.trim() ||
    (session?.user.email ?? '').split('@')[0]

  const steps = [
    { done: true, title: t('dashboard.step1'), to: '' },
    { done: rooms.length > 0, title: t('dashboard.step2'), sub: t('dashboard.step2b'), to: '/rooms' },
    { done: (data?.feeds ?? 0) > 0, title: t('dashboard.step3'), sub: t('dashboard.step3b'), to: '/rooms' },
    { done: !!data?.templatesEdited, title: t('dashboard.step4'), sub: t('dashboard.step4b'), to: '/messages' },
    { done: (data?.reservations ?? 0) > 0, title: t('dashboard.step5'), sub: t('dashboard.step5b'), to: '/planning' },
  ]
  const done = steps.filter((s) => s.done).length
  const now = new Date()
  const locale = dateLocale(i18n.language)

  return (
    <div className="space-y-6">
      {/* En-tête : salutation + date du jour en grand (type éphéméride) */}
      <div className="flex flex-wrap items-center gap-4">
        {/* calendrier et salutation côte à côte, aussi sur téléphone */}
        <div className="flex w-full min-w-0 items-center gap-4 sm:w-auto sm:flex-1">
          <div className="flex w-16 shrink-0 flex-col overflow-hidden rounded-2xl border border-sand-200 bg-white text-center shadow-sm sm:w-20">
            <div className="bg-brand-500 py-1 text-[10px] font-semibold tracking-[0.14em] text-white uppercase sm:text-[11px]">{format(now, 'MMM', { locale })}</div>
            <div className="pt-1.5 font-display text-3xl leading-none font-semibold text-ink tabular-nums sm:text-4xl">{format(now, 'd')}</div>
            <div className="truncate px-1 pt-1 pb-2 text-[10px] font-medium text-stone-500 capitalize sm:text-[11px]">{format(now, 'EEEE', { locale })}</div>
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl">{`${t('dashboard.hello')} ${firstName}`}</h1>
            <div className="text-sm text-stone-500">{t('dashboard.tagline')}</div>
            {/* téléphone : date puis riad sur deux lignes ; ordinateur : sur une ligne */}
            <div className="mt-1 text-sm text-ink-soft sm:text-base">
              <span className="block font-semibold first-letter:uppercase sm:inline-block">{format(now, 'EEEE d MMMM yyyy', { locale })}</span>
              <span className="hidden text-stone-400 sm:inline"> · </span>
              <span className="block truncate text-stone-500 sm:inline">{property?.name}</span>
            </div>
          </div>
        </div>
        {can('bookings_create') && (
          <Link to="/planning" className="btn-primary">
            + {t('planning.book')}
          </Link>
        )}
      </div>

      {!hideChecklist && done < steps.length && (
        <section className="card overflow-hidden p-0">
          <div className="flex items-start gap-4 bg-gradient-to-r from-brand-50 to-white p-5">
            <div className="flex-1">
              <h2 className="font-display text-xl font-semibold">{t('dashboard.checklistTitle')}</h2>
              <p className="text-sm text-stone-600">{t('dashboard.checklistSub', { done, total: steps.length })}</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sand-200">
                <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
              </div>
            </div>
            <button
              className="text-xs text-stone-500 hover:text-ink"
              onClick={() => {
                localStorage.setItem('hideChecklist', '1')
                setHideChecklist(true)
              }}
            >
              {t('dashboard.hide')}
            </button>
          </div>
          <ul className="divide-y divide-sand-100">
            {steps.map((s, i) => (
              <li key={i} className="flex items-center gap-4 px-5 py-3">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                    s.done ? 'bg-zellige-500 text-white' : 'border-2 border-sand-200 text-stone-400'
                  }`}
                >
                  {s.done ? '✓' : i + 1}
                </span>
                <div className="flex-1">
                  <div className={`text-sm font-medium ${s.done ? 'text-stone-400 line-through' : ''}`}>{s.title}</div>
                  {!s.done && s.sub && <div className="text-xs text-stone-500">{s.sub}</div>}
                </div>
                {!s.done && s.to && (
                  <Link to={s.to} className="btn-ghost px-3 py-1.5 text-xs">
                    {t('dashboard.go')} →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi tone="dark" label={t('dashboard.inHouse')} value={data?.inHouse.length ?? '–'} hint={`${data?.arrivals.length ?? 0} ${t('reservation.checkIn').toLowerCase()} · ${data?.departures.length ?? 0} ${t('reservation.checkOut').toLowerCase()}`} />
        <Kpi label={t('dashboard.upcoming')} value={data?.upcoming ?? '–'} hint={
            data?.next ? (
              <>
                {t('dashboard.nextArrival')} : {format(new Date(data.next.check_in), 'dd/MM')}
                {data.lastCheckout && (
                  <span className="mt-0.5 block">
                    {t('dashboard.bookedUntil')} <span className="font-semibold text-ink">{format(new Date(data.lastCheckout), 'd MMM yyyy', { locale })}</span>
                  </span>
                )}
              </>
            ) : undefined
          } />
        <Kpi label={t('dashboard.rooms')} value={rooms.length} hint={`${rooms.length - occupiedIds.size} ${t('dashboard.free').toLowerCase()}`} />
        {can('cash') && <Kpi label={t('dashboard.cashToday')} value={mad(data?.cashToday ?? 0)} hint={t('dashboard.cashTodayHint')} />}
      </div>

      {can('maintenance') && <MaintenanceAlerts />}
      {can('stock') && <StockAlert />}

      <div className="grid gap-4 lg:grid-cols-2">
        {(['arrivals', 'departures'] as const).map((k) => (
          <section key={k} className="card">
            <div className="section-title">{t(`dashboard.${k}`)}</div>
            <div className="mb-3 text-xs text-stone-500">{t(`dashboard.${k}Sub`)}</div>
            {!data || data[k].length === 0 ? (
              <p className="text-sm text-stone-400">{t('dashboard.noMovement')}</p>
            ) : (
              <ul className="space-y-2">
                {data[k].map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl bg-sand-50 px-3 py-2">
                    <div className="flex-1">
                      <div className="text-sm font-medium">{r.guest_name || '—'}</div>
                      <div className="text-xs text-stone-500">
                        {roomName(r)} · {r.guests} pers.
                      </div>
                    </div>
                    <span className={`chip ${SOURCE_CHIPS[r.source]}`}>{t(`source.${r.source}`)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {can('staff') && <TeamToday />}

      <section>
        <div className="section-title">{t('dashboard.roomsToday')}</div>
        <div className="mb-3 text-xs text-stone-500">{t('dashboard.roomsTodaySub')}</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {rooms.map((room) => {
            const stay = data?.inHouse.find((r) => r.room_id === room.id)
            return (
              <div
                key={room.id}
                className={`rounded-2xl border p-4 transition ${
                  stay ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'
                }`}
              >
                <div className="flex items-start gap-2">
                  <div className={`flex-1 text-sm font-medium ${stay ? 'text-red-950' : 'text-emerald-950'}`}>{room.name}</div>
                  <span className={`chip ${stay ? 'bg-red-100 text-red-700 ring-red-200' : 'bg-emerald-100 text-emerald-700 ring-emerald-200'}`}>
                    {stay ? t('dashboard.occupied') : t('dashboard.free')}
                  </span>
                </div>
                <div className={`mt-2 text-xs ${stay ? 'text-red-800/70' : 'text-emerald-800/70'}`}>
                  {stay ? `${stay.guest_name || '—'} → ${format(new Date(stay.check_out), 'dd/MM')}` : `${Number(room.base_price_mad)} MAD ${t('planning.perNight')}`}
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
