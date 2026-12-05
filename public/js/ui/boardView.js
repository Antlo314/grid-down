// Draws the city as one SVG string from a game view, for any rules pack.
//   boardSVG(view, { mode, spots, flash:Set<hex>, newest }) → '<svg …>'
// Tappable things carry data-v (intersection), data-e (street) or data-h (zone).

import { PIPS, PLAYER_COLORS, colorHex, HEX_SIZE } from '../shared/board.js';
import { rulesOf, topoOf } from '../shared/engine.js';
import { ICON_PATHS } from './icons.js';
import { art } from './art.js';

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
${Object.entries(R.zones).map(([id, z]) => tint(`g-${id}`, z.color, z.makes ? 0.44 : 0.2)).join('')}
${PLAYER_COLORS.map((c) => `<radialGradient id="light-${c.id}"><stop offset="0" stop-color="${c.hex}" stop-opacity=".75"/><stop offset=".45" stop-color="${c.hex}" stop-opacity=".24"/><stop offset="1" stop-color="${c.hex}" stop-opacity="0"/></radialGradient>`).join('')}
<radialGradient id="gen-glow"><stop offset="0" stop-color="#ffd27a" stop-opacity=".85"/><stop offset=".4" stop-color="#ffbe5a" stop-opacity=".35"/><stop offset="1" stop-color="#ffaa3c" stop-opacity="0"/></radialGradient>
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

// A zone lying face down (in the pile, or falling onto its spot before it flips over).
export function tileBackSVG() {
  const poly = hexPoints(0, 0, HEX_SIZE * 0.9);
  return `<polygon class="back-base" points="${poly}"/><polygon class="back-in" points="${hexPoints(0, 0, HEX_SIZE * 0.62)}"/><path class="back-bolt" d="M4-19-9 3h8.5L-3 19 10-4H1.5z"/>`;
}

// One zone tile, centered on 0,0. i picks the city-block layout.
// build: { lay, token } delays (ms) while the city is being laid out: lay = this zone was
// just dropped (it falls face down, then flips), token = its number goes on.
export function tileSVG(R, t, i, { held = false, flash = false, build = null } = {}) {
  const z = R.zones[t.zone] || { color: '#888', icon: 'box', name: '' };
  const dead = !t.res;
  const poly = hexPoints(0, 0, HEX_SIZE * 0.9);
  const body = `<polygon class="tile-base" points="${poly}"/>
${blocksSVG(i)}
<polygon class="tile-tint" points="${poly}" fill="url(#g-${t.zone})"/>
${dead && !z.generator ? `<polygon points="${poly}" fill="url(#hazard)"/>` : ''}
${held ? `<polygon class="tile-held" points="${poly}"/>` : ''}
${flash ? `<polygon class="tile-flash" points="${poly}" fill="${held ? '#ff3b3b' : z.color}"/>` : ''}
<polygon class="tile-rim" points="${poly}" stroke="${z.color}"/>
${zoneIcon(z.icon, z.color)}`;
  const numbered = t.num !== null && t.num !== undefined;
  const mark = z.generator ? '<text class="dz gen" y="18">GENERATOR</text>' : dead ? `<text class="dz" y="18">${z.name.toUpperCase()}</text>` : numbered ? chip(t.num, held) : '';
  if (!build) return `${body}\n${mark}`;
  const face = build.lay === null || build.lay === undefined
    ? body
    : `<g class="lay" style="--bd:${Math.round(build.lay)}ms"><g class="lay-face">${body}</g><g class="lay-back">${tileBackSVG()}</g></g>`;
  const m = build.token === null || build.token === undefined || !mark ? mark : `<g class="b-mark" style="--bd:${Math.round(build.token)}ms">${mark}</g>`;
  return `${face}\n${m}`;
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
  // Laying out the city: each piece's animation is delayed to its moment, less the time
  // already gone (so a redraw mid-way picks up where it was).
  //   build: { el, plan (shared/pace.js layPlan), laid: { hex: k } the zones just dropped,
  //            numbers: the city is full and the numbers and Raiders go on, order: spiral }
  const b = ui.build;
  const at = (ms) => ms - b.el;
  const out = [`<svg class="board${b ? ' building' : ''}" viewBox="${M.viewBox}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="City map">`, defsFor(R), M.ring, M.streets];

  // zones
  v.tiles.forEach((t, i) => {
    const h = T.hexes[i];
    if (!t) {
      // an empty spot, waiting for a zone from the face-down pile
      out.push(`<g class="slot" transform="translate(${f(h.x)},${f(h.y)})"><polygon points="${hexPoints(0, 0, HEX_SIZE * 0.86)}"/></g>`);
      return;
    }
    const held = v.raiders === i || !!(v.rd && v.rd.hideouts.includes(i));
    const k = b && b.laid ? b.laid[i] : undefined;
    const build = b ? {
      lay: k === undefined ? null : at(k * b.plan.tileGap),
      token: b.numbers ? at(b.plan.tokensAt + b.order[i] * b.plan.tokenGap) : null,
    } : null;
    out.push(`<g class="tile t-${t.zone}${flash.has(i) ? ' hit' : ''}${held ? ' held' : ''}" transform="translate(${f(h.x)},${f(h.y)})">${tileSVG(R, t, i, { held, flash: flash.has(i), build })}</g>`);
  });

  // trading posts (round the edge from the start, before the city is laid out)
  v.ports.forEach((port, k) => out.push(portBadge(R, T, port, T.ports[k])));

  // light from camps and strongholds
  const lights = [];
  v.verts.forEach((b, id) => {
    if (!b) return;
    const p = T.verts[id];
    lights.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${b.lvl === 2 ? 104 : 72}" fill="url(#light-${v.players[b.p].color})"/>`);
  });
  out.push(`<g class="lights">${lights.join('')}</g>`);

  // Night Shift: the City Generator's glow (it lights the zones around it), and its meter
  if (v.ns && v.ns.gen !== null && v.ns.gen !== undefined && v.tiles[v.ns.gen]) {
    const h = T.hexes[v.ns.gen];
    const fill = Math.max(0, Math.min(1, v.ns.power / v.ns.target));
    const r = 30;
    const len = 2 * Math.PI * r;
    out.push(`<g class="ns-genfx" transform="translate(${f(h.x)},${f(h.y)})">
<circle class="gen-pool" r="${f(HEX_SIZE * 2.6)}" fill="url(#gen-glow)" style="opacity:${f(0.25 + 0.6 * fill)}"/>
<circle class="gen-track" r="${r}"/>
<circle class="gen-meter" r="${r}" stroke-dasharray="${f(len * fill)} ${f(len)}" transform="rotate(-90)"/>
</g>`);
  }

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

  // Raiders mode: the gang's hideouts (the lair is the Boss's), and the crews' roadblocks
  if (v.rd && !(b && !b.numbers)) {
    const marks = [];
    const hideUrl = art('ic-hideout');
    const blockUrl = art('ic-roadblock');
    v.rd.hideouts.forEach((hx) => {
      const h = T.hexes[hx];
      if (!h || !v.tiles[hx]) return;
      const lair = v.rd.lairs.includes(hx);
      const pic = hideUrl ? `<image href="${hideUrl}" x="-22" y="-22" width="44" height="44"/>` : '<path class="rd-hut" d="M-15 12V-2L0-14 15-2v14z"/>';
      marks.push(`<g class="rd-hide${lair ? ' lair' : ''}${flash.has(hx) ? ' new' : ''}" transform="translate(${f(h.x)},${f(h.y - 19)})"><g class="rd-in"><ellipse class="rd-shadow" cy="17" rx="19" ry="5"/>${pic}${lair ? '<text class="rd-lair" y="-24">LAIR</text>' : ''}</g></g>`);
    });
    Object.entries(v.rd.blocks).forEach(([hx, p]) => {
      const h = T.hexes[hx];
      if (!h) return;
      const c = colorHex(v.players[p].color);
      const pic = blockUrl ? `<image href="${blockUrl}" x="-15" y="-15" width="30" height="30"/>` : '<rect x="-12" y="-6" width="24" height="12" rx="2"/>';
      marks.push(`<g class="rd-block" transform="translate(${f(h.x + 30)},${f(h.y + 8)})"><circle class="rd-block-bg" r="16" stroke="${c}"/>${pic}</g>`);
    });
    if (marks.length) out.push(`<g class="rd-marks">${marks.join('')}</g>`);
  }

  // the Raiders (not until the city is laid out)
  const rh = v.raiders === null || v.raiders === undefined ? null : T.hexes[v.raiders];
  if (rh) {
    const raiders = b && b.numbers ? `<g class="b-raiders" style="--bd:${Math.round(at(b.plan.raidersAt))}ms">${raidersSVG()}</g>` : raidersSVG();
    out.push(`<g class="raiders" transform="translate(${f(rh.x)},${f(rh.y - 13)})">${raiders}</g>`);
  }

  // things you can tap
  const hl = [];
  if (ui.mode === 'camp' || ui.mode === 'stronghold' || ui.mode === 'ns') {
    for (const id of ui.spots || []) {
      const p = T.verts[id];
      hl.push(`<g class="spot${ui.mode !== 'camp' ? ' up' : ''}" data-v="${id}"><circle class="hitbox" cx="${f(p.x)}" cy="${f(p.y)}" r="27"/><circle class="ring" cx="${f(p.x)}" cy="${f(p.y)}" r="${ui.mode === 'stronghold' ? 19 : 11}"/></g>`);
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
  } else if (ui.mode === 'raiders' || ui.mode === 'layout' || ui.mode === 'rd-down' || ui.mode === 'rd-block') {
    for (const id of ui.spots || []) {
      const h = T.hexes[id];
      hl.push(`<polygon class="hspot${ui.mode === 'layout' || ui.mode === 'rd-block' ? ' lay-spot' : ''}" data-h="${id}" points="${hexPoints(h.x, h.y, HEX_SIZE * 0.86)}"/>`);
    }
  }
  if (hl.length) out.push(`<g class="hl">${hl.join('')}</g>`);

  // Night Shift, at dawn: a marker on every camp that was hit last night
  const rep = v.ns && ['dawn', 'vote'].includes(v.phase) && v.status === 'playing' ? v.ns.reports[v.ns.reports.length - 1] : null;
  if (rep) {
    const marks = rep.raids.filter((r) => r.spot !== null && r.spot !== undefined && T.verts[r.spot]).map((r, k) => {
      const p = T.verts[r.spot];
      const held = r.locked || r.blocked;
      return `<g class="ns-mark ${held ? 'held' : 'hit'}" style="--d:${k * 250}ms" transform="translate(${f(p.x)},${f(p.y - 26)})"><g class="nm-in"><circle r="15"/>${held
        ? '<path d="M0-9 8-6 7.5 2C6 7 0 10 0 10S-6 7-7.5 2L-8-6z"/>'
        : '<rect x="-7.5" y="-8" width="15" height="16" rx="1"/><path class="crack" d="M-1-1-6-6M-1-1 6-5M-1-1 5 7M-1-1-5 6"/>'}</g></g>`;
    });
    if (marks.length) out.push(`<g class="ns-marks">${marks.join('')}</g>`);
  }
  out.push('</svg>');
  return out.join('');
}
