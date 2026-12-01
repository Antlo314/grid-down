// Night Shift's sound: the narrator and sounds at each turn of the night, and the beds
// under it (the night's ambience, the generator's hum, louder as it fills, and a heartbeat
// during the vote). main.js calls nsAudio(v, { narrate }) with every new screen; it works
// out what changed since last time and plays that once.
// The lines are recorded by scripts/eleven/generate.mjs (NS_LINES) into assets/audio/ns/.

import { sfx, speak, setLoop, stopLoops } from './sound.js';

// Every narrator line (assets/audio/ns/<name>.mp3).
export const NS_VOICE = [
  'night-falls', 'ev-moon', 'ev-storm', 'ev-fog', 'ev-sirens', 'ev-drop', 'ev-surge',
  'dawn-quiet', 'dawn-hit', 'dawn-sabotage', 'vote', 'cut-looter', 'cut-crew', 'cut-none',
  'win-crew', 'win-looter', 'role-looter', 'role-crew',
];

let last = null; // { id, phase, night, results, cards, status }

const say = (narrate, name) => { if (narrate) return speak('ns', name); return Promise.resolve(0); };
const after = (ms, fn) => setTimeout(fn, ms);

export function nsAudio(v, { narrate = true, gameId = '' } = {}) {
  if (!v || !v.mode || !v.ns) {
    if (last) { stopLoops(1.2); last = null; }
    return;
  }
  const ns = v.ns;
  const me = v.me;
  const now = {
    id: gameId,
    phase: v.phase,
    night: ns.night,
    results: ns.results.length,
    cards: me >= 0 && ns.cards && ns.cards[me] ? ns.cards[me].length : 0,
    status: v.status,
    power: ns.power,
  };
  const was = last && last.id === now.id ? last : null;
  last = now;

  // the beds: night ambience and the generator's hum at night, a heartbeat during the vote
  const fill = Math.max(0, Math.min(1, ns.power / ns.target));
  const playing = v.status === 'playing';
  setLoop('ns', 'night_ambience', playing && v.phase === 'dusk' ? 0.55 : playing && v.phase === 'dawn' ? 0.25 : 0);
  setLoop('ns', 'generator_hum', playing && ['dusk', 'dawn', 'vote'].includes(v.phase) ? 0.12 + 0.35 * fill : 0);
  setLoop('ns', 'heartbeat', playing && v.phase === 'vote' && !ns.voted.includes(me) ? 0.6 : 0, 0.8);

  if (!was) {
    // a game just opened on this screen: tell this player their role (only they hear it)
    if (playing && me >= 0 && ns.roles[me] && ns.night === 0 && ['order', 'layout', 'setup'].includes(v.phase)) {
      after(900, () => say(narrate, ns.roles[me] === 'looter' ? 'role-looter' : 'role-crew'));
    }
    return;
  }

  // a Night card in hand (feeding earns them)
  if (now.cards > was.cards && v.phase !== 'dusk') sfx.nightCard();

  // night falls
  if (v.phase === 'dusk' && (was.phase !== 'dusk' || was.night !== ns.night)) {
    sfx.nightFall();
    after(700, () => say(narrate, ns.event && ns.event !== 'calm' ? `ev-${ns.event}` : 'night-falls'));
  }

  // dawn: what happened, with a smash for a raid that got in and sparks for sabotage
  if (v.phase === 'dawn' && was.phase === 'dusk') {
    const rep = ns.reports[ns.reports.length - 1] || { raids: [], tips: [] };
    const hit = rep.raids.some((r) => !r.blocked && !r.locked);
    const sab = rep.sabotage && !rep.sabotage.blocked;
    sfx.dawn();
    if (hit) after(500, () => sfx.glass());
    if (sab) after(hit ? 1500 : 500, () => sfx.sparks());
    if (rep.tips && rep.tips.length) after(2300, () => sfx.radioTip());
    after(1100, () => say(narrate, sab ? 'dawn-sabotage' : hit ? 'dawn-hit' : 'dawn-quiet'));
  }

  // the vote
  if (v.phase === 'vote' && was.phase !== 'vote') say(narrate, 'vote');

  // the vote is in: someone cut off (or nobody)
  if (now.results > was.results) {
    const r = ns.results[ns.results.length - 1];
    if (r.out !== null) sfx.cutoff();
    if (v.status === 'playing') after(500, () => say(narrate, r.out === null ? 'cut-none' : r.role === 'looter' ? 'cut-looter' : 'cut-crew'));
  }

  // the end
  if (v.status !== 'playing' && was.status === 'playing' && ns.won) {
    stopLoops(1.5);
    after(1400, () => say(narrate, ns.won === 'crew' ? 'win-crew' : 'win-looter'));
  }

}

export function nsAudioStop() {
  last = null;
  stopLoops(0.8);
}
