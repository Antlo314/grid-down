// Every roll in the game: dice you throw yourself, like Out Da Hood's dice.
//
// When it's your roll the dice float in a ring in the middle of the board (one die for the
// opening roll, two on a turn). Press and hold anywhere on the board and they follow your
// thumb; shake and they rattle; let go and they fly the way you swiped, bounce off the edges
// of the table (and off each other) and land. The numbers come from the game (the engine
// rolls them), so the throw starts the moment you let go and each die turns onto its number
// as it comes to rest.
// Everybody else's dice (a CPU, another player online) get tossed in from their name chip.
//
//   const r = createRoller(boardWrapEl, { sound })
//   r.present('YOUR ROLL', 2)  the dice wait in the ring; r.onThrow() fires when they're thrown
//   r.land([3, 4], ms)         your throw is in the air: land it on these. Returns ms until they rest
//   r.toss([3, 4], fromEl, ms) someone else's roll, tossed in from fromEl. Returns ms
//   r.stow(toEl)               shrink into toEl (a crew's chip, the dice readout) and hide
//   r.hide()                   gone (and no longer waiting for a press)
// land/toss also take a single number for a one-die roll. `ms` (optional) is how long the
// screen has for it; a shorter budget (fast CPU speed) makes the throw quicker.
//
// All decoration: the game never waits on it beyond the ms it returns.

import { reducedMotion } from './fx.js';

const PIPS = {
  1: [[12, 12]],
  2: [[7, 7], [17, 17]],
  3: [[7, 7], [12, 12], [17, 17]],
  4: [[7, 7], [17, 7], [7, 17], [17, 17]],
  5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
  6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]],
};
// The cube's turn that brings face n to the front (same faces as the dice in fx.js).
const FACE_TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
const faceSVG = (n) => `<svg viewBox="0 0 24 24">${PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.35"/>`).join('')}</svg>`;

const GRAVITY = 2600;   // px/s² pulling the dice back down to the table
const MIN_AIR = 520;    // your throw flies at least this long before it starts to settle
const SETTLE = 640;     // ms to roll onto the rolled number and stop
const TOSS_AIR = 430;   // someone else's dice fly this long before they settle
const HOLD_LIFT = 70;   // how high (px) the dice float while they wait / are held
const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// An angle equal to `to` (mod 360) at least half a turn further round from `from`, the way it spins.
const ahead = (from, to, dir) => {
  const turn = dir >= 0 ? 1 : -1;
  let x = to + 360 * Math.round((from - to) / 360);
  while ((x - from) * turn < 160) x += 360 * turn;
  return x;
};
const list = (n) => (Array.isArray(n) ? n : [n]);

export function createRoller(host, { sound = {} } = {}) {
  const layer = document.createElement('div');
  layer.className = 'rdie-layer';
  layer.setAttribute('aria-hidden', 'true');
  const cubeHTML = `<div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${faceSVG(n)}</div>`).join('')}</div>`;
  layer.innerHTML = `<i class="rdie-shadow"></i><i class="rdie-shadow"></i>
    <div class="rdie">${cubeHTML}</div><div class="rdie">${cubeHTML}</div>
    <div class="rdie-num"><span></span><b></b></div>`;
  const zone = document.createElement('div');
  zone.className = 'rdz';
  zone.hidden = true;
  zone.tabIndex = 0;
  zone.setAttribute('role', 'button');
  zone.setAttribute('aria-label', 'Roll: press and hold on the board, shake, then let go. Or press Enter.');
  zone.innerHTML = '<span class="rdz-ring"></span><span class="rdz-hint"><b>YOUR ROLL</b><small>HOLD · SHAKE · LET GO</small></span>';
  host.appendChild(layer);
  host.appendChild(zone);
  const numEl = layer.querySelector('.rdie-num');
  const ring = zone.querySelector('.rdz-ring');
  const shadows = [...layer.querySelectorAll('.rdie-shadow')];

  // One record per die: where it is, how it moves and spins, what it lands on.
  const D = [...layer.querySelectorAll('.rdie')].map((el, k) => ({
    k, el, cube: el.querySelector('.cube'), shadow: shadows[k],
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    rx: -20 + k * 40, ry: 30 - k * 50, rz: 0, wx: 0, wy: 0, wz: 0,
    scale: 1, opacity: 1, target: null, settle: null, x0: 0, y0: 0,
  }));

  // mode: off | present (waiting in the ring) | hand (held) | flight (thrown) | rest (landed)
  const st = { mode: 'off', own: false, count: 1, size: 64, hand: null, thrownAt: 0, settleMs: SETTLE, stow: null, lastT: 0, raf: 0 };
  let onThrow = null;
  const live = () => D.slice(0, st.count);

  const box = () => {
    const r = host.getBoundingClientRect();
    return { w: r.width || 300, h: r.height || 300, left: r.left, top: r.top };
  };
  // where the dice wait: just below the middle of the board, side by side
  const anchor = () => {
    const b = box();
    return { x: b.w / 2, y: b.h * 0.55 };
  };
  const slot = (d) => {
    const a = anchor();
    return { x: a.x + (d.k - (st.count - 1) / 2) * st.size * 1.9, y: a.y };
  };
  let sized = '';
  function sizeUp() {
    const b = box();
    const key = `${b.w}x${b.h}x${st.count}`;
    if (key === sized) return;
    sized = key;
    st.size = Math.round(clamp(Math.min(b.w, b.h) * (st.count > 1 ? 0.13 : 0.16), 46, 78));
    layer.style.setProperty('--ds', `${st.size}px`);
    const a = anchor();
    const rr = clamp(Math.min(b.w, b.h) * (st.count > 1 ? 0.5 : 0.42), 130, 260);
    ring.style.width = ring.style.height = `${rr}px`;
    ring.style.left = `${a.x}px`;
    ring.style.top = `${a.y}px`;
    zone.style.setProperty('--ring', `${rr}px`);
    zone.style.setProperty('--ax', `${a.x}px`);
    zone.style.setProperty('--ay', `${a.y}px`);
  }

  function draw() {
    const s = st.size;
    D.forEach((d, k) => {
      const on = k < st.count;
      d.el.style.display = on ? '' : 'none';
      d.shadow.style.display = on ? '' : 'none';
      if (!on) return;
      const lift = d.z;
      const sc = d.scale * (1 + lift / 520);
      d.el.style.transform = `translate(${d.x - s / 2}px, ${d.y - s / 2 - lift * 0.2}px) scale(${sc})`;
      d.el.style.opacity = d.opacity;
      d.cube.style.transform = `rotateX(-22deg) rotateY(16deg) rotateZ(${d.rz}deg) rotateX(${d.rx}deg) rotateY(${d.ry}deg)`;
      const kk = clamp(1 - lift / 260, 0.3, 1);
      d.shadow.style.transform = `translate(${d.x - s / 2}px, ${d.y + s * 0.34}px) scale(${(0.7 + 0.3 * kk) * d.scale})`;
      d.shadow.style.opacity = (0.75 * kk * d.opacity).toFixed(3);
    });
  }

  function loop(t) {
    st.raf = 0;
    if (st.mode === 'off') return;
    const dt = Math.min(0.05, Math.max(0.001, (t - (st.lastT || t)) / 1000));
    st.lastT = t;
    step(dt, t / 1000);
    draw();
    if (st.mode !== 'off' && !(st.mode === 'rest' && !st.stow)) st.raf = requestAnimationFrame(loop);
  }
  const kick = () => {
    if (!st.raf) {
      st.lastT = performance.now();
      st.raf = requestAnimationFrame(loop);
    }
  };

  function step(dt, time) {
    if (st.mode === 'present' || st.mode === 'hand') {
      sizeUp(); // the board can still be settling into its size (or the phone turned)
      const h = st.hand;
      if (h) h.energy *= 0.25 ** dt;
      const energy = h ? h.energy : 0;
      live().forEach((d) => {
        const p = slot(d);
        let tx = p.x;
        let ty = p.y;
        if (h) {
          // held in one hand: pulled together a little, knocking about as you shake
          tx += h.ox - (d.k - (st.count - 1) / 2) * st.size * 0.35 + Math.sin(time * 31 + d.k * 1.9) * 5 * energy;
          ty += h.oy + Math.cos(time * 27 + d.k * 2.3) * 4 * energy;
        }
        const follow = Math.min(1, dt * (h ? 22 - d.k * 4 : 6));
        d.x += (tx - d.x) * follow;
        d.y += (ty - d.y) * follow;
        const tz = h ? HOLD_LIFT + 18 + Math.abs(Math.sin(time * 22 + d.k)) * 14 * energy : HOLD_LIFT + Math.sin(time * 2.2 + d.k * 1.3) * 6;
        d.z += (tz - d.z) * Math.min(1, dt * 8);
        d.scale += ((h ? 1.32 : 1.18) - d.scale) * Math.min(1, dt * 10);
        d.opacity = Math.min(1, d.opacity + dt * 5);
        const spin = h ? 1 : 0.22;
        d.rx += (90 + 900 * energy) * dt * spin * (d.k ? -1 : 1);
        d.ry += (70 + 640 * energy) * dt * spin;
        d.rz += 420 * energy * dt * (d.k ? -1 : 1);
      });
      return;
    }
    if (st.mode === 'flight') {
      let done = 0;
      live().forEach((d) => { if (flyDie(d, dt)) done++; });
      if (st.count > 1) knock(D[0], D[1]);
      if (done === st.count) {
        st.mode = 'rest';
        if (sound.clack) sound.clack(0.25);
        showNum();
      }
      return;
    }
    if (st.mode === 'rest' && st.stow) {
      const w = st.stow;
      const p = clamp((performance.now() - w.t0) / w.ms, 0, 1);
      const e = easeOut(p);
      live().forEach((d) => {
        d.x = d.x0 + (w.x1 + (d.k - (st.count - 1) / 2) * 14 - d.x0) * e;
        d.y = d.y0 + (w.y1 - d.y0) * e;
        d.z = Math.sin(p * Math.PI) * 40;
        d.scale = 1 - 0.7 * e;
        d.opacity = 1 - p * p;
      });
      if (p >= 1) finishHide();
    }
  }

  // One die in the air or rolling along the table. True once it has come to rest.
  function flyDie(d, dt) {
    if (d.done) return true;
    const b = box();
    const half = st.size / 2;
    const now = performance.now();
    const settling = d.settle && now >= d.settle.at;
    // fly, fall, bounce
    d.vz -= GRAVITY * dt;
    d.z += d.vz * dt;
    if (d.z <= 0) {
      d.z = 0;
      if (d.vz < -140) {
        const hit = clamp(-d.vz / 1100, 0.1, 1);
        d.vz = -d.vz * 0.42;
        d.vx *= 0.74;
        d.vy *= 0.74;
        d.wx *= 0.72;
        d.wy *= 0.72;
        if (sound.clack) sound.clack(hit);
      } else d.vz = 0;
    }
    // rolling along the table slows it down
    const drag = d.z === 0 ? 0.16 : 0.85;
    d.vx *= drag ** dt;
    d.vy *= drag ** dt;
    if (settling) {
      const p = clamp((now - d.settle.at) / st.settleMs, 0, 1);
      d.vx *= (0.05 * (1 - p)) ** dt;
      d.vy *= (0.05 * (1 - p)) ** dt;
    }
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    // the edges of the table
    const minX = half + 4;
    const maxX = b.w - half - 4;
    const minY = half + 8;
    const maxY = b.h - half - 10;
    const wall = (speed) => { if (sound.clack && Math.abs(speed) > 160) sound.clack(clamp(Math.abs(speed) / 1600, 0.1, 0.8)); };
    if (d.x < minX) { d.x = minX; wall(d.vx); d.vx = Math.abs(d.vx) * 0.6; }
    if (d.x > maxX) { d.x = maxX; wall(d.vx); d.vx = -Math.abs(d.vx) * 0.6; }
    if (d.y < minY) { d.y = minY; wall(d.vy); d.vy = Math.abs(d.vy) * 0.6; }
    if (d.y > maxY) { d.y = maxY; wall(d.vy); d.vy = -Math.abs(d.vy) * 0.6; }
    d.scale += (1 - d.scale) * Math.min(1, dt * 4);
    if (!settling) {
      // tumbling free
      d.wx *= (d.z === 0 ? 0.35 : 0.9) ** dt;
      d.wy *= (d.z === 0 ? 0.35 : 0.9) ** dt;
      d.rx += d.wx * dt;
      d.ry += d.wy * dt;
      d.rz += d.wz * dt;
      // no answer yet and nearly stopped: keep it lively until the numbers come back
      if (!d.target && Math.hypot(d.vx, d.vy) < 120 && d.z === 0) {
        d.rx += 260 * dt;
        d.ry += 180 * dt;
      }
      return false;
    }
    // turning onto its number, from wherever the spin has got to
    const s = d.settle;
    if (!s.started) {
      const [tx, ty] = FACE_TURN[d.target] || [0, 0];
      Object.assign(s, { started: true, rx0: d.rx, ry0: d.ry, rz0: d.rz, rx1: ahead(d.rx, tx, d.wx || 1), ry1: ahead(d.ry, ty, d.wy || 1) });
    }
    const p = clamp((now - s.at) / st.settleMs, 0, 1);
    const e = easeOut(p);
    d.rx = s.rx0 + (s.rx1 - s.rx0) * e;
    d.ry = s.ry0 + (s.ry1 - s.ry0) * e;
    d.rz = s.rz0 + (s.rz1 - s.rz0) * e;
    if (p >= 1) {
      d.z = 0;
      d.vx = d.vy = d.vz = 0;
      d.rx = s.rx1;
      d.ry = s.ry1;
      d.rz = s.rz1;
      d.settle = null;
      d.done = true;
    }
    return d.done;
  }

  // Two dice that run into each other bounce apart (same weight: they swap speed along the hit).
  function knock(a, b) {
    if (Math.abs(a.z - b.z) > st.size * 0.8) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.01;
    const min = st.size * 0.92;
    if (dist >= min) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const push = (min - dist) / 2;
    const free = (d) => !d.done && !(d.settle && d.settle.started);
    if (free(a)) { a.x -= nx * push; a.y -= ny * push; }
    if (free(b)) { b.x += nx * push; b.y += ny * push; }
    const va = a.vx * nx + a.vy * ny;
    const vb = b.vx * nx + b.vy * ny;
    if (va - vb <= 0) return; // already moving apart
    if (free(a)) { a.vx += (vb - va) * nx * 0.9; a.vy += (vb - va) * ny * 0.9; }
    if (free(b)) { b.vx += (va - vb) * nx * 0.9; b.vy += (va - vb) * ny * 0.9; }
    if (sound.clack && va - vb > 120) sound.clack(clamp((va - vb) / 1400, 0.1, 0.7));
  }

  // Land on the rolled numbers: each die keeps tumbling until `at`, then turns a little further
  // round in the direction it spins, onto its face.
  function settleOn(nums, at) {
    live().forEach((d, k) => {
      d.target = nums[k] || nums[0];
      d.settle = { at: at + k * 70, started: false, rz1: (Math.random() - 0.5) * 24 };
    });
  }
  const targets = () => live().map((d) => d.target);

  // "You rolled 7" under the dice (over them, if they came to rest near the bottom edge)
  function showNum() {
    const b = box();
    const ds = live();
    const x = ds.reduce((a, d) => a + d.x, 0) / ds.length;
    const y = Math.max(...ds.map((d) => d.y));
    const top = Math.min(...ds.map((d) => d.y));
    const below = y + st.size * 0.62;
    numEl.classList.add('on');
    numEl.style.left = `${clamp(x, 70, b.w - 70)}px`;
    numEl.style.top = `${below + 64 > b.h ? top - st.size * 0.7 - 62 : below}px`;
  }

  function startThrow(vx, vy, own) {
    st.mode = 'flight';
    st.own = own;
    st.thrownAt = performance.now();
    st.settleMs = SETTLE;
    live().forEach((d) => {
      // each die leaves the hand a little differently
      const turn = st.count > 1 ? (d.k ? 0.16 : -0.16) + (Math.random() - 0.5) * 0.12 : 0;
      const k = 0.9 + Math.random() * 0.2;
      d.vx = (vx * Math.cos(turn) - vy * Math.sin(turn)) * k;
      d.vy = (vx * Math.sin(turn) + vy * Math.cos(turn)) * k;
      const speed = Math.hypot(d.vx, d.vy);
      d.vz = 380 + speed * 0.32 + d.k * 60;
      const roll = (Math.random() < 0.5 ? -1 : 1);
      d.wx = (d.vy >= 0 ? 1 : -1) * (700 + speed * 0.9) * (0.8 + Math.random() * 0.4);
      d.wy = roll * (420 + speed * 0.6) * (0.8 + Math.random() * 0.4);
      d.wz = (Math.random() - 0.5) * 300;
      d.target = null;
      d.settle = null;
      d.done = false;
    });
    numEl.classList.remove('on');
    kick();
  }

  // ---- your roll: press anywhere on the board, shake, let go
  let holding = false;
  function swipe() {
    const h = st.hand;
    const t = performance.now();
    const recent = h ? h.samples.filter((s) => t - s.t < 300) : [];
    if (!recent.length) return { x: 0, y: 0 };
    const avg = recent.reduce((a, s) => ({ x: a.x + s.vx / recent.length, y: a.y + s.vy / recent.length }), { x: 0, y: 0 });
    const peak = recent.reduce((a, s) => (Math.hypot(s.vx, s.vy) > Math.hypot(a.x, a.y) ? { x: s.vx, y: s.vy } : a), { x: 0, y: 0 });
    const al = Math.hypot(avg.x, avg.y);
    if (!al) return peak;
    const len = al * 0.4 + Math.hypot(peak.x, peak.y) * 0.6;
    return { x: (avg.x / al) * len, y: (avg.y / al) * len };
  }
  function letGo() {
    const h = st.hand;
    st.hand = null;
    zone.classList.remove('holding');
    zone.hidden = true;
    if (sound.shakeStop) sound.shakeStop();
    const sw = swipe();
    const sp = Math.hypot(sw.x, sw.y);
    let vx;
    let vy;
    if (sp > 220) {
      const k = clamp(sp * 0.6, 520, 1700) / sp;
      vx = sw.x * k;
      vy = sw.y * k;
    } else {
      // a tap or a still hand still throws them: up the table, a little to either side
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
      const v = 560 + Math.random() * 220 + (h ? h.energy * 260 : 0);
      vx = Math.cos(ang) * v;
      vy = Math.sin(ang) * v;
    }
    startThrow(vx, vy, true);
    if (sound.dice) sound.dice();
    if (onThrow) onThrow();
  }
  const down = (e) => {
    if (holding || st.mode !== 'present' || (e.button !== undefined && e.button > 0)) return;
    e.preventDefault();
    holding = true;
    try { zone.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    zone.classList.add('holding');
    st.mode = 'hand';
    st.hand = { ox: 0, oy: 0, lx: e.clientX, ly: e.clientY, lt: performance.now(), samples: [], energy: 0.5 };
    if (sound.shakeStart) sound.shakeStart();
    kick();
  };
  const move = (e) => {
    const h = st.hand;
    if (!holding || !h) return;
    const t = performance.now();
    const dx = e.clientX - h.lx;
    const dy = e.clientY - h.ly;
    const dt = Math.max(8, t - h.lt);
    h.lx = e.clientX;
    h.ly = e.clientY;
    h.lt = t;
    const b = box();
    const lim = Math.min(b.w, b.h) * 0.34;
    h.ox = clamp(h.ox + dx, -lim, lim);
    h.oy = clamp(h.oy + dy, -lim, lim);
    h.samples.push({ t, vx: (dx * 1000) / dt, vy: (dy * 1000) / dt });
    while (h.samples.length && t - h.samples[0].t > 300) h.samples.shift();
    h.energy = Math.min(2.2, h.energy + Math.hypot(dx, dy) * 0.012);
    if (sound.shakeMove && t - (h.rattle || 0) > 85) { h.rattle = t; sound.shakeMove(Math.hypot(dx, dy)); }
  };
  const up = () => {
    if (!holding) return;
    holding = false;
    if (st.mode === 'hand') letGo();
  };
  const key = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && st.mode === 'present' && !holding) {
      e.preventDefault();
      st.hand = { ox: 0, oy: 0, samples: [], energy: 1 };
      letGo();
    }
  };
  zone.addEventListener('pointerdown', down);
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  zone.addEventListener('keydown', key);
  zone.addEventListener('contextmenu', (e) => e.preventDefault());

  function finishHide() {
    st.mode = 'off';
    st.stow = null;
    st.hand = null;
    D.forEach((d) => { d.settle = null; });
    layer.classList.remove('on');
    numEl.classList.remove('on');
    zone.hidden = true;
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
  }

  function show(count) {
    st.count = count > 1 ? 2 : 1;
    sizeUp();
    layer.classList.add('on');
  }

  // Straight onto the numbers, no tumbling (reduced motion).
  function placeStill(nums, a) {
    live().forEach((d, k) => {
      const p = a ? slot(d) : d;
      d.x = p.x; d.y = p.y; d.z = 0; d.scale = 1; d.opacity = 1;
      d.target = nums[k] || nums[0];
      [d.rx, d.ry] = FACE_TURN[d.target];
      d.rz = 0;
      d.done = true;
    });
    st.mode = 'rest';
    draw();
    showNum();
  }

  return {
    get mode() { return st.mode; },
    get thrown() { return st.mode === 'flight' && st.own && !D[0].target; },
    set onThrow(fn) { onThrow = fn; },

    present(label = 'YOUR ROLL', count = 1) {
      zone.querySelector('b').textContent = label;
      if ((st.mode === 'present' || st.mode === 'hand') && st.count === (count > 1 ? 2 : 1)) { zone.hidden = false; return; }
      // your own throw waiting on its numbers keeps the dice; anything else still moving (a
      // toss the screen never got to finish, say in a background tab) makes way
      if (st.mode === 'flight' && st.own && !D[0].target) return;
      show(count);
      st.mode = 'present';
      st.own = true;
      st.stow = null;
      live().forEach((d) => {
        const p = slot(d);
        d.x = p.x;
        d.y = p.y + 40;
        d.z = 0;
        d.scale = 0.6;
        d.opacity = 0;
        d.done = false;
        d.target = null;
      });
      numEl.classList.remove('on');
      zone.hidden = false;
      if (reducedMotion()) {
        live().forEach((d) => { const p = slot(d); d.x = p.x; d.y = p.y; d.z = HOLD_LIFT; d.scale = 1.18; d.opacity = 1; });
        draw();
        return;
      }
      kick();
    },

    // Your throw is in the air: land it on these numbers. Returns ms until the dice rest.
    land(n, ms = 0) {
      const nums = list(n);
      if (st.mode !== 'flight') return this.toss(nums, null, ms);
      if (reducedMotion()) { placeStill(nums, false); return 200; }
      const now = performance.now();
      if (ms) st.settleMs = clamp(ms * 0.45, 240, SETTLE);
      const air = ms ? clamp(ms - st.settleMs - 80, 120, MIN_AIR) : MIN_AIR;
      const at = Math.max(now, st.thrownAt + air);
      settleOn(nums, at);
      return Math.round(at + st.settleMs + (st.count - 1) * 70 - now);
    },

    // Somebody else's roll: tossed in from their chip (or the top of the table).
    toss(n, from, ms = 0) {
      const nums = list(n);
      // the roll happened without a throw (a turn timer ran out, say): drop whatever was waiting
      if (holding) { holding = false; if (sound.shakeStop) sound.shakeStop(); }
      st.hand = null;
      zone.classList.remove('holding');
      zone.hidden = true;
      show(nums.length);
      const a = anchor();
      const b = box();
      let fx = a.x + (Math.random() - 0.5) * b.w * 0.3;
      let fy = st.size;
      const r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : null;
      if (r && r.width) {
        fx = clamp(r.left + r.width / 2 - b.left, st.size, b.w - st.size);
        fy = clamp(r.top + r.height / 2 - b.top, st.size * 0.6, b.h * 0.3);
      }
      st.stow = null;
      live().forEach((d) => {
        d.x = fx + (d.k - (st.count - 1) / 2) * st.size * 0.8;
        d.y = fy;
        d.z = 60;
        d.scale = 0.8;
        d.opacity = 1;
      });
      if (reducedMotion()) { placeStill(nums, true); return 300; }
      const tx = a.x + (Math.random() - 0.5) * b.w * 0.25;
      const ty = a.y + (Math.random() - 0.3) * b.h * 0.12;
      const dist = Math.hypot(tx - fx, ty - fy) || 1;
      const sp = clamp(dist * 1.7, 520, 1300);
      startThrow(((tx - fx) / dist) * sp, ((ty - fy) / dist) * sp, false);
      if (sound.dice) sound.dice();
      if (ms) st.settleMs = clamp(ms * 0.45, 240, SETTLE);
      const air = ms ? clamp(ms - st.settleMs - 80, 120, TOSS_AIR) : TOSS_AIR;
      settleOn(nums, performance.now() + air);
      return Math.round(air + st.settleMs + (st.count - 1) * 70);
    },

    label(text) {
      numEl.querySelector('span').textContent = text || '';
      const t = targets();
      numEl.querySelector('b').textContent = t[0] ? t.reduce((x, y) => x + y, 0) : '';
      numEl.classList.toggle('seven', st.count > 1 && t.reduce((x, y) => x + y, 0) === 7);
    },

    // Shrink into a crew's chip (or the dice readout) and go.
    stow(to, ms = 420) {
      // only dice that have landed (a new roll may already be waiting in the ring)
      if (st.mode !== 'rest' || st.stow) return;
      if (reducedMotion()) { finishHide(); return; }
      const b = box();
      const r = to && to.getBoundingClientRect ? to.getBoundingClientRect() : null;
      const ds = live();
      const cx = ds.reduce((x, d) => x + d.x, 0) / ds.length;
      const x1 = r && r.width ? r.left + r.width / 2 - b.left : cx;
      const y1 = r && r.width ? r.top + r.height / 2 - b.top : -st.size;
      ds.forEach((d) => { d.x0 = d.x; d.y0 = d.y; });
      numEl.classList.remove('on');
      st.stow = { t0: performance.now(), ms, x1, y1 };
      kick();
    },

    hide() {
      if (holding) { holding = false; if (sound.shakeStop) sound.shakeStop(); }
      finishHide();
    },

    // the board changed size (rotate the phone): the ring follows
    resize() { if (st.mode !== 'off') sizeUp(); },
  };
}
