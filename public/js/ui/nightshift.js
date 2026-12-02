// Night Shift screens: the strip (role, generator, night count), the night, dawn and
// vote panels, feeding the generator, the role card and the results. Plain HTML
// builders; main.js keeps the drafts (what you've tapped so far) and sends the moves.
// Rules: shared/nightshift.js.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { colorHex } from '../shared/board.js';
import { artImg, hasArt, nightCardArt, roleArt, eventArt, genArt } from './art.js';
import { ROLE_NAMES, reportLines, claimText, NIGHT_CARDS, NIGHT_EVENTS, CARD_EVERY, HAND_MAX, inLight } from '../shared/nightshift.js';

// A Night card, as a tappable tile (or a plain one when act is empty).
export function cardTile(k, { on = false, act = '', i = 0, sm = false } = {}) {
  const c = NIGHT_CARDS[k];
  if (!c) return '';
  const tag = act ? 'button' : 'div';
  const pic = artImg(nightCardArt(k), 'ns-ncard-art');
  return `<${tag} class="ns-ncard ${c.side}${on ? ' on' : ''}${sm ? ' sm' : ''}${pic ? ' has-art' : ''}"${act ? ` data-act="${act}" data-c="${k}" data-i="${i}"` : ''}>${pic}${icon(c.icon)}<b>${c.name}</b>${sm ? '' : `<small>${c.text}</small>`}</${tag}>`;
}

// Tonight's event, as a banner.
export function eventBox(v, { past = false, calm = false } = {}) {
  const e = v.ns && NIGHT_EVENTS[v.ns.event];
  if (!e || (v.ns.event === 'calm' && !(calm && hasArt(eventArt('calm'))))) return '';
  const pic = artImg(eventArt(v.ns.event), 'ns-event-art');
  return `<div class="ns-event ev-${v.ns.event}${pic ? ' has-art' : ''}">${pic}${icon(e.icon)}<div><b>${past ? 'Last night: ' : ''}${e.name}</b><small>${e.text}</small></div></div>`;
}

// A wide strip cut from a tall splash, at the top of a panel ('' when the art is missing).
const banner = (name, cls = '') => {
  const pic = artImg(name, 'ns-banner-art');
  return pic ? `<div class="ns-banner ${cls}">${pic}</div>` : '';
};
// Did last night's report say the generator was sabotaged?
const sabotaged = (ns) => {
  const rep = ns && ns.reports && ns.reports[ns.reports.length - 1];
  return !!(rep && rep.sabotage && !rep.sabotage.blocked && rep.night === ns.night);
};
// The City Generator's picture for its current state ('' when missing).
export const genPic = (ns, cls = 'ns-gen-art') => artImg(genArt(ns, sabotaged(ns)), cls, 'City Generator');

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
  const nCards = v.me >= 0 && ns.cards && ns.cards[v.me] ? ns.cards[v.me].length : 0;
  const ev = nsPhase(v) && ns.event && ns.event !== 'calm' ? NIGHT_EVENTS[ns.event] : null;
  const roleBtn = role
    ? `<button class="ns-role r-${role}" data-act="ns-role">${icon(role === 'looter' ? 'dead' : 'shield')}<span>${v.me >= 0 && ns.out[v.me] ? 'Off the grid' : `You: <b>${ROLE_NAMES[role]}</b>`}</span>${nCards && !ns.out[v.me] ? `<i class="ns-cardn${hasArt('card-back-night') ? ' has-art' : ''}" title="Night cards">${artImg('card-back-night', 'ns-cardn-art')}<span>${nCards}</span></i>` : ''}</button>${ev ? `<span class="ns-ev-chip${hasArt(eventArt(ns.event)) ? ' has-art' : ''}" title="${esc(ev.name)}: ${esc(ev.text)}">${artImg(eventArt(ns.event), 'ns-ev-art')}${icon(ev.icon)}</span>` : ''}`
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
  if (v.phase === 'dusk') return { head: `NIGHT ${ns.night}${ns.event && ns.event !== 'calm' ? ` · ${NIGHT_EVENTS[ns.event].name.toUpperCase()}` : ''}`, sub: `Everyone picks a move in secret · ${ns.picked.length} of ${n} ready` };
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
  const played = n.card && NIGHT_CARDS[n.card] ? ` You played <b>${NIGHT_CARDS[n.card].name}</b>${n.cardAt !== null && n.cardAt !== undefined ? ` on ${who(n.cardAt)}` : ''}.` : '';
  switch (n.kind) {
    case 'did':
      if (n.act === 'rest') return `You stayed home and rested.${played}`;
      if (n.act === 'guard') return `You guarded ${place(n.at)}.${played}`;
      if (n.act === 'patrol') return `You kept an eye on ${who(n.at)}.${played}`;
      if (n.act === 'raid') return `You raided ${place(n.at)}.${played}`;
      return `You went for the generator.${played}`;
    case 'caught':
      if (n.light) return `<b>You saw ${who(n.about)}</b> rob your camp, in the generator's light!`;
      return `<b>You caught ${who(n.about)}</b> trying to hit ${place(n.at)} and ran them off!`;
    case 'locked': return `${place(n.about)} was locked tight. You got nothing.`;
    case 'dark': return `It was too dark to see what ${who(n.about)} did.`;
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
    const c = mine && mine.card && NIGHT_CARDS[mine.card];
    return `<h2>${moon()} Night ${ns.night}</h2>
      ${eventBox(v)}
      <p class="ns-locked">${mine ? `Locked in: <b>${MOVES[mine.act].t}</b>${mine.at === 'gen' ? ' the generator' : mine.at !== null && mine.at !== undefined ? ` · ${mine.at === v.me ? 'your camp' : nm(v, mine.at)}` : ''}${c ? ` + <b>${c.name}</b>${mine.cardAt !== null && mine.cardAt !== undefined ? ` on ${nm(v, mine.cardAt)}` : ''}` : ''}` : 'Waiting…'}</p>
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
      <div class="ns-faces">${m === 'guard' ? `<button class="ns-face gen${d.at === 'gen' ? ' on' : ''}" data-act="ns-at" data-j="gen">${icon('bolt', 'gen-i')}<b>Generator</b></button>` : ''}${list.map((j) => faceBtn(v, j, face, { on: d.at === j, act: 'ns-at', sub: `${v.players[j].handCount} ${v.players[j].handCount === 1 ? 'supply' : 'supplies'}` })).join('')}</div>`;
  }
  if (m && MOVES[m].who) targets += '<p class="hint ns-tap">Or close this and tap a camp on the board.</p>';
  // Night cards: play one with your move (optional)
  const hand = (ns.cards && ns.cards[v.me]) || [];
  const card = d.card && hand.includes(d.card) ? NIGHT_CARDS[d.card] : null;
  const cardUI = hand.length ? `<p class="label">Play a Night card? <span class="muted">(optional)</span></p>
    <div class="ns-hand">${hand.map((k, i) => cardTile(k, { on: d.card === k, act: 'ns-card', i })).join('')}</div>
    ${card && card.target ? `<p class="label">${d.card === 'flashlight' ? 'Shine it on who?' : 'Name who on the radio?'}</p>
      <div class="ns-faces sm">${others.map((j) => faceBtn(v, j, face, { on: d.cardAt === j, act: 'ns-card-at' })).join('')}</div>` : ''}`
    : `<p class="hint">No Night cards yet. Feeding the generator earns one every ${CARD_EVERY} Power.</p>`;
  const cardReady = !card || !card.target || (d.cardAt !== null && d.cardAt !== undefined);
  const ready = m && (!MOVES[m].who || d.at !== null && d.at !== undefined) && cardReady;
  const pal = partners(v).filter((j) => !ns.out[j]);
  return `${banner('splash-nightfall', 'night')}<h2>${moon()} Night ${ns.night} falls</h2>
    ${eventBox(v, { calm: true })}
    <p class="muted">${role === 'looter' ? `You're a <b>Looter</b>${pal.length ? ` with ${pal.map((j) => nm(v, j)).join(' and ')}` : ''}. Nobody sees what you pick.` : 'Nobody sees what you pick.'}</p>
    <div class="ns-moves">${moves.map((k) => `<button class="ns-move${m === k ? ' on' : ''}${k === 'raid' || k === 'sabotage' ? ' bad' : ''}" data-act="ns-move" data-m="${k}"><b>${MOVES[k].t}</b><small>${MOVES[k].d}</small></button>`).join('')}</div>
    ${targets}
    ${cardUI}
    <button class="btn primary big" data-act="ns-night" ${ready ? '' : 'disabled'}>${ready ? (card ? `Lock it in + ${card.name}` : 'Lock it in') : !m ? 'Pick a move' : !cardReady ? 'Pick who the card names' : 'Pick who'}</button>`;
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
  return `${banner('splash-dawn', 'dawn')}<h2>Dawn</h2>
    ${eventBox(v, { past: true })}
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
    return `${banner('splash-cutoff', 'vote')}<h2>The vote</h2><p class="ns-locked">${mv === null ? 'You skipped.' : mv !== undefined ? `You voted to cut off <b>${nm(v, mv)}</b>.` : 'Waiting…'}</p>
      <p class="muted"><span class="pulse"></span> ${ns.voted.length} of ${live(v).length} have voted. The votes show once everyone's in.</p>`;
  }
  const pick = d.vote;
  return `${banner('splash-cutoff', 'vote')}<h2>Vote</h2>
    <p class="muted">Most votes is cut off the grid, if that beats the skips and there's no tie. Their role is shown.</p>
    <div class="ns-faces">${others.map((j) => faceBtn(v, j, face, { on: pick === j, act: 'ns-pick', sub: heard(j) })).join('')}</div>
    <div class="row2">
      <button class="btn${pick === null ? ' on' : ''}" data-act="ns-vote" data-skip="1">Skip</button>
      <button class="btn danger" data-act="ns-vote" ${pick === null || pick === undefined ? 'disabled' : ''}>${pick === null || pick === undefined ? 'Pick someone' : `Cut off ${nm(v, pick)}`}</button>
    </div>`;
}

export function nsFeedSheet(v, d, R, chip) {
  const h = v.players[v.me].hand;
  const surge = !!v.ns.surge;
  const n = R.res.reduce((a, r) => a + (d[r] || 0) * (r === 'power' ? 2 : 1), 0) * (surge ? 2 : 1);
  const fed = v.ns.fed[v.me] || 0;
  const toCard = CARD_EVERY - (fed % CARD_EVERY);
  const full = ((v.ns.cards && v.ns.cards[v.me]) || []).length >= HAND_MAX;
  const earns = Math.floor((fed + n) / CARD_EVERY) - Math.floor(fed / CARD_EVERY);
  const gen = genPic(v.ns);
  return `<h2>${icon('bolt')} Feed the generator</h2>
    ${gen ? `<div class="ns-gen-pic">${gen}</div>` : ''}
    ${surge ? `<div class="ns-event ev-surge">${icon('bolt')}<div><b>Power surge!</b><small>Everything you feed today counts double.</small></div></div>` : ''}
    <p class="muted">Every supply you put in adds 1 Power (Power cells add 2). At <b>${v.ns.target}</b> the lights come on and the crews win. Everyone sees how much you feed.</p>
    <p class="ns-cardline">${icon('cards')}<span>${full ? 'Your hand of Night cards is full.' : earns ? `This earns you <b>${earns} Night card${earns > 1 ? 's' : ''}</b>.` : `Feed <b>${toCard} more</b> for your next Night card.`}</span></p>
    <div class="ns-gen big"><span class="ns-gen-l">${icon('bolt')}<b>${Math.min(v.ns.power + n, v.ns.target)}</b>/${v.ns.target}</span><i class="ns-bar"><i style="width:${Math.min(100, Math.round((100 * v.ns.power) / v.ns.target))}%"></i><i class="add" style="left:${Math.min(100, Math.round((100 * v.ns.power) / v.ns.target))}%;width:${Math.min(100 - Math.round((100 * v.ns.power) / v.ns.target), Math.round((100 * n) / v.ns.target))}%"></i></i></div>
    <div class="ns-feedrows">${R.res.map((r) => `<div class="ns-feedrow">${chip(r, h[r])}<button class="iconbtn" data-act="ns-fd" data-r="${r}" data-d="-1" ${d[r] ? '' : 'disabled'} aria-label="Less">${icon('minus')}</button><b>${d[r] || 0}</b><button class="iconbtn" data-act="ns-fd" data-r="${r}" data-d="1" ${(d[r] || 0) < h[r] ? '' : 'disabled'} aria-label="More">${icon('plus')}</button></div>`).join('')}</div>
    <div class="row2"><button class="btn" data-act="ns-fd-all">All of it</button><button class="btn primary" data-act="ns-feed-go" ${n ? '' : 'disabled'}>${n ? `Feed +${n} Power` : 'Pick supplies'}</button></div>`;
}

export function nsRoleSheet(v) {
  const role = myRole(v);
  if (!role) return '<h2>Watching</h2><p class="muted">Roles stay secret until someone is cut off, or the game ends.</p>';
  const pal = partners(v);
  const notes = notesFor(v);
  const hand = (v.ns.cards && v.ns.cards[v.me]) || [];
  const byNight = {};
  for (const n of notes) (byNight[n.night] ||= []).push(n);
  const pic = artImg(roleArt(role), 'ns-role-art');
  return `<div class="ns-card r-${role}${pic ? ' has-art' : ''}">
      ${pic}
      <div class="tape"><span>${role === 'looter' ? 'LOOTER' : role === 'watch' ? 'NIGHT WATCH' : 'CREW'}</span></div>
      <p>${ROLE_BLURB[role]}</p>
      ${role === 'looter' && pal.length ? `<p>Your partner: <b>${pal.map((j) => nm(v, j)).join(', ')}</b>.</p>` : ''}
      ${v.ns.out[v.me] ? '<p><b>You\'re off the grid.</b> You can watch and chat, not play.</p>' : ''}
    </div>
    <p class="label">How to win</p>
    <p class="muted">${role === 'looter' ? `Keep the generator under ${v.ns.target} until night ${v.ns.nights} ends, or get the crews down to your number.` : `Get the generator to ${v.ns.target}, or cut off every Looter.`}</p>
    ${!v.ns.out[v.me] ? `<p class="label">Your Night cards</p>
    ${hand.length ? `<div class="ns-hand">${hand.map((k) => cardTile(k)).join('')}</div>` : `<p class="muted">None right now. ${role === 'looter' ? 'You find one on a raid that takes something, and' : 'You'} earn one for every ${CARD_EVERY} Power you feed. Hold up to ${HAND_MAX}.</p>`}
    <p class="muted">${inLight(v, v.me) ? `${icon('bolt')} Every camp you have is in the <b>generator's light</b>: a raid on you is easier to see.` : `Camps next to the generator are in its light, where raiders are easier to see. ${role === 'looter' ? 'Camps out in the dark are easier to rob.' : ''}`}</p>` : ''}
    ${Object.keys(byNight).length ? `<p class="label">Your notes</p><div class="ns-notes">${Object.entries(byNight).map(([night, list]) => `<p><b>Night ${night}:</b> ${list.map((n) => noteText(v, n)).join(' ')}</p>`).join('')}</div>` : ''}`;
}

// The results: which side won, and every role.
export function nsOverHead(v, face) {
  const ns = v.ns;
  const crews = ns.won === 'crew';
  const mineWon = v.me >= 0 && (ns.roles[v.me] === 'looter') === !crews;
  const why = crews ? (ns.power >= ns.target ? 'The generator came on. The lights are back.' : 'Every Looter was cut off the grid.')
    : (ns.night >= ns.nights ? 'The last night ended with the city still dark.' : 'The Looters matched the crews and took the streets.');
  const splash = artImg(crews ? 'splash-crews-win' : 'splash-looters-win', 'over-splash');
  return `<div class="over-head ns-over ${crews ? 'crew' : 'looter'}${splash ? ' has-art' : ''}">${splash}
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
  const t = v && v.ns ? v.ns.target : 52;
  const nights = v && v.ns ? v.ns.nights : 6;
  const cards = (side) => Object.values(NIGHT_CARDS).filter((c) => c.side === side).map((c) => `<b>${c.name}</b>: ${c.text.replace(/^Tonight, /, '').replace(/^At dawn, /, 'at dawn, ')}`).join(' · ');
  return `<section class="rsec ns-rules"><h3>Night Shift</h3>
    <p>Same city, same building and trading, but <b>one or two crews are secretly Looters</b>. Tap your role at the top to see yours.</p>
    <ul>
      <li>The <b>City Generator</b> stands in the middle of the city. <b>By day</b>, on your turn, <b>Feed</b> it: each supply adds 1 Power (Power cells add 2). At ${t} the lights come on and the crews win.</li>
      <li>The zones around it are in its <b>light</b>. A crew whose camps are all in the light is hard to rob unseen: guards there see raiders more often, and the crew sometimes sees who robbed them.</li>
      <li><b>Every round ends in a night</b>, and each night has an event (full moon, storm, fog, sirens, a supply drop, a power surge). Everyone picks in secret: <b>Guard</b> a camp or the generator, <b>Patrol</b> someone to see if they go out, or <b>Rest</b> for +1 supply. Looters can also <b>Raid</b> a camp (take 2) or <b>Sabotage</b> the generator (−4).</li>
      <li><b>Night cards</b>: everyone starts with one, and every ${CARD_EVERY} Power you feed earns another (hold up to ${HAND_MAX}). Play one with your night move. Crews: ${cards('crew')}. Looters: ${cards('looter')}. Looters also find one on a raid that takes something.</li>
      <li>A guard stops a raid, and sometimes sees who it was. The Night Watch (6 players) sees where the person they patrol goes.</li>
      <li><b>At dawn</b> everyone hears what happened and can say what they saw. Then <b>vote</b>: most votes (more than skips, no tie) is cut off the grid and their role is shown.</li>
      <li><b>Crews win</b> by filling the generator or cutting off every Looter. <b>Looters win</b> if the city is still dark after night ${nights}, or once they match the crews in number.</li>
    </ul></section>`;
}
