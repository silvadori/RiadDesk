import { format, parseISO } from 'date-fns'
import type { Property, Reservation, Room } from './types'

/** extra.guidebook : lien du livret d'accueil personnalisé · extra.review : lien de notation du séjour */
export function fillTemplate(body: string, r: Reservation, property: Property, room?: Room, extra: { guidebook?: string; review?: string } = {}) {
  const date = (d: string) => format(parseISO(d), 'dd/MM/yyyy')
  return body
    .replaceAll('{guest_name}', r.guest_name || '')
    .replaceAll('{check_in}', date(r.check_in))
    .replaceAll('{check_out}', date(r.check_out))
    .replaceAll('{property_name}', property.name)
    .replaceAll('{room_name}', room?.name ?? '')
    .replaceAll('{livret}', extra.guidebook ?? '')
    .replaceAll('{avis}', extra.review ?? '')
}

/** Lien WhatsApp prérempli (V1, sans API) */
export function whatsappLink(phone: string | null, text: string) {
  const digits = (phone ?? '').replace(/[^\d]/g, '').replace(/^00/, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
