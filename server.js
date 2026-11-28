// Grid Down game server: serves the page (public/) and runs online rooms over
// WebSockets at /ws. Rooms live in memory, so run ONE instance
// (Cloud Run: --max-instances 1). See README.md.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createHub } from './server/hub.js';
import { createAnalytics, countryOf } from './server/analytics.js';
import { createAdminAuth } from './server/admin-auth.js';
import { createStore } from './server/store.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg', // AUDIO-WIRED
  '.pdf': 'application/pdf',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Analytics are saved to Postgres (Neon) when DATABASE_URL is set; otherwise memory only.
// The admin passcode comes only from ADMIN_PASSCODE; with it unset the Admin page is off.
let store = null;
if (process.env.DATABASE_URL) {
  try {
    store = await Promise.race([
      createStore(process.env.DATABASE_URL),
      new Promise((_, rej) => setTimeout(() => rej(new Error('database took too long to answer')), 10_000)),
    ]);
  } catch (err) { console.log(`analytics: database unavailable, using memory only (${err.message})`); }
}
const analytics = createAnalytics({ store, tz: process.env.ADMIN_TZ || 'America/New_York' });
const adminAuth = createAdminAuth({ passcode: process.env.ADMIN_PASSCODE });

const sockets = new Map();
const hub = createHub({
  track: analytics.track,
  onPresence: () => analytics.notePlayers(hub.stats().players),
  send(id, msg) {
    const ws = sockets.get(id);
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  },
  close(id) {
    const ws = sockets.get(id);
    if (ws) ws.close(4000, 'idle');
  },
  turnSeconds: Number(process.env.TURN_SECONDS) || 120,
  idleMs: (Number(process.env.IDLE_MINUTES) || 15) * 60_000,
});

// Pages on lumenlabsatl.com and the Vercel site call these endpoints on this server.
const ADMIN_ORIGINS = new Set([
  'https://lumenlabsatl.com', 'https://www.lumenlabsatl.com', 'https://grid-down-iota.vercel.app',
  ...String(process.env.ADMIN_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean),
]);
const originOk = (req) => {
  const o = req.headers.origin;
  if (!o) return true;
  if (ADMIN_ORIGINS.has(o)) return true;
  try { const u = new URL(o); return u.host === req.headers.host || u.hostname === 'localhost' || u.hostname === '127.0.0.1'; } catch { return false; }
};
// Cloud Run puts the real client address last in X-Forwarded-For.
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim() || '?';
function readBody(req, max) {
  return new Promise((resolve) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { resolve(null); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}
const json = (res, status, body, extra = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(body));
};

async function api(req, res, url) {
  // 1) the page's beacon: open to any origin, tiny, and it never answers with anything useful
  if (url.pathname === '/api/event') {
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }); return res.end(); }
    if (req.method !== 'POST') { res.writeHead(405, cors); return res.end(); }
    const body = await readBody(req, 2048);
    if (body !== null) analytics.ingest(body, { ip: clientIp(req), ua: req.headers['user-agent'] || '', country: countryOf(req.headers) });
    res.writeHead(204, cors);
    return res.end();
  }
  // 2) the admin page: only from our own pages
  if (url.pathname === '/api/admin/login' || url.pathname === '/api/admin/stats') {
    const origin = req.headers.origin;
    const cors = origin && originOk(req) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') {
      if (!cors['Access-Control-Allow-Origin']) { res.writeHead(403); return res.end(); }
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    if (!originOk(req)) return json(res, 403, { error: 'Not allowed from this site' });
    if (url.pathname === '/api/admin/login') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' }, cors);
      const raw = await readBody(req, 512);
      let code = '';
      try { code = String(JSON.parse(raw || '{}').passcode ?? ''); } catch { /* bad body */ }
      const r = await adminAuth.login(clientIp(req), code.slice(0, 64));
      const extra = r.retryAfter ? { ...cors, 'Retry-After': String(r.retryAfter) } : cors;
      return json(res, r.status, r.status === 200 ? { ok: true, token: r.token, exp: r.exp } : { ok: false, error: r.error, retryAfter: r.retryAfter, left: r.left }, extra);
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'GET only' }, cors);
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m || !adminAuth.verify(m[1])) return json(res, 401, { error: 'Sign in again' }, cors);
    await Promise.race([analytics.ready, new Promise((r) => setTimeout(r, 4000))]);
    return json(res, 200, analytics.stats(hub.stats()), cors);
  }
  return false;
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }
  if (url.pathname === '/api/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify(hub.stats()));
  }
  if (url.pathname.startsWith('/api/') && url.pathname !== '/api/stats') {
    api(req, res, url).then((handled) => { if (handled === false) { res.writeHead(404); res.end(); } })
      .catch((err) => { console.log(`api error: ${err && err.message}`); if (!res.headersSent) { res.writeHead(500); res.end(); } });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  let file = path.normalize(path.join(PUBLIC, pathname));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (pathname.endsWith('/')) file = path.join(file, 'index.html');
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, 'index.html');
    fs.readFile(file, (err2, buf) => {
      if (err2) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Length': buf.length,
      });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
});

// 48 KB so a voice-chat SDP (audio offer/answer) fits. Game messages stay small.
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 48 * 1024 });
wss.on('connection', (ws) => {
  const id = crypto.randomUUID();
  sockets.set(id, ws);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  hub.connect(id);
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    hub.message(id, msg);
  });
  ws.on('close', () => {
    sockets.delete(id);
    hub.disconnect(id);
  });
  ws.on('error', () => { /* 'close' follows */ });
});

// Drop connections that stopped answering (phone locked, network gone).
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* closed */ }
  }
}, 30_000).unref();
setInterval(() => hub.idleSweep(), 60_000).unref();

// Cloud Run sends SIGTERM before it stops an instance: save what is still waiting.
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await Promise.race([analytics.flush(), new Promise((r) => setTimeout(r, 7000))]);
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Use PORT if set; otherwise start at 3000 and step past ports already in use.
function listen(port) {
  const onError = (err) => {
    if (err.code === 'EADDRINUSE' && !process.env.PORT && port < 3010) return listen(port + 1);
    throw err;
  };
  server.once('error', onError);
  server.listen(port, () => {
    server.off('error', onError);
    console.log(`Grid Down running → http://localhost:${port} (analytics: ${store ? 'saved to Postgres' : 'memory only'}, admin: ${adminAuth.enabled() ? 'on' : 'off'})`);
  });
}
listen(PORT);
