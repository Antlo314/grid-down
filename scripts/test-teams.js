// Teams checks: partners sit across, team points win, partners can send cards,
// the Raiders never take from your partner, and partners see each other's hands.
// Then all-CPU games, to prove they finish and to see how long they run.
//   node scripts/test-teams.js [games=80] [--stats]
import assert from 'node:assert/strict';
import { createGame, act, actors, viewFor, rulesOf, pointsOf, emptyHand } from '../public/js/shared/engine.js';
import { botAction } from '../public/js/shared/bot.js';
import { goalFor, teamPoints, GIFT_MAX } from '../public/js/shared/teams.js';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a))) || 80;
const STATS = args.includes('--stats');

const seats = (n) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, isBot: true }));
const ok = (r, why) => { assert.ok(r.ok, `${why}: ${r.error}`); return r.state; };
const bad = (r, why) => assert.ok(!r.ok, `${why} should be refused`);

function until(s, stop, max = 6000) {
  for (let k = 0; k < max && s.status === 'playing' && !stop(s); k++) {
    const j = actors(s).find((x) => botAction(s, s.players[x].id));
    assert.ok(j !== undefined, `no bot move in ${s.phase}`);
    const m = botAction(s, s.players[j].id);
    const r = act(s, s.players[j].id, m);
    s = ok(r, `bot ${m.type}`);
    for (const e of r.events) if (e.t === 'steal') assert.notEqual(s.teams.of[e.from], s.teams.of[e.to], 'stole from a partner');
  }
  return s;
}

// ---- the table
bad({ ok: (() => { try { createGame(seats(3), { mode: 'teams', rules: 'metro' }); return true; } catch { return false; } })() }, '3 crews in Teams');
bad({ ok: (() => { try { createGame(seats(5), { mode: 'teams', rules: 'metro' }); return true; } catch { return false; } })() }, '5 crews in Teams');
let s = createGame(seats(4), { mode: 'teams', seed: 7, order: false });
assert.deepEqual(s.teams.of, [0, 1, 0, 1], 'partners sit across');
assert.equal(s.winPoints, goalFor(4, 10));
const s6 = createGame(seats(6), { mode: 'teams', rules: 'metro', seed: 7, order: false });
assert.deepEqual(s6.teams.of, [0, 1, 0, 1, 0, 1]);

// ---- sending cards to your partner
s = until(s, (x) => x.phase === 'main' && x.turn === 0);
const R = rulesOf(s);
s.players[0].hand = Object.fromEntries(R.res.map((r) => [r, 2]));
const one = (r) => { const h = emptyHand(R); h[r] = 1; return h; };
bad(act(s, 'p0', { type: 'GIFT', to: 1, give: one(R.res[0]) }), 'gift to a rival');
bad(act(s, 'p2', { type: 'GIFT', to: 0, give: one(R.res[0]) }), 'gift off your turn');
const before = s.players[2].hand[R.res[0]];
s = ok(act(s, 'p0', { type: 'GIFT', to: 2, give: one(R.res[0]) }), 'gift to partner');
assert.equal(s.players[2].hand[R.res[0]], before + 1);
const two = emptyHand(R); two[R.res[1]] = 2;
s = ok(act(s, 'p0', { type: 'GIFT', to: 2, give: two }), 'gift 2 more');
bad(act(s, 'p0', { type: 'GIFT', to: 2, give: one(R.res[2]) }), `more than ${GIFT_MAX} a turn`);

// ---- partners see each other's hands, rivals don't
const v0 = viewFor(s, 'p0');
assert.ok(v0.players[2].hand, 'partner hand visible');
assert.equal(v0.players[1].hand, null, 'rival hand hidden');
assert.equal(v0.teams.mine, 0);
assert.equal(v0.teams.points.length, 2);

// ---- the Raiders skip your partner
{
  let t = createGame(seats(4), { mode: 'teams', seed: 11, order: false });
  t = until(t, (x) => x.phase === 'main');
  const me = t.turn;
  const mate = (me + 2) % 4;
  const T = (await import('../public/js/shared/engine.js')).topoOf(t);
  const h = T.hexes.findIndex((hx, k) => k !== t.raiders && hx.v.some((v) => t.verts[v] && t.verts[v].p === mate)
    && !hx.v.some((v) => t.verts[v] && t.verts[v].p !== mate));
  if (h >= 0) {
    t.players[mate].hand = Object.fromEntries(rulesOf(t).res.map((r) => [r, 3]));
    t.phase = 'raiders';
    t = ok(act(t, t.players[me].id, { type: 'MOVE_RAIDERS', hex: h }), 'raiders on partner');
    assert.notEqual(t.phase, 'steal', 'offered to steal from a partner');
  }
}

// ---- all-CPU games
const runs = [[4, 'base'], [6, 'metro']];
for (const [n, rules] of runs) {
  const wins = [0, 0];
  let rounds = 0;
  let gifts = 0;
  const games = n === 6 ? Math.ceil(N / 2) : N;
  for (let g = 0; g < games; g++) {
    let x = createGame(seats(n), { mode: 'teams', rules, seed: 1000 + g });
    x = until(x, () => false, 20000);
    assert.equal(x.status, 'over', `game ${g} (${n}) never ended`);
    const t = x.teams.won;
    assert.ok(t === 0 || t === 1);
    assert.ok(teamPoints(x, t, pointsOf) >= x.teams.goal, 'winner short of the goal');
    wins[t]++;
    rounds += x.round;
    gifts += x.log.filter((l) => / sent \d card/.test(l.text || l)).length;
  }
  const line = `teams ${n}p ${rules}: ${games} games, Sun ${wins[0]} / Tide ${wins[1]}, avg ${(rounds / games).toFixed(1)} rounds, ${(gifts / games).toFixed(1)} gifts a game`;
  if (STATS) console.log(line);
  assert.ok(Math.min(...wins) / games > 0.25, `one team wins too much: ${line}`);
}
console.log('teams ok');
