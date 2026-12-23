// Offline support: the app shell is cached on first visit.
// The other apps on this origin have their own caches: only touch those with our prefix.
const PREFIX = 'watch-fit-';
const CACHE = PREFIX + 'v6';
const SHELL = ['./', './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

/** The page loads its script and style before this worker is in control, and their names
 *  change with every build, so they are looked up in index.html. */
async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch('./index.html', { cache: 'reload' });
  if (!res.ok) throw new Error(`index.html: ${res.status}`);
  const html = await res.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map(m => m[1]);
  await cache.put('./index.html', res);
  await cache.addAll([...SHELL, ...assets]);
}

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // network first, so a new version arrives as soon as you're online
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  // hashed build assets: cache first. The page asks for them with an Origin header and precache()
  // without one, so a server that sends "Vary: Origin" would make the lookup miss.
  e.respondWith(caches.match(req, { ignoreVary: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
