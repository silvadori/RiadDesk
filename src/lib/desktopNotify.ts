/** Notifications sur le bureau (Notification API + service worker) */
import { supabase } from './supabase'

export type DesktopPermission = NotificationPermission | 'unsupported'

export const desktopPermission = (): DesktopPermission => ('Notification' in window ? Notification.permission : 'unsupported')

/** Activées par l'utilisateur dans RiadDesk (en plus de l'autorisation du navigateur) */
export const desktopEnabled = () => localStorage.getItem('notifDesktop') !== 'off'

let registration: Promise<ServiceWorkerRegistration | null> | null = null

export function ensureServiceWorker() {
  if (!registration) {
    registration =
      'serviceWorker' in navigator
        ? navigator.serviceWorker.register('/sw.js').then(
            (r) => r,
            () => null,
          )
        : Promise.resolve(null)
  }
  return registration
}

export async function requestDesktopPermission(): Promise<DesktopPermission> {
  if (!('Notification' in window)) return 'unsupported'
  await ensureServiceWorker()
  return Notification.requestPermission()
}

/** Affiche une notification sur le bureau ; renvoie false si impossible (pas d'autorisation, navigateur incompatible…) */
export async function showDesktop(title: string, body: string, link: string | null, tag: string, onClick?: () => void) {
  if (desktopPermission() !== 'granted' || !desktopEnabled()) return false
  const options: NotificationOptions = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { link } }
  try {
    const reg = await ensureServiceWorker()
    if (reg) {
      await reg.showNotification(title, options)
      return true
    }
    const n = new Notification(title, options)
    n.onclick = () => {
      window.focus()
      onClick?.()
      n.close()
    }
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Web Push : alertes même quand RiadDesk / le navigateur est fermé
// ---------------------------------------------------------------------------
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function vapidPublicKey(): Promise<string | null> {
  const { data } = await supabase.from('platform_settings').select('value').eq('key', 'push').maybeSingle()
  const key = (data?.value as { public_key?: string } | null)?.public_key
  if (key) return key
  const res = await supabase.functions.invoke('send-push', { body: { action: 'init' } })
  return (res.data as { public_key?: string } | null)?.public_key ?? null
}

export async function getPushSubscription() {
  if (!pushSupported()) return null
  const reg = await ensureServiceWorker()
  return reg ? reg.pushManager.getSubscription() : null
}

/** Abonne cet appareil (si l'autorisation est accordée) et l'enregistre pour l'utilisateur connecté */
export async function enablePush(lang: string): Promise<boolean> {
  if (!pushSupported() || desktopPermission() !== 'granted') return false
  try {
    const reg = await ensureServiceWorker()
    if (!reg) return false
    await navigator.serviceWorker.ready
    const key = await vapidPublicKey()
    if (!key) return false
    let sub = await reg.pushManager.getSubscription()
    // clé serveur différente (régénérée) : réabonnement
    const current = sub?.options.applicationServerKey
    if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== key) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) })
    const json = sub.toJSON()
    const { error } = await supabase.rpc('register_push_subscription', {
      p_endpoint: sub.endpoint,
      p_p256dh: json.keys?.p256dh ?? '',
      p_auth: json.keys?.auth ?? '',
      p_lang: lang.slice(0, 2),
      p_user_agent: navigator.userAgent,
    })
    return !error
  } catch {
    return false
  }
}

/** Désabonne cet appareil (désactivation ou déconnexion) */
export async function disablePush() {
  const sub = await getPushSubscription().catch(() => null)
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe().catch(() => undefined)
}
