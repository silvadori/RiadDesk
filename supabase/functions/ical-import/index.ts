// Edge Function : import iCal des calendriers Booking / Expedia / Airbnb.
// Complète l'export existant (ical-export) : les URL stockées dans ical_feeds
// sont téléchargées, parsées (VEVENT) et synchronisées dans reservations.
//
// Appels :
//  - planifié (pg_cron -> pg_net, voir migration 20261203000000_ical_import_cron.sql)
//      POST {}                en-tête x-push-secret=<hook_secret de push_config>
//  - manuel pour un seul flux : POST { feed_id }
//  - manuel pour une chambre  : POST { room_id }
//
// Déployer sans vérification JWT : supabase functions deploy ical-import --no-verify-jwt
// L'authentification repose sur x-push-secret, comme send-push / send-whatsapp.
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// ---------------------------------------------------------------------------
// Parsing iCal minimal (RFC 5545, sous-ensemble utile aux plateformes)
// ---------------------------------------------------------------------------

type ICalEvent = { uid: string; start: string; end: string; summary: string }

// Déplie les lignes continuées (une ligne commençant par un espace/tab continue la précédente)
function unfold(text: string): string[] {
  const lines: string[] = []
  for (const raw of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length) {
      lines[lines.length - 1] += raw.slice(1)
    } else if (raw.trim()) {
      lines.push(raw)
    }
  }
  return lines
}

// "20261224" ou "20261224T120000Z" / "20261224T120000" -> "2026-12-24"
function toDate(value: string): string | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

function unescapeText(v: string): string {
  return v.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim()
}

function parseICal(text: string): ICalEvent[] {
  const events: ICalEvent[] = []
  let cur: Record<string, string> | null = null
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') {
      cur = {}
    } else if (line === 'END:VEVENT' && cur) {
      const start = cur.DTSTART ? toDate(cur.DTSTART) : null
      // DTEND absent (événement d'un jour) : DTSTART + 1 jour
      let end = cur.DTEND ? toDate(cur.DTEND) : null
      if (start && !end) {
        const d = new Date(start + 'T00:00:00Z')
        d.setUTCDate(d.getUTCDate() + 1)
        end = d.toISOString().slice(0, 10)
      }
      if (cur.UID && start && end && end > start) {
        events.push({ uid: cur.UID, start, end, summary: unescapeText(cur.SUMMARY ?? '') })
      }
      cur = null
    } else if (cur) {
      const idx = line.indexOf(':')
      if (idx > 0) {
        const name = line.slice(0, idx).split(';')[0].toUpperCase()
        cur[name] = line.slice(idx + 1)
      }
    }
  }
  return events
}

// Booking/Expedia mettent souvent "CLOSED - Not available" en SUMMARY :
// dans ce cas on garde un libellé neutre plutôt qu'un faux nom de voyageur.
function guestName(summary: string, source: string): string {
  const s = summary.trim()
  if (!s || /^(closed|not available|unavailable|blocked)/i.test(s)) return `Réservation ${source}`
  return s.slice(0, 120)
}

// ---------------------------------------------------------------------------
// Synchronisation d'un flux
// ---------------------------------------------------------------------------

type Feed = { id: string; room_id: string; source: string; url: string }

async function syncFeed(feed: Feed) {
  const result = { feed_id: feed.id, imported: 0, updated: 0, cancelled: 0, conflicts: 0, error: null as string | null }
  try {
    const res = await fetch(feed.url, {
      headers: { 'User-Agent': 'RiadDesk iCal sync', Accept: 'text/calendar, text/plain, */*' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} en téléchargeant le calendrier`)
    const events = parseICal(await res.text())

    const { data: room } = await admin.from('rooms').select('property_id').eq('id', feed.room_id).maybeSingle()
    if (!room) throw new Error('Chambre introuvable')

    const seenUids = new Set<string>()
    for (const ev of events) {
      seenUids.add(ev.uid)
      const row = {
        property_id: room.property_id,
        room_id: feed.room_id,
        source: feed.source,
        external_uid: ev.uid,
        status: 'confirmed',
        guest_name: guestName(ev.summary, feed.source),
        check_in: ev.start,
        check_out: ev.end,
      }
      // Upsert sur (room_id, external_uid) : contrainte unique de la table.
      // Un conflit avec no_double_booking (chevauchement avec un séjour direct)
      // lève une erreur : on la compte et on continue, sans écraser le séjour local.
      const { data: existing } = await admin
        .from('reservations')
        .select('id, check_in, check_out, status')
        .eq('room_id', feed.room_id)
        .eq('external_uid', ev.uid)
        .maybeSingle()

      if (!existing) {
        const { error } = await admin.from('reservations').insert(row)
        if (error) result.conflicts++
        else result.imported++
      } else if (existing.check_in !== ev.start || existing.check_out !== ev.end || existing.status === 'cancelled') {
        const { error } = await admin
          .from('reservations')
          .update({ check_in: ev.start, check_out: ev.end, status: 'confirmed', updated_at: new Date().toISOString() })
          .eq('id', existing.id)
        if (error) result.conflicts++
        else result.updated++
      }
    }

    // Annulations : les séjours importés de ce flux qui ont disparu du calendrier
    // (et pas encore terminés) passent en "cancelled" — jamais supprimés.
    const today = new Date().toISOString().slice(0, 10)
    const { data: imported } = await admin
      .from('reservations')
      .select('id, external_uid')
      .eq('room_id', feed.room_id)
      .eq('source', feed.source)
      .not('external_uid', 'is', null)
      .neq('status', 'cancelled')
      .gte('check_out', today)
    for (const r of imported ?? []) {
      if (r.external_uid && !seenUids.has(r.external_uid)) {
        const { error } = await admin.from('reservations').update({ status: 'cancelled' }).eq('id', r.id)
        if (!error) result.cancelled++
      }
    }

    await admin
      .from('ical_feeds')
      .update({ last_synced_at: new Date().toISOString(), last_error: result.conflicts ? `${result.conflicts} conflit(s) de dates ignoré(s)` : null })
      .eq('id', feed.id)
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e)
    await admin.from('ical_feeds').update({ last_error: result.error.slice(0, 300) }).eq('id', feed.id)
  }
  return result
}

// ---------------------------------------------------------------------------
// Entrée
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  // Même secret que send-push : push_config.hook_secret (jamais exposé au client)
  const { data: cfg } = await admin.from('push_config').select('hook_secret').eq('id', 1).maybeSingle()
  if (!cfg || req.headers.get('x-push-secret') !== cfg.hook_secret) return json({ error: 'unauthorized' }, 401)

  const body = await req.json().catch(() => ({})) as { feed_id?: string; room_id?: string }

  let query = admin.from('ical_feeds').select('id, room_id, source, url')
  if (body.feed_id) query = query.eq('id', body.feed_id)
  else if (body.room_id) query = query.eq('room_id', body.room_id)
  const { data: feeds, error } = await query
  if (error) return json({ error: error.message }, 500)

  const results = []
  for (const feed of (feeds ?? []) as Feed[]) results.push(await syncFeed(feed))

  return json({
    feeds: results.length,
    imported: results.reduce((n, r) => n + r.imported, 0),
    updated: results.reduce((n, r) => n + r.updated, 0),
    cancelled: results.reduce((n, r) => n + r.cancelled, 0),
    conflicts: results.reduce((n, r) => n + r.conflicts, 0),
    errors: results.filter((r) => r.error).map((r) => ({ feed_id: r.feed_id, error: r.error })),
  })
})
