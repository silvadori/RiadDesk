// WhatsApp Business (API WhatsApp Business Cloud de Meta) :
//  1. alertes au propriétaire (nouvelle panne) — event 'maintenance_new' | 'test'
//  2. messages aux voyageurs (confirmation, rappel d'enregistrement,
//     bienvenue, demande d'avis) — event 'guest' + type
//
// Appelée par la base (pg_net) avec l'en-tête x-push-secret = push_config.hook_secret.
// Corps propriétaire : POST { property_id, event, ticket_id }
// Corps voyageur     : POST { property_id, event: 'guest', type, reservation_id }
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   WHATSAPP_TOKEN            jeton d'accès permanent (utilisateur système Meta Business)
//   WHATSAPP_PHONE_NUMBER_ID  identifiant du numéro d'envoi WhatsApp Business
//                             (défaut global ; chaque riad peut avoir le sien via
//                             properties.whatsapp_phone_number_id)
//   WHATSAPP_TEMPLATE         nom du modèle propriétaire approuvé (défaut : riadivo_nouvelle_panne)
//   WHATSAPP_TEMPLATE_LANG    langue du modèle propriétaire (défaut : fr)
//   APP_BASE_URL              URL publique de l'app pour les liens envoyés aux
//                             voyageurs (défaut : https://riadivo.netlify.app)
//
// Guide de mise en route (création des modèles Meta, etc.) : docs/whatsapp-business-setup.md
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PRIORITY: Record<string, string> = { urgent: 'Urgente', normal: 'Normale', low: 'Faible' }

async function log(property_id: string, event: string, status: 'sent' | 'error', detail: string) {
  await admin.from('whatsapp_log').insert({ property_id, event, status, detail: detail.slice(0, 500) })
}

// ---------------------------------------------------------------------------
// Voyageurs
// ---------------------------------------------------------------------------
type GuestType = 'booking_confirmation' | 'checkin_reminder' | 'welcome' | 'review_request'
type Lang = 'fr' | 'en' | 'ar'

const GUEST_TEMPLATES: Record<GuestType, string> = {
  booking_confirmation: 'riadivo_confirmation_reservation',
  checkin_reminder: 'riadivo_rappel_enregistrement',
  welcome: 'riadivo_bienvenue',
  review_request: 'riadivo_demande_avis',
}

const APP_BASE = (Deno.env.get('APP_BASE_URL') ?? 'https://riadivo.netlify.app').replace(/\/$/, '')

/** Numéro au format international sans « + » ni espaces (06… → 2126…), miroir de WhatsAppAlerts.tsx */
function normalizePhone(raw: string) {
  let d = raw.replace(/\D/g, '').replace(/^00/, '')
  if (/^0[5-7]\d{8}$/.test(d)) d = `212${d.slice(1)}`
  return d
}

/** Date (YYYY-MM-DD) lisible dans la langue du voyageur */
function fmtDate(iso: string, lang: Lang) {
  const locale = lang === 'en' ? 'en-GB' : lang === 'ar' ? 'ar-MA' : 'fr-FR'
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))
}

async function logGuest(row: {
  property_id: string
  reservation_id: string
  phone: string | null
  type: GuestType
  template: string
  status: 'sent' | 'error'
  error?: string | null
  detail: string
}) {
  await admin.from('whatsapp_log').insert({
    property_id: row.property_id,
    reservation_id: row.reservation_id,
    phone: row.phone,
    event: row.type,
    template: row.template,
    status: row.status,
    error: row.error ? row.error.slice(0, 500) : null,
    detail: row.detail.slice(0, 500),
  })
}

async function sendGuest(payload: Record<string, unknown>) {
  const propertyId = String(payload.property_id ?? '')
  const reservationId = String(payload.reservation_id ?? '')
  const type = payload.type as GuestType
  if (!propertyId || !reservationId || !(type in GUEST_TEMPLATES)) return json({ error: 'missing fields' }, 400)
  const templateName = GUEST_TEMPLATES[type]

  const { data: prop } = await admin
    .from('properties')
    .select('name, whatsapp_enabled, whatsapp_phone_number_id')
    .eq('id', propertyId)
    .maybeSingle()
  if (!prop) return json({ sent: false, reason: 'property not found' })
  if (!prop.whatsapp_enabled) return json({ sent: false, reason: 'disabled' })

  const { data: res } = await admin
    .from('reservations')
    .select('guest_name, guest_phone, check_in, check_out, checkin_token, language, status')
    .eq('id', reservationId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (!res) return json({ sent: false, reason: 'reservation not found' })
  if (res.status === 'cancelled') return json({ sent: false, reason: 'cancelled' })

  const phone = res.guest_phone ? normalizePhone(res.guest_phone) : ''
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    await logGuest({ property_id: propertyId, reservation_id: reservationId, phone: phone || null, type, template: templateName, status: 'error', error: 'Numéro du voyageur absent ou invalide', detail: res.guest_name })
    return json({ sent: false, reason: 'bad phone' })
  }

  // Anti-doublon : un même message ne part qu'une fois par réservation
  const { data: already } = await admin
    .from('whatsapp_log')
    .select('id')
    .eq('reservation_id', reservationId)
    .eq('event', type)
    .eq('status', 'sent')
    .limit(1)
  if (already?.length) return json({ sent: false, reason: 'already sent' })

  const token = Deno.env.get('WHATSAPP_TOKEN')
  const phoneId = prop.whatsapp_phone_number_id || Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
  if (!token || !phoneId) {
    await logGuest({ property_id: propertyId, reservation_id: reservationId, phone, type, template: templateName, status: 'error', error: 'WhatsApp non configuré : secret WHATSAPP_TOKEN ou identifiant de numéro manquant.', detail: res.guest_name })
    return json({ sent: false, reason: 'not configured' })
  }

  const lang: Lang = res.language === 'en' || res.language === 'ar' ? res.language : 'fr'
  const firstName = (res.guest_name ?? '').trim().split(/\s+/)[0] || res.guest_name || ''
  const riad = prop.name ?? 'Riad'
  const checkinLink = `${APP_BASE}/enregistrement/${res.checkin_token}${lang !== 'fr' ? `?lang=${lang}` : ''}`

  let params: string[]
  if (type === 'booking_confirmation') {
    // {{1}} prénom · {{2}} riad · {{3}} arrivée · {{4}} départ
    params = [firstName, riad, fmtDate(res.check_in, lang), fmtDate(res.check_out, lang)]
  } else if (type === 'checkin_reminder') {
    // {{1}} prénom · {{2}} riad · {{3}} arrivée · {{4}} lien d'enregistrement
    params = [firstName, riad, fmtDate(res.check_in, lang), checkinLink]
  } else if (type === 'welcome') {
    // {{1}} prénom · {{2}} riad · {{3}} lien d'enregistrement
    params = [firstName, riad, checkinLink]
  } else {
    // review_request : {{1}} prénom · {{2}} riad · {{3}} lien d'avis personnel
    const { data: rs } = await admin.from('review_settings').select('token').eq('property_id', propertyId).maybeSingle()
    if (!rs?.token) {
      await logGuest({ property_id: propertyId, reservation_id: reservationId, phone, type, template: templateName, status: 'error', error: 'Lien d’avis non configuré (review_settings absent)', detail: res.guest_name })
      return json({ sent: false, reason: 'no review settings' })
    }
    const reviewLink = `${APP_BASE}/avis/${rs.token}?r=${reservationId}${lang !== 'fr' ? `&lang=${lang}` : ''}`
    params = [firstName, riad, reviewLink]
  }

  const send = (langCode: string) =>
    fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'template',
        template: {
          name: templateName,
          language: { code: langCode },
          components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.slice(0, 200) })) }],
        },
      }),
    }).then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }))

  let out = await send(lang)
  // Modèle absent dans cette langue (132001) : repli sur le français
  if (!out.ok && out.body?.error?.code === 132001 && lang !== 'fr') out = await send('fr')

  if (!out.ok) {
    const msg = out.body?.error?.message ?? `HTTP ${out.status}`
    await logGuest({ property_id: propertyId, reservation_id: reservationId, phone, type, template: templateName, status: 'error', error: msg, detail: res.guest_name })
    return json({ sent: false, error: msg })
  }
  await logGuest({ property_id: propertyId, reservation_id: reservationId, phone, type, template: templateName, status: 'sent', detail: `${type} → ${res.guest_name}` })
  return json({ sent: true })
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------
Deno.serve(async (req) => {
  try {
    const payload = await req.json().catch(() => ({}))
    const { data: cfg } = await admin.from('push_config').select('hook_secret').eq('id', 1).single()
    if (!cfg || req.headers.get('x-push-secret') !== cfg.hook_secret) return json({ error: 'forbidden' }, 403)

    // Messages aux voyageurs (confirmation, rappel, bienvenue, avis)
    if (payload.event === 'guest') return sendGuest(payload)

    // Alertes au propriétaire (nouvelle panne / test)
    const propertyId = String(payload.property_id ?? '')
    const event = payload.event === 'test' ? 'test' : 'maintenance_new'
    if (!propertyId) return json({ error: 'missing property' }, 400)

    const token = Deno.env.get('WHATSAPP_TOKEN')
    const phoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
    if (!token || !phoneId) {
      await log(propertyId, event, 'error', 'WhatsApp non configuré : secrets WHATSAPP_TOKEN et WHATSAPP_PHONE_NUMBER_ID manquants.')
      return json({ sent: false, reason: 'not configured' })
    }

    const { data: ws } = await admin.from('whatsapp_settings').select('phone, enabled').eq('property_id', propertyId).maybeSingle()
    if (!ws?.phone) return json({ sent: false, reason: 'no phone' })
    if (event !== 'test' && !ws.enabled) return json({ sent: false, reason: 'disabled' })

    const { data: prop } = await admin.from('properties').select('name').eq('id', propertyId).single()

    // paramètres du modèle : {{1}} riad · {{2}} panne · {{3}} lieu · {{4}} priorité · {{5}} signalée par
    let params: string[]
    if (event === 'test') {
      params = [prop?.name ?? 'Riad', 'Test des alertes Riadivo', 'Réception', 'Normale', 'Riadivo']
    } else {
      const { data: tk } = await admin
        .from('maintenance_tickets')
        .select('title, priority, area, reported_by, room_id, rooms(name)')
        .eq('id', payload.ticket_id)
        .eq('property_id', propertyId)
        .maybeSingle()
      if (!tk) return json({ sent: false, reason: 'ticket not found' })
      const room = (tk as unknown as { rooms: { name: string } | null }).rooms?.name
      params = [prop?.name ?? 'Riad', tk.title, room ?? tk.area ?? 'Parties communes', PRIORITY[tk.priority] ?? tk.priority, tk.reported_by || 'l’équipe']
    }

    const send = (template: Record<string, unknown>) =>
      fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: ws.phone, type: 'template', template }),
      }).then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }))

    const templateName = Deno.env.get('WHATSAPP_TEMPLATE') ?? 'riadivo_nouvelle_panne'
    let res = await send({
      name: templateName,
      language: { code: Deno.env.get('WHATSAPP_TEMPLATE_LANG') ?? 'fr' },
      components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.slice(0, 200) })) }],
    })
    // test avant validation du modèle Riadivo : message « Hello World » de Meta pour vérifier la connexion
    if (!res.ok && event === 'test' && res.body?.error?.code === 132001) {
      res = await send({ name: 'hello_world', language: { code: 'en_US' } })
      if (res.ok) {
        await log(propertyId, event, 'sent', `Connexion OK (message « Hello World » de Meta). Le modèle « ${templateName} » n’est pas encore créé ou validé.`)
        return json({ sent: true, fallback: true })
      }
    }
    if (!res.ok) {
      const msg = res.body?.error?.message ?? `HTTP ${res.status}`
      await log(propertyId, event, 'error', msg)
      return json({ sent: false, error: msg })
    }
    await log(propertyId, event, 'sent', event === 'test' ? 'Message de test envoyé' : params[1])
    return json({ sent: true })
  } catch (e) {
    console.error(e)
    return json({ error: String(e) }, 500)
  }
})
