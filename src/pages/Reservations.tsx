import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ReservationForm, type ReservationDraft } from '../components/ReservationForm'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { SOURCE_COLORS, type Reservation } from '../lib/types'

type Filter = 'upcoming' | 'past' | 'all'

export function Reservations() {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [filter, setFilter] = useState<Filter>('upcoming')
  const [rows, setRows] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<ReservationDraft | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    setLoading(true)
    const today = format(new Date(), 'yyyy-MM-dd')
    let q = supabase.from('reservations').select('*').eq('property_id', property.id).neq('status', 'blocked')
    if (filter === 'upcoming') q = q.gte('check_out', today).order('check_in')
    else if (filter === 'past') q = q.lt('check_out', today).order('check_in', { ascending: false })
    else q = q.order('check_in', { ascending: false })
    const { data } = await q.limit(200)
    setRows(data ?? [])
    setLoading(false)
  }, [property, filter])

  useEffect(() => {
    load()
  }, [load])

  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? '—'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-auto text-2xl font-semibold">{t('nav.reservations')}</h1>
        {(['upcoming', 'past', 'all'] as Filter[]).map((f) => (
          <button key={f} className={filter === f ? 'btn-primary' : 'btn-ghost'} onClick={() => setFilter(f)}>
            {t(`reservation.${f}`)}
          </button>
        ))}
        <button className="btn-primary" onClick={() => setEditing({})} disabled={!rooms.length}>
          + {t('calendar.newReservation')}
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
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
                    <td className="px-4 py-2">{roomName(r.room_id)}</td>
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
                    <td className="px-4 py-2">
                      <Link
                        to={`/messages?reservation=${r.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs text-brand-600 hover:underline"
                      >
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
