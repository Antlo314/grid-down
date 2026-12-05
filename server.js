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
import { cleanAvatar } from './public/js/shared/board.js';
import { createProfiles, memoryStore, neonStore } from './server/profiles.js';
import { createAdminApi } from './server/admin.js';
import { createGoogleVerifier } from './server/google.js';
import { createSocial } from './server/social.js';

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
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

// Profiles live in Neon when DATABASE_URL is set; otherwise in memory (lost on restart).
// On Cloud Run (K_SERVICE is set) profiles stay off until there is a database, so nobody
// signs up into memory that disappears when the server sleeps.
let profiles = null;
// The admin's Social tab (posts through Zernio). Its API key is kept in the same database,
// sealed with a key made from DATABASE_URL.
let social = null;
// "Continue with Google" is on once GOOGLE_CLIENT_ID is set (a public ID, not a secret).
const googleAuth = createGoogleVerifier({ clientId: (process.env.GOOGLE_CLIENT_ID || '').trim() || null });
try {
  if (!process.env.DATABASE_URL && process.env.K_SERVICE && !process.env.PROFILES_MEMORY) throw new Error('no DATABASE_URL set');
  const store = process.env.DATABASE_URL ? await neonStore(process.env.DATABASE_URL) : memoryStore();
  // ADMIN_EMAILS: Google accounts that get the admin screen (comma-separated).
  profiles = createProfiles({ store, adminEmails: (process.env.ADMIN_EMAILS || '').split(',') });
  social = createSocial({ store, secret: process.env.DATABASE_URL || '' });
  if (!process.env.DATABASE_URL) console.log('profiles: no DATABASE_URL, keeping them in memory only');
} catch (err) {
  console.error(`profiles: could not reach the database, profiles are off: ${err && err.message ? err.message : err}`);
}

const sockets = new Map();
const hub = createHub({
  profiles,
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

const adminApi = createAdminApi({ profiles, hub, social });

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
  if (url.pathname.startsWith('/api/p/')) return profileApi(req, res, url);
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
      const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      // Safari only plays video that can be fetched in parts (Range requests)
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) {
        const size = buf.length;
        let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
        res.writeHead(206, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        return res.end(req.method === 'HEAD' ? undefined : buf.subarray(start, end + 1));
      }
      res.writeHead(200, {
        'Accept-Ranges': 'bytes',
        'Content-Type': type,
        'Cache-Control': 'no-cache',
        'Content-Length': buf.length,
      });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
});

// ---------------------------------------------------------------- profile API
// The page may be served from elsewhere (Vercel, lumenlabsatl.com), so this answers any
// origin. No cookies: the sign-in token travels in the Authorization header.

const apiHits = new Map(); // ip → { n, t }
function apiLimited(req, cost) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const t = Date.now();
  const h = apiHits.get(ip) || { n: 30, t };
  h.n = Math.min(30, h.n + ((t - h.t) / 1000) * 0.5);
  h.t = t;
  apiHits.set(ip, h);
  if (apiHits.size > 5000) apiHits.clear();
  if (h.n < cost) return true;
  h.n -= cost;
  return false;
}

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 16 * 1024) { req.destroy(); resolve(null); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

async function profileApi(req, res, url) {
  const out = (code, obj) => {
    res.writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    res.end(JSON.stringify(obj));
  };
  if (req.method === 'OPTIONS') return out(204, {});
  if (!profiles) return out(503, { ok: false, error: 'Profiles are down right now' });
  const route = url.pathname.slice('/api/p/'.length);
  if (route === 'status') return out(200, { ok: true, kind: profiles.kind, google: googleAuth.clientId });
  const token = (/^Bearer\s+(\S+)$/.exec(req.headers.authorization || '') || [])[1] || null;
  const post = req.method === 'POST';
  const heavy = route === 'signup' || route === 'signin' || route === 'google';
  if (apiLimited(req, heavy ? 3 : 1)) return out(429, { ok: false, error: 'Slow down a little and try again' });
  try {
    if (post && route === 'signup') {
      const b = await readJson(req);
      if (!b) return out(400, { ok: false, error: 'Bad request' });
      return out(200, await profiles.signup(b.name, b.pin, { avatar: cleanAvatarSafe(b.avatar), badges: b.badges }));
    }
    if (post && route === 'signin') {
      const b = await readJson(req);
      if (!b) return out(400, { ok: false, error: 'Bad request' });
      return out(200, await profiles.signin(b.name, b.pin));
    }
    if (post && route === 'google') {
      const b = await readJson(req);
      if (!b) return out(400, { ok: false, error: 'Bad request' });
      if (!googleAuth.on) return out(200, { ok: false, error: 'Google sign-in is off' });
      let g;
      try { g = await googleAuth.verify(b.credential); } catch (err) {
        console.log(`profiles: google token refused: ${err && err.message}`);
        return out(200, { ok: false, error: "Google sign-in didn't work. Try again." });
      }
      return out(200, await profiles.google(g, { token, name: b.name, avatar: cleanAvatarSafe(b.avatar), badges: b.badges, news: b.news === true }));
    }
    if (post && route === 'signout') return out(200, await profiles.signout(token));
    if (post && route === 'badges') {
      const b = await readJson(req);
      if (!b) return out(400, { ok: false, error: 'Bad request' });
      return out(200, await profiles.saveBadges(token, b.badges));
    }
    if (post && route === 'ping') return out(200, await profiles.ping(token)); // a minute played
    if (!post && route === 'me') return out(200, await profiles.me(token));
    if (route.startsWith('admin/')) {
      const body = post ? await readJson(req) : null;
      return out(200, await adminApi(route.slice(6), { post, body, query: url.searchParams, token }));
    }
    if (!post && route === 'leaders') return out(200, await profiles.leaders(Number(url.searchParams.get('n')) || 50));
    if (!post && route === 'player') return out(200, await profiles.view(url.searchParams.get('name') || ''));
    return out(404, { ok: false, error: 'Not found' });
  } catch (err) {
    console.error(`profiles api ${route}: ${err && err.stack ? err.stack : err}`);
    return out(500, { ok: false, error: 'Profiles are down right now' });
  }
}

function cleanAvatarSafe(a) {
  try { return cleanAvatar(a); } catch { return null; }
}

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

// Minutes played (pings) go to the database every 10 minutes, and when Cloud Run stops this
// instance: it sends SIGTERM first (no one on for a while, or a new deploy).
setInterval(() => { if (profiles) profiles.flushPlay(); }, 10 * 60_000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, async () => {
    if (profiles) await Promise.race([profiles.flushPlay(), new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
    process.exit(0);
  });
}

// Use PORT if set; otherwise start at 3000 and step past ports already in use.
function listen(port) {
  const onError = (err) => {
    if (err.code === 'EADDRINUSE' && !process.env.PORT && port < 3010) return listen(port + 1);
    throw err;
  };
  server.once('error', onError);
  server.listen(port, () => {
    server.off('error', onError);
    console.log(`Grid Down running → http://localhost:${port}`);
  });
}
listen(PORT);
