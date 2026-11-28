// The opening roll: one die you throw yourself, like Out Da Hood's dice.
//
// When it's your roll the die floats in a ring in the middle of the board. Press and hold
// anywhere on the board and it follows your thumb; shake it and it rattles; let go and it
// flies the way you swiped, bounces off the edges of the table and lands. The number it
// lands on comes from the game (the engine rolls it), so the throw starts the moment you
// let go and the die turns onto that number as it comes to rest.
// Everybody else's die (a CPU, another player online) gets tossed in from their name chip.
//
//   const r = createRoller(boardWrapEl, { sound })
//   r.present('YOUR ROLL')     the die waits in the ring; r.onThrow() fires when it's thrown
//   r.land(n)                  your throw is in the air: land it on n. Returns ms until it rests
//   r.toss(n, fromEl)          someone else's roll, tossed in from fromEl. Returns ms
//   r.stow(toEl)               shrink it into a crew's chip and hide it
//   r.hide()                   gone (and no longer waiting for a press)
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

const GRAVITY = 2600;   // px/s² pulling the die back down to the table
const MIN_AIR = 520;    // your throw flies at least this long before it starts to settle
const SETTLE = 640;     // ms to roll onto the rolled number and stop
const HOLD_LIFT = 70;   // how high (px) the die floats while it waits / is held
const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// An angle equal to `to` (mod 360) at least half a turn further round from `from`, the way it spins.
const ahead = (from, to, dir) => {
  const turn = dir >= 0 ? 1 : -1;
  let x = to + 360 * Math.round((from - to) / 360);
  while ((x - from) * turn < 160) x += 360 * turn;
  return x;
};

export function createRoller(host, { sound = {} } = {}) {
  const layer = document.createElement('div');
  layer.className = 'rdie-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = `<i class="rdie-shadow"></i>
    <div class="rdie"><div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${faceSVG(n)}</div>`).join('')}</div></div>
    <div class="rdie-num"><span></span><b></b></div>`;
  const zone = document.createElement('div');
  zone.className = 'rdz';
  zone.hidden = true;
  zone.tabIndex = 0;
  zone.setAttribute('role', 'button');
  zone.setAttribute('aria-label', 'Roll your die: press and hold on the board, shake, then let go. Or press Enter.');
  zone.innerHTML = '<span class="rdz-ring"></span><span class="rdz-hint"><b>YOUR ROLL</b><small>HOLD · SHAKE · LET GO</small></span>';
  host.appendChild(layer);
  host.appendChild(zone);
  const dieEl = layer.querySelector('.rdie');
  const cube = layer.querySelector('.cube');
  const shadow = layer.querySelector('.rdie-shadow');
  const numEl = layer.querySelector('.rdie-num');
  const ring = zone.querySelector('.rdz-ring');

  // mode: off | present (waiting in the ring) | hand (held) | flight (thrown) | rest (landed)
  const st = {
    mode: 'off', own: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    rx: -20, ry: 30, rz: 0, wx: 0, wy: 0, wz: 0,
    size: 64, scale: 1, opacity: 1,
    hand: null, target: null, settle: null, thrownAt: 0, lastT: 0, raf: 0,
  };
  let onThrow = null;

  const box = () => {
    const r = host.getBoundingClientRect();
    return { w: r.width || 300, h: r.height || 300, left: r.left, top: r.top };
  };
  // where the die waits: just below the middle of the board, like a low roll
  const anchor = () => {
    const b = box();
    return { x: b.w / 2, y: b.h * 0.55 };
  };
  let sized = '';
  function sizeUp() {
    const b = box();
    const key = `${b.w}x${b.h}`;
    if (key === sized) return;
    sized = key;
    st.size = Math.round(clamp(Math.min(b.w, b.h) * 0.16, 52, 78));
    layer.style.setProperty('--ds', `${st.size}px`);
    const a = anchor();
    const rr = clamp(Math.min(b.w, b.h) * 0.42, 130, 230);
    ring.style.width = ring.style.height = `${rr}px`;
    ring.style.left = `${a.x}px`;
    ring.style.top = `${a.y}px`;
    zone.style.setProperty('--ring', `${rr}px`);
    zone.style.setProperty('--ax', `${a.x}px`);
    zone.style.setProperty('--ay', `${a.y}px`);
  }

  function draw() {
    const s = st.size;
    const lift = st.z;
    const sc = st.scale * (1 + lift / 520);
    dieEl.style.transform = `translate(${st.x - s / 2}px, ${st.y - s / 2 - lift * 0.2}px) scale(${sc})`;
    dieEl.style.opacity = st.opacity;
    cube.style.transform = `rotateX(-22deg) rotateY(16deg) rotateZ(${st.rz}deg) rotateX(${st.rx}deg) rotateY(${st.ry}deg)`;
    const k = clamp(1 - lift / 260, 0.3, 1);
    shadow.style.transform = `translate(${st.x - s / 2}px, ${st.y + s * 0.34}px) scale(${(0.7 + 0.3 * k) * st.scale})`;
    shadow.style.opacity = (0.75 * k * st.opacity).toFixed(3);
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
    const a = anchor();
    const b = box();
    const half = st.size / 2;
    if (st.mode === 'present' || st.mode === 'hand') {
      sizeUp(); // the board can still be settling into its size (or the phone turned)
      const h = st.hand;
      if (h) h.energy *= 0.25 ** dt;
      const energy = h ? h.energy : 0;
      let tx = a.x;
      let ty = a.y;
      if (h) {
        tx += h.ox + Math.sin(time * 31) * 5 * energy;
        ty += h.oy + Math.cos(time * 27) * 4 * energy;
      }
      const follow = Math.min(1, dt * (h ? 22 : 6));
      st.x += (tx - st.x) * follow;
      st.y += (ty - st.y) * follow;
      const tz = h ? HOLD_LIFT + 18 + Math.abs(Math.sin(time * 22)) * 14 * energy : HOLD_LIFT + Math.sin(time * 2.2) * 6;
      st.z += (tz - st.z) * Math.min(1, dt * 8);
      st.scale += ((h ? 1.32 : 1.18) - st.scale) * Math.min(1, dt * 10);
      st.opacity = Math.min(1, st.opacity + dt * 5);
      const spin = h ? 1 : 0.22;
      st.rx += (90 + 900 * energy) * dt * spin;
      st.ry += (70 + 640 * energy) * dt * spin;
      st.rz += 420 * energy * dt;
      return;
    }
    if (st.mode === 'flight') {
      const settling = st.settle && performance.now() >= st.settle.at;
      // fly, fall, bounce
      st.vz -= GRAVITY * dt;
      st.z += st.vz * dt;
      if (st.z <= 0) {
        st.z = 0;
        if (st.vz < -140) {
          const hit = clamp(-st.vz / 1100, 0.1, 1);
          st.vz = -st.vz * 0.42;
          st.vx *= 0.74;
          st.vy *= 0.74;
          st.wx *= 0.72;
          st.wy *= 0.72;
          if (sound.clack) sound.clack(hit);
        } else st.vz = 0;
      }
      // rolling along the table slows it down
      const drag = st.z === 0 ? 0.16 : 0.85;
      st.vx *= drag ** dt;
      st.vy *= drag ** dt;
      if (settling) {
        const p = clamp((performance.now() - st.settle.at) / SETTLE, 0, 1);
        st.vx *= (0.05 * (1 - p)) ** dt;
        st.vy *= (0.05 * (1 - p)) ** dt;
      }
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      // the edges of the table
      const minX = half + 4;
      const maxX = b.w - half - 4;
      const minY = half + 8;
      const maxY = b.h - half - 10;
      const wall = (speed) => { if (sound.clack && Math.abs(speed) > 160) sound.clack(clamp(Math.abs(speed) / 1600, 0.1, 0.8)); };
      if (st.x < minX) { st.x = minX; wall(st.vx); st.vx = Math.abs(st.vx) * 0.6; }
      if (st.x > maxX) { st.x = maxX; wall(st.vx); st.vx = -Math.abs(st.vx) * 0.6; }
      if (st.y < minY) { st.y = minY; wall(st.vy); st.vy = Math.abs(st.vy) * 0.6; }
      if (st.y > maxY) { st.y = maxY; wall(st.vy); st.vy = -Math.abs(st.vy) * 0.6; }
      st.scale += (1 - st.scale) * Math.min(1, dt * 4);
      if (!settling) {
        // tumbling free
        st.wx *= (st.z === 0 ? 0.35 : 0.9) ** dt;
        st.wy *= (st.z === 0 ? 0.35 : 0.9) ** dt;
        st.rx += st.wx * dt;
        st.ry += st.wy * dt;
        st.rz += st.wz * dt;
        // no answer yet and nearly stopped: keep it lively until the number comes back
        if (!st.target && Math.hypot(st.vx, st.vy) < 120 && st.z === 0) {
          st.rx += 260 * dt;
          st.ry += 180 * dt;
        }
        return;
      }
      // turning onto the rolled number, from wherever the spin has got to
      const s = st.settle;
      if (!s.started) {
        const [tx, ty] = FACE_TURN[st.target] || [0, 0];
        Object.assign(s, { started: true, rx0: st.rx, ry0: st.ry, rz0: st.rz, rx1: ahead(st.rx, tx, st.wx || 1), ry1: ahead(st.ry, ty, st.wy || 1) });
      }
      const p = clamp((performance.now() - s.at) / SETTLE, 0, 1);
      const e = easeOut(p);
      st.rx = s.rx0 + (s.rx1 - s.rx0) * e;
      st.ry = s.ry0 + (s.ry1 - s.ry0) * e;
      st.rz = s.rz0 + (s.rz1 - s.rz0) * e;
      if (p >= 1) {
        st.z = 0;
        st.vx = st.vy = st.vz = 0;
        st.rx = s.rx1;
        st.ry = s.ry1;
        st.rz = s.rz1;
        st.mode = 'rest';
        st.settle = null;
        if (sound.clack) sound.clack(0.25);
        showNum();
      }
      return;
    }
    if (st.mode === 'rest' && st.stow) {
      const w = st.stow;
      const p = clamp((performance.now() - w.t0) / w.ms, 0, 1);
      const e = easeOut(p);
      st.x = w.x0 + (w.x1 - w.x0) * e;
      st.y = w.y0 + (w.y1 - w.y0) * e;
      st.z = Math.sin(p * Math.PI) * 40;
      st.scale = 1 - 0.7 * e;
      st.opacity = 1 - p * p;
      if (p >= 1) finishHide();
    }
  }

  // Land on n: the die keeps tumbling until `at`, then turns a little further round in the
  // direction it spins, onto the face that shows n.
  function settleOn(n, at) {
    st.target = n;
    st.settle = { at, started: false, rz1: (Math.random() - 0.5) * 24 };
  }

  // "You rolled 5" under the die (over it, if the die came to rest near the bottom edge)
  function showNum() {
    const b = box();
    const below = st.y + st.size * 0.62;
    numEl.classList.add('on');
    numEl.style.left = `${clamp(st.x, 70, b.w - 70)}px`;
    numEl.style.top = `${below + 64 > b.h ? st.y - st.size * 0.7 - 62 : below}px`;
  }

  function startThrow(vx, vy, own) {
    st.mode = 'flight';
    st.own = own;
    st.vx = vx;
    st.vy = vy;
    const speed = Math.hypot(vx, vy);
    st.vz = 380 + speed * 0.32;
    const roll = (Math.random() < 0.5 ? -1 : 1);
    st.wx = (vy >= 0 ? 1 : -1) * (700 + speed * 0.9) * (0.8 + Math.random() * 0.4);
    st.wy = roll * (420 + speed * 0.6) * (0.8 + Math.random() * 0.4);
    st.wz = (Math.random() - 0.5) * 300;
    st.thrownAt = performance.now();
    st.target = null;
    st.settle = null;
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
      // a tap or a still hand still throws it: up the table, a little to either side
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
    st.settle = null;
    layer.classList.remove('on');
    numEl.classList.remove('on');
    zone.hidden = true;
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
  }

  function show() {
    sizeUp();
    layer.classList.add('on');
  }

  return {
    get mode() { return st.mode; },
    get thrown() { return st.mode === 'flight' && st.own && !st.target; },
    set onThrow(fn) { onThrow = fn; },

    present(label = 'YOUR ROLL') {
      zone.querySelector('b').textContent = label;
      if (st.mode === 'present' || st.mode === 'hand') { zone.hidden = false; return; }
      // your own throw waiting on its number keeps the die; anything else still moving (a
      // toss the screen never got to finish, say in a background tab) makes way
      if (st.mode === 'flight' && st.own && !st.target) return;
      show();
      const a = anchor();
      st.mode = 'present';
      st.own = true;
      st.stow = null;
      st.x = a.x;
      st.y = a.y + 40;
      st.z = 0;
      st.scale = 0.6;
      st.opacity = 0;
      numEl.classList.remove('on');
      zone.hidden = false;
      if (reducedMotion()) { st.x = a.x; st.y = a.y; st.z = HOLD_LIFT; st.scale = 1.18; st.opacity = 1; draw(); return; }
      kick();
    },

    // Your throw is in the air: land it on n. Returns ms until it comes to rest.
    land(n) {
      if (st.mode !== 'flight') return this.toss(n, null);
      if (reducedMotion()) { st.rx = FACE_TURN[n][0]; st.ry = FACE_TURN[n][1]; st.rz = 0; st.z = 0; st.mode = 'rest'; draw(); showNum(); return 200; }
      const at = Math.max(performance.now(), st.thrownAt + MIN_AIR);
      settleOn(n, at);
      return Math.round(at + SETTLE - performance.now());
    },

    // Somebody else's roll: tossed in from their chip (or the top of the table).
    toss(n, from) {
      show();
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
      st.x = fx;
      st.y = fy;
      st.z = 60;
      st.scale = 0.8;
      st.opacity = 1;
      const tx = a.x + (Math.random() - 0.5) * b.w * 0.25;
      const ty = a.y + (Math.random() - 0.3) * b.h * 0.12;
      const dist = Math.hypot(tx - fx, ty - fy) || 1;
      const sp = clamp(dist * 1.7, 520, 1300);
      if (reducedMotion()) {
        st.x = a.x; st.y = a.y; st.z = 0; st.scale = 1;
        st.rx = FACE_TURN[n][0]; st.ry = FACE_TURN[n][1]; st.rz = 0;
        st.mode = 'rest';
        draw();
        showNum();
        return 300;
      }
      startThrow(((tx - fx) / dist) * sp, ((ty - fy) / dist) * sp, false);
      if (sound.dice) sound.dice();
      const at = performance.now() + 430;
      settleOn(n, at);
      return Math.round(430 + SETTLE);
    },

    label(text) {
      numEl.querySelector('span').textContent = text || '';
      numEl.querySelector('b').textContent = st.target || '';
    },

    // Shrink into a crew's chip and go.
    stow(to, ms = 420) {
      // only a die that has landed (a new roll may already be waiting in the ring)
      if (st.mode !== 'rest' || st.stow) return;
      if (reducedMotion()) { finishHide(); return; }
      const b = box();
      const r = to && to.getBoundingClientRect ? to.getBoundingClientRect() : null;
      const x1 = r && r.width ? r.left + r.width / 2 - b.left : st.x;
      const y1 = r && r.width ? r.top + r.height / 2 - b.top : -st.size;
      numEl.classList.remove('on');
      st.stow = { t0: performance.now(), ms, x0: st.x, y0: st.y, x1, y1 };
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
