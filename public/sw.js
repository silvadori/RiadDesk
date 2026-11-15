/* RiadDesk service worker : application installable (hors ligne), notifications du bureau + Web Push */
const CACHE = 'riaddesk-v2'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png', '/icons/badge-96.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Pages : réseau d'abord, application en cache si hors ligne. Fichiers versionnés (/assets/) : cache d'abord.
// Les données (Supabase, autre domaine) ne passent jamais par le cache.
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put('/', res.clone()))
          return res
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    )
    return
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(CACHE).then((c) => c.put(req, copy))
            }
            return res
          }),
      ),
    )
  }
})

// Message Web Push envoyé par l'Edge Function send-push : { title, body, link, tag, lang }
self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(d.title || 'RiadDesk', {
      body: d.body || '',
      // même tag que l'alerte affichée par l'onglet ouvert : pas de doublon
      tag: d.tag,
      icon: '/icons/icon-192.png',
      // barre de notification Android : dessin blanc sur fond transparent (sinon carré blanc)
      badge: '/icons/badge-96.png',
      lang: d.lang,
      dir: d.lang === 'ar' ? 'rtl' : 'auto',
      data: { link: d.link || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.link || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const open = clients.find((c) => c.url.startsWith(self.location.origin))
      if (open) {
        open.focus()
        return open.navigate ? open.navigate(url) : open.postMessage({ type: 'navigate', url })
      }
      return self.clients.openWindow(url)
    }),
  )
})
