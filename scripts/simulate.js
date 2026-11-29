// Plays all-CPU games and checks the rules never break.
//   node scripts/simulate.js [games=300] [--fuzz]
// --fuzz also throws thousands of random (mostly illegal) moves at every state:
// the engine must answer each one with ok or an error, never crash, and a legal
// one must keep every invariant.

import { createGame, act, actors, viewFor, pointsOf, rulesOf, topoOf } from '../public/js/shared/engine.js';
import { botAction, timeoutMove } from '../public/js/shared/bot.js';
import { listRules, getRules } from '../public/js/shared/rules/index.js';

const args = process.argv.slice(2);
const FUZZ = args.includes('--fuzz');
const N = Number(args.find((a) => /^\d+$/.test(a))) || 300;
const only = args.find((a) => a.startsWith('--rules='));
const PACKS = only ? [getRules(only.slice(8))] : listRules();

function check(s, where) {
  const fail = (msg) => { throw new Error(`${where}: ${msg}`); };
  const R = rulesOf(s);
  const T = topoOf(s);
  for (const r of R.res) {
    const sum = s.bank[r] + s.players.reduce((a, p) => a + p.hand[r], 0);
    if (sum !== R.config.bankEach) fail(`${r} total ${sum}`);
    if (s.bank[r] < 0) fail(`bank ${r} negative`);
  }
  s.players.forEach((p, i) => {
    for (const r of R.res) if (p.hand[r] < 0 || !Number.isInteger(p.hand[r])) fail(`hand ${i} ${r}=${p.hand[r]}`);
    const routes = s.edges.filter((x) => x === i).length;
    const camps = s.verts.filter((b) => b && b.p === i && b.lvl === 1).length;
    const strong = s.verts.filter((b) => b && b.p === i && b.lvl === 2).length;
    if (routes + p.left.route !== R.pieces.route.count) fail(`routes ${i}`);
    if (camps + p.left.camp !== R.pieces.camp.count) fail(`camps ${i}`);
    if (strong + p.left.stronghold !== R.pieces.stronghold.count) fail(`strongholds ${i}`);
    if (p.left.route < 0 || p.left.camp < 0 || p.left.stronghold < 0) fail(`pieces negative ${i}`);
  });
  s.verts.forEach((b, v) => {
    if (b && T.verts[v].adj.some((w) => s.verts[w])) fail(`camps too close at ${v}`);
  });
  const cardsHeld = s.players.reduce((a, p) => a + p.cards.length + p.fresh.length, 0);
  if (s.deck.length + cardsHeld > R.deckSize) fail('too many cards');
  if (s.status === 'over' && pointsOf(s, s.winner) < s.winPoints) fail('winner short of points');
  if (s.phase === 'discard' && (!s.discard || !Object.keys(s.discard).length)) fail('empty discard');
}

function randomMove(s, k) {
  const RES = rulesOf(s).res;
  const R = () => RES[Math.floor(Math.random() * RES.length)];
  const b = () => Object.fromEntries(RES.map((r) => [r, Math.floor(Math.random() * 3)]));
  const pick = [
    { type: 'PLACE_CAMP', v: Math.floor(Math.random() * 84) - 3 },
    { type: 'PLACE_ROUTE', e: Math.floor(Math.random() * 112) - 3 },
    { type: 'ROLL' },
    { type: 'ROLL_ORDER' },
    { type: 'PLACE_TILE', at: Math.floor(Math.random() * 34) - 2 },
    { type: 'PLACE_TILE', at: ['3', 1.5, null, -0][k % 4] },
    { type: 'PLACE_TILE', all: true },
    { type: 'DISCARD', give: b() },
    { type: 'MOVE_RAIDERS', hex: Math.floor(Math.random() * 32) - 1 },
    { type: 'STEAL', target: Math.floor(Math.random() * 5) - 1 },
    { type: 'STEAL', target: Math.floor(Math.random() * 5) - 1, pick: Math.floor(Math.random() * 14) - 2 },
    { type: 'BUILD', what: ['route', 'camp', 'stronghold', 'x'][k % 4], at: Math.floor(Math.random() * 75) },
    { type: 'BUY_CARD' },
    { type: 'BUY_CARD', pick: [Math.floor(Math.random() * 30) - 3, 'x', 1.5, null][k % 4] },
    { type: 'PLAY_CARD', card: ['guards', 'convoy', 'drop', 'market', 'block', 'zzz', 'toString'][k % 7], res: R(), res2: R() },
    { type: 'PLAY_CARD', card: 'drop', picks: [R(), R(), R()] },
    { type: 'BANK_TRADE', give: R(), get: R() },
    { type: 'OFFER', give: b(), want: b() },
    { type: 'ACCEPT' },
    { type: 'DECLINE' },
    { type: 'CANCEL_OFFER' },
    { type: 'DEAL', with: Math.floor(Math.random() * 4), give: b(), want: b() },
    { type: 'END_TURN' },
    { type: 'ROLL', junk: { a: [1, 2] } },
    null,
    { type: '__proto__' },
    { type: 'constructor' },
    { type: 'BUILD', what: 'route', at: '3' },
    { type: 'DISCARD', give: { fuel: -1, parts: 1.5 } },
    { type: 'OFFER', give: null, want: 'x' },
  ];
  return pick[k % pick.length];
}

let finished = 0;
let stalled = 0;
let fuzzMoves = 0;
let fuzzOk = 0;
const rounds = [];
const seatWins = {};
const roundsBy = {};
const t0 = Date.now();

for (let g = 0; g < N; g++) {
  const pack = PACKS[g % PACKS.length];
  const span = pack.players.max - pack.players.min + 1;
  const n = pack.players.min + (Math.floor(g / PACKS.length) % span);
  const seats = Array.from({ length: n }, (_, k) => ({ id: `b${k}`, name: `Bot${k}`, isBot: true }));
  let s = createGame(seats, { rules: pack.id, seed: 7000 + g, hotseat: g % 2 === 0, winPoints: [10, 10, 7, 5][g % 4] }); // every game length
  check(s, `game ${g} start`);
  let steps = 0;
  while (s.status === 'playing' && steps < 6000) {
    if (FUZZ && steps % 3 === 0) {
      for (let k = 0; k < 25; k++) {
        const who = s.players[Math.floor(Math.random() * n)].id;
        const mv = randomMove(s, Math.floor(Math.random() * 1000));
        fuzzMoves++;
        let r;
        try { r = act(s, who, mv); } catch (err) {
          console.error(`CRASH game ${g} step ${steps}`, JSON.stringify(mv), err);
          process.exit(1);
        }
        if (r.ok) { fuzzOk++; check(r.state, `fuzz game ${g} ${JSON.stringify(mv)}`); }
      }
    }
    const acts = actors(s);
    let moved = false;
    for (const j of acts) {
      const pid = s.players[j].id;
      // every so often, act like a person who let the timer run out
      const mv = steps % 17 === 5 ? timeoutMove(s, pid) || botAction(s, pid) : botAction(s, pid);
      if (!mv) continue;
      const r = act(s, pid, mv);
      if (!r.ok) {
        console.error(`REJECTED game ${g} (seed ${7000 + g}) step ${steps} phase ${s.phase} player ${j}:`, JSON.stringify(mv), '→', r.error);
        process.exit(1);
      }
      s = r.state;
      check(s, `game ${g} step ${steps} ${mv.type}`);
      for (const p of s.players) {
        const v = viewFor(s, p.id);
        if (v.deck || v.rng !== undefined) throw new Error('view leaks the deck');
        if (v.layout && v.layout.pile) throw new Error('view leaks the face-down zones');
        v.players.forEach((q, k) => { if (k !== v.me && s.status === 'playing' && q.hand) throw new Error('view leaks a hand'); });
      }
      moved = true;
      break;
    }
    if (!moved) {
      console.error(`STALL game ${g} phase ${s.phase} actors ${acts}`);
      stalled++;
      break;
    }
    steps++;
  }
  if (s.status === 'over') {
    finished++;
    rounds.push(s.round);
    seatWins[`${pack.id} ${n}p`] = (seatWins[`${pack.id} ${n}p`] || 0) + 1;
    roundsBy[pack.id] = (roundsBy[pack.id] || []).concat(s.round);
  } else if (steps >= 6000) {
    console.error(`TOO LONG game ${g} round ${s.round} points ${s.players.map((_, i) => pointsOf(s, i))}`);
    stalled++;
  }
}

rounds.sort((a, b) => a - b);
console.log(`${finished}/${N} games finished, ${stalled} stalled, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`rounds: min ${rounds[0]}, median ${rounds[rounds.length >> 1]}, max ${rounds[rounds.length - 1]}`);
console.log('finished games:', JSON.stringify(seatWins));
for (const [id, list] of Object.entries(roundsBy)) { list.sort((a, b) => a - b); console.log(`  ${id}: median ${list[list.length >> 1]} rounds`); }
if (FUZZ) console.log(`fuzz: ${fuzzMoves} random moves, ${fuzzOk} were legal, 0 crashes`);
if (stalled || finished !== N) process.exit(1);
