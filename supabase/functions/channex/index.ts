// Edge Function : intégration Channex (channel manager API) — mode sandbox par défaut.
// Documentation Channex : https://docs.channex.io (API v1, en-tête « user-api-key »).
//
// Trois modes d'appel :
//  1. Interne (pg_net : déclencheurs + cron, voir migration 20261204000003)
//       POST { action: 'push_availability' | 'push_rates' | 'pull_bookings', property_id?, room_id?, date_from?, date_to? }
//       en-tête x-push-secret=<hook_secret de push_config> (même schéma que ical-import)
//  2. Utilisateur connecté (interface Paramètres → Canaux, propriétaire uniquement)
//       POST { action: 'status' | 'test_connection' | 'sync_now', property_id, channex_property_id? }
//       en-tête Authorization: Bearer <JWT utilisateur>
//  3. Webhook Channex (événements booking)
//       POST { event, property_id, user_id, timestamp, payload? }
//       authentifié par CHANNEX_WEBHOOK_SECRET : signature HMAC-SHA256 (en-têtes x-hmac-*)
//       ou en-tête partagé « x-channex-webhook-secret » (voir docs/channex-setup.md)
//
// Secrets requis : CHANNEX_API_KEY ; optionnels : CHANNEX_BASE_URL
// (défaut sandbox https://staging.channex.io/api/v1, production https://app.channex.io/api/v1),
// CHANNEX_WEBHOOK_SECRET.
//
// Déployer sans vérification JWT : supabase functions deploy channex --no-verify-jwt
// (l'authentification est vérifiée dans le code, comme ical-import / send-push).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const CHANNEX_BASE = (Deno.env.get('CHANNEX_BASE_URL') ?? 'https://staging.channex.io/api/v1').replace(/\/$/, '')
const CHANNEX_KEY = Deno.env.get('CHANNEX_API_KEY') ?? ''
const WEBHOOK_SECRET = Deno.env.get('CHANNEX_WEBHOOK_SECRET') ?? ''

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

class ChannexError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

// ---------------------------------------------------------------------------
// Client API Channex (REST v1, en-tête user-api-key)
// ---------------------------------------------------------------------------

async function channex(method: string, path: string, body?: unknown): Promise<any> {
  if (!CHANNEX_KEY) throw new ChannexError('CHANNEX_API_KEY non configurée sur Supabase', 400)
  const res = await fetch(`${CHANNEX_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'user-api-key': CHANNEX_KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = data?.errors
    const detail = err ? `${err.title ?? 'Erreur Channex'}${err.details ? ' : ' + JSON.stringify(err.details) : ''}` : `HTTP ${res.status}`
    throw new ChannexError(detail, res.status)
  }
  return data
}

/** Liste paginée complète (pagination[limit]=100, suit meta.total) */
async function channexList(path: string): Promise<any[]> {
  const out: any[] = []
  let page = 1
  for (;;) {
    const sep = path.includes('?') ? '&' : '?'
    const data = await channex('GET', `${path}${sep}pagination[page]=${page}&pagination[limit]=100`)
    const items = Array.isArray(data?.data) ? data.data : []
    out.push(...items)
    const total = Number(data?.meta?.total ?? out.length)
    if (out.length >= total || items.length === 0) break
    page++
    if (page > 20) break
  }
  return out
}

// ---------------------------------------------------------------------------
// Journal de synchronisation
// ---------------------------------------------------------------------------

async function logSync(propertyId: string | null, action: string, status: 'ok' | 'error', detail: unknown) {
  try {
    await admin.from('channex_sync_log').insert({ property_id: propertyId, action, status, detail: detail ?? {} })
  } catch {
    // le journal ne doit jamais casser la synchro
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

/** Regroupe des valeurs par date en plages consécutives de même valeur */
function toRanges<T>(perDate: Map<string, T>, from: string, to: string): { date_from: string; date_to: string; value: T }[] {
  const ranges: { date_from: string; date_to: string; value: T }[] = []
  let cur: { date_from: string; date_to: string; value: T } | null = null
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const v = perDate.get(d)
    if (v === undefined) {
      cur = null
      continue
    }
    if (cur && cur.value === v && addDays(cur.date_to, 1) === d) cur.date_to = d
    else {
      cur = { date_from: d, date_to: d, value: v }
      ranges.push(cur)
    }
  }
  return ranges
}

// ---------------------------------------------------------------------------
// Données Riadivo
// ---------------------------------------------------------------------------

interface PropertyRow {
  id: string
  name: string
  default_language: string
  channex_property_id: string | null
  channex_enabled: boolean
  eur_rate?: number | null
}
interface MappingRow {
  id: string
  property_id: string
  room_id: string
  channex_room_type_id: string
  channex_rate_plan_id: string | null
}
interface RoomRow {
  id: string
  property_id: string
  name: string
  base_price_mad: number
}

async function getProperties(propertyId?: string): Promise<PropertyRow[]> {
  let q = admin
    .from('properties')
    .select('id, name, default_language, channex_property_id, channex_enabled, eur_rate')
    .eq('channex_enabled', true)
    .not('channex_property_id', 'is', null)
  if (propertyId) q = q.eq('id', propertyId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as PropertyRow[]
}

async function getMappings(propertyId: string, roomId?: string): Promise<(MappingRow & { room: RoomRow })[]> {
  let q = admin.from('channex_room_mappings').select('*').eq('property_id', propertyId)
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
// Envoi des disponibilités : POST /availability
// ---------------------------------------------------------------------------

async function pushAvailability(property: PropertyRow, opts: { roomId?: string; dateFrom?: string; dateTo?: string }) {
  const from = opts.dateFrom && opts.dateFrom > todayISO() ? opts.dateFrom : todayISO()
  const to = opts.dateTo && opts.dateTo >= from ? opts.dateTo : addDays(from, 365)
  const mappings = await getMappings(property.id, opts.roomId)
  if (!mappings.length) return { rooms: 0, values: 0, warnings: [] as unknown[] }

  // Disponibilité par room_type Channex (somme si plusieurs chambres Riadivo y sont mappées)
  const perRoomType = new Map<string, Map<string, number>>()
  for (const m of mappings) {
    const { data: reservations, error } = await admin
      .from('reservations')
      .select('check_in, check_out')
      .eq('room_id', m.room_id)
      .neq('status', 'cancelled')
      .lt('check_in', addDays(to, 1))
      .gt('check_out', from)
    if (error) throw new Error(error.message)
    const occupied = new Set<string>()
    for (const r of reservations ?? []) {
      for (let d = r.check_in; d < r.check_out; d = addDays(d, 1)) occupied.add(d)
    }
    let dates = perRoomType.get(m.channex_room_type_id)
    if (!dates) {
      dates = new Map()
      perRoomType.set(m.channex_room_type_id, dates)
    }
    for (let d = from; d <= to; d = addDays(d, 1)) {
      dates.set(d, (dates.get(d) ?? 0) + (occupied.has(d) ? 0 : 1))
    }
  }

  const values: Record<string, unknown>[] = []
  for (const [roomTypeId, dates] of perRoomType) {
    for (const r of toRanges(dates, from, to)) {
      values.push({ property_id: property.channex_property_id, room_type_id: roomTypeId, date_from: r.date_from, date_to: r.date_to, availability: r.value })
    }
  }
  if (!values.length) return { rooms: mappings.length, values: 0, warnings: [] as unknown[] }

  // Limite Channex : 10 requêtes/min par property -> un seul appel groupé
  const res = await channex('POST', '/availability', { values })
  return { rooms: mappings.length, values: values.length, warnings: (res?.meta?.warnings ?? []) as unknown[] }
}

// ---------------------------------------------------------------------------
// Envoi des tarifs : POST /restrictions (champ rate par rate plan)
// ---------------------------------------------------------------------------

async function pushRates(property: PropertyRow, opts: { dateFrom?: string; dateTo?: string }) {
  const from = opts.dateFrom && opts.dateFrom > todayISO() ? opts.dateFrom : todayISO()
  const to = opts.dateTo && opts.dateTo >= from ? opts.dateTo : addDays(from, 365)
  const mappings = (await getMappings(property.id)).filter((m) => m.channex_rate_plan_id)
  if (!mappings.length) return { rooms: 0, values: 0, warnings: [] as unknown[] }

  const values: Record<string, unknown>[] = []
  for (const m of mappings) {
    const { data: rates, error } = await admin
      .from('room_rates')
      .select('date, price_mad')
      .eq('room_id', m.room_id)
      .gte('date', from)
      .lte('date', to)
    if (error) throw new Error(error.message)
    const byDate = new Map((rates ?? []).map((r: { date: string; price_mad: number }) => [r.date, Number(r.price_mad)]))
    const perDate = new Map<string, number>()
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const price = byDate.get(d) ?? Number(m.room.base_price_mad)
      if (price > 0) perDate.set(d, price) // Channex refuse rate = 0 ou null
    }
    for (const r of toRanges(perDate, from, to)) {
      values.push({ property_id: property.channex_property_id, rate_plan_id: m.channex_rate_plan_id, date_from: r.date_from, date_to: r.date_to, rate: r.value.toFixed(2) })
    }
  }
  if (!values.length) return { rooms: mappings.length, values: 0, warnings: [] as unknown[] }

  const res = await channex('POST', '/restrictions', { values })
  return { rooms: mappings.length, values: values.length, warnings: (res?.meta?.warnings ?? []) as unknown[] }
}

// ---------------------------------------------------------------------------
// Réception des réservations : Booking Revision -> reservations
// ---------------------------------------------------------------------------

const EXPEDIA_CODES = new Set(['EXP', 'EAN', 'HTL', 'HWR', 'EBS', 'EGN', 'CHT', 'EBG', 'HTN', 'LMA'])

function sourceFromRevision(rev: any): 'booking' | 'expedia' | 'other' {
  const code = String(rev.unique_id ?? '').slice(0, 3).toUpperCase()
  if (code === 'BDC') return 'booking'
  if (EXPEDIA_CODES.has(code)) return 'expedia'
  const name = String(rev.ota_name ?? '').toLowerCase()
  if (name.includes('booking')) return 'booking'
  if (name.includes('expedia') || name.includes('hotels.com')) return 'expedia'
  return 'other'
}

function cleanContact(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  return s && s !== '***' ? s : null
}

interface RevisionResult {
  imported: number
  updated: number
  cancelled: number
  conflicts: number
  unmapped: number
  propertyMapped: boolean
}

async function processRevision(rev: any): Promise<RevisionResult> {
  const result: RevisionResult = { imported: 0, updated: 0, cancelled: 0, conflicts: 0, unmapped: 0, propertyMapped: true }
  const { data: property } = await admin
    .from('properties')
    .select('id, name, default_language, channex_property_id, channex_enabled, eur_rate')
    .eq('channex_property_id', rev.property_id)
    .maybeSingle()
  if (!property) {
    result.propertyMapped = false
    return result
  }
  const prop = property as PropertyRow
  const mappings = await getMappings(prop.id)
  const byRoomType = new Map(mappings.map((m) => [m.channex_room_type_id, m]))

  const rooms: any[] = Array.isArray(rev.rooms) ? rev.rooms : []
  const customer = rev.customer ?? {}
  const guestName = [customer.name, customer.surname].filter(Boolean).join(' ').trim() || `Réservation ${rev.ota_name ?? 'Channex'}`
  const source = sourceFromRevision(rev)
  const status = rev.status === 'cancelled' ? 'cancelled' : 'confirmed'
  const currency = String(rev.currency ?? 'MAD').toUpperCase()

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i]
    const mapping = room.room_type_id ? byRoomType.get(room.room_type_id) : undefined
    if (!mapping) {
      result.unmapped++
      continue
    }
    const externalUid = rooms.length > 1 ? `${rev.unique_id}:${i}` : String(rev.unique_id)
    const occ = room.occupancy ?? rev.occupancy ?? {}
    const guests = Math.max(1, Number(occ.adults ?? 0) + Number(occ.children ?? 0) + Number(occ.infants ?? 0))
    const rawAmount = Number.parseFloat(String(room.amount ?? rev.amount ?? '0')) || 0
    let amountMad = rawAmount
    if (currency === 'EUR' && prop.eur_rate) amountMad = Math.round(rawAmount * Number(prop.eur_rate) * 100) / 100
    const notesParts = [`Channex ${rev.unique_id} · ${rev.ota_name ?? ''} · ${rawAmount.toFixed(2)} ${currency}`]
    if (rev.notes) notesParts.push(String(rev.notes))

    const row = {
      property_id: prop.id,
      room_id: mapping.room_id,
      source,
      external_uid: externalUid,
      status,
      guest_name: guestName.slice(0, 200),
      guest_email: cleanContact(customer.mail),
      guest_phone: cleanContact(customer.phone),
      guests,
      language: ['fr', 'ar', 'en'].includes(customer.language) ? customer.language : prop.default_language,
      check_in: room.checkin_date ?? rev.arrival_date,
      check_out: room.checkout_date ?? rev.departure_date,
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
      const { error } = await admin.from('reservations').insert(row)
      if (error) result.conflicts++ // chevauchement no_double_booking : compté, jamais d'écrasement
      else result.imported++
    } else {
      const { error } = await admin.from('reservations').update({ ...row, updated_at: new Date().toISOString() }).eq('id', existing.id)
      if (error) result.conflicts++
      else if (status === 'cancelled') result.cancelled++
      else result.updated++
    }
  }
  return result
}

async function ackRevision(revisionId: string) {
  try {
    await channex('POST', `/booking_revisions/${revisionId}/ack`)
  } catch {
    // un ack manqué fera réapparaître la révision dans le feed : sans gravité
  }
}

/** Récupère les révisions non acquittées (feed) et les synchronise. */
async function pullBookings(property?: PropertyRow) {
  const properties = property ? [property] : await getProperties()
  const totals = { properties: 0, revisions: 0, imported: 0, updated: 0, cancelled: 0, conflicts: 0, unmapped: 0 }
  for (const prop of properties) {
    totals.properties++
    try {
      // Le feed se vide au fur et à mesure des ack : boucler jusqu'à épuisement (max 5 pages)
      for (let page = 0; page < 5; page++) {
        const data = await channex('GET', `/booking_revisions/feed?filter[property_id]=${prop.channex_property_id}&order[inserted_at]=asc&pagination[limit]=100`)
        const revisions: any[] = Array.isArray(data?.data) ? data.data : []
        if (!revisions.length) break
        for (const item of revisions) {
          const rev = item.attributes ?? item
          const r = await processRevision(rev)
          totals.revisions++
          totals.imported += r.imported
          totals.updated += r.updated
          totals.cancelled += r.cancelled
          totals.conflicts += r.conflicts
          totals.unmapped += r.unmapped
          // Acquitter après traitement (conflits et non-mappés sont journalisés) :
          // sans ack, Channex renvoie la révision pendant 30 min puis alerte par e-mail.
          if (r.propertyMapped) await ackRevision(rev.id)
        }
        if (revisions.length < 100) break
      }
      await logSync(prop.id, 'pull_bookings', 'ok', totals)
    } catch (e) {
      await logSync(prop.id, 'pull_bookings', 'error', { error: e instanceof Error ? e.message : String(e) })
      if (property) throw e
    }
  }
  return totals
}

// ---------------------------------------------------------------------------
// Actions internes (pg_net) : push_availability / push_rates / pull_bookings
// ---------------------------------------------------------------------------

async function runInternal(body: any) {
  const action = String(body.action ?? '')
  const properties = await getProperties(body.property_id)
  if (action === 'pull_bookings') {
    return json(await pullBookings(body.property_id ? properties[0] : undefined))
  }
  if (action === 'push_availability' || action === 'push_rates') {
    const results: Record<string, unknown>[] = []
    for (const prop of properties) {
      try {
        const r =
          action === 'push_availability'
            ? await pushAvailability(prop, { roomId: body.room_id, dateFrom: body.date_from, dateTo: body.date_to })
            : await pushRates(prop, { dateFrom: body.date_from, dateTo: body.date_to })
        await logSync(prop.id, action, 'ok', r)
        results.push({ property_id: prop.id, ...r })
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        await logSync(prop.id, action, 'error', { error: message })
        results.push({ property_id: prop.id, error: message })
      }
    }
    return json({ results })
  }
  return json({ error: `action inconnue : ${action}` }, 400)
}

// ---------------------------------------------------------------------------
// Actions utilisateur (interface Paramètres, propriétaire uniquement)
// ---------------------------------------------------------------------------

async function requireOwner(req: Request, propertyId: string): Promise<{ userId: string } | Response> {
  const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  if (!jwt) return json({ error: 'non connecté' }, 401)
  const { data: auth } = await admin.auth.getUser(jwt)
  if (!auth.user) return json({ error: 'non connecté' }, 401)
  const { data: member } = await admin
    .from('property_members')
    .select('role')
    .eq('property_id', propertyId)
    .eq('user_id', auth.user.id)
    .maybeSingle()
  if (member?.role !== 'owner') return json({ error: 'réservé au propriétaire du riad' }, 403)
  return { userId: auth.user.id }
}

async function runUser(req: Request, body: any) {
  const action = String(body.action ?? '')
  const propertyId = String(body.property_id ?? '')
  const auth = await requireOwner(req, propertyId)
  if (auth instanceof Response) return auth

  if (action === 'status') {
    return json({ configured: !!CHANNEX_KEY, webhook_configured: !!WEBHOOK_SECRET, base_url: CHANNEX_BASE, sandbox: CHANNEX_BASE.includes('staging') })
  }
  if (!CHANNEX_KEY) return json({ error: 'CHANNEX_API_KEY non configurée sur Supabase (voir docs/channex-setup.md)' }, 400)

  if (action === 'test_connection') {
    const properties = await channexList('/properties')
    const out: Record<string, unknown> = {
      ok: true,
      base_url: CHANNEX_BASE,
      properties: properties.map((p) => ({ id: p.id, title: p.attributes?.title ?? p.id })),
    }
    const channexPropertyId = body.channex_property_id ? String(body.channex_property_id) : null
    if (channexPropertyId) {
      const [roomTypes, ratePlans] = await Promise.all([
        channexList(`/room_types?filter[property_id]=${channexPropertyId}`),
        channexList(`/rate_plans?filter[property_id]=${channexPropertyId}`),
      ])
      out.room_types = roomTypes.map((r) => ({ id: r.id, title: r.attributes?.title ?? r.id, count_of_rooms: r.attributes?.count_of_rooms ?? null }))
      out.rate_plans = ratePlans.map((r) => ({
        id: r.id,
        title: r.attributes?.title ?? r.id,
        room_type_id: r.relationships?.room_type?.data?.id ?? null,
      }))
    }
    await logSync(propertyId, 'test_connection', 'ok', { properties: (out.properties as unknown[]).length })
    return json(out)
  }

  if (action === 'sync_now') {
    const [prop] = await getProperties(propertyId)
    if (!prop) return json({ error: 'Channex non activé pour ce riad (activez-le et renseignez l’ID de property Channex)' }, 400)
    const availability = await pushAvailability(prop, {})
    await logSync(prop.id, 'push_availability', 'ok', availability)
    const rates = await pushRates(prop, {})
    await logSync(prop.id, 'push_rates', 'ok', rates)
    const bookings = await pullBookings(prop)
    return json({ ok: true, availability, rates, bookings })
  }

  return json({ error: `action inconnue : ${action}` }, 400)
}

// ---------------------------------------------------------------------------
// Webhook Channex (événements booking)
// ---------------------------------------------------------------------------

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  if (ea.length !== eb.length) return false
  let diff = 0
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i]
  return diff === 0
}

async function verifyWebhook(req: Request, rawBody: string): Promise<boolean> {
  if (!WEBHOOK_SECRET) return false
  // 1) Signature HMAC-SHA256 (recommandée par Channex) : "{timestamp}.{raw_body}"
  const sigHeader = req.headers.get('x-hmac-signature-256')
  const ts = req.headers.get('x-hmac-timestamp')
  if (sigHeader && ts) {
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${rawBody}`))
    const expected = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
    return sigHeader.split(',').some((s) => timingSafeEqual(s.trim().toLowerCase(), expected))
  }
  // 2) En-tête partagé configuré dans le webhook Channex (champ « headers »)
  const shared = req.headers.get('x-channex-webhook-secret')
  if (shared) return timingSafeEqual(shared, WEBHOOK_SECRET)
  return false
}

const BOOKING_EVENTS = new Set(['booking', 'booking_new', 'booking_modification', 'booking_cancellation'])

async function runWebhook(req: Request, rawBody: string, body: any) {
  if (!(await verifyWebhook(req, rawBody))) return json({ error: 'unauthorized' }, 401)
  const event = String(body.event ?? '')
  const channexPropertyId = String(body.property_id ?? body.payload?.property_id ?? '')
  const { data: property } = channexPropertyId
    ? await admin.from('properties').select('id').eq('channex_property_id', channexPropertyId).maybeSingle()
    : { data: null }
  const propertyId = (property as { id: string } | null)?.id ?? null

  if (!BOOKING_EVENTS.has(event)) {
    await logSync(propertyId, `webhook:${event}`, 'ok', { ignored: true })
    return json({ ok: true, ignored: event })
  }

  try {
    const revisionId = body.payload?.revision_id ?? body.payload?.booking_revision_id
    if (revisionId) {
      // Recommandation Channex : relire l'état courant via l'API, puis acquitter
      const data = await channex('GET', `/booking_revisions/${revisionId}`)
      const rev = data?.data?.attributes ?? data?.data
      const r = await processRevision(rev)
      if (r.propertyMapped) await ackRevision(rev.id)
      await logSync(propertyId, `webhook:${event}`, 'ok', r)
      return json({ ok: true, ...r })
    }
    // Pas de payload (send_data=false) : le webhook sert de signal, on tire le feed
    const totals = await pullBookings()
    await logSync(propertyId, `webhook:${event}`, 'ok', totals)
    return json({ ok: true, ...totals })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    await logSync(propertyId, `webhook:${event}`, 'error', { error: message })
    return json({ error: message }, 500) // 5xx : Channex réessaiera
  }
}

// ---------------------------------------------------------------------------
// Entrée
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const rawBody = await req.text()
  let body: any = {}
  try {
    body = JSON.parse(rawBody || '{}')
  } catch {
    return json({ error: 'corps JSON invalide' }, 400)
  }

  try {
    // 1) Appels internes pg_net : en-tête x-push-secret (push_config.hook_secret)
    const pushSecret = req.headers.get('x-push-secret')
    if (pushSecret) {
      const { data: cfg } = await admin.from('push_config').select('hook_secret').eq('id', 1).maybeSingle()
      if (!cfg || pushSecret !== cfg.hook_secret) return json({ error: 'unauthorized' }, 401)
      return await runInternal(body)
    }
    // 2) Appels de l'interface : JWT utilisateur + action explicite
    if (body.action) return await runUser(req, body)
    // 3) Webhook Channex : champ event
    if (body.event) return await runWebhook(req, rawBody, body)
    return json({ error: 'requête non reconnue' }, 400)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const status = e instanceof ChannexError && e.status >= 400 && e.status < 600 ? e.status : 500
    return json({ error: message }, status)
  }
})
