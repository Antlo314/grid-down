// Night Shift checks: roles, the night, dawn talk, the vote, feeding the generator,
// who wins, and that nobody's screen shows a secret. Then all-CPU games, to prove
// they always finish and to see how often each side wins (that's how targetFor in
// nightshift.js is tuned).
//   node scripts/test-nightshift.js [games=120] [--stats]
import assert from 'node:assert/strict';
import { createGame, act, actors, viewFor, rulesOf, total, topoOf } from '../public/js/shared/engine.js';
import { botAction, timeoutMove } from '../public/js/shared/bot.js';
import { rolesFor, targetFor, nightsFor, centerHex, inLight, HAND_MAX, NIGHT_CARDS } from '../public/js/shared/nightshift.js';


const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a))) || 120;
const STATS = args.includes('--stats');

const seats = (n) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, isBot: true }));
const id = (k) => `p${k}`;
const ok = (r, why) => { assert.ok(r.ok, `${why}: ${r.error}`); return r.state; };
const bad = (r, why) => assert.ok(!r.ok, `${why} should be refused`);

// Bots play until `stop(s)` is true (or the game ends).
function until(s, stop, max = 3000) {
  for (let k = 0; k < max && s.status === 'playing' && !stop(s); k++) {
    // the first one with something to do (someone who made an offer waits on the others)
    const j = actors(s).find((k) => botAction(s, s.players[k].id));
    assert.ok(j !== undefined, `no bot move in ${s.phase}`);
    const m = botAction(s, s.players[j].id);
    s = ok(act(s, s.players[j].id, m), `bot ${m.type}`);
  }
  return s;
}

function bankCheck(s, where) {
  const R = rulesOf(s);
  for (const r of R.res) {
    const sum = s.bank[r] + s.players.reduce((a, p) => a + p.hand[r], 0);
    assert.equal(sum, R.config.bankEach, `${where}: ${r} total ${sum}`);
    for (const p of s.players) assert.ok(p.hand[r] >= 0, `${where}: negative hand`);
  }
}

// Nobody's screen shows a secret: others' roles (unless both are Looters, or the
// role was shown when they were cut off), anyone's night move or vote, others' notes.
function viewCheck(s, where) {
  if (s.status !== 'playing') return;
  s.players.forEach((p, me) => {
    const v = viewFor(s, p.id);
    const json = JSON.stringify(v);
    assert.ok(!json.includes('"choices"'), `${where}: night moves leak`);
    assert.ok(!/"votes":\{"\d/.test(JSON.stringify(v.ns.votes || {})) && v.ns.votes === undefined, `${where}: votes leak`);
    v.ns.roles.forEach((r, j) => {
      if (j === me) assert.equal(r, s.ns.roles[me]);
      else if (s.ns.out[j]) assert.equal(r, s.ns.roles[j]);
      else if (s.ns.roles[me] === 'looter' && s.ns.roles[j] === 'looter') assert.equal(r, 'looter');
      else assert.equal(r, null, `${where}: ${p.name} can see ${s.players[j].name}'s role`);
    });
    v.ns.notes.forEach((n, j) => { if (j !== me) assert.equal(n.length, 0, `${where}: notes leak`); });
    v.ns.cards.forEach((c, j) => { if (j !== me) assert.equal(c, null, `${where}: Night cards leak`); });
    assert.deepEqual(v.ns.cards[me], s.ns.cards[me]);
  });
}

// ------------------------------------------------------------------ rules

// A guard who stops a raid sees who it was half the time; otherwise it was too dark.
const guardSaw = (note, night, about, at) => assert.ok(
  JSON.stringify(note) === JSON.stringify({ night, kind: 'caught', about, at }) || JSON.stringify(note) === JSON.stringify({ night, kind: 'chased', at }),
  `guard's note: ${JSON.stringify(note)}`,
);

{
  assert.throws(() => createGame(seats(3), { mode: 'nightshift', order: false }), /at least 4/);
  assert.throws(() => createGame(seats(4), { mode: 'daytime', order: false }), /Unknown mode/);
  for (const [n, rules] of [[4, 'base'], [5, 'metro'], [6, 'metro']]) {
    const s = createGame(seats(n), { rules, mode: 'nightshift', seed: 40 + n, order: false });
    const want = rolesFor(n);
    assert.equal(s.ns.roles.filter((r) => r === 'looter').length, want.looters);
    assert.equal(s.ns.roles.filter((r) => r === 'watch').length, want.watch);
    assert.equal(s.ns.target, targetFor(n));
    assert.equal(s.ns.nights, nightsFor(n));
    // the City Generator stands on the middle zone; Dead Zones drop by one
    const T = topoOf(s);
    assert.equal(s.ns.gen, centerHex(T));
    assert.equal(s.tiles[s.ns.gen].zone, 'gen');
    assert.equal(s.tiles[s.ns.gen].res, null);
    assert.equal(s.tiles.filter((t) => t.zone === 'gen').length, 1);
    assert.equal(s.tiles.filter((t) => t.zone === 'dead').length, rules === 'base' ? 0 : 1);
    assert.ok(s.tiles.every((t) => (t.res ? t.num >= 2 : !t.num)), 'every supply zone has a number');
    assert.ok(T.hexes[s.ns.gen].v.every((v) => s.ns.litVerts.includes(v)));
    // everyone starts with a Night card of their side (Looters with more when they're alone)
    s.ns.cards.forEach((c, j) => {
      assert.equal(c.length, s.ns.roles[j] === 'looter' ? (want.looters === 1 ? 2 : 1) : 1);
      for (const k of c) assert.equal(NIGHT_CARDS[k].side, s.ns.roles[j] === 'looter' ? 'looter' : 'crew');
    });
    viewCheck(s, `new ${n}p game`);
  }
  console.log('ok  roles dealt by table size, and each crew sees only its own (Looters see each other)');
  console.log('ok  the City Generator takes the middle zone; everyone gets a hidden Night card');

  // laying out the city by hand: the generator is already down, one fewer Dead Zone in the pile
  let s = createGame(seats(4), { mode: 'nightshift', seed: 3 });
  assert.equal(s.tiles[s.ns.gen].zone, 'gen');
  assert.equal(s.layout.pile.length, s.tiles.length - 1);
  assert.ok(!s.layout.pile.includes('dead'));
  s = until(s, (x) => x.phase === 'setup');
  assert.equal(s.tiles[s.ns.gen].zone, 'gen');
  assert.ok(s.tiles.every((t) => t && (t.res ? t.num >= 2 : !t.num)));
  console.log('ok  laying out the city by hand works around the generator');
}

// ------------------------------------------------------------------ Night cards and events
{
  // set up a night by hand: P0 is the Looter
  const night = (seed, cards, event) => {
    let s = createGame(seats(4), { mode: 'nightshift', seed, order: false });
    s.ns.roles = ['looter', 'crew', 'crew', 'crew'];
    s = until(s, (x) => x.phase === 'dusk');
    s.ns.cards = cards.map((c) => c.slice());
    s.ns.event = event || 'calm';
    const R = rulesOf(s);
    for (const j of [1, 2, 3]) { for (const r of R.res) s.players[j].hand[r] = 0; s.players[j].hand.food = 3; }
    for (const r of R.res) s.bank[r] = R.config.bankEach - s.players.reduce((a, p) => a + p.hand[r], 0);
    return s;
  };
  const go = (s, moves) => { for (const [j, m] of moves) s = ok(act(s, id(j), { type: 'NIGHT', ...m }), `night ${JSON.stringify(m)}`); return s; };

  // you can only play a card you hold, and a targeted card needs a target
  let s = night(1, [['smoke'], ['flashlight'], ['deadbolt'], ['radio']]);
  bad(act(s, id(1), { type: 'NIGHT', act: 'rest', card: 'deadbolt' }), 'playing a card you don\'t hold');
  bad(act(s, id(1), { type: 'NIGHT', act: 'rest', card: 'flashlight' }), 'a flashlight on nobody');
  bad(act(s, id(1), { type: 'NIGHT', act: 'rest', card: 'flashlight', cardAt: 1 }), 'a flashlight on yourself');
  // deadbolt: the raid on P2 fails; flashlight sees where P0 went; radio names someone who went out
  s = go(s, [[0, { act: 'raid', at: 2 }], [1, { act: 'rest', card: 'flashlight', cardAt: 0 }], [2, { act: 'rest', card: 'deadbolt' }], [3, { act: 'guard', at: 3, card: 'radio' }]]);
  assert.equal(s.phase, 'dawn');
  assert.equal(total(s.players[2].hand), 4, 'the deadbolt held (and resting paid)');
  assert.ok(s.ns.reports.at(-1).raids[0].locked);
  assert.deepEqual(s.ns.notes[1].at(-1), { night: 1, kind: 'went', about: 0, at: 2 }, 'the flashlight sees where');
  assert.deepEqual(s.ns.reports.at(-1).tips, [0], 'the radio names the one who went out');
  assert.ok(s.log.some((l) => /deadbolt held/.test(l.text)) && s.log.some((l) => /Radio tip: P0 was seen out/.test(l.text)));
  assert.deepEqual(s.ns.cards, [['smoke'], [], [], []], 'played cards are gone (a locked-out raid finds nothing)');
  viewCheck(s, 'cards');
  console.log('ok  Night cards: deadbolt stops a raid, a flashlight sees where, the radio names who went out');

  // smoke: the guard can't see who it was; cut the lights: patrols see nothing; fake tip names a crew
  s = night(2, [['smoke', 'faketip'], [], [], []]);
  s = go(s, [[0, { act: 'raid', at: 2, card: 'smoke' }], [1, { act: 'guard', at: 2 }], [2, { act: 'patrol', at: 0 }], [3, { act: 'rest' }]]);
  assert.deepEqual(s.ns.notes[1].at(-1), { night: 1, kind: 'chased', at: 2 }, 'smoke hides the raider from the guard');
  assert.deepEqual(s.ns.notes[2].at(-1), { night: 1, kind: 'dark', about: 0 }, 'smoke hides the raider from a patrol');
  s = night(3, [['lightsout', 'faketip'], [], [], []]);
  s = go(s, [[0, { act: 'sabotage', card: 'faketip', cardAt: 3 }], [1, { act: 'patrol', at: 3 }], [2, { act: 'patrol', at: 0 }], [3, { act: 'rest' }]]);
  assert.deepEqual(s.ns.reports.at(-1).tips, [3], 'a fake tip reads like a real one');
  assert.deepEqual(s.ns.notes[2].at(-1), { night: 1, kind: 'out', about: 0 });
  s = night(4, [['lightsout'], [], [], []]);
  s = go(s, [[0, { act: 'sabotage', card: 'lightsout' }], [1, { act: 'patrol', at: 3 }], [2, { act: 'patrol', at: 0 }], [3, { act: 'rest' }]]);
  assert.deepEqual(s.ns.notes[2].at(-1), { night: 1, kind: 'dark', about: 0 }, 'cut lights: patrols see nothing');
  assert.ok(s.ns.reports.at(-1).dark);
  console.log('ok  Looter cards: smoke, cut the lights, and a fake tip');

  // events: sirens (raids take 1), supply drop (rest pays 2), storm (patrols blind), moon (guards always see)
  s = night(5, [[], [], [], []], 'sirens');
  s = go(s, [[0, { act: 'raid', at: 2 }], [1, { act: 'rest' }], [2, { act: 'patrol', at: 3 }], [3, { act: 'rest' }]]);
  assert.equal(total(s.players[2].hand), 2, 'sirens: a raid takes 1');
  s = night(6, [[], [], [], []], 'drop');
  s = go(s, [[0, { act: 'rest' }], [1, { act: 'rest' }], [2, { act: 'patrol', at: 0 }], [3, { act: 'rest' }]]);
  assert.equal(total(s.players[1].hand), 5, 'supply drop: resting pays 2');
  s = night(7, [[], [], [], []], 'storm');
  s = go(s, [[0, { act: 'rest' }], [1, { act: 'patrol', at: 0 }], [2, { act: 'rest' }], [3, { act: 'rest' }]]);
  assert.deepEqual(s.ns.notes[1].at(-1), { night: 1, kind: 'dark', about: 0 }, 'storm: patrols see nothing');
  for (let k = 0; k < 6; k++) {
    s = night(10 + k, [[], [], [], []], 'moon');
    s = go(s, [[0, { act: 'raid', at: 2 }], [1, { act: 'guard', at: 2 }], [2, { act: 'rest' }], [3, { act: 'rest' }]]);
    assert.deepEqual(s.ns.notes[1].at(-1), { night: 1, kind: 'caught', about: 0, at: 2 }, 'full moon: the guard always sees');
  }
  s = night(8, [[], [], [], []], 'fog');
  s = go(s, [[0, { act: 'raid', at: 2 }], [1, { act: 'guard', at: 2 }], [2, { act: 'rest' }], [3, { act: 'rest' }]]);
  assert.deepEqual(s.ns.notes[1].at(-1), { night: 1, kind: 'chased', at: 2 }, 'fog: the guard stops it but can\'t see');
  // a surge night: tomorrow, feeding counts double
  s = night(9, [[], [], [], []], 'surge');
  s = go(s, [[0, { act: 'rest' }], [1, { act: 'rest' }], [2, { act: 'rest' }], [3, { act: 'rest' }]]);
  for (const j of [0, 1, 2, 3]) s = ok(act(s, id(j), { type: 'TALK' }), 'pass');
  for (const j of [0, 1, 2, 3]) s = ok(act(s, id(j), { type: 'VOTE', at: null }), 'skip');
  assert.ok(s.ns.surge);
  s = until(s, (x) => x.phase === 'main');
  const k = s.turn;
  const r = rulesOf(s).res.find((x) => x !== 'power' && s.players[k].hand[x] > 0);
  if (r) {
    const p = s.ns.power;
    s = ok(act(s, id(k), { type: 'FEED', give: { [r]: 1 } }), 'surge feed');
    assert.equal(s.ns.power - p, 2, 'surge: feeding counts double');
  }
  s = until(s, (x) => x.phase === 'dusk');
  assert.ok(!s.ns.surge, 'the surge ends at dusk');
  assert.ok(s.ns.event !== 'surge', 'no event twice in a row');
  console.log('ok  night events: sirens, supply drop, storm, full moon, fog, power surge');

  // feeding draws a Night card every 5 Power, up to a hand of 3
  s = createGame(seats(4), { mode: 'nightshift', seed: 31, order: false });
  s = until(s, (x) => x.phase === 'main');
  const j = s.turn;
  const R = rulesOf(s);
  for (const x of R.res) s.players[j].hand[x] = 0;
  s.players[j].hand.fuel = 9; s.players[j].hand.power = 6;
  for (const x of R.res) s.bank[x] = R.config.bankEach - s.players.reduce((a, p) => a + p.hand[x], 0);
  s.ns.cards[j] = [];
  s = ok(act(s, id(j), { type: 'FEED', give: { fuel: 4 } }), 'feed 4');
  assert.equal(s.ns.cards[j].length, 0);
  s = ok(act(s, id(j), { type: 'FEED', give: { fuel: 1 } }), 'feed 1 more');
  assert.equal(s.ns.cards[j].length, 1, '5 Power fed: a card');
  s = ok(act(s, id(j), { type: 'FEED', give: { power: 6, fuel: 4 } }), 'feed 16');
  assert.equal(s.ns.cards[j].length, HAND_MAX, 'never more than a full hand');
  console.log('ok  feeding the generator earns a Night card every 5 Power (hand of 3 at most)');

  // the light: a crew whose camps are all next to the generator is in it
  s = createGame(seats(4), { mode: 'nightshift', seed: 5, order: false });
  const T = topoOf(s);
  s.verts = s.verts.map(() => null);
  s.verts[T.hexes[s.ns.gen].v[0]] = { p: 1, lvl: 1 };
  assert.ok(inLight(s, 1));
  const far = s.verts.findIndex((_, v) => !s.ns.litVerts.includes(v));
  s.verts[far] = { p: 1, lvl: 1 };
  assert.ok(!inLight(s, 1));
  console.log('ok  a crew with every camp next to the generator is in its light');
}

{
  let s = createGame(seats(4), { mode: 'nightshift', seed: 9, order: false });
  s.ns.roles = ['looter', 'crew', 'crew', 'crew'];
  s = until(s, (x) => x.phase === 'main' && x.turn === 0);
  // feeding: only on your turn, only what you have; Power cells count double
  s.players[0].hand = { ...s.players[0].hand, fuel: 0, parts: 0, water: 0, food: 0, power: 0 };
  s.players[0].hand.fuel = 2; s.players[0].hand.power = 1;
  s.bank.fuel -= 2; s.bank.power -= 1;
  // (give the bank back what we took off P0's hand earlier so totals still add up)
  const R = rulesOf(s);
  for (const r of R.res) s.bank[r] = R.config.bankEach - s.players.reduce((a, p) => a + p.hand[r], 0);
  bad(act(s, id(1), { type: 'FEED', give: { fuel: 1 } }), 'feeding on someone else\'s turn');
  bad(act(s, id(0), { type: 'FEED', give: { fuel: 3 } }), 'feeding more than you have');
  bad(act(s, id(0), { type: 'FEED', give: {} }), 'feeding nothing');
  bad(act(s, id(0), { type: 'FEED', give: { fuel: -1 } }), 'feeding a negative');
  const before = s.ns.power;
  s = ok(act(s, id(0), { type: 'FEED', give: { fuel: 2, power: 1 } }), 'feed');
  assert.equal(s.ns.power - before, 4);
  assert.equal(s.ns.fed[0], 4);
  bankCheck(s, 'after feeding');
  console.log('ok  feeding the generator: your turn, your supplies, Power counts double');

  // everyone ends their turn: night falls, the game waits on all 4
  s = until(s, (x) => x.phase === 'dusk');
  assert.equal(s.ns.night, 1);
  assert.deepEqual(actors(s), [0, 1, 2, 3]);
  bad(act(s, id(0), { type: 'ROLL' }), 'rolling at night');
  bad(act(s, id(1), { type: 'NIGHT', act: 'raid', at: 2 }), 'a crew raiding');
  bad(act(s, id(1), { type: 'NIGHT', act: 'sabotage' }), 'a crew sabotaging');
  bad(act(s, id(1), { type: 'NIGHT', act: 'patrol', at: 1 }), 'patrolling yourself');
  bad(act(s, id(1), { type: 'NIGHT', act: 'dance' }), 'a made-up move');
  bad(act(s, id(1), { type: 'NIGHT', act: 'guard', at: 9 }), 'guarding nobody');

  // P0 (Looter) raids P2, who P1 guards: blocked, and P1 sees who it was.
  // P3 patrols P0 and sees them go out.
  for (const r of R.res) { s.players[2].hand[r] = 0; }
  s.players[2].hand.food = 3;
  for (const r of R.res) s.bank[r] = R.config.bankEach - s.players.reduce((a, p) => a + p.hand[r], 0);
  const n0 = total(s.players[0].hand);
  s = ok(act(s, id(0), { type: 'NIGHT', act: 'raid', at: 2 }), 'raid');
  bad(act(s, id(0), { type: 'NIGHT', act: 'rest' }), 'picking twice');
  viewCheck(s, 'mid-dusk');
  s = ok(act(s, id(1), { type: 'NIGHT', act: 'guard', at: 2 }), 'guard');
  s = ok(act(s, id(2), { type: 'NIGHT', act: 'rest' }), 'rest');
  s = ok(act(s, id(3), { type: 'NIGHT', act: 'patrol', at: 0 }), 'patrol');
  assert.equal(s.phase, 'dawn');
  assert.equal(total(s.players[0].hand), n0, 'a blocked raid takes nothing');
  guardSaw(s.ns.notes[1].at(-1), 1, 0, 2);
  assert.deepEqual(s.ns.notes[3].at(-1), { night: 1, kind: 'out', about: 0 });
  assert.equal(total(s.players[2].hand), 4, 'resting gives 1 supply');
  assert.ok(s.log.some((l) => /tried to raid P2's camp/.test(l.text)));
  viewCheck(s, 'dawn');
  bankCheck(s, 'dawn');
  console.log('ok  the night: a guard stops a raid and sees the raider, a patrol sees who went out, resting pays');

  // dawn: say what you saw, then vote
  bad(act(s, id(1), { type: 'VOTE', at: 0 }), 'voting before the talk is done');
  bad(act(s, id(1), { type: 'TALK', about: 0, kind: 'lied' }), 'a made-up claim');
  s = ok(act(s, id(1), { type: 'TALK', about: 0, kind: 'caught' }), 'claim');
  assert.deepEqual(s.ns.claims.at(-1), { night: 1, by: 1, about: 0, kind: 'caught' });
  bad(act(s, id(1), { type: 'TALK' }), 'talking twice');
  s = ok(act(s, id(0), { type: 'TALK', about: 1, kind: 'caught' }), 'counter-claim');
  s = ok(act(s, id(2), { type: 'TALK' }), 'pass');
  s = ok(act(s, id(3), { type: 'TALK', about: 0, kind: 'out' }), 'claim');
  assert.equal(s.phase, 'vote');
  bad(act(s, id(1), { type: 'VOTE', at: 1 }), 'voting for yourself');
  s = ok(act(s, id(1), { type: 'VOTE', at: 0 }), 'vote');
  viewCheck(s, 'mid-vote');
  assert.equal(viewFor(s, id(1)).ns.myVote, 0);
  assert.equal(viewFor(s, id(2)).ns.myVote, undefined);
  s = ok(act(s, id(0), { type: 'VOTE', at: 1 }), 'vote');
  s = ok(act(s, id(2), { type: 'VOTE', at: null }), 'skip');
  s = ok(act(s, id(3), { type: 'VOTE', at: 1 }), 'vote');
  // 2 for P1, 1 for P0, 1 skip: P1 (an honest crew) is cut off
  assert.equal(s.ns.results.at(-1).out, 1);
  assert.equal(s.ns.results.at(-1).role, 'crew');
  assert.ok(s.ns.out[1]);
  assert.equal(total(s.players[1].hand), 0, 'their supplies go back to the city');
  bankCheck(s, 'after the cut-off');
  assert.equal(s.status, 'playing');
  assert.equal(s.phase, 'roll');
  bad(act(s, id(1), { type: 'TALK' }), 'a crew who is off the grid acting');
  assert.ok(viewFor(s, id(2)).ns.roles[1] === 'crew', 'a cut-off crew\'s role is shown');
  console.log('ok  dawn talk, then the vote; the most votes (more than skips) is cut off and shown');

  // P1 never gets a turn again, never gets asked about trades, and their camps go quiet
  const turns = new Set();
  let asked = false;
  s = until(s, (x) => {
    if (x.phase === 'roll' || x.phase === 'main') turns.add(x.turn);
    if (x.trade && actors(x).includes(1)) asked = true;
    return x.phase === 'dusk';
  });
  assert.ok(!turns.has(1), 'a cut-off crew takes no turns');
  assert.ok(!asked, 'a cut-off crew is not asked to trade');
  assert.ok(!actors(s).includes(1), 'a cut-off crew picks no night move');
  assert.equal(total(s.players[1].hand), 0, 'a cut-off crew\'s camps make nothing');
  console.log('ok  a crew cut off the grid sits out: no turns, no trades, no night, no vote');

  // the last night ends with the generator short: the Looters win
  let t = JSON.parse(JSON.stringify(s));
  t.ns.night = t.ns.nights;
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'NIGHT', act: 'rest' }), 'rest');
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'TALK' }), 'pass');
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'VOTE', at: null }), 'skip');
  assert.equal(t.status, 'over');
  assert.equal(t.ns.won, 'looter');
  assert.equal(t.winner, 0);
  console.log('ok  the last night ends with the city dark: the Looters win');

  // Two crews vote the Looter off: the crews win
  t = JSON.parse(JSON.stringify(s));
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'NIGHT', act: 'rest' }), 'rest');
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'TALK' }), 'pass');
  t = ok(act(t, id(2), { type: 'VOTE', at: 0 }), 'vote');
  t = ok(act(t, id(3), { type: 'VOTE', at: 0 }), 'vote');
  t = ok(act(t, id(0), { type: 'VOTE', at: 2 }), 'vote');
  assert.equal(t.status, 'over');
  assert.equal(t.ns.won, 'crew');
  assert.ok([2, 3].includes(t.winner));
  assert.deepEqual(viewFor(t, id(2)).ns.roles, ['looter', 'crew', 'crew', 'crew'], 'every role is shown at the end');
  console.log('ok  every Looter cut off: the crews win, and all roles are shown');

  // A crew cut off leaves 1 Looter vs 1 crew: the Looters win on numbers
  t = JSON.parse(JSON.stringify(s));
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'NIGHT', act: 'rest' }), 'rest');
  for (const j of [0, 2, 3]) t = ok(act(t, id(j), { type: 'TALK' }), 'pass');
  t = ok(act(t, id(2), { type: 'VOTE', at: 3 }), 'vote');
  t = ok(act(t, id(0), { type: 'VOTE', at: 3 }), 'vote');
  t = ok(act(t, id(3), { type: 'VOTE', at: 2 }), 'vote');
  assert.equal(t.ns.won, 'looter');
  console.log('ok  Looters matching the crews in number: the Looters win');

  // Filling the generator wins on the spot
  t = until(createGame(seats(4), { mode: 'nightshift', seed: 12, order: false }), (x) => x.phase === 'main');
  const k = t.turn;
  for (const r of R.res) t.players[k].hand[r] = 0;
  t.players[k].hand.power = 3;
  for (const r of R.res) t.bank[r] = R.config.bankEach - t.players.reduce((a, p) => a + p.hand[r], 0);
  t.ns.power = t.ns.target - 6;
  t = ok(act(t, id(k), { type: 'FEED', give: { power: 3 } }), 'final feed');
  assert.equal(t.status, 'over');
  assert.equal(t.ns.won, t.ns.roles[k] === 'looter' ? 'crew' : 'crew');
  console.log('ok  a full generator: the lights come on and the crews win');
}

{
  // sabotage, the Night Watch, and a tie vote
  let s = createGame(seats(5), { rules: 'metro', mode: 'nightshift', seed: 21, order: false });
  s.ns.roles = ['crew', 'looter', 'watch', 'crew', 'crew'];
  s = until(s, (x) => x.phase === 'dusk');
  s.ns.power = 10;
  s = ok(act(s, id(1), { type: 'NIGHT', act: 'sabotage' }), 'sabotage');
  s = ok(act(s, id(2), { type: 'NIGHT', act: 'patrol', at: 1 }), 'watch');
  s = ok(act(s, id(0), { type: 'NIGHT', act: 'guard', at: 3 }), 'guard');
  s = ok(act(s, id(3), { type: 'NIGHT', act: 'patrol', at: 0 }), 'patrol');
  s = ok(act(s, id(4), { type: 'NIGHT', act: 'rest' }), 'rest');
  assert.equal(s.ns.power, 6, 'sabotage knocks 4 off');
  assert.deepEqual(s.ns.notes[2].at(-1), { night: 1, kind: 'went', about: 1, at: 'gen' }, 'the Night Watch sees where');
  assert.deepEqual(s.ns.notes[3].at(-1), { night: 1, kind: 'out', about: 0 });
  for (const j of [0, 1, 2, 3, 4]) s = ok(act(s, id(j), { type: 'TALK' }), 'pass');
  s = ok(act(s, id(0), { type: 'VOTE', at: 1 }), 'vote');
  s = ok(act(s, id(2), { type: 'VOTE', at: 1 }), 'vote');
  s = ok(act(s, id(1), { type: 'VOTE', at: 2 }), 'vote');
  s = ok(act(s, id(3), { type: 'VOTE', at: 2 }), 'vote');
  s = ok(act(s, id(4), { type: 'VOTE', at: null }), 'skip');
  assert.equal(s.ns.results.at(-1).out, null, 'a tie cuts nobody');
  // next night, a guard on the generator stops sabotage
  s = until(s, (x) => x.phase === 'dusk');
  const p = s.ns.power;
  s = ok(act(s, id(1), { type: 'NIGHT', act: 'sabotage' }), 'sabotage');
  s = ok(act(s, id(0), { type: 'NIGHT', act: 'guard', at: 'gen' }), 'guard gen');
  for (const j of [2, 3, 4]) s = ok(act(s, id(j), { type: 'NIGHT', act: 'rest' }), 'rest');
  assert.equal(s.ns.power, p);
  guardSaw(s.ns.notes[0].at(-1), 2, 1, 'gen');
  console.log('ok  sabotage, a guard on the generator, the Night Watch, and a tie vote');
}

{
  // a slow or disconnected player: the timer's move keeps every phase going
  let s = createGame(seats(4), { mode: 'nightshift', seed: 77, order: false });
  s = until(s, (x) => x.phase === 'dusk');
  for (const ph of ['dusk', 'dawn', 'vote']) {
    assert.equal(s.phase, ph);
    for (const j of actors(s)) s = ok(act(s, id(j), timeoutMove(s, id(j))), `timeout in ${ph}`);
  }
  assert.ok(s.phase === 'roll' || s.status === 'over');
  console.log('ok  timed-out players rest, pass and skip, so a night never stalls');
}

// ------------------------------------------------------------------ bot games

const tables = [['base', 4], ['metro', 4], ['metro', 5], ['metro', 6]];
const tally = {};
let nights = 0;
const t0 = Date.now();
for (let g = 0; g < N; g++) {
  const [rules, n] = tables[g % tables.length];
  let s = createGame(seats(n), { rules, mode: 'nightshift', seed: 9100 + g, order: g % 3 !== 0 });
  let steps = 0;
  while (s.status === 'playing') {
    assert.ok(steps++ < 9000, `game ${g} (seed ${9100 + g}) too long: night ${s.ns.night}, phase ${s.phase}`);
    const acts = actors(s);
    assert.ok(acts.length, `game ${g} stalled in ${s.phase}`);
    // junk from anyone, any time (a hacked client): an answer or a refusal, never a crash
    if (steps % 5 === 0) {
      const junk = [
        { type: 'NIGHT', act: ['raid', 'guard', 'patrol', 'sabotage', 'rest', 'x', null][steps % 7], at: [0, 1, 2, 3, 5, -1, 'gen', '1', 1.5, null][steps % 10], card: ['smoke', 'flashlight', 'toString', null, 'faketip', 7][steps % 6], cardAt: [1, 'x', null, 9][steps % 4] },
        { type: 'TALK', about: [0, 3, 9, null, '2'][steps % 5], kind: ['caught', 'out', 'home', 'toString', undefined][steps % 5] },
        { type: 'VOTE', at: [0, 1, 2, null, 7, '0', undefined][steps % 7] },
        { type: 'FEED', give: [{ fuel: 1 }, { power: 99 }, { fuel: -2 }, null, { food: 1.5 }, 'x'][steps % 6] },
        { type: 'FEED' }, { type: 'NIGHT' }, { type: 'VOTE' }, { type: 'TALK', about: {} },
      ];
      for (const mv of junk) {
        const who = s.players[(steps + mv.type.length) % n].id;
        const r = act(s, who, mv);
        if (r.ok) bankCheck(r.state, `junk ${JSON.stringify(mv)}`);
      }
    }
    // take turns among everyone the game waits on (in a night phase they all act at once);
    // every so often, act like a person who let the timer run out
    const pick = (k) => (steps % 23 === 7 ? timeoutMove(s, s.players[k].id) || botAction(s, s.players[k].id) : botAction(s, s.players[k].id));
    const order = acts.map((_, k) => acts[(k + steps) % acts.length]);
    const j = order.find((k) => pick(k));
    assert.ok(j !== undefined, `game ${g}: no move in ${s.phase}`);
    const pid = s.players[j].id;
    const m = pick(j);
    const r = act(s, pid, m);
    assert.ok(r.ok, `game ${g} (seed ${9100 + g}) ${s.phase} ${pid} ${JSON.stringify(m)}: ${r.error}`);
    s = r.state;
    bankCheck(s, `game ${g} step ${steps}`);
    if (steps % 7 === 0 || ['dusk', 'dawn', 'vote'].includes(s.phase)) viewCheck(s, `game ${g} step ${steps}`);
  }
  const how = s.ns.won === 'crew' ? (s.ns.power >= s.ns.target ? 'powered' : 'caught') : (s.ns.night >= s.ns.nights ? 'dark' : 'outnumbered');
  const key = `${rules} ${n}p`;
  tally[key] ||= { games: 0, crew: 0, powered: 0, caught: 0, dark: 0, outnumbered: 0, nights: 0, wrongCuts: 0 };
  const T = tally[key];
  T.games++;
  T[s.ns.won]++;
  T[how]++;
  T.nights += s.ns.night;
  T.wrongCuts += s.ns.results.filter((x) => x.out !== null && x.role !== 'looter').length;
  nights += s.ns.night;
}
const all = Object.values(tally).reduce((a, x) => a + x.crew, 0);
console.log(`ok  ${N}/${N} all-CPU Night Shift games finished, ${((Date.now() - t0) / 1000).toFixed(1)}s, average ${(nights / N).toFixed(1)} nights, crews won ${Math.round((100 * all) / N)}%`);
for (const [k, T] of Object.entries(tally)) {
  const pc = (x) => `${Math.round((100 * x) / T.games)}%`;
  const line = `    ${k}: crews win ${pc(T.crew)} (powered ${pc(T.powered)}, caught ${pc(T.caught)}), Looters ${pc(T.games - T.crew)} (dark ${pc(T.dark)}, outnumbered ${pc(T.outnumbered)}), ${(T.nights / T.games).toFixed(1)} nights, ${(T.wrongCuts / T.games).toFixed(1)} honest crews cut a game`;
  if (STATS) console.log(line);
}
for (const T of Object.values(tally)) {
  // Not a balance test (bots aren't people), just a guard against a broken side.
  assert.ok(T.crew / T.games > 0.25 && T.crew / T.games < 0.8, 'one side wins too often (see --stats)');
}
console.log('all Night Shift checks passed');
