// Grid Down CPU crew. botAction(state, playerId) → the next move, or null when it
// has nothing to do. It reads the full state (the server and local games hold it)
// and the game's rules pack, so it plays any pack that keeps the base pieces.
// Deterministic: no Math.random, so simulated games replay from their seed.

import { PIPS } from './board.js';
import {
  rulesOf, topoOf, campSpotsFor, routeSpotsFor, strongholdSpotsFor, rateFor, pointsOf,
  canPay, total, emptyHand, viewFor,
} from './engine.js';
import * as NS from './nightshift.js';
import * as TM from './teams.js';
import * as RD from './raiders.js';

const mates = (s, i, j) => TM.partners(s, i, j);
// How close the other side is to winning: a rival crew's points, or a rival team's.
function rivalNear(s, i, j) {
  if (!s.teams) return pointsOf(s, j) >= s.winPoints - 2;
  return TM.teamPoints(s, s.teams.of[j], pointsOf) >= s.teams.goal - 2;
}

export function botAction(s, pid) {
  const i = s.players.findIndex((p) => p.id === pid);
  if (i < 0 || s.status !== 'playing') return null;
  const R = rulesOf(s);
  if (s.mode === NS.MODE) {
    const m = nsMove(s, i);
    if (m !== undefined) return m;
  }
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
  if (s.mode === NS.MODE && NS.isOut(s, i)) return null;
  if (s.phase === 'dusk') return s.ns.choices[i] ? null : { type: 'NIGHT', act: 'rest' };
  if (s.phase === 'dawn') return s.ns.ready.includes(i) ? null : { type: 'TALK' };
  if (s.phase === 'vote') return Object.prototype.hasOwnProperty.call(s.ns.votes, i) ? null : { type: 'VOTE', at: null };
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
  if (s.rd && RD.takedownSpots(s, topoOf(s), i).length) options.push({ kind: 'takedown', cost: RD.takedownCost(s), pri: rdDanger(s) <= 2 ? -1 : 0.8 });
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
  const urgent = s.rd ? rdMove(s, i, true) : null;
  if (urgent) return urgent;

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
  const raid = s.rd ? rdMove(s, i, false) : null;
  if (raid) return raid;
  const g = goal(s, i);
  if (s.deck.length && canPay(h, R.cardCost) && (!g || g.kind === 'radio' || missing(h, g.cost) > 2)) {
    return { type: 'BUY_CARD' };
  }
  const gift = giftMove(s, i, g);
  if (gift) return gift;
  const trade = bankMove(s, i, g);
  if (trade) return trade;
  const offer = offerMove(s, i, g);
  if (offer) return offer;
  return { type: 'END_TURN' };
}

// ------------------------------------------------------------------ Raiders
// How many more hideouts the gang needs to take the city.
const rdDanger = (s) => s.rd.max - s.rd.hideouts.length;

// What a hideout costs this crew: the production it blocks.
function rdHurt(s, i, h) {
  const T = topoOf(s);
  const pips = PIPS[s.tiles[h].num] || 0;
  let n = 0;
  for (const v of T.hexes[h].v) if (s.verts[v] && s.verts[v].p === i) n += s.verts[v].lvl;
  return pips * n;
}

// urgent: only when the city is about to fall (before building anything).
function rdMove(s, i, urgent) {
  const T = topoOf(s);
  const h = s.players[i].hand;
  const danger = rdDanger(s);
  if (urgent && danger > 2) return null;
  const downs = RD.takedownSpots(s, T, i);
  if (downs.length && canPay(h, RD.takedownCost(s))) {
    return { type: 'TAKEDOWN', hex: bestOf(downs, (x) => rdHurt(s, i, x) + (PIPS[s.tiles[x].num] || 0) * 0.1 - x * 1e-6).best };
  }
  if (urgent) return null;
  // A roadblock on a zone of ours the gang could move into next.
  const threat = new Set(RD.spreadSpots(s, T));
  const blocks = RD.roadblockSpots(s, T, i).filter((x) => threat.has(x) && rdHurt(s, i, x) >= 4);
  if (blocks.length && canPay(h, RD.ROADBLOCK_COST) && (danger <= 3 || total(h) >= 6)) {
    return { type: 'ROADBLOCK', hex: bestOf(blocks, (x) => rdHurt(s, i, x) - x * 1e-6).best };
  }
  return null;
}

// Teams: hand a spare card to a partner who needs it for what they're saving for.
function giftMove(s, i, g) {
  if (!s.teams || s.teams.gifts >= TM.GIFT_MAX) return null;
  const R = rulesOf(s);
  const h = s.players[i].hand;
  for (const j of TM.membersOf(s, s.teams.of[i])) {
    if (j === i) continue;
    const pg = goal(s, j);
    if (!pg) continue;
    const ph = s.players[j].hand;
    if (missing(ph, pg.cost) > 2) continue; // only when it gets them close
    const r = R.res.find((x) => (ph[x] || 0) < (pg.cost[x] || 0) && h[x] - ((g && g.cost[x]) || 0) >= 1);
    if (r) { const give = emptyHand(R); give[r] = 1; return { type: 'GIFT', to: j, give }; }
  }
  return null;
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
  const mate = mates(s, i, t.from);
  if (!mate && rivalNear(s, i, t.from)) return no; // don't help the leader finish
  const after = { ...me.hand };
  for (const r of R.res) after[r] += (t.give[r] || 0) - (t.want[r] || 0);
  const before = goalMissing(s, i, me.hand);
  const now = goalMissing(s, i, after);
  if (mate && now <= before + 1) return { type: 'ACCEPT', id: t.id }; // help a partner out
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
    const pick = bestOf(R.res, (r) => s.players.reduce((a, p, j) => a + (j === i || mates(s, i, j) ? 0 : p.hand[r]), 0));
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
  const lead = Math.max(...s.players.map((_, j) => (j === i || mates(s, i, j) ? 0 : pointsOf(s, j, false))));
  const choices = T.hexes.map((_, h) => h).filter((h) => h !== s.raiders);
  return bestOf(choices, (h) => {
    const pips = PIPS[s.tiles[h].num] || 0;
    let sc = 0;
    for (const v of T.hexes[h].v) {
      const b = s.verts[v];
      if (!b) continue;
      if (b.p === i || mates(s, i, b.p)) sc -= 100;
      else sc += b.lvl * pips * (1 + (pointsOf(s, b.p, false) === lead ? 0.5 : 0)) + (total(s.players[b.p].hand) ? 0.5 : 0);
    }
    return sc - h * 1e-6;
  }).best;
}

function bestVictim(s, i, list) {
  return bestOf(list, (j) => total(s.players[j].hand) + pointsOf(s, j, false) * 0.5).best;
}

// ------------------------------------------------------------------ Night Shift
// A CPU in Night Shift decides from its own screen (viewFor), never the full state,
// so it can't see who the Looters are. Its coin flips come from the game's seed, so
// simulated games still replay.

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function chance(s, i, salt) {
  let x = (s.rng ^ Math.imul(s.seq + 1, 0x9e3779b1) ^ Math.imul(i + 7, 0x85ebca6b) ^ Math.imul(salt + 3, 0xc2b2ae35)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// undefined = not a Night Shift decision; play the usual way.
function nsMove(s, i) {
  if (NS.isOut(s, i)) return null;
  if (s.phase === 'dusk') return s.ns.choices[i] ? null : nsNight(s, i, viewFor(s, s.players[i].id));
  if (s.phase === 'dawn') return s.ns.ready.includes(i) ? null : nsTalk(s, i, viewFor(s, s.players[i].id));
  if (s.phase === 'vote') return has(s.ns.votes, i) ? null : nsVote(s, i, viewFor(s, s.players[i].id));
  if (s.phase === 'main' && s.turn === i && !s.trade) {
    const m = mainMove(s, i);
    if (m && m.type === 'END_TURN') return nsFeed(s, i) || m;
    return m;
  }
  return undefined;
}

const badNight = (rep) => !!rep && (rep.raids.length > 0 || !!rep.sabotage);

// How much this crew suspects each other crew, from what its own screen shows.
function suspicion(v, i) {
  const ns = v.ns;
  const n = v.players.length;
  const sus = Array(n).fill(0);
  const rep = (night) => ns.reports.find((r) => r.night === night);
  for (const note of ns.notes[i]) {
    const r = rep(note.night);
    if (note.kind === 'caught') sus[note.about] += 20;
    else if (note.kind === 'went') {
      if (note.at === note.about) sus[note.about] -= badNight(r) ? 1 : 0.3; // guarded their own camp
      else if (note.at === 'gen') sus[note.about] += r && r.sabotage ? 5 : 0.5;
      else if (r && r.raids.some((x) => x.at === note.at && !x.blocked)) sus[note.about] += 5;
      else if (r && r.raids.some((x) => x.at === note.at)) sus[note.about] += 1.5;
      else sus[note.about] += 0.3;
    } else if (note.kind === 'out') sus[note.about] += badNight(r) ? 1.5 : 0.3;
    else if (note.kind === 'home') sus[note.about] -= badNight(r) ? 1.5 : 0.4;
  }
  // Radio tips (some are fakes a Looter planted): a little weight, more on a bad night.
  const myNotes = ns.notes[i];
  for (const r of ns.reports) {
    for (const t of r.tips || []) {
      if (t === null || t === i) continue;
      // I saw them stay home that night: the tip was a plant
      if (myNotes.some((n) => n.night === r.night && n.kind === 'home' && n.about === t)) continue;
      sus[t] += badNight(r) ? 1 : 0.4;
    }
  }
  // What people said, weighed by how much I trust whoever said it. A lie about me
  // (I know where I was) gives the liar away.
  const wentOut = (night) => ns.notes[i].some((n) => n.night === night && n.kind === 'did' && n.act !== 'rest');
  const base = sus.slice();
  for (const c of ns.claims) {
    if (c.by === i) continue;
    if (c.about === i && ns.roles[i] !== 'looter') {
      if (c.kind === 'caught') sus[c.by] += 20;
      else if (c.kind === 'out' && !wentOut(c.night)) sus[c.by] += 6;
      else if (c.kind === 'home' && wentOut(c.night)) sus[c.by] += 2;
      continue;
    }
    // someone cut off and shown to be a crew told the truth; someone I caught, never
    const w = ns.out[c.by] && ns.roles[c.by] && ns.roles[c.by] !== 'looter' ? 1 : base[c.by] >= 10 ? 0 : 0.5;
    if (c.kind === 'caught') sus[c.about] += 8 * w;
    else if (c.kind === 'out') sus[c.about] += (badNight(rep(c.night)) ? 1.2 : 0.3) * w;
    else if (c.kind === 'home' && c.about !== c.by) sus[c.about] -= 1 * w;
  }
  // Feeding the generator less than everyone else looks bad.
  const live = v.players.map((_, j) => j).filter((j) => !ns.out[j] && j !== i);
  const avg = live.reduce((a, j) => a + ns.fed[j], 0) / Math.max(1, live.length);
  if (avg > 2) for (const j of live) sus[j] += Math.max(0, (avg - ns.fed[j]) / avg) * 2.5;
  return sus;
}

// What everyone has heard about each crew (all a Looter can go on for blending in).
function talkScore(v) {
  const ns = v.ns;
  const sc = Array(v.players.length).fill(0);
  for (const c of ns.claims) {
    if (c.about === c.by) continue;
    sc[c.about] += c.kind === 'caught' ? 4 : c.kind === 'out' ? 1 : -1;
  }
  const live = v.players.map((_, j) => j).filter((j) => !ns.out[j]);
  const avg = live.reduce((a, j) => a + ns.fed[j], 0) / Math.max(1, live.length);
  if (avg > 2) for (const j of live) sc[j] += Math.max(0, (avg - ns.fed[j]) / avg) * 2;
  return sc;
}

const argmax = (list, score) => list.reduce((b, x) => (b === null || score(x) > score(b) ? x : b), null);

// Add a Night card to tonight's move, if it's worth playing.
function withCard(s, i, v, m) {
  const ns = v.ns;
  const hand = (ns.cards && ns.cards[i]) || [];
  if (!hand.length) return m;
  const has = (c) => hand.includes(c);
  const others = v.players.map((_, j) => j).filter((j) => j !== i && !ns.out[j]);
  const r = chance(s, i, 31);
  const play = (card, cardAt) => ({ ...m, card, ...(cardAt !== undefined ? { cardAt } : {}) });
  if (ns.roles[i] === 'looter') {
    const sneaky = m.act === 'raid' || m.act === 'sabotage';
    if (sneaky && has('smoke') && r < 0.7) return play('smoke');
    if (sneaky && has('lightsout') && r < 0.75) return play('lightsout');
    if (has('faketip') && r < 0.55) {
      const crews = others.filter((j) => ns.roles[j] !== 'looter');
      const sc = talkScore(v);
      const who = argmax(crews, (j) => sc[j] + chance(s, j, 32));
      if (who !== null) return play('faketip', who);
    }
    if (hand.length >= HAND_FULL && sneaky) return play(hand[0], hand[0] === 'faketip' ? others.find((j) => ns.roles[j] !== 'looter') : undefined);
    return m;
  }
  const sus = suspicion(v, i);
  const top = argmax(others, (j) => sus[j] + chance(s, j, 33) * 0.5);
  const rich = v.players[i].handCount >= 5;
  if (has('deadbolt') && !(m.act === 'guard' && m.at === i) && (rich || r < 0.3)) return play('deadbolt');
  if (has('flashlight') && top !== null && !(m.act === 'patrol' && m.at === top) && r < 0.7) return play('flashlight', top);
  if (has('radio') && r < 0.6) return play('radio');
  if (hand.length >= HAND_FULL) {
    const c = hand[0];
    if (c === 'flashlight' && top !== null) return play(c, top);
    if (c !== 'flashlight') return play(c);
  }
  return m;
}
const HAND_FULL = NS.HAND_MAX;
const BLEND = 0.85; // a Looter feeds about this share of what the crews feed

function nsNight(s, i, v) {
  return withCard(s, i, v, nsNightMove(s, i, v));
}

function nsNightMove(s, i, v) {
  const ns = v.ns;
  const ev = ns.event;
  const role = ns.roles[i];
  const others = v.players.map((_, j) => j).filter((j) => j !== i && !ns.out[j]);
  const roll = chance(s, i, 1);
  const jitter = (j, salt) => chance(s, j, salt) * 0.9;
  const richest = (list) => argmax(list, (j) => v.players[j].handCount + jitter(j, 11));
  if (role === 'looter') {
    const crews = others.filter((j) => ns.roles[j] !== 'looter');
    const heat = talkScore(v)[i];
    let raid = heat >= 4 ? 0.35 : 0.6;
    if (ev === 'moon') raid -= 0.2;
    if (ev === 'sirens') raid -= 0.25;
    if (ev === 'fog' || ev === 'storm') raid += 0.1;
    if (crews.length && roll < raid) {
      // crews out in the dark are easier to rob unseen
      const dark = crews.filter((j) => !NS.inLight(v, j));
      const pool = dark.length && chance(s, i, 16) < 0.75 ? dark : crews;
      const at = chance(s, i, 14) < 0.4 ? richest(pool) : pool[Math.floor(chance(s, i, 15) * pool.length)];
      return { type: 'NIGHT', act: 'raid', at };
    }
    if (roll < raid + (ev === 'sirens' ? 0.45 : 0.22) && ns.power >= ns.target * 0.3) return { type: 'NIGHT', act: 'sabotage' };
    if (crews.length && roll < 0.9) return { type: 'NIGHT', act: 'patrol', at: crews[Math.floor(chance(s, i, 2) * crews.length)] };
    return { type: 'NIGHT', act: 'rest' };
  }
  const sus = suspicion(v, i);
  const cleared = (j) => sus[j] < -1;
  const suspects = others.filter((j) => !cleared(j));
  const watchOn = argmax(suspects.length ? suspects : others, (j) => sus[j] + jitter(j, 12));
  const guardOn = () => {
    if (ns.power >= ns.target * 0.45 && chance(s, i, 3) < 0.4) return 'gen';
    return richest([i, ...others.filter((j) => sus[j] < 3)]);
  };
  if (role === 'watch') {
    return roll < 0.6 && watchOn !== null ? { type: 'NIGHT', act: 'patrol', at: watchOn } : { type: 'NIGHT', act: 'guard', at: guardOn() };
  }
  const blind = ev === 'storm'; // patrols see nothing tonight
  if (roll < (blind ? 0.75 : 0.5)) return { type: 'NIGHT', act: 'guard', at: guardOn() };
  if (roll < (ev === 'drop' ? 0.7 : 0.85) && watchOn !== null && !blind) return { type: 'NIGHT', act: 'patrol', at: watchOn };
  return { type: 'NIGHT', act: 'rest' };
}

function nsTalk(s, i, v) {
  const ns = v.ns;
  const role = ns.roles[i];
  const tonight = ns.notes[i].filter((n) => n.night === ns.night);
  const rep = ns.reports[ns.reports.length - 1];
  const say = (about, kind) => ({ type: 'TALK', about, kind });
  if (role === 'looter') {
    const said = ns.claims.filter((c) => c.night === ns.night);
    const onMe = said.find((c) => c.about === i && c.kind === 'caught' && c.by !== i);
    if (onMe) return say(onMe.by, 'caught');
    const partner = ns.roles.findIndex((r, j) => r === 'looter' && j !== i && !ns.out[j]);
    if (partner >= 0 && said.some((c) => c.about === partner && c.kind !== 'home') && chance(s, i, 4) < 0.5) return say(partner, 'home');
    const crews = v.players.map((_, j) => j).filter((j) => j !== i && !ns.out[j] && ns.roles[j] !== 'looter');
    const r = chance(s, i, 5);
    if (crews.length && badNight(rep) && r < 0.5) {
      // pin it on someone: whoever people already doubt, or anyone
      const sc = talkScore(v);
      const who = argmax(crews, (j) => sc[j] + chance(s, j, 6) * 2);
      return say(who, r < 0.18 ? 'caught' : 'out');
    }
    if (r < 0.75) return say(i, 'home');
    return { type: 'TALK' };
  }
  const caught = tonight.find((n) => n.kind === 'caught');
  if (caught) return say(caught.about, 'caught');
  if (badNight(rep)) {
    const seen = tonight.find((n) => (n.kind === 'went' && n.at !== n.about) || n.kind === 'out');
    if (seen) return say(seen.about, 'out');
    const home = tonight.find((n) => n.kind === 'home');
    if (home && chance(s, i, 7) < 0.6) return say(home.about, 'home');
    const did = ns.notes[i].find((n) => n.night === ns.night && n.kind === 'did');
    if (did && did.act === 'rest' && chance(s, i, 8) < 0.5) return say(i, 'home');
  }
  return { type: 'TALK' };
}

function nsVote(s, i, v) {
  const ns = v.ns;
  const others = v.players.map((_, j) => j).filter((j) => j !== i && !ns.out[j]);
  if (ns.roles[i] === 'looter') {
    const crews = others.filter((j) => ns.roles[j] !== 'looter');
    const sc = talkScore(v);
    const best = argmax(crews, (j) => sc[j] + chance(s, j, 9) * 0.5);
    return { type: 'VOTE', at: best !== null && sc[best] >= 1.5 ? best : null };
  }
  const sus = suspicion(v, i);
  const best = argmax(others, (j) => sus[j] + chance(s, j, 10) * 0.3);
  const last = ns.night >= ns.nights - 1;
  return { type: 'VOTE', at: best !== null && sus[best] >= (last ? 1.5 : 3) ? best : null };
}

// Before ending the turn: put spare supplies in the generator. Crews keep what the
// next build needs (until the last nights); Looters feed a little, just to look honest.
function nsFeed(s, i) {
  const ns = s.ns;
  const R = rulesOf(s);
  const h = s.players[i].hand;
  const have = total(h);
  if (!have) return null;
  const give = emptyHand(R);
  if (ns.roles[i] === 'looter') {
    // blend in: keep up with what the others feed, just a little behind
    const live = s.players.map((_, j) => j).filter((j) => j !== i && !ns.out[j] && ns.roles[j] !== 'looter');
    const avg = live.reduce((a, j) => a + ns.fed[j], 0) / Math.max(1, live.length);
    const behind = avg * BLEND - ns.fed[i];
    if (have < 2 || (behind <= 0 && chance(s, i, 13) > 0.4)) return null;
    const r = argmax(R.res.filter((x) => h[x] > 0), (x) => h[x]);
    give[r] = Math.min(h[r], Math.max(1, Math.min(behind > 3 ? 3 : 2, have - 1)));
    if (ns.power + NS.powerOf(give) >= ns.target) return null;
    return { type: 'FEED', give };
  }
  const left = ns.nights - ns.night;
  const g = left <= 2 || ns.surge ? null : goal(s, i);
  for (const r of R.res) give[r] = Math.max(0, h[r] - (g ? (g.cost[r] || 0) : 0));
  const n = total(give);
  if (!n) return null;
  if (n >= 2 || left <= 2 || ns.power + NS.powerOf(give) >= ns.target) return { type: 'FEED', give };
  return null;
}
