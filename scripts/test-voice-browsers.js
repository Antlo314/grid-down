// Two headless Chromes, each with a fake microphone, join one local room and
// open voice. The mesh should reach "connected" and audio bytes should flow.
//   node scripts/test-voice-browsers.js
//   VOICE_MODE=lobby node scripts/test-voice-browsers.js   (the open mic in the lobby instead)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.VOICE_PORT) || 3977;
const CHROME = process.env.CHROME || '/opt/google/chrome/chrome';
const LOBBY = process.env.VOICE_MODE === 'lobby';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok || r.status === 404) return;
    } catch { /* not up yet */ }
    await sleep(120);
  }
  throw new Error(`nothing answered ${url}`);
}

class Browser {
  constructor(name) {
    this.name = name;
    this.port = name === 'a' ? 9341 : 9342;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), `gd-voice-${name}-`));
    this.proc = spawn(CHROME, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.dir}`,
      '--no-first-run',
      'about:blank',
    ], { stdio: 'ignore' });
    this.pending = new Map();
    this.next = 1;
  }

  async connect() {
    const end = Date.now() + 10000;
    let version;
    while (Date.now() < end) {
      try {
        const r = await fetch(`http://127.0.0.1:${this.port}/json/version`);
        if (r.ok) { version = await r.json(); break; }
      } catch { /* chrome still starting */ }
      await sleep(100);
    }
    if (!version) throw new Error(`${this.name}: debugger never came up`);
    this.ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.addEventListener('open', res); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(`${this.name} ${JSON.stringify(m.error)}`));
        else p.resolve(m.result);
      } else if (m.method === 'Fetch.requestPaused') {
        this.fulfillConfig(m).catch((err) => console.error(this.name, err));
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const msg = { id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      this.ws.send(JSON.stringify(msg));
    });
  }

  async fulfillConfig(m) {
    const url = m.params.request.url;
    if (!url.includes('config.js')) {
      await this.send('Fetch.continueRequest', { requestId: m.params.requestId }, m.sessionId);
      return;
    }
    const body = Buffer.from('window.GD_SERVER="";\n').toString('base64');
    await this.send('Fetch.fulfillRequest', {
      requestId: m.params.requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/javascript; charset=utf-8' }],
      body,
    }, m.sessionId);
  }

  async open() {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    await this.send('Page.enable', {}, sessionId);
    await this.send('Runtime.enable', {}, sessionId);
    await this.send('Fetch.enable', { patterns: [{ urlPattern: '*config.js*', requestStage: 'Request' }] }, sessionId);
    await this.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?intro=0` }, sessionId);
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      const ready = await this.eval(sessionId, 'document.readyState');
      if (ready === 'complete') break;
      await sleep(100);
    }
    await sleep(300);
    return sessionId;
  }

  async eval(sessionId, expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.text || '';
      const desc = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
      throw new Error(`${this.name}: ${text} ${desc || ''}`);
    }
    return result.result && result.result.value;
  }

  async shot(sessionId, file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }

  kill() {
    try { this.proc.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

const CLIENT = `(async () => {
  localStorage.setItem('gd.tour', 'done'); // the walkthrough gate would sit in front of Create
  const { Online } = await import('/js/net/online.js');
  const voice = await import('/js/ui/voice.js');
  const o = new Online();
  if (!${LOBBY}) voice.attachVoice(o);
  window.__gdVoice = voice;
  window.__gdOnline = o;
  return { pid: o.pid };
})()`;

async function joinVoice(browser, session, kind, code) {
  return browser.eval(session, `(async () => {
    const o = window.__gdOnline;
    const voice = window.__gdVoice;
    const r = ${LOBBY ? `await o.enterLobby(${JSON.stringify(kind === 'create' ? 'Alpha' : 'Bravo')})` : kind === 'create' ? "await o.create('Alpha', 'base')" : `await o.join(${JSON.stringify(code)}, 'Bravo')`};
    if (!r.ok) return { ok: false, step: 'room', error: r.error };
    if (${LOBBY}) { voice.attachVoice(o, { lobby: true }); await new Promise((res) => setTimeout(res, 300)); }
    const j = await voice.joinVoice();
    return { ok: !!j.ok, step: 'voice', error: j.error || null, code: r.code || o.code, debug: voice.voiceDebug() };
  })()`);
}

async function stats(browser, session) {
  return browser.eval(session, 'window.__gdVoice ? window.__gdVoice.voiceStats() : []');
}

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (b) => { serverLog += b; });
server.stderr.on('data', (b) => { serverLog += b; });

const browsers = [];
let failed = 0;
try {
  await waitHttp(`http://127.0.0.1:${PORT}/`);
  const a = new Browser('a');
  const b = new Browser('b');
  browsers.push(a, b);
  await Promise.all([a.connect(), b.connect()]);
  const [sa, sb] = await Promise.all([a.open(), b.open()]);
  await Promise.all([a.eval(sa, CLIENT), b.eval(sb, CLIENT)]);
  const made = await joinVoice(a, sa, 'create');
  if (!made.ok) throw new Error(`A could not start voice: ${JSON.stringify(made)}`);
  const joined = await joinVoice(b, sb, 'join', made.code);
  if (!joined.ok) throw new Error(`B could not start voice: ${JSON.stringify(joined)}`);
  console.log(`room ${made.code}: both mics on`);

  let last = null;
  const end = Date.now() + 20000;
  let connected = false;
  while (Date.now() < end) {
    const [as, bs] = await Promise.all([stats(a, sa), stats(b, sb)]);
    last = { as, bs };
    const both = [...as, ...bs];
    const up = both.filter((p) => p.connectionState === 'connected' && p.bytes > 0);
    if (as.some((p) => p.connectionState === 'connected' && p.bytes > 0) && bs.some((p) => p.connectionState === 'connected' && p.bytes > 0)) {
      connected = true;
      console.log('ok  peer connection connected and audio bytes are flowing', JSON.stringify(last));
      break;
    }
    if (both.some((p) => p.connectionState === 'failed')) break;
    await sleep(400);
  }
  if (!connected) {
    failed++;
    console.error('FAIL voice mesh did not connect', JSON.stringify(last));
  }

  // The real lobby and an in-game top bar, desktop and phone (room mode only).
  if (LOBBY) throw Object.assign(new Error('lobby mode: audio checked'), { done: true });
  await a.eval(sa, `document.querySelector('[data-act="tour-later"]')?.click()`);
  await sleep(150);
  const uiEnd = Date.now() + 8000;
  let named = false;
  while (Date.now() < uiEnd) {
    named = await a.eval(sa, `!!document.querySelector('#name') && !!document.querySelector('[data-act="create"]')`);
    if (named) break;
    await sleep(150);
  }
  if (!named) throw new Error('home screen did not render');
  await a.eval(sa, `(() => {
    const name = document.querySelector('#name');
    name.value = 'Eastside';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-act="create"]').click();
  })()`);
  const lobbyEnd = Date.now() + 8000;
  let lobby = false;
  while (Date.now() < lobbyEnd) {
    lobby = await a.eval(sa, `!!document.querySelector('.lobby [data-act="voice"]')`);
    if (lobby) break;
    await sleep(150);
  }
  if (!lobby) throw new Error('lobby did not show the mic button');
  await a.eval(sa, `document.querySelector('#tour-offer [data-act="tour-later"]')?.click()`);
  await sleep(200);
  const art = '/opt/cursor/artifacts';
  fs.mkdirSync(art, { recursive: true });
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, sa);
  await a.eval(sa, `document.querySelector('[data-act="voice"]')?.click()`);
  await sleep(500);
  await a.eval(sa, `document.querySelector('.voice-card')?.scrollIntoView({ block: 'center' })`);
  await sleep(200);
  await a.shot(sa, path.join(art, 'voice-lobby-desktop-joined.png'));
  await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sa);
  await sleep(250);
  await a.eval(sa, `document.querySelector('.voice-card')?.scrollIntoView({ block: 'start' })`);
  await sleep(200);
  await a.shot(sa, path.join(art, 'voice-lobby-phone.png'));
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sa);
  await a.eval(sa, `document.querySelector('[data-act="addbot"]')?.click()`);
  const startEnd = Date.now() + 8000;
  let started = false;
  while (Date.now() < startEnd) {
    const seats = await a.eval(sa, `document.querySelectorAll('.seat:not(.empty)').length`);
    if (seats >= 2) {
      await a.eval(sa, `document.querySelector('[data-act="start"]')?.click()`);
    }
    started = await a.eval(sa, `!!document.querySelector('.game .topbar [data-act="voice"]')`);
    if (started) break;
    await sleep(200);
  }
  if (!started) {
    failed++;
    console.error('FAIL in-game mic button did not appear');
  } else {
    await sleep(400);
    await a.shot(sa, path.join(art, 'voice-game-desktop.png'));
    await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sa);
    await sleep(300);
    await a.shot(sa, path.join(art, 'voice-game-phone.png'));
    console.log('ok  lobby and game screenshots saved');
  }
} catch (err) {
  if (!(err && err.done)) {
  failed++;
  console.error('FAIL', err && err.stack ? err.stack : err);
  if (serverLog) console.error(serverLog.slice(-2000));
  }
} finally {
  for (const b of browsers) b.kill();
  server.kill('SIGKILL');
}
if (failed) process.exit(1);
console.log('voice browser check passed');
