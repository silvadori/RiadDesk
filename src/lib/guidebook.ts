/** Livret d'accueil numérique : contenu, textes par défaut, lien public */
import type { Lang } from './types'

/** Texte traduit (français, anglais, arabe) */
export type T3 = Partial<Record<Lang, string>>

export const PLACE_KINDS = ['restaurant', 'cafe', 'hammam', 'souk', 'visit', 'other'] as const
export type PlaceKind = (typeof PLACE_KINDS)[number]
export const PLACE_ICON: Record<PlaceKind, string> = { restaurant: '🍽️', cafe: '☕', hammam: '🛁', souk: '🛍️', visit: '🕌', other: '📍' }

export interface Place {
  name: string
  kind: PlaceKind
  note: T3
  map_url: string
}

export interface GuidebookContent {
  welcome: T3
  wifi_name: string
  wifi_password: string
  checkin_time: string
  checkout_time: string
  breakfast: T3
  address: string
  map_url: string
  access: T3
  rules: T3
  places: Place[]
}

export const emptyGuidebook = (propertyName: string): GuidebookContent => ({
  welcome: {
    fr: `Bienvenue au ${propertyName} ! Toute l’équipe est heureuse de vous accueillir. Vous trouverez ici tout ce qu’il faut savoir pour votre séjour.`,
    en: `Welcome to ${propertyName}! The whole team is delighted to host you. Here is everything you need to know for your stay.`,
    ar: `مرحبا بكم في ${propertyName}! يسعد فريقنا باستقبالكم. تجدون هنا كل ما تحتاجون معرفته خلال إقامتكم.`,
  },
  wifi_name: '',
  wifi_password: '',
  checkin_time: '14:00',
  checkout_time: '12:00',
  breakfast: { fr: 'Servi sur la terrasse de 8 h à 10 h 30.', en: 'Served on the terrace from 8 to 10:30 am.', ar: 'يقدم في السطح من الساعة 8 إلى 10:30 صباحا.' },
  address: '',
  map_url: '',
  access: {
    fr: 'Les voitures n’entrent pas dans la médina : nous pouvons venir vous chercher au parking le plus proche. Prévenez-nous de votre heure d’arrivée par WhatsApp.',
    en: 'Cars cannot enter the medina: we can meet you at the nearest car park. Let us know your arrival time on WhatsApp.',
    ar: 'لا تدخل السيارات إلى المدينة القديمة: يمكننا استقبالكم في أقرب موقف سيارات. أخبرونا بساعة وصولكم عبر واتساب.',
  },
  rules: {
    fr: 'Merci de respecter le calme du riad après 22 h. Il est interdit de fumer dans les chambres.',
    en: 'Please keep the riad quiet after 10 pm. Smoking is not allowed in the rooms.',
    ar: 'يرجى احترام هدوء الرياض بعد الساعة 10 ليلا. يمنع التدخين في الغرف.',
  },
  places: [],
})

/** Complète un contenu enregistré avec les valeurs par défaut (nouveaux champs) */
export const withDefaults = (c: Partial<GuidebookContent> | null | undefined, propertyName: string): GuidebookContent => ({
  ...emptyGuidebook(propertyName),
  ...(c ?? {}),
  places: c?.places ?? [],
})

/** Texte dans la langue demandée, sinon français, sinon la première langue remplie */
export const pick = (t: T3 | undefined, lang: string) => (t?.[lang as Lang] || t?.fr || t?.en || t?.ar || '').trim()

/** Lien public du livret (prénom du voyageur et langue facultatifs) */
export function guidebookUrl(token: string, opts: { name?: string; lang?: string; reservation?: string } = {}) {
  const u = new URL(`/livret/${token}`, window.location.origin)
  if (opts.name) u.searchParams.set('n', opts.name.split(' ')[0])
  if (opts.lang) u.searchParams.set('lang', opts.lang)
  // réservation : relie les services commandés au séjour (facturation)
  if (opts.reservation) u.searchParams.set('r', opts.reservation)
  return u.toString()
}
