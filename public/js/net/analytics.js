// Anonymous usage counting for the admin dashboard. A random id the browser makes for itself
// (kept in localStorage as gd.vid) is the only thing that identifies a visitor: no names, no
// addresses. Events go to this game's server (POST /api/event). Nothing here can break the game:
// every call is fire-and-forget and swallows errors.
//
// Not counted: pages opened with ?shots (test mode), automated browsers (unless ?track=1), and any
// browser that has signed in to Admin (so the owner's own visits don't pad the numbers).

const KEY = 'gd.vid';
const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }

export function trackingOn() {
  if (typeof window === 'undefined' || /^file:/.test(location.protocol)) return false;
  if (params.has('shots') || params.get('track') === '0') return false;
  if (lsGet('gd.notrack') === '1') return false;
  if (navigator.webdriver && params.get('track') !== '1') return false;
  return true;
}

function makeId() {
  const a = new Uint8Array(15);
  (window.crypto || window.msCrypto).getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The visitor id, or null when counting is off for this browser.
export function visitorId() {
  if (!trackingOn()) return null;
  let v = lsGet(KEY);
  if (!v || !/^[A-Za-z0-9_-]{8,40}$/.test(v)) { try { v = makeId(); } catch { return null; } lsSet(KEY, v); }
  return v;
}

export function optOutHere() { lsSet('gd.notrack', '1'); }

function endpoint() {
  const base = (window.GD_SERVER || '').trim().replace(/\/+$/, '');
  return `${base}/api/event`;
}

export function track(k, d = {}) {
  try {
    const vid = visitorId();
    if (!vid) return;
    const body = JSON.stringify({ k, vid, d });
    // text/plain keeps this a "simple" request, so no CORS preflight against the game server
    if (navigator.sendBeacon && navigator.sendBeacon(endpoint(), new Blob([body], { type: 'text/plain' }))) return;
    fetch(endpoint(), { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, mode: 'cors' }).catch(() => {});
  } catch { /* never in the way */ }
}

let started = false;
// Once per page load: the visit, an invite open, and the quiet taps on links.
export function startTracking({ invite = '', thanks = false } = {}) {
  if (started || !trackingOn()) return;
  started = true;
  const ref = document.referrer && new URL(document.referrer, location.href).origin !== location.origin ? document.referrer : '';
  track('visit', {
    w: Math.round(window.innerWidth || 0),
    ref,
    src: params.get('src') || params.get('ref') || '',
    tz: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '',
    lang: navigator.language || '',
    invite: !!invite,
    thanks: !!thanks,
    pwa: !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches),
  });
  if (invite) track('invite_open', { room: invite });
  if (thanks) track('thanks_return');
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (!a) return;
    const from = e.target.closest('.sheet') ? 'gameover' : 'menu';
    if (a.hasAttribute('data-donate')) track('donate_click', { from });
    else if (a.hasAttribute('data-pdf')) track('pdf_open', { from });
    else if (a.classList.contains('built')) track('lumen_click', { from });
  }, true);
  // "players on the site right now": a light ping while the page is showing
  setInterval(() => { if (document.visibilityState === 'visible') track('ping'); }, 45_000);
}
