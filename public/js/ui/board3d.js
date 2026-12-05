// The city in 3D: three.js and the Tripo models in assets/models/.
// One Board3D lives for the whole page (the GPU keeps the models between games).
// main.js mounts it into the board area and feeds it the same view the 2D map gets.
//   const b = await loadBoard3D();          // rejects if WebGL or the models can't load
//   b.mount(el); b.update(view, { mode, spots, flash, newest }); b.unmount();
//   b.onPick = ({ kind, id }) => …          // kind: 'v' intersection, 'e' street, 'h' zone
//   b.resetView(); b.turn(±1);
// Any zone without a model file gets a plain block, so expansions work before their art exists.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PIPS, colorHex, HEX_SIZE } from '../shared/board.js';
import { rulesOf, topoOf } from '../shared/engine.js';
import { ICON_PATHS } from './icons.js';
import { buildGenerator } from './generator3d.js';
import { art } from './art.js';

const U = 1 / HEX_SIZE; // board px → world units (1 unit = a zone's corner radius)
const PLATE_R = 0.9;
const PLATE_H = 0.1;
const TOP = PLATE_H; // pieces stand on the plates, straddling the streets
// The base game's zones, pieces and props load before the board shows. Zones added by an
// expansion load when a game needs them (blocks stand in until they arrive).
const BASE_MODELS = ['zone-fuel', 'zone-parts', 'zone-water', 'zone-food', 'zone-power', 'zone-dead',
  'piece-camp', 'piece-stronghold', 'raiders', 'trading-post', 'prop-streetlight', 'prop-wreck'];
// Default camera tilt from straight down (radians). On a tall, narrow board area (the big board
// on a phone) it looks down more steeply, so the city isn't squashed flat in the middle.
const polarFor = (aspect) => (aspect < 0.72 ? 0.52 : aspect < 0.95 ? 0.62 : aspect < 1.1 ? 0.74 : 0.66);

const zoneModel = (R, zone) => (R.zones[zone] && R.zones[zone].model) || `zone-${zone}`;
const assetBase = () => (typeof window !== 'undefined' && window.GD_ASSETS) || 'assets/models/';
// A host that serves each file at its own address can list them: window.GD_MODEL_URLS = { 'zone-fuel': url, … }
const modelUrl = (name) => {
  const urls = typeof window !== 'undefined' && window.GD_MODEL_URLS;
  return (urls && urls[name]) || `${assetBase()}${name}.glb`;
};
const now = () => performance.now();
const ease = (t) => 1 - (1 - t) ** 3;
const bounce = (t) => {
  if (t < 0.6) return (t / 0.6) ** 2;
  const k = (t - 0.6) / 0.4;
  return 1 - Math.sin(k * Math.PI) * 0.14 * (1 - k);
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ------------------------------------------------------------------ textures drawn in code

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function noiseTex(seed, base, spread, blotches) {
  return canvasTex(256, 256, (g, w, h) => {
    const r = rng(seed);
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const n = base + (r() - 0.5) * spread;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = n;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (let k = 0; k < blotches; k++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 6 + r() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const d = r() < 0.5 ? 0 : 255;
      gr.addColorStop(0, `rgba(${d},${d},${d},${0.05 + r() * 0.07})`);
      gr.addColorStop(1, `rgba(${d},${d},${d},0)`);
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });
}

let glowTexCache = null;
function glowTex() {
  if (!glowTexCache) {
    glowTexCache = canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,.42)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    });
  }
  return glowTexCache;
}

// Dark windows on a wall (and vents on a roof) for the blacked-out blocks around the board.
let facadeTexCache = null;
function facadeTex() {
  if (!facadeTexCache) {
    facadeTexCache = canvasTex(64, 64, (g) => {
      const r = rng(91);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          g.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.4})`;
          g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
        }
      }
      g.strokeStyle = 'rgba(0,0,0,.5)';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 62, 62);
    });
  }
  return facadeTexCache;
}

let dashTexCache = null;
function dashTex() {
  if (!dashTexCache) {
    dashTexCache = canvasTex(64, 4, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 30, 4); });
    dashTexCache.wrapS = THREE.RepeatWrapping;
  }
  return dashTexCache;
}

// Textures that finish drawing later (icons) ask the board to draw again.
let onTexReady = () => {};

// An icon from icons.js drawn onto a canvas (async: the browser decodes the SVG).
function drawIcon(g, name, x, y, size, color, width = 2.2) {
  const markup = ICON_PATHS[name] || ICON_PATHS.box;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${markup.replace(/currentColor/g, color)}</svg>`;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { g.drawImage(img, x, y, size, size); resolve(); };
    img.onerror = () => resolve();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

const tokenCache = new Map();
// The painted number token (a little manhole cover); numbers are drawn on its plain center.
const TOKEN_ART = typeof Image !== 'undefined' ? new Image() : null;
if (TOKEN_ART) {
  TOKEN_ART.decoding = 'async';
  TOKEN_ART.onload = () => {
    tokenCache.clear();
    if (instance) { instance.tilesKey = ''; if (instance.view) instance.update(instance.view, instance.ui || {}); }
  };
  TOKEN_ART.src = `${(typeof window !== 'undefined' && window.GD_UI) || 'assets/ui/'}token-number.webp`;
}
const tokenArt = () => TOKEN_ART && TOKEN_ART.complete && TOKEN_ART.naturalWidth > 0;

// The back of a zone tile: dark, with the Grid Down bolt in amber.
let backCache = null;
function backTex() {
  if (backCache) return backCache;
  backCache = canvasTex(256, 256, (g) => {
    const grd = g.createRadialGradient(128, 110, 10, 128, 128, 170);
    grd.addColorStop(0, '#2a2e38');
    grd.addColorStop(1, '#111318');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,176,32,.55)';
    g.lineWidth = 6;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      const x = 128 + 78 * Math.cos(a);
      const y = 128 + 78 * Math.sin(a);
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.stroke();
    g.fillStyle = '#ffb020';
    g.beginPath();
    const P = [[4, -19], [-9, 3], [-0.5, 3], [-3, 19], [10, -4], [1.5, -4]];
    P.forEach(([x, y], k) => { const X = 128 + x * 3.2; const Y = 128 + y * 3.2; if (k) g.lineTo(X, Y); else g.moveTo(X, Y); });
    g.closePath();
    g.fill();
  });
  // the plate's top maps the picture turned a quarter; turn it back so the bolt stands up
  backCache.center.set(0.5, 0.5);
  backCache.rotation = -Math.PI / 2;
  return backCache;
}

function tokenTex(num, held) {
  const art = tokenArt();
  const key = `${num}|${held}|${art}`;
  if (tokenCache.has(key)) return tokenCache.get(key);
  const hot = num === 6 || num === 8;
  if (art) {
    const t2 = canvasTex(128, 128, (g) => {
      g.drawImage(TOKEN_ART, 2, 2, 124, 124);
      if (held) { g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.lineWidth = 7; g.strokeStyle = '#ff3b3b'; g.stroke(); g.fillStyle = 'rgba(20,6,8,.35)'; g.fill(); }
      g.fillStyle = held ? '#6d6f76' : hot ? '#b8231b' : '#1c1e24';
      g.font = `900 ${num >= 10 ? 46 : 52}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), 64, 58);
      const pips = PIPS[num] || 0;
      for (let k = 0; k < pips; k++) {
        g.beginPath();
        g.arc(64 + (k - (pips - 1) / 2) * 9.5, 89, 3.6, 0, Math.PI * 2);
        g.fill();
      }
    });
    tokenCache.set(key, t2);
    return t2;
  }
  const t = canvasTex(128, 128, (g) => {
    g.beginPath();
    g.arc(64, 64, 57, 0, Math.PI * 2);
    g.fillStyle = 'rgba(8,9,13,.92)';
    g.fill();
    g.lineWidth = held ? 8 : 5;
    g.strokeStyle = held ? '#ff3b3b' : 'rgba(236,239,244,.7)';
    g.stroke();
    g.fillStyle = held ? '#7d828d' : hot ? '#ff5d4f' : '#f3f5f9';
    g.font = `800 ${num >= 10 ? 52 : 58}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(num), 64, 57);
    const pips = PIPS[num] || 0;
    g.fillStyle = held ? '#5d626c' : hot ? '#ff5d4f' : '#a3acbb';
    for (let k = 0; k < pips; k++) {
      g.beginPath();
      g.arc(64 + (k - (pips - 1) / 2) * 11, 95, 4.2, 0, Math.PI * 2);
      g.fill();
    }
  });
  tokenCache.set(key, t);
  return t;
}

let deadTokenCache = null;
function deadTokenTex() {
  if (deadTokenCache) return deadTokenCache;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(64, 64, 57, 0, Math.PI * 2);
  g.fillStyle = 'rgba(20,6,8,.92)';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#ff3b3b';
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  drawIcon(g, 'dead', 30, 28, 68, '#ff4a3b', 2.1).then(() => { t.needsUpdate = true; onTexReady(); });
  deadTokenCache = t;
  return t;
}

// The resource badge over a zone: a solid disc in the resource's color with its icon in black,
// the same icon the 2D board shows, so a zone reads at a glance whatever its building looks like.
const badgeCache = new Map();
function badgeTex(icon, color) {
  const key = `${icon}|${color}`;
  if (badgeCache.has(key)) return badgeCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fillStyle = 'rgba(8,9,13,.95)';
  g.fill();
  g.beginPath();
  g.arc(64, 64, 52, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  drawIcon(g, icon, 28, 28, 72, '#0b0c10', 2.6).then(() => { t.needsUpdate = true; onTexReady(); });
  badgeCache.set(key, t);
  return t;
}

const signCache = new Map();
function signTex(R, type) {
  const key = `${R.id}|${type}`;
  if (signCache.has(key)) return signCache.get(key);
  const any = type === 'any';
  const res = any ? null : R.resources[type];
  const color = any ? '#ffb020' : res.color;
  const label = any ? `${R.config.anyPortRate}:1` : `${R.config.portRate}:1`;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 112;
  const g = c.getContext('2d');
  const r = 46;
  g.beginPath();
  g.moveTo(10 + r, 10);
  g.arcTo(246, 10, 246, 102, r);
  g.arcTo(246, 102, 10, 102, r);
  g.arcTo(10, 102, 10, 10, r);
  g.arcTo(10, 10, 246, 10, r);
  g.closePath();
  g.fillStyle = 'rgba(9,11,15,.92)';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = color;
  g.stroke();
  g.fillStyle = color;
  g.font = `800 50px ${FONT}`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(label, 112, 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (any) {
    g.font = `900 58px ${FONT}`;
    g.textAlign = 'center';
    g.fillText('?', 70, 60);
  } else {
    drawIcon(g, res.icon, 36, 22, 68, color, 2.4).then(() => { t.needsUpdate = true; onTexReady(); });
  }
  signCache.set(key, t);
  return t;
}

// ------------------------------------------------------------------ geometry helpers

// Flat strips along polylines (street lanes, the ring road line, docks), dashed by texture.
function stripGeometry(segments, width, y, dash) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (const [ax, az, bx, bz] of segments) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    const i = pos.length / 3;
    pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
    const u = len / dash;
    uv.push(0, 0, 0, 1, u, 0, u, 1);
    idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const hexRing = (inner, outer) => new THREE.RingGeometry(inner, outer, 6, 1).rotateX(-Math.PI / 2);

// ------------------------------------------------------------------ the board

class Board3D {
  constructor() {
    this.onPick = null;
    this.onLost = null;
    this.models = {};
    this.holder = null;
    this.raf = 0;
    this.animUntil = 0;
    this.anims = [];
    this.view = null;
    this.ui = {};
    this.key = '';
    this.staticKey = '';
    this.tilesKey = '';
    this.first = true;
    this.tokens = [];
    this.signs = [];
    this.spots = [];
    this.spotKind = null;
    this.hover = null;
    this.verts = new Map();
    this.edges = new Map();
    this.flashing = new Set();
    this.userMoved = false;
    this.size = { w: 1, h: 1 };
    this.mats = {};

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'board3d';
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    if (!r.getContext()) throw new Error('no WebGL');
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.86;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    this.renderer = r;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.onLost) this.onLost();
    });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07080b);
    scene.fog = new THREE.Fog(0x07080b, 20, 40);
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.2;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xb7c8ff, 0x2b231d, 0.65);
    scene.add(hemi);
    this.hemi = hemi;
    const moon = new THREE.DirectionalLight(0xdfe6ff, 1.9);
    moon.position.set(-5.5, 11, 7);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.02;
    scene.add(moon, moon.target);
    this.moon = moon;

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
    const c = new OrbitControls(this.camera, this.canvas);
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.screenSpacePanning = false;
    c.zoomToCursor = true;
    c.minPolarAngle = 0.05;
    c.maxPolarAngle = 1.12;
    c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.addEventListener('change', () => this.onCamera());
    c.addEventListener('start', () => { this.userMoved = true; this.stopCameraTween(); });
    this.controls = c;

    this.root = new THREE.Group();
    this.staticGroup = new THREE.Group();
    this.tileGroup = new THREE.Group();
    this.pieceGroup = new THREE.Group();
    this.spotGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.root.add(this.staticGroup, this.tileGroup, this.pieceGroup, this.spotGroup, this.fxGroup);
    scene.add(this.root);

    this.setupInput();
    onTexReady = () => this.invalidate();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.ready = this.loadModels(BASE_MODELS);
  }

  // ---------------------------------------------------------------- models

  loader() {
    if (this.gltf) return this.gltf;
    const gl = new GLTFLoader();
    // Decode embedded textures through <img> (blob: URL) rather than fetch(), which some
    // hosts' security policies block. Safari already does it this way.
    const imgLoader = new THREE.TextureLoader();
    gl.register((parser) => ({
      name: 'gd_img_textures',
      loadTexture(i) {
        const def = parser.json.textures[i];
        return def.source === undefined ? null : parser.loadTextureImage(i, def.source, imgLoader);
      },
    }));
    this.gltf = gl;
    return gl;
  }

  loadModel(name) {
    if (this.models[name] !== undefined) return this.models[name].promise;
    const base = BASE_MODELS.includes(name);
    const entry = { obj: null, promise: null };
    this.models[name] = entry;
    entry.promise = this.loader().loadAsync(modelUrl(name)).then((g) => {
      const obj = g.scene;
      obj.traverse((m) => {
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
          if (m.material && m.material.map) m.material.map.anisotropy = 4;
        }
      });
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      entry.obj = obj;
      entry.box = box;
      entry.size = box.getSize(new THREE.Vector3());
      entry.center = box.getCenter(new THREE.Vector3());
      return true;
    }).catch((err) => {
      console.warn(`3D model ${name} didn't load`, err && err.message);
      return false;
    }).finally(() => { if (base) progress.done++; });
    return entry.promise;
  }

  async loadModels(names) {
    const ok = await Promise.all(names.map((n) => this.loadModel(n)));
    return ok.every(Boolean);
  }

  // A model scaled to a footprint (or height), standing on y=0, centered.
  place(name, { footprint, height } = {}) {
    const m = this.models[name];
    if (!m || !m.obj) return null;
    const o = m.obj.clone(true);
    const s = height ? height / m.size.y : footprint / Math.max(m.size.x, m.size.z);
    o.scale.multiplyScalar(s);
    o.position.set(-m.center.x * s, -m.box.min.y * s, -m.center.z * s);
    const wrap = new THREE.Group();
    wrap.add(o);
    return wrap;
  }

  mat(key, make) {
    if (!this.mats[key]) this.mats[key] = make();
    return this.mats[key];
  }

  // ---------------------------------------------------------------- mount / size

  mount(holder) {
    if (this.holder === holder) return;
    this.unmount();
    this.holder = holder;
    holder.appendChild(this.canvas);
    this.resizeObs.observe(holder);
    this.resize();
  }

  unmount() {
    if (!this.holder) return;
    this.resizeObs.unobserve(this.holder);
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    this.holder = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resize() {
    if (!this.holder) return;
    const w = Math.max(1, this.holder.clientWidth);
    const h = Math.max(1, this.holder.clientHeight);
    if (w === this.size.w && h === this.size.h) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.T) {
      this.fit();
      if (!this.userMoved) this.applyDefaultView();
      else this.clampCamera();
    }
    this.invalidate();
  }

  // ---------------------------------------------------------------- update from the game

  update(v, ui = {}) {
    if (!v) return;
    const R = rulesOf(v);
    const T = topoOf(v);
    this.view = v;
    this.ui = ui;
    this.R = R;
    this.T = T;
    this.setNight(ui.night || 0);

    const zoneNames = [...new Set(v.tiles.filter(Boolean).map((t) => zoneModel(R, t.zone)))].filter((n) => n !== GEN_MODEL && this.models[n] === undefined);
    if (zoneNames.length) {
      // A zone model we haven't loaded yet: build with blocks now, swap in the model when it lands.
      this.loadModels(zoneNames).then(() => { this.tilesKey = ''; if (this.view) this.update(this.view, this.ui); });
    }

    if (this.staticKey !== T.key) {
      this.buildStatic(T);
      this.staticKey = T.key;
      this.fit();
      this.userMoved = false;
      this.applyDefaultView();
      this.first = true;
    }
    const tilesKey = `${T.key}|${R.id}|${v.tiles.map((t) => (t ? `${t.zone}${t.num}` : '_')).join(',')}|${v.ports.map((p) => p.type).join(',')}`;
    if (tilesKey !== this.tilesKey) {
      this.buildTiles(v, R, T);
      this.tilesKey = tilesKey;
      this.clearPieces();
      this.first = true;
    }
    this.syncPieces(v, T);
    this.syncRaiders(v, T);
    this.syncGenerator(v);
    this.syncMarks(v, T);
    this.syncGang(v, T);
    this.setBuild(ui.build || null);
    this.syncHeld(v);
    this.syncFlash(ui.flash || new Set());
    this.setSpots(ui.mode, ui.spots || []);
    this.first = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  // ---------------------------------------------------------------- the city around the board

  buildStatic(T) {
    const g = this.staticGroup;
    g.clear();
    const R0 = Math.max(...T.verts.map((p) => Math.hypot(p.x, p.y))) * U;
    this.boardR = R0;

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(R0 + 40, 48).rotateX(-Math.PI / 2),
      this.mat('ground', () => {
        const map = noiseTex(7, 118, 46, 140);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(24, 24);
        return new THREE.MeshStandardMaterial({ color: 0x24272e, map, roughness: 0.96 });
      }),
    );
    ground.receiveShadow = true;
    g.add(ground);

    // dashed lane lines down the middle of every street
    const lanes = T.edges.map((e) => {
      const A = T.verts[e.a];
      const B = T.verts[e.b];
      return [A.x * U, A.y * U, B.x * U, B.y * U];
    });
    g.add(new THREE.Mesh(stripGeometry(lanes, 0.024, 0.004, 0.2), this.mat('lane', () => new THREE.MeshBasicMaterial({ map: dashTex(), color: 0x8e95a3, transparent: true, opacity: 0.3, depthWrite: false }))));

    // the ring road around the city
    const outer = T.verts.filter((p) => p.hexes.length < 3).sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
    const ring = outer.map((p) => {
      const len = Math.hypot(p.x, p.y);
      const k = (len + 18) / len;
      return [p.x * k * U, p.y * k * U];
    });
    const ringSegs = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return [a[0], a[1], b[0], b[1]]; });
    g.add(new THREE.Mesh(stripGeometry(ringSegs, 0.035, 0.005, 0.32), this.mat('ring', () => new THREE.MeshBasicMaterial({ map: dashTex(), color: 0xffb020, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }))));

    const r = rng(T.verts.length * 31 + 7);

    // street lights and wrecks on the ring road (props are optional)
    const portSpots = T.ports.map((p) => [p.x * U, p.y * U]);
    const clear = (x, z, dmin) => portSpots.every(([px, pz]) => Math.hypot(px - x, pz - z) > dmin);
    outer.forEach((p, i) => {
      if (i % 3) return;
      const len = Math.hypot(p.x, p.y);
      const k = (len + 44) / len;
      const x = p.x * k * U;
      const z = p.y * k * U;
      if (!clear(x, z, 0.9)) return;
      const o = this.place('prop-streetlight', { height: 0.62 });
      if (!o) return;
      o.position.set(x, 0, z);
      o.rotation.y = Math.atan2(-x, -z);
      g.add(o);
    });
    for (let k = 0; k < Math.max(3, Math.round(outer.length / 6)); k++) {
      const i = Math.floor(r() * ring.length);
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const t = 0.3 + r() * 0.4;
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      const len = Math.hypot(x, z);
      const px = x + (x / len) * 0.38;
      const pz = z + (z / len) * 0.38;
      if (!clear(px, pz, 1.0)) continue;
      const o = this.place('prop-wreck', { footprint: 0.62 });
      if (!o) continue;
      o.position.set(px, 0, pz);
      o.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]) + (r() - 0.5) * 0.7;
      g.add(o);
    }

    this.buildSkyline(g, R0, T.verts.length);

    const s = this.moon.shadow.camera;
    const ext = R0 + 1.4;
    s.left = -ext; s.right = ext; s.top = ext; s.bottom = -ext;
    s.near = 1; s.far = 40;
    s.updateProjectionMatrix();
  }

  // The rest of the city, blacked out, past the ring road: low blocks near the board rising to
  // towers at the edge of the fog (never tall enough to stand between the camera and a zone),
  // a pool of moonlight on the ground under the board, and a few windows lit by candle.
  buildSkyline(g, R0, seed) {
    for (const m of this.skyline || []) m.dispose();
    this.skyline = [];
    const r = rng(seed * 131 + 17);

    const pool = new THREE.Mesh(
      new THREE.CircleGeometry(R0 * 2.1, 40).rotateX(-Math.PI / 2),
      this.mat('pool', () => new THREE.MeshBasicMaterial({ map: glowTex(), color: 0x5d76ad, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    pool.position.y = 0.004;
    pool.renderOrder = -1;
    g.add(pool);

    const inner = R0 + 2.1;
    const outer = R0 + 9.5;
    const step = 0.92;
    const n = Math.ceil(outer / step);
    const blocks = [];
    for (let gx = -n; gx <= n; gx++) {
      for (let gz = -n; gz <= n; gz++) {
        const x = gx * step + (r() - 0.5) * 0.2;
        const z = gz * step + (r() - 0.5) * 0.2;
        const d = Math.hypot(x, z);
        const lot = r();
        const tall = 0.45 + r() * 0.75;
        const w = 0.4 + r() * 0.36;
        const dep = 0.4 + r() * 0.36;
        const rot = (r() - 0.5) * 0.1;
        if (d < inner || d > outer || lot < 0.17) continue;
        // how tall a block can stand here and still not hide the board from a low camera
        const room = (d - (R0 + 1.2)) * 0.34;
        blocks.push({ x, z, w, dep, rot, h: Math.max(0.1, Math.min(2.7, room * tall)) });
      }
    }
    if (!blocks.length) return;

    const boxGeo = this.boxGeo || (this.boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const town = new THREE.Group();
    town.rotation.y = 0.27; // the streets out there don't line up with the screen
    g.add(town);
    // walls get the dark windows, roofs (the box's 3rd face group) stay plain
    const wall = this.mat('skyline', () => new THREE.MeshStandardMaterial({ color: 0xffffff, map: facadeTex(), roughness: 0.94, metalness: 0 }));
    const roof = this.mat('skyline-roof', () => new THREE.MeshStandardMaterial({ color: 0xc9cfdc, roughness: 1, metalness: 0 }));
    const city = new THREE.InstancedMesh(boxGeo, [wall, wall, roof, roof, wall, wall], blocks.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const lit = [];
    blocks.forEach((b, i) => {
      q.setFromAxisAngle(up, b.rot);
      m4.compose(new THREE.Vector3(b.x, 0, b.z), q, new THREE.Vector3(b.w, b.h, b.dep));
      city.setMatrixAt(i, m4);
      const shade = 0.03 + r() * 0.045;
      city.setColorAt(i, col.setRGB(shade * 0.9, shade, shade * 1.22));
      // a lit window or two on the side facing the board
      const k = r();
      const count = b.h > 0.3 && k < 0.26 ? (k < 0.06 ? 3 : k < 0.14 ? 2 : 1) : 0;
      for (let w = 0; w < count; w++) {
        const alongX = Math.abs(b.x) > Math.abs(b.z);
        const side = alongX ? -Math.sign(b.x) : -Math.sign(b.z);
        const half = (alongX ? b.w : b.dep) / 2 + 0.006;
        const span = (alongX ? b.dep : b.w) * 0.36;
        const off = (r() - 0.5) * 2 * span;
        const y = 0.12 + r() * Math.max(0.02, b.h - 0.24);
        const local = alongX ? new THREE.Vector3(side * half, y, off) : new THREE.Vector3(off, y, side * half);
        local.applyAxisAngle(up, b.rot);
        lit.push({ x: b.x + local.x, y, z: b.z + local.z, ry: (alongX ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? 0 : Math.PI)) + b.rot, warm: r() });
      }
    });
    city.instanceMatrix.needsUpdate = true;
    if (city.instanceColor) city.instanceColor.needsUpdate = true;
    city.castShadow = false;
    city.receiveShadow = false;
    town.add(city);
    this.skyline.push(city);

    if (lit.length) {
      const winGeo = this.winGeo || (this.winGeo = new THREE.PlaneGeometry(0.07, 0.085));
      const wins = new THREE.InstancedMesh(winGeo, this.mat('window', () => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })), lit.length);
      const one = new THREE.Vector3(1, 1, 1);
      lit.forEach((w, i) => {
        q.setFromAxisAngle(up, w.ry);
        m4.compose(new THREE.Vector3(w.x, w.y, w.z), q, one);
        wins.setMatrixAt(i, m4);
        const glow = 0.55 + w.warm * 0.6;
        wins.setColorAt(i, w.warm < 0.14 ? col.setRGB(0.62 * glow, 0.78 * glow, 1.0 * glow) : col.setRGB(1.0 * glow, 0.66 * glow, 0.26 * glow));
      });
      wins.instanceMatrix.needsUpdate = true;
      if (wins.instanceColor) wins.instanceColor.needsUpdate = true;
      town.add(wins);
      this.skyline.push(wins);
    }
  }

  // ---------------------------------------------------------------- zones and trading posts

  buildTiles(v, R, T) {
    const g = this.tileGroup;
    this.gen = null;
    this.genPower = undefined;
    for (const t of this.tiles || []) if (t) { t.rimMat.dispose(); t.tok.material.dispose(); if (t.badge) t.badge.material.dispose(); }
    for (const s of this.signs || []) s.material.dispose();
    g.clear();
    this.tokens = [];
    this.badges = [];
    this.signs = [];
    this.tiles = [];
    const plateGeo = this.plateGeo || (this.plateGeo = new THREE.CylinderGeometry(PLATE_R, PLATE_R * 1.025, PLATE_H, 6, 1, false, Math.PI / 2).translate(0, PLATE_H / 2, 0));
    const rimGeo = this.rimGeo || (this.rimGeo = hexRing(PLATE_R * 0.925, PLATE_R * 0.995).translate(0, PLATE_H + 0.003, 0));
    const side = this.mat('plate-side', () => new THREE.MeshStandardMaterial({ color: 0x1d2027, roughness: 0.95 }));
    const plateNoise = this.plateNoise || (this.plateNoise = noiseTex(3, 128, 60, 60));

    v.tiles.forEach((t, i) => {
      const h = T.hexes[i];
      const x = h.x * U;
      const y = h.y * U;
      if (!t) {
        // an empty spot while the city is being laid out
        const slot = new THREE.Mesh(this.slotGeo || (this.slotGeo = hexRing(PLATE_R * 0.9, PLATE_R * 0.95)), this.mat('slot', () => new THREE.MeshBasicMaterial({ color: 0xc8ccd6, transparent: true, opacity: 0.28, depthWrite: false })));
        slot.position.set(x, 0.012, y);
        g.add(slot);
        this.tiles.push(null);
        return;
      }
      const z = R.zones[t.zone] || { color: '#888888', name: t.zone };
      const top = this.mat(`plate-${R.id}-${t.zone}`, () => new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x34373e).lerp(new THREE.Color(z.color), t.res ? 0.3 : 0.16),
        map: plateNoise,
        roughness: 0.92,
      }));
      // one group per zone (plate, rim, buildings), so it can be set down as one piece
      const grp = new THREE.Group();
      grp.position.set(x, 0, y);
      g.add(grp);
      const plate = new THREE.Mesh(plateGeo, [side, top, side]);
      plate.castShadow = true;
      plate.receiveShadow = true;
      grp.add(plate);

      const rimMat = new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.95, toneMapped: false });
      const rim = new THREE.Mesh(rimGeo, rimMat);
      grp.add(rim);

      const r = rng(i * 7919 + 17);
      const name = zoneModel(R, t.zone);
      const gen = name === GEN_MODEL;
      let model;
      if (gen) {
        // Night Shift's City Generator, built in code
        this.gen = buildGenerator({ size: 1.12, poolR: 2.95 });
        model = this.gen.obj;
        model.rotation.y = -Math.PI / 6;
        model.position.set(0, PLATE_H, 0);
        grp.add(model);
        this.gen.hex = i;
      } else {
        model = this.place(name, { footprint: 0.86 });
        if (!model) model = this.blockModel(z.color, i);
        model.position.set(0, PLATE_H, 0);
        model.rotation.y = [0, Math.PI / 6, -Math.PI / 6][Math.floor(r() * 3)];
        grp.add(model);
      }

      const numbered = !gen && t.num !== null && t.num !== undefined;
      const tok = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.res ? (numbered ? tokenTex(t.num, false) : null) : deadTokenTex(), depthTest: false, depthWrite: false, transparent: true, fog: false }));
      tok.renderOrder = 10;
      tok.visible = numbered;
      tok.userData = { x, z: y, pulse: 1 };
      g.add(tok);
      this.tokens.push(tok);
      // what the zone makes, floating over its building (above the number once it's on)
      let badge = null;
      if (t.res) {
        badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex(z.icon, z.color), depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }));
        badge.renderOrder = 11;
        badge.userData = { x, z: y, pulse: 1, tok };
        g.add(badge);
        this.badges.push(badge);
      }
      this.tiles.push({ grp, plate, rim, rimMat, model, tok, badge, x, z: y, color: z.color, num: t.num, res: t.res, numbered, gen });
    });
    this.portObjs = [];

    // trading posts
    v.ports.forEach((port, k) => {
      const slot = T.ports[k];
      const e = T.edges[slot.edge];
      const A = T.verts[e.a];
      const B = T.verts[e.b];
      const len = Math.hypot(slot.x, slot.y);
      const px = (slot.x / len) * (len + 6) * U;
      const pz = (slot.y / len) * (len + 6) * U;
      const post = this.place('trading-post', { footprint: 0.62 });
      if (post) {
        post.position.set(px, 0, pz);
        post.rotation.y = Math.atan2(-px, -pz);
        g.add(post);
      }
      const docks = new THREE.Mesh(stripGeometry([[px, pz, A.x * U, A.y * U], [px, pz, B.x * U, B.y * U]], 0.028, 0.006, 0.12), this.mat('dock', () => new THREE.MeshBasicMaterial({ map: dashTex(), color: 0x7c8494, transparent: true, opacity: 0.55, depthWrite: false })));
      g.add(docks);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex(R, port.type), depthTest: false, depthWrite: false, transparent: true, fog: false }));
      sign.renderOrder = 9;
      sign.userData = { x: px, z: pz };
      g.add(sign);
      this.signs.push(sign);
      this.portObjs.push({ post, docks, sign });
    });
  }

  // A stand-in for a zone that has no model yet: a few blocks in the zone's color.
  blockModel(color, i) {
    const r = rng(i * 131 + 5);
    const grp = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x6b6f78).lerp(new THREE.Color(color), 0.35), roughness: 0.85 });
    for (let k = 0; k < 4; k++) {
      const w = 0.18 + r() * 0.16;
      const h = 0.12 + r() * 0.35;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), m);
      b.position.set((k % 2 ? 1 : -1) * 0.2 + (r() - 0.5) * 0.08, h / 2, (k < 2 ? -1 : 1) * 0.2 + (r() - 0.5) * 0.08);
      b.castShadow = b.receiveShadow = true;
      grp.add(b);
    }
    return grp;
  }

  // ---------------------------------------------------------------- crews' pieces

  teamMat(hex, kind) {
    return this.mat(`team-${kind}-${hex}`, () => {
      const c = new THREE.Color(hex);
      if (kind === 'flag') return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, roughness: 0.6, side: THREE.DoubleSide });
      if (kind === 'route') return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, roughness: 0.5 });
      return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.22, roughness: 0.5, metalness: 0.1 });
    });
  }

  // The camp / stronghold model repainted in a crew's color: the texture keeps its
  // light and shade, the color comes from the crew, with a little glow so it reads at night.
  paint(obj, hex) {
    if (!obj) return obj;
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const src = o.material;
      o.material = this.mat(`paint-${src.uuid}-${hex}`, () => {
        const m = src.clone();
        const c = new THREE.Color(hex);
        m.color = c;
        m.emissive = c.clone();
        m.emissiveIntensity = 0.16;
        m.roughness = 0.55;
        m.metalness = 0.05;
        m.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
            '#ifdef USE_MAP',
            '  vec4 texel = texture2D( map, vMapUv );',
            '  float lum = dot( texel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );',
            '  vec3 shade = vec3( clamp( 0.3 + lum * 1.5, 0.0, 1.2 ) );',
            '  diffuseColor.rgb *= mix( shade, texel.rgb, 0.12 );',
            '  diffuseColor.a *= texel.a;',
            '#endif',
          ].join('\n'));
        };
        m.customProgramCacheKey = () => 'crew-paint';
        return m;
      });
      o.castShadow = true;
    });
    return obj;
  }

  flag(hex, height, size) {
    const grp = new THREE.Group();
    const pole = new THREE.Mesh(this.poleGeo || (this.poleGeo = new THREE.CylinderGeometry(0.009, 0.011, 1, 6).translate(0, 0.5, 0)), this.mat('pole', () => new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.6, metalness: 0.5 })));
    pole.scale.y = height;
    pole.castShadow = true;
    const cloth = new THREE.Mesh(this.flagGeo || (this.flagGeo = new THREE.PlaneGeometry(1, 0.62).translate(0.5, 0, 0)), this.teamMat(hex, 'flag'));
    cloth.scale.setScalar(size);
    cloth.position.y = height - size * 0.31;
    cloth.castShadow = true;
    grp.add(pole, cloth);
    return grp;
  }

  glow(color, size, opacity) {
    const m = new THREE.Mesh(this.glowGeo || (this.glowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.scale.setScalar(size);
    m.renderOrder = 2;
    return m;
  }

  makeCamp(hex) {
    const grp = new THREE.Group();
    const base = new THREE.Mesh(this.campBase || (this.campBase = new THREE.CylinderGeometry(0.25, 0.27, 0.05, 28).translate(0, 0.025, 0)), this.teamMat(hex, 'base'));
    base.castShadow = base.receiveShadow = true;
    const glow = this.glow(hex, 1.0, 0.32);
    glow.position.y = 0.008;
    grp.add(base, glow);
    const m = this.paint(this.place('piece-camp', { footprint: 0.5 }), hex);
    if (m) { m.position.y = 0.05; grp.add(m); }
    const f = this.flag(hex, 0.44, 0.17);
    f.position.set(0.13, 0.05, -0.1);
    grp.add(f);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffa84a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    lamp.scale.setScalar(0.16);
    lamp.position.set(0, 0.13, 0);
    grp.add(lamp);
    return grp;
  }

  makeStronghold(hex) {
    const grp = new THREE.Group();
    const base = new THREE.Mesh(this.strongBase || (this.strongBase = new THREE.CylinderGeometry(0.355, 0.375, 0.05, 32).translate(0, 0.025, 0)), this.teamMat(hex, 'base'));
    base.castShadow = base.receiveShadow = true;
    const warm = this.glow(0xffc46b, 2.1, 0.62);
    const team = this.glow(hex, 1.25, 0.32);
    warm.position.y = 0.008;
    team.position.y = 0.01;
    grp.add(base, warm, team);
    const m = this.paint(this.place('piece-stronghold', { footprint: 0.62 }), hex);
    if (m) { m.position.y = 0.05; grp.add(m); }
    const f = this.flag(hex, 0.9, 0.24);
    f.position.set(0.25, 0.04, -0.2);
    grp.add(f);
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    beacon.scale.setScalar(0.4);
    beacon.position.set(0.25, 0.97, -0.2);
    grp.add(beacon);
    return grp;
  }

  makeRoute(hex, A, B) {
    const ax = A.x * U;
    const az = A.y * U;
    const bx = B.x * U;
    const bz = B.y * U;
    const len = Math.hypot(bx - ax, bz - az);
    const m = new THREE.Mesh(this.routeGeo || (this.routeGeo = new THREE.BoxGeometry(1, 0.09, 0.14).translate(0, 0.045, 0)), this.teamMat(hex, 'route'));
    m.scale.x = len * 0.6;
    m.position.set((ax + bx) / 2, TOP, (az + bz) / 2);
    m.rotation.y = -Math.atan2(bz - az, bx - ax);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  clearPieces() {
    for (const o of this.verts.values()) this.pieceGroup.remove(o.obj);
    for (const o of this.edges.values()) this.pieceGroup.remove(o.obj);
    this.verts.clear();
    this.edges.clear();
    if (this.raiders) { this.pieceGroup.remove(this.raiders.obj); this.raiders = null; }
    this.gangKey = null;
  }

  syncPieces(v, T) {
    v.verts.forEach((b, id) => {
      const cur = this.verts.get(id);
      if (!b) {
        if (cur) { this.pieceGroup.remove(cur.obj); this.verts.delete(id); }
        return;
      }
      if (cur && cur.p === b.p && cur.lvl === b.lvl) return;
      if (cur) this.pieceGroup.remove(cur.obj);
      const hex = colorHex(v.players[b.p].color);
      const obj = b.lvl === 2 ? this.makeStronghold(hex) : this.makeCamp(hex);
      const p = T.verts[id];
      obj.position.set(p.x * U, TOP, p.y * U);
      obj.rotation.y = (id % 6) * (Math.PI / 3) * 0.25;
      this.pieceGroup.add(obj);
      this.verts.set(id, { p: b.p, lvl: b.lvl, obj });
      if (!this.first) this.dropIn(obj, TOP);
    });
    v.edges.forEach((p, id) => {
      const cur = this.edges.get(id);
      if (p === null) {
        if (cur) { this.pieceGroup.remove(cur.obj); this.edges.delete(id); }
        return;
      }
      if (cur && cur.p === p) return;
      if (cur) this.pieceGroup.remove(cur.obj);
      const e = T.edges[id];
      const obj = this.makeRoute(colorHex(v.players[p].color), T.verts[e.a], T.verts[e.b]);
      this.pieceGroup.add(obj);
      this.edges.set(id, { p, obj });
      if (!this.first) this.growIn(obj);
    });
  }

  syncRaiders(v, T) {
    if (v.raiders === null || v.raiders === undefined) return;
    if (!this.raiders) {
      const obj = this.place('raiders', { height: 0.62 }) || this.blockModel('#ff3b3b', 1);
      const ring = this.glow(0xff2b2b, 1.1, 0.55);
      ring.position.y = 0.01;
      const grp = new THREE.Group();
      grp.add(obj, ring);
      this.pieceGroup.add(grp);
      this.raiders = { obj: grp, hex: v.raiders, ring, from: null, t0: 0 };
      this.placeRaiders(1);
      return;
    }
    if (this.raiders.hex !== v.raiders) {
      this.raiders.from = this.raiders.hex;
      this.raiders.hex = v.raiders;
      this.raiders.t0 = now();
      this.animate(650);
    }
  }

  // Where the Raiders stand: in front of the zone, to the right of its number.
  raidersSpot(hexId) {
    const h = this.T.hexes[hexId];
    const { dx, dz } = this.camDir();
    return { x: h.x * U + dx * 0.22 + dz * 0.4, z: h.y * U + dz * 0.22 - dx * 0.4 };
  }

  placeRaiders(k) {
    const r = this.raiders;
    if (!r) return;
    const to = this.raidersSpot(r.hex);
    let x = to.x;
    let z = to.z;
    let y = TOP;
    if (k < 1 && r.from !== null) {
      const from = this.raidersSpot(r.from);
      const e = ease(k);
      x = from.x + (to.x - from.x) * e;
      z = from.z + (to.z - from.z) * e;
      y = TOP + Math.sin(k * Math.PI) * 0.9;
    }
    r.obj.position.set(x, y + (r.drop || 0), z);
    r.obj.rotation.y = this.controls.getAzimuthalAngle();
  }

  syncHeld(v) {
    (this.tiles || []).forEach((t, i) => {
      if (!t) return;
      const held = v.raiders === i || !!(v.rd && v.rd.hideouts.includes(i));
      if (t.res && t.numbered) t.tok.material.map = tokenTex(t.num, held);
      t.held = held;
      if (t.badge) t.badge.material.opacity = held ? 0.45 : 1;
      if (!this.flashing.has(i)) t.rimMat.color.set(held ? '#ff3b3b' : t.color);
    });
  }

  // ---------------------------------------------------------------- laying out the city

  // build: { t0, plan (shared/pace.js layPlan), laid: { hex: k }, numbers, order[hex] } while
  // the city is being laid out: the zones just dropped fall face down onto their spots and
  // flip over; when it's full the numbers go on in a spiral and the Raiders drop in.
  // null puts every piece in place.
  setBuild(b) {
    const key = b ? `${b.t0}` : '';
    if (key === this.buildKey) return;
    this.buildKey = key;
    this.build = b;
    if (b) this.animate(Math.max(0, b.plan.total - (now() - b.t0)) + 120);
    this.applyBuild(b ? now() - b.t0 : Infinity);
  }

  // A zone's face-down back, for the moment it falls onto its spot.
  backFor(t) {
    if (!t.back) {
      const top = this.mat('tile-back', () => new THREE.MeshStandardMaterial({ map: backTex(), roughness: 0.8 }));
      const side = this.mat('plate-side', () => new THREE.MeshStandardMaterial({ color: 0x1d2027, roughness: 0.95 }));
      t.back = new THREE.Mesh(this.plateGeo, [side, top, side]);
      t.back.castShadow = true;
      t.back.position.set(t.x, 0, t.z);
      this.tileGroup.add(t.back);
    }
    return t.back;
  }

  // Where every zone, number and the Raiders are `el` ms into the layout.
  applyBuild(el) {
    const b = this.build;
    const P = b && b.plan;
    const prog = (start, dur) => (P ? Math.max(0, Math.min(1, (el - start) / dur)) : 1);
    const pop = (q) => (q >= 1 ? 1 : q <= 0 ? 0 : 1 + 2.4 * (q - 1) ** 3 + 1.4 * (q - 1) ** 2);
    (this.tiles || []).forEach((t, i) => {
      if (!t) return;
      const k = b && b.laid ? b.laid[i] : undefined;
      if (k === undefined) {
        t.grp.visible = true;
        t.grp.scale.set(1, 1, 1);
        t.grp.position.y = 0;
        if (t.back) t.back.visible = false;
      } else {
        // falls face down, flips over (the back turns edge-on, then the zone turns up)
        const start = k * P.tileGap;
        const half = P.flipMs / 2;
        const d = prog(start, P.dropMs);
        const f1 = prog(start + P.dropMs, half);
        const f2 = prog(start + P.dropMs + half, half);
        const back = this.backFor(t);
        back.visible = d > 0 && f1 < 1;
        back.position.y = (1 - bounce(d)) * 1.4;
        back.scale.set(Math.max(0.001, Math.cos(f1 * Math.PI / 2)), 1, 1);
        back.rotation.y = (1 - ease(d)) * 0.5;
        t.grp.visible = f2 > 0;
        t.grp.position.y = 0;
        t.grp.scale.set(Math.max(0.001, Math.sin(f2 * Math.PI / 2)), 1, 1);
      }
      if (!t.numbered) {
        t.tok.visible = !t.res && !t.gen && t.grp.visible; // a Dead Zone's sign shows with the zone
        t.tok.userData.pop = 1;
      } else if (b && b.numbers) {
        const q = prog(P.tokensAt + (b.order[i] || 0) * P.tokenGap, P.tokenMs);
        t.tok.visible = q > 0;
        t.tok.userData.pop = pop(q);
      } else {
        t.tok.visible = true;
        t.tok.userData.pop = 1;
      }
      if (t.badge) t.badge.visible = t.grp.visible;
    });
    if (this.raiders) {
      const q = b && b.numbers ? prog(P.raidersAt, P.raidersMs) : 1;
      this.raiders.obj.visible = q > 0;
      this.raiders.drop = (1 - bounce(q)) * 1.6;
    }
    if (b && el >= P.total) this.build = null;
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---------------------------------------------------------------- effects

  animate(ms) {
    this.animUntil = Math.max(this.animUntil, now() + ms);
    this.invalidate();
  }

  dropIn(obj, y) {
    const t0 = now();
    obj.position.y = y + 1.2;
    this.anims.push((t) => {
      const k = Math.min(1, (t - t0) / 520);
      obj.position.y = y + (1 - bounce(k)) * 1.2;
      return k < 1;
    });
    this.animate(600);
  }

  growIn(obj) {
    const t0 = now();
    const sx = obj.scale.x;
    obj.scale.x = 0.01;
    this.anims.push((t) => {
      const k = Math.min(1, (t - t0) / 420);
      obj.scale.x = Math.max(0.01, sx * ease(k));
      return k < 1;
    });
    this.animate(500);
  }

  syncFlash(set) {
    for (const i of set) {
      if (this.flashing.has(i) || !this.tiles || !this.tiles[i]) continue;
      this.flashing.add(i);
      const t = this.tiles[i];
      const color = new THREE.Color(t.held ? '#ff3b3b' : t.color);
      const pulse = new THREE.Mesh(this.hexFill || (this.hexFill = new THREE.CircleGeometry(PLATE_R * 0.98, 6).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      pulse.position.set(t.x, PLATE_H + 0.02, t.z);
      this.fxGroup.add(pulse);
      const beam = this.glow(color, 2.4, 0.9);
      beam.position.set(t.x, PLATE_H + 0.03, t.z);
      this.fxGroup.add(beam);
      const t0 = now();
      this.anims.push((tm) => {
        const k = Math.min(1, (tm - t0) / 1400);
        pulse.material.opacity = 0.55 * (1 - k);
        beam.material.opacity = 0.9 * (1 - k);
        t.rimMat.color.copy(color).lerp(new THREE.Color(0xffffff), 0.6 * (1 - k));
        t.tok.userData.pulse = 1 + 0.28 * Math.sin(Math.min(1, k * 2.2) * Math.PI);
        if (t.badge) t.badge.userData.pulse = t.tok.userData.pulse;
        if (k >= 1) {
          t.tok.userData.pulse = 1;
          if (t.badge) t.badge.userData.pulse = 1;
          this.fxGroup.remove(pulse, beam);
          pulse.material.dispose();
          beam.material.dispose();
          t.rimMat.color.set(t.held ? '#ff3b3b' : t.color);
          this.flashing.delete(i);
        }
        return k < 1;
      });
      this.animate(1450);
    }
  }

  // ---------------------------------------------------------------- spots you can tap

  setSpots(mode, ids) {
    const key = `${mode}|${ids.join(',')}`;
    if (key === this.spotsKey) return;
    this.spotsKey = key;
    this.spotGroup.clear();
    this.spots = [];
    this.hover = null;
    this.spotKind = null;
    if (!mode || !ids.length || !this.T) return;
    const T = this.T;
    const amber = 0xffb020;
    if (mode === 'camp' || mode === 'stronghold' || mode === 'ns') {
      this.spotKind = 'v';
      const up = mode !== 'camp'; // a big ring round a camp that's already there
      const ringGeo = up ? (this.upRing || (this.upRing = new THREE.RingGeometry(0.36, 0.44, 40).rotateX(-Math.PI / 2))) : (this.vRing || (this.vRing = new THREE.RingGeometry(0.13, 0.2, 32).rotateX(-Math.PI / 2)));
      const dotGeo = this.vDot || (this.vDot = new THREE.CircleGeometry(0.13, 28).rotateX(-Math.PI / 2));
      for (const id of ids) {
        const p = T.verts[id];
        const grp = new THREE.Group();
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: up ? 0xfff3b0 : amber, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        grp.add(ring);
        if (!up) {
          const dot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: amber, transparent: true, opacity: 0.25, depthTest: false, depthWrite: false, toneMapped: false }));
          dot.userData.dim = true;
          grp.add(dot);
        }
        grp.position.set(p.x * U, TOP + (up ? 0.1 : 0.03), p.y * U);
        grp.userData.outer = up ? 0.44 : 0.2;
        grp.renderOrder = 20;
        grp.traverse((o) => { o.renderOrder = 20; });
        this.spotGroup.add(grp);
        this.spots.push({ id, obj: grp, pts: [new THREE.Vector3(p.x * U, TOP, p.y * U)] });
      }
    } else if (mode === 'route') {
      this.spotKind = 'e';
      for (const id of ids) {
        const e = T.edges[id];
        const A = new THREE.Vector3(T.verts[e.a].x * U, TOP, T.verts[e.a].y * U);
        const B = new THREE.Vector3(T.verts[e.b].x * U, TOP, T.verts[e.b].y * U);
        const len = A.distanceTo(B);
        const bar = new THREE.Mesh(this.eBar || (this.eBar = new THREE.PlaneGeometry(1, 0.15).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color: amber, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        bar.scale.x = len * 0.62;
        bar.position.set((A.x + B.x) / 2, TOP + 0.04, (A.z + B.z) / 2);
        bar.rotation.y = -Math.atan2(B.z - A.z, B.x - A.x);
        bar.renderOrder = 20;
        this.spotGroup.add(bar);
        this.spots.push({ id, obj: bar, pts: [A.clone().lerp(B, 0.2), A.clone().lerp(B, 0.8)] });
      }
    } else if (mode === 'raiders' || mode === 'layout' || mode === 'rd-down' || mode === 'rd-block') {
      this.spotKind = 'h';
      const lay = mode === 'layout' || mode === 'rd-block';
      const geo = this.hRing || (this.hRing = hexRing(PLATE_R * 0.78, PLATE_R * 0.9));
      for (const id of ids) {
        const h = T.hexes[id];
        const ring = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: lay ? amber : 0xff3b3b, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        ring.position.set(h.x * U, lay ? 0.03 : PLATE_H + 0.02, h.y * U);
        ring.renderOrder = 20;
        this.spotGroup.add(ring);
        this.spots.push({ id, obj: ring, pts: [new THREE.Vector3(h.x * U, PLATE_H, h.y * U)] });
      }
    }
    this.invalidate();
  }

  // The glowing spots breathe, and never get smaller on screen than a fingertip can find:
  // zoomed out on a phone, a camp ring is at least ~18px across and a route bar ~6px thick.
  pulseSpots(t) {
    if (!this.spots.length) return false;
    const k = 0.5 + 0.5 * Math.sin(t / 170);
    this.camera.updateMatrixWorld();
    for (const s of this.spots) {
      const hot = this.hover === s;
      const base = this.spotKind === 'h' ? 0.45 : 0.7;
      s.obj.traverse((o) => {
        if (o.material) o.material.opacity = o.userData.dim ? 0.22 + 0.16 * k : base + 0.3 * k;
      });
      if (this.spotKind === 'v') {
        const outer = s.obj.userData.outer || 0.2;
        const grow = Math.max(1, 9 / (outer * this.pxPerUnit(s.obj.position)));
        s.obj.scale.setScalar(grow * (hot ? 1.3 : 1) * (1 + 0.12 * k));
      } else if (this.spotKind === 'e') {
        const grow = Math.max(1, 6 / (0.15 * this.pxPerUnit(s.obj.position)));
        s.obj.scale.z = grow * (hot ? 1.6 : 1);
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- input

  setupInput() {
    const el = this.canvas;
    const down = new Map();
    let multi = false;
    el.addEventListener('pointerdown', (e) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now() });
      if (down.size > 1) multi = true;
    });
    const up = (e) => {
      const d = down.get(e.pointerId);
      down.delete(e.pointerId);
      const wasMulti = multi;
      if (!down.size) multi = false;
      if (!d || wasMulti || e.type === 'pointercancel') return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || now() - d.t > 600) return;
      const hit = this.pick(e.clientX, e.clientY);
      if (hit && this.onPick) this.onPick(hit);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const s = this.nearest(e.clientX, e.clientY);
      if (s !== this.hover) {
        this.hover = s;
        el.style.cursor = s ? 'pointer' : '';
        this.invalidate();
      }
    });
  }

  screenOf(p) {
    const r = this.canvas.getBoundingClientRect();
    const v = p.clone().project(this.camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, behind: v.z > 1 };
  }

  // Where a zone's centre is on screen right now (cards fly out of it when it pays).
  hexScreen(id) {
    const h = this.T && this.T.hexes[id];
    if (!h || !this.holder) return null;
    this.camera.updateMatrixWorld();
    const p = this.screenOf(new THREE.Vector3(h.x * U, TOP + 0.08, h.y * U));
    return p.behind ? null : p;
  }

  // Where a map point (board px, the same space the flat map draws in) is on screen right now.
  mapScreen(x, y) {
    if (!this.holder) return null;
    this.camera.updateMatrixWorld();
    const p = this.screenOf(new THREE.Vector3(x * U, TOP + 0.12, y * U));
    return p.behind ? null : p;
  }

  // Pixels per world unit at a point (how big things look there).
  pxPerUnit(p) {
    const d = p.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    return this.size.h / 2 / (Math.tan((this.camera.fov * Math.PI) / 360) * Math.max(0.1, -d));
  }

  nearest(cx, cy) {
    if (!this.spots.length) return null;
    let best = null;
    let bestD = Infinity;
    for (const s of this.spots) {
      let d;
      if (this.spotKind === 'e') {
        const a = this.screenOf(s.pts[0]);
        const b = this.screenOf(s.pts[1]);
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((cx - a.x) * vx + (cy - a.y) * vy) / (vx * vx + vy * vy || 1)));
        d = Math.hypot(cx - (a.x + vx * t), cy - (a.y + vy * t));
      } else {
        const a = this.screenOf(s.pts[0]);
        d = Math.hypot(cx - a.x, cy - a.y);
      }
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    const unit = this.pxPerUnit(best.pts[0]);
    const reach = this.spotKind === 'h' ? unit * 0.85 : Math.max(26, unit * (this.spotKind === 'v' ? 0.42 : 0.3));
    return bestD <= reach ? best : null;
  }

  pick(cx, cy) {
    const s = this.nearest(cx, cy);
    return s ? { kind: this.spotKind, id: s.id } : null;
  }

  // ---------------------------------------------------------------- camera

  camDir() {
    const a = this.controls.getAzimuthalAngle();
    return { dx: Math.sin(a), dz: Math.cos(a), a };
  }

  // The camera distance that shows the whole city with the default tilt, looking from
  // whichever side shows it bigger (a tall map turns sideways on a wide screen).
  // Works out the "whole city" view for this screen size. It tries camera spots to find one that
  // fits, then puts the camera back exactly where the player left it (zoom, angle and all), so a
  // change in the board's size (the dice bar coming up, a longer status line) never resets their view.
  fit() {
    const T = this.T;
    if (!T) return;
    const keepPos = this.camera.position.clone();
    const keepRot = this.camera.quaternion.clone();
    try { this.fitHome(T); } finally {
      this.camera.position.copy(keepPos);
      this.camera.quaternion.copy(keepRot);
      this.camera.updateMatrixWorld();
    }
  }

  fitHome(T) {
    const pts = [];
    for (const p of T.verts) pts.push(new THREE.Vector3(p.x * U, 0, p.y * U), new THREE.Vector3(p.x * U, 0.5, p.y * U));
    for (const p of T.ports) {
      const len = Math.hypot(p.x, p.y);
      const x = (p.x / len) * (len + 6) * U;
      const z = (p.y / len) * (len + 6) * U;
      // the post's footprint, and the sign above it (about a unit wide on a phone)
      for (const [dx, dz] of [[0.32, 0.32], [-0.32, 0.32], [0.32, -0.32], [-0.32, -0.32]]) pts.push(new THREE.Vector3(x + dx, 0, z + dz));
      pts.push(new THREE.Vector3(x - 0.5, 0.78, z), new THREE.Vector3(x + 0.5, 0.78, z));
    }
    const cam = this.camera;
    const polar = polarFor(this.size.w / this.size.h);
    const fitsAt = (target, dir, d) => {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      const m = 0.97;
      return pts.every((p) => { const q = p.clone().project(cam); return Math.abs(q.x) <= m && Math.abs(q.y) <= m; });
    };
    let best = null;
    for (const az of [0, Math.PI / 2]) {
      const dir = new THREE.Vector3(Math.sin(az) * Math.sin(polar), Math.cos(polar), Math.cos(az) * Math.sin(polar));
      const target = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)).multiplyScalar(0.15 + polar * 0.3);
      let lo = 2;
      let hi = 80;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (fitsAt(target, dir, mid)) hi = mid; else lo = mid;
      }
      if (!best || hi < best.dist * 0.97) best = { target, dist: hi, dir };
    }
    this.home = best;
    const c = this.controls;
    c.minDistance = Math.max(2.2, best.dist * 0.28);
    c.maxDistance = best.dist * 1.5;
  }

  applyDefaultView() {
    if (!this.home) return;
    this.stopCameraTween();
    const { target, dist, dir } = this.home;
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(dir, dist);
    this.controls.update();
    this.onCamera();
  }

  stopCameraTween() {
    if (this.camTween) this.camTween.stop = true;
    this.camTween = null;
  }

  tweenCamera(toTarget, toPos, ms = 650) {
    this.stopCameraTween();
    const fromT = this.controls.target.clone();
    const fromP = this.camera.position.clone().sub(fromT);
    const toP = toPos.clone().sub(toTarget);
    const s0 = new THREE.Spherical().setFromVector3(fromP);
    const s1 = new THREE.Spherical().setFromVector3(toP);
    let dTheta = s1.theta - s0.theta;
    while (dTheta > Math.PI) dTheta -= Math.PI * 2;
    while (dTheta < -Math.PI) dTheta += Math.PI * 2;
    const t0 = now();
    const tw = { stop: false };
    this.camTween = tw;
    this.anims.push((t) => {
      if (tw.stop) return false;
      const k = ease(Math.min(1, (t - t0) / ms));
      const s = new THREE.Spherical(s0.radius + (s1.radius - s0.radius) * k, s0.phi + (s1.phi - s0.phi) * k, s0.theta + dTheta * k);
      this.controls.target.lerpVectors(fromT, toTarget, k);
      this.camera.position.setFromSpherical(s).add(this.controls.target);
      this.controls.update();
      return k < 1;
    });
    this.animate(ms + 50);
  }

  resetView() {
    if (!this.home) return;
    this.userMoved = false;
    const { target, dist, dir } = this.home;
    this.tweenCamera(target.clone(), target.clone().addScaledVector(dir, dist));
  }

  // Swing the camera around the city by 60°.
  turn(step = 1) {
    const t = this.controls.target.clone();
    const off = this.camera.position.clone().sub(t);
    const s = new THREE.Spherical().setFromVector3(off);
    s.theta += (step * Math.PI) / 3;
    this.userMoved = true;
    this.tweenCamera(t, new THREE.Vector3().setFromSpherical(s).add(t), 600);
  }

  clampCamera() {
    const c = this.controls;
    const lim = (this.boardR || 4) * 0.9;
    const t = c.target;
    const d = Math.hypot(t.x, t.z);
    if (d > lim) {
      const k = lim / d;
      const dx = t.x * k - t.x;
      const dz = t.z * k - t.z;
      t.x += dx;
      t.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }
    t.y = 0;
  }

  onCamera() {
    this.clampCamera();
    const dist = this.camera.position.distanceTo(this.controls.target);
    this.scene.fog.near = dist + (this.boardR || 4) * 0.35;
    this.scene.fog.far = dist + (this.boardR || 4) + 9;
    this.invalidate();
  }

  // Numbers, signs and the Raiders keep facing you as the camera swings around.
  billboards() {
    if (!this.T) return;
    this.camera.updateMatrixWorld();
    const { dx, dz } = this.camDir();
    for (const tok of this.tokens) {
      const u = tok.userData;
      tok.position.set(u.x + dx * 0.5, PLATE_H + 0.3, u.z + dz * 0.5);
      const px = this.pxPerUnit(tok.position);
      const want = Math.min(52, Math.max(25, px * 0.46));
      tok.scale.setScalar(Math.max(0.0001, (want / px) * u.pulse * (u.pop ?? 1)));
    }
    // the badge sits on the number's spot; it rises to sit just above the number as that pops on
    for (const b of this.badges || []) {
      const u = b.userData;
      b.position.copy(u.tok.position);
      const px = this.pxPerUnit(b.position);
      const tokPx = Math.min(52, Math.max(25, px * 0.46));
      const want = tokPx * 0.78;
      const up = u.tok.visible ? Math.min(1, u.tok.userData.pop ?? 1) : 0;
      b.center.set(0.5, 0.5 - up * ((tokPx * 0.5 + want * 0.42) / want));
      b.scale.setScalar(Math.max(0.0001, (want / px) * u.pulse));
    }
    for (const s of this.signs) {
      const u = s.userData;
      s.position.set(u.x, 0.78, u.z);
      const px = this.pxPerUnit(s.position);
      const w = Math.min(64, Math.max(40, px * 0.62));
      const k = Math.max(0.0001, s.userData.pop ?? 1);
      s.scale.set((w / px) * k, (w / px) * (112 / 256) * k, 1);
    }
    if (this.raiders) {
      const k = this.raiders.from === null ? 1 : Math.min(1, (now() - this.raiders.t0) / 600);
      if (k >= 1) this.raiders.from = null;
      this.placeRaiders(k);
    }
  }

  // ---------------------------------------------------------------- Night Shift's night

  // 0 = day, 1 = full night: the lights drop to a cold blue and a flashlight sweeps the city.
  setNight(level) {
    if (level === this.nightTarget || (this.nightTarget === undefined && !level)) return;
    this.nightFrom = this.nightLevel || 0;
    this.nightTarget = level;
    this.nightT0 = now();
    if (level > 0 && !this.torch) {
      const torch = new THREE.SpotLight(0xfff0c4, 0, 0, 0.42, 0.6, 1.2);
      this.scene.add(torch, torch.target);
      this.torch = torch;
    }
    this.invalidate();
  }

  nightTick(t) {
    if (this.nightTarget === undefined) return false;
    const k = Math.min(1, (t - this.nightT0) / 1400);
    const L = this.nightFrom + (this.nightTarget - this.nightFrom) * k * k * (3 - 2 * k);
    this.nightLevel = L;
    this.hemi.intensity = 0.65 - 0.5 * L;
    this.hemi.color.setHex(0xb7c8ff).lerp(NIGHT_SKY, L);
    this.moon.intensity = 1.9 - 1.5 * L;
    this.renderer.toneMappingExposure = 0.86 - 0.1 * L;
    this.scene.environmentIntensity = 0.2 * (1 - 0.7 * L);
    let sweeping = false;
    if (this.torch) {
      const lit = L > 0.6 ? (L - 0.6) / 0.4 : 0;
      const r = this.boardR || 4;
      const a = t * 0.00045;
      this.torch.intensity = 45 * lit;
      this.torch.position.set(Math.cos(a) * r * 1.1, 3.4, Math.sin(a) * r * 1.1);
      this.torch.target.position.set(Math.cos(a * 1.9 + 1) * r * 0.5, 0, Math.sin(a * 1.3 + 2) * r * 0.5);
      sweeping = lit > 0;
    }
    return k < 1 || sweeping;
  }

  // ---------------------------------------------------------------- drawing

  invalidate() {
    if (!this.raf && this.holder) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  frame() {
    this.raf = 0;
    if (!this.holder) return;
    const t = now();
    const moving = this.controls.update();
    this.anims = this.anims.filter((fn) => fn(t));
    if (this.build) this.applyBuild(t - this.build.t0);
    this.billboards();
    const pulsing = this.pulseSpots(t);
    const night = this.nightTick(t);
    const gen = this.gen ? this.gen.tick(t) : false;
    const marks = this.marksTick(t);
    if (this.anims.length) this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    if (moving || pulsing || night || gen || marks || this.anims.length || t < this.animUntil) this.invalidate();
  }

  // ---------------------------------------------------------------- Night Shift: the generator and dawn

  // The generator fills as the crews feed it, glows at night, and throws sparks when sabotaged.
  syncGenerator(v) {
    if (!this.gen) return;
    const ns = v.ns;
    if (!ns) return;
    this.gen.setFill(ns.power / ns.target);
    this.gen.setNight(this.nightTarget || 0);
    if (this.genPower !== undefined && ns.power < this.genPower) this.gen.spark(now());
    this.genPower = ns.power;
  }

  // At dawn (and through the vote), a marker at every camp that was hit last night:
  // a smashed window where a raid got in, a shield where a guard or a deadbolt stopped it.
  syncMarks(v, T) {
    const ns = v.ns;
    const rep = ns && ['dawn', 'vote'].includes(v.phase) && v.status === 'playing' ? ns.reports[ns.reports.length - 1] : null;
    const key = rep ? `${rep.night}|${rep.raids.map((r) => `${r.spot}${r.locked ? 'l' : r.blocked ? 'b' : 'r'}`).join(',')}` : '';
    if (key === this.marksKey) return;
    this.marksKey = key;
    if (!this.markGroup) { this.markGroup = new THREE.Group(); this.root.add(this.markGroup); }
    for (const m of this.markGroup.children) m.material.dispose();
    this.markGroup.clear();
    this.marks = [];
    if (!rep) return;
    const t0 = now();
    rep.raids.forEach((r, k) => {
      if (r.spot === null || r.spot === undefined || !T.verts[r.spot]) return;
      const p = T.verts[r.spot];
      const kind = r.locked || r.blocked ? 'held' : 'hit';
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex(kind), depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }));
      sp.renderOrder = 15;
      sp.userData = { x: p.x * U, z: p.y * U, t0: t0 + k * 250 };
      this.markGroup.add(sp);
      this.marks.push(sp);
    });
  }

  // Raiders mode: a shack on every hideout the gang holds, and the crews' roadblocks
  // (tyres and chain, ringed in the crew's colour). Sprites, so they face the camera.
  syncGang(v, T) {
    const rd = v.rd;
    const laid = rd && v.tiles.every(Boolean);
    const key = laid ? `${rd.hideouts.join(',')}|${Object.entries(rd.blocks).map(([h, p]) => `${h}:${p}`).join(',')}` : '';
    if (key === this.gangKey) return;
    this.gangKey = key;
    if (!this.gangGroup) { this.gangGroup = new THREE.Group(); this.root.add(this.gangGroup); }
    for (const m of this.gangGroup.children) m.material.dispose();
    this.gangGroup.clear();
    if (!laid) return;
    const sprite = (tex, size) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      sp.scale.setScalar(size);
      sp.renderOrder = 12;
      this.gangGroup.add(sp);
      return sp;
    };
    for (const hx of rd.hideouts) {
      const h = T.hexes[hx];
      if (!h) continue;
      const lair = rd.lairs.includes(hx);
      const sp = sprite(gangTex('hideout'), lair ? 0.95 : 0.8);
      sp.position.set(h.x * U, TOP + (lair ? 0.5 : 0.42), h.y * U - 0.28);
    }
    for (const [hx, p] of Object.entries(rd.blocks)) {
      const h = T.hexes[hx];
      if (!h) continue;
      const sp = sprite(gangTex('roadblock', colorHex(v.players[p].color)), 0.5);
      sp.position.set(h.x * U + 0.46, TOP + 0.3, h.y * U + 0.12);
    }
    this.invalidate();
  }

  marksTick(t) {
    if (!this.marks || !this.marks.length) return false;
    let busy = false;
    for (const sp of this.marks) {
      const u = sp.userData;
      const k = Math.max(0, Math.min(1, (t - u.t0) / 450));
      if (k < 1) busy = true;
      const bob = 0.04 * Math.sin(t / 320 + u.x);
      sp.position.set(u.x, TOP + 0.42 + bob + (1 - k) * 0.6, u.z);
      const px = this.pxPerUnit(sp.position);
      const want = Math.min(56, Math.max(30, px * 0.5));
      sp.scale.setScalar(Math.max(0.0001, (want / px) * (k < 1 ? bounce(k) : 1)));
      sp.material.opacity = k;
    }
    return busy || true; // they bob gently while they're up
  }
}

const GEN_MODEL = 'generator';

// The hideout shack and the roadblock, from the art (drawn badges until it loads, or if it's missing).
const gangCache = {};
function gangTex(kind, ring = null) {
  const key = `${kind}|${ring || ''}`;
  if (gangCache[key]) return gangCache[key];
  const url = art(kind === 'hideout' ? 'ic-hideout' : 'ic-roadblock');
  const img = url && typeof Image !== 'undefined' ? new Image() : null;
  const draw = (g, w, h) => {
    g.clearRect(0, 0, w, h);
    if (ring) {
      g.beginPath();
      g.arc(w / 2, h / 2, w / 2 - 8, 0, Math.PI * 2);
      g.fillStyle = 'rgba(10,12,16,.82)';
      g.fill();
      g.lineWidth = 10;
      g.strokeStyle = ring;
      g.stroke();
    }
    if (img && img.complete && img.naturalWidth) {
      const pad = ring ? 30 : 0;
      g.drawImage(img, pad, pad, w - pad * 2, h - pad * 2);
    } else if (kind === 'hideout') {
      g.fillStyle = '#5a3a2a';
      g.strokeStyle = '#ff3b3b';
      g.lineWidth = 8;
      g.beginPath(); g.moveTo(48, 200); g.lineTo(48, 110); g.lineTo(128, 50); g.lineTo(208, 110); g.lineTo(208, 200); g.closePath();
      g.fill(); g.stroke();
    } else {
      g.fillStyle = '#222';
      g.fillRect(70, 110, 116, 40);
    }
  };
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'), 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  gangCache[key] = t;
  if (img) {
    img.decoding = 'async';
    img.onload = () => { draw(c.getContext('2d'), 256, 256); t.needsUpdate = true; if (instance) instance.invalidate(); };
    img.src = url;
  }
  return t;
}

// The dawn markers: a smashed window (red) or a held door (shield, amber).
const markCache = {};
function markTex(kind) {
  if (markCache[kind]) return markCache[kind];
  const t = canvasTex(128, 128, (g) => {
    const hit = kind === 'hit';
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.fillStyle = hit ? 'rgba(40,6,8,.94)' : 'rgba(30,24,6,.94)';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = hit ? '#ff3b3b' : '#ffb020';
    g.stroke();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (hit) {
      // a window frame, smashed
      g.strokeStyle = '#ffd9d9';
      g.lineWidth = 5;
      g.strokeRect(36, 34, 56, 60);
      g.beginPath();
      g.moveTo(64, 34); g.lineTo(64, 94); g.moveTo(36, 64); g.lineTo(92, 64);
      g.stroke();
      g.strokeStyle = '#ff3b3b';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(58, 58); g.lineTo(44, 40); g.moveTo(58, 58); g.lineTo(84, 44); g.moveTo(58, 58);
      g.lineTo(80, 86); g.moveTo(58, 58); g.lineTo(40, 82); g.moveTo(58, 58); g.lineTo(52, 92);
      g.stroke();
    } else {
      // a shield
      g.fillStyle = '#ffb020';
      g.beginPath();
      g.moveTo(64, 30); g.lineTo(92, 40); g.lineTo(90, 68); g.quadraticCurveTo(84, 88, 64, 98);
      g.quadraticCurveTo(44, 88, 38, 68); g.lineTo(36, 40); g.closePath();
      g.fill();
      g.strokeStyle = '#2a2006';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(50, 64); g.lineTo(61, 75); g.lineTo(79, 52);
      g.stroke();
    }
  });
  markCache[kind] = t;
  return t;
}

const NIGHT_SKY = new THREE.Color(0x52669e);

let instance = null;
let failed = null;
const progress = { done: 0, total: BASE_MODELS.length };

// How many of the city's models have arrived (for a loading bar).
export const loadProgress = () => ({ ...progress });

// The 3D board for this page, created once. Rejects when WebGL or the models are missing.
export async function loadBoard3D() {
  if (failed) throw failed;
  try {
    if (!instance) instance = new Board3D();
    const ok = await instance.ready;
    if (!ok) throw new Error('3D models are missing');
    return instance;
  } catch (err) {
    failed = err;
    instance = null;
    throw err;
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
  } catch {
    return false;
  }
}
