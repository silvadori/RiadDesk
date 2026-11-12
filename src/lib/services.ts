/** Extras & services proposés aux voyageurs */
import type { T3 } from './guidebook'

export const SERVICE_KINDS = ['transfer', 'dinner', 'hammam', 'excursion', 'cooking', 'breakfast', 'other'] as const
export type ServiceKind = (typeof SERVICE_KINDS)[number]
export const SERVICE_ICON: Record<ServiceKind, string> = {
  transfer: '🚐',
  dinner: '🍲',
  hammam: '🛁',
  excursion: '🏜️',
  cooking: '👩‍🍳',
  breakfast: '🥐',
  other: '✨',
}

export interface Service {
  id: string
  property_id: string
  kind: ServiceKind
  name: T3
  description: T3
  price_mad: number
  per_person: boolean
  active: boolean
  position: number
}

export type RequestStatus = 'pending' | 'confirmed' | 'declined' | 'done'
export interface ServiceRequest {
  id: string
  property_id: string
  service_id: string | null
  service_name: string
  reservation_id: string | null
  guest_name: string
  guest_contact: string | null
  wanted_date: string | null
  wanted_time: string | null
  persons: number
  note: string | null
  total_mad: number
  currency?: Currency
  status: RequestStatus
  extra_id: string | null
  created_at: string
}

export type Currency = 'MAD' | 'EUR'
/** Montant dans la devise du catalogue des extras */
export const money = (n: number, cur: Currency = 'MAD') =>
  cur === 'EUR' ? `${Math.round(n).toLocaleString('fr-FR')} €` : `${Math.round(n).toLocaleString('fr-FR')} MAD`

/** Catalogue de départ (modifiable), prix indicatifs en MAD */
export const DEFAULT_SERVICES: Omit<Service, 'id' | 'property_id'>[] = [
  {
    kind: 'transfer',
    name: { fr: 'Transfert aéroport', en: 'Airport transfer', ar: 'نقل من وإلى المطار' },
    description: {
      fr: 'Accueil à l’aéroport et accompagnement jusqu’au riad.',
      en: 'Airport pick-up and escort to the riad.',
      ar: 'الاستقبال في المطار والمرافقة إلى الرياض.',
    },
    price_mad: 250,
    per_person: false,
    active: true,
    position: 1,
  },
  {
    kind: 'dinner',
    name: { fr: 'Dîner marocain au riad', en: 'Moroccan dinner at the riad', ar: 'عشاء مغربي في الرياض' },
    description: {
      fr: 'Tajine ou couscous servi sur la terrasse. À réserver la veille.',
      en: 'Tagine or couscous served on the terrace. Book the day before.',
      ar: 'طاجين أو كسكس يقدم في السطح. يحجز في اليوم السابق.',
    },
    price_mad: 200,
    per_person: true,
    active: true,
    position: 2,
  },
  {
    kind: 'hammam',
    name: { fr: 'Hammam & massage', en: 'Hammam & massage', ar: 'حمام وتدليك' },
    description: {
      fr: 'Gommage au savon noir et massage relaxant (1 h 30).',
      en: 'Black soap scrub and relaxing massage (1h30).',
      ar: 'تقشير بالصابون البلدي وتدليك (ساعة ونصف).',
    },
    price_mad: 350,
    per_person: true,
    active: true,
    position: 3,
  },
  {
    kind: 'excursion',
    name: { fr: 'Excursion vallée de l’Ourika', en: 'Ourika valley day trip', ar: 'رحلة إلى وادي أوريكا' },
    description: {
      fr: 'Journée dans l’Atlas avec chauffeur, déjeuner chez l’habitant.',
      en: 'Day in the Atlas with a driver, lunch with a local family.',
      ar: 'يوم في الأطلس مع سائق وغداء عند السكان.',
    },
    price_mad: 400,
    per_person: true,
    active: true,
    position: 4,
  },
  {
    kind: 'cooking',
    name: { fr: 'Cours de cuisine', en: 'Cooking class', ar: 'درس في الطبخ' },
    description: {
      fr: 'Visite du marché puis préparation d’un tajine avec notre cuisinière.',
      en: 'Market visit then cooking a tagine with our cook.',
      ar: 'زيارة السوق ثم تحضير طاجين مع طباختنا.',
    },
    price_mad: 450,
    per_person: true,
    active: true,
    position: 5,
  },
]
