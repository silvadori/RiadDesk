/** Avis clients : note après séjour, redirection vers les plateformes publiques */

export const REVIEW_PLATFORMS = ['google', 'booking', 'tripadvisor', 'airbnb'] as const
export type ReviewPlatform = (typeof REVIEW_PLATFORMS)[number]
export const PLATFORM_LABEL: Record<ReviewPlatform, string> = {
  google: 'Google',
  booking: 'Booking.com',
  tripadvisor: 'Tripadvisor',
  airbnb: 'Airbnb',
}
export const PLATFORM_COLOR: Record<ReviewPlatform, string> = {
  google: '#1a73e8',
  booking: '#003580',
  tripadvisor: '#00aa6c',
  airbnb: '#ff385c',
}

/** Rubriques des notes détaillées (facultatives) */
export const REVIEW_DETAILS = ['cleanliness', 'welcome', 'breakfast', 'location'] as const
export type ReviewDetail = (typeof REVIEW_DETAILS)[number]

export interface ReviewSettings {
  property_id: string
  token: string
  google_url: string | null
  booking_url: string | null
  tripadvisor_url: string | null
  airbnb_url: string | null
  threshold: number
}

export interface Review {
  id: string
  property_id: string
  reservation_id: string | null
  guest_name: string
  rating: number
  details: Partial<Record<ReviewDetail, number>>
  comment: string | null
  public_platform: ReviewPlatform | null
  status: 'new' | 'handled'
  handled_note: string | null
  created_at: string
}

/** Plateformes à proposer : celle d'où vient le voyageur en premier, puis les autres renseignées */
export function orderedPlatforms(links: Partial<Record<ReviewPlatform, string | null>>, source?: string | null) {
  const first: ReviewPlatform | null = source === 'booking' ? 'booking' : source === 'airbnb' ? 'airbnb' : null
  const list = REVIEW_PLATFORMS.filter((p) => links[p])
  return first && list.includes(first) ? [first, ...list.filter((p) => p !== first)] : list
}

/** Lien personnel de notation pour une réservation */
export function reviewUrl(token: string, reservation: string, opts: { lang?: string } = {}) {
  const u = new URL(`/avis/${token}`, window.location.origin)
  u.searchParams.set('r', reservation)
  if (opts.lang) u.searchParams.set('lang', opts.lang)
  return u.toString()
}
