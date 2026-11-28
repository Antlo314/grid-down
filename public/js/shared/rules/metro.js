// Grid Down: Metro, the first expansion. The whole metro on a bigger map for up
// to 6 crews: same rules, more zones, two Dead Zones, more trading posts, a
// bigger supply and deck. Built on top of the base pack.

import base from './base.js';

const zone = (id, count) => ({ ...base.zones[id], count });

export default {
  ...base,
  id: 'metro',
  name: 'Grid Down: Metro',
  short: 'Metro',
  blurb: 'The whole metro on a bigger map. 3 to 6 crews.',
  players: { min: 3, max: 6 },

  // Every hex within 3 of the center, minus the two outside columns: 29 zones,
  // taller than wide, so it still fits a phone held upright.
  board: { radius: 3, maxQ: 2 },

  zones: {
    fuel: zone('fuel', 6),
    parts: zone('parts', 5),
    water: zone('water', 6),
    food: zone('food', 5),
    power: zone('power', 5),
    dead: zone('dead', 2),
  },

  numbers: [...base.numbers, 2, 3, 4, 5, 6, 8, 9, 10, 11],

  ports: ['any', 'any', 'any', 'any', 'any', 'fuel', 'parts', 'water', 'food', 'power', 'water'],

  cards: {
    ...base.cards,
    guards: { ...base.cards.guards, count: 20 },
    convoy: { ...base.cards.convoy, count: 3 },
    drop: { ...base.cards.drop, count: 3 },
    market: { ...base.cards.market, count: 3 },
  },

  config: { ...base.config, bankEach: 24 },
};
