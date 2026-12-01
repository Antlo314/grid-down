// Night Shift: a Grid Down mode. Same board, same building and trading, but one or
// two crews are secretly Looters. Every round ends in a night:
//   dusk  a night event is drawn; everyone still on the grid secretly picks a night move
//         (NIGHT), and may play a Night card with it
//   night the raids, sabotage, guards, patrols and cards play out (resolveNight)
//   dawn  the narrator reads what happened; everyone can say what they saw (TALK)
//   vote  everyone votes to cut someone off the grid, or skips (VOTE)
// By day, crews feed the City Generator (FEED), which stands on the middle zone. Every
// 5 Power you feed draws a Night card. The zones around the generator are in its light:
// a crew whose camps are all in the light is hard to rob unseen.
// Crews win when the generator's meter is full or every Looter is cut off; Looters win
// if the city is still dark after the last night, or once they match the crews in number.
//
// It lives in state.ns. The engine calls in here at a few points (createGame, act,
// END_TURN, actors, viewFor, produce); nothing here imports the engine, so the
// helpers it needs come in as `api` (see api() in engine.js).
// Roles, Night cards and night moves never leave the server: viewFor runs view() to hide them.

export const MODE = 'nightshift';
export const MIN_PLAYERS = 4;
export const NIGHTS = 8;          // most nights a game can have (see nightsFor)
const RAID_TAKE = 2;              // supplies a raid takes
const SABOTAGE = 4;               // Power a sabotage knocks off
const POWER_VALUE = { power: 2 }; // Power cells count double in the generator; the rest count 1
export const CARD_EVERY = 5;      // Power you feed per Night card
export const HAND_MAX = 3;        // Night cards you can hold
const LOOTER_START = { 1: 2, 2: 1 }; // Night cards each Looter starts with, by how many there are (crews start with 1)
const OWNER_SEES = 3;             // a crew in the light sees who robbed them 1 time in this many

export const ROLE_NAMES = { crew: 'Crew', looter: 'Looter', watch: 'Night Watch' };
export const NIGHT_MOVES = {
  guard: 'Guard',
  patrol: 'Patrol',
  rest: 'Rest',
  raid: 'Raid',
  sabotage: 'Sabotage',
};
export const CLAIMS = { caught: 'caught', out: 'went out', home: 'stayed home' };

// Night cards. Crews (and the Night Watch) draw crew cards; Looters draw Looter cards.
// target: the card names another crew when it's played.
export const NIGHT_CARDS = {
  flashlight: { side: 'crew', name: 'Flashlight', icon: 'flashlight', target: true, text: 'Tonight, see where one crew went.' },
  deadbolt: { side: 'crew', name: 'Deadbolt', icon: 'lock', text: 'Tonight, nobody can raid your camp.' },
  radio: { side: 'crew', name: 'Radio Tip', icon: 'radio', text: 'At dawn, the radio names someone who really went out last night.' },
  smoke: { side: 'looter', name: 'Smoke', icon: 'smoke', text: 'Tonight, nobody can see you: not guards, patrols or flashlights.' },
  lightsout: { side: 'looter', name: 'Cut the Lights', icon: 'bolt', text: 'Tonight, patrols and flashlights see nothing.' },
  faketip: { side: 'looter', name: 'Fake Tip', icon: 'radio', target: true, text: 'At dawn, the radio names whoever you pick as seen out last night.' },
};
const SIDE_CARDS = (side) => Object.keys(NIGHT_CARDS).filter((k) => NIGHT_CARDS[k].side === side);

// Night events: one is drawn as each night falls (the first night is always calm).
export const NIGHT_EVENTS = {
  calm: { name: 'Calm night', icon: 'moon', text: 'Nothing unusual tonight.' },
  moon: { name: 'Full moon', icon: 'moon', text: 'Bright out: guards always see who they chase off.' },
  storm: { name: 'Storm', icon: 'storm', text: 'Wind and rain: patrols and flashlights see nothing.' },
  fog: { name: 'Thick fog', icon: 'fog', text: 'Guards still stop raids, but nobody can see who it was.' },
  sirens: { name: 'Sirens', icon: 'siren', text: 'The city is jumpy: raids only take 1 supply.' },
  drop: { name: 'Supply drop', icon: 'drop', text: 'Resting gets you 2 supplies tonight.' },
  surge: { name: 'Power surge', icon: 'bolt', text: 'Tomorrow, everything fed to the generator counts double.' },
};
const EVENT_BAG = ['calm', 'moon', 'storm', 'fog', 'sirens', 'drop', 'surge'];

// How many Looters and Night Watches for a table of n.
export function rolesFor(n) {
  if (n >= 6) return { looters: 2, watch: 1 };
  if (n === 5) return { looters: 1, watch: 0 };
  return { looters: 1, watch: 0 };
}

// Power the city needs, by table size. Tuned with bot games (scripts/test-nightshift.js)
// so neither side wins much more than half the time.
// Nights the crews get, by table size (a 5-crew table has more votes to find the Looter).
export function nightsFor(n) {
  return { 4: 6, 5: 5, 6: 8 }[n] || NIGHTS;
}

export function targetFor(n) {
  return { 4: 52, 5: 66, 6: 32 }[n] || 6 * n;
}

export const isOut = (s, i) => !!(s.ns && s.ns.out[i]);
export const alive = (s) => s.players.map((_, i) => i).filter((i) => !s.ns.out[i]);
export const powerOf = (bundle) => Object.entries(bundle).reduce((a, [r, n]) => a + n * (POWER_VALUE[r] || 1), 0);

export function init(s, api) {
  const n = s.players.length;
  if (n < MIN_PLAYERS) api.no(`Night Shift needs at least ${MIN_PLAYERS} crews`);
  const { looters, watch } = rolesFor(n);
  const seats = [...Array(n).keys()];
  for (let k = n - 1; k > 0; k--) {
    const j = api.randInt(k + 1);
    [seats[k], seats[j]] = [seats[j], seats[k]];
  }
  const roles = Array(n).fill('crew');
  seats.slice(0, looters).forEach((i) => { roles[i] = 'looter'; });
  seats.slice(looters, looters + watch).forEach((i) => { roles[i] = 'watch'; });
  s.ns = {
    roles,
    out: Array(n).fill(false),
    night: 0,
    nights: nightsFor(n),
    power: 0,
    target: targetFor(n),
    fed: Array(n).fill(0),
    cards: s.players.map(() => []), // Night cards in hand (hidden)
    drawn: Array(n).fill(0),        // cards earned by feeding so far
    gen: null,       // the zone the generator stands on
    litVerts: [],    // corners in the generator's light
    event: null,     // tonight's (or last night's) event
    surge: false,    // today, feeding counts double
    choices: {},     // dusk: { [i]: { act, at, card, cardAt } } (hidden)
    ready: [],       // dawn: who is done talking
    votes: {},       // vote: { [i]: j or null } (hidden until everyone has voted)
    notes: s.players.map(() => []), // what each crew saw at night (each sees only their own)
    claims: [],      // what people said at dawn (public): { night, by, about, kind }
    reports: [],     // what the narrator read each dawn (public)
    results: [],     // each vote (public): { night, votes, out, role }
    resumeTurn: 0,   // whose turn it is when the next day starts
    won: null,       // 'crew' or 'looter'
  };
  // everyone starts with a Night card; Looters (outnumbered) start with two
  for (let i = 0; i < n; i++) for (let k = 0; k < (roles[i] === 'looter' ? LOOTER_START[looters] : 1); k++) drawCard(s, i, api, null);
  api.log(`Night Shift: ${looters === 1 ? 'one crew is' : `${looters} crews are`} secretly Looters. Power the city to ${s.ns.target} before night ${s.ns.nights} ends.`);
}

// The middle zone of a board (the one nearest the center).
export function centerHex(T) {
  const cx = T.hexes.reduce((a, h) => a + h.x, 0) / T.hexes.length;
  const cy = T.hexes.reduce((a, h) => a + h.y, 0) / T.hexes.length;
  let best = 0;
  T.hexes.forEach((h, i) => { if (Math.hypot(h.x - cx, h.y - cy) < Math.hypot(T.hexes[best].x - cx, T.hexes[best].y - cy) - 1e-6) best = i; });
  return best;
}

// Put the City Generator on the middle zone, in place of a Dead Zone, and work out
// which corners are in its light (the generator's zone and the ring around it).
export function board(s, R, T) {
  const gen = centerHex(T);
  s.ns.gen = gen;
  const lit = new Set();
  for (const h of [gen, ...T.hexes[gen].adj]) for (const v of T.hexes[h].v) lit.add(v);
  s.ns.litVerts = [...lit].sort((a, b) => a - b);
  if (s.layout) {
    const k = s.layout.pile.findIndex((z) => R.zones[z] && R.zones[z].raiders && !R.zones[z].generator);
    if (k >= 0) s.layout.pile.splice(k, 1);
    s.tiles[gen] = { zone: 'gen', res: null, num: 0 };
    return;
  }
  const d = s.tiles.findIndex((t) => R.zones[t.zone].raiders && !R.zones[t.zone].generator);
  if (d >= 0 && d !== gen) [s.tiles[d], s.tiles[gen]] = [s.tiles[gen], s.tiles[d]];
  s.tiles[gen] = { zone: 'gen', res: null, num: 0 };
}

// A crew is in the light when every camp and stronghold it has stands in the generator's light.
export function inLight(s, j) {
  const lit = new Set(s.ns.litVerts);
  let any = false;
  for (let v = 0; v < s.verts.length; v++) {
    const b = s.verts[v];
    if (!b || b.p !== j) continue;
    if (!lit.has(v)) return false;
    any = true;
  }
  return any;
}

// Where a raid on crew j hits: one of their darkest camps.
function raidSpot(s, j, api) {
  const lit = new Set(s.ns.litVerts);
  const mine = [];
  for (let v = 0; v < s.verts.length; v++) if (s.verts[v] && s.verts[v].p === j) mine.push(v);
  if (!mine.length) return null;
  const dark = mine.filter((v) => !lit.has(v));
  const pool = dark.length ? dark : mine;
  return pool[api.randInt(pool.length)];
}

function drawCard(s, i, api, ev) {
  const ns = s.ns;
  if (ns.cards[i].length >= HAND_MAX) return;
  const list = SIDE_CARDS(ns.roles[i] === 'looter' ? 'looter' : 'crew');
  ns.cards[i].push(list[api.randInt(list.length)]);
  if (ev) ev.push({ t: 'nscard', p: i });
}

// END_TURN in Night Shift: skip anyone cut off; once everyone has had a turn, night falls.
export function nextTurn(s, ev, api) {
  const n = s.players.length;
  let t = s.turn;
  let wrapped = false;
  do {
    t = (t + 1) % n;
    if (t === (s.first || 0)) wrapped = true;
  } while (s.ns.out[t]);
  if (!wrapped) {
    s.turn = t;
    s.phase = 'roll';
    api.log(`${api.name(t)}'s turn.`);
    ev.push({ t: 'turn', p: t });
    return;
  }
  const ns = s.ns;
  s.round++;
  ns.night++;
  ns.resumeTurn = t;
  ns.choices = {};
  ns.surge = false;
  const last = ns.event;
  if (ns.night === 1) ns.event = 'calm';
  else {
    const bag = EVENT_BAG.filter((e) => e !== last);
    ns.event = bag[api.randInt(bag.length)];
  }
  s.phase = 'dusk';
  s.turn = t;
  const E = NIGHT_EVENTS[ns.event];
  api.log(`Night ${ns.night} falls. ${ns.event === 'calm' ? 'Everyone picks a move for tonight.' : `${E.name}: ${E.text}`}`);
  ev.push({ t: 'dusk', night: ns.night, event: ns.event });
}

// Who the game is waiting on in a Night Shift phase (null = not a Night Shift phase).
export function actors(s) {
  if (s.phase === 'dusk') return alive(s).filter((i) => !s.ns.choices[i]);
  if (s.phase === 'dawn') return alive(s).filter((i) => !s.ns.ready.includes(i));
  if (s.phase === 'vote') return alive(s).filter((i) => !Object.prototype.hasOwnProperty.call(s.ns.votes, i));
  return null;
}

const target = (s, api, i, at, { self = true, partner = true } = {}) => {
  if (!Number.isInteger(at) || !s.players[at]) api.no('Pick a crew');
  if (s.ns.out[at]) api.no("They're off the grid");
  if (!self && at === i) api.no('Pick someone else');
  if (!partner && s.ns.roles[at] === 'looter') api.no("That's your partner");
  return at;
};

export const moves = {
  // By day, on your turn: put supplies into the City Generator.
  FEED(s, i, m, ev, api) {
    api.requireTurn(i, 'main');
    if (s.trade) api.no('Finish the trade first');
    const give = {};
    let any = 0;
    for (const r of api.R.res) {
      const n = m.give && m.give[r] !== undefined ? m.give[r] : 0;
      if (!Number.isInteger(n) || n < 0 || n > 30) api.no('Bad amount');
      give[r] = n;
      any += n;
    }
    if (!any) api.no('Pick what to put in');
    if (!api.canPay(s.players[i].hand, give)) api.no("You don't have that");
    api.pay(i, give);
    const ns = s.ns;
    const p = powerOf(give) * (ns.surge ? 2 : 1);
    ns.power += p;
    ns.fed[i] += p;
    api.log(`${api.name(i)} fed the generator: +${p} Power${ns.surge ? ' (surge!)' : ''} (${Math.min(ns.power, ns.target)}/${ns.target}).`);
    ev.push({ t: 'feed', p: i, n: p, power: ns.power });
    s.turnActs++;
    // Every CARD_EVERY Power fed earns a Night card.
    while (ns.drawn[i] < Math.floor(ns.fed[i] / CARD_EVERY)) {
      ns.drawn[i]++;
      drawCard(s, i, api, ev);
    }
    if (ns.power >= ns.target) win(s, 'crew', ev, api, 'The generator roars to life. The lights come back on all over the city!');
  },

  // Dusk: your move for tonight. act: guard (at: a crew, or 'gen' for the generator),
  // patrol (at: a crew), rest, and for Looters raid (at: a crew) or sabotage.
  // card (optional): a Night card from your hand; cardAt: the crew it names, if it names one.
  NIGHT(s, i, m, ev, api) {
    if (s.phase !== 'dusk') api.no('Not right now');
    if (s.ns.choices[i]) api.no('You already picked');
    const role = s.ns.roles[i];
    const act = m.act;
    let at = null;
    if (act === 'guard') at = m.at === 'gen' ? 'gen' : target(s, api, i, m.at);
    else if (act === 'patrol') at = target(s, api, i, m.at, { self: false });
    else if (act === 'raid') {
      if (role !== 'looter') api.no('Only Looters raid');
      at = target(s, api, i, m.at, { self: false, partner: false });
    } else if (act === 'sabotage') {
      if (role !== 'looter') api.no('Only Looters sabotage');
    } else if (act !== 'rest') api.no('Pick a move');
    let card = null;
    let cardAt = null;
    if (m.card) {
      const k = s.ns.cards[i].indexOf(m.card);
      if (k < 0 || !NIGHT_CARDS[m.card]) api.no("You don't have that card");
      if (NIGHT_CARDS[m.card].target) cardAt = target(s, api, i, m.cardAt, { self: false });
      card = m.card;
      s.ns.cards[i].splice(k, 1);
    }
    s.ns.choices[i] = { act, at, card, cardAt };
    ev.push({ t: 'picked', p: i });
    if (!actors(s).length) resolveNight(s, ev, api);
  },

  // Dawn: say what you saw (optional), then you're done talking.
  // claim: { about: a crew, kind: caught | out | home }
  TALK(s, i, m, ev, api) {
    if (s.phase !== 'dawn') api.no('Not right now');
    if (s.ns.ready.includes(i)) api.no('You already spoke');
    if (m.about !== undefined && m.about !== null) {
      const about = target(s, api, i, m.about, { self: true });
      if (!Object.prototype.hasOwnProperty.call(CLAIMS, m.kind)) api.no('Say what you saw');
      s.ns.claims.push({ night: s.ns.night, by: i, about, kind: m.kind });
      api.log(`${api.name(i)}: "${about === i ? 'I' : api.name(about)} ${claimText(m.kind, about === i)}."`);
      ev.push({ t: 'claim', p: i, about, kind: m.kind });
    }
    s.ns.ready.push(i);
    if (!actors(s).length) {
      s.phase = 'vote';
      s.ns.votes = {};
      api.log('Time to vote. Cut someone off the grid, or skip.');
      ev.push({ t: 'voting', night: s.ns.night });
    }
  },

  // Vote: at = a crew to cut off, or null to skip.
  VOTE(s, i, m, ev, api) {
    if (s.phase !== 'vote') api.no('Not right now');
    if (Object.prototype.hasOwnProperty.call(s.ns.votes, i)) api.no('You already voted');
    const at = m.at === null || m.at === undefined ? null : target(s, api, i, m.at, { self: false });
    s.ns.votes[i] = at;
    ev.push({ t: 'voted', p: i });
    if (!actors(s).length) resolveVote(s, ev, api);
  },
};

export function claimText(kind, self) {
  if (kind === 'caught') return self ? 'caught someone' : 'got caught raiding';
  if (kind === 'out') return 'went out last night';
  return 'stayed home last night';
}

function resolveNight(s, ev, api) {
  const ns = s.ns;
  const C = ns.choices;
  const E = ns.event;
  const who = alive(s);
  const isLooter = (i) => ns.roles[i] === 'looter';
  const cutLights = who.some((i) => C[i].card === 'lightsout');
  const dark = cutLights || E === 'storm'; // patrols, flashlights and the Night Watch see nothing
  // where everyone was: 'home', 'gen', or a crew's index (their camp)
  const where = {};
  for (const i of who) {
    const c = C[i];
    where[i] = c.act === 'rest' ? 'home' : c.act === 'sabotage' ? 'gen' : c.at;
  }
  const guards = (spot) => who.filter((g) => C[g].act === 'guard' && C[g].at === spot && !isLooter(g));
  const note = (i, n) => ns.notes[i].push({ night: ns.night, ...n });
  // Does a guard get a look at who they chased off? 1 in 3 in the dark, 2 in 3 in the light.
  const guardSees = (raider, lit) => C[raider].card !== 'smoke' && E !== 'fog' && (E === 'moon' || api.randInt(3) < (lit ? 2 : 1));
  const report = { night: ns.night, event: E, raids: [], sabotage: null, rested: 0, tips: [], dark: cutLights };
  for (const i of who) note(i, { kind: 'did', act: C[i].act, at: C[i].at, card: C[i].card || null, cardAt: C[i].cardAt ?? null });

  for (const i of who) {
    const c = C[i];
    if (c.act === 'raid') {
      const lit = inLight(s, c.at);
      const spot = raidSpot(s, c.at, api);
      if (C[c.at] && C[c.at].card === 'deadbolt') {
        note(i, { kind: 'locked', about: c.at });
        report.raids.push({ at: c.at, locked: true, spot });
        continue;
      }
      const g = guards(c.at);
      if (g.length) {
        const saw = guardSees(i, lit);
        g.forEach((k) => note(k, saw ? { kind: 'caught', about: i, at: c.at } : { kind: 'chased', at: c.at }));
        report.raids.push({ at: c.at, blocked: true, spot });
        continue;
      }
      let took = 0;
      const take = E === 'sirens' ? 1 : RAID_TAKE;
      for (let k = 0; k < take; k++) {
        const pool = [];
        for (const [r, n] of Object.entries(s.players[c.at].hand)) for (let x = 0; x < n; x++) pool.push(r);
        if (!pool.length) break;
        const r = pool[api.randInt(pool.length)];
        s.players[c.at].hand[r]--;
        s.players[i].hand[r]++;
        took++;
      }
      // A crew in the light sees who robbed them half the time (always under a full moon).
      if (lit && c.card !== 'smoke' && E !== 'fog' && (E === 'moon' || api.randInt(OWNER_SEES) === 0)) note(c.at, { kind: 'caught', about: i, at: c.at, light: true });
      note(i, { kind: 'took', about: c.at, n: took });
      report.raids.push({ at: c.at, n: took, spot, lit });
      if (took) drawCard(s, i, api, null); // a good haul: the Looter finds something useful
    } else if (c.act === 'sabotage') {
      const g = guards('gen');
      if (g.length) {
        const saw = guardSees(i, true); // the generator is always in its own light
        g.forEach((k) => note(k, saw ? { kind: 'caught', about: i, at: 'gen' } : { kind: 'chased', at: 'gen' }));
        report.sabotage = { blocked: true };
      } else {
        const lost = Math.min(SABOTAGE, ns.power);
        ns.power -= lost;
        report.sabotage = { n: lost };
      }
    } else if (c.act === 'rest') {
      report.rested++;
      for (let k = 0; k < (E === 'drop' ? 2 : 1); k++) {
        const have = api.R.res.filter((r) => s.bank[r] > 0);
        if (have.length) api.gain(i, have[api.randInt(have.length)], 1);
      }
    }
  }
  // Patrols and flashlights: who they kept an eye on stayed home or went out (the Night
  // Watch and a flashlight also see where). Nothing, if the lights are out.
  const look = (i, about, sharp) => {
    if (dark || C[about].card === 'smoke') return note(i, { kind: 'dark', about });
    const went = where[about];
    if (sharp) note(i, { kind: went === 'home' ? 'home' : 'went', about, at: went });
    else note(i, { kind: went === 'home' ? 'home' : 'out', about });
  };
  for (const i of who) {
    const c = C[i];
    if (c.act === 'patrol') look(i, c.at, ns.roles[i] === 'watch');
    if (c.card === 'flashlight') look(i, c.cardAt, true);
  }
  // The radio: true tips (someone who went out) and fake ones read the same way.
  for (const i of who) {
    const c = C[i];
    if (c.card === 'radio') {
      const outs = who.filter((j) => j !== i && C[j].act !== 'rest');
      report.tips.push(outs.length ? outs[api.randInt(outs.length)] : null);
    } else if (c.card === 'faketip') report.tips.push(c.cardAt);
  }
  for (let k = report.tips.length - 1; k > 0; k--) {
    const j = api.randInt(k + 1);
    [report.tips[k], report.tips[j]] = [report.tips[j], report.tips[k]];
  }
  ns.reports.push(report);
  ns.choices = {};
  ns.ready = [];
  s.phase = 'dawn';
  for (const line of reportLines(s, report, api.name)) api.log(line);
  ev.push({ t: 'dawn', ...report, power: ns.power });
}

// The narrator's dawn report, as lines of text.
export function reportLines(s, rep, name) {
  const out = [`Dawn, after night ${rep.night}.`];
  if (rep.dark) out.push('Someone cut the lights last night. Nobody could see a thing.');
  for (const r of rep.raids) {
    if (r.locked) out.push(`Someone tried to break into ${name(r.at)}'s camp, but the deadbolt held.`);
    else if (r.blocked) out.push(`Someone tried to raid ${name(r.at)}'s camp, but a guard ran them off.`);
    else if (r.n) out.push(`${name(r.at)}'s camp was raided: ${r.n} ${r.n === 1 ? 'supply' : 'supplies'} gone.`);
    else out.push(`Someone broke into ${name(r.at)}'s camp and found nothing.`);
  }
  if (rep.sabotage && rep.sabotage.blocked) out.push('Someone went for the generator, but a guard chased them off.');
  else if (rep.sabotage) out.push(`The generator was sabotaged: ${rep.sabotage.n} Power lost.`);
  if (!rep.raids.length && !rep.sabotage) out.push('A quiet night. Nothing was taken.');
  for (const t of rep.tips || []) out.push(t === null ? 'Radio tip: everyone stayed in last night.' : `Radio tip: ${name(t)} was seen out last night.`);
  return out;
}

function resolveVote(s, ev, api) {
  const ns = s.ns;
  const count = {};
  let skips = 0;
  for (const at of Object.values(ns.votes)) {
    if (at === null) skips++;
    else count[at] = (count[at] || 0) + 1;
  }
  const top = Math.max(0, ...Object.values(count));
  const leaders = Object.keys(count).filter((j) => count[j] === top).map(Number);
  const cut = top > skips && leaders.length === 1 ? leaders[0] : null;
  const result = { night: ns.night, votes: { ...ns.votes }, out: cut, role: null };
  if (cut !== null) {
    ns.out[cut] = true;
    result.role = ns.roles[cut];
    // Their supplies and Night cards go back to the city.
    const h = s.players[cut].hand;
    for (const r of Object.keys(h)) { s.bank[r] += h[r]; h[r] = 0; }
    ns.cards[cut] = [];
    api.log(`${api.name(cut)} is cut off the grid. They were ${result.role === 'looter' ? 'a Looter!' : `${result.role === 'watch' ? 'the Night Watch' : 'a crew'}.`}`);
  } else {
    api.log(top && leaders.length > 1 ? 'A tie. Nobody is cut off.' : 'Nobody is cut off.');
  }
  ns.results.push(result);
  ns.votes = {};
  ev.push({ t: 'cutoff', ...result });

  const looters = alive(s).filter((i) => ns.roles[i] === 'looter').length;
  const crews = alive(s).length - looters;
  if (!looters) return win(s, 'crew', ev, api, 'Every Looter is off the grid. The crews take the city back!');
  if (looters >= crews) return win(s, 'looter', ev, api, 'The Looters run the streets now. The city stays dark.');
  if (ns.night >= ns.nights) return win(s, 'looter', ev, api, `Night ${ns.nights} is over and the generator never came on. The Looters win.`);

  // A new day: whoever was up next, or the next crew still on the grid.
  ns.surge = ns.event === 'surge';
  let t = ns.resumeTurn;
  while (ns.out[t]) t = (t + 1) % s.players.length;
  s.turn = t;
  s.phase = 'roll';
  api.log(`Day ${ns.night + 1}. ${api.name(t)}'s turn.${ns.surge ? ' Power surge: feeding counts double today.' : ''}`);
  ev.push({ t: 'turn', p: t });
}

function win(s, team, ev, api, line) {
  const ns = s.ns;
  ns.won = team;
  s.status = 'over';
  s.trade = null;
  const side = s.players.map((_, i) => i).filter((i) => (ns.roles[i] === 'looter') === (team === 'looter'));
  // s.winner is one crew (the screens and records expect one): the side's biggest feeder
  // still on the grid. ns.won says which side won; winners() lists everyone on it.
  side.sort((a, b) => (ns.out[a] - ns.out[b]) || (ns.fed[b] - ns.fed[a]) || (total(s.players[b].hand) - total(s.players[a].hand)));
  s.winner = side[0];
  api.log(line);
  ev.push({ t: 'nswin', team, winners: side });
}

const total = (h) => Object.values(h || {}).reduce((a, n) => a + (n || 0), 0);

export const winners = (s) => (s.ns && s.ns.won
  ? s.players.map((_, i) => i).filter((i) => (s.ns.roles[i] === 'looter') === (s.ns.won === 'looter'))
  : []);

// Turn the base game's other bits off for crews who are cut off.
export function afterAction(s) {
  if (s.trade) {
    for (const j of s.players.keys()) if (s.ns.out[j] && j !== s.trade.from && !s.trade.declined.includes(j)) s.trade.declined.push(j);
    if (s.trade.declined.length >= s.players.length - 1) s.trade = null;
  }
}

// What one player may see of state.ns.
export function view(s, v, me) {
  const ns = s.ns;
  const open = s.status !== 'playing';
  const mine = me >= 0 ? ns.roles[me] : null;
  v.ns = {
    ...ns,
    roles: ns.roles.map((r, j) => (open || j === me || ns.out[j] || (mine === 'looter' && r === 'looter') ? r : null)),
    choices: undefined,
    picked: alive(s).filter((i) => !!ns.choices[i]),
    mine: me >= 0 && ns.choices[me] ? ns.choices[me] : null,
    votes: undefined,
    voted: Object.keys(ns.votes).map(Number),
    myVote: me >= 0 && Object.prototype.hasOwnProperty.call(ns.votes, me) ? ns.votes[me] : undefined,
    notes: open ? ns.notes : ns.notes.map((n, j) => (j === me ? n : [])),
    cards: ns.cards.map((c, j) => (open || j === me ? c.slice() : null)),
    cardCount: ns.cards.map((c) => c.length),
  };
  delete v.ns.choices;
  delete v.ns.votes;
}
