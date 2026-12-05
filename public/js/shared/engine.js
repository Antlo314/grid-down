// Grid Down rules engine. Shared by the browser (practice, pass & play) and the
// game server (online rooms). Pure functions: act() never changes the state it is
// given; it returns a new one, so a rejected move can't leave a half-done turn.
//
// Nothing about the game is hard-coded here: zones, resources, costs, pieces,
// cards, limits and the map come from the rules pack named in state.rules
// (./rules/), and a pack's hooks can add moves, card effects and scoring.
//
//   const s = createGame([{ id, name, color, isBot }], { rules: 'base', seed })
//   const r = act(s, playerId, { type: 'ROLL' })   // { ok, state, events } or { ok:false, error }
//   actors(s)            → player indexes the game is waiting on
//   viewFor(s, playerId) → what that player may see (other hands hidden)
// opts.mode = 'nightshift' plays the Night Shift mode on the same board (./nightshift.js);
// opts.mode = 'teams' plays two teams of partners (./teams.js);
// opts.mode = 'raiders' pits every crew against a spreading Raider gang (./raiders.js).

import { PLAYER_COLORS, buildTopology, cleanAvatar } from './board.js';
import { getRules } from './rules/index.js';
import * as NS from './nightshift.js';
import * as TM from './teams.js';
import * as RD from './raiders.js';

const isNS = (s) => s.mode === NS.MODE;
export const isTeams = (s) => !!s && s.mode === TM.MODE;
const isRD = RD.isRD;

export const STATE_VERSION = 4;

class Oops extends Error {}
const no = (msg) => { throw new Oops(msg); };
const clone = (x) => JSON.parse(JSON.stringify(x));

export const rulesOf = (s) => getRules(s && s.rules);
export const topoOf = (s) => {
  const R = rulesOf(s);
  return buildTopology(R.board, R.ports.length);
};

export const emptyHand = (R) => Object.fromEntries(R.res.map((r) => [r, 0]));
export const total = (h) => (h ? Object.values(h).reduce((a, n) => a + (n || 0), 0) : 0);
export const canPay = (h, cost) => !!h && Object.entries(cost || {}).every(([r, n]) => (h[r] || 0) >= n);
export const costText = (R, cost) => Object.entries(cost).filter(([, n]) => n).map(([r, n]) => `${n > 1 ? `${n} ` : ''}${R.resources[r].name}`).join(' + ');
const bundleText = (R, b) => R.res.filter((r) => b[r]).map((r) => `${b[r]} ${R.resources[r].name}`).join(' + ') || 'nothing';

// ------------------------------------------------------------------ randomness
// Seeded (mulberry32) and stored in the state, so a game replays from its seed.
function rand(s) {
  let t = (s.rng = (s.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (s, n) => Math.floor(rand(s) * n);
function shuffle(s, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(s, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ------------------------------------------------------------------ new game

export function createGame(seats, opts = {}) {
  const R = getRules(opts.rules);
  if (opts.rules && R.id !== opts.rules) throw new Error(`Unknown rules pack: ${opts.rules}`);
  if (seats.length < R.players.min || seats.length > R.players.max) {
    throw new Error(`${R.name} needs ${R.players.min}-${R.players.max} players`);
  }
  if (opts.mode && opts.mode !== NS.MODE && opts.mode !== TM.MODE && opts.mode !== RD.MODE) throw new Error(`Unknown mode: ${opts.mode}`);
  if (opts.mode === TM.MODE && !TM.SIZES.includes(seats.length)) throw new Error('Teams needs 4 or 6 players');
  if (opts.mode === NS.MODE && seats.length < NS.MIN_PLAYERS) throw new Error(`Night Shift needs at least ${NS.MIN_PLAYERS} players`);
  const T = buildTopology(R.board, R.ports.length);
  if (R.zoneCount !== T.hexes.length) throw new Error(`${R.id}: ${R.zoneCount} zones for ${T.hexes.length} hexes`);
  if (R.numbers.length !== R.numberedCount) throw new Error(`${R.id}: ${R.numbers.length} numbers for ${R.numberedCount} zones`);
  const s = {
    v: STATE_VERSION,
    rules: R.id,
    mode: opts.mode || null,
    status: 'playing',
    phase: 'setup',
    rng: (opts.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0,
    hotseat: !!opts.hotseat,
    winPoints: opts.winPoints || R.winPoints,
    players: seats.map((p, i) => ({
      id: String(p.id),
      name: String(p.name || `Crew ${i + 1}`),
      color: p.color || PLAYER_COLORS[i % PLAYER_COLORS.length].id,
      isBot: !!p.isBot,
      avatar: cleanAvatar(p.avatar) || (p.isBot ? cleanAvatar(String(p.name || '').toLowerCase()) : null),
      hand: emptyHand(R),
      cards: [],      // radio cards ready to play
      fresh: [],      // bought this turn (playable next turn)
      guards: 0,      // knight-type cards played
      stats: newStats(), // running totals for the end-of-game awards
      left: Object.fromEntries(Object.entries(R.pieces).map(([k, piece]) => [k, piece.count])),
      extra: {},      // room for an expansion's per-player counters
    })),
    tiles: null,
    ports: null,
    raiders: 0,
    verts: Array(T.verts.length).fill(null),   // { p, lvl } lvl 1 = camp, 2 = stronghold
    edges: Array(T.edges.length).fill(null),   // player index
    bank: Object.fromEntries(R.res.map((r) => [r, R.config.bankEach])),
    deck: [],
    turn: 0,
    round: 0,
    dice: null,
    order: null,      // the opening roll for who places first
    first: 0,         // who placed first (and so takes the first turn)
    layout: null,     // { pile } the face-down zones still to be laid out
    setup: null,
    discard: null,
    stealFrom: null,
    after: 'main',
    cardPlayed: false,
    freeRoutes: 0,
    trade: null,
    tradesThisTurn: 0,
    turnActs: 0,
    longest: null,
    army: null,
    routeLens: seats.map(() => 0),
    winner: null,
    extra: {},        // room for an expansion's own state
    seq: 0,
    ev: [],
    log: [],
  };
  // With the opening roll, the winner lays the city out from a face-down pile; without it
  // (tests, the walkthrough) the city comes ready-made.
  makeBoard(s, R, T, opts.order === false);
  const deck = [];
  for (const [card, info] of Object.entries(R.cards)) for (let k = 0; k < info.count; k++) deck.push(card);
  s.deck = shuffle(s, deck);
  const n = s.players.length;
  if (opts.order === false) {
    startSetup(s, 0, []);
  } else {
    // Every crew rolls one die: the highest lays out the city and places first (ties roll again).
    s.phase = 'order';
    s.order = { rolls: s.players.map(() => null), queue: [...Array(n).keys()], round: 1 };
    s.turn = 0;
    log(s, 'The grid is down. Every crew rolls a die: the highest lays out the city and places first.');
  }
  if (s.mode === TM.MODE) TM.init(s, api(s));
  if (isRD(s)) {
    RD.init(s, api(s));
    if (!s.layout) RD.board(s, R);
  }
  if (isNS(s)) {
    NS.init(s, api(s));
    // The City Generator takes the middle zone (in place of a Dead Zone).
    NS.board(s, R, T);
    if (!s.layout) numberTiles(s, R, T);
  }
  if (R.hooks.afterSetup) R.hooks.afterSetup(s, api(s));
  return s;
}

// Setup goes around from the first crew and back (1-2-3-3-2-1).
function startSetup(s, first, ev) {
  const n = s.players.length;
  const round = [...Array(n).keys()].map((k) => (first + k) % n);
  s.phase = 'setup';
  s.first = first;
  s.order = s.order ? { ...s.order, queue: [], first } : null;
  s.setup = { step: 0, order: [...round, ...round.slice().reverse()], need: 'camp', last: null };
  s.turn = first;
  s.dice = null; // the opening rolls stay on the crews' chips (s.order), not as a real roll
  if (ev.length || s.order) log(s, `${nm(s, first)} places first. Every crew picks 2 spots to start.`);
  else log(s, 'The grid is down. Every crew picks 2 spots to start.');
  ev.push({ t: 'first', p: first });
}

function makeBoard(s, R, T, ready = true) {
  const zones = [];
  for (const [id, z] of Object.entries(R.zones)) for (let k = 0; k < z.count; k++) zones.push(id);
  if (!ready) {
    // The zones go into a shuffled face-down pile; nothing is on the table yet.
    s.layout = { pile: shuffle(s, zones.slice()) };
    s.tiles = Array(T.hexes.length).fill(null);
    s.raiders = null;
    const types = shuffle(s, R.ports.slice());
    s.ports = T.ports.map((slot, i) => ({ edge: slot.edge, type: types[i] }));
    return;
  }
  let tiles = null;
  for (let attempt = 0; attempt < 3000 && !tiles; attempt++) {
    const order = shuffle(s, zones.slice());
    const nums = shuffle(s, R.numbers.slice());
    let k = 0;
    const t = order.map((zone) => {
      const res = R.zones[zone].makes || null;
      return { zone, res, num: res ? nums[k++] : 0 };
    });
    if (goodNumbers(t, T) || attempt === 2999) tiles = t;
  }
  s.tiles = tiles;
  const lairs = tiles.flatMap((t, i) => (R.zones[t.zone].raiders ? [i] : []));
  s.raiders = lairs.length ? lairs[0] : 0;
  const types = shuffle(s, R.ports.slice());
  s.ports = T.ports.map((slot, i) => ({ edge: slot.edge, type: types[i] }));
}

// Every zone is down: the number tokens go on (no hot numbers side by side if it can be
// helped) and the Raiders start on the Dead Zone.
function numberTiles(s, R, T) {
  const tiles = s.tiles.map((t) => ({ ...t }));
  for (let attempt = 0; attempt < 3000; attempt++) {
    const nums = shuffle(s, R.numbers.slice());
    let k = 0;
    tiles.forEach((t) => { t.num = t.res ? nums[k++] : 0; });
    if (goodNumbers(tiles, T)) break;
  }
  s.tiles = tiles;
  const lairs = tiles.flatMap((t, i) => (R.zones[t.zone].raiders ? [i] : []));
  s.raiders = lairs.length ? lairs[0] : 0;
}

// No hot numbers (6/8) side by side, and no number next to itself.
function goodNumbers(tiles, T) {
  for (let i = 0; i < T.hexes.length; i++) {
    const n = tiles[i].num;
    if (!n) continue;
    for (const j of T.hexes[i].adj) {
      const m = tiles[j].num;
      if ((n === 6 || n === 8) && (m === 6 || m === 8)) return false;
      if (n === m) return false;
    }
  }
  return true;
}

// ------------------------------------------------------------------ helpers

function log(s, text) {
  s.log.push({ n: s.seq, text });
  if (s.log.length > 60) s.log.splice(0, s.log.length - 60);
}

const nm = (s, i) => s.players[i].name;

function pay(s, i, cost) {
  const h = s.players[i].hand;
  for (const [r, c] of Object.entries(cost)) {
    h[r] -= c;
    s.bank[r] += c;
  }
}

function gain(s, i, r, n) {
  const g = Math.max(0, Math.min(n, s.bank[r] || 0));
  s.bank[r] -= g;
  s.players[i].hand[r] += g;
  return g;
}

function cleanBundle(R, b) {
  const out = emptyHand(R);
  if (!b || typeof b !== 'object') no('Pick some resources');
  for (const r of R.res) {
    const n = b[r] === undefined ? 0 : b[r];
    if (!Number.isInteger(n) || n < 0 || n > 30) no('Bad amount');
    out[r] = n;
  }
  return out;
}

// Helpers handed to a pack's hooks, so expansions don't reach into internals.
function api(s) {
  const R = rulesOf(s);
  return {
    R,
    T: topoOf(s),
    no,
    log: (text) => log(s, text),
    gain: (i, r, n) => gain(s, i, r, n),
    pay: (i, cost) => pay(s, i, cost),
    canPay,
    total,
    randInt: (n) => randInt(s, n),
    name: (i) => nm(s, i),
    requireTurn: (i, ...phases) => requireTurn(s, i, ...phases),
    updateLongest: (ev) => updateLongest(s, ev),
  };
}

export function canCamp(s, i, v, setup = false) {
  const T = topoOf(s);
  if (!Number.isInteger(v) || v < 0 || v >= T.verts.length) return false;
  if (s.verts[v]) return false;
  if (T.verts[v].adj.some((w) => s.verts[w])) return false;
  if (setup) return true;
  return T.verts[v].edges.some((e) => s.edges[e] === i);
}

export function canRoute(s, i, e, fromVertex = null) {
  const T = topoOf(s);
  if (!Number.isInteger(e) || e < 0 || e >= T.edges.length) return false;
  if (s.edges[e] !== null) return false;
  const { a, b } = T.edges[e];
  if (fromVertex !== null && fromVertex !== undefined) return a === fromVertex || b === fromVertex;
  return [a, b].some((x) => {
    const bld = s.verts[x];
    if (bld) return bld.p === i;
    return T.verts[x].edges.some((f) => f !== e && s.edges[f] === i);
  });
}

export function campSpotsFor(s, i, setup = false) {
  const out = [];
  for (let v = 0; v < s.verts.length; v++) if (canCamp(s, i, v, setup)) out.push(v);
  return out;
}

export function routeSpotsFor(s, i, fromVertex = null) {
  const out = [];
  for (let e = 0; e < s.edges.length; e++) if (canRoute(s, i, e, fromVertex)) out.push(e);
  return out;
}

export function strongholdSpotsFor(s, i) {
  const out = [];
  s.verts.forEach((b, v) => { if (b && b.p === i && b.lvl === 1) out.push(v); });
  return out;
}

export function portsOf(s, i) {
  const T = topoOf(s);
  const set = new Set();
  for (const port of s.ports) {
    const { a, b } = T.edges[port.edge];
    if (s.verts[a]?.p === i || s.verts[b]?.p === i) set.add(port.type);
  }
  return set;
}

export function rateFor(s, i, r) {
  const { config } = rulesOf(s);
  const ps = portsOf(s, i);
  if (ps.has(r)) return config.portRate;
  if (ps.has('any')) return config.anyPortRate;
  return config.bankRate;
}

const levelPoints = (R, lvl) => (lvl === 2 ? R.pieces.stronghold.points : R.pieces.camp.points);
const levelYield = (R, lvl) => (lvl === 2 ? R.pieces.stronghold.yield : R.pieces.camp.yield);

// Points. With hidden=false, secret point cards are left out (what others can see).
export function pointsOf(s, i, hidden = true) {
  const R = rulesOf(s);
  let pts = 0;
  for (const b of s.verts) if (b && b.p === i) pts += levelPoints(R, b.lvl);
  if (s.longest === i) pts += R.bonuses.longest.points;
  if (s.army === i) pts += R.bonuses.army.points;
  if (hidden) {
    const p = s.players[i];
    for (const c of [...(p.cards || []), ...(p.fresh || [])]) {
      const card = R.cards[c];
      if (card && card.effect === 'point') pts += card.points || 1;
    }
  }
  if (R.hooks.extraPoints) pts += R.hooks.extraPoints(s, i, hidden) || 0;
  if (s.rd) pts += RD.extraPoints(s, i);
  return pts;
}

export function routeLength(s, i) {
  const T = topoOf(s);
  const starts = new Set();
  s.edges.forEach((p, e) => { if (p === i) { starts.add(T.edges[e].a); starts.add(T.edges[e].b); } });
  if (!starts.size) return 0;
  let best = 0;
  const used = new Set();
  const blocked = (v) => s.verts[v] && s.verts[v].p !== i;
  const dfs = (v, depth) => {
    if (depth > best) best = depth;
    if (depth > 0 && blocked(v)) return;
    for (const e of T.verts[v].edges) {
      if (s.edges[e] !== i || used.has(e)) continue;
      used.add(e);
      dfs(T.edges[e].a === v ? T.edges[e].b : T.edges[e].a, depth + 1);
      used.delete(e);
    }
  };
  for (const v of starts) dfs(v, 0);
  return best;
}

function updateLongest(s, ev) {
  const R = rulesOf(s);
  const min = R.bonuses.longest.min;
  const lens = s.players.map((_, i) => routeLength(s, i));
  s.routeLens = lens;
  const max = Math.max(...lens);
  const before = s.longest;
  if (before !== null && lens[before] >= min && lens[before] === max) return;
  if (max < min) s.longest = null;
  else {
    const leaders = lens.flatMap((l, i) => (l === max ? [i] : []));
    s.longest = leaders.length === 1 ? leaders[0] : null;
  }
  if (s.longest !== before) {
    if (s.longest !== null) log(s, `${nm(s, s.longest)} has the ${R.bonuses.longest.name} (${lens[s.longest]}). +${R.bonuses.longest.points} points.`);
    else log(s, `${nm(s, before)} lost the ${R.bonuses.longest.name}.`);
    ev.push({ t: 'bonus', kind: 'longest', p: s.longest, from: before });
  }
}

function updateArmy(s, i, ev) {
  const R = rulesOf(s);
  const n = s.players[i].guards;
  if (n < R.bonuses.army.min || s.army === i) return;
  if (s.army === null || n > s.players[s.army].guards) {
    const from = s.army;
    s.army = i;
    log(s, `${nm(s, i)} has the ${R.bonuses.army.name} (${n}). +${R.bonuses.army.points} points.`);
    ev.push({ t: 'bonus', kind: 'army', p: i, from });
  }
}

// ------------------------------------------------------------------ turn flow

function requireTurn(s, i, ...phases) {
  if (s.turn !== i) no("It's not your turn");
  if (phases.length && !phases.includes(s.phase)) {
    no(s.phase === 'roll' ? 'Roll the dice first' : s.phase === 'discard' ? 'Waiting on the raid' : 'Not right now');
  }
}

function produce(s, sum, ev) {
  const R = rulesOf(s);
  const T = topoOf(s);
  const owed = s.players.map(() => emptyHand(R));
  const hit = [];
  s.tiles.forEach((t, h) => {
    if (t.num !== sum) return;
    hit.push(h);
    if (h === s.raiders || !t.res) return;
    if (isRD(s) && RD.held(s, h)) return; // a Raider hideout: the zone pays nobody
    for (const v of T.hexes[h].v) {
      const b = s.verts[v];
      if (!b) continue;
      if (isNS(s) && NS.isOut(s, b.p)) continue; // cut off the grid: their camps go quiet
      let n = levelYield(R, b.lvl);
      if (R.hooks.yieldOf) n = R.hooks.yieldOf(s, h, b, n);
      owed[b.p][t.res] += n;
    }
  });
  const gains = s.players.map(() => emptyHand(R));
  const short = [];
  for (const r of R.res) {
    const want = owed.reduce((a, o) => a + o[r], 0);
    if (!want) continue;
    if (want <= s.bank[r]) {
      owed.forEach((o, i) => { if (o[r]) gains[i][r] += gain(s, i, r, o[r]); });
    } else {
      const who = owed.flatMap((o, i) => (o[r] ? [i] : []));
      if (who.length === 1) gains[who[0]][r] += gain(s, who[0], r, owed[who[0]][r]);
      else short.push(r);
    }
  }
  for (const r of short) log(s, `The supply ran out of ${R.resources[r].name}. Nobody gets any.`);
  const lines = gains.map((g, i) => (total(g) ? `${nm(s, i)} +${bundleText(R, g)}` : null)).filter(Boolean);
  if (lines.length) log(s, lines.join(' · '));
  else if (hit.includes(s.raiders) && hit.length === 1) log(s, 'The Raiders are holding that zone. Nothing comes in.');
  else log(s, 'Nothing came in.');
  const hideouts = isRD(s) ? hit.filter((h) => RD.held(s, h)) : [];
  if (hideouts.length && !lines.length) s.log[s.log.length - 1].text = 'The Raiders hold that zone. Nothing comes in.';
  ev.push({ t: 'produce', hexes: hit, blocked: hit.includes(s.raiders) ? s.raiders : null, hideouts, gains, short });
}

function startRaid(s, ev) {
  const R = rulesOf(s);
  const need = {};
  s.players.forEach((p, j) => {
    const t = total(p.hand);
    if (t > R.config.raidLimit) need[j] = Math.floor(t / 2);
  });
  s.after = 'main';
  const who = Object.keys(need).map(Number);
  if (who.length) {
    s.phase = 'discard';
    s.discard = need;
    log(s, `RAID! ${who.map((j) => `${nm(s, j)} drops ${need[j]}`).join(', ')}.`);
  } else {
    s.phase = 'raiders';
    log(s, `RAID! ${nm(s, s.turn)} moves the Raiders.`);
  }
  ev.push({ t: 'raid', need });
}

// pick: which of their face-down cards you grabbed (their hand is shuffled first, so
// it's as random as reaching into a real hand). Without one, a random card.
function stealFrom(s, i, j, ev, pick) {
  let pool = [];
  for (const [r, n] of Object.entries(s.players[j].hand)) for (let k = 0; k < n; k++) pool.push(r);
  if (!pool.length) return;
  pool = shuffle(s, pool);
  const r = Number.isInteger(pick) && pick >= 0 ? pool[pick % pool.length] : pool[randInt(s, pool.length)];
  s.players[j].hand[r]--;
  s.players[i].hand[r]++;
  log(s, `${nm(s, i)} took a card from ${nm(s, j)}.`);
  ev.push({ t: 'steal', from: j, to: i, res: r });
}

function finishRaiders(s) {
  s.phase = s.after || 'main';
  s.stealFrom = null;
}

function removeCard(p, card) {
  const k = p.cards.indexOf(card);
  if (k < 0) no(p.fresh.includes(card) ? 'Cards bought this turn are ready next turn' : "You don't have that card");
  p.cards.splice(k, 1);
}

// What each kind of radio card does. Packs add more in hooks.cardEffects.
const CARD_EFFECTS = {
  knight(s, i, m, ev, card) {
    if (s.phase !== 'roll' && s.phase !== 'main') no('Not right now');
    log(s, `${nm(s, i)} called in the ${card.name}.`);
    s.players[i].guards++;
    updateArmy(s, i, ev);
    s.after = s.phase;
    s.phase = 'raiders';
    return 'raiders';
  },
  roads(s, i, m, ev, card) {
    const p = s.players[i];
    if (p.left.route <= 0 || !routeSpotsFor(s, i).length) no('No room for new routes');
    s.freeRoutes = Math.min(card.n || 2, p.left.route);
    log(s, `${nm(s, i)} called a ${card.name}: ${s.freeRoutes} free route${s.freeRoutes === 1 ? '' : 's'}.`);
  },
  plenty(s, i, m, ev, card) {
    const R = rulesOf(s);
    const n = card.n || 2;
    const picks = Array.isArray(m.picks) ? m.picks : [m.res, m.res2].filter((x) => x !== undefined);
    if (picks.length !== n || !picks.every((r) => R.res.includes(r))) no(`Pick ${n} resources`);
    const want = {};
    for (const r of picks) want[r] = (want[r] || 0) + 1;
    if (Object.entries(want).some(([r, k]) => s.bank[r] < k)) no('The supply is out of that');
    for (const r of picks) gain(s, i, r, 1);
    log(s, `${nm(s, i)} caught a ${card.name}: ${bundleText(R, want)}.`);
    ev.push({ t: 'plenty', p: i, got: want });
  },
  monopoly(s, i, m, ev, card) {
    const R = rulesOf(s);
    const r = m.res;
    if (!R.res.includes(r)) no('Pick a resource');
    const p = s.players[i];
    let got = 0;
    const from = {};
    s.players.forEach((o, j) => {
      if (j === i || TM.partners(s, i, j)) return; // Teams: your partner keeps theirs
      if (o.hand[r]) from[j] = o.hand[r];
      got += o.hand[r];
      p.hand[r] += o.hand[r];
      o.hand[r] = 0;
    });
    log(s, `${nm(s, i)} ran the ${card.name} on ${R.resources[r].name} and collected ${got}.`);
    ev.push({ t: 'market', p: i, res: r, got, from });
  },
};

const HANDLERS = {
  PLACE_CAMP(s, i, m, ev) {
    if (s.phase !== 'setup' || s.turn !== i) no("It's not your turn");
    if (s.setup.need !== 'camp') no('Place a supply route next to your camp');
    const R = rulesOf(s);
    const T = topoOf(s);
    const v = m.v;
    if (!canCamp(s, i, v, true)) no("You can't build there");
    s.verts[v] = { p: i, lvl: 1 };
    s.players[i].left.camp--;
    if (s.setup.step >= s.players.length) {
      const got = emptyHand(R);
      for (const h of T.verts[v].hexes) {
        const t = s.tiles[h];
        if (t.res) got[t.res] += gain(s, i, t.res, 1);
      }
      log(s, `${nm(s, i)} set up a ${R.pieces.camp.name.toLowerCase()}${total(got) ? ` and got ${bundleText(R, got)}` : ''}.`);
      ev.push({ t: 'build', what: 'camp', at: v, p: i, setup: true, got });
    } else {
      log(s, `${nm(s, i)} set up a ${R.pieces.camp.name.toLowerCase()}.`);
      ev.push({ t: 'build', what: 'camp', at: v, p: i, setup: true });
    }
    s.setup.need = 'route';
    s.setup.last = v;
  },

  PLACE_ROUTE(s, i, m, ev) {
    if (s.phase !== 'setup' || s.turn !== i) no("It's not your turn");
    if (s.setup.need !== 'route') no('Place a camp first');
    if (!canRoute(s, i, m.e, s.setup.last)) no('The route has to touch the camp you just placed');
    s.edges[m.e] = i;
    s.players[i].left.route--;
    ev.push({ t: 'build', what: 'route', at: m.e, p: i, setup: true });
    updateLongest(s, ev);
    s.setup.step++;
    if (s.setup.step >= s.setup.order.length) {
      s.setup = null;
      s.phase = 'roll';
      s.turn = s.first || 0;
      s.round = 1;
      log(s, `Everybody's set. ${nm(s, s.turn)} rolls first.`);
    } else {
      s.turn = s.setup.order[s.setup.step];
      s.setup.need = 'camp';
      s.setup.last = null;
    }
  },

  ROLL_ORDER(s, i, m, ev) {
    if (s.phase !== 'order' || !s.order) no('Not right now');
    if (s.turn !== i) no("It's not your roll");
    const o = s.order;
    const d = [1 + randInt(s, 6)];
    o.rolls[i] = d;
    s.dice = d;
    log(s, `${nm(s, i)} rolled ${d[0]}.`);
    ev.push({ t: 'dice', d, p: i, order: true });
    const k = o.queue.indexOf(i);
    if (k < o.queue.length - 1) {
      s.turn = o.queue[k + 1];
      return;
    }
    const sums = o.queue.map((j) => o.rolls[j].reduce((a, b) => a + b, 0));
    const top = Math.max(...sums);
    const tied = o.queue.filter((j, x) => sums[x] === top);
    if (tied.length > 1) {
      o.queue = tied;
      o.round++;
      for (const j of tied) o.rolls[j] = null; // they pick the dice up again
      s.turn = tied[0];
      log(s, `Tie at ${top}: ${tied.map((j) => nm(s, j)).join(' and ')} roll again.`);
      ev.push({ t: 'ordertie', who: tied, sum: top });
      return;
    }
    log(s, `${nm(s, tied[0])} rolled highest.`);
    if (s.layout) {
      // The winner lays out the city: face-down zones, wherever they like.
      s.phase = 'layout';
      s.first = tied[0];
      s.turn = tied[0];
      s.dice = null;
      log(s, `${nm(s, tied[0])} lays out the city, then places first.`);
      ev.push({ t: 'first', p: tied[0], layout: true });
      return;
    }
    startSetup(s, tied[0], ev);
  },

  // Lay a face-down zone from the pile on an empty spot (all: the rest, shuffled at random).
  PLACE_TILE(s, i, m, ev) {
    if (s.phase !== 'layout' || !s.layout) no('Not right now');
    if (s.turn !== i) no("It's not your turn to lay out the city");
    const R = rulesOf(s);
    const T = topoOf(s);
    const empty = s.tiles.map((t, h) => (t ? -1 : h)).filter((h) => h >= 0);
    let spots;
    if (m.all) spots = shuffle(s, empty);
    else {
      if (!Number.isInteger(m.at) || s.tiles[m.at] !== null || m.at < 0 || m.at >= s.tiles.length) no('Pick an empty spot');
      spots = [m.at];
    }
    for (const h of spots) {
      const zone = s.layout.pile.pop();
      s.tiles[h] = { zone, res: R.zones[zone].makes || null, num: null };
    }
    const done = !s.layout.pile.length;
    const e = { t: 'board', p: i, tiles: spots, zones: spots.map((h) => s.tiles[h].zone), numbers: done };
    ev.push(e);
    if (!done) return;
    numberTiles(s, R, T);
    s.layout = null;
    if (isRD(s)) RD.board(s, R);
    e.all = s.tiles.length;
    e.ports = T.ports.length;
    log(s, `${nm(s, i)} laid out the city. The numbers are down and the Raiders sit on the ${R.zones[s.tiles[s.raiders].zone].name}.`);
    startSetup(s, s.first, ev);
  },

  ROLL(s, i, m, ev) {
    requireTurn(s, i, 'roll');
    const R = rulesOf(s);
    const d = [1 + randInt(s, 6), 1 + randInt(s, 6)];
    s.dice = d;
    const sum = d[0] + d[1];
    log(s, `${nm(s, i)} rolled ${sum}.`);
    ev.push({ t: 'dice', d, p: i });
    if (sum === 7) startRaid(s, ev);
    else {
      produce(s, sum, ev);
      s.phase = 'main';
    }
    if (R.hooks.afterRoll) R.hooks.afterRoll(s, sum, ev, api(s));
  },

  DISCARD(s, i, m, ev) {
    if (s.phase !== 'discard' || !s.discard || s.discard[i] === undefined) no("You don't need to drop anything");
    const need = s.discard[i];
    const give = cleanBundle(rulesOf(s), m.give);
    if (total(give) !== need) no(`Drop exactly ${need}`);
    if (!canPay(s.players[i].hand, give)) no("You don't have those");
    pay(s, i, give);
    delete s.discard[i];
    ev.push({ t: 'discard', p: i, n: need });
    if (!Object.keys(s.discard).length) {
      s.discard = null;
      s.phase = 'raiders';
      log(s, `${nm(s, s.turn)} moves the Raiders.`);
    }
  },

  MOVE_RAIDERS(s, i, m, ev) {
    requireTurn(s, i, 'raiders');
    const R = rulesOf(s);
    const T = topoOf(s);
    const h = m.hex;
    if (!Number.isInteger(h) || h < 0 || h >= T.hexes.length) no('Pick a zone');
    if (h === s.raiders) no('The Raiders have to move to a new zone');
    s.raiders = h;
    const z = R.zones[s.tiles[h].zone];
    log(s, `${nm(s, i)} sent the Raiders to ${z.makes ? `a ${z.name}` : `the ${z.name}`}.`);
    ev.push({ t: 'raiders', hex: h, p: i });
    const victims = [];
    for (const v of T.hexes[h].v) {
      const b = s.verts[v];
      if (b && b.p !== i && !TM.partners(s, i, b.p) && total(s.players[b.p].hand) > 0 && !victims.includes(b.p)) victims.push(b.p);
    }
    if (!victims.length) return finishRaiders(s);
    s.phase = 'steal';
    s.stealFrom = victims;
  },

  STEAL(s, i, m, ev) {
    requireTurn(s, i, 'steal');
    if (!s.stealFrom.includes(m.target)) no('Pick someone next to the Raiders');
    stealFrom(s, i, m.target, ev, m.pick);
    finishRaiders(s);
  },

  BUILD(s, i, m, ev) {
    if (m.what === 'route' && s.freeRoutes > 0) requireTurn(s, i, 'main', 'roll');
    else requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const p = s.players[i];
    const piece = R.pieces[m.what];
    if (m.what === 'route') {
      if (!canRoute(s, i, m.at)) no('Routes have to connect to your camps or routes');
      if (p.left.route <= 0) no(`You are out of ${piece.name.toLowerCase()}s`);
      const free = s.freeRoutes > 0;
      if (free) s.freeRoutes--;
      else {
        if (!canPay(p.hand, piece.cost)) no(`You need ${costText(R, piece.cost)}`);
        pay(s, i, piece.cost);
      }
      s.edges[m.at] = i;
      p.left.route--;
      log(s, `${nm(s, i)} built a ${piece.name.toLowerCase()}.`);
      ev.push({ t: 'build', what: 'route', at: m.at, p: i, free });
      updateLongest(s, ev);
    } else if (m.what === 'camp') {
      if (!canCamp(s, i, m.at)) no('Camps go on your routes, 2+ streets from any other camp');
      if (p.left.camp <= 0) no(`You are out of camps. Turn one into a ${R.pieces.stronghold.name.toLowerCase()}.`);
      if (!canPay(p.hand, piece.cost)) no(`You need ${costText(R, piece.cost)}`);
      pay(s, i, piece.cost);
      s.verts[m.at] = { p: i, lvl: 1 };
      p.left.camp--;
      log(s, `${nm(s, i)} set up a ${piece.name.toLowerCase()}.`);
      ev.push({ t: 'build', what: 'camp', at: m.at, p: i });
      updateLongest(s, ev);
    } else if (m.what === 'stronghold') {
      const b = s.verts[m.at];
      if (!b || b.p !== i || b.lvl !== 1) no(`A ${piece.name.toLowerCase()} upgrades one of your camps`);
      if (p.left.stronghold <= 0) no(`You are out of ${piece.name.toLowerCase()}s`);
      if (!canPay(p.hand, piece.cost)) no(`You need ${costText(R, piece.cost)}`);
      pay(s, i, piece.cost);
      b.lvl = 2;
      p.left.stronghold--;
      p.left.camp++;
      log(s, `${nm(s, i)} got the lights back on: new ${piece.name.toLowerCase()}!`);
      ev.push({ t: 'build', what: 'stronghold', at: m.at, p: i });
    } else no('Build what?');
    s.turnActs++;
  },

  BUY_CARD(s, i, m, ev) {
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const p = s.players[i];
    if (!s.deck.length) no(`No ${R.cardName.toLowerCase()}s left`);
    if (!canPay(p.hand, R.cardCost)) no(`You need ${costText(R, R.cardCost)}`);
    pay(s, i, R.cardCost);
    const k = Number.isInteger(m.pick) && m.pick >= 0 && m.pick < s.deck.length ? m.pick : s.deck.length - 1;
    const card = s.deck.splice(k, 1)[0];
    p.fresh.push(card);
    log(s, `${nm(s, i)} picked up a ${R.cardName.toLowerCase()}.`);
    ev.push({ t: 'buy', p: i, card });
    s.turnActs++;
  },

  PLAY_CARD(s, i, m, ev) {
    if (s.turn !== i) no("It's not your turn");
    if (s.cardPlayed) no('One card per turn');
    const R = rulesOf(s);
    const p = s.players[i];
    const card = R.cards[m.card];
    if (!card || !Object.prototype.hasOwnProperty.call(R.cards, m.card)) no("You don't have that card");
    if (card.effect === 'point') no('That card works on its own');
    const fx = (R.hooks.cardEffects && R.hooks.cardEffects[card.effect]) || CARD_EFFECTS[card.effect];
    if (!fx) no('That card does nothing yet');
    if (s.phase !== 'main' && s.phase !== 'roll') no('Not right now');
    if (!p.cards.includes(m.card)) no(p.fresh.includes(m.card) ? 'Cards bought this turn are ready next turn' : "You don't have that card");
    // act() works on a copy, so if the effect refuses, the card isn't used up.
    fx(s, i, m, ev, card, api(s));
    removeCard(p, m.card);
    s.cardPlayed = true;
    s.turnActs++;
    ev.push({ t: 'card', p: i, card: m.card });
  },

  BANK_TRADE(s, i, m, ev) {
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const { give, get } = m;
    if (!R.res.includes(give) || !R.res.includes(get) || give === get) no('Pick two different resources');
    const rate = rateFor(s, i, give);
    const h = s.players[i].hand;
    if (h[give] < rate) no(`You need ${rate} ${R.resources[give].name}`);
    if (s.bank[get] < 1) no(`The supply is out of ${R.resources[get].name}`);
    h[give] -= rate;
    s.bank[give] += rate;
    s.bank[get]--;
    h[get]++;
    log(s, `${nm(s, i)} traded ${rate} ${R.resources[give].name} for 1 ${R.resources[get].name}.`);
    ev.push({ t: 'bank', p: i, give, get, rate });
    s.turnActs++;
  },

  OFFER(s, i, m, ev) {
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    if (s.trade) no('You already have an offer out');
    if (s.tradesThisTurn >= R.config.maxOffersPerTurn) no('That is enough offers for one turn');
    const give = cleanBundle(R, m.give);
    const want = cleanBundle(R, m.want);
    if (!total(give) || !total(want)) no('Put something on both sides');
    if (R.res.some((r) => give[r] && want[r])) no("Don't give and ask for the same thing");
    if (!canPay(s.players[i].hand, give)) no("You don't have that to give");
    s.trade = { id: s.seq + 1, from: i, give, want, declined: [] };
    s.tradesThisTurn++;
    s.turnActs++;
    log(s, `${nm(s, i)} offers ${bundleText(R, give)} for ${bundleText(R, want)}.`);
    ev.push({ t: 'offer', p: i });
  },

  ACCEPT(s, i, m, ev) {
    const t = s.trade;
    if (!t) no('That offer is gone');
    if (t.from === i) no("That's your own offer");
    if (m.id !== undefined && m.id !== t.id) no('That offer is gone');
    if (t.declined.includes(i)) no('You already passed on it');
    if (!canPay(s.players[i].hand, t.want)) no("You don't have what they want");
    if (!canPay(s.players[t.from].hand, t.give)) no("They don't have that anymore");
    swap(s, t.from, i, t.give, t.want);
    s.trade = null;
    log(s, `${nm(s, i)} took the deal: ${bundleText(rulesOf(s), t.give)} for ${bundleText(rulesOf(s), t.want)}.`);
    ev.push({ t: 'traded', a: t.from, b: i, give: t.give, want: t.want });
  },

  DECLINE(s, i, m, ev) {
    const t = s.trade;
    if (!t || t.from === i) no('Nothing to pass on');
    if (m.id !== undefined && m.id !== t.id) no('That offer is gone');
    if (!t.declined.includes(i)) t.declined.push(i);
    if (t.declined.length >= s.players.length - 1) {
      s.trade = null;
      log(s, 'No takers.');
      ev.push({ t: 'nodeal', p: t.from });
    }
  },

  CANCEL_OFFER(s, i) {
    if (!s.trade || s.trade.from !== i) no('No offer to cancel');
    s.trade = null;
  },

  // Pass & play only: two people at the same screen shake on a deal.
  DEAL(s, i, m, ev) {
    if (!s.hotseat) no('Not in online games');
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const j = m.with;
    if (!Number.isInteger(j) || j === i || !s.players[j]) no('Pick who you are trading with');
    const give = cleanBundle(R, m.give);
    const want = cleanBundle(R, m.want);
    if (!total(give) || !total(want)) no('Put something on both sides');
    if (!canPay(s.players[i].hand, give)) no("You don't have that to give");
    if (!canPay(s.players[j].hand, want)) no(`${nm(s, j)} doesn't have that`);
    swap(s, i, j, give, want);
    log(s, `${nm(s, i)} and ${nm(s, j)} made a deal.`);
    ev.push({ t: 'traded', a: i, b: j, give, want });
    s.turnActs++;
  },

  // Teams: hand cards to your partner on your turn (up to TM.GIFT_MAX a turn).
  GIFT(s, i, m, ev) {
    if (!isTeams(s)) no('Only partners in Teams can do that');
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const j = m.to;
    if (!Number.isInteger(j) || !TM.partners(s, i, j)) no('Pick your partner');
    const give = cleanBundle(R, m.give);
    const n = total(give);
    if (!n) no('Pick cards to send');
    if (s.teams.gifts + n > TM.GIFT_MAX) no(`You can send ${TM.GIFT_MAX} cards a turn`);
    if (!canPay(s.players[i].hand, give)) no("You don't have that to give");
    swap(s, i, j, give, {});
    s.teams.gifts += n;
    log(s, `${nm(s, i)} sent ${n} card${n > 1 ? 's' : ''} to ${nm(s, j)}.`);
    ev.push({ t: 'gift', p: i, to: j, n, give });
    s.turnActs++;
  },

  END_TURN(s, i, m, ev) {
    requireTurn(s, i, 'main');
    const R = rulesOf(s);
    const p = s.players[i];
    p.cards.push(...p.fresh);
    p.fresh = [];
    s.cardPlayed = false;
    s.freeRoutes = 0;
    s.trade = null;
    s.tradesThisTurn = 0;
    s.turnActs = 0;
    if (s.teams) s.teams.gifts = 0;
    if (isNS(s)) NS.nextTurn(s, ev, api(s));
    else {
      s.turn = (s.turn + 1) % s.players.length;
      if (s.turn === (s.first || 0)) s.round++;
      s.phase = 'roll';
      // Raiders: every few crew turns the Boss makes a move.
      if (isRD(s)) RD.afterTurn(s, ev, api(s), pointsOf);
      if (s.status === 'playing') {
        log(s, `${nm(s, s.turn)}'s turn.`);
        ev.push({ t: 'turn', p: s.turn });
      }
    }
    if (R.hooks.afterTurn) R.hooks.afterTurn(s, i, ev, api(s));
  },
};

function swap(s, a, b, give, want) {
  const A = s.players[a].hand;
  const B = s.players[b].hand;
  for (const r of Object.keys(give)) {
    A[r] -= give[r];
    B[r] += give[r];
  }
  for (const r of Object.keys(want)) {
    B[r] -= want[r];
    A[r] += want[r];
  }
}

function checkWin(s, ev) {
  if (isTeams(s)) return TM.checkWin(s, ev, pointsOf, (t) => log(s, t));
  if (s.status !== 'playing' || s.phase === 'setup' || (s.mode && !isRD(s))) return; // Night Shift has its own (nightshift.js)
  const i = s.turn;
  if (pointsOf(s, i) >= s.winPoints) {
    s.status = 'over';
    s.winner = i;
    s.trade = null;
    log(s, `${nm(s, i)} got the grid back on and runs the city!`);
    ev.push({ t: 'win', p: i });
  }
}

// ------------------------------------------------------------------ public API

export function act(state, pid, move) {
  if (!state || state.status !== 'playing') return { ok: false, error: 'The game is over' };
  const i = state.players.findIndex((p) => p.id === pid);
  if (i < 0) return { ok: false, error: "You're not in this game" };
  const R = rulesOf(state);
  const type = move && typeof move.type === 'string' ? move.type : '';
  const own = Object.prototype.hasOwnProperty;
  if (isNS(state) && NS.isOut(state, i)) return { ok: false, error: "You're off the grid. Watch how it ends." };
  const modeMove = isNS(state) && own.call(NS.moves, type) ? NS.moves[type]
    : isRD(state) && own.call(RD.moves, type) ? RD.moves[type] : null;
  const custom = modeMove || (R.hooks.moves && own.call(R.hooks.moves, type) ? R.hooks.moves[type] : null);
  const handler = custom || (own.call(HANDLERS, type) ? HANDLERS[type] : null);
  if (!handler) return { ok: false, error: 'Unknown move' };
  const s = clone(state);
  const ev = [];
  try {
    if (custom) custom(s, i, move, ev, api(s));
    else handler(s, i, move, ev);
    if (R.hooks.afterAction) R.hooks.afterAction(s, i, move, ev, api(s));
    if (isNS(s)) NS.afterAction(s);
  } catch (err) {
    if (err instanceof Oops) return { ok: false, error: err.message };
    throw err;
  }
  s.seq++;
  checkWin(s, ev);
  tally(s, ev);
  s.ev = ev;
  return { ok: true, state: s, events: ev };
}

// Running totals per crew, for the end-of-game awards. Only counts; nothing here changes play.
function newStats() {
  return { got: 0, rolls: 0, sevens: 0, stole: 0, lost: 0, dropped: 0, routes: 0, camps: 0, strongholds: 0, bought: 0, played: 0, trades: 0, banked: 0 };
}
function tally(s, ev) {
  const st = (i) => {
    const p = s.players[i];
    if (!p) return null;
    if (!p.stats) p.stats = newStats(); // a game saved before stats were kept
    return p.stats;
  };
  const add = (i, k, n = 1) => { const x = st(i); if (x) x[k] += n; };
  for (const e of ev) {
    if (e.t === 'produce') e.gains.forEach((g, i) => add(i, 'got', total(g)));
    else if (e.t === 'dice' && !e.order) { add(e.p, 'rolls'); if (e.d[0] + e.d[1] === 7) add(e.p, 'sevens'); }
    else if (e.t === 'steal') { add(e.to, 'stole'); add(e.from, 'lost'); }
    else if (e.t === 'discard') add(e.p, 'dropped', e.n);
    else if (e.t === 'build' && !e.setup) add(e.p, e.what === 'route' ? 'routes' : e.what === 'camp' ? 'camps' : 'strongholds');
    else if (e.t === 'buy') add(e.p, 'bought');
    else if (e.t === 'card') add(e.p, 'played');
    else if (e.t === 'traded') { add(e.a, 'trades'); add(e.b, 'trades'); }
    else if (e.t === 'bank') add(e.p, 'banked');
  }
}

// Player indexes the game is waiting on right now.
export function actors(s) {
  if (!s || s.status !== 'playing') return [];
  if (s.phase === 'discard' && s.discard) return Object.keys(s.discard).map(Number);
  if (isNS(s)) { const a = NS.actors(s); if (a) return a; }
  const out = [s.turn];
  if (s.trade) {
    s.players.forEach((_, j) => {
      if (j !== s.trade.from && !s.trade.declined.includes(j)) out.push(j);
    });
  }
  return out;
}

// What one player is allowed to see: other crews' hands and cards are hidden
// (counts only), and so are the deck order and the dice seed.
export function viewFor(s, pid) {
  const v = clone(s);
  delete v.rng;
  v.deckCount = s.deck.length;
  delete v.deck;
  if (s.layout) v.layout = { left: s.layout.pile.length }; // still face down
  const me = s.players.findIndex((p) => p.id === pid);
  v.me = me;
  const open = s.status !== 'playing';
  v.players.forEach((p, j) => {
    p.handCount = total(p.hand);
    p.cardCount = p.cards.length + p.fresh.length;
    const mate = me >= 0 && !!TM.partners(s, me, j); // Teams: partners see each other's hands
    p.points = pointsOf(s, j, open || j === me || mate);
    if (j !== me && !open && !mate) {
      p.hand = null;
      p.cards = [];
      p.fresh = [];
    }
  });
  v.ev = (s.ev || []).map((e) => {
    if (e.t === 'steal' && me !== e.from && me !== e.to) { const { res, ...rest } = e; return rest; }
    if (e.t === 'buy' && me !== e.p) { const { card, ...rest } = e; return rest; }
    return e;
  });
  if (isNS(s)) NS.view(s, v, me);
  if (isTeams(s)) TM.view(s, v, me, pointsOf);
  if (isRD(s)) RD.view(s, v);
  return v;
}

export function standings(s) {
  const R = rulesOf(s);
  return s.players
    .map((p, i) => ({
      i,
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      points: pointsOf(s, i),
      camps: s.verts.filter((b) => b && b.p === i && b.lvl === 1).length,
      strongholds: s.verts.filter((b) => b && b.p === i && b.lvl === 2).length,
      blocks: [...p.cards, ...p.fresh].filter((c) => R.cards[c] && R.cards[c].effect === 'point').length,
      longest: s.longest === i,
      army: s.army === i,
    }))
    .sort((a, b) => b.points - a.points);
}
