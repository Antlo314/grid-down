// Phone screenshots (375x812) of every spot the new art is wired into.
//   npm start, then: node scripts/art-shots.mjs [--out dir] [--url http://localhost:3000] [--browser path]
// Opens /?shots&localserver&intro=0, starts a practice game per mode and shows each panel.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const URL0 = opt('url', 'http://localhost:3000').replace(/\/+$/, '');
const OUT = opt('out', path.join(os.tmpdir(), 'gd-art-shots'));
fs.mkdirSync(OUT, { recursive: true });
const BR = [opt('browser', ''), 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter((p) => p && fs.existsSync(p));
const W = 375, H = 812, PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-art-'));
const browser = spawn(BR[0], ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-sandbox', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });

let ws, seq = 0; const waiting = new Map();
async function connect() {
  for (let k = 0; k < 60; k++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch { /* */ }
    await sleep(200);
  }
  throw new Error('no browser');
}
const cdp = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => waiting.set(id, { res, rej })); };
async function run(expr) {
  const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  await sleep(900);
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
  console.log('shot', name);
}
async function open(qs = '') {
  await cdp('Page.navigate', { url: `${URL0}/?shots&localserver&intro=0${qs}` });
  for (let k = 0; k < 80; k++) { await sleep(250); try { if (await run('return !!window.__gd')) break; } catch { /* loading */ } }
  await sleep(800);
}

// In-page: start a practice game in a mode, then let a patch() rewrite the view the panels see.
const START = (mode, cpus) => `
  const g = window.__gd;
  localStorage.setItem('gd.tour', 'done'); localStorage.setItem('gd.intro', '1'); localStorage.setItem('gd.view', '2d'); localStorage.setItem('gd.tipsOff', '1');
  g.S.mode = ${JSON.stringify(mode)}; g.S.cpus = ${cpus};
  const seats = [{ id: 'you', name: 'You', color: 'red' }];
  const cols = ['blue', 'green', 'orange', 'purple', 'white', 'yellow'];
  for (let k = 0; k < ${cpus}; k++) seats.push({ id: 'cpu' + k, name: ['Rook', 'Vega', 'Moss', 'Juno', 'Kite'][k], color: cols[k], isBot: true });
  g.startLocal(new g.LocalGame({ seats, rules: 'base', winPoints: 10, mode: ${JSON.stringify(mode)} }));
  await new Promise((r) => setTimeout(r, 800));
  const s = g.sess(); s.__view = s.__view || s.view.bind(s);
  s.schedule = () => {}; clearTimeout(s.timer); // freeze the CPUs: the panels show a set-up view
  window.__patch = (fn) => { const v = JSON.parse(JSON.stringify(s.__view())); const out = fn(v) || v; s.view = () => out; g.SHOW.shown = out; g.SHOW.queue = []; };
  return true;`;
const SHEET = (type, extra = {}) => `const g = window.__gd; document.querySelectorAll('.tip, .coach, #tour-offer').forEach((e) => e.remove()); g.openSheet(${JSON.stringify(type)}, ${JSON.stringify(extra)}); g.G.sheet = { type: ${JSON.stringify(type)}, ...${JSON.stringify(extra)} }; g.paint(); await new Promise((r) => setTimeout(r, 300)); return true;`;
const CLOSE = 'const g = window.__gd; g.G.sheet = null; g.paint(); return true;';

async function main() {
  ws = new WebSocket(await connect());
  ws.on('message', (m) => { const d = JSON.parse(m); const w = waiting.get(d.id); if (w) { waiting.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } });
  await new Promise((r) => ws.on('open', r));
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });

  // Home: mode picker
  await open();
  await run("localStorage.setItem('gd.tour', 'done'); localStorage.setItem('gd.intro', '1'); return true;");
  await open();
  await run("const g = window.__gd; g.S.pro = false; g.S.mode = 'nightshift'; g.renderHome(); await new Promise((r) => setTimeout(r, 300)); document.querySelector('[data-act=practice]').click(); await new Promise((r) => setTimeout(r, 600)); const el = document.querySelector('.ns-modes'); if (el) el.scrollIntoView({ block: 'center' }); return !!el;");
  await shot('01-mode-picker');

  // Night Shift (5 players)
  await run(START('nightshift', 3));
  const NS = (patch) => run(`window.__patch((v) => { ${patch} }); return true;`);
  // the strip with the event chip + hand badge, during a stormy night
  await NS("v.phase = 'dusk'; v.ns.night = 2; v.ns.event = 'storm'; v.ns.picked = []; v.ns.roles[v.me] = 'crew'; v.ns.cards = v.ns.cards || []; v.ns.cards[v.me] = ['flashlight', 'deadbolt', 'radio'];");
  await run(CLOSE); await shot('02-ns-strip-event-chip');
  await run(SHEET('ns-night')); await shot('03-ns-night-falls-crew-cards');
  await NS("v.phase = 'dusk'; v.ns.night = 3; v.ns.event = 'fog'; v.ns.picked = []; v.ns.roles[v.me] = 'looter'; v.ns.cards = v.ns.cards || []; v.ns.cards[v.me] = ['smoke', 'lightsout', 'faketip'];");
  await run(SHEET('ns-night')); await shot('04-ns-night-falls-looter-cards');
  // role cards
  for (const role of ['crew', 'watch', 'looter']) {
    await NS(`v.phase = 'main'; v.ns.roles[v.me] = '${role}'; v.ns.cards = v.ns.cards || []; v.ns.cards[v.me] = ['${role === 'looter' ? 'smoke' : 'flashlight'}'];`);
    await run(SHEET('ns-role')); await shot(`05-ns-role-${role}`);
  }
  // events in the dawn panel
  for (const ev of ['moon', 'sirens', 'drop', 'surge']) {
    await NS(`v.phase = 'dawn'; v.ns.event = '${ev}'; v.ns.ready = [];`);
    await run(SHEET('ns-dawn')); await shot(`06-ns-dawn-event-${ev}`);
  }
  await NS("v.phase = 'vote'; v.ns.voted = [];");
  await run(SHEET('ns-vote')); await shot('07-ns-vote');
  // generator states in the Feed panel
  const gens = { empty: 'v.ns.power = 0;', half: 'v.ns.power = Math.round(v.ns.target / 2);', full: 'v.ns.power = v.ns.target;', sabotaged: "v.ns.power = 12; v.ns.reports = [...(v.ns.reports || []), { night: v.ns.night, raids: [], sabotage: { n: 4 }, tips: [] }];" };
  for (const [k, p] of Object.entries(gens)) {
    await NS(`v.phase = 'main'; ${p} v.players[v.me].hand = { fuel: 2, parts: 1, water: 1, food: 2, power: 1 };`);
    await run(SHEET('ns-feed')); await shot(`08-ns-generator-${k}`);
  }
  // win splashes
  await NS("v.status = 'over'; v.ns.won = 'crew'; v.ns.power = v.ns.target;");
  await run(SHEET('over')); await shot('09-ns-win-crews');
  await NS("v.status = 'over'; v.ns.won = 'looter'; v.ns.night = v.ns.nights;");
  await run(SHEET('over')); await shot('10-ns-win-looters');
  // How it works, Night Shift pages 1, 4, 5, 8
  await NS("v.phase = 'main';");
  for (const i of [0, 3, 4, 7]) { await run(SHEET('howto', { i })); await shot(`11-howto-ns-${i + 1}`); }

  // Teams (4 players)
  await open();
  await run(START('teams', 3));
  const TM = (patch) => run(`window.__patch((v) => { ${patch} }); return true;`);
  await TM("v.phase = 'main';");
  await run(CLOSE); await shot('12-teams-bar-emblems');
  await TM("v.phase = 'main'; v.turn = v.me; v.players[v.me].hand = { fuel: 2, parts: 1, water: 1, food: 2, power: 1 };");
  await run("window.__gd.G.tradeTab = 'partner'; return true;");
  await run(SHEET('trade')); await shot('13-teams-partner-tab');
  for (const i of [0, 1, 3, 4, 5]) { await run(SHEET('howto', { i })); await shot(`14-howto-team-${i + 1}`); }
  await TM("v.status = 'over'; v.teams.won = v.teams.of[Math.max(0, v.me)]; v.winner = Math.max(0, v.me);");
  await run(SHEET('over')); await shot('15-teams-win');
  ws.close(); browser.kill();
}
main().catch((e) => { console.error(e); browser.kill(); process.exit(1); });
