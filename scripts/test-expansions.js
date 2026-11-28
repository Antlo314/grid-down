// Proves a rules pack can change more than the map: this test-only pack adds a
// sixth resource and zone, a new radio card with its own effect, a new move,
// and its own scoring, all through hooks, without touching the engine.
//   node scripts/test-expansions.js
import assert from 'node:assert/strict';
import base from '../public/js/shared/rules/base.js';
import { registerRules, listRules } from '../public/js/shared/rules/index.js';
import { createGame, act, actors, pointsOf, viewFor, rulesOf } from '../public/js/shared/engine.js';
import { botAction } from '../public/js/shared/bot.js';

registerRules({
  ...base,
  id: 'test-scrap',
  name: 'Test: Scrap',
  hidden: true,
  resources: { ...base.resources, scrap: { name: 'Scrap', color: '#c08040', icon: 'parts' } },
  zones: {
    ...base.zones,
    fuel: { ...base.zones.fuel, count: 3 },
    water: { ...base.zones.water, count: 3 },
    scrap: { name: 'Scrapyard', makes: 'scrap', count: 2 },
  },
  cards: {
    ...base.cards,
    salvage: { name: 'Salvage Run', effect: 'salvage', count: 3, text: 'Take 2 Scrap.' },
  },
  hooks: {
    // a new card effect
    cardEffects: {
      salvage(s, i, m, ev, card, api) {
        if (api.gain(i, 'scrap', 2) < 1) api.no('No scrap left');
        api.log(`${api.name(i)} went on a salvage run.`);
      },
    },
    // a new move: 3 Scrap → a monument worth 1 point
    moves: {
      MONUMENT(s, i, m, ev, api) {
        api.requireTurn(i, 'main');
        if (!api.canPay(s.players[i].hand, { scrap: 3 })) api.no('You need 3 Scrap');
        api.pay(i, { scrap: 3 });
        s.players[i].extra.monuments = (s.players[i].extra.monuments || 0) + 1;
        ev.push({ t: 'monument', p: i });
      },
    },
    // its own scoring
    extraPoints: (s, i) => s.players[i].extra.monuments || 0,
  },
});

assert.ok(!listRules().some((r) => r.id === 'test-scrap'), 'hidden packs stay off the menus');

const seats = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
let s = createGame(seats, { rules: 'test-scrap', seed: 5, order: false });
const R = rulesOf(s);
assert.deepEqual(R.res, ['fuel', 'parts', 'water', 'food', 'power', 'scrap']);
assert.equal(s.tiles.filter((t) => t.res === 'scrap').length, 2);
assert.equal(s.bank.scrap, 19);
assert.equal(s.deck.filter((c) => c === 'salvage').length, 3);
console.log('ok  new resource, zone and card are on the board and in the deck');

// jump to A's main phase with a salvage card in hand
s.phase = 'main';
s.setup = null;
s.turn = 0;
s.players[0].cards = ['salvage'];
let r = act(s, 'a', { type: 'MONUMENT' });
assert.equal(r.ok, false);
assert.equal(r.error, 'You need 3 Scrap');
r = act(s, 'a', { type: 'PLAY_CARD', card: 'salvage' });
assert.ok(r.ok, r.error);
s = r.state;
assert.equal(s.players[0].hand.scrap, 2);
s.players[0].hand.scrap = 3;
s.bank.scrap -= 1;
const before = pointsOf(s, 0);
r = act(s, 'a', { type: 'MONUMENT' });
assert.ok(r.ok, r.error);
assert.equal(pointsOf(r.state, 0), before + 1);
assert.equal(viewFor(r.state, 'b').players[0].points, before + 1, 'pack points are public');
assert.equal(act(r.state, 'b', { type: 'MONUMENT' }).ok, false, 'only on your turn');
console.log('ok  new card effect, new move and new scoring work through hooks');

// CPUs play the pack all the way through
let done = 0;
for (let g = 0; g < 30; g++) {
  let st = createGame(seats.map((p) => ({ ...p, isBot: true })), { rules: 'test-scrap', seed: 900 + g });
  for (let k = 0; k < 8000 && st.status === 'playing'; k++) {
    let moved = false;
    for (const j of actors(st)) {
      const mv = botAction(st, st.players[j].id);
      if (!mv) continue;
      const res = act(st, st.players[j].id, mv);
      assert.ok(res.ok, `${mv.type}: ${res.error}`);
      st = res.state;
      for (const x of rulesOf(st).res) {
        assert.equal(st.bank[x] + st.players.reduce((a, p) => a + p.hand[x], 0), 19, `${x} adds up`);
      }
      moved = true;
      break;
    }
    assert.ok(moved, 'no stall');
  }
  if (st.status === 'over') done++;
}
assert.equal(done, 30);
console.log('ok  CPU crews finish 30 games of a 6-resource pack');
console.log('all expansion checks passed');
