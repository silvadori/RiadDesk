export type Lang = 'fr' | 'ar' | 'en'
export type BookingSource = 'direct' | 'booking' | 'expedia' | 'agency' | 'other'
export type ReservationStatus = 'confirmed' | 'pending' | 'cancelled' | 'blocked'
export type TemplateKind = 'confirmation' | 'arrival' | 'reminder' | 'review'

export const SOURCES: BookingSource[] = ['direct', 'booking', 'expedia', 'agency', 'other']
export const STATUSES: ReservationStatus[] = ['confirmed', 'pending', 'blocked', 'cancelled']
export const LANGS: Lang[] = ['fr', 'ar', 'en']
export const TEMPLATE_KINDS: TemplateKind[] = ['confirmation', 'arrival', 'reminder', 'review']

export interface Property {
  id: string
  name: string
  city: string
  whatsapp_phone: string | null
  default_language: Lang
  legal_name: string | null
  address: string | null
  ice: string | null
  if_number: string | null
  rc: string | null
  patente: string | null
  manager_first_name: string | null
  manager_last_name: string | null
  services_currency?: 'MAD' | 'EUR'
  eur_rate?: number
  /** Intégration HotelRunner (lecture seule par défaut, push séparé) */
  hotelrunner_hr_id?: string | null
  hotelrunner_enabled?: boolean
  hotelrunner_push_enabled?: boolean
}

export interface Room {
  id: string
  property_id: string
  name: string
  capacity: number
  base_price_mad: number
  ical_export_token: string
  position: number
}

export interface IcalFeed {
  id: string
  room_id: string
  source: BookingSource
  url: string
  last_synced_at: string | null
  last_error: string | null
}

/** Correspondance chambre Riadivo <-> chambre / tarif HotelRunner */
export interface HotelRunnerRoomMapping {
  id: string
  property_id: string
  room_id: string
  hotelrunner_room_id: string
  hotelrunner_rate_id: string | null
  created_at: string
}

/** Journal de synchronisation HotelRunner */
export interface HotelRunnerSyncLog {
  id: string
  property_id: string | null
  action: string
  status: 'ok' | 'error'
  detail: Record<string, unknown>
  created_at: string
}

export interface Reservation {
  id: string
  property_id: string
  room_id: string
  source: BookingSource
  status: ReservationStatus
  guest_name: string
  guest_phone: string | null
  guest_email: string | null
  nationality: string | null
  id_document: string | null
  guests: number
  language: Lang
  check_in: string
  check_out: string
  amount_mad: number
  deposit_paid_mad: number
  notes: string | null
  /** heure à laquelle le client a quitté la chambre le jour du départ */
  checked_out_at?: string | null
  /** jeton du lien privé d'enregistrement en ligne */
  checkin_token?: string
}

export type IdDocumentType = 'cin' | 'passport' | 'other'

/** Voyageur hébergé, pour la fiche de police (fiche d'hébergement DGSN) */
export interface ReservationGuest {
  id: string
  reservation_id: string
  property_id: string
  first_name: string
  last_name: string
  birth_date: string | null
  birth_place: string | null
  nationality: string | null
  profession: string | null
  home_address: string | null
  id_type: IdDocumentType
  id_number: string | null
  id_issued_date: string | null
  id_issued_place: string | null
  is_main: boolean
  position: number
  photo_path?: string | null
  verified?: boolean
  submitted_at?: string | null
  /** champs du bulletin officiel (décret 2-15-865) */
  gender?: 'M' | 'F' | null
  residence_country?: string | null
  children_count?: number | null
}

/** Déclaration quotidienne STDN : une ligne par riad et par jour déclaré */
export interface StdnDeclaration {
  id: string
  property_id: string
  declaration_date: string
  declared_at: string
  declared_by: string | null
  guests_count: number
  created_at: string
}

export interface MessageTemplate {
  id: string
  property_id: string
  kind: TemplateKind
  language: Lang
  body: string
}

export const SOURCE_COLORS: Record<BookingSource, string> = {
  direct: 'bg-emerald-600',
  booking: 'bg-[#003b95]',
  expedia: 'bg-amber-500',
  agency: 'bg-violet-600',
  other: 'bg-stone-500',
}

/** Mêmes couleurs, en valeur (graphiques SVG) */
export const SOURCE_HEX: Record<BookingSource, string> = {
  direct: '#059669',
  booking: '#003b95',
  expedia: '#f59e0b',
  agency: '#7c3aed',
  other: '#78716c',
}

export const SOURCE_CHIPS: Record<BookingSource, string> = {
  direct: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  booking: 'bg-blue-50 text-[#003b95] ring-blue-200',
  expedia: 'bg-amber-50 text-amber-800 ring-amber-200',
  agency: 'bg-violet-50 text-violet-800 ring-violet-200',
  other: 'bg-stone-100 text-stone-700 ring-stone-200',
}

export type CashKind = 'income' | 'expense' | 'float'
export type CashMethod = 'cash' | 'card'
export type DocType = 'invoice' | 'receipt' | 'none'

export interface CashMovement {
  id: string
  property_id: string
  occurred_on: string
  kind: CashKind
  method: CashMethod
  amount_mad: number
  label: string
  category: string | null
  doc_type: DocType
  vat_rate: number | null
  invoice_paid: boolean | null
  reservation_id: string | null
  receipt_path: string | null
  created_at: string
}

export const EXPENSE_CATEGORIES = ['groceries', 'laundry', 'maintenance', 'salaries', 'utilities', 'commissions', 'supplies', 'other'] as const
export const INCOME_CATEGORIES = ['stay', 'breakfast', 'dinner', 'extras', 'transfer', 'other'] as const

export type CleanStatus = 'dirty' | 'in_progress' | 'clean' | 'inspected'
export const CLEAN_STATUSES: CleanStatus[] = ['dirty', 'in_progress', 'clean', 'inspected']

export interface RoomCleaning {
  room_id: string
  status: CleanStatus
  note: string | null
  updated_at: string
}

export interface RoomRate {
  room_id: string
  date: string
  price_mad: number
}

export interface InvoiceLine {
  label: string
  quantity: number
  unit_ttc: number
  vat_rate: number
}

export interface Invoice {
  id: string
  property_id: string
  number: string
  issued_on: string
  reservation_id: string | null
  customer_name: string
  customer_address: string | null
  lines: InvoiceLine[]
  total_ht: number
  total_vat: number
  tourist_tax: number
  total_ttc: number
  status: 'issued' | 'paid' | 'cancelled'
  notes: string | null
  zoho_invoice_id?: string | null
}

export interface Extra {
  id: string
  property_id: string
  reservation_id: string
  occurred_on: string
  label: string
  quantity: number
  unit_price_mad: number
  vat_rate: number
}

export interface StatementLine {
  id: string
  property_id: string
  source: 'bank' | 'cmi'
  occurred_on: string
  label: string
  amount_mad: number
  matched_cash_id: string | null
  matched_reservation_id: string | null
  ignored: boolean
}

export type ContractType = 'cdi' | 'cdd' | 'seasonal' | 'internship' | 'other'

export interface Staff {
  id: string
  property_id: string
  full_name: string
  first_name: string | null
  last_name: string | null
  role: string | null
  phone: string | null
  email: string | null
  address: string | null
  birth_date: string | null
  cin: string | null
  cnss_number: string | null
  monthly_salary_mad: number | null
  hired_on: string
  contract_type: ContractType
  contract_end: string | null
  trial_end: string | null
  rest_day: number
  team: 'reception' | 'housekeeping' | 'kitchen' | 'maintenance' | 'other'
  shift: 'day' | 'night' | 'normal'
  shift_start: string
  shift_end: string
  meal_allowance_mad: number
  meal_included: boolean
  notes: string | null
  active: boolean
}

export interface StaffLeave {
  id: string
  staff_id: string
  kind: 'paid' | 'special' | 'sick' | 'unjustified' | 'unpaid' | 'other'
  start_date: string
  end_date: string
  note: string | null
}

export interface HolidayRow {
  property_id: string
  date: string
  name: string
  religious: boolean
}

export interface Website {
  property_id: string
  slug: string
  published: boolean
  title: string | null
  tagline: string | null
  description: string | null
  hero_url: string | null
  contact_email: string | null
  contact_phone: string | null
}

export interface PricingSettings {
  weekend: { enabled: boolean; days: number[]; pct: number }
  lastMinute: { enabled: boolean; days: number; pct: number }
  occupancy: { enabled: boolean; threshold: number; pct: number }
  seasons: { name: string; start: string; end: string; pct: number }[]
  floorPct: number
  ceilingPct: number
}

export const DEFAULT_PRICING: PricingSettings = {
  weekend: { enabled: true, days: [5, 6], pct: 15 },
  lastMinute: { enabled: true, days: 3, pct: -15 },
  occupancy: { enabled: true, threshold: 75, pct: 10 },
  seasons: [],
  floorPct: 70,
  ceilingPct: 200,
}

export interface Subscription {
  property_id: string
  plan: 'free' | 'pro'
  status: 'active' | 'pending_payment' | 'expired'
  billing: 'monthly' | 'yearly' | null
  payment_method: 'transfer' | 'cashplus' | null
  amount_mad: number | null
  payment_reference: string | null
  proof_path: string | null
  proof_uploaded_at: string | null
  requested_at: string | null
  current_period_end: string | null
  is_trial: boolean
}

export interface Pricing {
  pro_monthly_mad: number
  pro_yearly_mad: number
  free_max_rooms: number
}

export interface PaymentInfo {
  bank_name: string
  account_holder: string
  rib: string
  swift: string
  cashplus_name: string
  cashplus_phone: string
  whatsapp: string
}

export const DEFAULT_PRICING_PLAN: Pricing = { pro_monthly_mad: 299, pro_yearly_mad: 2990, free_max_rooms: 3 }
