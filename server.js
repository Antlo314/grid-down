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
};

const sockets = new Map();
const hub = createHub({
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
