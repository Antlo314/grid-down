// Admin dashboard: passcode gate, then live numbers, totals, charts and the invite funnel.
// The passcode is checked by the game server (POST /api/admin/login); this file never contains
// it. The server answers with a token that expires on its own and is kept for this tab only.

import { esc } from './dom.js';
import { icon } from './icons.js';
import { optOutHere } from '../net/analytics.js';

const TOKEN_KEY = 'gd.admin';
const base = () => (window.GD_SERVER || '').trim().replace(/\/+$/, '');
const tok = {
  get() { try { const v = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); return v && v.exp > Date.now() ? v.token : null; } catch { return null; } },
  set(token, exp) { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp })); } catch { /* ignore */ } },
  clear() { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

const nf = new Intl.NumberFormat('en-US');
const n = (x) => nf.format(Math.round(Number(x) || 0));
const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');

let root = null;
let timer = null;
let data = null;
let tab = { days: 'visits', hours: 'visits', funnel: 'invite' };

export function openAdmin() {
  if (root) return;
  root = document.createElement('div');
  root.id = 'admin';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Admin dashboard');
  document.body.appendChild(root);
  document.body.classList.add('admin-on');
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKey);
  if (tok.get()) { renderShell(); refresh(); } else renderLogin();
}

function closeAdmin() {
  clearInterval(timer); timer = null;
  document.removeEventListener('keydown', onKey);
  if (root) root.remove();
  root = null; data = null;
  document.body.classList.remove('admin-on');
}

function onKey(e) { if (e.key === 'Escape') closeAdmin(); }

// ---------------------------------------------------------------- login

function renderLogin(msg = '', locked = 0) {
  root.innerHTML = `
    <div class="ad-top"><div class="ad-title">${icon('lock')} <span>Admin</span></div><button class="ad-x" data-ad="close" aria-label="Close">×</button></div>
    <form class="ad-login" autocomplete="off">
      <h2>Enter the passcode</h2>
      <input id="ad-code" name="passcode" type="password" inputmode="numeric" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="32" placeholder="Passcode" aria-label="Passcode" ${locked ? 'disabled' : ''}>
      <button class="btn primary big" type="submit" ${locked ? 'disabled' : ''}>Unlock</button>
      <p class="ad-msg" role="alert">${esc(msg)}</p>
    </form>`;
  const input = root.querySelector('#ad-code');
  if (input && !locked) input.focus({ preventScroll: true });
}

async function onSubmit(e) {
  e.preventDefault();
  const input = root.querySelector('#ad-code');
  if (!input || !input.value) return;
  const btn = root.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const r = await fetch(`${base()}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode: input.value }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.token) {
      tok.set(j.token, j.exp);
      optOutHere(); // this browser stops counting itself
      renderShell(); refresh();
      return;
    }
    if (r.status === 429) return renderLogin(`Too many wrong tries. Wait ${Math.ceil((j.retryAfter || 900) / 60)} min and try again.`, 1);
    if (r.status === 503) return renderLogin('Admin is not switched on for this server yet.', 1);
    renderLogin(j.left > 0 ? `Wrong passcode. ${j.left} ${j.left === 1 ? 'try' : 'tries'} left.` : 'Wrong passcode.');
  } catch {
    renderLogin("Couldn't reach the server. Check your connection.");
  }
}

// ---------------------------------------------------------------- dashboard

function renderShell() {
  root.innerHTML = `
    <div class="ad-top">
      <div class="ad-title">${icon('chart')} <span>Admin</span></div>
      <div class="ad-actions">
        <button class="ad-btn" data-ad="refresh">Refresh</button>
        <button class="ad-btn" data-ad="signout">Sign out</button>
        <button class="ad-x" data-ad="close" aria-label="Close">×</button>
      </div>
    </div>
    <div class="ad-body" id="ad-body"><p class="ad-loading">Loading…</p></div>`;
  clearInterval(timer);
  timer = setInterval(refresh, 15000);
}

async function refresh() {
  const t = tok.get();
  if (!t) { renderLogin('Signed out. Enter the passcode again.'); return; }
  try {
    const r = await fetch(`${base()}/api/admin/stats`, { headers: { Authorization: `Bearer ${t}` } });
    if (r.status === 401) { tok.clear(); clearInterval(timer); renderLogin('Session ended. Enter the passcode again.'); return; }
    if (!r.ok) throw new Error(String(r.status));
    data = await r.json();
    paint();
  } catch {
    const b = root && root.querySelector('#ad-body');
    if (b && !data) b.innerHTML = '<p class="ad-loading">Couldn\'t load the numbers. Pull to retry or tap Refresh.</p>';
    else if (root) root.classList.add('ad-stale');
  }
}

function onClick(e) {
  const el = e.target.closest('[data-ad]');
  if (!el) return;
  const a = el.dataset.ad;
  if (a === 'close') closeAdmin();
  else if (a === 'refresh') refresh();
  else if (a === 'signout') { tok.clear(); closeAdmin(); }
  else if (a === 'tab') { tab[el.dataset.chart] = el.dataset.val; paint(); }
}

const TILE_ORDER = [
  ['visitors', 'Visitors', 'unique people'],
  ['visits', 'Visits', 'page loads'],
  ['inviteOpens', 'Invite opens', 'link taps'],
  ['roomsCreated', 'Rooms created', ''],
  ['roomsJoined', 'Rooms joined', 'by invite or code'],
  ['gamesStarted', 'Games started', ''],
  ['gamesFinished', 'Games finished', ''],
  ['voiceJoins', 'Voice joins', ''],
  ['introFinished', 'Intro watched', 'to the end'],
  ['introSkipped', 'Intro skipped', ''],
  ['pdfOpens', 'Rulebook opens', 'PDF'],
  ['donateClicks', 'Donate taps', 'Support the game'],
  ['lumenClicks', 'Lumen Labs taps', 'studio link'],
  ['thanksReturns', 'Thank-you returns', 'back from donating'],
  ['returning', 'Came back', 'visited on 2+ days'],
  ['peakPlayers', 'Most at once', 'players seated'],
];

const CHART_TABS = {
  days: [['visits', 'Visits'], ['visitors', 'Visitors'], ['invites', 'Invite opens'], ['rooms', 'Rooms'], ['started', 'Games'], ['voice', 'Voice']],
  hours: [['visits', 'Visits'], ['invites', 'Invite opens'], ['rooms', 'Rooms'], ['started', 'Games']],
};

function bars(values, labels, { color = 'var(--amber)', every = 1 } = {}) {
  const W = 340, H = 140, padB = 20, padT = 16, max = Math.max(1, ...values);
  const bw = W / values.length;
  const rects = values.map((v, i) => {
    const h = Math.max(v > 0 ? 2 : 0, ((H - padB - padT) * v) / max);
    const x = i * bw + bw * 0.16, w = bw * 0.68, y = H - padB - h;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" fill="${color}" opacity="${v ? 1 : 0.18}"/>`
      + (v ? `<text x="${(x + w / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" class="ad-val" text-anchor="middle">${n(v)}</text>` : '');
  }).join('');
  const ticks = labels.map((l, i) => ((labels.length - 1 - i) % every === 0) ? `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 5}" class="ad-tick" text-anchor="middle">${esc(l)}</text>` : '').join('');
  return `<svg class="ad-chart" viewBox="0 0 ${W} ${H}" role="img" preserveAspectRatio="xMidYMid meet"><line x1="0" y1="${H - padB}" x2="${W}" y2="${H - padB}" class="ad-axis"/>${rects}${ticks}</svg>`;
}

function tabs(chart, list) {
  return `<div class="ad-tabs" role="tablist">${list.map(([k, l]) => `<button role="tab" aria-selected="${tab[chart] === k}" class="${tab[chart] === k ? 'on' : ''}" data-ad="tab" data-chart="${chart}" data-val="${k}">${esc(l)}</button>`).join('')}</div>`;
}

function funnelBars(steps) {
  const top = Math.max(1, steps[0].n);
  return `<div class="ad-funnel">${steps.map((s, i) => `
    <div class="ad-fstep"><div class="ad-fhead"><span>${esc(s.name)}</span><b>${n(s.n)}</b></div>
    <div class="ad-fbar"><i style="width:${Math.max(s.n ? 3 : 0, (s.n / top) * 100)}%"></i></div>
    <small>${i === 0 ? 'start' : `${pct(s.n, steps[i - 1].n)} of the step before · ${pct(s.n, top)} of the start`}</small></div>`).join('')}</div>`;
}

function listRows(rows, empty) {
  if (!rows || !rows.length) return `<p class="ad-empty">${esc(empty)}</p>`;
  const max = Math.max(1, ...rows.map((r) => r.n));
  return `<ul class="ad-list">${rows.map((r) => `<li><span class="ad-nm">${esc(r.name)}</span><span class="ad-barw"><i style="width:${(r.n / max) * 100}%"></i></span><b>${n(r.n)}</b></li>`).join('')}</ul>`;
}

const fmtTime = (t, tz) => new Date(t).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${m}/${dd}`; };

function paint() {
  const b = root && root.querySelector('#ad-body');
  if (!b || !data) return;
  root.classList.remove('ad-stale');
  const d = data;
  const st = d.storage;
  const stBad = !st.persistent;
  const intro = d.all;
  const introTotal = intro.introFinished + intro.introSkipped;
  const days = d.days;
  const hours = d.hours;
  const sources = d.sources || [];
  b.innerHTML = `
    <section class="ad-status ${stBad ? 'warn' : 'ok'}">
      <span class="dot"></span>
      <div><b>${stBad ? 'Not saved: memory only' : 'Saved to the database'}</b>
      <small>${stBad ? (st.loadError || st.saveError ? `Database trouble: ${esc(st.loadError || st.saveError)}. ` : 'No database is set up, so these numbers reset when the server restarts. ') : `${n(d.eventCount)} events kept${d.since ? ` since ${esc(fmtTime(d.since, d.tz))}` : ''}.`} Updated ${esc(fmtTime(d.now, d.tz))} (${esc(d.tz.replace('America/', '').replace('_', ' '))}). Refreshes every 15 s.</small></div>
    </section>

    <section class="ad-live">
      <h3>Right now</h3>
      <div class="ad-tiles live">
        ${tile(d.live.players, 'Players online', 'in rooms', 'hot')}
        ${tile(d.live.visitors, 'On the site', 'last 2 min')}
        ${tile(d.live.rooms, 'Rooms open', `${d.live.playing} playing`)}
        ${tile(d.live.voice, 'In voice', '')}
        ${tile(d.all.peakPlayers, 'Peak players', `today ${d.today.peakPlayers}`)}
      </div>
    </section>

    <section>
      <h3>Totals <small>all time · today</small></h3>
      <div class="ad-tiles">
        ${TILE_ORDER.map(([k, label, sub]) => tile(d.all[k], label, sub, '', k === 'peakPlayers' ? '' : `+${n(d.today[k])} today`)).join('')}
      </div>
    </section>

    <section>
      <h3>Beta invites <small>who the links brought in</small></h3>
      <div class="ad-tabs" role="tablist">
        <button role="tab" class="${tab.funnel === 'invite' ? 'on' : ''}" aria-selected="${tab.funnel === 'invite'}" data-ad="tab" data-chart="funnel" data-val="invite">Invite links</button>
        <button role="tab" class="${tab.funnel === 'everyone' ? 'on' : ''}" aria-selected="${tab.funnel === 'everyone'}" data-ad="tab" data-chart="funnel" data-val="everyone">Everyone</button>
      </div>
      ${funnelBars(d.funnel[tab.funnel])}
      <p class="ad-note">Today: ${d.funnelToday[tab.funnel].map((s) => `${n(s.n)} ${esc(s.name.toLowerCase())}`).join(' → ')}</p>
      <h4>Which batch? <small>add <code>&amp;src=name</code> to a link</small></h4>
      ${sources.length ? `<table class="ad-table"><thead><tr><th>src</th><th>People</th><th>Opened link</th><th>In a room</th></tr></thead><tbody>${sources.map((s) => `<tr><td>${esc(s.name)}</td><td>${n(s.visitors)}</td><td>${n(s.opened)}</td><td>${n(s.joined)}</td></tr>`).join('')}</tbody></table>` : '<p class="ad-empty">Tag the links you send, like <code>…/griddown/?room=ABCD&amp;src=sms-batch-1</code>, and each batch shows up here.</p>'}
    </section>

    <section>
      <h3>Last 14 days</h3>
      ${tabs('days', CHART_TABS.days)}
      ${bars(days.map((x) => x[tab.days]), days.map((x) => fmtDay(x.d)), { every: 2 })}
    </section>

    <section>
      <h3>Last 24 hours</h3>
      ${tabs('hours', CHART_TABS.hours)}
      ${bars(hours.map((x) => x[tab.hours]), hours.map((x) => x.h), { color: '#5aa9ff', every: 3 })}
    </section>

    <section>
      <h3>The intro</h3>
      <div class="ad-split">
        <div class="seg"><i class="a" style="flex:${intro.introFinished || 0.001}"></i><i class="b" style="flex:${intro.introSkipped || 0.001}"></i></div>
        <p><span class="sw a"></span>Watched to the end <b>${n(intro.introFinished)}</b> <small>${pct(intro.introFinished, introTotal)}</small></p>
        <p><span class="sw b"></span>Skipped <b>${n(intro.introSkipped)}</b> <small>${pct(intro.introSkipped, introTotal)}</small></p>
        <p class="ad-note">${n(intro.introStarted)} tapped “Tap to begin” · ${n(intro.introReplays)} replays from the menu</p>
      </div>
    </section>

    <div class="ad-cols">
      <section><h3>Devices <small>people</small></h3>${listRows(d.devices, 'No visits yet')}</section>
      <section><h3>Where from <small>visits</small></h3>${listRows(d.referrers, 'No visits yet')}</section>
      <section><h3>Place <small>people</small></h3>${listRows(d.countries, 'No visits yet')}<p class="ad-note">Country shows when the host provides it; otherwise the browser’s time zone.</p></section>
    </div>

    <section>
      <h3>Latest activity</h3>
      ${d.recent.length ? `<ul class="ad-feed">${d.recent.map((r) => `<li><time>${esc(fmtTime(r.t, d.tz))}</time><span>${esc(r.text)}</span></li>`).join('')}</ul>` : '<p class="ad-empty">Nothing yet.</p>'}
    </section>
    <p class="ad-foot">Counts are anonymous: a random id per browser, no names or addresses. Your own browser stops counting once you sign in here.</p>`;
}

function tile(value, label, sub = '', cls = '', extra = '') {
  return `<div class="ad-tile ${cls}"><b>${n(value)}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}${extra ? `<em>${esc(extra)}</em>` : ''}</div>`;
}
