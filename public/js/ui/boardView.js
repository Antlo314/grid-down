// Draws the city as one SVG string from a game view, for any rules pack.
//   boardSVG(view, { mode, spots, flash:Set<hex>, newest }) → '<svg …>'
// Tappable things carry data-v (intersection), data-e (street) or data-h (zone).

import { PIPS, PLAYER_COLORS, colorHex, HEX_SIZE } from '../shared/board.js';
import { rulesOf, topoOf } from '../shared/engine.js';
import { ICON_PATHS } from './icons.js';

const f = (n) => Math.round(n * 10) / 10;

function hexPoints(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i);
    pts.push(`${f(cx + size * Math.cos(a))},${f(cy + size * Math.sin(a))}`);
  }
  return pts.join(' ');
}

const tint = (id, color, a = 0.36) =>
  `<radialGradient id="${id}" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="${color}" stop-opacity="${a}"/><stop offset=".6" stop-color="${color}" stop-opacity="${a / 3.5}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;

// ------------------------------------------------------------------ per-map parts (cached)

const mapCache = new Map();
function mapParts(T) {
  if (mapCache.has(T.key)) return mapCache.get(T.key);
  const xs = [...T.verts.map((v) => v.x), ...T.ports.map((p) => p.x)];
  const ys = [...T.verts.map((v) => v.y), ...T.ports.map((p) => p.y)];
  const minX = Math.min(...xs) - 28;
  const minY = Math.min(...ys) - 18;
  const viewBox = `${f(minX)} ${f(minY)} ${f(Math.max(...xs) + 28 - minX)} ${f(Math.max(...ys) + 18 - minY)}`;

  // The ring road around the city: the coastline pushed outward.
  const outer = T.verts.map((v, id) => ({ v, id })).filter(({ v }) => v.hexes.length < 3);
  outer.sort((a, b) => Math.atan2(a.v.y, a.v.x) - Math.atan2(b.v.y, b.v.x));
  const pts = outer.map(({ v }) => {
    const len = Math.hypot(v.x, v.y);
    const k = (len + 17) / len;
    return `${f(v.x * k)},${f(v.y * k)}`;
  }).join(' ');
  const ring = `<g class="ring"><polygon class="ring-road" points="${pts}"/><polygon class="ring-line" points="${pts}"/></g>`;

  const streets = `<g class="streets">${T.hexes.map((h) => `<polygon points="${hexPoints(h.x, h.y, HEX_SIZE + 2)}"/>`).join('')}</g>
<g class="lanes">${T.edges.map((e) => `<line x1="${f(T.verts[e.a].x)}" y1="${f(T.verts[e.a].y)}" x2="${f(T.verts[e.b].x)}" y2="${f(T.verts[e.b].y)}"/>`).join('')}</g>`;

  const parts = { viewBox, ring, streets };
  mapCache.set(T.key, parts);
  return parts;
}

// Small city blocks inside a zone, the same layout every game.
const blockCache = new Map();
export function blocksSVG(i) {
  if (blockCache.has(i)) return blockCache.get(i);
  let seed = (i + 3) * 9301;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const out = [];
  for (const [x, y] of [[-30, -8], [26, -10], [-22, 24], [24, 22], [-4, 34], [0, -38]]) {
    if (rnd() < 0.25) continue;
    const w = 9 + Math.round(rnd() * 8);
    const h = 7 + Math.round(rnd() * 8);
    out.push(`<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="1.5"/>`);
  }
  const g = `<g class="blk">${out.join('')}</g>`;
  blockCache.set(i, g);
  return g;
}

const defsCache = new Map();
export function defsFor(R) {
  if (defsCache.has(R.id)) return defsCache.get(R.id);
  const d = `<defs>
${Object.entries(R.zones).map(([id, z]) => tint(`g-${id}`, z.color, z.makes ? 0.26 : 0.18)).join('')}
${PLAYER_COLORS.map((c) => `<radialGradient id="light-${c.id}"><stop offset="0" stop-color="${c.hex}" stop-opacity=".75"/><stop offset=".45" stop-color="${c.hex}" stop-opacity=".24"/><stop offset="1" stop-color="${c.hex}" stop-opacity="0"/></radialGradient>`).join('')}
<radialGradient id="raid-glow"><stop offset="0" stop-color="#ff2b2b" stop-opacity=".55"/><stop offset="1" stop-color="#ff2b2b" stop-opacity="0"/></radialGradient>
<pattern id="hazard" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="11" fill="#ff3b3b" opacity=".16"/></pattern>
<filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>`;
  defsCache.set(R.id, d);
  return d;
}

const iconPath = (name) => ICON_PATHS[name] || ICON_PATHS.box;

function zoneIcon(icon, color) {
  return `<g class="zone-ic" transform="translate(0,-17) scale(1.22)" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-12,-12)">${iconPath(icon)}</g></g>`;
}

export function chip(num, held) {
  const hot = num === 6 || num === 8;
  const pips = PIPS[num] || 0;
  let dots = '';
  for (let k = 0; k < pips; k++) dots += `<circle cx="${f((k - (pips - 1) / 2) * 3.4)}" cy="8.6" r="1.25"/>`;
  return `<g class="chip${hot ? ' hot' : ''}${held ? ' held' : ''}" transform="translate(0,14)"><circle class="chip-bg" r="14.5"/><text y="3.2">${num}</text><g class="pips">${dots}</g></g>`;
}

export function portBadgeSVG(R, type) {
  const any = type === 'any';
  const res = any ? null : R.resources[type];
  const color = any ? '#ffb020' : res.color;
  const label = any ? `${R.config.anyPortRate}:1` : `${R.config.portRate}:1`;
  const ic = any
    ? `<text class="port-any" x="-11" y="4.3">?</text>`
    : `<g transform="translate(-19.5,-7.5) scale(.62)" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${iconPath(res.icon)}</g>`;
  return `<rect x="-24" y="-12.5" width="48" height="25" rx="12.5" stroke="${color}"/>${ic}<text class="port-rate" x="7.5" y="4.6" fill="${color}">${label}</text>`;
}

function portBadge(R, T, port, slot) {
  const e = T.edges[slot.edge];
  const A = T.verts[e.a];
  const B = T.verts[e.b];
  return `<g class="port">
<line class="dock" x1="${f(slot.x)}" y1="${f(slot.y)}" x2="${f(A.x)}" y2="${f(A.y)}"/>
<line class="dock" x1="${f(slot.x)}" y1="${f(slot.y)}" x2="${f(B.x)}" y2="${f(B.y)}"/>
<g transform="translate(${f(slot.x)},${f(slot.y)})">${portBadgeSVG(R, port.type)}</g>
</g>`;
}

// One zone tile, centered on 0,0. i picks the city-block layout.
// build: { tile, token } delays (ms) while the city is being laid out at the start.
export function tileSVG(R, t, i, { held = false, flash = false, build = null } = {}) {
  const z = R.zones[t.zone] || { color: '#888', icon: 'box', name: '' };
  const dead = !t.res;
  const poly = hexPoints(0, 0, HEX_SIZE * 0.9);
  const body = `<polygon class="tile-base" points="${poly}"/>
${blocksSVG(i)}
<polygon class="tile-tint" points="${poly}" fill="url(#g-${t.zone})"/>
${dead ? `<polygon points="${poly}" fill="url(#hazard)"/>` : ''}
${held ? `<polygon class="tile-held" points="${poly}"/>` : ''}
${flash ? `<polygon class="tile-flash" points="${poly}" fill="${held ? '#ff3b3b' : z.color}"/>` : ''}
<polygon class="tile-rim" points="${poly}" stroke="${z.color}"/>
${zoneIcon(z.icon, z.color)}`;
  const mark = dead ? `<text class="dz" y="18">${z.name.toUpperCase()}</text>` : chip(t.num, held);
  if (!build) return `${body}\n${mark}`;
  return `<g class="b-tile" style="--bd:${Math.round(build.tile)}ms">${body}</g><g class="b-mark" style="--bd:${Math.round(build.token)}ms">${mark}</g>`;
}

// Crew pieces, centered on their spot.
export const campSVG = (c, isNew = false) => `<g class="piece camp${isNew ? ' new' : ''}"><path class="pc" d="M-12 10V-1.5L0-12l12 10.5V10z" fill="${c}"/><rect class="door" x="-3.6" y="2" width="7.2" height="8" rx="1"/></g>`;
export const strongholdSVG = (c, isNew = false) => `<g class="piece stronghold${isNew ? ' new' : ''}"><path class="pc" fill="${c}" d="M-15 12V-3h5v-5h5v-7h10v7h5v5h5v15z"/><g class="win"><rect x="-2.5" y="-11" width="5" height="4"/><rect x="-10.5" y="1" width="5" height="4"/><rect x="-2.5" y="1" width="5" height="4"/><rect x="5.5" y="1" width="5" height="4"/></g></g>`;
export const raidersSVG = () => `<circle class="r-glow" r="30" fill="url(#raid-glow)"/><circle class="r-base" r="15.5"/><path class="hood" d="M-10.5 11.5C-11-1-7-11.5 0-11.5S11-1 10.5 11.5z"/><ellipse class="face" cx="0" cy="-.5" rx="5.6" ry="6.6"/><path class="eyes" d="M-3.6-2.2h2.4M1.2-2.2h2.4"/>`;
export const routeSVG = (x1, y1, x2, y2, c, isNew = false) => `<line class="route-sh" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><line class="route${isNew ? ' new' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}"/>`;

// ------------------------------------------------------------------ the board

export function boardSVG(v, ui = {}) {
  const R = rulesOf(v);
  const T = topoOf(v);
  const M = mapParts(T);
  const flash = ui.flash || new Set();
  // Laying out the city at the start: each piece's animation is delayed to its moment, less
  // the time already gone (so a redraw mid-way picks up where it was).
  const b = ui.build;
  const at = (ms) => ms - b.el;
  const out = [`<svg class="board${b ? ' building' : ''}" viewBox="${M.viewBox}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="City map">`, defsFor(R), M.ring, M.streets];

  // zones
  v.tiles.forEach((t, i) => {
    const h = T.hexes[i];
    const held = v.raiders === i;
    const build = b ? { tile: at(b.order[i] * b.plan.tileGap), token: at(b.plan.tokensAt + b.order[i] * b.plan.tokenGap) } : null;
    out.push(`<g class="tile t-${t.zone}${flash.has(i) ? ' hit' : ''}${held ? ' held' : ''}" transform="translate(${f(h.x)},${f(h.y)})">${tileSVG(R, t, i, { held, flash: flash.has(i), build })}</g>`);
  });

  // trading posts
  v.ports.forEach((port, k) => {
    const badge = portBadge(R, T, port, T.ports[k]);
    out.push(b ? badge.replace('<g class="port">', `<g class="port b-port" style="--bd:${Math.round(at(b.plan.portsAt + b.portOrder[k] * b.plan.portGap))}ms">`) : badge);
  });

  // light from camps and strongholds
  const lights = [];
  v.verts.forEach((b, id) => {
    if (!b) return;
    const p = T.verts[id];
    lights.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${b.lvl === 2 ? 104 : 72}" fill="url(#light-${v.players[b.p].color})"/>`);
  });
  out.push(`<g class="lights">${lights.join('')}</g>`);

  // supply routes
  const routes = [];
  v.edges.forEach((p, id) => {
    if (p === null) return;
    const e = T.edges[id];
    const A = T.verts[e.a];
    const B = T.verts[e.b];
    const k = 0.17;
    const x1 = f(A.x + (B.x - A.x) * k);
    const y1 = f(A.y + (B.y - A.y) * k);
    const x2 = f(B.x - (B.x - A.x) * k);
    const y2 = f(B.y - (B.y - A.y) * k);
    const c = colorHex(v.players[p].color);
    const isNew = ui.newest && ui.newest.what === 'route' && ui.newest.at === id;
    routes.push(routeSVG(x1, y1, x2, y2, c, isNew));
  });
  out.push(`<g class="routes">${routes.join('')}</g>`);

  // camps and strongholds
  const builds = [];
  v.verts.forEach((b, id) => {
    if (!b) return;
    const p = T.verts[id];
    const c = colorHex(v.players[b.p].color);
    const isNew = ui.newest && ui.newest.at === id && ui.newest.what !== 'route';
    builds.push(`<g transform="translate(${f(p.x)},${f(p.y)})">${b.lvl === 1 ? campSVG(c, isNew) : strongholdSVG(c, isNew)}</g>`);
  });
  out.push(`<g class="pieces">${builds.join('')}</g>`);

  // the Raiders
  const rh = T.hexes[v.raiders];
  const raiders = b ? `<g class="b-raiders" style="--bd:${Math.round(at(b.plan.raidersAt))}ms">${raidersSVG()}</g>` : raidersSVG();
  out.push(`<g class="raiders" transform="translate(${f(rh.x)},${f(rh.y - 13)})">${raiders}</g>`);

  // things you can tap
  const hl = [];
  if (ui.mode === 'camp' || ui.mode === 'stronghold') {
    for (const id of ui.spots || []) {
      const p = T.verts[id];
      hl.push(`<g class="spot${ui.mode === 'stronghold' ? ' up' : ''}" data-v="${id}"><circle class="hitbox" cx="${f(p.x)}" cy="${f(p.y)}" r="27"/><circle class="ring" cx="${f(p.x)}" cy="${f(p.y)}" r="${ui.mode === 'stronghold' ? 19 : 11}"/></g>`);
    }
  } else if (ui.mode === 'route') {
    for (const id of ui.spots || []) {
      const e = T.edges[id];
      const A = T.verts[e.a];
      const B = T.verts[e.b];
      const k = 0.2;
      const pts = `x1="${f(A.x + (B.x - A.x) * k)}" y1="${f(A.y + (B.y - A.y) * k)}" x2="${f(B.x - (B.x - A.x) * k)}" y2="${f(B.y - (B.y - A.y) * k)}"`;
      hl.push(`<g class="espot" data-e="${id}"><line class="hitbox" ${pts}/><line class="ring" ${pts}/></g>`);
    }
  } else if (ui.mode === 'raiders') {
    for (const id of ui.spots || []) {
      const h = T.hexes[id];
      hl.push(`<polygon class="hspot" data-h="${id}" points="${hexPoints(h.x, h.y, HEX_SIZE * 0.86)}"/>`);
    }
  }
  if (hl.length) out.push(`<g class="hl">${hl.join('')}</g>`);
  out.push('</svg>');
  return out.join('');
}
