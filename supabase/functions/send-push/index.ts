// Web Push : envoie une notification Riadivo aux appareils abonnés de son destinataire.
//
// Appels :
//  - déclencheur Postgres (pg_net) après chaque insertion dans `notifications`
//      POST { id }                 en-tête x-push-secret = push_config.hook_secret
//  - initialisation (idempotente) : génère les clés VAPID au premier appel,
//      POST { action: "init" }     -> { public_key }
//
// Les clés VAPID sont créées et gardées côté serveur (table push_config, sans politique RLS).
import { createClient } from 'npm:@supabase/supabase-js@2'
import * as webpush from 'jsr:@negrel/webpush@0.5.0'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// ---------------------------------------------------------------------------
// Textes (miroir des clés notif.* de l'app)
// ---------------------------------------------------------------------------
type Lang = 'fr' | 'en' | 'ar'
const T: Record<Lang, Record<string, [string, string]>> = {
  fr: {
    booking_request: ['Nouvelle demande de réservation', '{guest} · {room} · {check_in} → {check_out}'],
    sheet_booking: ['Réservation ajoutée depuis le Google Sheet', '{guest} · {room} · {check_in} → {check_out}'],
    booking_cancelled: ['Réservation annulée', '{guest} · {room} · {check_in}'],
    hk_issue: ['Réclamation : {category}', '{room} · {note} — {author}'],
    hk_done: ['Chambre terminée', '{room} · par {cleaner}'],
    hk_rejected: ['Chambre à refaire', '{room} · {supervisor} : {note}'],
    sync_error: ['Erreur de synchronisation {source}', 'Ouvrez le journal pour voir le détail.'],
    support_reply: ['Réponse du support', '« {subject} »'],
    pro_activated: ['Votre pack Pro est actif', 'Jusqu’au {until}'],
    support_new: ['Nouvelle demande de support', '« {subject} » — {email}'],
    payment_proof: ['Reçu de paiement à valider', '{property} · {reference} · {amount} MAD'],
    push_test: ['Test Riadivo', 'Les notifications arrivent même navigateur fermé.'],
    service_request: ['Nouvelle demande : {service}', '{guest} · {persons} pers. · {date}'],
    review: ['Nouvel avis : {rating}/5 ⭐', '{guest} · {comment}'],
    review_low: ['Avis à traiter : {rating}/5', '{guest} · {comment}'],
    maintenance_new: ['Nouvelle panne : {title}', '{room} · signalée par {author}'],
    monthly_report: ['Rapport mensuel disponible', 'Occupation {occupancy} % · {revenue} MAD — touchez pour l’ouvrir'],
    stock_low: ['Stock bas : {item}', 'Il reste {quantity} (seuil {min}) — voir la liste de courses'],
    announcement: ['Nouveauté : la fiche de police est arrivée', 'Fiche de police et enregistrement en ligne sont disponibles. Ouvrez une réservation pour envoyer le lien d’enregistrement à votre voyageur.'],
    checkin: ['Enregistrement en ligne reçu', '{guest} a rempli son enregistrement — vérifiez sa pièce d’identité.'],
    stdn_reminder: ['Déclaration STDN à faire', '{arrivals} arrivée(s) et {departures} départ(s) à déclarer avant 8 h.'],
    unassigned_booking: ['Réservation à attribuer', '{guest} · {category} · {check_in} → {check_out} — choisissez la chambre.'],
  },
  en: {
    booking_request: ['New booking request', '{guest} · {room} · {check_in} → {check_out}'],
    sheet_booking: ['Booking added from Google Sheet', '{guest} · {room} · {check_in} → {check_out}'],
    booking_cancelled: ['Booking cancelled', '{guest} · {room} · {check_in}'],
    hk_issue: ['Report: {category}', '{room} · {note} — {author}'],
    hk_done: ['Room finished', '{room} · by {cleaner}'],
    hk_rejected: ['Room to redo', '{room} · {supervisor}: {note}'],
    sync_error: ['{source} sync error', 'Open the log for details.'],
    support_reply: ['Support replied', '“{subject}”'],
    pro_activated: ['Your Pro plan is active', 'Until {until}'],
    support_new: ['New support request', '“{subject}” — {email}'],
    payment_proof: ['Payment receipt to approve', '{property} · {reference} · {amount} MAD'],
    push_test: ['Riadivo test', 'Notifications arrive even with the browser closed.'],
    service_request: ['New request: {service}', '{guest} · {persons} pax · {date}'],
    review: ['New review: {rating}/5 ⭐', '{guest} · {comment}'],
    review_low: ['Review to handle: {rating}/5', '{guest} · {comment}'],
    maintenance_new: ['New issue: {title}', '{room} · reported by {author}'],
    monthly_report: ['Monthly report ready', 'Occupancy {occupancy} % · {revenue} MAD — tap to open'],
    stock_low: ['Low stock: {item}', '{quantity} left (threshold {min}) — see the shopping list'],
    announcement: ['New: the police registration form is here', 'Police registration form and online check-in are now available. Open a booking to send the check-in link to your guest.'],
    checkin: ['Online check-in received', '{guest} completed their check-in — verify their ID.'],
    stdn_reminder: ['STDN declaration due', '{arrivals} arrival(s) and {departures} departure(s) to declare before 8 am.'],
    unassigned_booking: ['Booking to assign', '{guest} · {category} · {check_in} → {check_out} — pick the room.'],
  },
  ar: {
    booking_request: ['طلب حجز جديد', '{guest} · {room} · {check_in} ← {check_out}'],
    sheet_booking: ['حجز مضاف من Google Sheet', '{guest} · {room} · {check_in}'],
    booking_cancelled: ['تم إلغاء حجز', '{guest} · {room} · {check_in}'],
    hk_issue: ['شكاية: {category}', '{room} · {note} — {author}'],
    hk_done: ['غرفة منتهية', '{room} · {cleaner}'],
    hk_rejected: ['غرفة للإعادة', '{room} · {supervisor}: {note}'],
    sync_error: ['خطأ مزامنة {source}', 'افتح السجل للتفاصيل.'],
    support_reply: ['رد الدعم', '«{subject}»'],
    pro_activated: ['باقة Pro مفعلة', 'حتى {until}'],
    support_new: ['طلب دعم جديد', '«{subject}» — {email}'],
    payment_proof: ['وصل أداء للتحقق', '{property} · {reference} · {amount} درهم'],
    push_test: ['تجربة Riadivo', 'تصل الإشعارات حتى والمتصفح مغلق.'],
    service_request: ['طلب جديد: {service}', '{guest} · {persons} أشخاص · {date}'],
    review: ['تقييم جديد: {rating}/5 ⭐', '{guest} · {comment}'],
    review_low: ['تقييم يحتاج متابعة: {rating}/5', '{guest} · {comment}'],
    maintenance_new: ['عطل جديد: {title}', '{room} · أبلغ عنه {author}'],
    monthly_report: ['التقرير الشهري جاهز', 'نسبة الملء {occupancy} % · {revenue} درهم — المسوا للفتح'],
    stock_low: ['مخزون منخفض: {item}', 'تبقى {quantity} (الحد {min}) — انظر لائحة المشتريات'],
    announcement: ['جديد: بطاقة الشرطة وصلت', 'بطاقة الشرطة والتسجيل عبر الإنترنت متاحان الآن. افتح حجزًا لإرسال رابط التسجيل إلى ضيفك.'],
    checkin: ['تم استلام التسجيل عبر الإنترنت', 'أكمل {guest} تسجيله — تحقق من وثيقة هويته.'],
    stdn_reminder: ['تصريح STDN يجب إنجازه', '{arrivals} وصول و{departures} مغادرة للتصريح قبل الساعة 8 صباحًا.'],
    unassigned_booking: ['حجز يحتاج إلى تعيين غرفة', '{guest} · {category} · {check_in} ← {check_out} — اختر الغرفة.'],
  },
}
const CATEGORY: Record<Lang, Record<string, string>> = {
  fr: { leak: 'Fuite', broken: 'Casse', missing: 'Manquant', stain: 'Tache', electric: 'Électricité', other: 'Autre' },
  en: { leak: 'Leak', broken: 'Broken', missing: 'Missing', stain: 'Stain', electric: 'Electrical', other: 'Other' },
  ar: { leak: 'تسرب', broken: 'كسر', missing: 'ناقص', stain: 'بقعة', electric: 'كهرباء', other: 'أخرى' },
}

function render(type: string, data: Record<string, unknown>, lang: Lang) {
  const [title, body] = T[lang][type] ?? T.fr[type] ?? ['Riadivo', '']
  const params: Record<string, string> = {}
  for (const [k, v] of Object.entries(data ?? {})) {
    params[k] = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}` : v == null ? '' : String(v)
  }
  if (type === 'hk_issue' && data?.category) params.category = CATEGORY[lang][String(data.category)] ?? String(data.category)
  if (type === 'sync_error') params.source = data?.source === 'zoho' ? 'Zoho Books' : 'Google Sheet'
  // un champ vide en fin de texte ne laisse pas de « · » orphelin
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '').trim().replace(/\s*·$/, '')
  return { title: fill(title), body: fill(body) }
}

// ---------------------------------------------------------------------------
// Clés VAPID
// ---------------------------------------------------------------------------
async function loadConfig() {
  const { data, error } = await admin.from('push_config').select('vapid_keys, hook_secret').eq('id', 1).single()
  if (error) throw error
  return data as { vapid_keys: webpush.ExportedVapidKeys | null; hook_secret: string }
}

async function ensureKeys() {
  const cfg = await loadConfig()
  if (cfg.vapid_keys) {
    const keys = await webpush.importVapidKeys(cfg.vapid_keys, { extractable: false })
    return { cfg, keys, publicKey: await webpush.exportApplicationServerKey(keys) }
  }
  const generated = await webpush.generateVapidKeys({ extractable: true })
  const exported = await webpush.exportVapidKeys(generated)
  // n'écrit que si personne ne l'a fait entre-temps
  const { data: saved } = await admin.from('push_config').update({ vapid_keys: exported }).eq('id', 1).is('vapid_keys', null).select('id')
  if (!saved?.length) return ensureKeys()
  const publicKey = await webpush.exportApplicationServerKey(generated)
  await admin.from('platform_settings').upsert({ key: 'push', value: { public_key: publicKey } })
  return { cfg: { ...cfg, vapid_keys: exported }, keys: generated, publicKey }
}

// ---------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const payload = await req.json().catch(() => ({}))

    if (payload.action === 'init') {
      const { publicKey } = await ensureKeys()
      return json({ public_key: publicKey })
    }

    // Envoi d'une notification : réservé au déclencheur de la base
    const { cfg, keys } = await ensureKeys()
    if (!payload.id || req.headers.get('x-push-secret') !== cfg.hook_secret) return json({ error: 'forbidden' }, 403)

    const { data: notif } = await admin.from('notifications').select('id, user_id, type, data, link').eq('id', payload.id).maybeSingle()
    if (!notif) return json({ sent: 0 })
    const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth, lang').eq('user_id', notif.user_id)
    if (!subs?.length) return json({ sent: 0 })

    const server = await webpush.ApplicationServer.new({ contactInformation: 'mailto:support@riadivo.ma', vapidKeys: keys })
    let sent = 0
    const gone: string[] = []
    const ok: string[] = []
    await Promise.all(
      subs.map(async (s) => {
        const lang = (['fr', 'en', 'ar'].includes(s.lang) ? s.lang : 'fr') as Lang
        const { title, body } = render(notif.type, notif.data, lang)
        try {
          await server
            .subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
            .pushTextMessage(JSON.stringify({ title, body, link: notif.link, tag: notif.id, lang }), {
              urgency: webpush.Urgency.High,
              ttl: 86400,
            })
          sent++
          ok.push(s.id)
        } catch (e) {
          const status = e instanceof webpush.PushMessageError ? e.response.status : 0
          if (status === 404 || status === 410) gone.push(s.id)
          else console.error('push failed', status, String(e))
        }
      }),
    )
    if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone)
    if (ok.length) await admin.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).in('id', ok)
    return json({ sent, removed: gone.length })
  } catch (e) {
    console.error(e)
    return json({ error: String(e) }, 500)
  }
})
