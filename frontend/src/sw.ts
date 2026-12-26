/// <reference lib="webworker" />
// SprintLog Service Worker
// - App-Shell wird beim Installieren vorgeladen -> App startet komplett offline.
// - Navigation: App-Shell sofort aus dem Cache (kein Warten auf den Server - Render Free schläft nach 15 min ein).
//   Neue Versionen kommen über einen neuen sw.js; die App zeigt dann "Neue Version verfügbar".
// - Statische Dateien: Stale-while-revalidate (sofort aus dem Cache, im Hintergrund aktualisieren).
// - /api/* wird nicht angefasst - Offline-Daten verwaltet die App selbst (localStorage + Sync-Queue).
//
// Liste und Version werden beim Build eingesetzt (frontend/build/service-worker.ts):
// __BUILD_VERSION__ = Hash über alle Dateinamen (mit Content-Hash) -> jede Änderung erzeugt einen neuen Cache.

// Modul (export {} am Ende) -> `self` darf hier als ServiceWorkerGlobalScope deklariert werden.
declare const self: ServiceWorkerGlobalScope;
declare const __PRECACHE_MANIFEST__: string[];
declare const __BUILD_VERSION__: string;

const CACHE = `sprintlog-${__BUILD_VERSION__}`;
const APP_SHELL: string[] = __PRECACHE_MANIFEST__;

/** Bilder tragen ihren Content-Hash im Namen: unveränderte kommen aus dem Vorrat der alten Version statt noch einmal aus dem Netz. */
async function precache(): Promise<void> {
  const cache = await caches.open(CACHE);
  const missing: string[] = [];
  for (const url of APP_SHELL) {
    const known = /^\/assets\/.+\.webp$/.test(url) ? await caches.match(url) : undefined;
    if (known?.headers.get('content-type')?.startsWith('image/')) await cache.put(url, known);
    else missing.push(url);
  }
  await cache.addAll(missing);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
  // Kein skipWaiting() hier: die App fragt den Nutzer, bevor die neue Version übernommen wird.
});

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// Erinnerung angetippt: offenes Fenster nach vorn holen (oder die App öffnen) und das Ziel melden
self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data as { sl?: string; kind?: string; target?: string | null } | null;
  event.notification.close();
  if (data?.sl !== 'reminder') return;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = all[0] ?? await self.clients.openWindow('/');
    if (!client) return;
    if ('focus' in client) await (client as WindowClient).focus().catch(() => undefined);
    client.postMessage({ type: 'reminder', kind: data.kind, target: data.target ?? null });
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sprintlog-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * App-Shell zuerst: index.html dieser Version kommt aus dem Precache, damit Shell und gehashte Assets immer
 * zusammenpassen. Netzwerk nur, wenn (noch) nichts im Cache liegt - z. B. beim allerersten Aufruf.
 */
async function appShell(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  const cached = (await cache.match('/')) || (await cache.match('/index.html'));
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch {
    return Response.error();
  }
}

async function staleWhileRevalidate(request: Request, event: FetchEvent): Promise<Response> {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const update = fetch(request)
    .then((response) => {
      if (response.ok) void cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(update);
    return cached;
  }
  return (await update) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/swagger') || url.pathname === '/health') return;
  if (url.pathname.startsWith('/legal')) return; // öffentliche Seiten: nie die App-Shell, immer der aktuelle Stand vom Server

  if (request.mode === 'navigate') {
    event.respondWith(appShell(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, event));
});

export {};
