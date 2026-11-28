// Grid Down CPU crew. botAction(state, playerId) → the next move, or null when it
// has nothing to do. It reads the full state (the server and local games hold it)
// and the game's rules pack, so it plays any pack that keeps the base pieces.
// Deterministic: no Math.random, so simulated games replay from their seed.

import { PIPS } from './board.js';
import {
  rulesOf, topoOf, campSpotsFor, routeSpotsFor, strongholdSpotsFor, rateFor, pointsOf,
  canPay, total, emptyHand,
} from './engine.js';

export function botAction(s, pid) {
  const i = s.players.findIndex((p) => p.id === pid);
  if (i < 0 || s.status !== 'playing') return null;
  const R = rulesOf(s);
  if (s.phase === 'discard') {
    return s.discard && s.discard[i] !== undefined ? { type: 'DISCARD', give: chooseDiscard(s, i, s.discard[i]) } : null;
  }
  if (s.trade && s.trade.from !== i && !s.trade.declined.includes(i)) return judgeOffer(s, i);
  if (s.turn !== i) return null;
  if (R.hooks.botMove) {
    const m = R.hooks.botMove(s, i);
    if (m) return m;
  }
  switch (s.phase) {
    case 'order':
      return { type: 'ROLL_ORDER' };
    case 'layout':
      // The CPU won the opening roll: it lays the rest of the city out at random.
      return { type: 'PLACE_TILE', all: true };
    case 'setup':
      return s.setup.need === 'camp'
        ? { type: 'PLACE_CAMP', v: bestSetupCamp(s, i) }
        : { type: 'PLACE_ROUTE', e: bestSetupRoute(s, i) };
    case 'roll':
      return knightMove(s, i, true) || { type: 'ROLL' };
    case 'raiders':
      return { type: 'MOVE_RAIDERS', hex: bestRaiderHex(s, i) };
    case 'steal':
      return { type: 'STEAL', target: bestVictim(s, i, s.stealFrom) };
    case 'main':
      return mainMove(s, i);
    default:
      return null;
  }
}

// What a slow or disconnected person does when their timer runs out: the least
// surprising move that keeps the game going (no spending their cards for them).
export function timeoutMove(s, pid) {
  const i = s.players.findIndex((p) => p.id === pid);
  if (i < 0 || s.status !== 'playing') return null;
  if (s.phase === 'discard') return botAction(s, pid);
  if (s.trade && s.trade.from !== i && !s.trade.declined.includes(i)) return { type: 'DECLINE', id: s.trade.id };
  if (s.turn !== i) return null;
  if (s.phase === 'main') return s.trade && s.trade.from === i ? { type: 'CANCEL_OFFER' } : { type: 'END_TURN' };
  if (s.phase === 'roll') return { type: 'ROLL' };
  if (s.phase === 'order') return { type: 'ROLL_ORDER' };
  return botAction(s, pid);
}

// ------------------------------------------------------------------ scoring

const weight = (R, r) => (R.bot.weights && R.bot.weights[r]) || 1;

function produces(s, i) {
  const T = topoOf(s);
  const got = new Set();
  s.verts.forEach((b, v) => {
    if (!b || b.p !== i) return;
    for (const h of T.verts[v].hexes) if (s.tiles[h].res) got.add(s.tiles[h].res);
  });
  return got;
}

function portAt(s, v) {
  const T = topoOf(s);
  for (const port of s.ports) {
    const e = T.edges[port.edge];
    if (e.a === v || e.b === v) return port;
  }
  return null;
}

function vertexScore(s, i, v, have = produces(s, i)) {
  const R = rulesOf(s);
  const T = topoOf(s);
  let score = 0;
  const seen = new Set();
  for (const h of T.verts[v].hexes) {
    const t = s.tiles[h];
    if (!t.res) continue;
    score += (PIPS[t.num] || 0) * weight(R, t.res) * (h === s.raiders ? 0.5 : 1);
    if (!have.has(t.res) && !seen.has(t.res)) score += 1.5;
    seen.add(t.res);
  }
  const port = portAt(s, v);
  if (port) score += port.type === 'any' ? 1 : 0.6;
  return score;
}

function bestOf(list, score) {
  let best = null;
  let bestScore = -Infinity;
  for (const x of list) {
    const sc = score(x);
    if (sc > bestScore) { bestScore = sc; best = x; }
  }
  return { best, score: bestScore };
}

const freeSpot = (s, T, v) => !s.verts[v] && !T.verts[v].adj.some((x) => s.verts[x]);

function bestSetupCamp(s, i) {
  return bestOf(campSpotsFor(s, i, true), (v) => vertexScore(s, i, v)).best;
}

function bestSetupRoute(s, i) {
  const T = topoOf(s);
  const from = s.setup.last;
  return bestOf(routeSpotsFor(s, i, from), (e) => {
    const w = T.edges[e].a === from ? T.edges[e].b : T.edges[e].a;
    let best = 0;
    for (const u of T.verts[w].adj) {
      if (u !== from && freeSpot(s, T, u)) best = Math.max(best, vertexScore(s, i, u));
    }
    return best;
  }).best;
}

// Value of a route: how good a camp spot it opens up (one or two steps away).
function routeScore(s, i, e) {
  const T = topoOf(s);
  let best = 0;
  for (const w of [T.edges[e].a, T.edges[e].b]) {
    if (s.verts[w] && s.verts[w].p !== i) continue;
    const mine = s.verts[w]?.p === i || T.verts[w].edges.some((f) => f !== e && s.edges[f] === i);
    if (mine) continue; // the far end is the one that matters
    if (freeSpot(s, T, w)) best = Math.max(best, vertexScore(s, i, w));
    for (const u of T.verts[w].adj) if (freeSpot(s, T, u)) best = Math.max(best, vertexScore(s, i, u) * 0.6);
  }
  return best;
}

function bestRoute(s, i, any = false) {
  const { best, score } = bestOf(routeSpotsFor(s, i), (e) => routeScore(s, i, e) + e * 1e-6);
  if (best === null) return null;
  return any || score >= 1 ? best : null;
}

function bestCamp(s, i) {
  return bestOf(campSpotsFor(s, i), (v) => vertexScore(s, i, v)).best;
}

function production(s, v) {
  const R = rulesOf(s);
  const T = topoOf(s);
  const big = new Set(Object.keys(R.pieces.stronghold.cost));
  let p = 0;
  for (const h of T.verts[v].hexes) {
    const t = s.tiles[h];
    if (t.res) p += (PIPS[t.num] || 0) * (big.has(t.res) ? 1.15 : 1);
  }
  return p;
}

function bestStronghold(s, i) {
  return bestOf(strongholdSpotsFor(s, i), (v) => production(s, v)).best;
}

// ------------------------------------------------------------------ goals

function missing(hand, cost) {
  let n = 0;
  for (const [r, c] of Object.entries(cost)) n += Math.max(0, c - (hand[r] || 0));
  return n;
}

// The thing this bot is saving for: { kind, cost }.
function goal(s, i, hand = s.players[i].hand) {
  const R = rulesOf(s);
  const me = s.players[i];
  const options = [];
  const campSpots = me.left.camp > 0 ? campSpotsFor(s, i).length : 0;
  if (me.left.stronghold > 0 && strongholdSpotsFor(s, i).length) options.push({ kind: 'stronghold', cost: R.pieces.stronghold.cost, pri: 0 });
  if (campSpots) options.push({ kind: 'camp', cost: R.pieces.camp.cost, pri: 1 });
  if (!campSpots && me.left.route > 0 && routeSpotsFor(s, i).length) options.push({ kind: 'route', cost: R.pieces.route.cost, pri: 0.5 });
  if (s.deck.length) options.push({ kind: 'radio', cost: R.cardCost, pri: 2 });
  if (!options.length) return null;
  return bestOf(options, (o) => -(missing(hand, o.cost) * 10 + o.pri)).best;
}

function goalMissing(s, i, hand) {
  const g = goal(s, i, hand);
  return g ? missing(hand, g.cost) : 99;
}

// ------------------------------------------------------------------ moves

function mainMove(s, i) {
  const R = rulesOf(s);
  const me = s.players[i];
  const h = me.hand;
  if (s.turnActs > 30) return { type: 'END_TURN' };
  if (s.trade && s.trade.from === i) return null; // waiting on answers

  if (s.freeRoutes > 0) {
    const e = bestRoute(s, i, true);
    if (e !== null) return { type: 'BUILD', what: 'route', at: e };
  }
  const card = cardMove(s, i);
  if (card) return card;

  if (me.left.stronghold > 0 && canPay(h, R.pieces.stronghold.cost)) {
    const v = bestStronghold(s, i);
    if (v !== null) return { type: 'BUILD', what: 'stronghold', at: v };
  }
  if (me.left.camp > 0 && canPay(h, R.pieces.camp.cost)) {
    const v = bestCamp(s, i);
    if (v !== null) return { type: 'BUILD', what: 'camp', at: v };
  }
  if (me.left.route > 0 && canPay(h, R.pieces.route.cost)) {
    const noSpot = me.left.camp > 0 && !campSpotsFor(s, i).length;
    const spare = Object.entries(R.pieces.route.cost).every(([r, c]) => h[r] >= c * 2) && me.left.route > 3;
    if (noSpot || spare) {
      const e = bestRoute(s, i);
      if (e !== null) return { type: 'BUILD', what: 'route', at: e };
    }
  }
  const g = goal(s, i);
  if (s.deck.length && canPay(h, R.cardCost) && (!g || g.kind === 'radio' || missing(h, g.cost) > 2)) {
    return { type: 'BUY_CARD' };
  }
  const trade = bankMove(s, i, g);
  if (trade) return trade;
  const offer = offerMove(s, i, g);
  if (offer) return offer;
  return { type: 'END_TURN' };
}

function bankMove(s, i, g) {
  if (!g) return null;
  const R = rulesOf(s);
  const h = s.players[i].hand;
  for (const want of R.res) {
    if ((h[want] || 0) >= (g.cost[want] || 0) || s.bank[want] < 1) continue;
    const pick = bestOf(R.res.filter((r) => r !== want), (r) => {
      const spare = h[r] - (g.cost[r] || 0);
      const rate = rateFor(s, i, r);
      return spare >= rate ? spare - rate : -Infinity;
    });
    if (pick.best !== null) return { type: 'BANK_TRADE', give: pick.best, get: want };
  }
  return null;
}

function offerMove(s, i, g) {
  if (!g || s.tradesThisTurn >= 1) return null;
  const R = rulesOf(s);
  const h = s.players[i].hand;
  const want = R.res.find((r) => (h[r] || 0) < (g.cost[r] || 0));
  if (!want) return null;
  const give = bestOf(R.res.filter((r) => r !== want && h[r] - (g.cost[r] || 0) >= 1), (r) => h[r] - (g.cost[r] || 0)).best;
  if (!give) return null;
  if (!s.players.some((p, j) => j !== i && p.hand[want] > 0)) return null;
  const a = emptyHand(R);
  const b = emptyHand(R);
  a[give] = 1;
  b[want] = 1;
  return { type: 'OFFER', give: a, want: b };
}

function judgeOffer(s, i) {
  const R = rulesOf(s);
  const t = s.trade;
  const me = s.players[i];
  const no = { type: 'DECLINE', id: t.id };
  if (!canPay(me.hand, t.want)) return no;
  if (pointsOf(s, t.from) >= s.winPoints - 2) return no; // don't help the leader finish
  const after = { ...me.hand };
  for (const r of R.res) after[r] += (t.give[r] || 0) - (t.want[r] || 0);
  const before = goalMissing(s, i, me.hand);
  const now = goalMissing(s, i, after);
  if (now < before || (now === before && total(t.give) > total(t.want))) return { type: 'ACCEPT', id: t.id };
  return no;
}

const cardsWith = (R, p, effect) => p.cards.filter((c) => R.cards[c] && R.cards[c].effect === effect);

function knightMove(s, i, beforeRoll) {
  const R = rulesOf(s);
  const T = topoOf(s);
  const me = s.players[i];
  if (s.cardPlayed) return null;
  const knights = cardsWith(R, me, 'knight');
  if (!knights.length) return null;
  const hurt = T.hexes[s.raiders].v.some((v) => s.verts[v]?.p === i);
  const need = s.army === null ? R.bonuses.army.min : Math.max(R.bonuses.army.min, s.players[s.army].guards + 1);
  const takesCrew = s.army !== i && me.guards + 1 >= need;
  if (hurt || takesCrew || (!beforeRoll && knights.length >= 2)) return { type: 'PLAY_CARD', card: knights[0] };
  return null;
}

function cardMove(s, i) {
  if (s.cardPlayed) return null;
  const R = rulesOf(s);
  const me = s.players[i];
  if (!me.cards.length) return null;
  const k = knightMove(s, i, false);
  if (k) return k;
  const mono = cardsWith(R, me, 'monopoly');
  if (mono.length) {
    const pick = bestOf(R.res, (r) => s.players.reduce((a, p, j) => a + (j === i ? 0 : p.hand[r]), 0));
    if (pick.score >= 3) return { type: 'PLAY_CARD', card: mono[0], res: pick.best };
  }
  const roads = cardsWith(R, me, 'roads');
  if (roads.length && me.left.route >= 2 && routeSpotsFor(s, i).length) return { type: 'PLAY_CARD', card: roads[0] };
  const plenty = cardsWith(R, me, 'plenty');
  if (plenty.length) {
    const n = R.cards[plenty[0]].n || 2;
    const g = goal(s, i);
    if (g) {
      const need = [];
      for (const [r, c] of Object.entries(g.cost)) for (let k2 = me.hand[r]; k2 < c; k2++) need.push(r);
      if (need.length && need.length <= n) {
        const bank = { ...s.bank };
        const picks = [];
        for (const r of need) if (bank[r] > 0 && picks.length < n) { picks.push(r); bank[r]--; }
        while (picks.length < n) {
          const r = bestOf(R.res.filter((x) => bank[x] > 0), (x) => bank[x]).best;
          if (!r) break;
          picks.push(r);
          bank[r]--;
        }
        if (picks.length === n) return { type: 'PLAY_CARD', card: plenty[0], picks };
      }
    }
  }
  return null;
}

function chooseDiscard(s, i, n) {
  const R = rulesOf(s);
  const h = { ...s.players[i].hand };
  const g = goal(s, i) || { cost: {} };
  const give = emptyHand(R);
  for (let k = 0; k < n; k++) {
    const r = bestOf(R.res.filter((x) => h[x] > 0), (x) => (h[x] - (g.cost[x] || 0)) * 10 + h[x]).best;
    h[r]--;
    give[r]++;
  }
  return give;
}

function bestRaiderHex(s, i) {
  const T = topoOf(s);
  const lead = Math.max(...s.players.map((_, j) => (j === i ? 0 : pointsOf(s, j, false))));
  const choices = T.hexes.map((_, h) => h).filter((h) => h !== s.raiders);
  return bestOf(choices, (h) => {
    const pips = PIPS[s.tiles[h].num] || 0;
    let sc = 0;
    for (const v of T.hexes[h].v) {
      const b = s.verts[v];
      if (!b) continue;
      if (b.p === i) sc -= 100;
      else sc += b.lvl * pips * (1 + (pointsOf(s, b.p, false) === lead ? 0.5 : 0)) + (total(s.players[b.p].hand) ? 0.5 : 0);
    }
    return sc - h * 1e-6;
  }).best;
}

function bestVictim(s, i, list) {
  return bestOf(list, (j) => total(s.players[j].hand) + pointsOf(s, j, false) * 0.5).best;
}
