// Takes the walkthrough's in-game pictures (public/assets/tour/<step>.webp).
//   npm start            (in another terminal: the game on http://localhost:3000)
//   node scripts/tour-shots.js [--url http://localhost:3000] [--browser <path to Edge or Chrome>]
//
// It opens the real game in a headless Edge/Chrome at phone size (390×844, 2× pixels),
// runs the walkthrough, and for each step frames the thing the step is about: the 3D camera
// swings in on a camp, the Raiders, a trading post..., or it crops a bit of the screen (your
// hand, the dice, the deck). The page is opened with ?shots, which lets this script reach the
// game's internals (window.__gd in main.js). Run it again whenever the look of the game changes.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'public', 'assets', 'tour');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL0 = opt('url', 'http://localhost:3000').replace(/\/+$/, '');
const BROWSERS = [
  opt('browser', ''),
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((p) => p && fs.existsSync(p));
if (!BROWSERS.length) { console.error('No Edge or Chrome found: pass --browser <path>'); process.exit(1); }

const W = 390;
const H = 844;
const PORT = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-shots-'));
const browser = spawn(BROWSERS[0], [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio', '--no-first-run',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank',
], { stdio: 'ignore' });

async function target() {
  for (let k = 0; k < 50; k++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('browser did not start');
}

let ws;
let seq = 0;
const waiting = new Map();
function cdp(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
}
async function run(expr) {
  const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description)}`);
  return r.result.value;
}

// In-page helpers: go to a walkthrough step with the tour card out of the way, aim the 3D
// camera, and work out what to crop.
const HELPERS = `
window.__s = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async step(id) {
    const { TOUR_STEPS } = await import('/js/ui/tutorial.js');
    const i = TOUR_STEPS.findIndex((s) => s.id === id);
    (await import('/js/ui/fx.js')).clearFx();
    document.querySelectorAll('.fxstamp').forEach((el) => el.remove());
    __gd.tourGo(i);
    await this.sleep(1250); // the tour places its card a few times as the screen settles
    this.clear();
    await this.sleep(700);
  },
  clear() {
    const t = document.getElementById('tour');
    if (t) t.style.display = 'none';
    document.body.style.setProperty('--tour-top', '0px');
    document.body.style.setProperty('--tour-bot', '0px');
    document.querySelectorAll('.tour-tuck').forEach((el) => el.classList.remove('tour-tuck'));
    document.body.classList.remove('tour-on');
  },
  state() { return __gd.sess().state; },
  emit() { const s = __gd.sess(); __gd.G.boardKey = ''; s.emit(); },
  async topo() {
    const { topoOf } = await import('/js/shared/engine.js');
    return topoOf(this.state());
  },
  U: 1 / 60,
  async look(x, z, dist = 3, phi = 0.82) {
    const b = __gd.B3.board;
    b.stopCameraTween();
    b.userMoved = true;
    b.controls.minDistance = 0.8;
    b.controls.target.set(x, 0, z);
    b.camera.position.set(x, Math.cos(phi) * dist, z + Math.sin(phi) * dist);
    b.controls.update();
    b.invalidate();
    await this.sleep(500);
  },
  async lookVert(v, dist, phi) { const T = await this.topo(); const p = T.verts[v]; return this.look(p.x * this.U, p.y * this.U, dist, phi); },
  async lookHex(h, dist, phi) { const T = await this.topo(); const p = T.hexes[h]; return this.look(p.x * this.U, p.y * this.U, dist, phi); },
  mine(p = 0) { return this.state().verts.map((b, i) => (b && b.p === p ? i : -1)).filter((i) => i >= 0); },
  rect(sel, pad = 0) {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    const r = el.getBoundingClientRect();
    return { x: r.left - pad, y: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
  },
  // a wide strip across the middle of the board (the tour card shows pictures at about 3:1)
  boardStrip(h = 150, dy = 0) {
    const r = document.getElementById('g-boardwrap').getBoundingClientRect();
    return { x: r.left, y: r.top + r.height / 2 - h / 2 + dy, width: r.width, height: h };
  },
  // a wide strip centred on an element
  around(sel, h = 150) {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: 0, y: Math.max(0, r.top + r.height / 2 - h / 2), width: innerWidth, height: h };
  },
};
'ok';
`;

// Each picture: the walkthrough step, how to set it up, and what to crop.
const SHOTS = [
  { id: 'goal', step: 'goal', prep: `
      const s = __s.state(); const v = __s.mine(0)[0]; s.verts[v].lvl = 2; s.players[0].left.stronghold -= 1; s.players[0].left.camp += 1; __s.emit(); await __s.sleep(400);
      await __s.lookVert(v, 5.6, 0.82);`, clip: `__s.boardStrip(150)` },
  { id: 'board', step: 'board', prep: `
      const T = await __s.topo(); const p = T.ports[1]; const k = 0.72;
      await __s.look(p.x * k * __s.U, p.y * k * __s.U, 7, 0.8);`, clip: `__s.boardStrip(150)` },
  { id: 'hand', step: 'hand', prep: '', clip: `__s.around('#g-hand', 130)` },
  { id: 'order', step: 'order', prep: `
      __gd.B3.board.resetView(); await __s.sleep(800);
      const r = __gd.G.roll; r.toss(5, document.querySelector('#g-players .pchip[data-j="1"]')); r.label('Maya rolled'); await __s.sleep(1500);`, clip: `__s.boardStrip(170, 10)` },
  { id: 'layout', step: 'layout', prep: `
      // a zone landing face down next to ones already flipped up
      const s = __s.state(); const h = s.tiles.findIndex((t, i) => t && i === 12) >= 0 ? 12 : s.tiles.findIndex(Boolean);
      await __s.lookHex(h, 6.2, 0.8);
      const { layPlan } = await import('/js/shared/pace.js');
      // slowed right down, so the picture catches it just before it lands
      const plan = { ...layPlan(1, 0), dropMs: 200000, total: 1e7 };
      __gd.G.build = { t0: performance.now() - 0.9 * plan.dropMs, plan, laid: { [h]: 0 }, numbers: false, big: false, order: [] };
      __gd.G.boardKey = ''; __gd.paint(); await __s.sleep(400);`, clip: `__s.boardStrip(150)` },
  { id: 'setup-1', step: 'goal', prep: `
      const v = __s.mine(0)[1]; await __s.lookVert(v, 4.6, 0.78);`, clip: `__s.boardStrip(150)` },
  { id: 'setup-2', step: 'goal', prep: `
      const T = await __s.topo(); const all = __s.state().verts.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
      const x = all.reduce((a, v) => a + T.verts[v].x, 0) / all.length; const y = all.reduce((a, v) => a + T.verts[v].y, 0) / all.length;
      await __s.look(x * __s.U, y * __s.U, 9, 0.75);`, clip: `__s.boardStrip(160)` },
  { id: 'roll', step: 'production', prep: `__gd.G.flash = new Set(); __s.emit(); __gd.B3.board.resetView(); await __s.sleep(800);`, clip: `(() => { const r = document.getElementById('g-boardwrap').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: 130 }; })()` },
  { id: 'production', step: 'production', prep: `
      const h = __gd.TOUR.data.flash[0]; await __s.lookHex(h, 5.5, 0.8);
      const f = new Set(__gd.TOUR.data.flash); __gd.G.flash = new Set(); __s.emit(); await __s.sleep(100); __gd.G.flash = f; __s.emit(); await __s.sleep(320);`, clip: `__s.boardStrip(150)` },
  { id: 'raid', step: 'raid', prep: `await __s.lookHex(__s.state().raiders, 4.4, 0.72);`, clip: `__s.boardStrip(150, -10)` },
  { id: 'discard', step: 'discard', prep: `
      __gd.G.sheet = null; __gd.paint(); __gd.B3.board.resetView(); await __s.sleep(700);
      const fx = await import('/js/ui/fx.js'); fx.stamp(document.getElementById('g-boardwrap'), '<img src="assets/ui/splash-raid.webp" alt=""><b>RAID!</b>', 'raid', 5000); await __s.sleep(700);`, clip: `__s.boardStrip(200)` },
  { id: 'trade', step: 'trade', prep: `
      __gd.G.sheet = null; __gd.paint();
      const T = await __s.topo(); const p = T.ports[4]; const len = Math.hypot(p.x, p.y); const k = (len - 10) / len;
      await __s.look(p.x * k * __s.U, p.y * k * __s.U, 4.4, 0.85);`, clip: `__s.boardStrip(150)` },
  { id: 'build', step: 'goal', prep: `
      const s = __s.state(); const [a, b] = __s.mine(0); s.verts[a].lvl = 2; __s.emit(); await __s.sleep(400);
      const T = await __s.topo(); const x = (T.verts[a].x + T.verts[b].x) / 2; const y = (T.verts[a].y + T.verts[b].y) / 2;
      await __s.lookVert(a, 4.8, 0.8);`, clip: `__s.boardStrip(150)` },
  { id: 'cards', step: 'cards', prep: `__gd.openSheet('deck'); await __s.sleep(900);`, clip: `(() => { const el = document.querySelector('.sheet .fc') ? document.querySelector('.sheet .fc').parentNode : document.querySelector('.sheet'); const r = el.getBoundingClientRect(); return { x: 0, y: r.top + r.height / 2 - 85, width: innerWidth, height: 170 }; })()` },
  { id: 'bonus', step: 'bonus', prep: `const s = __s.state(); s.longest = 0; s.army = 1; s.players[1].guards = 3; __s.emit(); await __s.sleep(400);`, clip: `__s.rect('#g-players', 6)` },
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  ws = new WebSocket(await target());
  await new Promise((r) => ws.once('open', r));
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id && waiting.has(d.id)) {
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      if (d.error) w.reject(new Error(d.error.message)); else w.resolve(d.result);
    }
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: `${URL0}/?shots=1` });
  await sleep(1500);
  await run(`localStorage.setItem('gd.tour', 'done'); localStorage.setItem('gd.tipsOff', '1'); localStorage.setItem('gd.view', '3d'); localStorage.setItem('gd.mute', '1'); localStorage.removeItem('gd.local.v1'); location.reload();`).catch(() => {});
  for (let k = 0; k < 60; k++) {
    await sleep(300);
    if (await run(`return !!document.querySelector('[data-act="tour-start"]');`).catch(() => false)) break;
  }
  await run(HELPERS);
  await run(`document.querySelector('[data-act="tour-start"]').click();`);
  // wait for the 3D city
  for (let k = 0; k < 120; k++) {
    if (await run(`return !!(window.__gd && __gd.B3.board && document.querySelector('#g-boardwrap.three'));`)) break;
    await sleep(500);
  }
  await sleep(1500);
  for (const shot of SHOTS) {
    await run(`await __s.step(${JSON.stringify(shot.step)}); ${shot.prep}`);
    const clip = await run(`return ${shot.clip};`);
    const c = { x: Math.max(0, clip.x), y: Math.max(0, clip.y), width: Math.min(W, clip.width), height: clip.height, scale: 1 };
    const r = await cdp('Page.captureScreenshot', { format: 'webp', quality: 82, clip: c, captureBeyondViewport: false });
    const file = path.join(OUT, `${shot.id}.webp`);
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log(`${shot.id.padEnd(11)} ${Math.round(c.width)}×${Math.round(c.height)}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => {
    try { ws && ws.close(); } catch { /* ignore */ }
    browser.kill();
    setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ } }, 800);
  });
