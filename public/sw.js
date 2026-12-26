// Hält die App-Hülle offline bereit und zeigt Erinnerungen an. Daten (/api) werden nie zwischengespeichert.
const CACHE = 'time-tracker-shell-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) {
      await cache.put(key, res.clone());
      if (key === '/') await prune(cache, await res.clone().text());
    }
    return res;
  } catch (e) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw e;
  }
}

/** Nach einem Update alte Skripte und Stile entfernen, Schriften bleiben. */
async function prune(cache, html) {
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (/^\/assets\/.*\.(js|css)$/.test(pathname) && !html.includes(pathname)) await cache.delete(req);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') return event.respondWith(networkFirst(request, '/'));
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(request).then((hit) => hit ?? networkFirst(request, request)));
  }
});

const show = (title, options) =>
  self.registration.showNotification(title, { icon: '/icon-192.png', badge: '/badge-96.png', tag: 'reminder', renotify: true, ...options });

self.addEventListener('push', (event) => {
  const msg = event.data?.json() ?? { title: 'Zeiten eintragen', body: 'Für heute fehlt noch etwas.' };
  event.waitUntil(
    show(msg.title, {
      body: msg.body,
      data: { day: msg.day },
      actions: msg.repeat ? [{ action: 'repeat', title: msg.repeat }] : [],
    }),
  );
});

async function openDay(day) {
  const path = `tag${day ? `/${day}` : ''}`;
  const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!open) return self.clients.openWindow(`/#/${path}`);
  await open.focus();
  open.postMessage({ open: path });
}

/** Knopf in der Erinnerung: bucht wie am letzten Arbeitstag, ohne die App zu öffnen. */
async function repeat(day) {
  let text;
  try {
    const res = await fetch('/api/entries/repeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day }),
    });
    const data = await res.json();
    if (res.ok) {
      for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ reload: true });
      return show('Gebucht', { body: `${String(data.hours).replace('.', ',')} h sind eingetragen. Tippe, um sie zu prüfen.`, data: { day }, silent: true, renotify: false });
    }
    text = data.error;
  } catch {
    text = 'Keine Verbindung zum Server. Ist Tailscale eingeschaltet?';
  }
  return show('Nicht gebucht', { body: `${text} Tippe, um die App zu öffnen.`, data: { day } });
}

self.addEventListener('notificationclick', (event) => {
  const { day } = event.notification.data ?? {};
  event.notification.close();
  event.waitUntil(event.action === 'repeat' ? repeat(day) : openDay(day));
});
