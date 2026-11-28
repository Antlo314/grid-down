// Spot checks of the trickier rules.   node scripts/test-rules.js
import assert from 'node:assert/strict';
import { createGame, act, routeLength, viewFor, pointsOf, rateFor, topoOf } from '../public/js/shared/engine.js';

const seats = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
const fresh = () => createGame(seats, { seed: 42 });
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
