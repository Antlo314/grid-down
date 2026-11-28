// Builds an offline preview (no server, no online rooms) for a quick look:
// Practice vs CPU and Pass & play work, saved in the browser.
//   npm i -D esbuild   (once)
//   npm run preview    → dist/preview/index.html + dist/preview/assets/ (models, card art)
// The page is one file with everything bundled in (three.js too); the 3D models sit
// beside it. Serve the folder (e.g. npx serve dist/preview) to see the 3D board: opened
// straight from disk, the browser won't load the models and the game uses the flat map.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const THREE_DIR = path.join(ROOT, 'public/vendor/three');
let esbuild;
try {
  esbuild = await import('esbuild');
} catch {
  console.error('esbuild is missing: run  npm i -D esbuild  first');
  process.exit(1);
}

// "three" and "three/addons/…" come from public/vendor/three (the page uses an import map).
const vendorThree = {
  name: 'vendor-three',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, () => ({ path: path.join(THREE_DIR, 'three.module.min.js') }));
    build.onResolve({ filter: /^three\/addons\// }, (args) => ({ path: path.join(THREE_DIR, 'addons', args.path.slice('three/addons/'.length)) }));
  },
};

const out = await esbuild.build({
  entryPoints: [path.join(ROOT, 'public/js/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2020',
  write: false,
  plugins: [vendorThree],
  legalComments: 'none',
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(ROOT, 'public/css/style.css'), 'utf8');
const icon = fs.readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8').trim();
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8')
  .replace('<link rel="stylesheet" href="css/style.css">', () => `<style>\n${css}</style>`)
  .replace(/\s*<script type="importmap">.*?<\/script>/s, '')
  .replace('<script src="config.js"></script>', () => '<script>window.GD_OFFLINE = true;</script>')
  .replace('<link rel="icon" href="favicon.svg" type="image/svg+xml">', () => `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">`)
  .replace('<script type="module" src="js/main.js"></script>', () => `<!-- three.js (MIT License, Copyright 2010-2024 three.js authors) is bundled below. -->\n  <script>${js}</script>`);

const dir = path.join(ROOT, 'dist/preview');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
fs.writeFileSync(path.join(dir, 'index.html'), html);
fs.cpSync(path.join(ROOT, 'public/assets/models'), path.join(dir, 'assets/models'), { recursive: true });
fs.cpSync(path.join(ROOT, 'public/assets/cards'), path.join(dir, 'assets/cards'), { recursive: true });
const models = fs.readdirSync(path.join(dir, 'assets/models'));
const mb = models.reduce((a, f) => a + fs.statSync(path.join(dir, 'assets/models', f)).size, 0) / 1e6;
console.log(`wrote ${path.join(dir, 'index.html')} (${(html.length / 1e3).toFixed(0)} KB) + ${models.length} models (${mb.toFixed(1)} MB)`);
