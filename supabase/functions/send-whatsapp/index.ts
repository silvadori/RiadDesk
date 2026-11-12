// Alerte WhatsApp au propriétaire (API WhatsApp Business Cloud de Meta).
//
// Appelée par la base (pg_net) : POST { property_id, event: 'maintenance_new' | 'test', ticket_id }
// avec l'en-tête x-push-secret = push_config.hook_secret.
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   WHATSAPP_TOKEN            jeton d'accès permanent (utilisateur système Meta Business)
//   WHATSAPP_PHONE_NUMBER_ID  identifiant du numéro d'envoi WhatsApp Business
//   WHATSAPP_TEMPLATE         nom du modèle approuvé (défaut : riaddesk_nouvelle_panne)
//   WHATSAPP_TEMPLATE_LANG    langue du modèle (défaut : fr)
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PRIORITY: Record<string, string> = { urgent: 'Urgente', normal: 'Normale', low: 'Faible' }

async function log(property_id: string, event: string, status: 'sent' | 'error', detail: string) {
  await admin.from('whatsapp_log').insert({ property_id, event, status, detail: detail.slice(0, 500) })
}

Deno.serve(async (req) => {
  try {
    const payload = await req.json().catch(() => ({}))
    const { data: cfg } = await admin.from('push_config').select('hook_secret').eq('id', 1).single()
    if (!cfg || req.headers.get('x-push-secret') !== cfg.hook_secret) return json({ error: 'forbidden' }, 403)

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
      params = [prop?.name ?? 'Riad', 'Test des alertes RiadDesk', 'Réception', 'Normale', 'RiadDesk']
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

    const templateName = Deno.env.get('WHATSAPP_TEMPLATE') ?? 'riaddesk_nouvelle_panne'
    let res = await send({
      name: templateName,
      language: { code: Deno.env.get('WHATSAPP_TEMPLATE_LANG') ?? 'fr' },
      components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.slice(0, 200) })) }],
    })
    // test avant validation du modèle RiadDesk : message « Hello World » de Meta pour vérifier la connexion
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
