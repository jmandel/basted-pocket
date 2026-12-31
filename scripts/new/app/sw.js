/* Pages come from the network when it answers within three seconds, and otherwise from the last visit.
   Everything in assets/ has its content in its name, so a saved copy is always right. */
const CACHE = 'pocket-1';
const keep = async (request, response) => { if (response.ok) await (await caches.open(CACHE)).put(request, response.clone()); return response; };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  await clients.claim();
  // Old scripts and lists are dropped once nothing has asked for them in a month.
  const cache = await caches.open(CACHE);
  for (const request of await cache.keys()) {
    const date = (await cache.match(request))?.headers.get('date');
    if (request.url.includes('/assets/') && date && Date.now() - Date.parse(date) > 30 * 864e5) await cache.delete(request);
  }
})()));
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  // Only this site, not the old one below it.
  const path = url.href.slice(registration.scope.length).split(/[?#]/)[0];
  if (/^(assets|img)\//.test(path)) {
    event.respondWith(caches.match(request).then(saved => saved ?? fetch(request).then(r => keep(request, r))));
  } else if (request.mode === 'navigate' && !path.includes('/')) {
    const page = new Request(url.origin + url.pathname);
    event.respondWith((async () => {
      const saved = await caches.match(page);
      const fresh = fetch(request).then(r => keep(page, r));
      if (!saved) return fresh;
      event.waitUntil(fresh.catch(() => {}));
      return Promise.race([fresh, new Promise(done => setTimeout(done, 3000, saved.clone()))]).catch(() => saved);
    })());
  }
});
