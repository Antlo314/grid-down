// How long the screen spends showing each kind of event: the dice tumbling, cards flying
// out to the crews that earned them, a stolen card changing hands, a card held up for
// everyone. The game server and the in-browser games wait this long (plus a moment to
// "think") before a CPU's next move so people can follow along, and the screen times its
// animations from the same numbers so it never falls behind.

export const PACE = {
  dice: 1250,       // the dice tumble until they land
  produce: 950,     // resource cards fly from the zones to the crews
  seven: 1000,      // the RAID splash before anyone drops cards
  orderRoll: 450,   // an opening roll sits on its crew's chip
  ordertie: 1100,   // "tie, roll again"
  first: 1800,      // "Maya places first"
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

// Laying out a new city in front of everyone, like setting up the board at a table: the
// shuffled zones go down one by one in a spiral from the edge in, then the number tokens
// in the same spiral, then the trading posts, then the Raiders on the Dead Zone.
// Times in ms from the start; `total` includes a short beat at the end.
export function boardPlan(tiles = 19, ports = 9) {
  const n = Math.max(1, tiles);
  const tileGap = Math.min(85, 1700 / n);
  const tileMs = 480;
  const tokenGap = Math.min(58, 1050 / n);
  const tokenMs = 340;
  const portGap = Math.min(55, 480 / Math.max(1, ports));
  const portMs = 340;
  const raidersMs = 520;
  const tokensAt = Math.round(tileGap * (n - 1) + tileMs - 120);
  const portsAt = Math.round(tokensAt + tokenGap * (n - 1) + tokenMs - 100);
  const raidersAt = Math.round(portsAt + portGap * Math.max(0, ports - 1) + portMs - 60);
  const total = raidersAt + raidersMs + 380;
  return { tileGap, tileMs, tokenGap, tokenMs, portGap, portMs, raidersMs, tokensAt, portsAt, raidersAt, total };
}

// Milliseconds the screen needs to show one move's events.
export function animMs(ev = []) {
  let ms = 0;
  for (const e of ev || []) {
    switch (e && e.t) {
      case 'board': ms += boardPlan(e.tiles, e.ports).total; break;
      case 'dice': ms += PACE.dice + (e.order ? PACE.orderRoll : 0); break;
      case 'produce': ms += e.gains && e.gains.some((g) => Object.values(g || {}).some((n) => n > 0)) ? PACE.produce : 0; break;
      case 'raid': ms += PACE.seven; break;
      case 'ordertie': ms += PACE.ordertie; break;
      case 'first': ms += PACE.first; break;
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
