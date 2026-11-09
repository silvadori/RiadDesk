import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HousekeepingLog, HousekeepingQr } from '../components/HousekeepingPanels'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, todayIso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { CLEAN_STATUSES, type CleanStatus, type Reservation, type RoomCleaning } from '../lib/types'

const STATUS_STYLE: Record<CleanStatus, string> = {
  dirty: 'bg-red-50 text-red-700 ring-red-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  clean: 'bg-zellige-50 text-zellige-700 ring-zellige-50',
  inspected: 'bg-emerald-600 text-white ring-emerald-600',
}

type Situation = 'turnover' | 'departure' | 'arrival' | 'stayover' | 'vacant'

export function Housekeeping() {
  const { t, i18n } = useTranslation()
  const { rooms, property } = useApp()
  const [day, setDay] = useState(todayIso())
  const [cleaning, setCleaning] = useState<Record<string, RoomCleaning>>({})
  const [res, setRes] = useState<Reservation[]>([])
  const [tick, setTick] = useState(0)

  const load = useCallback(async () => {
    if (!property || !rooms.length) return
    const [c, r] = await Promise.all([
      supabase.from('room_cleaning').select('*').in('room_id', rooms.map((x) => x.id)),
      supabase
        .from('reservations')
        .select('*')
        .eq('property_id', property.id)
        .in('status', ['confirmed', 'pending'])
        .lte('check_in', day)
        .gte('check_out', day),
    ])
    setCleaning(Object.fromEntries((c.data ?? []).map((x) => [x.room_id, x])))
    setRes(r.data ?? [])
  }, [property, rooms, day])

  useEffect(() => {
    load()
    // l'équipe travaille sur téléphone : on rafraîchit l'écran toutes les 30 s
    const id = setInterval(() => {
      load()
      setTick((x) => x + 1)
    }, 30000)
    return () => clearInterval(id)
  }, [load])

  function situation(roomId: string): { kind: Situation; guest?: Reservation } {
    const mine = res.filter((r) => r.room_id === roomId)
    const dep = mine.find((r) => r.check_out === day)
    const arr = mine.find((r) => r.check_in === day)
    const stay = mine.find((r) => r.check_in < day && r.check_out > day)
    if (dep && arr) return { kind: 'turnover', guest: arr }
    if (dep) return { kind: 'departure', guest: dep }
    if (arr) return { kind: 'arrival', guest: arr }
    if (stay) return { kind: 'stayover', guest: stay }
    return { kind: 'vacant' }
  }

  // Par défaut : un départ du jour rend la chambre "à faire"
  const statusOf = (roomId: string): CleanStatus => {
    const s = situation(roomId)
    const saved = cleaning[roomId]
    if (saved && saved.updated_at.slice(0, 10) >= day) return saved.status
    if (s.kind === 'departure' || s.kind === 'turnover') return 'dirty'
    return saved?.status ?? 'clean'
  }

  async function setStatus(roomId: string, status: CleanStatus) {
    setCleaning((prev) => ({ ...prev, [roomId]: { room_id: roomId, status, note: prev[roomId]?.note ?? null, updated_at: new Date().toISOString() } }))
    await supabase.from('room_cleaning').upsert({ room_id: roomId, status, updated_at: new Date().toISOString() })
  }

  async function saveNote(roomId: string, note: string) {
    await supabase.from('room_cleaning').upsert({ room_id: roomId, status: statusOf(roomId), note })
  }

  const counts = rooms.reduce(
    (acc, r) => {
      const s = statusOf(r.id)
      if (s === 'dirty') acc.dirty++
      else if (s === 'in_progress') acc.progress++
      else acc.clean++
      return acc
    },
    { dirty: 0, progress: 0, clean: 0 },
  )

  const order: Situation[] = ['turnover', 'departure', 'arrival', 'stayover', 'vacant']
  const sorted = [...rooms].sort((a, b) => order.indexOf(situation(a.id).kind) - order.indexOf(situation(b.id).kind))

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('hk.title')}
        subtitle={`${t('hk.subtitle', { date: format(parseISO(day), 'EEEE d MMMM', { locale: dateLocale(i18n.language) }) })} · ${t('hk.summary', counts)}`}
        actions={<input type="date" className="input w-auto" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />}
      />

      <HousekeepingQr />
      <HousekeepingLog day={day} refreshKey={tick} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {sorted.map((room) => {
          const s = situation(room.id)
          const status = statusOf(room.id)
          return (
            <div key={room.id} className="card space-y-3">
              <div className="flex items-start gap-2">
                <div className="flex-1">
                  <div className="font-medium">{room.name}</div>
                  <div className="text-xs text-stone-500">
                    {t(`hk.${s.kind}`)}
                    {s.guest && ` · ${s.guest.guest_name || '—'} (${s.guest.guests} pers.)`}
                  </div>
                </div>
                <span className={`chip ${STATUS_STYLE[status]}`}>{t(`hk.${status}`)}</span>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-sand-100 p-1">
                {CLEAN_STATUSES.map((cs) => (
                  <button
                    key={cs}
                    onClick={() => setStatus(room.id, cs)}
                    className={`rounded-lg px-1 py-1.5 text-[11px] transition ${
                      status === cs ? 'bg-white font-semibold text-ink shadow-sm' : 'text-stone-500 hover:text-ink'
                    }`}
                  >
                    {t(`hk.${cs}`)}
                  </button>
                ))}
              </div>
              <input
                className="input text-xs"
                placeholder={t('hk.note')}
                defaultValue={cleaning[room.id]?.note ?? ''}
                key={`${room.id}-${cleaning[room.id]?.note ?? ''}`}
                onBlur={(e) => e.target.value !== (cleaning[room.id]?.note ?? '') && saveNote(room.id, e.target.value)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
