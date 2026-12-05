// Raiders mode: every crew against the Raider gang, and still against each other.
// The gang is run by the game (the Boss). It holds a hideout on every Dead Zone (the
// Boss's lair) and spreads from there. A zone with a hideout pays nobody.
//   Raider turn  every RAID_EVERY crew turns (so the same pace at any table size), the
//                Boss draws a Raider card (Scrap Run, Toll, Burn, Gas Siphon, Ambush,
//                Ammo Cache) and it plays out. Every few raider turns the gang also grows
//                a new hideout on its own.
//   TAKEDOWN     on your turn, tear down a hideout that touches your camps or routes
//                (Parts + Fuel, more after an Ammo Cache): +1 point (a bounty).
//   ROADBLOCK    on your turn, block a zone next to your camps (Parts + Water). The gang
//                can never set up a hideout there.
// The first crew to the points wins, as usual. If the gang holds `max` hideouts at once,
// the Raiders take the city and every crew loses.
//
// It lives in state.rd. The engine calls in here at a few points (createGame, the board
// being laid out, act, END_TURN, produce, pointsOf, viewFor). Nothing here imports the
// engine; the helpers it needs come in as `api` (see api() in engine.js).
// The order of the Raider deck never leaves the server: view() hides it.

export const MODE = 'raiders';
export const MIN_PLAYERS = 2;
export const TAKEDOWN_COST = { parts: 1, fuel: 1 };
export const ROADBLOCK_COST = { parts: 1, water: 1 };
export const ROADBLOCKS = 2;     // roadblocks each crew has
export const ARMOR_MAX = 2;      // Ammo Caches stack up to +2 Parts on a takedown
export const BOUNTY = 1;         // points for each hideout torn down
export const RAID_EVERY = 5;      // crew turns between raider turns
const GROW_EVERY = 3;            // the gang also grows a hideout on its own every this many raider turns

// Hideouts on the board when the Raiders take the city (lairs count).
export const maxFor = (lairs, crews = 3) => 6 + lairs + (crews <= 2 ? 1 : 0);

// The Raider deck. Art: assets/cards/<art>.webp; the back is card-back-raider.
export const RAID_CARDS = {
  scrap: { name: 'Scrap Run', art: 'card-raid-scrap', count: 3, text: 'The gang moves out: a new hideout goes up next to one they hold.' },
  toll: { name: 'Toll', art: 'card-raid-toll', count: 3, text: 'Every crew pays 1 card for each camp or stronghold touching a hideout.' },
  burn: { name: 'Burn', art: 'card-raid-burn', count: 2, text: 'The gang burns a supply route next to a hideout, from the crew in the lead.' },
  gas: { name: 'Gas Siphon', art: 'card-raid-gas', count: 2, text: 'Every crew camped next to a hideout loses up to 2 Fuel.' },
  ambush: { name: 'Ambush', art: 'card-raid-ambush', count: 2, text: 'The crew in the lead loses 2 cards.' },
  ammo: { name: 'Ammo Cache', art: 'card-raid-ammo', count: 2, text: 'The gang arms up: tearing down a hideout costs 1 more Parts, until someone does it.' },
};

export const isRD = (s) => !!s && s.mode === MODE;
export const held = (s, h) => !!(s.rd && s.rd.hideouts.includes(h));
export const isLair = (s, h) => !!(s.rd && s.rd.lairs.includes(h));
export const blockedBy = (s, h) => (s.rd && s.rd.blocks[h] !== undefined ? s.rd.blocks[h] : null);
export const takedownCost = (s) => {
  const extra = s.rd ? s.rd.armor : 0;
  return extra ? { ...TAKEDOWN_COST, parts: TAKEDOWN_COST.parts + extra } : { ...TAKEDOWN_COST };
};

function newDeck(api) {
  const deck = [];
  for (const [k, c] of Object.entries(RAID_CARDS)) for (let n = 0; n < c.count; n++) deck.push(k);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = api.randInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function init(s, api) {
  if (s.players.length < MIN_PLAYERS) api.no(`Raiders needs at least ${MIN_PLAYERS} crews`);
  s.rd = {
    hideouts: [],     // zones the gang holds (lairs first)
    lairs: [],        // the Dead Zones: the Boss's lair can't be torn down
    blocks: {},       // zone → crew whose roadblock stands there
    left: s.players.map(() => ROADBLOCKS),
    bounty: s.players.map(() => 0),
    deck: newDeck(api),
    drawn: null,      // the last Raider card
    turns: 0,         // raider turns so far
    clock: RAID_EVERY, // crew turns until the next raider turn
    armor: 0,
    max: 0,
    won: null,        // 'raiders' when the gang takes the city
  };
}

// The city is laid out: the Boss sets up a lair on every Dead Zone.
export function board(s, R) {
  if (!s.rd || !s.tiles || s.tiles.some((t) => !t)) return;
  const lairs = s.tiles.flatMap((t, h) => (R.zones[t.zone].raiders ? [h] : []));
  s.rd.lairs = lairs.slice();
  s.rd.hideouts = lairs.slice();
  s.rd.max = maxFor(lairs.length, s.players.length);
}

// Does crew i have a camp, stronghold or route on zone h?
export function touches(s, T, i, h) {
  const hex = T.hexes[h];
  return hex.v.some((v) => s.verts[v] && s.verts[v].p === i) || hex.e.some((e) => s.edges[e] === i);
}
const campedOn = (s, T, i, h) => T.hexes[h].v.some((v) => s.verts[v] && s.verts[v].p === i);

export function takedownSpots(s, T, i) {
  if (!s.rd) return [];
  return s.rd.hideouts.filter((h) => !isLair(s, h) && touches(s, T, i, h));
}

export function roadblockSpots(s, T, i) {
  if (!s.rd || s.rd.left[i] <= 0) return [];
  return T.hexes.map((_, h) => h).filter((h) => !held(s, h) && blockedBy(s, h) === null && s.tiles[h] && s.tiles[h].res && campedOn(s, T, i, h));
}

// Where the gang can spread to: next to a hideout, not held, not roadblocked.
export function spreadSpots(s, T) {
  const out = new Set();
  for (const h of s.rd.hideouts) for (const a of T.hexes[h].adj) if (!held(s, a) && blockedBy(s, a) === null) out.add(a);
  return [...out].sort((a, b) => a - b);
}

const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

// The Boss picks the zone that hurts the crews most: busy and well-numbered.
function spread(s, api, ev, why) {
  const { T } = api;
  const spots = spreadSpots(s, T);
  if (!spots.length) {
    api.log('Roadblocks held the gang back. No new hideout.');
    return null;
  }
  let best = null;
  let bestScore = -Infinity;
  for (const h of spots) {
    const pips = PIPS[s.tiles[h].num] || 0;
    let busy = 0;
    for (const v of T.hexes[h].v) if (s.verts[v]) busy += s.verts[v].lvl;
    const sc = pips * (1 + busy) + api.randInt(4) * 0.5;
    if (sc > bestScore) { bestScore = sc; best = h; }
  }
  if (s.status !== 'playing') return null;
  s.rd.hideouts.push(best);
  const z = api.R.zones[s.tiles[best].zone];
  api.log(`${why}The Raiders set up a hideout on ${z.makes ? `a ${z.name}` : `the ${z.name}`}. It pays nobody now.`);
  ev.push({ t: 'rd-hideout', hex: best });
  checkTaken(s, ev, api);
  return best;
}

// Take up to n random cards from crew j back to the supply. Returns how many.
function lose(s, api, j, n, only) {
  let got = 0;
  for (let k = 0; k < n; k++) {
    const h = s.players[j].hand;
    const pool = [];
    for (const [r, c] of Object.entries(h)) if ((!only || r === only) && c > 0) for (let x = 0; x < c; x++) pool.push(r);
    if (!pool.length) break;
    const r = pool[api.randInt(pool.length)];
    h[r]--;
    s.bank[r]++;
    got++;
  }
  return got;
}

function leader(s, pointsOf) {
  let best = 0;
  let who = 0;
  s.players.forEach((_, j) => {
    const p = pointsOf(s, j, false);
    if (p > best) { best = p; who = j; }
  });
  return who;
}

// A crew's turn ended: count down to the Boss's move.
export function afterTurn(s, ev, api, pointsOf) {
  s.rd.clock--;
  if (s.rd.clock > 0) return;
  s.rd.clock = RAID_EVERY;
  raiderTurn(s, ev, api, pointsOf);
}

// The Boss's move.
export function raiderTurn(s, ev, api, pointsOf) {
  const rd = s.rd;
  const { T } = api;
  rd.turns++;
  if (!rd.deck.length) rd.deck = newDeck(api);
  const card = rd.deck.pop();
  rd.drawn = card;
  const info = RAID_CARDS[card];
  const e = { t: 'rd-card', card, lost: {}, spread: null, burned: null };
  ev.push(e);
  api.log(`The Boss plays ${info.name}.`);
  const camped = (j) => rd.hideouts.reduce((a, h) => a + T.hexes[h].v.filter((v) => s.verts[v] && s.verts[v].p === j).length, 0);
  if (card === 'scrap') e.spread = spread(s, api, ev, '');
  else if (card === 'toll') {
    s.players.forEach((_, j) => {
      const n = camped(j);
      const got = n ? lose(s, api, j, n) : 0;
      if (got) e.lost[j] = got;
    });
  } else if (card === 'gas') {
    s.players.forEach((_, j) => {
      const got = camped(j) ? lose(s, api, j, 2, 'fuel') : 0;
      if (got) e.lost[j] = got;
    });
  } else if (card === 'ambush') {
    const j = leader(s, pointsOf);
    const got = lose(s, api, j, 2);
    if (got) e.lost[j] = got;
    e.at = j;
  } else if (card === 'ammo') {
    rd.armor = Math.min(ARMOR_MAX, rd.armor + 1);
    e.armor = rd.armor;
  } else if (card === 'burn') {
    // A route on the edge of a hideout zone, from the crew in the lead (then the rest).
    const order = s.players.map((_, j) => j).sort((a, b) => pointsOf(s, b, false) - pointsOf(s, a, false) || a - b);
    let hit = null;
    for (const j of order) {
      for (const h of rd.hideouts) {
        const e2 = T.hexes[h].e.find((x) => s.edges[x] === j && !T.edges[x].hexes.some((hx) => blockedBy(s, hx) !== null));
        if (e2 !== undefined) { hit = { e: e2, p: j }; break; }
      }
      if (hit) break;
    }
    if (hit) {
      s.edges[hit.e] = null;
      s.players[hit.p].left.route++;
      e.burned = hit;
      api.log(`The Raiders burned one of ${api.name(hit.p)}'s supply routes.`);
      api.updateLongest(ev);
    } else e.spread = spread(s, api, ev, 'Nothing to burn. ');
  }
  const lostLine = Object.entries(e.lost).map(([j, n]) => `${api.name(+j)} -${n}`).join(' · ');
  if (lostLine) api.log(lostLine);
  else if (card === 'toll' || card === 'gas' || card === 'ambush') api.log('Nobody had anything to give up.');
  // The gang grows on its own every few raider turns.
  if (rd.turns % GROW_EVERY === 0 && card !== 'scrap' && s.status === 'playing') e.grew = spread(s, api, ev, 'The gang grows. ');
}

// The Raiders take the city when they hold `max` hideouts.
export function checkTaken(s, ev, api) {
  const rd = s.rd;
  if (s.status !== 'playing' || rd.hideouts.length < rd.max) return;
  s.status = 'over';
  s.winner = null;
  rd.won = 'raiders';
  s.trade = null;
  api.log(`The Raiders hold ${rd.hideouts.length} hideouts. They take the city. Every crew loses.`);
  ev.push({ t: 'win', raiders: true });
}

export const moves = {
  TAKEDOWN(s, i, m, ev, api) {
    api.requireTurn(i, 'main');
    const h = m.hex;
    if (!Number.isInteger(h) || !held(s, h)) api.no('Pick a hideout');
    if (isLair(s, h)) api.no("The Boss's lair can't be torn down");
    if (!touches(s, api.T, i, h)) api.no('Your camps or routes have to touch that zone');
    const cost = takedownCost(s);
    if (!api.canPay(s.players[i].hand, cost)) api.no(`You need ${costLine(api.R, cost)}`);
    api.pay(i, cost);
    s.rd.hideouts = s.rd.hideouts.filter((x) => x !== h);
    s.rd.bounty[i] += BOUNTY;
    s.rd.armor = 0;
    const z = api.R.zones[s.tiles[h].zone];
    api.log(`${api.name(i)} tore down the hideout on ${z.makes ? `a ${z.name}` : `the ${z.name}`}. +${BOUNTY} point.`);
    ev.push({ t: 'rd-takedown', p: i, hex: h });
    s.turnActs++;
  },
  ROADBLOCK(s, i, m, ev, api) {
    api.requireTurn(i, 'main');
    const h = m.hex;
    if (s.rd.left[i] <= 0) api.no('You are out of roadblocks');
    if (!Number.isInteger(h) || !roadblockSpots(s, api.T, i).includes(h)) api.no('Roadblocks go on a zone your camps touch, with no hideout');
    if (!api.canPay(s.players[i].hand, ROADBLOCK_COST)) api.no(`You need ${costLine(api.R, ROADBLOCK_COST)}`);
    api.pay(i, ROADBLOCK_COST);
    s.rd.blocks[h] = i;
    s.rd.left[i]--;
    const z = api.R.zones[s.tiles[h].zone];
    api.log(`${api.name(i)} put up a roadblock on a ${z.name}. The gang can't move in there.`);
    ev.push({ t: 'rd-block', p: i, hex: h });
    s.turnActs++;
  },
};

export const costLine = (R, cost) => Object.entries(cost).filter(([, n]) => n).map(([r, n]) => `${n > 1 ? `${n} ` : ''}${R.resources[r].name}`).join(' + ');

export function extraPoints(s, i) {
  return s.rd ? s.rd.bounty[i] || 0 : 0;
}

export function view(s, v) {
  if (!v.rd) return;
  v.rd.deckCount = s.rd.deck.length;
  delete v.rd.deck;
}
