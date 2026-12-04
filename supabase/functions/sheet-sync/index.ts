// Synchronisation Planning Riadivo <-> Google Sheet (appelée par le Google Apps Script de la feuille).
// Authentification : jeton secret du riad (table sheet_links). Déployer avec --no-verify-jwt.
// Actions : config | push_month (feuille -> Riadivo) | pull + ack (Riadivo -> feuille)
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

type Source = 'direct' | 'booking' | 'expedia' | 'agency' | 'other'
interface Room { id: string; name: string; category_id?: string | null }
interface Res {
  id: string
  room_id: string | null
  category_id?: string | null
  guest_name: string
  check_in: string
  check_out: string
  status: 'confirmed' | 'pending' | 'cancelled' | 'blocked'
  source: Source
  sheet_synced_at: string | null
}
interface Cell { day: number; value: string; color: string }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// ---------- normalisation (identique côté Apps Script) ----------
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
/** "Suite Canarie" / "Suite Cannarie" -> "canar" : dernier mot, lettres doublées fusionnées, 5 lettres */
const roomKey = (s: string) => {
  const words = fold(s).replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean)
  return (words[words.length - 1] ?? '').replace(/(.)\1+/g, '$1').slice(0, 5)
}
/** "Guerin 600" -> "guerin", "Andrea : extra nuit" -> "andrea" */
const guestKey = (s: string) => fold(s.split(':')[0]).replace(/\s+\d.*$/, '').replace(/\s+/g, ' ').trim()
const displayName = (s: string) => s.split(':')[0].replace(/\s+\d.*$/, '').replace(/\s+/g, ' ').trim()
const isClosed = (s: string) => /^ferm/i.test(fold(s)) || /^closed/i.test(fold(s))

const COLOR_SOURCE: Record<string, Source> = {
  '#00ff00': 'booking',
  '#6aa84f': 'booking',
  '#ffff00': 'direct',
  '#f1c232': 'agency',
  '#ff9900': 'expedia',
}
const RED = '#ff0000'

// ---------- couleurs : légende de la feuille + couleur la plus proche ----------
type Kind = Source | 'cancelled'
const hexRgb = (h: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const kindOfLabel = (label: string): Kind | null => {
  const l = fold(label)
  if (/no ?show|annul|cancel/.test(l)) return 'cancelled'
  if (/booking/.test(l)) return 'booking'
  if (/expedia/.test(l)) return 'expedia'
  if (/agen/.test(l)) return 'agency'
  if (/direct/.test(l)) return 'direct'
  return null
}
const DEFAULT_PALETTE: { color: string; kind: Kind }[] = [
  ...Object.entries(COLOR_SOURCE).map(([color, kind]) => ({ color, kind })),
  { color: RED, kind: 'cancelled' },
]
/** Couleur de case -> source : légende de l'onglet d'abord (exacte puis la plus proche), sinon palette par défaut */
function colorClassifier(legend: { label: string; color: string }[] | undefined) {
  const palette = (legend ?? [])
    .map((l) => ({ color: String(l.color ?? '').toLowerCase(), kind: kindOfLabel(String(l.label ?? '')) }))
    .filter((x): x is { color: string; kind: Kind } => !!x.kind && !!hexRgb(x.color) && x.color !== '#ffffff')
  const all = [...palette, ...DEFAULT_PALETTE]
  return (color: string): Kind | null => {
    const c = color.toLowerCase()
    const exact = all.find((p) => p.color === c)
    if (exact) return exact.kind
    const rgb = hexRgb(c)
    if (!rgb || c === '#ffffff') return null
    let best: { kind: Kind; d: number } | null = null
    for (const p of all) {
      const d = dist(rgb, hexRgb(p.color)!)
      if (!best || d < best.d) best = { kind: p.kind, d }
    }
    return best && best.d < 140 ? best.kind : null
  }
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
const addDays = (isoDate: string, n: number) => {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const body = await req.json().catch(() => ({}))
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  if (typeof body.token !== 'string' || body.token.length < 20) return json({ error: 'jeton manquant' }, 401)
  const { data: link } = await admin.from('sheet_links').select('property_id').eq('token', body.token).maybeSingle()
  if (!link) return json({ error: 'jeton invalide' }, 401)
  const pid = link.property_id as string

  // category_id peut ne pas exister encore (migration attribution non appliquée) : repli sans la colonne
  const roomQuery = await admin.from('rooms').select('id, name, category_id').eq('property_id', pid)
  const roomRows = roomQuery.error
    ? (await admin.from('rooms').select('id, name').eq('property_id', pid)).data
    : roomQuery.data
  const rooms = (roomRows ?? []) as Room[]
  const matchRoom = (header: string) => rooms.find((r) => roomKey(r.name) === roomKey(header))
  const log = (direction: string, ok: boolean, message: string) => admin.from('sheet_sync_log').insert({ property_id: pid, direction, ok, message })

  try {
    if (body.action === 'config') {
      const { data: prop } = await admin.from('properties').select('name').eq('id', pid).single()
      const { data: last } = await admin.from('reservation_changes').select('id').eq('property_id', pid).order('id', { ascending: false }).limit(1)
      await log('setup', true, 'script de la feuille connecté')
      return json({ property: prop?.name, rooms: rooms.map((r) => r.name), cursor: last?.[0]?.id ?? 0 })
    }
    if (body.action === 'push_month') return json(await pushMonth(admin, pid, rooms, matchRoom, body, log))
    if (body.action === 'pull') return json(await pull(admin, pid, rooms, Number(body.cursor ?? 0)))
    if (body.action === 'ack') {
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x: unknown) => typeof x === 'string').slice(0, 1000)
      if (ids.length) await admin.rpc('sheet_mark_synced', { p_property: pid, p_ids: ids })
      await admin.from('sheet_links').update({ last_pull_at: new Date().toISOString() }).eq('property_id', pid)
      const errors = (Array.isArray(body.errors) ? body.errors : []).slice(0, 20).map(String)
      if (ids.length || errors.length)
        await log('app_to_sheet', errors.length === 0, `${ids.length} réservation(s) écrite(s) dans la feuille${errors.length ? ` · ${errors.join(' · ')}` : ''}`)
      return json({ ok: true })
    }
    return json({ error: 'action inconnue' }, 400)
  } catch (e) {
    await log(body.action === 'push_month' ? 'sheet_to_app' : 'app_to_sheet', false, (e as Error).message)
    return json({ error: (e as Error).message }, 500)
  }
})

// ---------------------------------------------------------------------------
// Feuille -> Riadivo : la feuille envoie tout un mois ; on aligne les réservations dessus
// ---------------------------------------------------------------------------
async function pushMonth(
  admin: SupabaseClient,
  pid: string,
  rooms: Room[],
  matchRoom: (h: string) => Room | undefined,
  body: { year: number; month: number; columns: { header: string; cells: Cell[] }[]; sheet?: string; legend?: { label: string; color: string }[] },
  log: (d: string, ok: boolean, m: string) => unknown,
) {
  const { year, month } = body
  if (!(year > 2000 && month >= 1 && month <= 12) || !Array.isArray(body.columns)) throw new Error('mois invalide')
  const monthStart = iso(year, month, 1)
  const monthEnd = iso(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1)
  const nDays = (Date.parse(monthEnd) - Date.parse(monthStart)) / 86400000
  const out = { created: 0, updated: 0, cancelled: 0, conflicts: [] as string[], unmapped: [] as string[] }
  const classify = colorClassifier(Array.isArray(body.legend) ? body.legend.slice(0, 30) : [])

  // Réservations par catégorie, sans chambre : si le manager écrit le voyageur
  // dans la feuille avant l'attribution dans Riadivo, on attribue la chambre
  // à la réservation existante au lieu d'en créer un doublon.
  const { data: unassignedRows } = await admin
    .from('reservations')
    .select('id, room_id, category_id, guest_name, check_in, check_out, status, source, sheet_synced_at')
    .eq('property_id', pid)
    .is('room_id', null)
    .not('status', 'in', '("cancelled","blocked")')
    .lt('check_in', monthEnd)
    .gt('check_out', monthStart)
  const unassigned = (unassignedRows ?? []) as Res[]
  const usedUnassigned = new Set<string>()

  for (const col of body.columns.slice(0, 40)) {
    const room = matchRoom(String(col.header ?? ''))
    if (!room) {
      if (String(col.header ?? '').trim()) out.unmapped.push(String(col.header))
      continue
    }
    // 1. Séjours de la feuille : jours consécutifs avec le même client
    const cells = (col.cells ?? [])
      .filter((c) => c.day >= 1 && c.day <= nDays)
      .sort((a, b) => a.day - b.day)
    const stays: { key: string; name: string; start: number; end: number; color: string; closed: boolean; cancelled: boolean }[] = []
    for (const c of cells) {
      const value = String(c.value ?? '').trim()
      if (!value) continue
      const color = String(c.color ?? '').toLowerCase()
      const closed = isClosed(value)
      const key = closed ? 'ferme' : guestKey(value)
      if (!key) continue
      const cancelled = classify(color) === 'cancelled'
      const last = stays[stays.length - 1]
      if (last && last.key === key && last.end === c.day - 1 && last.cancelled === cancelled) last.end = c.day
      else stays.push({ key, name: closed ? '' : displayName(value).slice(0, 120), start: c.day, end: c.day, color, closed, cancelled })
    }

    // 2. Réservations Riadivo de cette chambre qui touchent le mois
    const { data: existingRows } = await admin
      .from('reservations')
      .select('id, room_id, guest_name, check_in, check_out, status, source, sheet_synced_at')
      .eq('property_id', pid)
      .eq('room_id', room.id)
      .neq('status', 'cancelled')
      .lt('check_in', monthEnd)
      .gt('check_out', monthStart)
    const existing = (existingRows ?? []) as Res[]
    const used = new Set<string>()
    const plan: { kind: 'update' | 'create' | 'cancel'; res?: Res; ci: string; co: string; name: string; source: Source; status: Res['status'] }[] = []

    for (const s of stays) {
      const ci = iso(year, month, s.start)
      const co = addDays(iso(year, month, s.end), 1)
      const match = existing.find(
        (r) => !used.has(r.id) && (s.closed ? r.status === 'blocked' : guestKey(r.guest_name) === s.key) && r.check_in < co && r.check_out > ci,
      )
      if (match) used.add(match.id)
      if (s.cancelled) {
        if (match && match.sheet_synced_at) plan.push({ kind: 'cancel', res: match, ci, co, name: s.name, source: match.source, status: 'cancelled' })
        continue
      }
      // attribution depuis la feuille : même voyageur, dates qui se chevauchent,
      // catégorie compatible avec la chambre de la colonne
      if (!match && !s.closed) {
        const pending = unassigned.find(
          (r) =>
            !usedUnassigned.has(r.id) &&
            guestKey(r.guest_name) === s.key &&
            r.check_in < co &&
            r.check_out > ci &&
            (!r.category_id || !room.category_id || r.category_id === room.category_id),
        )
        if (pending) {
          usedUnassigned.add(pending.id)
          const kind0 = classify(s.color)
          plan.push({
            kind: 'update',
            res: pending,
            ci: s.start === 1 && pending.check_in < monthStart ? pending.check_in : ci,
            co: s.end === nDays && pending.check_out > monthEnd ? pending.check_out : co,
            name: pending.guest_name || s.name,
            source: (kind0 && kind0 !== 'cancelled' ? kind0 : null) ?? pending.source,
            status: pending.status,
          })
          continue
        }
      }
      // un séjour qui touche le 1er / le dernier jour peut continuer dans le mois voisin : on garde ces dates-là
      const newCi = s.start === 1 && match && match.check_in < monthStart ? match.check_in : ci
      const newCo = s.end === nDays && match && match.check_out > monthEnd ? match.check_out : co
      const kind = classify(s.color)
      const source: Source = (kind && kind !== 'cancelled' ? kind : null) ?? match?.source ?? 'other'
      const status: Res['status'] = s.closed ? 'blocked' : match && match.status !== 'blocked' ? match.status : 'confirmed'
      if (match) {
        // modifiée dans Riadivo et pas encore écrite dans la feuille : Riadivo a la priorité
        if (!match.sheet_synced_at) continue
        const same = match.check_in === newCi && match.check_out === newCo && match.source === source && match.status === status
        if (!same) plan.push({ kind: 'update', res: match, ci: newCi, co: newCo, name: match.guest_name || s.name, source, status })
      } else plan.push({ kind: 'create', ci: newCi, co: newCo, name: s.name, source, status })
    }

    // Réservations connues de la feuille dont les nuits du mois ont été effacées
    for (const r of existing) {
      if (used.has(r.id) || !r.sheet_synced_at) continue // pas encore dans la feuille : la feuille la recevra au prochain "pull"
      if (r.check_in >= monthStart && r.check_out <= monthEnd) plan.push({ kind: 'cancel', res: r, ci: r.check_in, co: r.check_out, name: r.guest_name, source: r.source, status: 'cancelled' })
      else if (r.check_in < monthStart && r.check_out <= monthEnd) plan.push({ kind: 'update', res: r, ci: r.check_in, co: monthStart, name: r.guest_name, source: r.source, status: r.status })
      else if (r.check_in >= monthStart && r.check_out > monthEnd) plan.push({ kind: 'update', res: r, ci: monthEnd, co: r.check_out, name: r.guest_name, source: r.source, status: r.status })
    }

    // 3. Application : annulations, puis modifications, puis créations (évite les faux conflits)
    const order = { cancel: 0, update: 1, create: 2 }
    for (const p of plan.sort((a, b) => order[a.kind] - order[b.kind])) {
      if (p.kind === 'cancel') {
        const { error } = await admin.rpc('sheet_cancel_reservation', { p_property: pid, p_id: p.res!.id })
        if (error) out.conflicts.push(`${room.name} ${p.name} : ${error.message}`)
        else out.cancelled++
        continue
      }
      const { error } = await admin.rpc('sheet_upsert_reservation', {
        p_property: pid,
        p_id: p.res?.id ?? null,
        p_room: room.id,
        p_guest: p.name,
        p_check_in: p.ci,
        p_check_out: p.co,
        p_source: p.source,
        p_status: p.status,
      })
      if (error) out.conflicts.push(`${room.name} · ${p.name || 'Fermé'} ${p.ci} → ${p.co} : ${error.code === '23P01' ? 'déjà occupée dans Riadivo' : error.message}`)
      else if (p.kind === 'create') out.created++
      else out.updated++
    }
  }

  await admin.from('sheet_links').update({ last_push_at: new Date().toISOString() }).eq('property_id', pid)
  const changed = out.created + out.updated + out.cancelled
  if (changed || out.conflicts.length || out.unmapped.length)
    await log(
      'sheet_to_app',
      out.conflicts.length === 0,
      `${body.sheet ?? `${month}/${year}`} : ${out.created} créée(s), ${out.updated} modifiée(s), ${out.cancelled} annulée(s)` +
        (out.conflicts.length ? ` · conflits : ${out.conflicts.join(' · ')}` : '') +
        (out.unmapped.length ? ` · colonnes inconnues : ${out.unmapped.join(', ')}` : ''),
    )
  return out
}

// ---------------------------------------------------------------------------
// Riadivo -> feuille : changements faits dans Riadivo depuis le dernier passage
// ---------------------------------------------------------------------------
async function pull(admin: SupabaseClient, pid: string, rooms: Room[], cursor: number) {
  const { data: rows } = await admin
    .from('reservation_changes')
    .select('*')
    .eq('property_id', pid)
    .gt('id', cursor)
    .order('id')
    .limit(300)
  const changes = rows ?? []
  const appChanges = changes.filter((c) => c.origin !== 'sheet')
  const ids = [...new Set(appChanges.map((c) => c.reservation_id as string))]
  const { data: current } = ids.length
    ? await admin.from('reservations').select('id, room_id, guest_name, check_in, check_out, status, source').in('id', ids)
    : { data: [] }
  const byId = new Map((current ?? []).map((r) => [r.id as string, r]))
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? null

  return {
    cursor: changes.length ? changes[changes.length - 1].id : cursor,
    more: changes.length === 300,
    changes: appChanges.map((c) => {
      const r = byId.get(c.reservation_id)
      return {
        reservation_id: c.reservation_id,
        old: c.old_check_in ? { room: roomName(c.old_room_id), check_in: c.old_check_in, check_out: c.old_check_out, guest: c.old_guest } : null,
        current: r ? { room: roomName(r.room_id), guest: r.guest_name, check_in: r.check_in, check_out: r.check_out, status: r.status, source: r.source } : null,
      }
    }),
  }
}
