import { addDays, eachDayOfInterval, format, parseISO } from 'date-fns'
import type { Reservation, Room, RoomCategory } from './types'

/** Une réservation sans chambre est « à attribuer » (statut métier inchangé) */
export const isUnassigned = (r: Reservation) => !r.room_id && r.status !== 'cancelled' && r.status !== 'blocked'

const overlaps = (r: Reservation, from: string, to: string) => r.check_in < to && r.check_out > from

/** La chambre est libre sur toute la période [from, to) ? (réservations attribuées + fermetures) */
export function roomFree(roomId: string, from: string, to: string, reservations: Reservation[], excludeId?: string) {
  return !reservations.some(
    (r) => r.id !== excludeId && r.room_id === roomId && r.status !== 'cancelled' && overlaps(r, from, to),
  )
}

/** Chambres candidates pour attribuer une réservation : celles de sa catégorie (toutes si aucune), libres sur la période */
export function freeRoomsFor(r: Reservation, rooms: Room[], reservations: Reservation[]) {
  const pool = r.category_id ? rooms.filter((x) => x.category_id === r.category_id) : rooms
  return pool.filter((x) => roomFree(x.id, r.check_in, r.check_out, reservations, r.id))
}

/**
 * Occupation voisine d'une chambre autour du séjour (±14 jours, hors séjour
 * lui-même) : aide le manager à choisir la chambre la moins « coincée ».
 */
export function neighborNights(roomId: string, r: Reservation, reservations: Reservation[]) {
  const from = format(addDays(parseISO(r.check_in), -14), 'yyyy-MM-dd')
  const to = format(addDays(parseISO(r.check_out), 14), 'yyyy-MM-dd')
  let nights = 0
  for (const o of reservations) {
    if (o.id === r.id || o.room_id !== roomId || o.status === 'cancelled') continue
    const s = o.check_in > from ? o.check_in : from
    const e = o.check_out < to ? o.check_out : to
    if (s < e) nights += eachDayOfInterval({ start: parseISO(s), end: addDays(parseISO(e), -1) }).length
  }
  return nights
}

/**
 * Survente de catégorie : une nuit où les réservations de la catégorie
 * (attribuées + en attente) dépassent le nombre de chambres de la catégorie.
 */
export function categoryOverbooked(r: Reservation, rooms: Room[], reservations: Reservation[]) {
  if (!r.category_id) return false
  const capacity = rooms.filter((x) => x.category_id === r.category_id).length
  if (!capacity) return false
  const nights = eachDayOfInterval({ start: parseISO(r.check_in), end: addDays(parseISO(r.check_out), -1) })
  return nights.some((d) => {
    const isoDay = format(d, 'yyyy-MM-dd')
    const count = reservations.filter(
      (o) =>
        o.category_id === r.category_id &&
        o.status !== 'cancelled' &&
        o.status !== 'blocked' &&
        o.check_in <= isoDay &&
        o.check_out > isoDay,
    ).length
    return count > capacity
  })
}

/** Libellé d'hébergement d'une réservation : chambre, ou « À attribuer » (+ catégorie) */
export function stayLabel(
  r: Reservation,
  rooms: Room[],
  categories: RoomCategory[],
  toAssignLabel: string,
) {
  const room = rooms.find((x) => x.id === r.room_id)
  if (room) return room.name
  const cat = categories.find((c) => c.id === r.category_id)
  return cat ? `${toAssignLabel} · ${cat.name}` : toAssignLabel
}
