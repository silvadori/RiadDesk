import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PoliceFiche } from '../components/PoliceFiche'
import { ReservationForm, type ReservationDraft } from '../components/ReservationForm'
import { useApp } from '../lib/AppContext'
import { stayLabel } from '../lib/assign'
import { supabase } from '../lib/supabase'
import { SOURCE_COLORS, type Reservation } from '../lib/types'

type Filter = 'arrivals' | 'departures' | 'inhouse' | 'upcoming' | 'past' | 'all'
const TODAY_VIEWS: Filter[] = ['arrivals', 'departures', 'inhouse']
const LIST_VIEWS: Filter[] = ['upcoming', 'past', 'all']

export function Reservations() {
  const { t } = useTranslation()
  const { property, rooms, categories, can } = useApp()
  const [filter, setFilter] = useState<Filter>('upcoming')
  const [rows, setRows] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<ReservationDraft | null>(null)
  const [policeFor, setPoliceFor] = useState<Reservation | null>(null)
  const [checkinStatus, setCheckinStatus] = useState<Record<string, 'toVerify' | 'verified'>>({})

  const load = useCallback(async () => {
    if (!property) return
    setLoading(true)
    const today = format(new Date(), 'yyyy-MM-dd')
    let q = supabase.from('reservations').select('*').eq('property_id', property.id).neq('status', 'blocked')
    // vues rapides du jour
    if (filter === 'arrivals') q = q.eq('check_in', today).neq('status', 'cancelled').order('room_id')
    else if (filter === 'departures') q = q.eq('check_out', today).neq('status', 'cancelled').order('room_id')
    else if (filter === 'inhouse') q = q.lte('check_in', today).gt('check_out', today).neq('status', 'cancelled').order('check_out')
    else if (filter === 'upcoming') q = q.gte('check_out', today).order('check_in')
    else if (filter === 'past') q = q.lt('check_out', today).order('check_in', { ascending: false })
    else q = q.order('check_in', { ascending: false })
    const { data } = await q.limit(200)
    setRows(data ?? [])
    setLoading(false)
    // statut d'enregistrement en ligne par réservation
    const ids = (data ?? []).map((r) => r.id)
    if (ids.length) {
      const { data: gs } = await supabase
        .from('reservation_guests')
        .select('reservation_id, verified, submitted_at')
        .in('reservation_id', ids)
      const map: Record<string, 'toVerify' | 'verified'> = {}
      for (const g of gs ?? []) {
        if (!g.submitted_at) continue
        map[g.reservation_id] = map[g.reservation_id] === 'toVerify' || !g.verified ? 'toVerify' : 'verified'
      }
      setCheckinStatus(map)
    }
  }, [property, filter])

  useEffect(() => {
    load()
  }, [load])

  const roomName = (r: Reservation) => stayLabel(r, rooms, categories, t('assign.toAssign'))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-auto text-2xl font-semibold">{t('nav.reservations')}</h1>
        <div className="flex max-w-full overflow-x-auto rounded-xl border border-sand-200 bg-white p-1 whitespace-nowrap">
          {TODAY_VIEWS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-sm ${filter === f ? 'bg-brand-500 text-white' : 'text-stone-600 hover:text-ink'}`}
            >
              {t(`reservation.view_${f}`)}
            </button>
          ))}
        </div>
        <div className="flex max-w-full overflow-x-auto rounded-xl border border-sand-200 bg-white p-1 whitespace-nowrap">
          {LIST_VIEWS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-sm ${filter === f ? 'bg-ink text-sand-100' : 'text-stone-600 hover:text-ink'}`}
            >
              {t(`reservation.${f}`)}
            </button>
          ))}
        </div>
        {can('bookings_create') && (
          <button className="btn-primary max-md:w-full" onClick={() => setEditing({})} disabled={!rooms.length}>
            + {t('calendar.newReservation')}
          </button>
        )}
      </div>

      {/* Téléphone : une carte par réservation */}
      <div className="space-y-2 md:hidden">
        {loading ? (
          <div className="py-6 text-center text-sm text-stone-400">{t('common.loading')}</div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl bg-white py-8 text-center text-sm text-stone-400 ring-1 ring-sand-200/70">{t('common.none')}</div>
        ) : (
          rows.map((r) => {
            const nights = differenceInCalendarDays(parseISO(r.check_out), parseISO(r.check_in))
            const due = Number(r.amount_mad) - Number(r.deposit_paid_mad)
            return (
              <div key={r.id} role="button" onClick={() => setEditing(r)} className="rounded-2xl bg-white p-4 ring-1 ring-sand-200/70 active:bg-sand-50">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-ink">{r.guest_name || '—'}</div>
                    <div className="truncate text-xs text-stone-500">
                      {roomName(r)} · {r.guests} {r.nationality ? `· ${r.nationality}` : ''}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] text-white ${SOURCE_COLORS[r.source]}`}>{t(`source.${r.source}`)}</span>
                </div>
                <div className="mt-3 flex items-center gap-2 text-sm">
                  <span className="tabular-nums">{format(parseISO(r.check_in), 'dd/MM')}</span>
                  <span className="text-stone-300">→</span>
                  <span className="tabular-nums">{format(parseISO(r.check_out), 'dd/MM/yy')}</span>
                  <span className="text-xs text-stone-400">· {t('reservation.nights', { count: nights })}</span>
                  <span className="ms-auto text-xs text-stone-500">{t(`status.${r.status}`)}</span>
                </div>
                <div className="mt-2 flex items-center gap-2 border-t border-sand-100 pt-2">
                  <span className="font-semibold tabular-nums">{Number(r.amount_mad).toLocaleString()} MAD</span>
                  {due > 0 && <span className="text-xs text-amber-600">−{due.toLocaleString()}</span>}
                  {checkinStatus[r.id] && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        checkinStatus[r.id] === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {t(checkinStatus[r.id] === 'verified' ? 'police.statusVerified' : 'police.statusToVerify')}
                    </span>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setPoliceFor(r)
                    }}
                    className="ms-auto py-1 text-xs font-medium text-brand-600"
                  >
                    🪪 {t('reservation.policeFiche')}
                  </button>
                  <Link to={`/messages?reservation=${r.id}`} onClick={(e) => e.stopPropagation()} className="py-1 text-xs font-medium text-brand-600">
                    💬 {t('reservation.sendMessage')}
                  </Link>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block" tabIndex={0} role="region" aria-label={t('nav.reservations')}>
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-start text-xs text-stone-500">
            <tr>
              {['guest', 'room', 'checkIn', 'checkOut', 'source', 'status', 'amount'].map((h) => (
                <th key={h} className="px-4 py-2 text-start font-medium">
                  {t(`reservation.${h}`)}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-stone-400">
                  {t('common.loading')}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-stone-400">
                  {t('common.none')}
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const nights = differenceInCalendarDays(parseISO(r.check_out), parseISO(r.check_in))
                const due = Number(r.amount_mad) - Number(r.deposit_paid_mad)
                return (
                  <tr key={r.id} className="cursor-pointer border-t border-stone-100 hover:bg-stone-50" onClick={() => setEditing(r)}>
                    <td className="px-4 py-2 font-medium">
                      {r.guest_name || '—'}
                      <div className="text-xs font-normal text-stone-400">
                        {r.guests} · {r.nationality ?? ''}
                      </div>
                    </td>
                    <td className="px-4 py-2">{roomName(r)}</td>
                    <td className="px-4 py-2">{format(parseISO(r.check_in), 'dd/MM/yyyy')}</td>
                    <td className="px-4 py-2">
                      {format(parseISO(r.check_out), 'dd/MM/yyyy')}
                      <div className="text-xs text-stone-400">{t('reservation.nights', { count: nights })}</div>
                    </td>
                    <td className="px-4 py-2">
                      <span className={`rounded px-2 py-0.5 text-xs text-white ${SOURCE_COLORS[r.source]}`}>{t(`source.${r.source}`)}</span>
                    </td>
                    <td className="px-4 py-2">{t(`status.${r.status}`)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {Number(r.amount_mad).toLocaleString()} MAD
                      {due > 0 && <div className="text-xs text-amber-600">−{due.toLocaleString()}</div>}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {checkinStatus[r.id] && (
                        <span
                          className={`me-2 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            checkinStatus[r.id] === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {t(checkinStatus[r.id] === 'verified' ? 'police.statusVerified' : 'police.statusToVerify')}
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setPoliceFor(r)
                        }}
                        className="me-3 text-xs text-brand-600 hover:underline"
                      >
                        🪪 {t('reservation.policeFiche')}
                      </button>
                      <Link to={`/messages?reservation=${r.id}`} onClick={(e) => e.stopPropagation()} className="text-xs text-brand-600 hover:underline">
                        💬 {t('reservation.sendMessage')}
                      </Link>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {policeFor && <PoliceFiche reservation={policeFor} onClose={() => setPoliceFor(null)} />}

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
