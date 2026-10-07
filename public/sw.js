// Service worker: makes the dashboard installable and opens instantly.
// It caches only the app itself (HTML, JS, CSS, icons). It never caches /api/,
// so candidate and employee data is never stored on the device by this worker.
const CACHE = 'recruit-shell-v2'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './icons/icon-192.png'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return

  // Pages: always try the network first so updates show straight away; fall back to the cached shell offline.
  if (e.request.mode === 'navigate') {
    // Each page (dashboard, Apply page) is cached under its own address, so one never replaces the other.
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
      return res
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))))
    return
  }
  // Built assets have a content hash in their name, so a cached copy is always correct.
  if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
      return res
    })))
  }
})

// ---- Push notifications (sent encrypted by the dashboard's own server) ----
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { title: 'Recruitment Desk', body: e.data?.text() || '' } }
  e.waitUntil(self.registration.showNotification(d.title || 'Recruitment Desk', {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: d.tag, data: { link: d.link || '' },
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const target = new URL('./' + (e.notification.data?.link || '#/overview'), self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope))
    if (open) { open.navigate(target).catch(() => {}); return open.focus() }
    return self.clients.openWindow(target)
  }))
})
