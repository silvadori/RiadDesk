// Retour OAuth Zoho : échange le code contre un refresh token et enregistre la connexion.
// À déployer SANS vérification JWT (Zoho redirige le navigateur ici) :
//   supabase functions deploy zoho-callback --no-verify-jwt
// Secrets requis : ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const REDIRECT_URI = Deno.env.get('ZOHO_REDIRECT_URI') ?? `${SUPABASE_URL}/functions/v1/zoho-callback`

// Serveurs de comptes Zoho autorisés (multi-régions)
const ACCOUNTS_HOST = /^accounts\.zoho\.(com|eu|in|com\.au|jp|ca|com\.cn|sa|uk)$|^accounts\.zohocloud\.ca$/

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const accountsServer = url.searchParams.get('accounts-server') ?? 'https://accounts.zoho.com'
  if (!state) return new Response('missing state', { status: 400 })

  const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: st } = await admin.from('zoho_oauth_states').select('*').eq('state', state).maybeSingle()
  if (!st) return new Response('invalid or used state', { status: 400 })
  await admin.from('zoho_oauth_states').delete().eq('state', state) // usage unique

  const back = (query: string) =>
    new Response(null, { status: 302, headers: { Location: `${st.return_url}${st.return_url.includes('?') ? '&' : '?'}${query}` } })
  const log = (ok: boolean, message: string) =>
    admin.from('zoho_sync_log').insert({ property_id: st.property_id, entity: 'connection', ok, message })

  if (Date.now() - new Date(st.created_at).getTime() > 15 * 60_000) return back('zoho=expired')
  if (url.searchParams.get('error') || !code) {
    await log(false, url.searchParams.get('error') ?? 'access denied')
    return back('zoho=denied')
  }

  let host: string
  try {
    host = new URL(accountsServer).hostname
  } catch {
    return back('zoho=error')
  }
  if (!ACCOUNTS_HOST.test(host)) return back('zoho=error')

  const clientId = Deno.env.get('ZOHO_CLIENT_ID')
  const clientSecret = Deno.env.get('ZOHO_CLIENT_SECRET')
  if (!clientId || !clientSecret) return back('zoho=not_configured')

  const tokRes = await fetch(`https://${host}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, redirect_uri: REDIRECT_URI, code }),
  })
  const tok = await tokRes.json().catch(() => ({}))
  if (!tok.refresh_token || !tok.access_token) {
    await log(false, `token exchange failed: ${tok.error ?? tokRes.status}`)
    return back('zoho=error')
  }

  const apiDomain: string = tok.api_domain ?? 'https://www.zohoapis.com'
  const orgRes = await fetch(`${apiDomain}/books/v3/organizations`, { headers: { Authorization: `Zoho-oauthtoken ${tok.access_token}` } })
  const orgs = await orgRes.json().catch(() => ({}))
  const list = (orgs.organizations ?? []) as { organization_id: string; name: string; is_default_org?: boolean }[]
  const org = list.find((o) => o.is_default_org) ?? list[0]

  const { error } = await admin.from('zoho_connections').upsert({
    property_id: st.property_id,
    accounts_server: `https://${host}`,
    api_domain: apiDomain,
    refresh_token: tok.refresh_token,
    access_token: tok.access_token,
    access_expires_at: new Date(Date.now() + (Number(tok.expires_in ?? 3600) - 60) * 1000).toISOString(),
    organization_id: org?.organization_id ?? null,
    organization_name: org?.name ?? null,
    connected_by: st.user_id,
    connected_at: new Date().toISOString(),
    last_error: org ? null : 'Aucune organisation Zoho Books trouvée sur ce compte',
  })
  if (error) {
    await log(false, error.message)
    return back('zoho=error')
  }
  await log(true, `connecté à ${org?.name ?? '—'} (${host})`)
  return back('zoho=connected')
})
