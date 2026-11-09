// Edge Function : export iCal d'une chambre, à coller dans Booking / Expedia.
// GET /functions/v1/ical-export?token=<rooms.ical_export_token>
// Déployer sans vérification JWT : supabase functions deploy ical-export --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2'

const fmt = (d: string) => d.replaceAll('-', '')

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token')
  if (!token) return new Response('missing token', { status: 400 })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  const { data: room } = await supabase
    .from('rooms')
    .select('id, name')
    .eq('ical_export_token', token)
    .maybeSingle()
  if (!room) return new Response('not found', { status: 404 })

  const today = new Date().toISOString().slice(0, 10)
  const { data: rows, error } = await supabase
    .from('reservations')
    .select('id, check_in, check_out, source, status')
    .eq('room_id', room.id)
    .neq('status', 'cancelled')
    .gte('check_out', today)
  if (error) return new Response(error.message, { status: 500 })

  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const events = (rows ?? []).map((r) =>
    [
      'BEGIN:VEVENT',
      `UID:${r.id}@riaddesk`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${fmt(r.check_in)}`,
      `DTEND;VALUE=DATE:${fmt(r.check_out)}`,
      // Pas de données voyageur dans l'export : seulement "indisponible"
      'SUMMARY:Not available',
      'END:VEVENT',
    ].join('\r\n'),
  )

  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RiadDesk//FR',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n')

  return new Response(body, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache' },
  })
})
