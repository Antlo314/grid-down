// Grid Down: things every rules pack shares (crew colors, CPU names, dice odds)
// and the map geometry, built from a pack's board shape.
// Zones, resources, costs, cards and limits live in the rules packs: ./rules/

// How likely each number is (the dots on a number token).
export const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

export const PLAYER_COLORS = [
  { id: 'red', hex: '#ff3355', name: 'Red' },
  { id: 'blue', hex: '#3b82ff', name: 'Blue' },
  { id: 'white', hex: '#f4f6fb', name: 'White' },
  { id: 'purple', hex: '#b84dff', name: 'Purple' },
  { id: 'pink', hex: '#ff6ad5', name: 'Pink' },
  { id: 'lime', hex: '#b6f03c', name: 'Lime' },
];
export const colorHex = (id) => (PLAYER_COLORS.find((c) => c.id === id) || PLAYER_COLORS[0]).hex;

export const BOT_NAMES = ['Volt', 'Wrench', 'Static', 'Juice', 'Ghost', 'Sparks', 'Tank', 'Rook', 'Fuse', 'Nova', 'Haze', 'Mesa', 'Kilo', 'Patch'];
// Crew portraits (public/assets/crews/<id>.webp): every CPU has one, players pick one.
export const CREWS = BOT_NAMES.map((n) => n.toLowerCase());
export const cleanAvatar = (a) => (CREWS.includes(String(a || '')) ? String(a) : null);
export const avatarOf = (p) => (p && (cleanAvatar(p.avatar) || (p.isBot ? cleanAvatar(String(p.name || '').toLowerCase()) : null))) || null;

// ------------------------------------------------------------------ geometry
// Flat-top hexes in columns (axial coordinates). A board is every hex within
// `radius` of the center, optionally clipped to |q| <= maxQ (a taller map).
// Vertex and edge ids come out in the same order every time, so the browser and
// the server always agree on what "vertex 12" is.

export const HEX_SIZE = 60;
const SQ3 = Math.sqrt(3);
const cache = new Map();

export function boardHexes(board) {
  const R = board.radius;
  const maxQ = board.maxQ ?? R;
  const out = [];
  for (let r = -R; r <= R; r++) {
    for (let q = -R; q <= R; q++) {
      if (Math.abs(q) > maxQ) continue;
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= R) out.push([q, r]);
    }
  }
  return out;
}

export function buildTopology(board, portCount) {
  const key = `${JSON.stringify(board)}|${portCount}`;
  if (cache.has(key)) return cache.get(key);

  const hexes = boardHexes(board).map(([q, r]) => ({ q, r, x: HEX_SIZE * 1.5 * q, y: HEX_SIZE * SQ3 * (r + q / 2), v: [], e: [], adj: [] }));
  const verts = [];
  const edges = [];
  const vkey = new Map();
  const ekey = new Map();
  hexes.forEach((h, hi) => {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i);
      const x = h.x + HEX_SIZE * Math.cos(a);
      const y = h.y + HEX_SIZE * Math.sin(a);
      const k = `${Math.round(x * 10)}:${Math.round(y * 10)}`;
      let id = vkey.get(k);
      if (id === undefined) {
        id = verts.length;
        vkey.set(k, id);
        verts.push({ x, y, hexes: [], adj: [], edges: [] });
      }
      verts[id].hexes.push(hi);
      h.v.push(id);
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.min(h.v[i], h.v[(i + 1) % 6]);
      const b = Math.max(h.v[i], h.v[(i + 1) % 6]);
      const k = `${a}-${b}`;
      let id = ekey.get(k);
      if (id === undefined) {
        id = edges.length;
        ekey.set(k, id);
        edges.push({ a, b, hexes: [] });
        verts[a].edges.push(id);
        verts[b].edges.push(id);
        verts[a].adj.push(b);
        verts[b].adj.push(a);
      }
      edges[id].hexes.push(hi);
      h.e.push(id);
    }
  });
  for (const e of edges) {
    e.x = (verts[e.a].x + verts[e.b].x) / 2;
    e.y = (verts[e.a].y + verts[e.b].y) / 2;
    if (e.hexes.length === 2) {
      hexes[e.hexes[0]].adj.push(e.hexes[1]);
      hexes[e.hexes[1]].adj.push(e.hexes[0]);
    }
  }
  // Trading posts sit on evenly spaced coastal edges.
  const coast = edges
    .map((e, id) => ({ e, id }))
    .filter(({ e }) => e.hexes.length === 1)
    .sort((m, n) => Math.atan2(m.e.y, m.e.x) - Math.atan2(n.e.y, n.e.x));
  const ports = [];
  for (let i = 0; i < portCount; i++) {
    const { e, id } = coast[Math.round((i * coast.length) / portCount) % coast.length];
    const h = hexes[e.hexes[0]];
    const dx = e.x - h.x;
    const dy = e.y - h.y;
    const len = Math.hypot(dx, dy) || 1;
    ports.push({ edge: id, x: e.x + (dx / len) * 31, y: e.y + (dy / len) * 31 });
  }
  const topo = { key, hexes, verts, edges, ports, coastCount: coast.length };
  cache.set(key, topo);
  return topo;
}
