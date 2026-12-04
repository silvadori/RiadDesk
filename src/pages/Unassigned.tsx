import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AssignPanel } from '../components/AssignPanel'
import { PageHeader, Kpi } from '../components/PageHeader'
import { ReservationForm, type ReservationDraft } from '../components/ReservationForm'
import { useApp } from '../lib/AppContext'
import { categoryOverbooked, isUnassigned } from '../lib/assign'
import { dateLocale, iso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { SOURCE_COLORS, type Reservation } from '../lib/types'

/**
 * File « À attribuer » : réservations reçues par catégorie, sans chambre
 * précise. Le manager attribue une chambre libre en un clic ; la réservation
 * redescend alors dans le Google Sheet via la synchronisation existante.
 */
export function Unassigned() {
  const { t, i18n } = useTranslation()
  const { property, rooms, categories } = useApp()
  const [pending, setPending] = useState<Reservation[]>([])
  const [windowRes, setWindowRes] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [assignFor, setAssignFor] = useState<Reservation | null>(null)
  const [editing, setEditing] = useState<ReservationDraft | null>(null)

  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    setLoading(true)
    const { data } = await supabase
      .from('reservations')
      .select('*')
      .eq('property_id', property.id)
      .is('room_id', null)
      .not('status', 'in', '("cancelled","blocked")')
      .order('check_in')
    const list = (data ?? []) as Reservation[]
    setPending(list)
    // fenêtre de disponibilités autour des séjours en attente (±14 jours)
    if (list.length) {
      const from = iso(addDays(parseISO(list[0].check_in), -14))
      const to = iso(addDays(parseISO(list[list.length - 1].check_out), 14))
      const { data: win } = await supabase
        .from('reservations')
        .select('*')
        .eq('property_id', property.id)
        .neq('status', 'cancelled')
        .lt('check_in', to)
        .gt('check_out', from)
      setWindowRes((win ?? []) as Reservation[])
    } else setWindowRes([])
    setLoading(false)
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const categoryName = (r: Reservation) => categories.find((c) => c.id === r.category_id)?.name ?? t('assign.noCategory')

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.attribution')} subtitle={t('assign.subtitle')} />

      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <Kpi label={t('assign.pendingCount')} value={pending.length} tone={pending.length ? 'danger' : 'default'} />
        <Kpi
          label={t('assign.overbookedCount')}
          value={pending.filter((r) => categoryOverbooked(r, rooms, windowRes)).length}
        />
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-stone-400">{t('common.loading')}</div>
      ) : pending.length === 0 ? (
        <div className="card py-10 text-center">
          <div className="text-2xl">✅</div>
          <p className="mt-2 text-sm text-stone-500">{t('assign.empty')}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {pending.map((r) => {
            const nights = differenceInCalendarDays(parseISO(r.check_out), parseISO(r.check_in))
            const over = categoryOverbooked(r, rooms, windowRes)
            return (
              <div key={r.id} className="card flex flex-wrap items-center gap-3 !p-4">
                <div className="min-w-0 flex-1 cursor-pointer" role="button" onClick={() => setEditing(r)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{r.guest_name || '—'}</span>
                    <span className={`rounded px-2 py-0.5 text-[11px] text-white ${SOURCE_COLORS[r.source]}`}>{t(`source.${r.source}`)}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">{categoryName(r)}</span>
                    {over && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">{t('assign.overbooked')}</span>
                    )}
                  </div>
                  <div className="mt-1 text-sm text-stone-600">
                    {format(parseISO(r.check_in), 'EEE d MMM', { locale })} → {format(parseISO(r.check_out), 'EEE d MMM yyyy', { locale })} ·{' '}
                    {t('reservation.nights', { count: nights })} · {r.guests} pers.
                    {Number(r.amount_mad) > 0 && <> · {Number(r.amount_mad).toLocaleString()} MAD</>}
                  </div>
                </div>
                <button className="btn-primary" onClick={() => setAssignFor(r)}>
                  {t('assign.assign')}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {assignFor && (
        <AssignPanel
          reservation={assignFor}
          rooms={rooms}
          categories={categories}
          reservations={windowRes}
          onClose={() => setAssignFor(null)}
          onAssigned={() => {
            setAssignFor(null)
            load()
          }}
        />
      )}

      {editing && (
        <ReservationForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}

export { isUnassigned }
