// The rules packs this build knows about. An expansion = one more file here and
// one registerRules() line. Everything that knows the rules (engine, CPUs,
// server, screens) looks the pack up by the id stored in the game state.

import base from './base.js';
import metro from './metro.js';

const REG = new Map();

// Fills in defaults and works out the lists the engine uses, so a pack only has
// to spell out what it changes.
function normalize(def) {
  const R = { hooks: {}, bot: { weights: {} }, ...def };
  R.res = Object.keys(R.resources);
  R.zones = Object.fromEntries(Object.entries(R.zones).map(([id, z]) => {
    const made = z.makes ? R.resources[z.makes] : null;
    return [id, { ...z, color: z.color || (made && made.color) || '#888', icon: z.icon || (made && made.icon) || 'box' }];
  }));
  // Night Shift's City Generator sits on the middle zone. Never dealt in a normal game
  // (count 0); the Raiders start parked beside it.
  if (!R.zones.gen) R.zones.gen = { name: 'City Generator', makes: null, count: 0, color: '#ffd60a', icon: 'bolt', raiders: true, generator: true, model: 'generator' };
  R.cards = Object.fromEntries(Object.entries(R.cards).map(([id, c]) => [id, { icon: 'radio', ...c }]));
  R.zoneCount = Object.values(R.zones).reduce((a, z) => a + z.count, 0);
  R.numberedCount = Object.values(R.zones).filter((z) => z.makes).reduce((a, z) => a + z.count, 0);
  R.deckSize = Object.values(R.cards).reduce((a, c) => a + c.count, 0);
  return Object.freeze(R);
}

export function registerRules(def) {
  if (!def || !def.id) throw new Error('A rules pack needs an id');
  const R = normalize(def);
  REG.set(R.id, R);
  return R;
}

export function getRules(id) {
  return REG.get(id || 'base') || REG.get('base');
}

export const hasRules = (id) => REG.has(id);

// Packs people can pick (a pack with hidden: true is left off the menus).
export function listRules() {
  return [...REG.values()].filter((r) => !r.hidden);
}

registerRules(base);
registerRules(metro);

// How long a game runs: the points a crew needs to win.
export const LENGTHS = [
  { points: 5, name: 'Quick' },
  { points: 7, name: 'Medium' },
  { points: 10, name: 'Full' },
];
export const cleanLength = (n) => (LENGTHS.some((l) => l.points === Number(n)) ? Number(n) : 10);
export const lengthName = (n) => (LENGTHS.find((l) => l.points === Number(n)) || LENGTHS[2]).name;
