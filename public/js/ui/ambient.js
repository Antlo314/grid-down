// Embers and ash drifting up through the dark: over the home screen's key art and over the city.
//   ambient(host, { count, before })   adds one canvas to `host` (a positioned element), in front
//   of `before` if given, and starts it
// It stops by itself once the canvas leaves the page, so screens that redraw need no clean-up.
// Nothing is drawn for people who asked for reduced motion or data saving, and the loop
// sleeps while the tab is hidden.

const quiet = () => {
  try {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    return !!(navigator.connection && navigator.connection.saveData);
  } catch { return false; }
};

// One soft dot, drawn once and stamped for every particle (far cheaper than a gradient each).
function sprite(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  for (const [at, col] of stops) gr.addColorStop(at, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  return c;
}
let EMBER = null;
let ASH = null;
const TINTS = new Map();
function tinted(color) {
  if (!TINTS.has(color)) TINTS.set(color, sprite([[0, 'rgba(255,255,255,1)'], [0.25, color], [1, 'rgba(0,0,0,0)']]));
  return TINTS.get(color);
}
const BURST = Symbol('burst');

// A puff of sparks from a point on screen (viewport px), on the ember canvas inside `host`.
// Does nothing when there is no canvas (reduced motion, data saver).
export function sparks(host, x, y, { color = '#ffb020', n = 18, power = 1 } = {}) {
  const c = host && host.querySelector(':scope > canvas.amb');
  if (c && c[BURST]) c[BURST](x, y, color, n, power);
}

export function ambient(host, { count = 24, before = null } = {}) {
  if (!host || quiet()) return;
  if (host.querySelector(':scope > canvas.amb')) return;
  const c = document.createElement('canvas');
  c.className = 'amb';
  c.setAttribute('aria-hidden', 'true');
  host.insertBefore(c, before && before.parentNode === host ? before : null);
  const g = c.getContext('2d');
  if (!g) { c.remove(); return; }
  EMBER = EMBER || sprite([[0, 'rgba(255,244,214,1)'], [0.22, 'rgba(255,190,90,.95)'], [0.5, 'rgba(255,140,40,.35)'], [1, 'rgba(255,120,30,0)']]);
  ASH = ASH || sprite([[0, 'rgba(214,224,240,.9)'], [0.4, 'rgba(190,204,226,.35)'], [1, 'rgba(190,204,226,0)']]);

  let w = 0;
  let h = 0;
  let dpr = 1;
  let last = 0;
  const parts = [];
  const spawn = (p, anywhere) => {
    p.hot = Math.random() < 0.7;
    p.x = Math.random() * w;
    p.y = anywhere ? Math.random() * h : h + 10;
    p.r = p.hot ? 1.6 + Math.random() * 2.8 : 1.2 + Math.random() * 2.2;
    p.vy = -(p.hot ? 9 + Math.random() * 24 : 4 + Math.random() * 9);
    p.vx = (Math.random() - 0.5) * 8;
    p.sway = 5 + Math.random() * 14;
    p.ph = Math.random() * 6.283;
    p.sp = 0.4 + Math.random() * 0.9;
    p.life = anywhere ? Math.random() * 4 : 0;
    p.ttl = 6 + Math.random() * 9;
    p.a = p.hot ? 0.3 + Math.random() * 0.55 : 0.1 + Math.random() * 0.16;
  };
  const size = () => {
    // the stylesheet decides how much of the host the canvas covers
    if (!c.clientWidth || !c.clientHeight) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = c.clientWidth;
    h = c.clientHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    // a wider screen gets a few more, a small one fewer
    const want = Math.max(8, Math.round(count * Math.min(1.6, Math.max(0.6, (w * h) / 230000))));
    while (parts.length < want) { const p = {}; spawn(p, true); parts.push(p); }
    parts.length = want;
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
  if (ro) ro.observe(c);
  size();

  const bursts = [];
  c[BURST] = (px, py, color, n, power) => {
    const r = c.getBoundingClientRect();
    const img = tinted(color);
    for (let k = 0; k < n && bursts.length < 160; k++) {
      const a = Math.random() * 6.283;
      const v = (50 + Math.random() * 150) * power;
      bursts.push({ x: px - r.left, y: py - r.top, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * power, r: 1.4 + Math.random() * 2.6, life: 0, ttl: 0.45 + Math.random() * 0.7, img: Math.random() < 0.3 ? EMBER : img });
    }
  };

  const frame = (t) => {
    if (!c.isConnected) { if (ro) ro.disconnect(); return; }
    requestAnimationFrame(frame);
    // about 30 a second is plenty for a slow drift; sparks get every frame
    if ((t - last < 33 && !bursts.length) || !w) return;
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    if (c.offsetParent === null && getComputedStyle(c).position !== 'fixed') return; // hidden right now
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    for (const p of parts) {
      p.life += dt;
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(p.ph + p.life * p.sp) * p.sway) * dt;
      if (p.life > p.ttl || p.y < -12 || p.x < -12 || p.x > w + 12) { spawn(p, false); continue; }
      const fade = Math.min(1, p.life / 1.4) * Math.min(1, (p.ttl - p.life) / 1.8);
      const flick = p.hot ? 0.72 + 0.28 * Math.sin(p.life * 7 + p.ph) : 1;
      g.globalAlpha = Math.max(0, p.a * fade * flick);
      const d = p.r * 2;
      g.drawImage(p.hot ? EMBER : ASH, p.x - p.r, p.y - p.r, d, d);
    }
    for (let k = bursts.length - 1; k >= 0; k--) {
      const p = bursts[k];
      p.life += dt;
      if (p.life >= p.ttl) { bursts.splice(k, 1); continue; }
      p.vy += 260 * dt;
      p.vx *= 1 - 1.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.globalAlpha = Math.max(0, 1 - p.life / p.ttl) ** 1.5;
      const d = p.r * 2 * (1 - 0.4 * (p.life / p.ttl));
      g.drawImage(p.img, p.x - d / 2, p.y - d / 2, d, d);
    }
    g.globalAlpha = 1;
  };
  requestAnimationFrame(frame);
}

// The win: a few seconds of sparks going up over the whole screen, then the canvas removes itself.
export function celebrate(colors = ['#ffb020', '#ffe7a8', '#ffffff']) {
  if (quiet() || document.querySelector('canvas.amb-win')) return;
  const c = document.createElement('canvas');
  c.className = 'amb-win';
  c.setAttribute('aria-hidden', 'true');
  document.body.appendChild(c);
  const g = c.getContext('2d');
  if (!g) { c.remove(); return; }
  EMBER = EMBER || sprite([[0, 'rgba(255,244,214,1)'], [0.22, 'rgba(255,190,90,.95)'], [0.5, 'rgba(255,140,40,.35)'], [1, 'rgba(255,120,30,0)']]);
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const w = window.innerWidth;
  const h = window.innerHeight;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const parts = [];
  const pop = (x, y) => {
    const img = tinted(colors[Math.floor(Math.random() * colors.length)]);
    const n = 26 + Math.floor(Math.random() * 14);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283;
      const v = 70 + Math.random() * 210;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, r: 1.6 + Math.random() * 3, life: 0, ttl: 0.7 + Math.random() * 0.9, img: Math.random() < 0.25 ? EMBER : img });
    }
  };
  const t0 = performance.now();
  let last = t0;
  let next = 0;
  let shots = 0;
  const frame = (t) => {
    if (!c.isConnected) return;
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (shots < 9 && t - t0 >= next) {
      pop(w * (0.14 + Math.random() * 0.72), h * (0.1 + Math.random() * 0.34));
      shots++;
      next += 190 + Math.random() * 230;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      p.life += dt;
      if (p.life >= p.ttl) { parts.splice(k, 1); continue; }
      p.vy += 150 * dt;
      p.vx *= 1 - 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.globalAlpha = Math.max(0, 1 - p.life / p.ttl) ** 1.4;
      const d = p.r * 2;
      g.drawImage(p.img, p.x - p.r, p.y - p.r, d, d);
    }
    g.globalAlpha = 1;
    if ((shots >= 9 && !parts.length) || t - t0 > 7000) { c.remove(); return; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
