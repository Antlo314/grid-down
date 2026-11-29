// The admin screen (home → Admin): the numbers, who's on right now, every player, the moderation
// buttons, and Social (posting to the Lumen Labs accounts through Zernio).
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

// ---- Social: post to the Lumen Labs accounts through Zernio (server/social.js)

export const SOCIAL_MAX = 2200; // Instagram's caption limit
// Platforms that won't take a post without a photo or video (the server checks too).
export const NEEDS_MEDIA = new Set(['instagram', 'tiktok', 'youtube', 'pinterest', 'snapchat']);
const PLAT = {
  facebook: ['Facebook', 'f', '#1877f2'], instagram: ['Instagram', 'ig', '#d62976'], twitter: ['X', 'x', '#3a3f47'], threads: ['Threads', '@', '#3a3f47'],
  tiktok: ['TikTok', 'tt', '#0f9d9a'], youtube: ['YouTube', 'yt', '#e02020'], linkedin: ['LinkedIn', 'in', '#0a66c2'], bluesky: ['Bluesky', 'bs', '#1185fe'],
  pinterest: ['Pinterest', 'p', '#e60023'], reddit: ['Reddit', 'r', '#ff4500'],
};
export const platName = (p) => (PLAT[p] ? PLAT[p][0] : String(p || 'that app').replace(/^./, (c) => c.toUpperCase()));
const platChip = (p) => `<span class="adm-zchip" style="--c:${PLAT[p] ? PLAT[p][2] : '#5b6472'}" aria-hidden="true">${esc(PLAT[p] ? PLAT[p][1] : String(p || '?').slice(0, 2))}</span>`;
const Z_STATUS = {
  scheduled: ['scheduled', 'warn'], published: ['posted', 'on'], partial: ['partly posted', 'warn'], failed: ['failed', 'bad'],
  publishing: ['posting now', 'you'], draft: ['draft', ''], cancelled: ['canceled', ''], pending_approval: ['waiting', ''],
};
// Sat, Nov 29, 8:00 PM (in this phone's own time)
export function whenText(iso) {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}
// The value a datetime-local box takes: 2026-11-29T20:00 in this phone's time.
export function localInput(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function zernioConnect(st, z) {
  const why = z.bad ? `<p class="acct-err">${esc(z.error || 'Zernio turned the key down.')}</p>`
    : z.lost ? '<p class="acct-err">The saved Zernio key can\'t be read anymore. Paste it again.</p>' : '';
  return `${why}
    <p>Post to the Lumen Labs Facebook and Instagram from here. It all goes through your Zernio account.</p>
    <ol class="adm-steps">
      <li>Open <a href="https://zernio.com/dashboard/api-keys" target="_blank" rel="noopener">Zernio's API keys page</a> and make a new key. If it asks which profile, pick the Lumen Labs one.</li>
      <li>Copy the key and paste it here. Only the game server keeps it, and it never shows on this screen again.</li>
    </ol>
    <form class="adm-search adm-key" data-form="adm-zkey" autocomplete="off">
      <input id="adm-zkey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="Paste the Zernio API key" aria-label="Zernio API key">
      <button class="btn primary" type="submit" ${st.busy ? 'disabled' : ''}>${st.busy ? '<span class="pulse"></span>' : 'Connect'}</button>
    </form>`;
}

// p = the post being written: { text, ids (null: every account), media { kind, preview }, up (upload %), upName, when, at }
function socialTab(st) {
  const z = st.social;
  if (!z) return st.error ? `<p class="acct-err">${esc(st.error)}</p>` : '<p class="muted"><span class="pulse"></span> Loading…</p>';
  if (!z.connected || z.bad) return zernioConnect(st, z);
  const p = st.post || {};
  const pick = z.profiles && z.profiles.length > 1
    ? `<select class="adm-zprof" data-zprofile aria-label="Zernio profile to post as" ${st.busy ? 'disabled' : ''}>${z.profiles.map((x) => `<option value="${esc(x.id)}"${z.profile && x.id === z.profile.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`
    : `<b>${esc(z.profile ? z.profile.name : 'no profile yet')}</b>`;
  const head = `${z.error ? `<p class="acct-err">${esc(z.error)}</p>` : ''}<div class="adm-zhead"><span class="muted small">Zernio · posting as</span>${pick}</div>`;
  const foot = `<p class="muted small adm-help">Connected${z.by ? ` by ${esc(z.by)}` : ''}${z.since ? ` ${ago(z.since)}` : ''} · key ending ${esc(z.keyEnd || '')}. Comments, messages and numbers are in <a href="https://zernio.com/dashboard" target="_blank" rel="noopener">Zernio</a>.</p>
    <button class="adm-btn danger${st.arm === 'zforget' ? ' armed' : ''}" data-act="adm-zforget" ${st.busy ? 'disabled' : ''}>${st.arm === 'zforget' ? 'Disconnect Zernio?' : 'Disconnect Zernio'}</button>`;
  if (!z.profile) return `${head}<p class="muted">Make a profile in Zernio and connect your accounts to it, then tap Refresh.</p>${foot}`;

  const accts = z.accounts || [];
  const ids = p.ids || accts.filter((a) => a.ready).map((a) => a.id);
  const picked = accts.filter((a) => a.ready && ids.includes(a.id));
  const busy = !!st.busy || p.up != null;
  const later = p.when === 'later';
  const dead = accts.filter((a) => !a.ready).map((a) => platName(a.platform));
  const deadNote = dead.length
    ? `<p class="acct-err">${esc(dead.join(' and '))} ${dead.length === 1 ? 'needs' : 'need'} reconnecting in Zernio before ${dead.length === accts.length ? 'anything can post' : `${dead.length === 1 ? 'it' : 'they'} can post`}. In <a href="https://zernio.com/dashboard" target="_blank" rel="noopener">Zernio</a>, open your accounts and tap Reconnect, then tap Refresh here.</p>`
    : '';
  const acctHTML = accts.length
    ? `${deadNote}<div class="adm-zaccts">${accts.map((a) => `<label class="adm-zacct${a.ready ? '' : ' off'}">
        <input type="checkbox" data-zacct="${esc(a.id)}"${a.ready && ids.includes(a.id) ? ' checked' : ''}${a.ready && !busy ? '' : ' disabled'}>
        ${platChip(a.platform)}<span><b>${esc(platName(a.platform))}</b><small>${a.ready ? `@${esc(a.username)}` : 'Reconnect it in Zernio'}</small></span></label>`).join('')}</div>`
    : '<p class="muted small">No accounts on this profile yet. Connect them in Zernio, then tap Refresh.</p>';
  const media = p.up != null
    ? `<div class="adm-zup"><span class="small">Uploading ${esc(p.upName || 'your file')}…</span><div class="adm-zbar"><i style="width:${Math.max(3, p.up)}%"></i></div><small class="muted" id="adm-zpct">${p.up}%</small></div>`
    : p.media
      ? `<div class="adm-zmedia">${p.media.kind === 'video' ? `<video src="${esc(p.media.preview)}" muted playsinline controls preload="metadata"></video>` : `<img src="${esc(p.media.preview)}" alt="The photo for this post">`}
          <button class="adm-btn" data-act="adm-zdrop" ${busy ? 'disabled' : ''}>${icon('x')} Remove it</button></div>`
      : `<label class="btn adm-zpick${busy ? ' off' : ''}"><input type="file" accept="image/*,video/*" data-zfile hidden${busy ? ' disabled' : ''}>${icon('plus')} Add a photo or video</label>`;
  const needs = p.media ? [] : picked.filter((a) => NEEDS_MEDIA.has(a.platform)).map((a) => platName(a.platform));
  const n = picked.length;
  const armed = st.arm === 'zpost';
  const go = st.posting ? `<span class="pulse"></span> ${later ? 'Scheduling' : 'Posting'}…`
    : !n ? (accts.some((a) => a.ready) ? 'Pick an account first' : 'Reconnect an account first')
    : armed ? `Tap again to ${later ? 'schedule it' : 'post it now'}`
      : later ? `Schedule for ${n === 1 ? esc(platName(picked[0].platform)) : `${n} accounts`}` : `Post now to ${n === 1 ? esc(platName(picked[0].platform)) : `${n} accounts`}`;
  const posts = (z.posts || []).map((x) => {
    const [label, cls] = Z_STATUS[x.status] || [x.status || 'unknown', ''];
    const open = ['scheduled', 'draft', 'failed', 'pending_approval'].includes(x.status);
    const ak = `zcancel:${x.id}`;
    const links = x.platforms.map((q) => (q.url
      ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">${esc(platName(q.platform))}</a>`
      : `<span${q.error ? ' class="bad"' : ''}>${esc(platName(q.platform))}${q.error ? `: ${esc(q.error)}` : ''}</span>`)).join(' · ');
    return `<div class="adm-zpost">
      <div class="adm-line">${tag(label, cls)}<small class="muted">${esc(whenText(x.status === 'scheduled' ? x.at : x.created || x.at))}</small>
        ${open ? `<button class="adm-btn danger${st.arm === ak ? ' armed' : ''}" data-act="adm-zcancel" data-id="${esc(x.id)}" ${st.busy ? 'disabled' : ''}>${st.arm === ak ? (x.status === 'scheduled' ? 'Cancel it?' : 'Remove it?') : x.status === 'scheduled' ? 'Cancel' : 'Remove'}</button>` : ''}</div>
      ${x.text ? `<p>${esc(x.text)}</p>` : ''}
      ${links ? `<small class="adm-zlinks">${links}</small>` : ''}
    </div>`;
  }).join('');
  return `${head}
    <p class="label">Post to</p>${acctHTML}
    <p class="label">The post</p>
    <textarea id="adm-ztext" class="adm-ztext" data-ztext maxlength="${SOCIAL_MAX}" rows="5" placeholder="What's new with Grid Down?" aria-label="What to post" ${st.busy ? 'disabled' : ''}>${esc(p.text || '')}</textarea>
    <div class="adm-zrow"><small class="muted" id="adm-zlen">${(p.text || '').length}/${SOCIAL_MAX}</small><button class="adm-btn" data-act="adm-zlink" ${busy ? 'disabled' : ''}>${icon('share')} Add the game link</button></div>
    ${media}
    <p class="label">When</p>
    <div class="seg adm-zwhen" style="--n:2"><button class="${later ? '' : 'on'}" data-act="adm-zwhen" data-w="now" ${busy ? 'disabled' : ''}>Right now</button><button class="${later ? 'on' : ''}" data-act="adm-zwhen" data-w="later" ${busy ? 'disabled' : ''}>Pick a time</button></div>
    ${later ? `<label class="adm-zat"><span class="muted small">Day and time (your time)</span><input type="datetime-local" id="adm-zat" data-zat value="${esc(p.at || '')}" min="${esc(localInput(Date.now() + 5 * 60_000))}" ${busy ? 'disabled' : ''}></label>` : ''}
    ${needs.length ? `<p class="muted small">${esc(needs.join(' and '))} ${needs.length === 1 ? 'needs' : 'need'} a photo or video.</p>` : ''}
    <button class="btn ${armed ? 'danger' : 'primary'} big adm-zgo" data-act="adm-zpost" ${busy || !n ? 'disabled' : ''}>${go}</button>
    <p class="label">Latest posts</p>
    ${posts || '<p class="muted small">Nothing posted through Zernio yet.</p>'}
    ${z.postsError ? `<p class="acct-err">${esc(z.postsError)}</p>` : ''}
    ${foot}`;
}

// st = { tab, stats, live, players, social, post, q, busy, posting, arm, error }, me = the admin's own profile id.
export function adminPanelHTML(st, me, face) {
  const tab = st.tab || 'stats';
  const seg = (t, ic, label) => `<button class="${tab === t ? 'on' : ''}" data-act="adm-tab" data-t="${t}">${icon(ic)} ${label}</button>`;
  return `<h2>Admin</h2>
    <div class="seg adm-tabs" style="--n:4">${seg('stats', 'crown', 'Stats')}${seg('live', 'wifi', 'Online')}${seg('players', 'people', 'Players')}${seg('social', 'share', 'Social')}</div>
    <div class="adm-body">${tab === 'players' ? playersTab(st, me, face) : tab === 'live' ? liveTab(st, me) : tab === 'social' ? socialTab(st) : statsTab(st)}</div>
    ${tab === 'stats' || tab === 'social' ? '' : '<p class="muted small adm-help">Supporter: a gold heart by their name and the app download unlocked (find them by the email or crew name from their donation). Mute: no chat or voice. Kick: out of their room or the lobby, and they can\'t rejoin that room. Block: signed out and can\'t sign back in until you unblock them.</p>'}
    <button class="btn ghost" data-act="adm-refresh" ${st.busy ? 'disabled' : ''}>${icon('rotate')} Refresh</button>`;
}
