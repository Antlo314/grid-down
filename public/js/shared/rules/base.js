// Grid Down, base game. A rules pack is plain data plus optional hooks; the engine,
// CPU crews, server and screens all read it, so an expansion is a new pack, not a
// rewrite. See README.md, "Adding an expansion", for every field.

export default {
  id: 'base',
  name: 'Grid Down',
  short: 'Base city',
  blurb: 'The original city. 2 to 4 crews.',
  players: { min: 2, max: 4 },
  winPoints: 10,

  // Map shape: every hex within `radius` of the center (19 zones).
  board: { radius: 2 },

  // Resources, in the order they're shown. `icon` names an icon in ui/icons.js.
  resources: {
    fuel: { name: 'Fuel', color: '#ff8a1f', icon: 'fuel' },
    parts: { name: 'Parts', color: '#9fb4cf', icon: 'parts' },
    water: { name: 'Water', color: '#2ec5ff', icon: 'water' },
    food: { name: 'Food', color: '#5be37d', icon: 'food' },
    power: { name: 'Power', color: '#ffd60a', icon: 'power' },
  },

  // Zone tiles: what each makes and how many are on the map. A zone that makes
  // nothing gets no number; `raiders: true` is where the Raiders start.
  zones: {
    fuel: { name: 'Gas Station', makes: 'fuel', count: 4 },
    parts: { name: 'Junkyard', makes: 'parts', count: 3 },
    water: { name: 'Reservoir', makes: 'water', count: 4 },
    food: { name: 'Community Garden', makes: 'food', count: 4 },
    power: { name: 'Substation', makes: 'power', count: 3 },
    dead: { name: 'Dead Zone', makes: null, count: 1, color: '#ff3b3b', icon: 'dead', raiders: true },
  },

  // One number token per zone that makes something (a 7 is a raid).
  numbers: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],

  // Trading posts around the edge: 'any' = 3 for 1, a resource = 2 for 1 on it.
  ports: ['any', 'any', 'any', 'any', 'fuel', 'parts', 'water', 'food', 'power'],

  pieces: {
    route: { name: 'Supply Route', cost: { parts: 1, fuel: 1 }, count: 15 },
    camp: { name: 'Camp', cost: { parts: 1, fuel: 1, water: 1, food: 1 }, count: 5, points: 1, yield: 1 },
    stronghold: { name: 'Stronghold', cost: { food: 2, power: 3 }, count: 4, points: 2, yield: 2 },
  },

  // Radio cards. `effect` says what a card does:
  //   knight (move the Raiders + take a card; counts toward the crew bonus),
  //   roads (n free routes), plenty (take n resources), monopoly (everyone
  //   hands over one resource), point (secret +points). Packs can add their
  //   own effects in hooks.cardEffects.
  cardName: 'Radio Card',
  cardCost: { water: 1, food: 1, power: 1 },
  cards: {
    guards: { name: 'Guards', effect: 'knight', count: 14, icon: 'guards', text: 'Chase the Raiders to a new zone and take a card from someone there. Play 3+ for Toughest Crew.' },
    convoy: { name: 'Convoy', effect: 'roads', n: 2, count: 2, icon: 'convoy', text: 'Build 2 supply routes for free.' },
    drop: { name: 'Supply Drop', effect: 'plenty', n: 2, count: 2, icon: 'drop', text: 'Take any 2 resources from the supply.' },
    market: { name: 'Black Market', effect: 'monopoly', count: 2, icon: 'market', text: 'Name a resource. Every other crew hands you all of theirs.' },
    block: { name: 'Restored Block', effect: 'point', points: 1, count: 5, icon: 'block', text: '+1 point, kept secret until the end.' },
  },

  bonuses: {
    longest: { name: 'Longest Supply Line', min: 5, points: 2 },
    army: { name: 'Toughest Crew', min: 3, points: 2 },
  },

  config: {
    bankEach: 19,        // supply of each resource
    raidLimit: 7,        // holding more than this on a raid: drop half
    bankRate: 4,
    anyPortRate: 3,
    portRate: 2,
    maxOffersPerTurn: 6,
  },

  // How much a CPU likes each resource early on.
  bot: { weights: { fuel: 1.1, parts: 1.1, water: 1, food: 1, power: 0.95 } },

  // Rule changes an expansion can make. All optional; see README.md.
  hooks: {},
};
