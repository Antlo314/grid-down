// How long the screen spends showing each kind of event: the dice tumbling, cards flying
// out to the crews that earned them, a stolen card changing hands, a card held up for
// everyone. The game server and the in-browser games wait this long (plus a moment to
// "think") before a CPU's next move so people can follow along, and the screen times its
// animations from the same numbers so it never falls behind.

export const PACE = {
  dice: 1250,       // the dice tumble until they land
  produce: 950,     // resource cards fly from the zones to the crews
  seven: 1000,      // the RAID splash before anyone drops cards
  orderRoll: 650,   // an opening roll's die shows its number, then sits on its crew's chip
  ordertie: 1100,   // "tie, roll again"
  first: 1800,      // "Maya places first"
  layout: 1900,     // "Maya lays out the city"
  setupPay: 800,    // the second camp's starting cards
  raiders: 700,     // the Raiders walk to their new zone
  steal: 1300,      // the stolen card flips and changes hands
  buy: 900,         // a radio card goes from the deck to a crew
  card: 1500,       // a played radio card is shown to everyone
  build: 500,
  bonus: 700,
  traded: 800,
  bank: 550,
  discard: 600,
  turn: 700,        // the "Maya's turn" banner gets a beat before the dice
};

// Laying out the city: the player who rolled highest drops face-down zones from the pile
// onto empty spots (one at a time, or "the rest" at random). Each one falls onto its spot
// and flips face up. Once the last one is down, the number tokens go on in a spiral from
// the edge in, then the Raiders drop onto the Dead Zone.
//   n    zones dropped in this move
//   all  every zone on the map, when this move finished the city (0 otherwise)
// Times in ms from the start; `total` includes a short beat at the end.
export function layPlan(n = 1, all = 0) {
  n = Math.max(1, n);
  const dropMs = 300;
  const flipMs = 280;
  const tileGap = n > 1 ? Math.min(95, 1500 / n) : 0;
  const tilesEnd = Math.round(tileGap * (n - 1) + dropMs + flipMs);
  if (!all) return { tileGap, dropMs, flipMs, tilesEnd, total: tilesEnd + 60 };
  const tokenGap = Math.min(58, 1050 / all);
  const tokenMs = 340;
  const raidersMs = 520;
  const tokensAt = tilesEnd + 120;
  const raidersAt = Math.round(tokensAt + tokenGap * (all - 1) + tokenMs - 60);
  const total = raidersAt + raidersMs + 380;
  return { tileGap, dropMs, flipMs, tilesEnd, tokenGap, tokenMs, tokensAt, raidersMs, raidersAt, total };
}

// Milliseconds the screen needs to show one move's events.
export function animMs(ev = []) {
  let ms = 0;
  for (const e of ev || []) {
    switch (e && e.t) {
      case 'board': ms += layPlan(Array.isArray(e.tiles) ? e.tiles.length : 1, e.all || 0).total; break;
      case 'dice': ms += PACE.dice + (e.order ? PACE.orderRoll : 0); break;
      case 'produce': ms += e.gains && e.gains.some((g) => Object.values(g || {}).some((n) => n > 0)) ? PACE.produce : 0; break;
      case 'raid': ms += PACE.seven; break;
      case 'ordertie': ms += PACE.ordertie; break;
      case 'first': ms += e.layout ? PACE.layout : PACE.first; break;
      case 'raiders': ms += PACE.raiders; break;
      case 'steal': ms += PACE.steal; break;
      case 'buy': ms += PACE.buy; break;
      case 'card': ms += PACE.card; break;
      case 'build': ms += PACE.build + (e.got && Object.values(e.got).some((n) => n > 0) ? PACE.setupPay : 0); break;
      case 'bonus': ms += PACE.bonus; break;
      case 'traded': ms += PACE.traded; break;
      case 'bank': ms += PACE.bank; break;
      case 'discard': ms += PACE.discard; break;
      case 'turn': ms += PACE.turn; break;
      default: break;
    }
  }
  return ms;
}
