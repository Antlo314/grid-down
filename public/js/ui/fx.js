// Effects that play over the game screen: two dice tumbling onto the board, cards flying
// between the zones, the supply and the crews, a card flipped over to show what it is,
// and a card held up so everyone sees what was played.
//
// All of it is decoration. The game never waits on an effect: while one plays, the screen
// keeps showing the moment before (see present() in main.js), then catches up.

const PIPS = {
  1: [[12, 12]],
  2: [[7, 7], [17, 17]],
  3: [[7, 7], [12, 12], [17, 17]],
  4: [[7, 7], [17, 7], [7, 17], [17, 17]],
  5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
  6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]],
};

// The cube's turn that brings face n to the front (faces sit 1 front, 6 back, 3 right,
// 4 left, 2 top, 5 bottom, so opposite faces add up to 7 like a real die).
const FACE_TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };

export const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

let layer = null;
export function fxLayer() {
  if (!layer || !layer.isConnected) {
    layer = document.createElement('div');
    layer.id = 'fx';
    layer.className = 'fx';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}

// Stop and remove every effect (leaving a game, the walkthrough jumping to a step...).
export function clearFx() {
  if (layer) layer.innerHTML = '';
  document.querySelectorAll('.droll').forEach((el) => el.remove());
}

// The centre of an element, a rect or a point, in viewport pixels (null if it isn't showing).
export function centerOf(x) {
  if (typeof x === 'function') x = x();
  if (!x) return null;
  if (typeof x.getBoundingClientRect === 'function') {
    if (!x.isConnected) return null;
    x = x.getBoundingClientRect();
  }
  if (typeof x.width === 'number') {
    if (!x.width && !x.height) return null;
    return { x: x.left + x.width / 2, y: x.top + x.height / 2 };
  }
  return typeof x.x === 'number' && typeof x.y === 'number' ? { x: x.x, y: x.y } : null;
}

export const wait = (ms) => new Promise((res) => setTimeout(res, Math.max(0, ms)));

// ------------------------------------------------------------------ dice

const faceSVG = (n) => `<svg viewBox="0 0 24 24">${PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.35"/>`).join('')}</svg>`;
const cubeHTML = () => `<div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${faceSVG(n)}</div>`).join('')}</div>`;
const tilt = 'rotateX(-24deg) rotateY(14deg)';

// Two dice thrown onto `host` (the board), landing on d = [a, b] after about `ms`.
// Resolves once they've landed and the total has shown; the overlay then fades by itself.
export function rollDice(host, d, { ms = 1250, label = '', seven = false } = {}) {
  if (!host || !d) return Promise.resolve();
  host.querySelectorAll('.droll').forEach((el) => el.remove());
  const el = document.createElement('div');
  el.className = `droll${seven ? ' seven' : ''}`;
  el.innerHTML = `<div class="dtray">
      <div class="dthrow t0"><i class="dshadow"></i>${cubeHTML()}</div>
      <div class="dthrow t1"><i class="dshadow"></i>${cubeHTML()}</div>
    </div>
    <div class="dsum"><b>${d[0] + d[1]}</b>${label ? `<span>${label}</span>` : ''}</div>`;
  host.appendChild(el);
  const land = Math.round(ms * 0.8);
  if (reducedMotion() || typeof el.animate !== 'function') {
    el.querySelectorAll('.cube').forEach((cube, k) => {
      const [rx, ry] = FACE_TURN[d[k]];
      cube.style.transform = `${tilt} rotateX(${rx}deg) rotateY(${ry}deg)`;
    });
    el.classList.add('landed');
  } else {
    el.querySelectorAll('.dthrow').forEach((thr, k) => {
      const cube = thr.querySelector('.cube');
      const [rx, ry] = FACE_TURN[d[k]];
      const sx = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.floor(Math.random() * 2));
      const sy = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2));
      const z0 = Math.round(Math.random() * 180 - 90);
      const z1 = Math.round(Math.random() * 30 - 15);
      cube.animate([
        { transform: `${tilt} rotateZ(${z0}deg) rotateX(${rx + sx * 360 + 40}deg) rotateY(${ry + sy * 360 - 30}deg)` },
        { transform: `${tilt} rotateZ(${z1}deg) rotateX(${rx}deg) rotateY(${ry}deg)` },
      ], { duration: land, easing: 'cubic-bezier(.18,.6,.28,1)', fill: 'forwards' });
      // thrown in from the lower right, two little bounces, then still
      const dx = k ? 1 : 0.72;
      thr.animate([
        { transform: `translate(${150 * dx}px, ${110 * dx}px) scale(.55)`, opacity: 0 },
        { transform: `translate(${96 * dx}px, ${-34 * dx}px) scale(1.08)`, opacity: 1, offset: 0.26 },
        { transform: `translate(${46 * dx}px, 4px) scale(1)`, offset: 0.5 },
        { transform: `translate(${18 * dx}px, -16px) scale(1.02)`, offset: 0.66 },
        { transform: 'translate(4px, 2px) scale(1)', offset: 0.82 },
        { transform: 'translate(0, 0) scale(1)' },
      ], { duration: land, delay: k * 70, easing: 'ease-out', fill: 'both' });
    });
    setTimeout(() => el.classList.add('landed'), land + 60);
  }
  setTimeout(() => el.classList.add('out'), ms + 380);
  setTimeout(() => el.remove(), ms + 760);
  return wait(ms);
}

// ------------------------------------------------------------------ cards

// One card flying from `from` to `to` (elements, rects or points) on a little arc.
// Resolves true when it lands (false if either end isn't on screen).
export function flyCard({ from, to, html, cls = '', delay = 0, ms = 620, lift = 54, s0 = 0.6, s1 = 0.85 }) {
  const a = centerOf(from);
  const b = centerOf(to);
  if (!a || !b) return Promise.resolve(false);
  const outer = document.createElement('div');
  outer.className = 'fxfly';
  const card = document.createElement('div');
  card.className = `fxcard ${cls}`;
  card.innerHTML = html;
  outer.appendChild(card);
  fxLayer().appendChild(outer);
  if (reducedMotion() || typeof outer.animate !== 'function') {
    outer.remove();
    return wait(delay).then(() => true);
  }
  const top = Math.min(a.y, b.y) - lift;
  const mid = (s0 + s1) / 2 + 0.18;
  outer.animate([{ transform: `translateX(${a.x}px)` }, { transform: `translateX(${b.x}px)` }],
    { duration: ms, delay, easing: 'cubic-bezier(.35,.05,.35,1)', fill: 'both' });
  const anim = card.animate([
    { transform: `translate(-50%, -50%) translateY(${a.y}px) scale(${s0})`, opacity: 0, easing: 'ease-out' },
    { transform: `translate(-50%, -50%) translateY(${a.y - 6}px) scale(${s0 + 0.08})`, opacity: 1, offset: 0.1, easing: 'ease-out' },
    { transform: `translate(-50%, -50%) translateY(${top}px) scale(${mid})`, opacity: 1, offset: 0.48, easing: 'ease-in' },
    { transform: `translate(-50%, -50%) translateY(${b.y}px) scale(${s1})`, opacity: 1, offset: 0.9 },
    { transform: `translate(-50%, -50%) translateY(${b.y}px) scale(${s1 * 0.6})`, opacity: 0 },
  ], { duration: ms, delay, fill: 'both' });
  return anim.finished.then(() => { outer.remove(); return true; }, () => { outer.remove(); return false; });
}

// A face-down card at `at` lifts off (to `mid`, if given) and turns over to show `face`,
// waits, then flies to `to`.
export async function revealCard({ at, mid = null, back, face, to, cls = '', hold = 520, ms = 1300 }) {
  const a = centerOf(at);
  if (!a) return false;
  const m = centerOf(mid) || a;
  const big = mid ? 1.7 : 1.25;
  const el = document.createElement('div');
  el.className = `fxreveal ${cls}`;
  el.style.left = `${a.x}px`;
  el.style.top = `${a.y}px`;
  el.innerHTML = `<div class="fxflip"><div class="fxside back">${back}</div><div class="fxside front">${face}</div></div>`;
  fxLayer().appendChild(el);
  if (reducedMotion() || typeof el.animate !== 'function') {
    el.remove();
    return true;
  }
  const flipMs = Math.round(ms * 0.32);
  const flip = el.querySelector('.fxflip');
  const at2 = (p, s) => `translate(calc(-50% + ${p.x - a.x}px), calc(-50% + ${p.y - a.y}px)) scale(${s})`;
  el.animate([{ transform: at2(a, 0.9) }, { transform: at2(m, big) }],
    { duration: flipMs, easing: 'cubic-bezier(.3,.8,.3,1)', fill: 'forwards' });
  await flip.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }],
    { duration: flipMs, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' }).finished.catch(() => {});
  await wait(hold);
  const b = centerOf(to);
  if (!b) { el.remove(); return true; }
  const go = el.animate([
    { transform: at2(m, big), opacity: 1 },
    { transform: at2(b, 0.55), opacity: 1, offset: 0.85 },
    { transform: at2(b, 0.4), opacity: 0 },
  ], { duration: Math.max(260, ms - flipMs - hold), easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' });
  await go.finished.catch(() => {});
  el.remove();
  return true;
}

// A card held up in the middle of the screen (a crew played it), then sent back to `to`.
export async function spotlight({ html, caption = '', from = null, to = null, ms = 1500 }) {
  const el = document.createElement('div');
  el.className = 'fxspot';
  el.innerHTML = `<div class="fxspot-card">${html}</div>${caption ? `<p class="fxspot-cap">${caption}</p>` : ''}`;
  fxLayer().appendChild(el);
  if (reducedMotion() || typeof el.animate !== 'function') {
    await wait(Math.min(ms, 900));
    el.remove();
    return;
  }
  const c = { x: window.innerWidth / 2, y: window.innerHeight * 0.44 };
  const a = centerOf(from) || c;
  const b = centerOf(to) || c;
  const at = (p, s, o = 1) => ({ transform: `translate(${p.x - c.x}px, ${p.y - c.y}px) scale(${s})`, opacity: o });
  const anim = el.animate([
    at(a, 0.2, 0),
    { ...at(c, 1.04), offset: 0.2, easing: 'ease-out' },
    { ...at(c, 1), offset: 0.27 },
    { ...at(c, 1), offset: 0.78, easing: 'ease-in' },
    at(b, 0.18, 0),
  ], { duration: ms, fill: 'forwards' });
  await anim.finished.catch(() => {});
  el.remove();
}

// A quick pulse on whatever a card landed on.
export function bump(el, cls = 'bump') {
  if (!el || !el.classList) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 420);
}

// A big word stamped across the board (RAID!).
export function stamp(host, html, cls = '', ms = 1100) {
  if (!host) return;
  const el = document.createElement('div');
  el.className = `fxstamp ${cls}`;
  el.innerHTML = html;
  host.appendChild(el);
  if (typeof el.animate === 'function') el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, delay: Math.max(0, ms - 300), fill: 'forwards' });
  setTimeout(() => el.remove(), ms);
}
