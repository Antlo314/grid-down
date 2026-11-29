// The admin screen (home → Admin): who's on right now, every player, and the moderation buttons.
// Only shown to an admin Google account (ADMIN_EMAILS on the server), and the server checks
// again on every call. main.js keeps the state (S.adm) and does the calls; this draws it.

import { esc } from './dom.js';
import { icon } from './icons.js';

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 90) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hr ago`;
  return `${Math.round(h / 24)} days ago`;
}

// 3 min, 1 hr 5 min
export function dur(secs) {
  const m = Math.round((Number(secs) || 0) / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
}
// 13h 15m: the big number on a Stats tile (fits on one line)
const durShort = (secs) => { const m = Math.round((Number(secs) || 0) / 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
const dayName = (key) => new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const joined = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const tag = (text, cls = '') => `<span class="adm-tag ${cls}">${text}</span>`;
const sup = (on) => (on ? tag('supporter', 'adm-gold') : '');

// One button. Kick, block and close take two taps: the first one turns it red ("Kick?").
function btn(st, action, label, target, danger = false, cls = '') {
  const key = `${action}:${target.id || target.conn || target.code || ''}`;
  const armed = st.arm === key;
  const data = Object.entries(target).filter(([, v]) => v).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button class="adm-btn${danger ? ' danger' : ''}${cls ? ` ${cls}` : ''}${armed ? ' armed' : ''}" data-act="adm-act" data-a="${action}"${data} ${st.busy ? 'disabled' : ''}${armed ? ` aria-label="Tap again to ${label.toLowerCase()}"` : ''}>${armed ? `${label}?` : label}</button>`;
}

// The buttons for one person, wherever they show up.
function personBtns(st, me, p) {
  if (p.profile && p.profile === me) return tag('you', 'you');
  if (p.bot) return '';
  const out = [];
  if (p.profile) out.push(p.muted ? btn(st, 'unmute', 'Unmute', { id: p.profile }) : btn(st, 'mute', 'Mute', { id: p.profile }));
  if (p.conn || p.profile) out.push(btn(st, 'kick', 'Kick', p.profile ? { id: p.profile } : { conn: p.conn }, true));
  return out.join('');
}

function liveTab(st, me) {
  const L = st.live;
  if (!L) return st.error ? `<p class="acct-err">${esc(st.error)}</p>` : '<p class="muted"><span class="pulse"></span> Loading…</p>';
  const lobby = L.lobby.length
    ? L.lobby.map((p) => `<div class="adm-row"><span class="adm-who"><b>${esc(p.name)}</b>${sup(p.sup)}${p.voice ? tag('on mic') : ''}${p.muted ? tag('muted', 'warn') : ''}${p.profile ? '' : tag('guest')}</span><span class="adm-btns">${personBtns(st, me, p)}</span></div>`).join('')
    : '<p class="muted small">Nobody is in the lobby.</p>';
  const rooms = L.rooms.length
    ? L.rooms.map((r) => `<div class="adm-room">
        <div class="adm-room-head"><b class="mono">${esc(r.code)}</b><span class="muted small">${r.status === 'playing' ? `playing, round ${r.round}` : r.status === 'over' ? 'game over' : 'waiting to start'}${r.open ? '' : ', private'}${r.watchers ? `, ${r.watchers} watching` : ''}</span>${btn(st, 'close', 'Close room', { code: r.code }, true)}</div>
        ${r.players.map((p) => `<div class="adm-row"><span class="adm-who"><b>${esc(p.name)}</b>${sup(p.sup)}${p.host ? tag('host') : ''}${p.bot ? tag('CPU') : ''}${!p.bot && !p.connected ? tag('away') : ''}${p.voice ? tag('on mic') : ''}${p.muted ? tag('muted', 'warn') : ''}${!p.bot && !p.profile ? tag('guest') : ''}</span><span class="adm-btns">${p.connected ? personBtns(st, me, p) : (p.profile === me ? tag('you', 'you') : '')}</span></div>`).join('')}
      </div>`).join('')
    : '<p class="muted small">No rooms open.</p>';
  return `<p class="muted small">${L.connections} connected · ${L.signedIn} signed in · ${L.rooms.length} room${L.rooms.length === 1 ? '' : 's'}${L.stats && L.stats.playing !== undefined ? ` · ${L.stats.playing} playing` : ''}</p>
    <p class="label">Open lobby (${L.lobby.length})</p>${lobby}
    <p class="label">Rooms</p>${rooms}`;
}

function playersTab(st, me, face) {
  const P = st.players;
  const search = `<form class="adm-search" data-form="adm-search" autocomplete="off"><input id="adm-q" type="search" maxlength="40" placeholder="Search name or email" value="${esc(st.q || '')}" aria-label="Search players"><button class="btn" data-act="adm-search">${icon('zoom')}</button></form>`;
  if (!P) return search + (st.error ? `<p class="acct-err">${esc(st.error)}</p>` : '<p class="muted"><span class="pulse"></span> Loading…</p>');
  const rows = P.players.map((p) => {
    const mine = p.id === me;
    const tags = [
      p.online ? tag('online', 'on') : '',
      p.admin ? tag('admin', 'you') : '',
      p.muted ? tag('muted', 'warn') : '',
      p.banned ? tag('blocked', 'bad') : '',
      p.supporter ? tag('supporter', 'adm-gold') : '',
      p.news ? tag('news') : '',
    ].join('');
    const supBtn = p.supporter ? btn(st, 'unsupporter', 'Remove supporter', { id: p.id }) : btn(st, 'supporter', 'Make supporter', { id: p.id }, false, 'adm-gold');
    const btns = mine || p.admin ? supBtn : [
      supBtn,
      p.muted ? btn(st, 'unmute', 'Unmute', { id: p.id }) : btn(st, 'mute', 'Mute', { id: p.id }),
      p.banned ? btn(st, 'unban', 'Unblock', { id: p.id }) : btn(st, 'ban', 'Block', { id: p.id }, true),
      p.online ? btn(st, 'kick', 'Kick', { id: p.id }, true) : '',
    ].join('');
    return `<div class="adm-player${p.banned ? ' banned' : ''}">
      ${face(p)}
      <div class="adm-info"><span class="adm-line"><b>${esc(p.name)}</b>${tags}</span>
        <small>${p.email ? esc(p.email) : p.google ? 'Google, no email' : 'Name + PIN'}</small>
        <small>${p.games} games · ${p.wins} wins · rating ${p.rating} · seen ${ago(p.seen)}</small>
        <small>Played ${dur(p.played)} · joined ${joined(p.created)}</small></div>
      ${btns ? `<div class="adm-btns">${btns}</div>` : ''}
    </div>`;
  }).join('');
  return `${search}<p class="muted small">${P.total} profile${P.total === 1 ? '' : 's'}${st.q ? `, ${P.players.length} matching` : P.players.length < P.total ? `, newest ${P.players.length} shown` : ''}.</p>
    ${rows || '<p class="muted">Nobody matches that.</p>'}`;
}

const tile = (label, big, sub = '') => `<div class="adm-tile"><span>${label}</span><b>${big}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;

// The numbers: players, emails, sign-ups, playtime and games, and the last 14 days.
function statsTab(st) {
  const s = st.stats;
  if (!s) return st.error ? `<p class="acct-err">${esc(st.error)}</p>` : '<p class="muted"><span class="pulse"></span> Loading…</p>';
  const P = s.players;
  const on = s.online || {};
  const rows = s.days.slice().reverse().map((d) => `<tr><td>${esc(dayName(d.day))}</td><td>${d.signups}</td><td>${d.players}</td><td>${d.secs ? dur(d.secs) : '–'}</td><td>${d.games}</td></tr>`).join('');
  return `<p class="muted small">Right now: ${on.connections ?? 0} connected · ${on.lobby ?? 0} in the lobby · ${plural(on.playing ?? 0, 'online game')} going</p>
    <div class="adm-tiles">
      ${tile('Players', P.total, `${P.google} Google · ${P.pin} name + PIN`)}
      ${tile('New players', s.signups.today, `today · ${s.signups.week} this week`)}
      ${tile('Players today', s.active.today, `${dur(s.play.today)} played`)}
      ${tile('Players this week', s.active.week, `${dur(s.play.week)} played`)}
      ${tile('Time played', durShort(s.play.total), s.play.players ? `${plural(s.play.players, 'player')} · about ${dur(s.play.avg)} each` : 'nobody yet')}
      ${tile('Online games', s.games.online, `${s.games.today} today · ${s.games.week} this week`)}
      ${tile('Emails', P.emails, `${P.news} said yes to news`)}
      ${tile('Supporters', P.supporters, P.blocked || P.muted ? `${P.blocked} blocked · ${P.muted} muted` : 'nobody blocked')}
    </div>
    <div class="adm-mail">
      <button class="btn" data-act="adm-news" ${st.busy || !P.news ? 'disabled' : ''}>${icon('copy')} Copy the news emails (${P.news})</button>
      <button class="btn" data-act="adm-csv" ${st.busy || !P.total ? 'disabled' : ''}>${icon('download')} Download every player (spreadsheet)</button>
      <p class="muted small">Only email the players who said yes to news. The spreadsheet has every player: email, playtime, games, joined and last seen.</p>
    </div>
    <p class="label">Last 14 days</p>
    <table class="adm-days"><thead><tr><th>Day</th><th>New</th><th>Played</th><th>Time</th><th>Online games</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small adm-help">Days run midnight to midnight, Atlanta time. Played: signed-in players who had the game open and were using it, counted a minute at a time. A game left open untouched stops counting after 5 minutes (15 in a game).</p>`;
}

// st = { tab, stats, live, players, q, busy, arm, error }, me = the admin's own profile id.
export function adminPanelHTML(st, me, face) {
  const tab = st.tab || 'stats';
  const seg = (t, ic, label) => `<button class="${tab === t ? 'on' : ''}" data-act="adm-tab" data-t="${t}">${icon(ic)} ${label}</button>`;
  return `<h2>Admin</h2>
    <div class="seg adm-tabs" style="--n:3">${seg('stats', 'crown', 'Stats')}${seg('live', 'wifi', 'Online')}${seg('players', 'people', 'Players')}</div>
    <div class="adm-body">${tab === 'players' ? playersTab(st, me, face) : tab === 'live' ? liveTab(st, me) : statsTab(st)}</div>
    ${tab === 'stats' ? '' : '<p class="muted small adm-help">Supporter: a gold heart by their name and the app download unlocked (find them by the email or crew name from their donation). Mute: no chat or voice. Kick: out of their room or the lobby, and they can\'t rejoin that room. Block: signed out and can\'t sign back in until you unblock them.</p>'}
    <button class="btn ghost" data-act="adm-refresh" ${st.busy ? 'disabled' : ''}>${icon('rotate')} Refresh</button>`;
}
