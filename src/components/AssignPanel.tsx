import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { freeRoomsFor, neighborNights, roomFree } from '../lib/assign'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { Reservation, Room, RoomCategory } from '../lib/types'
import { Modal } from './Modal'

/**
 * Panneau d'attribution : propose les chambres de la catégorie libres sur
 * toute la période du séjour, avec l'occupation voisine comme aide au choix.
 * Un clic attribue (room_id posé, category_id conservé pour l'historique).
 */
export function AssignPanel({
  reservation,
  rooms,
  categories,
  reservations,
  onClose,
  onAssigned,
}: {
  reservation: Reservation
  rooms: Room[]
  categories: RoomCategory[]
  /** réservations à prendre en compte pour les disponibilités (fenêtre autour du séjour) */
  reservations: Reservation[]
  onClose: () => void
  onAssigned: () => void
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const category = categories.find((c) => c.id === reservation.category_id)
  const pool = reservation.category_id ? rooms.filter((r) => r.category_id === reservation.category_id) : rooms
  const free = new Set(freeRoomsFor(reservation, rooms, reservations).map((r) => r.id))

  async function assign(room: Room) {
    setBusy(room.id)
    setError(null)
    const { error } = await supabase.from('reservations').update({ room_id: room.id }).eq('id', reservation.id)
    setBusy(null)
    if (error) return setError(friendlyError(error))
    onAssigned()
  }

  return (
    <Modal title={t('assign.title')} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-stone-600">
          {t('assign.intro', {
            guest: reservation.guest_name || '—',
            category: category?.name ?? t('assign.noCategory'),
          })}
        </p>
        {pool.length === 0 ? (
          <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">{t('assign.noRooms')}</p>
        ) : (
          <ul className="space-y-2">
            {pool.map((room) => {
              const isFree = free.has(room.id)
              const neighbors = neighborNights(room.id, reservation, reservations)
              return (
                <li key={room.id}>
                  <button
                    type="button"
                    disabled={!isFree || busy !== null}
                    onClick={() => assign(room)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-start transition ${
                      isFree
                        ? 'border-sand-200 bg-white hover:border-brand-500 hover:bg-brand-50'
                        : 'cursor-not-allowed border-sand-100 bg-sand-50 opacity-60'
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{room.name}</span>
                      <span className="block text-xs text-stone-500">
                        {room.capacity} pers. · {t('assign.neighbors', { count: neighbors })}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        isFree ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {busy === room.id ? t('common.loading') : isFree ? t('assign.free') : t('assign.occupied')}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {free.size === 0 && pool.length > 0 && <p className="text-sm text-amber-700">{t('assign.noneFree')}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="button" className="btn-ghost" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
    </Modal>
  )
}

/** Vérifie qu'une chambre reste libre (utilisé par le planning avant réattribution) */
export { roomFree }
