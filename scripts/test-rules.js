// Spot checks of the trickier rules.   node scripts/test-rules.js
import assert from 'node:assert/strict';
import { createGame, act, routeLength, viewFor, pointsOf, rateFor, topoOf } from '../public/js/shared/engine.js';
import { botAction, timeoutMove } from '../public/js/shared/bot.js';

const seats = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
// order: false skips the opening roll, so crew 0 places first.
const fresh = () => createGame(seats, { seed: 42, order: false });
const TOPO = topoOf(fresh());
const edgeOf = (x, y) => TOPO.edges.findIndex((e) => (e.a === x && e.b === y) || (e.a === y && e.b === x));

// A straight walk of edges: start at a vertex and keep taking unused edges.
function path(start, len) {
  const vs = [start];
  const es = [];
  const walk = (v) => {
    if (es.length === len) return true;
    for (const e of TOPO.verts[v].edges) {
      const w = TOPO.edges[e].a === v ? TOPO.edges[e].b : TOPO.edges[e].a;
      if (vs.includes(w)) continue;
      vs.push(w);
      es.push(e);
      if (walk(w)) return true;
      vs.pop();
      es.pop();
    }
    return false;
  };
  walk(start);
  return { vs, es };
}

// Longest route: 6 in a row = 6; an enemy camp in the middle cuts it.
{
  const s = fresh();
  const { vs, es } = path(0, 6);
  es.forEach((e) => { s.edges[e] = 0; });
  assert.equal(routeLength(s, 0), 6);
  s.verts[vs[3]] = { p: 1, lvl: 1 };
  assert.equal(routeLength(s, 0), 3);
  s.verts[vs[3]] = { p: 0, lvl: 1 }; // own camp doesn't cut
  assert.equal(routeLength(s, 0), 6);
  console.log('ok  longest route + cuts');
}

// Setup: snake order, 2nd camp pays out, then the first player rolls.
{
  let s = fresh();
  const order = [];
  while (s.phase === 'setup') {
    const i = s.turn;
    order.push(i);
    const v = TOPO.verts.findIndex((_, k) => !s.verts[k] && !TOPO.verts[k].adj.some((w) => s.verts[w]) && TOPO.verts[k].hexes.length === 3);
    let r = act(s, s.players[i].id, { type: 'PLACE_CAMP', v });
    assert.ok(r.ok, r.error);
    s = r.state;
    const bad = act(s, s.players[i].id, { type: 'PLACE_ROUTE', e: TOPO.verts[(v + 20) % 54].edges[0] });
    assert.equal(bad.ok, false);
    r = act(s, s.players[i].id, { type: 'PLACE_ROUTE', e: TOPO.verts[v].edges[0] });
    assert.ok(r.ok, r.error);
    s = r.state;
  }
  assert.deepEqual(order, [0, 1, 2, 2, 1, 0]);
  assert.equal(s.phase, 'roll');
  assert.equal(s.turn, 0);
  s.players.forEach((p) => {
    const cards = Object.values(p.hand).reduce((a, n) => a + n, 0);
    assert.ok(cards >= 2 && cards <= 3, `start cards ${cards}`);
  });
  console.log('ok  setup snake order + starting resources');

  // Rolling as the wrong player fails; the right player works.
  assert.equal(act(s, 'b', { type: 'ROLL' }).ok, false);
  const r = act(s, 'a', { type: 'ROLL' });
  assert.ok(r.ok);
  assert.ok(['main', 'discard', 'raiders'].includes(r.state.phase));
  console.log('ok  roll');
}

// A new game starts with an empty table: the zones sit in a face-down pile nobody can see.
{
  const s = createGame(seats, { seed: 3 });
  assert.equal(s.phase, 'order');
  assert.ok(s.tiles.every((t) => t === null), 'nothing on the table yet');
  assert.equal(s.raiders, null);
  assert.equal(s.layout.pile.length, TOPO.hexes.length);
  assert.equal(s.ports.length, TOPO.ports.length, 'the trading posts ring the empty city');
  assert.deepEqual(s.ev, []);
  const v = viewFor(s, 'b');
  assert.deepEqual(v.layout, { left: TOPO.hexes.length }, 'the pile shows only how many are left');
  const r = act(s, 'a', { type: 'ROLL_ORDER' });
  assert.ok(r.ok, r.error);
  const d = r.events.find((e) => e.t === 'dice').d;
  assert.equal(d.length, 1, 'one die each');
  assert.ok(d[0] >= 1 && d[0] <= 6);
  console.log('ok  a new game starts with the city face down; everyone rolls one die');
}

// Highest roll lays the city out: one zone at a time on an empty spot, or the rest at random.
// The numbers and the Raiders go on when the last zone is down, then that crew places first.
{
  for (const rules of ['base', 'metro']) {
    const crew = rules === 'metro' ? [...seats, { id: 'd', name: 'D' }] : seats;
    let s = createGame(crew, { seed: 11, rules });
    const T = topoOf(s);
    for (let k = 0; k < 40 && s.phase === 'order'; k++) s = act(s, s.players[s.turn].id, { type: 'ROLL_ORDER' }).state;
    assert.equal(s.phase, 'layout');
    const first = s.first;
    assert.equal(s.turn, first);
    const other = s.players[(first + 1) % crew.length].id;
    const me = s.players[first].id;
    assert.equal(act(s, other, { type: 'PLACE_TILE', at: 0 }).ok, false, 'only the high roller lays it out');
    assert.equal(act(s, me, { type: 'ROLL' }).ok, false, 'no rolling yet');
    assert.equal(act(s, me, { type: 'PLACE_CAMP', v: 0 }).ok, false, 'no camps yet');
    for (const at of [-1, T.hexes.length, 1.5, '3', null, undefined]) assert.equal(act(s, me, { type: 'PLACE_TILE', at }).ok, false, `bad spot ${at}`);
    const top = s.layout.pile[s.layout.pile.length - 1];
    let r = act(s, me, { type: 'PLACE_TILE', at: 5 });
    assert.ok(r.ok, r.error);
    s = r.state;
    assert.equal(s.tiles[5].zone, top, 'the next zone off the pile');
    assert.equal(s.tiles[5].num, null, 'no number until the city is full');
    assert.equal(s.phase, 'layout');
    assert.deepEqual(r.events, [{ t: 'board', p: first, tiles: [5], zones: [top], numbers: false }]);
    assert.deepEqual(viewFor(s, other).layout, { left: T.hexes.length - 1 });
    assert.equal(act(s, me, { type: 'PLACE_TILE', at: 5 }).ok, false, 'that spot is taken');
    r = act(s, me, { type: 'PLACE_TILE', at: 9 });
    s = r.state;
    r = act(s, me, { type: 'PLACE_TILE', all: true });
    assert.ok(r.ok, r.error);
    s = r.state;
    const e = r.events.find((x) => x.t === 'board');
    assert.equal(e.tiles.length, T.hexes.length - 2);
    assert.ok(e.numbers && e.all === T.hexes.length && e.ports === T.ports.length);
    assert.ok(!e.tiles.includes(5) && !e.tiles.includes(9));
    assert.equal(s.layout, null);
    assert.ok(!viewFor(s, other).layout);
    // every zone from the rules pack, each numbered zone with one of the pack's numbers
    const R = { base: { fuel: 4, parts: 3, water: 4, food: 4, power: 3, dead: 1 }, metro: { fuel: 6, parts: 5, water: 6, food: 5, power: 5, dead: 2 } }[rules];
    const count = {};
    s.tiles.forEach((t) => { count[t.zone] = (count[t.zone] || 0) + 1; });
    assert.deepEqual(count, R);
    s.tiles.forEach((t) => assert.ok(t.res ? t.num >= 2 && t.num <= 12 && t.num !== 7 : t.num === 0));
    assert.equal(s.tiles[s.raiders].zone, 'dead', 'the Raiders start on a Dead Zone');
    assert.equal(s.phase, 'setup');
    assert.equal(s.turn, first, 'the high roller places the first camp');
    assert.ok(r.events.some((x) => x.t === 'first' && x.p === first));
  }
  console.log('ok  the high roller lays out the city, then places first');
}

// CPUs and a person whose timer runs out lay out the rest of the city at random.
{
  let s = createGame([{ id: 'x', name: 'X', isBot: true }, { id: 'y', name: 'Y', isBot: true }], { seed: 5 });
  for (let k = 0; k < 40 && s.phase === 'order'; k++) s = act(s, s.players[s.turn].id, botAction(s, s.players[s.turn].id)).state;
  assert.equal(s.phase, 'layout');
  assert.deepEqual(botAction(s, s.players[s.turn].id), { type: 'PLACE_TILE', all: true });
  assert.deepEqual(timeoutMove(s, s.players[s.turn].id), { type: 'PLACE_TILE', all: true });
  assert.equal(botAction(s, s.players[1 - s.turn].id), null, 'the other CPU waits');
  s = act(s, s.players[s.turn].id, botAction(s, s.players[s.turn].id)).state;
  assert.equal(s.phase, 'setup');
  console.log('ok  CPUs lay out the city with "place the rest"');
}

// The opening roll: every crew rolls in seat order, the highest places first (a tie at the
// top rolls again), setup goes around from them and back, and they take the first turn.
{
  let ties = 0;
  let notFirstSeat = null;
  for (let seed = 1; seed <= 300; seed++) {
    let s = createGame(seats, { seed });
    assert.equal(s.phase, 'order');
    assert.equal(act(s, 'b', { type: 'ROLL_ORDER' }).ok, false, 'rolls go in seat order');
    assert.equal(act(s, 'a', { type: 'ROLL' }).ok, false, 'no real roll yet');
    let queue = [0, 1, 2];
    let last = null;
    for (let k = 0; k < 40 && s.phase === 'order'; k++) {
      const r = act(s, s.players[s.turn].id, { type: 'ROLL_ORDER' });
      assert.ok(r.ok, r.error);
      const tie = r.events.find((e) => e.t === 'ordertie');
      if (tie) { ties++; queue = tie.who; }
      last = r;
      s = r.state;
    }
    assert.equal(s.phase, 'layout');
    const first = s.first;
    assert.equal(last.events.find((e) => e.t === 'first').p, first);
    assert.ok(last.events.find((e) => e.t === 'first').layout);
    const sum = (j) => s.order.rolls[j][0];
    queue.forEach((j) => assert.equal(s.order.rolls[j].length, 1, 'one die'));
    queue.filter((j) => j !== first).forEach((j) => assert.ok(sum(first) > sum(j), 'highest roll goes first'));
    assert.equal(s.turn, first);
    s = act(s, s.players[first].id, { type: 'PLACE_TILE', all: true }).state;
    assert.equal(s.turn, first);
    assert.deepEqual(s.setup.order, [0, 1, 2, 2, 1, 0].map((k) => (first + k) % 3), 'snake order from the first crew');
    if (first !== 0 && !notFirstSeat) notFirstSeat = s;
  }
  assert.ok(ties > 0, 'some openings tie');
  console.log(`ok  opening roll: highest goes first, ties roll again (${ties} ties in 300 games)`);

  // Play the set-up out: the first crew rolls first and the round turns over on them.
  let s = notFirstSeat;
  const first = s.first;
  for (let k = 0; k < 40 && s.phase === 'setup'; k++) s = act(s, s.players[s.turn].id, botAction(s, s.players[s.turn].id)).state;
  assert.equal(s.phase, 'roll');
  assert.equal(s.turn, first);
  assert.equal(s.round, 1);
  const seen = [];
  for (let k = 0; k < 400 && seen.length < 4; k++) {
    if (s.phase === 'main' && !s.trade) {
      const r = act(s, s.players[s.turn].id, { type: 'END_TURN' });
      assert.ok(r.ok, r.error);
      s = r.state;
      seen.push([s.turn, s.round]);
      continue;
    }
    const j = s.phase === 'discard' ? Number(Object.keys(s.discard)[0]) : s.turn;
    const mv = botAction(s, s.players[j].id);
    s = act(s, s.players[j].id, mv.type === 'END_TURN' ? { type: 'END_TURN' } : mv).state;
    if (mv.type === 'END_TURN') seen.push([s.turn, s.round]);
  }
  assert.deepEqual(seen.slice(0, 3).map((x) => x[0]), [1, 2, 0].map((k) => (first + k) % 3));
  assert.deepEqual(seen.slice(0, 3).map((x) => x[1]), [1, 1, 2], 'the round turns over when play gets back to the first crew');
  console.log('ok  first crew takes the first turn; rounds count from them');
}

// Radio cards: you pick a face-down card from the shuffled deck (no pick: the top one).
{
  const s = fresh();
  s.phase = 'main';
  s.setup = null;
  s.turn = 0;
  s.players[0].hand = { fuel: 0, parts: 0, water: 3, food: 3, power: 3 };
  const deck = s.deck.slice();
  let r = act(s, 'a', { type: 'BUY_CARD', pick: 3 });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.players[0].fresh[0], deck[3]);
  assert.equal(r.state.deck.length, deck.length - 1);
  const after = r.state.deck.slice();
  r = act(r.state, 'a', { type: 'BUY_CARD', pick: 999 });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.players[0].fresh[1], after[after.length - 1], 'out of range: the top card');
  assert.equal(viewFor(r.state, 'b').ev.find((e) => e.t === 'buy').card, undefined, 'others never see it');
  console.log('ok  pick a radio card from the deck');
}

// Robbing: always your pick of their face-down cards, even with one crew to rob.
{
  const s = fresh();
  s.phase = 'raiders';
  s.setup = null;
  s.turn = 0;
  s.after = 'main';
  const h = s.tiles.findIndex((t, i) => t.res && i !== s.raiders);
  s.verts[TOPO.hexes[h].v[0]] = { p: 1, lvl: 1 };
  s.players[1].hand = { fuel: 2, parts: 0, water: 1, food: 0, power: 0 };
  let r = act(s, 'a', { type: 'MOVE_RAIDERS', hex: h });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.phase, 'steal');
  assert.deepEqual(r.state.stealFrom, [1]);
  assert.equal(act(r.state, 'a', { type: 'STEAL', target: 2, pick: 0 }).ok, false, 'only crews on that zone');
  r = act(r.state, 'a', { type: 'STEAL', target: 1, pick: 2 });
  assert.ok(r.ok, r.error);
  const took = r.events.find((e) => e.t === 'steal');
  assert.ok(['fuel', 'water'].includes(took.res));
  assert.equal(r.state.players[0].hand[took.res], 1);
  assert.equal(r.state.phase, 'main');
  assert.equal(viewFor(r.state, 'c').ev.find((e) => e.t === 'steal').res, undefined, 'only the two crews see the card');
  console.log('ok  rob: pick a face-down card');
}

// Like Catan, any radio card can be played before the roll (one per turn).
{
  const s = fresh();
  s.phase = 'roll';
  s.setup = null;
  s.turn = 0;
  const v = TOPO.verts.findIndex((x) => x.hexes.length === 3);
  s.verts[v] = { p: 0, lvl: 1 };
  s.players[0].cards = ['convoy', 'drop'];
  s.players[0].hand = { fuel: 0, parts: 0, water: 0, food: 0, power: 0 };
  let r = act(s, 'a', { type: 'PLAY_CARD', card: 'convoy' });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.phase, 'roll');
  assert.equal(r.state.freeRoutes, 2);
  r = act(r.state, 'a', { type: 'BUILD', what: 'route', at: TOPO.verts[v].edges[0] });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.freeRoutes, 1);
  assert.equal(act(r.state, 'a', { type: 'PLAY_CARD', card: 'drop', picks: ['fuel', 'water'] }).ok, false, 'one card per turn');
  r.state.players[0].hand = { fuel: 1, parts: 1, water: 1, food: 1, power: 0 };
  assert.equal(act(r.state, 'a', { type: 'BUILD', what: 'camp', at: v }).ok, false, 'paid builds wait for the roll');
  const rolled = act(r.state, 'a', { type: 'ROLL' });
  assert.ok(rolled.ok, rolled.error);
  const s2 = fresh();
  s2.phase = 'roll'; s2.setup = null; s2.turn = 0;
  s2.players[0].cards = ['drop'];
  r = act(s2, 'a', { type: 'PLAY_CARD', card: 'drop', picks: ['fuel', 'water'] });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.phase, 'roll');
  console.log('ok  radio cards before the roll');
}

// Supply runs short: two players owed, not enough → nobody gets it.
{
  let s = fresh();
  const h = s.tiles.findIndex((t) => t.res && t.num !== 0);
  const hx = TOPO.hexes[h];
  s.phase = 'roll';
  s.setup = null;
  s.turn = 0;
  s.verts[hx.v[0]] = { p: 0, lvl: 2 };
  s.verts[hx.v[3]] = { p: 1, lvl: 2 };
  s.raiders = s.tiles.findIndex((t) => !t.res);
  const res = s.tiles[h].res;
  s.bank[res] = 3;
  s.players[2].hand[res] = 16;
  // force the dice: search for a seed that rolls this tile's number
  const want = s.tiles[h].num;
  let found = null;
  for (let seed = 0; seed < 5000 && !found; seed++) {
    const t = JSON.parse(JSON.stringify(s));
    t.rng = seed;
    const r = act(t, 'a', { type: 'ROLL' });
    if (r.state.dice[0] + r.state.dice[1] === want) found = r.state;
  }
  assert.ok(found);
  assert.equal(found.players[0].hand[res], 0);
  assert.equal(found.players[1].hand[res], 0);
  assert.equal(found.bank[res], 3);
  console.log('ok  supply shortage: nobody gets it');
}

// Views hide other hands and the deck; points without secret cards.
{
  const s = fresh();
  s.players[1].cards = ['block'];
  const v = viewFor(s, 'a');
  assert.equal(v.players[1].hand, null);
  assert.deepEqual(v.players[1].cards, []);
  assert.equal(v.players[1].cardCount, 1);
  assert.equal(v.deck, undefined);
  assert.equal(v.players[1].points, 0);
  assert.equal(pointsOf(s, 1), 1);
  assert.equal(viewFor(s, 'b').players[1].points, 1);
  console.log('ok  hidden info');
}

// Trading posts: 2:1 beats 3:1 beats 4:1.
{
  const s = fresh();
  const port = s.ports.find((p) => p.type === 'fuel');
  const any = s.ports.find((p) => p.type === 'any');
  assert.equal(rateFor(s, 0, 'fuel'), 4);
  s.verts[TOPO.edges[any.edge].a] = { p: 0, lvl: 1 };
  assert.equal(rateFor(s, 0, 'fuel'), 3);
  s.verts[TOPO.edges[port.edge].b] = { p: 0, lvl: 1 };
  assert.equal(rateFor(s, 0, 'fuel'), 2);
  assert.equal(rateFor(s, 0, 'water'), 3);
  console.log('ok  trading post rates');
}

// Winning: reaching 10 on your turn ends the game.
{
  let s = fresh();
  s.phase = 'main';
  s.setup = null;
  s.turn = 0;
  const spots = [0, 10, 20, 30];
  spots.forEach((v) => { s.verts[v] = { p: 0, lvl: 2 }; });
  s.players[0].cards = ['block'];
  s.players[0].hand = { fuel: 1, parts: 1, water: 1, food: 1, power: 0 };
  s.bank.fuel--; s.bank.parts--; s.bank.water--; s.bank.food--;
  const v = TOPO.verts.findIndex((_, k) => !s.verts[k] && !TOPO.verts[k].adj.some((w) => s.verts[w]));
  s.edges[TOPO.verts[v].edges[0]] = 0;
  const r = act(s, 'a', { type: 'BUILD', what: 'camp', at: v });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.status, 'over');
  assert.equal(r.state.winner, 0);
  assert.equal(act(r.state, 'a', { type: 'END_TURN' }).ok, false);
  console.log('ok  win at 10');
}

// edgeOf is used by the UI tests too; make sure it finds a real edge.
assert.ok(edgeOf(TOPO.edges[5].a, TOPO.edges[5].b) === 5);
console.log('all rule checks passed');
