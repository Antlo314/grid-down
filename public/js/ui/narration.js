// The narrator's script: what he reads out in the walkthrough and on the How to play sheet.
// Every line is built from the same text the screen shows, so the voice and the words match.
// scripts/eleven/generate.mjs records these lines (it re-records a line when its text changes),
// scripts/eleven/import.mjs puts them in public/assets/audio/walk and public/assets/audio/rules.

import { TOUR_STEPS } from './tutorial.js';
import { LENGTHS } from '../shared/rules/index.js';

// HTML to plain spoken text.
export function spoken(html) {
  return String(html)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/(\d)\+/g, '$1 or more')
    .replace(/\+(\d)/g, 'plus $1')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- walkthrough --------------------------------------------------------------------------------
// The numbers the example roll can land on (it's whichever number one of your camps touches).
export const ROLLS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

// The clip for a step: production is recorded once per number, since the card says the number.
export const walkName = (step, data) => (step.id === 'production' ? `production-${(data && data.n) || 6}` : step.id);
export const walkOkName = (step) => `${step.id}-ok`;

// A step's line: the card's text, then its "Try it" line when it has one.
function walkText(step, data) {
  const text = typeof step.text === 'function' ? step.text(data) : step.text;
  return spoken([text, step.try ? step.try.say : ''].filter(Boolean).join(' '));
}

// Every walkthrough line: [file under assets/audio, text].
export function walkLines() {
  const out = [];
  for (const step of TOUR_STEPS) {
    if (step.id === 'production') ROLLS.forEach((n) => out.push([`walk/${walkName(step, { n })}`, walkText(step, { n })]));
    else out.push([`walk/${step.id}`, walkText(step, {})]);
    if (step.try && step.try.ok) out.push([`walk/${walkOkName(step)}`, spoken(step.try.ok())]);
  }
  return out;
}

// ---- How to play ----------------------------------------------------------------------------------
const lower = (x) => String(x).toLowerCase();
const plural = (n, word) => (n === 1 ? word : `${word}s`);
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${xs.length > 2 ? ',' : ''} and ${xs[xs.length - 1]}`);
const costWords = (R, cost) => list(R.res.filter((r) => cost[r]).map((r) => `${cost[r]} ${R.resources[r].name}`));

// The sheet's sections, in order. `text` is the spoken version of what that section shows.
// Lines that depend on the rules pack or the game length get their own file.
export function rulesSections(R, winPoints = R.winPoints) {
  const P = R.pieces;
  const camp = lower(P.camp.name);
  const knight = Object.values(R.cards).find((c) => c.effect === 'knight');
  const zones = Object.values(R.zones).filter((z) => z.count);
  const makers = zones.filter((z) => z.makes).map((z) => `${z.count} ${plural(z.count, z.name)}, which make ${R.resources[z.makes].name}`);
  const dead = zones.filter((z) => !z.makes).map((z) => (z.count === 1
    ? `The ${z.name} makes nothing.${z.raiders ? ' The Raiders start there.' : ''}`
    : `${z.count} ${plural(z.count, z.name)} make nothing.${z.raiders ? ' The Raiders start on one of them.' : ''}`));
  const cards = Object.values(R.cards).map((c) => `${c.name}: ${c.text}${c.count ? ` There ${c.count === 1 ? 'is 1' : `are ${c.count}`} in the deck.` : ''}`);
  return [
    { id: 'lead', file: `rules/${R.id}-lead-${winPoints}`,
      text: `${R.name}. A solar storm took out the power across the city. Crews race to rebuild. The first crew to ${winPoints} points gets the grid back on and runs the city. ${R.blurb}` },
    { id: 'city', file: `rules/${R.id}-city`,
      text: `The city. Every game, the zones, their numbers and the trading posts are shuffled and laid out in front of everyone. There are ${list(makers)}. ${dead.join(' ')}` },
    { id: 'turn', file: 'rules/turn',
      text: `Your turn. One: roll. Every zone with that number pays the crews around it: ${P.camp.yield} card per ${camp}, and ${P.stronghold.yield} per ${lower(P.stronghold.name)}. You can play a ${lower(R.cardName)} before you roll. Two: trade. Make deals with other crews, or trade with the supply at ${R.config.bankRate} for 1. Trading posts on the edge of the map get you ${R.config.anyPortRate} for 1, or ${R.config.portRate} for 1 on one resource. Three: build. Spend your cards, then end your turn.` },
    { id: 'costs', file: 'rules/costs',
      text: `What things cost. A ${P.route.name} costs ${costWords(R, P.route.cost)}. A ${P.camp.name} costs ${costWords(R, P.camp.cost)}, and is worth ${P.camp.points} ${plural(P.camp.points, 'point')}. A ${P.stronghold.name} costs ${costWords(R, P.stronghold.cost)}. It's worth ${P.stronghold.points} points, and upgrades a ${camp}. A ${R.cardName} costs ${costWords(R, R.cardCost)}, and draws a card.` },
    { id: 'building', file: 'rules/building',
      text: `Building. ${P.route.name}s run along the streets, and have to connect to your ${camp}s or routes. ${P.camp.name}s go on intersections your routes touch, at least 2 streets away from any other ${camp}. To start, every crew rolls one die. The highest roll places first, and a tie rolls again. Then everyone places 2 ${camp}s, each with a route, going around and back, so the first crew places last in round two. Your second ${camp} pays out right away, and the first crew takes the first turn.` },
    { id: 'raids', file: 'rules/raids',
      text: `Raids. Roll a 7 and it's a raid. Anyone holding ${R.config.raidLimit + 1} or more cards drops half. Then you move the Raiders onto a zone. It stops paying out, and you pick one face-down card from a crew there.` },
    { id: 'cards', file: `rules/${R.id}-cards`,
      text: spoken(`${R.cardName}s. ${cards.join(' ')} The deck is shuffled at the start, and buying a card means picking one face down. You can play one card per turn, even before you roll, but not on the turn you got it.`) },
    { id: 'bonuses', file: 'rules/bonuses',
      text: `Bonuses. ${R.bonuses.longest.name} is worth ${R.bonuses.longest.points} points. It goes to the first crew with ${R.bonuses.longest.min} or more routes in a row, and someone with a longer line takes it. ${R.bonuses.army.name} is worth ${R.bonuses.army.points} points. It goes to the first crew to play ${R.bonuses.army.min} ${knight ? knight.name : 'knight'} cards, and someone who plays more takes it.` },
  ];
}

// Every How to play line for these rules packs, for every game length. Lines shared by packs come once.
export function rulesLines(packs) {
  const seen = new Map();
  for (const R of packs) {
    for (const { points } of LENGTHS) {
      for (const sec of rulesSections(R, points)) if (!seen.has(sec.file)) seen.set(sec.file, sec.text);
    }
  }
  return [...seen.entries()];
}
