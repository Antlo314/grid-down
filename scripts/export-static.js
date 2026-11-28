// Copies the game page (public/) into another site's folder, pointed at the game
// server, so that site (Vercel) hosts the page while Cloud Run runs the rooms.
//   npm run export -- <dest folder> --server <game server address> [--base /griddown/] [--url <page address>]
// e.g. into the Lumen site, served at lumenlabsatl.com/griddown:
//   npm run export -- C:/Users/aarons/.gemini/antigravity/scratch/lumen-labs-bos/public/griddown --server https://griddown-xxxx.us-east1.run.app --base /griddown/
// --base is the path the page is served at; it lets the page live at /griddown
// (no trailing slash) and still find its files. --url is the page's public address
// (e.g. https://lumenlabsatl.com/griddown/), so invite links show the preview picture
// everywhere (some apps need it spelled out in full). Run it from PowerShell or cmd:
// Git Bash rewrites "/griddown/" into a Windows path.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const server = opt('server');
const base = opt('base');
const url = opt('url');
const dest = args[0];
if (!dest || !server) {
  console.error('usage: npm run export -- <dest folder> --server <game server address> [--base /griddown/]');
  process.exit(1);
}
if (!/^https?:\/\//.test(server)) {
  console.error('--server should look like https://griddown-xxxx.us-east1.run.app');
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), dest, { recursive: true });

fs.writeFileSync(path.join(dest, 'config.js'),
  `// Written by griddown/scripts/export-static.js: the game server for online rooms.\nwindow.GD_SERVER = ${JSON.stringify(server.replace(/\/+$/, ''))};\n// Optional TURN for voice chat. Empty uses free Google STUN only.\nwindow.GD_TURN = [];\n`);

const index = path.join(dest, 'index.html');
let html = fs.readFileSync(index, 'utf8');
if (base) {
  const b = base.endsWith('/') ? base : `${base}/`;
  html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <base href="${b}">`);
}
if (url) {
  const u = url.endsWith('/') ? url : `${url}/`;
  html = html
    .replace('content="assets/cards/share.jpg"', `content="${u}assets/cards/share.jpg"`)
    .replace('<meta property="og:type" content="website">', `<meta property="og:type" content="website">\n  <meta property="og:url" content="${u}">`);
}
fs.writeFileSync(index, html);

let files = 0;
let bytes = 0;
(function count(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) count(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
})(dest);
console.log(`exported ${files} files (${(bytes / 1e3).toFixed(0)} KB) to ${dest}, server ${server}${base ? `, base ${base}` : ''}${url ? `, url ${url}` : ''}`);
