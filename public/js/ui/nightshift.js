// Night Shift screens: the strip (role, generator, night count), the night, dawn and
// vote panels, feeding the generator, the role card and the results. Plain HTML
// builders; main.js keeps the drafts (what you've tapped so far) and sends the moves.
// Rules: shared/nightshift.js.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { colorHex } from '../shared/board.js';
import { ROLE_NAMES, reportLines, claimText } from '../shared/nightshift.js';

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const nm = (v, j) => esc((v.players[j] && v.players[j].name) || '');
const live = (v) => v.players.map((_, j) => j).filter((j) => !v.ns.out[j]);
export const nsOn = (v) => !!(v && v.mode && v.ns);
export const nsPhase = (v) => nsOn(v) && ['dusk', 'dawn', 'vote'].includes(v.phase);
export const nsOutMe = (v) => nsOn(v) && v.me >= 0 && !!v.ns.out[v.me];
const myRole = (v) => (v.me >= 0 ? v.ns.roles[v.me] : null);
const partners = (v) => v.ns.roles.map((r, j) => (r === 'looter' && j !== v.me ? j : -1)).filter((j) => j >= 0);

// How dark the board is: full night while everyone picks, lighter at dawn and the vote.
export const nightLevel = (v) => (!nsOn(v) || v.status !== 'playing' ? 0 : { dusk: 1, dawn: 0.55, vote: 0.35 }[v.phase] || 0);

// Does the game wait on me in this phase?
export function nsWaitingOnMe(v) {
  if (!nsPhase(v) || v.me < 0 || v.ns.out[v.me] || v.status !== 'playing') return false;
  if (v.phase === 'dusk') return !v.ns.picked.includes(v.me);
  if (v.phase === 'dawn') return !v.ns.ready.includes(v.me);
  return !v.ns.voted.includes(v.me);
}

const ROLE_BLURB = {
  crew: 'Rebuild the city and feed the generator. Find the Looters before the last night.',
  watch: 'You\'re a crew with sharp eyes: when you patrol someone, you see where they went.',
  looter: 'Raid camps and sabotage the generator at night. Blend in by day. Keep the city dark.',
};

// ------------------------------------------------------------------ the strip

export function nsStrip(v) {
  if (!nsOn(v)) return '';
  const ns = v.ns;
  const role = myRole(v);
  const pct = Math.min(100, Math.round((100 * ns.power) / ns.target));
  const nightNow = ['dusk', 'dawn', 'vote'].includes(v.phase) ? ns.night : ns.night + 1; // a game that ended at a vote stays on that night
  const roleBtn = role
    ? `<button class="ns-role r-${role}" data-act="ns-role">${icon(role === 'looter' ? 'dead' : 'shield')}<span>${v.me >= 0 && ns.out[v.me] ? 'Off the grid' : `You: <b>${ROLE_NAMES[role]}</b>`}</span></button>`
    : `<span class="ns-role">${icon('zoom')}<span>Watching</span></span>`;
  return `${roleBtn}
    <div class="ns-gen" title="City Generator"><span class="ns-gen-l">${icon('bolt')}<b>${Math.min(ns.power, ns.target)}</b>/${ns.target}</span><i class="ns-bar"><i style="width:${pct}%"></i></i></div>
    <span class="ns-night${v.phase === 'dusk' ? ' dark' : ''}" title="Nights">${moon()}<span>${v.phase === 'dusk' ? 'Night' : v.phase === 'dawn' || v.phase === 'vote' ? 'Dawn' : 'Day'} <b>${Math.min(nightNow, ns.nights)}</b>/${ns.nights}</span></span>`;
}

const moon = () => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor"/></svg>';

// ------------------------------------------------------------------ status line + action bar

export function nsStatus(v) {
  if (!nsOn(v) || v.status !== 'playing') return null;
  const ns = v.ns;
  const n = live(v).length;
  if (v.phase === 'dusk') return { head: `NIGHT ${ns.night}`, sub: `Everyone picks a move in secret · ${ns.picked.length} of ${n} ready` };
  if (v.phase === 'dawn') return { head: 'DAWN', sub: `Say what you saw · ${ns.ready.length} of ${n} done` };
  if (v.phase === 'vote') return { head: 'VOTE', sub: `Cut someone off the grid, or skip · ${ns.voted.length} of ${n} voted` };
  return null;
}

export function nsActions(v) {
  if (!nsOn(v) || v.status !== 'playing' || v.me < 0) return null;
  const prompt = (t) => `<div class="act-prompt ns-wait">${t}</div>`;
  if (v.ns.out[v.me]) return `${prompt(`${icon('ban')}<span>You're off the grid. Watch how it ends.</span>`)}<button class="btn act" data-act="ns-role">${icon('info')}<span>Notes</span></button>`;
  if (!nsPhase(v)) return null;
  const left = live(v).filter((j) => (v.phase === 'dusk' ? !v.ns.picked.includes(j) : v.phase === 'dawn' ? !v.ns.ready.includes(j) : !v.ns.voted.includes(j))).length;
  if (nsWaitingOnMe(v)) {
    const label = v.phase === 'dusk' ? 'Pick tonight\'s move' : v.phase === 'dawn' ? 'What happened · speak up' : 'Vote';
    return `<button class="btn primary wide ns-go" data-act="ns-open">${v.phase === 'dusk' ? moon() : icon(v.phase === 'dawn' ? 'chat' : 'ban')} ${label}</button>`;
  }
  return `${prompt(`<span class="pulse"></span><span>Waiting on ${left} more…</span>`)}<button class="btn act" data-act="ns-open">${icon('info')}<span>${v.phase === 'dusk' ? 'My move' : v.phase === 'dawn' ? 'Report' : 'Votes'}</span></button>`;
}

// The Feed button for the day's action bar.
export const feedBtn = () => `<button class="btn act ns-feed" data-act="ns-feed">${icon('bolt')}<span>Feed</span></button>`;

// ------------------------------------------------------------------ what you saw

export function noteText(v, n) {
  const who = (j) => (j === v.me ? 'yourself' : nm(v, j));
  const place = (at) => (at === 'gen' ? 'the generator' : at === v.me ? 'your camp' : `${nm(v, at)}'s camp`);
  switch (n.kind) {
    case 'did':
      if (n.act === 'rest') return 'You stayed home and rested.';
      if (n.act === 'guard') return `You guarded ${place(n.at)}.`;
      if (n.act === 'patrol') return `You kept an eye on ${who(n.at)}.`;
      if (n.act === 'raid') return `You raided ${place(n.at)}.`;
      return 'You went for the generator.';
    case 'caught': return `<b>You caught ${who(n.about)}</b> trying to hit ${place(n.at)} and ran them off!`;
    case 'chased': return `You ran someone off at ${place(n.at)}, but it was too dark to see who.`;
    case 'took': return n.n ? `You got away with ${n.n} ${n.n === 1 ? 'supply' : 'supplies'}.` : 'Their camp was empty.';
    case 'out': return `${who(n.about)} <b>went out</b> last night.`;
    case 'home': return `${who(n.about)} <b>stayed home</b> last night.`;
    case 'went': return `${who(n.about)} <b>went to ${n.at === n.about ? 'their own camp' : place(n.at)}</b>.`;
    default: return '';
  }
}

const notesFor = (v, night) => (v.me >= 0 ? v.ns.notes[v.me] || [] : []).filter((n) => night === undefined || n.night === night);

// ------------------------------------------------------------------ panels

const faceBtn = (v, j, face, { on = false, act = '', extra = '', sub = '' } = {}) => `<button class="ns-face${on ? ' on' : ''}" data-act="${act}" data-j="${j}" style="--pc:${colorHex(v.players[j].color)}" ${extra}>${face(v.players[j])}<b>${j === v.me ? 'You' : nm(v, j)}</b>${sub ? `<small>${sub}</small>` : ''}</button>`;

const MOVES = {
  guard: { t: 'Guard', d: 'Stand watch at a camp or the generator. Stop any raid there.', who: 'camp' },
  patrol: { t: 'Patrol', d: 'Keep an eye on someone: see if they leave home tonight.', who: 'other' },
  rest: { t: 'Rest', d: 'Stay home. +1 supply in the morning.', who: null },
  raid: { t: 'Raid', d: 'Hit a camp and take 2 supplies, unless it\'s guarded.', who: 'crew' },
  sabotage: { t: 'Sabotage', d: 'Knock 4 off the generator, unless it\'s guarded.', who: null },
};

export function nsNightSheet(v, d, face) {
  const ns = v.ns;
  const role = myRole(v);
  if (!nsWaitingOnMe(v)) {
    const mine = ns.mine;
    return `<h2>${moon()} Night ${ns.night}</h2>
      <p class="ns-locked">${mine ? `Locked in: <b>${MOVES[mine.act].t}</b>${mine.at === 'gen' ? ' the generator' : mine.at !== null && mine.at !== undefined ? ` · ${mine.at === v.me ? 'your camp' : nm(v, mine.at)}` : ''}` : 'Waiting…'}</p>
      <p class="muted">The night plays out once everyone has picked.</p>`;
  }
  const moves = role === 'looter' ? ['raid', 'sabotage', 'patrol', 'guard', 'rest'] : ['guard', 'patrol', 'rest'];
  const m = MOVES[d.act] ? d.act : null;
  const others = live(v).filter((j) => j !== v.me);
  let targets = '';
  if (m && MOVES[m].who) {
    let list = others;
    if (MOVES[m].who === 'camp') list = [v.me, ...others];
    if (MOVES[m].who === 'crew') list = others.filter((j) => ns.roles[j] !== 'looter');
    targets = `<p class="label">${m === 'guard' ? 'Guard what?' : m === 'patrol' ? 'Watch who?' : 'Hit whose camp?'}</p>
      <div class="ns-faces">${m === 'guard' ? `<button class="ns-face gen${d.at === 'gen' ? ' on' : ''}" data-act="ns-at" data-j="gen">${icon('bolt', 'gen-i')}<b>Generator</b></button>` : ''}${list.map((j) => faceBtn(v, j, face, { on: d.at === j, act: 'ns-at', sub: `${v.players[j].handCount} supplies` })).join('')}</div>`;
  }
  const ready = m && (!MOVES[m].who || d.at !== null && d.at !== undefined);
  const pal = partners(v).filter((j) => !ns.out[j]);
  return `<h2>${moon()} Night ${ns.night} falls</h2>
    <p class="muted">${role === 'looter' ? `You're a <b>Looter</b>${pal.length ? ` with ${pal.map((j) => nm(v, j)).join(' and ')}` : ''}. Nobody sees what you pick.` : 'Nobody sees what you pick.'}</p>
    <div class="ns-moves">${moves.map((k) => `<button class="ns-move${m === k ? ' on' : ''}${k === 'raid' || k === 'sabotage' ? ' bad' : ''}" data-act="ns-move" data-m="${k}"><b>${MOVES[k].t}</b><small>${MOVES[k].d}</small></button>`).join('')}</div>
    ${targets}
    <button class="btn primary big" data-act="ns-night" ${ready ? '' : 'disabled'}>${ready ? 'Lock it in' : m ? 'Pick who' : 'Pick a move'}</button>`;
}

export function nsDawnSheet(v, d, face) {
  const ns = v.ns;
  const rep = ns.reports[ns.reports.length - 1];
  const lines = rep ? reportLines(v, rep, (j) => nm(v, j)) : [];
  const mine = notesFor(v, ns.night).filter((n) => n.kind !== 'did');
  const did = notesFor(v, ns.night).find((n) => n.kind === 'did');
  const said = ns.claims.filter((c) => c.night === ns.night);
  const others = live(v);
  const waiting = nsWaitingOnMe(v);
  const claimUI = waiting ? `<p class="label">Say what you saw (or don't)</p>
    <div class="ns-faces sm">${others.map((j) => faceBtn(v, j, face, { on: d.about === j, act: 'ns-about' })).join('')}</div>
    ${d.about !== null && d.about !== undefined ? `<div class="seg ns-kinds" style="--n:3">${['caught', 'out', 'home'].map((k) => `<button class="${d.kind === k ? 'on' : ''}" data-act="ns-kind" data-k="${k}">${k === 'caught' ? (d.about === v.me ? 'I caught someone' : 'Caught raiding') : k === 'out' ? 'Went out' : 'Stayed home'}</button>`).join('')}</div>` : ''}
    <div class="row2">
      <button class="btn" data-act="ns-talk" data-say="0">Nothing to add</button>
      <button class="btn primary" data-act="ns-talk" data-say="1" ${d.about !== null && d.about !== undefined && d.kind ? '' : 'disabled'}>Say it</button>
    </div>
    <p class="hint">Talk it over on the mic or in chat too. Anyone can lie.</p>` : '<p class="muted"><span class="pulse"></span> Waiting on the others to finish talking…</p>';
  return `<h2>Dawn</h2>
    <div class="ns-report">${lines.slice(1).map((l) => `<p>${l}</p>`).join('')}</div>
    <div class="ns-gen big"><span class="ns-gen-l">${icon('bolt')}Generator <b>${Math.min(ns.power, ns.target)}</b>/${ns.target}</span><i class="ns-bar"><i style="width:${Math.min(100, Math.round((100 * ns.power) / ns.target))}%"></i></i></div>
    ${did || mine.length ? `<div class="ns-notes"><p class="label">Only you know</p>${did ? `<p>${noteText(v, did)}</p>` : ''}${mine.map((n) => `<p>${noteText(v, n)}</p>`).join('')}</div>` : ''}
    ${said.length ? `<div class="ns-said"><p class="label">What people said</p>${said.map((c) => `<p><b style="color:${colorHex(v.players[c.by].color)}">${nm(v, c.by)}:</b> "${c.about === c.by ? 'I' : nm(v, c.about)} ${claimText(c.kind, c.about === c.by)}."</p>`).join('')}</div>` : ''}
    ${claimUI}`;
}

export function nsVoteSheet(v, d, face) {
  const ns = v.ns;
  const others = live(v).filter((j) => j !== v.me);
  const heard = (j) => {
    const said = ns.claims.filter((c) => c.about === j && c.by !== j);
    const bad = said.filter((c) => c.kind !== 'home').length;
    const good = said.filter((c) => c.kind === 'home').length;
    return [bad ? `${bad} against` : '', good ? `${good} for` : '', `fed ${ns.fed[j]}`].filter(Boolean).join(' · ');
  };
  if (!nsWaitingOnMe(v)) {
    const mv = ns.myVote;
    return `<h2>The vote</h2><p class="ns-locked">${mv === null ? 'You skipped.' : mv !== undefined ? `You voted to cut off <b>${nm(v, mv)}</b>.` : 'Waiting…'}</p>
      <p class="muted"><span class="pulse"></span> ${ns.voted.length} of ${live(v).length} have voted. The votes show once everyone's in.</p>`;
  }
  const pick = d.vote;
  return `<h2>Vote</h2>
    <p class="muted">Most votes is cut off the grid, if that beats the skips and there's no tie. Their role is shown.</p>
    <div class="ns-faces">${others.map((j) => faceBtn(v, j, face, { on: pick === j, act: 'ns-pick', sub: heard(j) })).join('')}</div>
    <div class="row2">
      <button class="btn${pick === null ? ' on' : ''}" data-act="ns-vote" data-skip="1">Skip</button>
      <button class="btn danger" data-act="ns-vote" ${pick === null || pick === undefined ? 'disabled' : ''}>${pick === null || pick === undefined ? 'Pick someone' : `Cut off ${nm(v, pick)}`}</button>
    </div>`;
}

export function nsFeedSheet(v, d, R, chip) {
  const h = v.players[v.me].hand;
  const n = R.res.reduce((a, r) => a + (d[r] || 0) * (r === 'power' ? 2 : 1), 0);
  return `<h2>${icon('bolt')} Feed the generator</h2>
    <p class="muted">Every supply you put in adds 1 Power (Power cells add 2). At <b>${v.ns.target}</b> the lights come on and the crews win. Everyone sees how much you feed.</p>
    <div class="ns-gen big"><span class="ns-gen-l">${icon('bolt')}<b>${Math.min(v.ns.power + n, v.ns.target)}</b>/${v.ns.target}</span><i class="ns-bar"><i style="width:${Math.min(100, Math.round((100 * v.ns.power) / v.ns.target))}%"></i><i class="add" style="left:${Math.min(100, Math.round((100 * v.ns.power) / v.ns.target))}%;width:${Math.min(100 - Math.round((100 * v.ns.power) / v.ns.target), Math.round((100 * n) / v.ns.target))}%"></i></i></div>
    <div class="ns-feedrows">${R.res.map((r) => `<div class="ns-feedrow">${chip(r, h[r])}<button class="iconbtn" data-act="ns-fd" data-r="${r}" data-d="-1" ${d[r] ? '' : 'disabled'} aria-label="Less">${icon('minus')}</button><b>${d[r] || 0}</b><button class="iconbtn" data-act="ns-fd" data-r="${r}" data-d="1" ${(d[r] || 0) < h[r] ? '' : 'disabled'} aria-label="More">${icon('plus')}</button></div>`).join('')}</div>
    <div class="row2"><button class="btn" data-act="ns-fd-all">All of it</button><button class="btn primary" data-act="ns-feed-go" ${n ? '' : 'disabled'}>${n ? `Feed +${n} Power` : 'Pick supplies'}</button></div>`;
}

export function nsRoleSheet(v) {
  const role = myRole(v);
  if (!role) return '<h2>Watching</h2><p class="muted">Roles stay secret until someone is cut off, or the game ends.</p>';
  const pal = partners(v);
  const notes = notesFor(v);
  const byNight = {};
  for (const n of notes) (byNight[n.night] ||= []).push(n);
  return `<div class="ns-card r-${role}">
      <div class="tape"><span>${role === 'looter' ? 'LOOTER' : role === 'watch' ? 'NIGHT WATCH' : 'CREW'}</span></div>
      <p>${ROLE_BLURB[role]}</p>
      ${role === 'looter' && pal.length ? `<p>Your partner: <b>${pal.map((j) => nm(v, j)).join(', ')}</b>.</p>` : ''}
      ${v.ns.out[v.me] ? '<p><b>You\'re off the grid.</b> You can watch and chat, not play.</p>' : ''}
    </div>
    <p class="label">How to win</p>
    <p class="muted">${role === 'looter' ? `Keep the generator under ${v.ns.target} until night ${v.ns.nights} ends, or get the crews down to your number.` : `Get the generator to ${v.ns.target}, or cut off every Looter.`}</p>
    ${Object.keys(byNight).length ? `<p class="label">Your notes</p><div class="ns-notes">${Object.entries(byNight).map(([night, list]) => `<p><b>Night ${night}:</b> ${list.map((n) => noteText(v, n)).join(' ')}</p>`).join('')}</div>` : ''}`;
}

// The results: which side won, and every role.
export function nsOverHead(v, face) {
  const ns = v.ns;
  const crews = ns.won === 'crew';
  const mineWon = v.me >= 0 && (ns.roles[v.me] === 'looter') === !crews;
  const why = crews ? (ns.power >= ns.target ? 'The generator came on. The lights are back.' : 'Every Looter was cut off the grid.')
    : (ns.night >= ns.nights ? 'The last night ended with the city still dark.' : 'The Looters matched the crews and took the streets.');
  return `<div class="over-head ns-over ${crews ? 'crew' : 'looter'}">
      <div class="tape"><span>${crews ? 'LIGHTS ON' : 'CITY STAYS DARK'}</span></div>
      <h2>${crews ? 'The crews win' : 'The Looters win'}</h2><p>${why}${v.me >= 0 ? ` <b>${mineWon ? 'You won.' : 'You lost.'}</b>` : ''}</p>
    </div>
    <div class="standings">${v.players.map((p, j) => ({ p, j })).sort((a, b) => (ns.roles[b.j] === 'looter') - (ns.roles[a.j] === 'looter')).map(({ p, j }) => {
      const r = ns.roles[j];
      const won = (r === 'looter') === !crews;
      return `<div class="stand ns-stand${won ? ' win' : ''}" style="--pc:${colorHex(p.color)}">${face(p)}<b class="nm">${esc(p.name)}</b><small>${ROLE_NAMES[r] || '?'}${ns.out[j] ? ' · cut off' : ''} · fed ${ns.fed[j]}</small><b class="pts ns-r r-${r}">${r === 'looter' ? 'LOOTER' : won ? 'WON' : ''}</b></div>`;
    }).join('')}</div>`;
}

export const nsWon = (v) => v.me >= 0 && nsOn(v) && v.ns.won && ((v.ns.roles[v.me] === 'looter') === (v.ns.won === 'looter'));

// Rules, for How to play.
export function nsRulesHTML(v) {
  const t = v && v.ns ? v.ns.target : 44;
  return `<section class="rsec ns-rules"><h3>Night Shift</h3>
    <p>Same city, same building and trading, but <b>one or two crews are secretly Looters</b>. Tap your role at the top to see yours.</p>
    <ul>
      <li><b>By day</b>, on your turn, <b>Feed</b> the City Generator: each supply adds 1 Power (Power cells add 2). At ${t} the lights come on and the crews win.</li>
      <li><b>Every round ends in a night.</b> Everyone picks in secret: <b>Guard</b> a camp or the generator, <b>Patrol</b> someone to see if they go out, or <b>Rest</b> for +1 supply. Looters can also <b>Raid</b> a camp (take 2) or <b>Sabotage</b> the generator (−4).</li>
      <li>A guard stops a raid, and sometimes sees who it was. The Night Watch (6 players) sees where the person they patrol goes.</li>
      <li><b>At dawn</b> everyone hears what happened and can say what they saw. Then <b>vote</b>: most votes (more than skips, no tie) is cut off the grid and their role is shown.</li>
      <li><b>Crews win</b> by filling the generator or cutting off every Looter. <b>Looters win</b> if the city is still dark after night 8, or once they match the crews in number.</li>
    </ul></section>`;
}
