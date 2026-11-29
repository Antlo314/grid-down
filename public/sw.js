// Grid Down's service worker: it's what lets the game install as an app (main.js registers it
// for the admin only, for now). It always asks the network first, so a new version shows up
// right away. The saved copy of the page is only used when there's no signal.
const CACHE = 'gd-shell-v1';
const SHELL = /\.(html|js|css|json|webmanifest)$/i;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || /\/(api|ws)\//.test(url.pathname)) return;
  const keep = req.mode === 'navigate' || SHELL.test(url.pathname);
  if (!keep) return; // pictures, sounds and videos go straight to the network as usual
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Response.error())),
  );
});
