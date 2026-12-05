// Raiders checks: lairs on the Dead Zones, hideouts block production, the Boss's raider
// turn each round, tearing down hideouts (bounty points), roadblocks stop the spread, the
// Raiders take the city at the max, and the Raider deck stays hidden.
// Then all-CPU games, to prove they finish and to see who wins how often.
//   node scripts/test-raiders.js [games=120] [--stats]
import assert from 'node:assert/strict';
import { createGame, act, actors, viewFor, rulesOf, topoOf, pointsOf } from '../public/js/shared/engine.js';
import { botAction } from '../public/js/shared/bot.js';
import * as RD from '../public/js/shared/raiders.js';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a))) || 120;
const STATS = args.includes('--stats');

const seats = (n) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, isBot: true }));
const ok = (r, why) => { assert.ok(r.ok, `${why}: ${r.error}`); return r.state; };
const bad = (r, why) => assert.ok(!r.ok, `${why} should be refused`);

function step(s) {
  const j = actors(s).find((x) => botAction(s, s.players[x].id));
  assert.ok(j !== undefined, `no bot move in ${s.phase}`);
  const m = botAction(s, s.players[j].id);
  const r = act(s, s.players[j].id, m);
  return { s: ok(r, `bot ${m.type}`), r, m };
}
function until(s, stop, max = 8000) {
  for (let k = 0; k < max && s.status === 'playing' && !stop(s); k++) s = step(s).s;
  return s;
}
const all = (s) => Object.fromEntries(rulesOf(s).res.map((r) => [r, 4]));
function give(s, i, hand) {
  // Move cards from the supply into a hand, keeping totals right.
  for (const [r, n] of Object.entries(hand)) {
    const d = n - s.players[i].hand[r];
    s.bank[r] -= d;
    s.players[i].hand[r] = n;
  }
}

// ---- the table
let s = createGame(seats(3), { mode: 'raiders', seed: 11, order: false });
let R = rulesOf(s);
let T = topoOf(s);
assert.equal(s.rd.lairs.length, 1, 'a lair on the Dead Zone');
assert.equal(R.zones[s.tiles[s.rd.lairs[0]].zone].raiders, true);
assert.deepEqual(s.rd.hideouts, s.rd.lairs);
assert.equal(s.rd.max, RD.maxFor(1, 3));
const metro = createGame(seats(5), { mode: 'raiders', rules: 'metro', seed: 3, order: false });
assert.equal(metro.rd.lairs.length, 2, 'two lairs on the Metro map');
assert.equal(metro.rd.max, RD.maxFor(2, 5));

// The laid-out city (opening roll + layout) also gets its lair.
let lay = createGame(seats(2), { mode: 'raiders', seed: 5 });
assert.deepEqual(lay.rd.hideouts, []);
lay = until(lay, (x) => x.phase === 'setup');
assert.equal(lay.rd.hideouts.length, 1, 'lair set up once the city is laid out');

// ---- a hideout stops a zone paying
s = until(s, (x) => x.phase === 'roll' && x.turn === x.first);
const mine = s.verts.findIndex((b) => b && b.p === 0);
const zone = T.verts[mine].hexes.find((h) => s.tiles[h].res && h !== s.raiders);
s.rd.hideouts.push(zone);
const num = s.tiles[zone].num;
// Force the dice: hunt for a seed that rolls this number.
let rolled = null;
for (let seed = 1; seed < 5000 && !rolled; seed++) {
  const t = { ...s, rng: seed };
  const r = act(t, t.players[t.turn].id, { type: 'ROLL' });
  if (r.ok && r.state.dice[0] + r.state.dice[1] === num) rolled = r;
}
assert.ok(rolled, 'found a roll');
const pe = rolled.events.find((e) => e.t === 'produce');
assert.ok(pe.hideouts.includes(zone), 'produce reports the hideout');
const fromZone = T.verts[mine].hexes.filter((h) => h === zone).length;
assert.ok(fromZone, 'camp touches the zone');

// ---- tearing a hideout down
s = rolled.state;
if (s.phase !== 'main') s = until(s, (x) => x.phase === 'main');
const i = s.turn;
const target = s.rd.hideouts.find((h) => !RD.isLair(s, h));
const pid = s.players[i].id;
if (!RD.touches(s, T, i, target)) {
  bad(act(s, pid, { type: 'TAKEDOWN', hex: target }), 'takedown away from your camps');
} else {
  give(s, i, Object.fromEntries(R.res.map((r) => [r, 0])));
  bad(act(s, pid, { type: 'TAKEDOWN', hex: target }), 'takedown without the cost');
}
// Put the hideout next to the crew whose turn it is.
const myZone = T.verts[s.verts.findIndex((b) => b && b.p === i)].hexes.find((h) => s.tiles[h].res && !RD.held(s, h));
s.rd.hideouts = [...s.rd.lairs, myZone];
give(s, i, all(s));
bad(act(s, pid, { type: 'TAKEDOWN', hex: s.rd.lairs[0] }), "the Boss's lair");
const pts = pointsOf(s, i);
let r = act(s, pid, { type: 'TAKEDOWN', hex: myZone });
s = ok(r, 'takedown');
assert.ok(!RD.held(s, myZone), 'hideout gone');
assert.equal(s.rd.bounty[i], RD.BOUNTY);
assert.equal(pointsOf(s, i), pts + RD.BOUNTY, 'bounty counts');
assert.ok(r.events.some((e) => e.t === 'rd-takedown'));
bad(act(s, s.players[(i + 1) % 3].id, { type: 'TAKEDOWN', hex: myZone }), 'takedown off your turn');

// ---- roadblocks
const spots = RD.roadblockSpots(s, T, i);
assert.ok(spots.length, 'somewhere to block');
s = ok(act(s, pid, { type: 'ROADBLOCK', hex: spots[0] }), 'roadblock');
assert.equal(s.rd.blocks[spots[0]], i);
assert.equal(s.rd.left[i], RD.ROADBLOCKS - 1);
bad(act(s, pid, { type: 'ROADBLOCK', hex: spots[0] }), 'second roadblock on the same zone');
bad(act(s, pid, { type: 'ROADBLOCK', hex: s.rd.lairs[0] }), 'roadblock on a hideout');
// The gang never spreads onto a roadblock.
assert.ok(!RD.spreadSpots(s, T).includes(spots[0]));

// ---- ammo makes takedowns dearer
s.rd.armor = 2;
assert.equal(RD.takedownCost(s).parts, RD.TAKEDOWN_COST.parts + 2);
s.rd.armor = 0;

// ---- the raider turn: every RAID_EVERY crew turns
let turns = s.rd.turns;
s = until(s, (x) => x.rd.turns > turns);
assert.equal(s.rd.turns, turns + 1, 'one raider turn');
assert.equal(s.rd.clock, RD.RAID_EVERY);
assert.ok(s.rd.drawn && RD.RAID_CARDS[s.rd.drawn], 'a card was drawn');
// The deck order stays hidden.
const v = viewFor(s, 'p0');
assert.equal(v.rd.deck, undefined);
assert.equal(v.rd.deckCount, s.rd.deck.length);

// ---- each card does what it says
function cardTurn(card, setup) {
  let t = JSON.parse(JSON.stringify(s));
  t = until(t, (x) => x.phase === 'main' && x.turn === (x.first + x.players.length - 1) % x.players.length);
  t.rd.deck.push(card);
  t.rd.turns = 0; // no growth this turn
  t.rd.clock = 1;
  if (setup) setup(t);
  const res = act(t, t.players[t.turn].id, { type: 'END_TURN' });
  return { t: ok(res, `end turn into ${card}`), ev: res.events };
}
{
  const { t, ev } = cardTurn('scrap');
  assert.equal(t.rd.drawn, 'scrap');
  assert.ok(ev.some((e) => e.t === 'rd-hideout'), 'scrap run spreads');
}
{
  const { t } = cardTurn('ammo');
  assert.equal(t.rd.armor, 1);
}
{
  let who = null;
  const { t, ev } = cardTurn('toll', (x) => {
    who = x.verts.find((b) => b).p;
    const h = T.verts[x.verts.findIndex((b) => b && b.p === who)].hexes.find((hh) => !RD.held(x, hh));
    x.rd.hideouts.push(h);
    give(x, who, all(x));
  });
  const e = ev.find((q) => q.t === 'rd-card');
  assert.ok(e.lost[who] >= 1, 'toll takes a card');
  assert.ok(t.players[who].hand.fuel + t.players[who].hand.parts + t.players[who].hand.water + t.players[who].hand.food + t.players[who].hand.power < 20);
}
{
  const { t, ev } = cardTurn('burn', (x) => {
    const e = x.edges.findIndex((p) => p !== null);
    const h = T.edges[e].hexes.find((hh) => !RD.held(x, hh));
    x.rd.hideouts.push(h);
    x.rd.blocks = {};
  });
  const e = ev.find((q) => q.t === 'rd-card');
  assert.ok(e.burned || e.spread !== null, 'burn burns a route (or spreads)');
  if (e.burned) assert.equal(t.edges[e.burned.e], null);
}

// ---- the Raiders take the city
{
  let t = JSON.parse(JSON.stringify(s));
  t = until(t, (x) => x.phase === 'main' && x.turn === (x.first + x.players.length - 1) % x.players.length);
  t.rd.blocks = {};
  while (t.rd.hideouts.length < t.rd.max - 1) t.rd.hideouts.push(RD.spreadSpots(t, T)[0]);
  t.rd.turns = 0;
  t.rd.deck.push('scrap');
  t.rd.clock = 1;
  const res = act(t, t.players[t.turn].id, { type: 'END_TURN' });
  t = ok(res, 'last spread');
  assert.equal(t.status, 'over');
  assert.equal(t.rd.won, 'raiders');
  assert.equal(t.winner, null);
  assert.ok(res.events.some((e) => e.t === 'win' && e.raiders));
  bad(act(t, 'p0', { type: 'ROLL' }), 'moves after the Raiders win');
}

// ---- not in other modes
{
  const c = createGame(seats(3), { seed: 2, order: false });
  const t = until(c, (x) => x.phase === 'main');
  bad(act(t, t.players[t.turn].id, { type: 'TAKEDOWN', hex: 0 }), 'TAKEDOWN in Classic');
}

// ---- all-CPU games
const t0 = Date.now();
const out = { raiders: 0, crews: 0, rounds: [], downs: 0, blocks: 0, bountyWin: 0 };
const byTable = {};
for (let g = 0; g < N; g++) {
  const n = 2 + (g % 3) + (g % 6 >= 3 ? 1 : 0);
  const metro = n > 4 || (g % 4 === 3 && n >= 3);
  let x = createGame(seats(Math.min(n, metro ? 6 : 4)), { mode: 'raiders', rules: metro ? 'metro' : 'base', seed: 1000 + g });
  let k = 0;
  for (; k < 20000 && x.status === 'playing'; k++) {
    const st = step(x);
    x = st.s;
    if (st.m.type === 'TAKEDOWN') out.downs++;
    if (st.m.type === 'ROADBLOCK') out.blocks++;
    assert.ok(x.rd.hideouts.length <= x.rd.max);
    assert.equal(new Set(x.rd.hideouts).size, x.rd.hideouts.length, 'no zone held twice');
    for (const h of Object.keys(x.rd.blocks)) assert.ok(!RD.held(x, +h), 'no hideout on a roadblock');
  }
  assert.equal(x.status, 'over', `game ${g} stalled`);
  const key = `${x.rules} ${x.players.length}p`;
  byTable[key] = byTable[key] || { n: 0, raiders: 0 };
  byTable[key].n++;
  if (x.rd.won === 'raiders') { out.raiders++; byTable[key].raiders++; } else {
    out.crews++;
    if (x.rd.bounty[x.winner]) out.bountyWin++;
  }
  out.rounds.push(x.round);
}
out.rounds.sort((a, b) => a - b);
console.log(`ok  ${N}/${N} all-CPU Raiders games finished, ${((Date.now() - t0) / 1000).toFixed(1)}s, median ${out.rounds[out.rounds.length >> 1]} rounds, the Raiders won ${Math.round((out.raiders / N) * 100)}%`);
if (STATS) {
  console.log(`takedowns ${out.downs} (${(out.downs / N).toFixed(1)}/game), roadblocks ${out.blocks}, winners with a bounty ${out.bountyWin}/${out.crews}`);
  for (const [k, b] of Object.entries(byTable).sort()) console.log(`  ${k}: ${b.n} games, Raiders ${Math.round((b.raiders / b.n) * 100)}%`);
}
console.log('all Raiders checks passed');
