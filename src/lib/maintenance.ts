/** Maintenance : pannes (tickets), artisans, entretien périodique */
import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'

export const TICKET_CATEGORIES = ['leak', 'plumbing', 'electric', 'ac', 'water_heater', 'broken', 'appliance', 'painting', 'it', 'other'] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]
export const CATEGORY_ICON: Record<TicketCategory, string> = {
  leak: '💧',
  plumbing: '🚿',
  electric: '⚡',
  ac: '❄️',
  water_heater: '🔥',
  broken: '🔨',
  appliance: '📺',
  painting: '🎨',
  it: '💻',
  other: '🔧',
}

export const TICKET_STATUSES = ['todo', 'in_progress', 'waiting', 'done'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]
export const PRIORITIES = ['urgent', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]
export const PRIORITY_DOT: Record<Priority, string> = { urgent: 'bg-red-500', normal: 'bg-ochre-500', low: 'bg-stone-300' }

export const TRADES = ['plumber', 'electrician', 'ac', 'carpenter', 'painter', 'mason', 'locksmith', 'appliance', 'it', 'other'] as const
export type Trade = (typeof TRADES)[number]
/** Métier conseillé pour chaque type de panne */
export const TRADE_FOR: Partial<Record<TicketCategory, Trade>> = {
  leak: 'plumber',
  plumbing: 'plumber',
  water_heater: 'plumber',
  electric: 'electrician',
  ac: 'ac',
  broken: 'carpenter',
  painting: 'painter',
  appliance: 'appliance',
  it: 'it',
}

export interface Contractor {
  id: string
  property_id: string
  name: string
  trade: Trade
  phone: string | null
  notes: string | null
  active: boolean
}

export interface Ticket {
  id: string
  property_id: string
  room_id: string | null
  area: string | null
  category: TicketCategory
  title: string
  description: string | null
  priority: Priority
  status: TicketStatus
  contractor_id: string | null
  cost_mad: number | null
  due_on: string | null
  reported_by: string | null
  hk_photo_id: string | null
  block_id: string | null
  cash_movement_id: string | null
  resolution: string | null
  created_at: string
  started_at: string | null
  resolved_at: string | null
}

export interface Plan {
  id: string
  property_id: string
  title: string
  room_id: string | null
  every_days: number
  last_done: string | null
  notes: string | null
  active: boolean
}

/** Prochaine échéance d'un entretien, et nombre de jours restants (négatif = en retard) */
export function planDue(p: Plan, today = new Date()) {
  if (!p.last_done) return { due: null as Date | null, days: -1 }
  const due = addDays(parseISO(p.last_done), p.every_days)
  return { due, days: differenceInCalendarDays(due, today) }
}

/** Entretiens conseillés pour un riad (modifiables) */
export const SUGGESTED_PLANS: { title: Record<string, string>; every_days: number }[] = [
  { title: { fr: 'Nettoyage des filtres de climatisation', en: 'Clean air-conditioning filters', ar: 'تنظيف مصافي المكيفات' }, every_days: 90 },
  { title: { fr: 'Détartrage du chauffe-eau', en: 'Descale the water heater', ar: 'إزالة الترسبات من سخان الماء' }, every_days: 180 },
  { title: { fr: 'Détartrage des pommeaux et robinets', en: 'Descale shower heads and taps', ar: 'إزالة الترسبات من الصنابير ورؤوس الدش' }, every_days: 60 },
  { title: { fr: 'Contrôle des évacuations de la terrasse (avant les pluies)', en: 'Check terrace drains (before the rains)', ar: 'فحص مجاري السطح (قبل الأمطار)' }, every_days: 180 },
  { title: { fr: 'Entretien du tadelakt et des boiseries', en: 'Tadelakt and woodwork treatment', ar: 'صيانة التادلاكت والخشب' }, every_days: 365 },
  { title: { fr: 'Vérification des extincteurs', en: 'Fire extinguisher check', ar: 'فحص طفايات الحريق' }, every_days: 365 },
  {
    title: {
      fr: 'Désinsectisation (traitement contre les insectes et nuisibles)',
      en: 'Pest control (insect and pest treatment)',
      ar: 'إبادة الحشرات (معالجة ضد الحشرات والآفات)',
    },
    every_days: 90,
  },
  {
    title: {
      fr: 'Rafraîchissement des peintures (chambres, portes, patio)',
      en: 'Paint touch-ups (rooms, doors, patio)',
      ar: 'تجديد الصباغة (الغرف، الأبواب، الصحن)',
    },
    every_days: 365,
  },
  {
    title: {
      fr: 'Contrôle informatique : imprimante, réseau Wi-Fi et PC',
      en: 'IT check: printer, Wi-Fi network and PC',
      ar: 'فحص المعلوميات: الطابعة، شبكة الواي فاي والحاسوب',
    },
    every_days: 90,
  },
]
