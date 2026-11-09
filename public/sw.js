/* RiadDesk service worker : notifications du bureau + Web Push (navigateur fermé) */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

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
      icon: '/favicon.svg',
      badge: '/favicon.svg',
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
