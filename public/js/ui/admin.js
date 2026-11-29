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
        <small>${p.games} games · ${p.wins} wins · rating ${p.rating} · seen ${ago(p.seen)}</small></div>
      ${btns ? `<div class="adm-btns">${btns}</div>` : ''}
    </div>`;
  }).join('');
  return `${search}<p class="muted small">${P.total} profile${P.total === 1 ? '' : 's'}${st.q ? `, ${P.players.length} matching` : P.players.length < P.total ? `, newest ${P.players.length} shown` : ''}.</p>
    ${rows || '<p class="muted">Nobody matches that.</p>'}`;
}

// st = { tab, live, players, q, busy, arm, error }, me = the admin's own profile id.
export function adminPanelHTML(st, me, face) {
  const players = st.tab === 'players';
  return `<h2>Admin</h2>
    <div class="seg adm-tabs" style="--n:2">
      <button class="${players ? '' : 'on'}" data-act="adm-tab" data-t="live">${icon('wifi')} Online now</button>
      <button class="${players ? 'on' : ''}" data-act="adm-tab" data-t="players">${icon('people')} All players</button>
    </div>
    <div class="adm-body">${players ? playersTab(st, me, face) : liveTab(st, me)}</div>
    <p class="muted small adm-help">Supporter: a gold heart by their name and the app download unlocked (find them by the email or crew name from their donation). Mute: no chat or voice. Kick: out of their room or the lobby, and they can't rejoin that room. Block: signed out and can't sign back in until you unblock them.</p>
    <button class="btn ghost" data-act="adm-refresh" ${st.busy ? 'disabled' : ''}>${icon('rotate')} Refresh</button>`;
}
