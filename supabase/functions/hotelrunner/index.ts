// Edge Function : intégration HotelRunner (App Manager API, REST JSON v2).
// Documentation officielle : https://developers.hotelrunner.com (Custom Apps REST API).
// Base : https://app.hotelrunner.com/api/v2/apps — authentification par propriété :
// paramètres de requête `token` (TOKEN) + `hr_id` (HR_ID), générés dans le panneau
// HotelRunner du riad (My Property → HotelRunner Apps).
// Limites HotelRunner : 250 requêtes/jour/propriété, 5/min/propriété, 75/min/app.
//
// MODE PAR DÉFAUT = LECTURE SEULE : pull_reservations (récupération + acknowledge)
// est la seule synchro active. push_availability_rates n'agit que si
// properties.hotelrunner_push_enabled est vrai (défaut false) — le push écrase
// les disponibilités/tarifs côté HotelRunner (voir docs/hotelrunner-setup.md).
//
// Trois modes d'appel :
//  1. Interne (pg_net : cron pull 10 min + déclencheur push, voir migration 20261204000004)
//       POST { action: 'pull_reservations' | 'push_availability_rates', property_id?, room_id?, date_from?, date_to?, full? }
//       en-tête x-push-secret=<hook_secret de push_config>
//  2. Utilisateur connecté (interface Paramètres → Canaux, propriétaire uniquement)
//       POST { action: 'status' | 'save_credentials' | 'test_connection' | 'sync_now' | 'disconnect', property_id, hr_id?, token?, full? }
//       en-tête Authorization: Bearer <JWT utilisateur>
//  3. Webhook HotelRunner (push temps réel des réservations, optionnel)
//       POST <payload réservation> — authentifié par le secret partagé
//       HOTELRUNNER_WEBHOOK_SECRET (en-tête x-hotelrunner-secret ou ?secret=) si défini.
//       Le polling toutes les 10 minutes reste le mécanisme principal.
//
// Endpoints HotelRunner utilisés (doc Custom Apps REST API v2) :
//  - GET  /rooms                       liste des chambres (inv_code, rate_code, devise…)
//  - GET  /infos/connected_channels    canaux connectés
//  - GET  /reservations                réservations (undelivered=true par défaut, pagination)
//  - PUT  /reservations/~              acknowledge (message_uid, pms_number)
//  - PUT  /rooms/daily                 envoi groupé disponibilités/tarifs (JSON, 90 dates max/appel)
//  - PUT  /rooms/~                     envoi sur plage de dates (paramètres en query string)
//
// Déployer sans vérification JWT : supabase functions deploy hotelrunner --no-verify-jwt
// (l'authentification est vérifiée dans le code, comme ical-import / send-push).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const HR_BASE = 'https://app.hotelrunner.com/api/v2/apps'
const WEBHOOK_SECRET = Deno.env.get('HOTELRUNNER_WEBHOOK_SECRET') ?? ''

// Garde-fous quota HotelRunner (250 req/jour/propriété, 5/min/propriété)
const MIN_CALL_GAP_MS = 2_500 // espacement minimal entre deux appels dans une même exécution
const MAX_CALLS_PER_RUN = 24 // plafond dur par exécution (le cron repassera dans 10 min)
const MAX_PULL_PAGES = 3 // 3 × 50 réservations par exécution

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret, x-hotelrunner-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

class HrError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

// ---------------------------------------------------------------------------
// Client API HotelRunner (token + hr_id en paramètres de requête)
// ---------------------------------------------------------------------------

interface HrCreds {
  hr_id: string
  token: string
}

let lastCallAt = 0
let callsThisRun = 0

async function hrCall(creds: HrCreds, method: string, path: string, opts: { query?: Record<string, string>; body?: unknown } = {}): Promise<any> {
  if (callsThisRun >= MAX_CALLS_PER_RUN) throw new HrError(`Plafond d'appels HotelRunner atteint pour cette exécution (${MAX_CALLS_PER_RUN}) — reprise au prochain cycle`, 429)
  const wait = lastCallAt + MIN_CALL_GAP_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastCallAt = Date.now()
  callsThisRun++

  const url = new URL(`${HR_BASE}${path}`)
  url.searchParams.set('token', creds.token)
  url.searchParams.set('hr_id', creds.hr_id)
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v)

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.status === 'error') {
    throw new HrError(data?.message ?? `HotelRunner HTTP ${res.status}`, res.status)
  }
  return data
}

// ---------------------------------------------------------------------------
// Journal de synchronisation
// ---------------------------------------------------------------------------

async function logSync(propertyId: string | null, action: string, status: 'ok' | 'error', detail: unknown) {
  try {
    await admin.from('hotelrunner_sync_log').insert({ property_id: propertyId, action, status, detail: detail ?? {} })
  } catch {
    // le journal ne doit jamais casser la synchro
  }
}

async function setSyncState(propertyId: string, error: string | null) {
  try {
    await admin
      .from('hotelrunner_credentials')
      .update({ last_sync_at: new Date().toISOString(), last_error: error })
      .eq('property_id', propertyId)
  } catch {
    // idem
  }
}

// ---------------------------------------------------------------------------
// Dates (nuits au format YYYY-MM-DD)
// ---------------------------------------------------------------------------

const DAY = 86_400_000
function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10)
}
function addDays(iso: string, n: number): string {
  return toISODate(new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY))
}
function todayISO(): string {
  return toISODate(new Date())
}

// ---------------------------------------------------------------------------
// Données Riadivo
// ---------------------------------------------------------------------------

interface PropertyRow {
  id: string
  name: string
  default_language: string
  hotelrunner_hr_id: string | null
  hotelrunner_enabled: boolean
  hotelrunner_push_enabled: boolean
  eur_rate?: number | null
}
interface MappingRow {
  id: string
  property_id: string
  room_id: string
  hotelrunner_room_id: string
  hotelrunner_rate_id: string | null
}
interface RoomRow {
  id: string
  property_id: string
  name: string
  base_price_mad: number
}

async function getCredentials(propertyId: string): Promise<HrCreds | null> {
  const [{ data: prop }, { data: cred }] = await Promise.all([
    admin.from('properties').select('hotelrunner_hr_id').eq('id', propertyId).maybeSingle(),
    admin.from('hotelrunner_credentials').select('token').eq('property_id', propertyId).maybeSingle(),
  ])
  if (!prop?.hotelrunner_hr_id || !cred?.token) return null
  return { hr_id: prop.hotelrunner_hr_id, token: cred.token }
}

async function getProperties(propertyId?: string): Promise<PropertyRow[]> {
  let q = admin
    .from('properties')
    .select('id, name, default_language, hotelrunner_hr_id, hotelrunner_enabled, hotelrunner_push_enabled, eur_rate')
    .eq('hotelrunner_enabled', true)
    .not('hotelrunner_hr_id', 'is', null)
  if (propertyId) q = q.eq('id', propertyId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as PropertyRow[]
}

async function getMappings(propertyId: string, roomId?: string): Promise<(MappingRow & { room: RoomRow })[]> {
  let q = admin.from('hotelrunner_room_mappings').select('*').eq('property_id', propertyId)
  if (roomId) q = q.eq('room_id', roomId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const mappings = (data ?? []) as MappingRow[]
  if (!mappings.length) return []
  const { data: rooms } = await admin.from('rooms').select('id, property_id, name, base_price_mad').in('id', mappings.map((m) => m.room_id))
  const byId = new Map((rooms ?? []).map((r: RoomRow) => [r.id, r]))
  return mappings.filter((m) => byId.has(m.room_id)).map((m) => ({ ...m, room: byId.get(m.room_id)! }))
}

// ---------------------------------------------------------------------------
// Réception des réservations : payload HotelRunner -> reservations
// (extraction défensive : la doc modélise un sous-ensemble de champs,
//  le payload réel peut porter des champs supplémentaires / imbriqués)
// ---------------------------------------------------------------------------

function cleanContact(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  return s && s !== '***' ? s : null
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim()
}

function sourceFromChannel(channel: unknown): 'direct' | 'booking' | 'expedia' | 'agency' | 'other' {
  const c = str(channel).toLowerCase()
  if (!c) return 'other'
  if (c.includes('booking')) return 'booking'
  if (c.includes('expedia') || c.includes('hotels.com') || c.includes('hotelscom')) return 'expedia'
  if (c === 'online' || c.includes('direct') || c.includes('website') || c.includes('booking engine')) return 'direct'
  return 'agency' // autre canal de vente (OTA, agence…) sans équivalent direct
}

function statusFromState(state: unknown): 'confirmed' | 'pending' | 'cancelled' {
  const s = str(state).toLowerCase()
  if (s.includes('cancel')) return 'cancelled'
  if (s.includes('pending') || s.includes('request') || s.includes('option')) return 'pending'
  return 'confirmed' // reserved, confirmed, booked…
}

// Normalisation identique à sheet-sync (fold + guestKey) pour la déduplication
// avec les réservations saisies manuellement dans le Google Sheet du riad.
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const guestKey = (s: string) => fold(s.split(':')[0]).replace(/\s+\d.*$/, '').replace(/\s+/g, ' ').trim()

interface ProcessResult {
  imported: number
  updated: number
  cancelled: number
  conflicts: number
  unmapped: number
  linked: number
  acked: boolean
}

/** Traite une réservation HotelRunner (1 ligne Riadivo par chambre du payload). */
async function processReservation(property: PropertyRow, creds: HrCreds, raw: any): Promise<ProcessResult> {
  const result: ProcessResult = { imported: 0, updated: 0, cancelled: 0, conflicts: 0, unmapped: 0, linked: 0, acked: false }
  const mappings = await getMappings(property.id)
  const byInvCode = new Map(mappings.map((m) => [m.hotelrunner_room_id, m]))

  const hrNumber = str(raw.hr_number ?? raw.reservation_number ?? raw.reservation_id ?? raw.id)
  if (!hrNumber) {
    result.unmapped++
    return result
  }
  const messageUid = str(raw.message_uid)
  const status = statusFromState(raw.state ?? raw.status)
  const source = sourceFromChannel(raw.channel ?? raw.channel_code ?? raw.source)
  const currency = str(raw.currency ?? 'MAD').toUpperCase() || 'MAD'

  const guestObj = (raw.guest && typeof raw.guest === 'object' ? raw.guest : {}) as Record<string, unknown>
  const customer = (raw.customer ?? {}) as Record<string, unknown>
  const guestName =
    str(raw.guest_name) ||
    str(typeof raw.guest === 'string' ? raw.guest : '') ||
    [str(guestObj.name ?? customer.name), str(guestObj.surname ?? guestObj.last_name ?? customer.surname ?? customer.last_name)].filter(Boolean).join(' ').trim() ||
    `Réservation HotelRunner ${hrNumber}`
  const guestEmail = cleanContact(raw.guest_email ?? raw.email ?? guestObj.email ?? customer.email ?? customer.mail)
  const guestPhone = cleanContact(raw.guest_phone ?? raw.phone ?? guestObj.phone ?? customer.phone)
  const languageRaw = str(raw.language ?? guestObj.language ?? customer.language).toLowerCase().slice(0, 2)
  const language = ['fr', 'ar', 'en'].includes(languageRaw) ? languageRaw : property.default_language

  const rawRooms: any[] = Array.isArray(raw.rooms) && raw.rooms.length ? raw.rooms : [raw]
  let pmsNumber = ''

  for (let i = 0; i < rawRooms.length; i++) {
    const r = rawRooms[i] ?? {}
    const invCode = str(r.inv_code ?? r.room_code ?? r.room_id ?? raw.inv_code ?? raw.room_code)
    const mapping = invCode ? byInvCode.get(invCode) : mappings.length === 1 ? mappings[0] : undefined
    if (!mapping) {
      result.unmapped++
      continue
    }
    const checkIn = str(r.checkin_date ?? r.check_in ?? raw.checkin_date ?? raw.check_in).slice(0, 10)
    const checkOut = str(r.checkout_date ?? r.check_out ?? raw.checkout_date ?? raw.check_out).slice(0, 10)
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      result.unmapped++
      continue
    }
    const externalUid = rawRooms.length > 1 ? `HR-${hrNumber}:${i}` : `HR-${hrNumber}`
    const guests = Math.max(1, Number(r.guests ?? r.occupancy ?? raw.guests ?? raw.adults ?? 1) || 1)
    const rawAmount = Number.parseFloat(String(r.total ?? r.price ?? r.amount ?? raw.total ?? raw.amount ?? '0')) || 0
    let amountMad = rawAmount
    if (currency === 'EUR' && property.eur_rate) amountMad = Math.round(rawAmount * Number(property.eur_rate) * 100) / 100
    const notesParts = [`HotelRunner ${hrNumber}${str(raw.channel) ? ' · ' + str(raw.channel) : ''} · ${rawAmount.toFixed(2)} ${currency}`]
    if (str(raw.notes ?? raw.guest_note)) notesParts.push(str(raw.notes ?? raw.guest_note))

    const row = {
      property_id: property.id,
      room_id: mapping.room_id,
      source,
      external_uid: externalUid,
      status,
      guest_name: guestName.slice(0, 200),
      guest_email: guestEmail,
      guest_phone: guestPhone,
      guests,
      language,
      check_in: checkIn,
      check_out: checkOut,
      amount_mad: amountMad,
      notes: notesParts.join('\n'),
    }

    const { data: existing } = await admin
      .from('reservations')
      .select('id, status')
      .eq('room_id', mapping.room_id)
      .eq('external_uid', externalUid)
      .maybeSingle()

    if (!existing) {
      // Déduplication avec le Google Sheet : si le manager a déjà saisi cette
      // réservation à la main (même chambre, dates qui se chevauchent, nom
      // similaire selon la normalisation sheet-sync), on la rattache au lieu
      // de créer un doublon (que no_double_booking rejetterait de toute façon).
      const { data: candidates } = await admin
        .from('reservations')
        .select('id, guest_name, guest_phone, guest_email, amount_mad, external_uid, status, check_in, check_out')
        .eq('room_id', mapping.room_id)
        .neq('status', 'cancelled')
        .lt('check_in', checkOut)
        .gt('check_out', checkIn)
      const key = guestKey(guestName)
      const candidate = (candidates ?? []).find((c: any) => key && guestKey(c.guest_name ?? '') === key)
      if (candidate && !candidate.external_uid) {
        // Rattachement : pose l'external_uid, complète les infos manquantes,
        // conserve les dates/nom saisis dans la feuille (sauf annulation HR).
        const patch: Record<string, unknown> = { external_uid: externalUid, updated_at: new Date().toISOString() }
        if (!candidate.guest_phone && guestPhone) patch.guest_phone = guestPhone
        if (!candidate.guest_email && guestEmail) patch.guest_email = guestEmail
        if (!(Number(candidate.amount_mad) > 0) && amountMad > 0) patch.amount_mad = amountMad
        if (status === 'cancelled') patch.status = 'cancelled'
        const { error } = await admin.from('reservations').update(patch).eq('id', candidate.id)
        if (error) result.conflicts++
        else {
          result.linked++
          pmsNumber = candidate.id
        }
        continue
      }
      if (candidate) {
        // Même séjour déjà rattaché à une autre source (iCal…) : ne pas écraser
        result.conflicts++
        continue
      }
      const { data: inserted, error } = await admin.from('reservations').insert(row).select('id').single()
      if (error) result.conflicts++ // chevauchement no_double_booking : compté, jamais d'écrasement
      else {
        result.imported++
        pmsNumber = inserted.id
      }
    } else {
      const { error } = await admin.from('reservations').update({ ...row, updated_at: new Date().toISOString() }).eq('id', existing.id)
      if (error) result.conflicts++
      else if (status === 'cancelled') result.cancelled++
      else result.updated++
      pmsNumber = existing.id
    }
  }

  // Acknowledge : uniquement si la réservation a été traitée (importée, mise à
  // jour, annulée ou en conflit — un conflit ne se résoudra pas par renvoi).
  // Non acquittée si chambre non mappée : HotelRunner la renverra, le temps de
  // compléter le mapping dans les réglages.
  const handled = result.imported + result.updated + result.cancelled + result.conflicts + result.linked > 0
  if (handled && messageUid) {
    try {
      await hrCall(creds, 'PUT', '/reservations/~', { query: { message_uid: messageUid, ...(pmsNumber ? { pms_number: pmsNumber } : {}) } })
      result.acked = true
    } catch {
      // un ack manqué fera réapparaître la réservation au prochain pull : sans gravité (upsert idempotent)
    }
  }
  return result
}

/** Récupère les réservations non livrées (ou toutes en mode full) et les synchronise. */
async function pullReservations(property?: PropertyRow, opts: { full?: boolean } = {}) {
  const properties = property ? [property] : await getProperties()
  const totals = { properties: 0, received: 0, imported: 0, updated: 0, cancelled: 0, conflicts: 0, unmapped: 0, linked: 0, acked: 0 }
  for (const prop of properties) {
    totals.properties++
    try {
      const creds = await getCredentials(prop.id)
      if (!creds) throw new HrError('Identifiants HotelRunner absents (HR_ID / TOKEN)', 400)
      for (let page = 1; page <= MAX_PULL_PAGES; page++) {
        const query: Record<string, string> = { per_page: '50', page: String(page) }
        if (opts.full) {
          query.undelivered = 'false'
          query.from_date = addDays(todayISO(), -30) // HotelRunner conserve 30 jours max
        }
        const data = await hrCall(creds, 'GET', '/reservations', { query })
        const items: any[] = Array.isArray(data?.reservations) ? data.reservations : Array.isArray(data) ? data : []
        if (!items.length) break
        for (const item of items) {
          totals.received++
          const r = await processReservation(prop, creds, item)
          totals.imported += r.imported
          totals.updated += r.updated
          totals.cancelled += r.cancelled
          totals.conflicts += r.conflicts
          totals.unmapped += r.unmapped
          totals.linked += r.linked
          if (r.acked) totals.acked++
        }
        const pages = Number(data?.pages ?? 1)
        if (page >= pages || items.length < 50) break
      }
      await logSync(prop.id, opts.full ? 'pull_reservations_full' : 'pull_reservations', 'ok', totals)
      await setSyncState(prop.id, null)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      await logSync(prop.id, 'pull_reservations', 'error', { error: message })
      await setSyncState(prop.id, message.slice(0, 300))
      if (property) throw e
    }
  }
  return totals
}

// ---------------------------------------------------------------------------
// Envoi des disponibilités / tarifs (PHASE 2 — uniquement si push activé)
// PUT /rooms/daily : JSON { rooms: [{ inv_code, channel_codes?, dates: [...] }] }
// ---------------------------------------------------------------------------

async function pushAvailabilityRates(property: PropertyRow, opts: { roomId?: string; dateFrom?: string; dateTo?: string }) {
  if (!property.hotelrunner_push_enabled) {
    return { skipped: true, reason: 'hotelrunner_push_enabled=false (lecture seule)', rooms: 0, calls: 0 }
  }
  const creds = await getCredentials(property.id)
  if (!creds) throw new HrError('Identifiants HotelRunner absents (HR_ID / TOKEN)', 400)

  const from = opts.dateFrom && opts.dateFrom > todayISO() ? opts.dateFrom : todayISO()
  const to = opts.dateTo && opts.dateTo >= from ? opts.dateTo : addDays(from, 364)
  const mappings = await getMappings(property.id, opts.roomId)
  if (!mappings.length) return { skipped: false, rooms: 0, calls: 0 }

  // Devise de vente HotelRunner (pour convertir les tarifs MAD si besoin)
  const roomsData = await hrCall(creds, 'GET', '/rooms')
  const hrRooms: any[] = Array.isArray(roomsData?.rooms) ? roomsData.rooms : []
  const currencyByInv = new Map<string, string>()
  for (const r of hrRooms) {
    if (r?.inv_code) currencyByInv.set(String(r.inv_code), str(r.sales_currency ?? 'MAD').toUpperCase() || 'MAD')
  }

  // Disponibilité + tarif par inv_code et par date
  // (plusieurs chambres Riadivo peuvent viser le même inv_code : dispo = somme, tarif = minimum)
  const perInv = new Map<string, Map<string, { availability: number; price: number | null }>>()
  for (const m of mappings) {
    const [{ data: reservations, error: resErr }, { data: rates, error: rateErr }] = await Promise.all([
      admin.from('reservations').select('check_in, check_out').eq('room_id', m.room_id).neq('status', 'cancelled').lt('check_in', addDays(to, 1)).gt('check_out', from),
      admin.from('room_rates').select('date, price_mad').eq('room_id', m.room_id).gte('date', from).lte('date', to),
    ])
    if (resErr) throw new Error(resErr.message)
    if (rateErr) throw new Error(rateErr.message)
    const occupied = new Set<string>()
    for (const r of reservations ?? []) {
      for (let d = r.check_in; d < r.check_out; d = addDays(d, 1)) occupied.add(d)
    }
    const byDate = new Map((rates ?? []).map((r: { date: string; price_mad: number }) => [r.date, Number(r.price_mad)]))
    const currency = currencyByInv.get(m.hotelrunner_room_id) ?? 'MAD'
    let dates = perInv.get(m.hotelrunner_room_id)
    if (!dates) {
      dates = new Map()
      perInv.set(m.hotelrunner_room_id, dates)
    }
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const cur = dates.get(d) ?? { availability: 0, price: null }
      cur.availability += occupied.has(d) ? 0 : 1
      let price: number | null = byDate.get(d) ?? Number(m.room.base_price_mad)
      if (!(price > 0)) price = null
      else if (currency === 'EUR') price = property.eur_rate ? Math.round((price / Number(property.eur_rate)) * 100) / 100 : null
      else if (currency !== 'MAD') price = null // devise non gérée : disponibilité seule
      if (price != null) cur.price = cur.price == null ? price : Math.min(cur.price, price)
      dates.set(d, cur)
    }
  }

  // Envoi par tranches de 90 dates (limite de l'endpoint /rooms/daily)
  let calls = 0
  for (let chunkStart = from; chunkStart <= to; chunkStart = addDays(chunkStart, 90)) {
    const chunkEnd = addDays(chunkStart, 89) <= to ? addDays(chunkStart, 89) : to
    const roomsPayload: any[] = []
    for (const [invCode, dates] of perInv) {
      const list: any[] = []
      for (let d = chunkStart; d <= chunkEnd; d = addDays(d, 1)) {
        const v = dates.get(d)
        if (!v) continue
        list.push({ date: d, availability: String(v.availability), ...(v.price != null ? { price: v.price.toFixed(2) } : {}) })
      }
      if (list.length) roomsPayload.push({ inv_code: invCode, dates: list })
    }
    if (!roomsPayload.length) continue
    await hrCall(creds, 'PUT', '/rooms/daily', { body: { rooms: roomsPayload } })
    calls++
  }

  await logSync(property.id, 'push_availability_rates', 'ok', { rooms: mappings.length, calls, date_from: from, date_to: to })
  return { skipped: false, rooms: mappings.length, calls }
}

// ---------------------------------------------------------------------------
// Actions internes (pg_net) : pull_reservations / push_availability_rates
// ---------------------------------------------------------------------------

async function runInternal(body: any) {
  const action = str(body.action)
  if (action === 'pull_reservations') {
    const properties = body.property_id ? await getProperties(str(body.property_id)) : undefined
    return json(await pullReservations(properties?.[0], { full: !!body.full }))
  }
  if (action === 'push_availability_rates') {
    const propertyId = str(body.property_id)
    if (!propertyId) return json({ error: 'property_id requis' }, 400)
    const [property] = await getProperties(propertyId)
    if (!property) return json({ skipped: true, reason: 'HotelRunner non activé pour ce riad' })
    try {
      const result = await pushAvailabilityRates(property, {
        roomId: body.room_id ? str(body.room_id) : undefined,
        dateFrom: body.date_from ? str(body.date_from) : undefined,
        dateTo: body.date_to ? str(body.date_to) : undefined,
      })
      return json(result)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      await logSync(property.id, 'push_availability_rates', 'error', { error: message })
      await setSyncState(property.id, message.slice(0, 300))
      return json({ error: message }, e instanceof HrError ? e.status || 400 : 500)
    }
  }
  return json({ error: 'action inconnue' }, 400)
}

// ---------------------------------------------------------------------------
// Actions utilisateur (JWT, propriétaire uniquement)
// ---------------------------------------------------------------------------

async function runUser(req: Request, body: any) {
  const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data: auth } = await admin.auth.getUser(jwt)
  if (!auth.user) return json({ error: 'non connecté' }, 401)

  const propertyId = str(body.property_id)
  if (!propertyId) return json({ error: 'property_id requis' }, 400)
  const { data: member } = await admin.from('property_members').select('role').eq('property_id', propertyId).eq('user_id', auth.user.id).maybeSingle()
  if (member?.role !== 'owner') return json({ error: 'réservé au propriétaire du riad' }, 403)

  const action = str(body.action)

  if (action === 'status') {
    const [{ data: prop }, { data: cred }] = await Promise.all([
      admin.from('properties').select('hotelrunner_hr_id, hotelrunner_enabled, hotelrunner_push_enabled').eq('id', propertyId).maybeSingle(),
      admin.from('hotelrunner_credentials').select('last_sync_at, last_error').eq('property_id', propertyId).maybeSingle(),
    ])
    return json({
      configured: !!cred,
      hr_id: prop?.hotelrunner_hr_id ?? null,
      enabled: !!prop?.hotelrunner_enabled,
      push_enabled: !!prop?.hotelrunner_push_enabled,
      last_sync_at: cred?.last_sync_at ?? null,
      last_error: cred?.last_error ?? null,
      webhook_configured: !!WEBHOOK_SECRET,
    })
  }

  if (action === 'save_credentials') {
    const hrId = str(body.hr_id)
    const token = str(body.token)
    if (hrId) {
      const { error } = await admin.from('properties').update({ hotelrunner_hr_id: hrId }).eq('id', propertyId)
      if (error) return json({ error: error.message }, 500)
    }
    if (token) {
      const { error } = await admin
        .from('hotelrunner_credentials')
        .upsert({ property_id: propertyId, token, updated_at: new Date().toISOString() }, { onConflict: 'property_id' })
      if (error) return json({ error: error.message }, 500)
    }
    return json({ ok: true })
  }

  if (action === 'disconnect') {
    await admin.from('hotelrunner_credentials').delete().eq('property_id', propertyId)
    await admin.from('properties').update({ hotelrunner_enabled: false, hotelrunner_push_enabled: false }).eq('id', propertyId)
    await logSync(propertyId, 'disconnect', 'ok', {})
    return json({ ok: true })
  }

  // Actions nécessitant des identifiants valides
  const creds: HrCreds | null =
    str(body.hr_id) && str(body.token) ? { hr_id: str(body.hr_id), token: str(body.token) } : await getCredentials(propertyId)
  if (!creds) return json({ error: 'Identifiants HotelRunner absents : renseignez HR_ID et TOKEN' }, 400)

  if (action === 'test_connection') {
    const roomsData = await hrCall(creds, 'GET', '/rooms')
    const hrRooms: any[] = Array.isArray(roomsData?.rooms) ? roomsData.rooms : []
    let channels: any[] = []
    try {
      const ch = await hrCall(creds, 'GET', '/infos/connected_channels')
      channels = Array.isArray(ch?.channels) ? ch.channels : Array.isArray(ch) ? ch : []
    } catch {
      // les canaux sont informatifs : ne pas faire échouer le test
    }
    await logSync(propertyId, 'test_connection', 'ok', { rooms: hrRooms.length, channels: channels.length })
    return json({
      rooms: hrRooms.map((r) => ({
        inv_code: str(r.inv_code),
        rate_code: str(r.rate_code),
        name: str(r.name),
        capacity: Number(r.room_capacity ?? r.adult_capacity ?? 0) || null,
        sales_currency: str(r.sales_currency),
        availability_update: !!r.availability_update,
        price_update: !!r.price_update,
        channel_codes: Array.isArray(r.channel_codes) ? r.channel_codes : [],
      })),
      channels: channels.map((c: any) => ({ code: str(c.code ?? c.channel_code ?? c.name), name: str(c.name ?? c.code) })),
    })
  }

  if (action === 'sync_now') {
    const [property] = await getProperties(propertyId)
    if (!property) return json({ error: 'Activez HotelRunner pour ce riad avant de synchroniser' }, 400)
    const pull = await pullReservations(property, { full: !!body.full })
    const push = property.hotelrunner_push_enabled ? await pushAvailabilityRates(property, {}) : { skipped: true, reason: 'push désactivé (lecture seule)' }
    return json({ pull, push })
  }

  return json({ error: 'action inconnue' }, 400)
}

// ---------------------------------------------------------------------------
// Webhook HotelRunner (push temps réel, optionnel — le polling reste la base)
// ---------------------------------------------------------------------------

async function runWebhook(req: Request, body: any) {
  if (WEBHOOK_SECRET) {
    const given = req.headers.get('x-hotelrunner-secret') ?? new URL(req.url).searchParams.get('secret') ?? ''
    if (given !== WEBHOOK_SECRET) return json({ error: 'unauthorized' }, 401)
  }
  const items: any[] = Array.isArray(body?.reservations) ? body.reservations : Array.isArray(body) ? body : [body?.reservation ?? body?.data ?? body]
  const hrId = str(body?.hr_id ?? body?.property_id ?? items[0]?.hr_id ?? items[0]?.property_id)

  let property: PropertyRow | undefined
  if (hrId) {
    const { data } = await admin
      .from('properties')
      .select('id, name, default_language, hotelrunner_hr_id, hotelrunner_enabled, hotelrunner_push_enabled, eur_rate')
      .eq('hotelrunner_hr_id', hrId)
      .eq('hotelrunner_enabled', true)
      .maybeSingle()
    property = data as PropertyRow | undefined
  }
  if (!property) {
    const all = await getProperties()
    if (all.length === 1) property = all[0]
  }
  if (!property) {
    await logSync(null, 'webhook', 'error', { error: 'propriété introuvable pour ce webhook', hr_id: hrId || null })
    return json({ error: 'propriété introuvable' }, 404)
  }
  const creds = await getCredentials(property.id)
  if (!creds) return json({ error: 'identifiants absents' }, 400)

  const totals = { received: 0, imported: 0, updated: 0, cancelled: 0, conflicts: 0, unmapped: 0, linked: 0, acked: 0 }
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    totals.received++
    const r = await processReservation(property, creds, item)
    totals.imported += r.imported
    totals.updated += r.updated
    totals.cancelled += r.cancelled
    totals.conflicts += r.conflicts
    totals.unmapped += r.unmapped
    totals.linked += r.linked
    if (r.acked) totals.acked++
  }
  await logSync(property.id, 'webhook', 'ok', { ...totals, secret_configured: !!WEBHOOK_SECRET })
  return json(totals)
}

// ---------------------------------------------------------------------------
// Entrée
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  try {
    const body = await req.json().catch(() => ({}))

    // 1. Appel interne (pg_net) : x-push-secret
    const pushSecret = req.headers.get('x-push-secret')
    if (pushSecret) {
      const { data: cfg } = await admin.from('push_config').select('hook_secret').eq('id', 1).maybeSingle()
      if (!cfg || pushSecret !== cfg.hook_secret) return json({ error: 'unauthorized' }, 401)
      return await runInternal(body)
    }

    // 2. Utilisateur connecté (interface) : JWT + action connue
    if (req.headers.get('Authorization')) return await runUser(req, body)

    // 3. Webhook HotelRunner
    return await runWebhook(req, body)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, e instanceof HrError ? e.status || 400 : 500)
  }
})
