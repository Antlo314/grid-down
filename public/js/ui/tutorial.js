// Grid Down walkthrough: the steps, and the practice boards they run on.
//
// The walkthrough plays on a real Practice board (same screens, same engine), but it is
// scripted: each step names a ready-made game state (set-up, ready to roll, mid-turn, a raid...),
// the real piece of screen to point at, and optionally a real sheet to open (Trade, Build, Cards).
// Nothing here changes how a real game plays.

import { createGame, act, topoOf } from '../shared/engine.js';
import { botAction } from '../shared/bot.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

export const TOUR_VIEWER = 'you';

// Builds every state the steps need, from one seed so the board is the same every time.
export function buildTutorial() {
  const seats = [
    { id: TOUR_VIEWER, name: 'You', color: 'blue' },
    { id: 'tour-cpu', name: 'Maya', color: 'red', isBot: true },
  ];
  // The opening roll: you've rolled your die and Maya is about to. Then you rolled highest,
  // so you're laying out the city (a few zones down, the rest still face down).
  let opening = null;
  let layout = null;
  let orderTry = null; // the same game a moment earlier: your die still waiting for you to throw it
  for (let seed = 20260; seed < 20500 && !layout; seed++) {
    const pre = createGame(seats, { rules: 'base', seed });
    const o = act(pre, TOUR_VIEWER, { type: 'ROLL_ORDER' }).state;
    let st = o;
    for (let k = 0; k < 20 && st.phase === 'order'; k++) st = act(st, st.players[st.turn].id, { type: 'ROLL_ORDER' }).state;
    if (st.phase === 'layout' && st.first === 0) { opening = o; layout = st; orderTry = pre; }
  }
  opening.ev = [];
  orderTry.ev = [];
  for (const h of [7, 3, 12, 8, 16, 0, 11]) layout = act(layout, TOUR_VIEWER, { type: 'PLACE_TILE', at: h }).state;
  layout.ev = [];
  const setup = createGame(seats, { rules: 'base', seed: 20260, order: false });
  setup.ev = []; // the walkthrough skips laying out the city

  // Let the CPU logic place both crews' camps and routes to get a finished set-up.
  let s = setup;
  for (let guard = 0; s.phase === 'setup' && guard < 40; guard++) {
    const pid = s.players[s.turn].id;
    const move = botAction(s, pid);
    const r = act(s, pid, move);
    if (!r.ok) throw new Error(`walkthrough set-up failed: ${r.error}`);
    s = r.state;
  }
  const roll = clone(s);
  roll.ev = [];

  // Pick a zone one of your camps touches and pretend its number was just rolled.
  const T = topoOf(roll);
  let hex = -1;
  for (let h = 0; h < roll.tiles.length && hex < 0; h++) {
    const t = roll.tiles[h];
    if (!t.res || !t.num || t.num === 7) continue;
    if (T.hexes[h].v.some((v) => roll.verts[v] && roll.verts[v].p === 0)) hex = h;
  }
  const n = hex >= 0 ? roll.tiles[hex].num : 6;
  const res = hex >= 0 ? roll.tiles[hex].res : 'fuel';
  const a = Math.ceil(n / 2);
  const dice = [a, n - a];
  const flash = roll.tiles.flatMap((t, h) => (t.num === n ? [h] : []));

  const main = clone(roll);
  main.phase = 'main';
  main.dice = dice;
  main.round = 1;
  Object.assign(main.players[0].hand, { fuel: 2, parts: 2, water: 1, food: 4, power: 3 });
  main.players[0].cards = ['guards', 'drop'];
  main.players[1].hand = { fuel: 1, parts: 0, water: 2, food: 1, power: 1 };
  main.log.push({ n: main.seq, text: `You rolled ${n}.` });

  const raiders = clone(main);
  raiders.phase = 'raiders';
  raiders.dice = [3, 4];
  raiders.after = 'main';
  raiders.log.push({ n: raiders.seq, text: 'You rolled 7. RAID!' });

  const discard = clone(main);
  discard.phase = 'discard';
  discard.dice = [3, 4];
  Object.assign(discard.players[0].hand, { fuel: 3, parts: 2, water: 2, food: 3, power: 2 });
  Object.assign(discard.players[1].hand, { fuel: 3, parts: 2, water: 2, food: 3, power: 1 });
  discard.discard = { 0: 6, 1: 5 };
  discard.log.push({ n: discard.seq, text: 'RAID! You drop 6, Maya drops 5.' });

  return { states: { order: opening, orderTry, layout, setup: clone(setup), roll, main, raiders, discard }, flash, n, res };
}

// One entry per step.
//   state   which ready-made game to show
//   target  CSS selector of the real UI to light up (none = a centred card)
//   place   where the card sits so it never covers what it points at: top | bottom | center
//   sheet   a real sheet to open behind the card
//   flash   light up the zones carrying the number that was "rolled"
//   shot    an in-game picture of it, public/assets/tour/<shot>.webp (scripts/tour-shots.js takes them; not shown on the card now)
//   text    may be a function of { n, res } (the number rolled in the example)
//   film    a full-screen video scene instead of the board: public/assets/clips/<name>.mp4, played in turn and looped.
//           Phones are tall and so are the clips, so the whole picture shows. The text sits over the bottom of it.
//   try     the player does it for real on the practice board: { say, state, target, ok() → what to say after }
//           the step moves on by itself once they've done it (Next still skips it)
export const TOUR_STEPS = [
  {
    id: 'goal', shot: 'goal', film: ['blackout', 'crew'], state: 'roll', target: null, place: 'bottom',
    title: 'The goal: 10 points',
    text: () => 'The grid is down, and every crew wants it back. Be the <b>first to 10 points</b> and you win. Camps are worth 1 point, strongholds are worth 2, and two bonuses give 2 more.',
  },
  {
    id: 'board', shot: 'board', state: 'roll', target: '#g-board', place: 'top',
    title: 'The city: zones and numbers',
    text: () => 'The city is laid out fresh every game. Each hex is a <b>zone</b>, and each zone makes something. Gas Stations make Fuel, Junkyards make Parts, Reservoirs make Water, Gardens make Food, and Substations make Power. The number on a zone is the dice roll that makes it pay out, and 6 and 8 come up the most. The red <b>Dead Zone</b> makes nothing, and it\'s where the Raiders start. The small signs around the edge are <b>trading posts</b>.',
  },
  {
    id: 'hand', shot: 'hand', state: 'main', target: '#g-hand', place: 'top',
    title: 'Your resource cards',
    text: () => 'These five cards are everything you build and trade with: Fuel, Parts, Water, Food and Power. Zones hand them out when their number is rolled, so keep an eye on what each build costs.',
  },
  {
    id: 'order', shot: 'order', state: 'order', target: '#g-players', place: 'bottom',
    try: { say: 'Your die is waiting on the board. Press and hold it, shake, and let go.', state: 'orderTry', target: '#g-boardwrap', place: 'top', ok: () => 'Nice throw! That\'s how every roll works.' },
    title: 'Who goes first? Roll one die',
    text: () => 'Every game starts with <b>each crew rolling one die</b>. On your roll, the die waits in the middle of the board. <b>Press and hold</b> it, shake it, and <b>let go</b> to throw it. Every roll in the game works this way. Each roll shows on that crew\'s chip up here, and a tie at the top rolls again.',
  },
  {
    id: 'layout', shot: 'layout', state: 'layout', target: '#g-boardwrap', place: 'bottom',
    title: 'Highest roll lays out the city',
    text: () => 'The zones start <b>face down</b> in a pile. Whoever rolled highest <b>taps an empty spot</b> to drop the next one there, and it flips face up as it lands. <b>Place the rest</b> drops the others at random. When the city is full, the numbers go on, and the same crew places the <b>first camp</b>.',
  },
  {
    id: 'setup-1', shot: 'setup-1', state: 'setup', target: '#g-board', place: 'top',
    try: { say: 'Tap one of the glowing corners to put your first camp down.', target: '#g-boardwrap', place: 'top', ok: () => 'Camp down! In a game, you\'d now add a route touching it.' },
    title: 'Setup: a camp, then a route',
    text: () => 'Every game starts the same way. On your turn, tap a glowing corner for a <b>camp</b>, then a street touching it for a <b>supply route</b>. Camps must sit at least two streets away from any other camp.',
  },
  {
    id: 'setup-2', shot: 'setup-2', state: 'setup', target: '#g-players', place: 'bottom',
    title: 'Setup: twice, in snake order',
    text: () => 'You place <b>two</b> camps. The order snakes back from whoever rolled highest: with two crews it goes 1, 2, 2, 1, and with four it goes 1, 2, 3, 4, 4, 3, 2, 1. Your <b>second camp pays out right away</b>, with one card from each zone around it, so pick spots that touch different resources and good numbers. A banner and a label up here tell you which setup round you\'re in.',
  },
  {
    id: 'roll', shot: 'roll', state: 'roll', target: '#g-actions', place: 'top',
    try: { say: 'Your turn. Press and hold the dice, shake, and let go.', target: '#g-boardwrap', place: 'top', ok: () => 'Nice roll! Now watch what that number does.' },
    title: 'Every turn starts with a roll',
    text: () => 'When it\'s your turn, two dice wait in the middle of the board, just like the opening roll. <b>Press and hold</b>, shake, and <b>let go</b>. You can\'t build or trade until you roll, but you <b>can play a Radio card first</b>, like Guards to chase the Raiders off your zone.',
  },
  {
    id: 'production', shot: 'production', state: 'main', target: '#g-boardwrap', place: 'bottom', flash: true,
    title: 'Production: the number pays',
    text: ({ n }) => `The dice came up <b>${n}</b>. Every zone showing ${n} lights up and pays <b>everyone</b> with a camp on its corner: 1 card per camp, and 2 per stronghold. It pays on <i>every</i> player's roll, not only yours.`,
  },
  {
    id: 'raid', shot: 'raid', film: ['raiders'], state: 'raiders', target: null, place: 'bottom',
    title: 'Roll a 7: the Raiders',
    text: () => 'A 7 pays nobody. Instead, the roller <b>moves the Raiders</b> onto any other zone, and that zone stops paying while they sit there. Then the roller <b>picks one face-down card</b> from a crew with a camp on that zone.',
  },
  {
    id: 'discard', shot: 'discard', state: 'discard', target: '.sheet', place: 'top',
    title: 'Too many cards? Drop half',
    text: () => 'Before the Raiders move, anyone holding <b>8 or more cards</b> has to drop half, rounded down. The status bar shows who has to drop how many, so spend your hand before you risk a 7.',
  },
  {
    id: 'trade', shot: 'trade', state: 'main', sheet: 'trade', target: '.sheet .tabs', place: 'top',
    title: 'Trade',
    text: () => 'Tap <b>Trade</b> after your roll. <b>With the supply</b>, you swap 4 of one card for 1 of anything. A camp on a <b>trading post</b> improves that to 3 for 1, or 2 for 1 for the post\'s own resource. <b>With crews</b>, you make an offer to everyone, and whoever wants it taps Deal.',
  },
  {
    id: 'build', shot: 'build', state: 'main', sheet: 'build', target: '.build-list', place: 'top',
    title: 'Build',
    text: () => 'A <b>Route</b> costs Parts and Fuel. A <b>Camp</b> costs Parts, Fuel, Water and Food, and goes on a spot connected to your routes. A <b>Stronghold</b> costs 2 Food and 3 Power, and upgrades a camp. A <b>Radio card</b> costs Water, Food and Power. If you can\'t build something yet, its button greys out and tells you why.',
  },
  {
    id: 'cards', shot: 'cards', state: 'main', sheet: 'cards', target: '.deck', place: 'top',
    title: 'Radio cards',
    text: () => 'Radio cards give you <b>Guards</b>, to move the Raiders and take a card. <b>Convoy</b> builds 2 free routes. <b>Supply Drop</b> gives you any 2 resources. <b>Black Market</b> makes every other crew hand you all of one resource. And secret <b>Restored Blocks</b> are worth 1 point each. The deck is shuffled, so buying one means <b>picking a card face down</b>. Play one per turn, even before you roll, but never on the turn you buy it.',
  },
  {
    id: 'bonus', shot: 'bonus', film: ['routes'], state: 'main', target: null, place: 'bottom',
    title: 'Two bonuses worth 2 points each',
    text: () => '<b>Longest Supply Line</b> goes to the first crew with 5 or more routes in a row. <b>Toughest Crew</b> goes to the first crew to play 3 Guards. Each one is worth 2 points. Whoever has the most holds the bonus, and a rival can take it by beating them.',
  },
  {
    id: 'end', state: 'main', target: '[data-act="end"]', place: 'top',
    try: { say: 'Tap End turn now.', ok: () => 'That\'s a whole turn. Maya is up next.' },
    title: 'End your turn',
    text: () => 'When you\'re done, tap <b>End turn</b>. If you could still build something, or you have Convoy routes left to place, it asks first. Play passes clockwise, and the first crew to reach 10 points on its own turn wins.',
  },
  {
    id: 'done', film: ['grid-on'], state: 'roll', target: null, place: 'bottom', last: true,
    title: 'You\'re ready',
    text: () => 'That\'s the whole game. You can replay this walkthrough any time with the <b>Walkthrough</b> button on the home screen. Now go get your city\'s lights back on.',
  },
];
