// Grid Down: screens (home, lobby, game) and everything you tap.

import { PLAYER_COLORS, colorHex, BOT_NAMES } from './shared/board.js';
import { rulesOf, campSpotsFor, routeSpotsFor, strongholdSpotsFor, canPay, total, rateFor, emptyHand } from './shared/engine.js';
import { getRules, listRules } from './shared/rules/index.js';
import { boardSVG } from './ui/boardView.js';
import { icon } from './ui/icons.js';
import { resArt, cardArt, bonusArt, backArt, keyArt, miniCard } from './ui/art.js';
import { sfx, unlock, isMuted, setMuted } from './ui/sound.js';
import { $, esc, store, toast, vibrate, copyText } from './ui/dom.js';
import { LocalGame, loadSaved, clearSaved } from './net/local.js';
import { Online, serverConfigured } from './net/online.js';
import { buildTutorial, TOUR_STEPS, TOUR_VIEWER } from './ui/tutorial.js';

const app = $('app');
const ONLINE_OK = serverConfigured();
const params = new URLSearchParams(location.search);
const INVITE = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const S = { screen: null, session: null, panel: null, cpus: 2, pass: ['', ''], joining: false, map: store.get('gd.map', 'base') };
// The rules pack on screen right now (the game's, the lobby's, or the one picked on home).
let R = getRules(S.map);
let G = freshG();

// The 3D board (three.js + models) loads in the background; the 2D map shows until it's
// ready, and stays as the fallback. gd.view: '3d' | '2d' (unset = 3D where WebGL works).
const B3 = { board: null, loading: null, failed: false };
let webgl = null;
function hasWebGL() {
  if (webgl === null) {
    try { webgl = !!(window.WebGL2RenderingContext && document.createElement('canvas').getContext('webgl2')); } catch { webgl = false; }
  }
  return webgl;
}
const want3D = () => !B3.failed && hasWebGL() && store.get('gd.view', '3d') !== '2d';

function ensure3D() {
  if (B3.board || B3.failed) return Promise.resolve(B3.board);
  if (!B3.loading) {
    B3.loading = import('./ui/board3d.js')
      .then((m) => m.loadBoard3D())
      .then((b) => {
        b.onPick = (hit) => boardAction(hit.kind, hit.id);
        b.onLost = () => {
          B3.failed = true;
          B3.board = null;
          if (S.screen === 'game') { G.boardKey = ''; paint(); toast('The 3D board stopped, so here is the map'); }
        };
        B3.board = b;
        return b;
      })
      .catch((err) => {
        console.warn('3D board unavailable:', err && err.message);
        B3.failed = true;
        return null;
      })
      .finally(() => { B3.loading = null; });
  }
  return B3.loading;
}

// Show the 3D board as soon as it's ready (it may still be loading when the game opens).
function start3D() {
  if (!want3D()) return;
  ensure3D().then((b) => {
    if (S.screen !== 'game') return;
    if (!b && store.get('gd.view') === '3d') toast("3D board couldn't load on this device, so here is the map");
    G.boardKey = '';
    paint();
  });
}

function freshG() {
  return {
    mode: null, sheet: null, lastSeq: null, flash: new Set(), newest: null, zoom: false,
    rolling: false, chat: [], unread: 0, viewerShown: null, coverFor: null,
    trade: { give: emptyHand(R), want: emptyHand(R) }, tradeTab: 'supply', bankGive: null, bankGet: null,
    discard: emptyHand(R), drop: [], market: null, logTab: 'log', boardKey: '', sheetKey: '', busy: false,
    skipFree: false, overShown: false,
    bannerIdent: null, bannerAnnounce: false, bannerOut: false, bannerTimer: null,
  };
}

const rname = (r) => R.resources[r].name;
const ric = (r) => icon(R.resources[r].icon);
const rcol = (r) => R.resources[r].color;
const sess = () => S.session;
const view = () => (S.session ? S.session.view() : null);
const meIdx = (v) => v.me;
const myTurn = (v) => v.status === 'playing' && v.turn === v.me;
const nameOf = (v, j) => esc(v.players[j]?.name || '');

const rchip = (r, n, cls = '') => `<span class="rchip ${cls}" style="--rc:${rcol(r)}">${ric(r)}${n !== undefined ? `<b>${n}</b>` : ''}</span>`;
const costChips = (cost, hand) => R.res.filter((r) => cost[r]).map((r) => rchip(r, cost[r], hand ? (hand[r] >= cost[r] ? 'ok' : 'short') : '')).join('');
const bundleChips = (b) => R.res.filter((r) => b[r]).map((r) => rchip(r, b[r])).join('') || '<span class="muted">nothing</span>';
const gainText = (g) => R.res.filter((r) => g[r]).map((r) => `${rchip(r, `+${g[r]}`)}`).join(' ');
const pieceCost = (k) => (k === 'radio' ? R.cardCost : R.pieces[k].cost);
const pieceName = (k) => (k === 'radio' ? R.cardName : R.pieces[k].name);
const cardInfo = (k) => R.cards[k] || { name: k, text: '', icon: 'radio', effect: '' };

// ================================================================== HOME

function renderHome() {
  S.screen = 'home';
  S.panel = null;
  R = getRules(S.map);
  const saved = loadSaved();
  const name = store.get('gd.name', '');
  const invite = INVITE && ONLINE_OK;
  app.innerHTML = `
<main class="home">
  ${keyArt()}
  <div class="home-inner">
    <div class="brand">
      <div class="tape"><span>CITYWIDE OUTAGE</span><span>DAY ONE</span></div>
      <h1 class="logo"><span class="g1">GRID</span><span class="g2">DOWN</span></h1>
      <p class="tag">A solar storm knocked out the power across the whole city. No lights, no gas, no signal. Build supply routes, set up camps, trade, and survive the Raiders. <b>First crew to 10 points gets the grid back on.</b></p>
    </div>
    ${invite ? `<div class="invite-card">${icon('wifi')}<div><b>You're invited.</b> Room <span class="mono">${esc(INVITE)}</span> is waiting on you.</div></div>` : ''}
    <div class="card">
      <label class="field"><span>Your crew name</span><input id="name" maxlength="14" autocomplete="nickname" spellcheck="false" placeholder="Eastside" value="${esc(name)}"></label>
      ${invite ? `<button class="btn primary big" data-act="join-invite">${icon('wifi')} Join room ${esc(INVITE)}</button>` : ''}
      ${ONLINE_OK ? `
      <button class="btn ${invite ? '' : 'primary big'}" data-act="create">${icon('wifi')} Create online room</button>
      <div class="joinrow"><input id="code" maxlength="4" placeholder="CODE" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Room code"><button class="btn" data-act="join">Join</button></div>`
    : `<div class="note">${icon('wifi')}<span>Online rooms with a room code work on the live site. Here you can play Practice vs CPU or Pass &amp; play.</span></div>`}
      <div class="row2">
        <button class="btn" data-act="practice">${icon('cpu')} Practice vs CPU</button>
        <button class="btn" data-act="pass">${icon('cards')} Pass &amp; play</button>
      </div>
      ${saved ? `<button class="btn ghost" data-act="resume">${icon('back')} Resume your ${saved.hotseat ? 'pass &amp; play' : 'practice'} game${saved.state.rules && saved.state.rules !== 'base' ? ` (${esc(getRules(saved.state.rules).short)})` : ''} · round ${saved.state.round || 1}</button>` : ''}
    </div>
    <div class="home-links">
      <button class="link" data-act="rules">${icon('info')} How to play</button>
      <button class="link tour-link" data-act="tour-start">${icon('dice')} Walkthrough</button>
    </div>
    <footer>A Lumen Labs game</footer>
  </div>
  <div id="home-sheet"></div>
</main>`;
  renderHomePanel();
}

function renderHomePanel() {
  const host = $('home-sheet');
  if (!host) return;
  if (!S.panel) { host.innerHTML = ''; return; }
  let body = '';
  R = getRules(S.map);
  fitCounts();
  if (S.panel === 'practice') {
    const lo = Math.max(1, R.players.min - 1);
    const hi = R.players.max - 1;
    const counts = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
    body = `<h2>Practice vs CPU</h2>
      <p class="muted">You against computer crews. Good for learning the city.</p>
      ${mapPicker()}
      <p class="label">CPU crews</p>
      <div class="seg" style="--n:${counts.length}">${counts.map((n) => `<button class="${S.cpus === n ? 'on' : ''}" data-act="cpus" data-n="${n}">${n}</button>`).join('')}</div>
      <button class="btn primary big" data-act="start-practice">Start</button>`;
  } else if (S.panel === 'pass') {
    body = `<h2>Pass &amp; play</h2>
      <p class="muted">${R.players.min} to ${R.players.max} people on this phone. Pass it when the game tells you to.</p>
      ${mapPicker()}
      <div class="pass-list">${S.pass.map((n, k) => `
        <div class="pass-row" style="--pc:${PLAYER_COLORS[k].hex}"><i class="dot"></i><input data-pass="${k}" maxlength="14" placeholder="Player ${k + 1}" value="${esc(n)}">${S.pass.length > R.players.min ? `<button class="iconbtn" data-act="pass-remove" data-i="${k}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`).join('')}
      </div>
      ${S.pass.length < R.players.max ? `<button class="btn ghost" data-act="pass-add">${icon('plus')} Add player</button>` : ''}
      <button class="btn primary big" data-act="start-pass">Start</button>`;
  } else if (S.panel === 'rules') {
    body = `<h2>How to play</h2>${tourButton()}${rulesHTML()}`;
  }
  host.innerHTML = `<div class="sheet-bg" data-act="close-panel"></div><div class="sheet"><button class="iconbtn sheet-x" data-act="close-panel" aria-label="Close">${icon('x')}</button>${body}</div>`;
}

// Map choice (one button per rules pack) for practice, pass & play and the lobby.
function mapPicker(act = 'map', current = S.map, enabled = true) {
  const packs = listRules();
  if (packs.length < 2) return '';
  return `<p class="label">Map</p><div class="maps">${packs.map((p) => `<button class="mapbtn${p.id === current ? ' on' : ''}" data-act="${act}" data-id="${esc(p.id)}" ${enabled ? '' : 'disabled'}>${icon('map')}<span><b>${esc(p.short)}</b><small>${esc(p.blurb)}</small></span></button>`).join('')}</div>`;
}

// Keep the CPU count and the pass & play names inside what the picked map allows.
function fitCounts() {
  const P = getRules(S.map).players;
  S.cpus = Math.min(P.max - 1, Math.max(Math.max(1, P.min - 1), S.cpus));
  while (S.pass.length < P.min) S.pass.push('');
  if (S.pass.length > P.max) S.pass.length = P.max;
}

function rulesHTML() {
  const P = R.pieces;
  const lower = (x) => x.toLowerCase();
  const zones = Object.values(R.zones).map((z) => `<li style="--rc:${z.color}">${icon(z.icon)}<span><b>${esc(z.name)}</b> → ${z.makes ? rname(z.makes) : `nothing.${z.raiders ? ' The Raiders start here.' : ''}`}${z.count > 1 ? ` <span class="muted">×${z.count}</span>` : ''}</span></li>`).join('');
  const row = (k, extra) => `<tr><td><b>${esc(pieceName(k))}</b>${extra ? `<small>${extra}</small>` : ''}</td><td>${costChips(pieceCost(k))}</td></tr>`;
  const knight = Object.values(R.cards).find((c) => c.effect === 'knight');
  return `<div class="rules">
  <p class="lead"><b>${esc(R.name)}.</b> A solar storm took out the power across the city. Crews race to rebuild. First to <b>${R.winPoints} points</b> gets the grid back on and runs the city. ${esc(R.blurb)}</p>
  <h3>The city</h3><ul class="zones">${zones}</ul>
  <h3>Your turn</h3>
  <ol>
    <li><b>Roll.</b> Every zone with that number pays the crews around it: ${P.camp.yield} card per ${lower(P.camp.name)}, ${P.stronghold.yield} per ${lower(P.stronghold.name)}.</li>
    <li><b>Trade.</b> Make deals with other crews, or trade with the supply at ${R.config.bankRate} for 1. Trading posts on the edge of the map get you ${R.config.anyPortRate} for 1, or ${R.config.portRate} for 1 on one resource.</li>
    <li><b>Build.</b> Spend your cards, then end your turn.</li>
  </ol>
  <h3>What things cost</h3>
  <table class="costs">${row('route', '')}${row('camp', `${P.camp.points} point${P.camp.points === 1 ? '' : 's'}`)}${row('stronghold', `${P.stronghold.points} points · upgrades a ${lower(P.camp.name)}`)}${row('radio', 'draw a card')}</table>
  <h3>Building</h3>
  <ul>
    <li>${esc(P.route.name)}s run along the streets and have to connect to your ${lower(P.camp.name)}s or routes.</li>
    <li>${esc(P.camp.name)}s go on intersections your routes touch, at least 2 streets away from any other ${lower(P.camp.name)}.</li>
    <li>To start, everyone places 2 ${lower(P.camp.name)}s, each with a route. Your second one pays out right away.</li>
  </ul>
  <h3>Raids</h3>
  <p>Roll a 7 and it's a raid. Anyone holding ${R.config.raidLimit + 1} or more cards drops half. Then you move the Raiders onto a zone: it stops paying out, and you take a card from a crew there.</p>
  <h3>${esc(R.cardName)}s</h3>
  <ul class="cardlist">${Object.entries(R.cards).map(([k, c]) => `<li>${miniCard(cardArt(R, k), 'thumb') || icon(c.icon)}<span><b>${esc(c.name)}</b> ${esc(c.text)}${c.count ? ` <span class="muted">(${c.count} in the deck)</span>` : ''}</span></li>`).join('')}</ul>
  <p class="muted">You can play one card per turn, and not the turn you get it.</p>
  <h3>Bonuses</h3>
  <ul class="cardlist">
    <li>${miniCard(bonusArt(R, 'longest'), 'thumb')}<span><b>${esc(R.bonuses.longest.name)}</b> (+${R.bonuses.longest.points}): first to ${R.bonuses.longest.min}+ routes in a row. Someone with a longer line takes it.</span></li>
    <li>${miniCard(bonusArt(R, 'army'), 'thumb')}<span><b>${esc(R.bonuses.army.name)}</b> (+${R.bonuses.army.points}): first to play ${R.bonuses.army.min} ${esc(knight ? knight.name : 'knight')} cards. Someone who plays more takes it.</span></li>
  </ul>
</div>`;
}

function readName() {
  const el = $('name');
  const n = (el ? el.value : store.get('gd.name', '')).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
  if (n) store.set('gd.name', n);
  return n;
}

function needName() {
  const n = readName();
  if (!n) {
    toast('Type your crew name first', 'error');
    const el = $('name');
    if (el) { el.focus(); el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 500); }
  }
  return n;
}

function pickBotNames(n, taken = []) {
  const pool = BOT_NAMES.filter((b) => !taken.includes(b));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

function shuffled(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function startLocal(game) {
  leaveSession();
  S.session = game;
  enterGame(game);
  game.start();
}

// ================================================================== ONLINE

function setUrlRoom(code) {
  try {
    const u = new URL(location.href);
    if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
    history.replaceState(null, '', u.toString());
  } catch { /* ignore */ }
}

function inviteLink(code) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

async function goOnline(kind, code) {
  if (S.joining) return;
  const name = needName();
  if (!name) return;
  if (kind === 'join' && !/^[A-Z0-9]{4}$/.test(code || '')) {
    toast('Room codes are 4 letters', 'error');
    return;
  }
  S.joining = true;
  const btns = [...app.querySelectorAll('[data-act=create],[data-act=join],[data-act=join-invite]')];
  btns.forEach((b) => { b.disabled = true; });
  const label = app.querySelector(kind === 'create' ? '[data-act=create]' : code === INVITE ? '[data-act=join-invite]' : '[data-act=join]');
  if (label) label.innerHTML = `<span class="pulse"></span> Connecting…`;
  const o = new Online();
  const r = kind === 'create' ? await o.create(name, S.map) : await o.join(code, name);
  S.joining = false;
  if (!r.ok) {
    o.leave();
    if (kind === 'join' && store.get('gd.room') === code) store.del('gd.room');
    if (S.screen === 'home') renderHome();
    toast(esc(r.error || "Couldn't connect"), 'error');
    return;
  }
  leaveSession();
  S.session = o;
  wireOnline(o);
  store.set('gd.room', o.code);
  setUrlRoom(o.code);
  if (o.state) enterGame(o);
  else renderLobby();
}

function wireOnline(o) {
  o.on('room', () => {
    if (S.session !== o) return;
    if (!o.state) renderLobby();
    else if (S.screen === 'game') updateGame();
  });
  o.on('game', () => {
    if (S.session !== o) return;
    if (S.screen !== 'game') enterGame(o);
    else updateGame();
  });
  o.on('reset', () => { if (S.session === o) renderLobby(); });
  o.on('chat', (m) => {
    if (S.session !== o) return;
    G.chat.push(m);
    if (G.chat.length > 80) G.chat.shift();
    if (!(G.sheet && G.sheet.type === 'log' && G.logTab === 'chat')) {
      G.unread++;
      if (m.from !== o.pid) toast(`<b style="color:${colorHex(m.color)}">${esc(m.name)}:</b> ${esc(m.text)}`);
    }
    if (S.screen === 'game') { renderTicker(view()); if (G.sheet && G.sheet.type === 'log') renderSheet(view()); }
  });
  o.on('status', (up) => {
    netBar(!up);
    if (up) toast('Back online');
  });
  o.on('kicked', () => { toast('The host took you out of the room', 'error'); exitToHome(); });
  o.on('lost', () => { toast('That room closed', 'error'); exitToHome(); });
}

function netBar(show) {
  const el = $('netbar');
  if (el) el.classList.toggle('on', !!show);
}

function renderLobby() {
  const o = sess();
  if (!o || o.kind !== 'online') return;
  S.screen = 'lobby';
  const room = o.room || { code: o.code, players: [], hostId: null };
  const isHost = room.hostId === o.pid;
  const host = room.players.find((p) => p.id === room.hostId);
  const link = inviteLink(room.code || o.code);
  R = getRules(room.rules);
  const max = R.players.max;
  const min = R.players.min;
  const seats = [];
  for (let k = 0; k < max; k++) {
    const p = room.players[k];
    if (!p) { seats.push(`<div class="seat empty"><i class="dot"></i><span>Open seat</span></div>`); continue; }
    const tags = [p.id === o.pid ? '<em>you</em>' : '', p.id === room.hostId ? `<em class="host">${icon('crown')}host</em>` : '', p.isBot ? `<em>${icon('cpu')}cpu</em>` : '', !p.connected ? '<em class="away">away</em>' : ''].join('');
    seats.push(`<div class="seat" style="--pc:${colorHex(p.color)}"><i class="dot"></i><span class="nm">${esc(p.name)}</span>${tags}${isHost && p.id !== o.pid ? `<button class="iconbtn" data-act="kick" data-id="${esc(p.id)}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`);
  }
  const n = room.players.length;
  app.innerHTML = `
<main class="lobby">
  ${keyArt()}
  <header class="bar"><button class="iconbtn" data-act="leave-room" aria-label="Leave">${icon('back')}</button><span class="bar-title">ONLINE ROOM</span><span class="iconbtn ghosted"></span></header>
  <div class="lobby-inner">
    <div class="code-card">
      <div class="tape"><span>ROOM CODE</span></div>
      <div class="code mono">${esc(room.code || o.code)}</div>
      <div class="invite mono">${esc(link.replace(/^https?:\/\//, ''))}</div>
      <div class="row2">
        <button class="btn" data-act="copy">${icon('copy')} Copy link</button>
        <button class="btn primary" data-act="share">${icon('share')} Send invite</button>
      </div>
    </div>
    ${isHost ? mapPicker('room-map', R.id) : `<div class="map-now">${icon('map')}<span>Map: <b>${esc(R.short)}</b> · ${esc(R.blurb)}</span></div>`}
    <div class="seats">${seats.join('')}</div>
    ${isHost ? `
      <button class="btn" data-act="addbot" ${n >= max ? 'disabled' : ''}>${icon('cpu')} Add a CPU crew</button>
      <button class="btn primary big" data-act="start" ${n < min ? 'disabled' : ''}>Start game</button>
      <p class="hint">${n < min ? `${esc(R.short)} needs at least ${min} crews. Send the link, or add CPUs.` : `${n} of ${max} seats filled. Start when everyone's in.`}</p>`
    : `<p class="waiting"><span class="pulse"></span>Waiting for ${esc(host ? host.name : 'the host')} to start…</p>`}
  </div>
</main>`;
}

function leaveSession() {
  const s = S.session;
  S.session = null;
  if (!s) return;
  if (s.kind === 'online') {
    s.leave();
    store.del('gd.room');
    setUrlRoom(null);
  } else s.leave();
  netBar(false);
}

function exitToHome() {
  leaveSession();
  if (B3.board) B3.board.unmount();
  renderHome();
}

// ================================================================== GAME

function enterGame(s) {
  S.screen = 'game';
  R = rulesOf(s.view());
  G = freshG();
  if (s.kind === 'online' && s.chatLog) G.chat = s.chatLog;
  const mode = s.kind === 'online' ? `ROOM ${esc(s.code)}` : s.hotseat ? 'PASS &amp; PLAY' : 'PRACTICE';
  const label = R.id === 'base' ? mode : `${mode} · ${esc(R.short.toUpperCase())}`;
  app.innerHTML = `
<main class="game" id="game">
  <header class="topbar">
    <button class="iconbtn" data-act="menu" aria-label="Menu">${icon('menu')}</button>
    <div class="title"><b>GRID DOWN</b><span id="g-sub">${label}</span></div>
    <button class="iconbtn" data-act="log" aria-label="Game log and chat">${icon('chat')}<i class="badge-n" id="g-unread"></i></button>
  </header>
  <section class="players" id="g-players"></section>
  <div class="status" id="g-status"></div>
  <section class="board-wrap" id="g-boardwrap">
    <div class="board-holder" id="g-board"></div>
    <div class="board3d-holder" id="g-board3d"></div>
    <div class="dice" id="g-dice"></div>
    <div class="board-tools" id="g-tools"></div>
    <div class="turn-banner" id="g-banner" hidden></div>
  </section>
  <button class="ticker" id="g-ticker" data-act="log"></button>
  <section class="hand" id="g-hand"></section>
  <nav class="actions" id="g-actions"></nav>
  <div id="g-sheet"></div>
  <div class="cover" id="g-cover"></div>
</main>`;
  if (s.kind === 'local') s.on(() => { if (S.session === s) updateGame(); });
  updateGame();
  start3D();
}

function updateGame() {
  const s = sess();
  if (!s || S.screen !== 'game') return;
  const v = s.view();
  if (!v) return;
  R = rulesOf(v);
  if (s.kind === 'local' && s.hotseat && G.viewerShown !== s.me) {
    if (G.viewerShown !== null && v.status === 'playing') G.coverFor = s.me;
    G.viewerShown = s.me;
    G.mode = null;
    if (G.sheet && G.sheet.type !== 'over') G.sheet = null;
    resetDrafts();
  }
  if (G.lastSeq === null) G.lastSeq = v.seq;
  else if (v.seq !== G.lastSeq) {
    G.lastSeq = v.seq;
    onEvents(v, v.ev || []);
  }
  autoMode(v);
  autoSheet(v);
  maybeAnnounce(v);
  paint(v);
}

function paint(v = view()) {
  if (!v || S.screen !== 'game') return;
  renderPlayers(v);
  renderStatus(v);
  renderBanner(v);
  renderBoard(v);
  renderDice(v);
  renderTicker(v);
  renderHand(v);
  renderActions(v);
  renderSheet(v);
  renderCover(v);
}

function resetDrafts() {
  G.trade = { give: emptyHand(R), want: emptyHand(R) };
  G.bankGive = null;
  G.bankGet = null;
  G.discard = emptyHand(R);
  G.drop = [];
  G.market = null;
}

function spotsFor(v, mode) {
  const me = v.me;
  if (mode === 'camp') return campSpotsFor(v, me, v.phase === 'setup');
  if (mode === 'route') return v.phase === 'setup' ? routeSpotsFor(v, me, v.setup.last) : routeSpotsFor(v, me);
  if (mode === 'stronghold') return strongholdSpotsFor(v, me);
  if (mode === 'raiders') return v.tiles.map((_, i) => i).filter((i) => i !== v.raiders);
  return [];
}

function autoMode(v) {
  if (!myTurn(v)) { G.mode = null; return; }
  if (v.phase === 'setup') G.mode = v.setup.need === 'camp' ? 'camp' : 'route';
  else if (v.phase === 'raiders') G.mode = 'raiders';
  else if (v.phase === 'main') {
    if (G.mode === 'raiders') G.mode = null;
    if (v.freeRoutes > 0 && !G.mode && !G.skipFree) G.mode = 'route';
    if (G.mode && !spotsFor(v, G.mode).length) G.mode = null;
  } else G.mode = null;
}

function autoSheet(v) {
  const me = v.me;
  const type = G.sheet && G.sheet.type;
  if (v.status !== 'playing') {
    if (!G.overShown) {
      G.overShown = true;
      G.sheet = { type: 'over' };
      setTimeout(() => sfx.win(), 200);
    }
    return;
  }
  if (v.phase === 'discard' && v.discard && v.discard[me] !== undefined) {
    if (type !== 'discard') { G.sheet = { type: 'discard' }; G.discard = emptyHand(R); }
    return;
  }
  if (type === 'discard') G.sheet = null;
  if (v.phase === 'steal' && v.turn === me) {
    if (type !== 'steal') G.sheet = { type: 'steal' };
    return;
  }
  if (type === 'steal') G.sheet = null;
  const t = v.trade;
  if (t && t.from !== me && !t.declined.includes(me)) {
    if (type !== 'offer' || G.sheet.id !== t.id) G.sheet = { type: 'offer', id: t.id };
    return;
  }
  if (type === 'offer') G.sheet = null;
  const mainOnly = ['build', 'trade', 'drop', 'market', 'end'];
  if (G.sheet && mainOnly.includes(G.sheet.type) && !(myTurn(v) && v.phase === 'main')) G.sheet = null;
}

// ------------------------------------------------------------------ events → feedback

function onEvents(v, ev) {
  const me = v.me;
  for (const e of ev) {
    switch (e.t) {
      case 'dice':
        rollDice();
        sfx.dice();
        break;
      case 'produce': {
        G.flash = new Set(e.hexes);
        setTimeout(() => { G.flash = new Set(); G.boardKey = ''; paint(); }, 1500);
        const g = e.gains[me];
        if (g && total(g)) {
          setTimeout(() => { toast(`${gainText(g)}`, 'gain'); sfx.gain(); }, 700);
        }
        break;
      }
      case 'raid':
        setTimeout(() => {
          toast(`${icon('dead')} RAID!`, 'big danger');
          sfx.raid();
          vibrate([70, 50, 70]);
        }, 600);
        break;
      case 'raiders':
        G.flash = new Set([e.hex]);
        setTimeout(() => { G.flash = new Set(); G.boardKey = ''; paint(); }, 1200);
        break;
      case 'steal':
        sfx.steal();
        if (e.to === me && e.res) toast(`You took ${rchip(e.res, 1)} from ${nameOf(v, e.from)}`);
        else if (e.from === me && e.res) toast(`${nameOf(v, e.to)} took your ${rchip(e.res, 1)}`, 'error');
        break;
      case 'build':
        G.newest = e;
        setTimeout(() => { if (G.newest === e) { G.newest = null; G.boardKey = ''; } }, 1300);
        if (e.what === 'stronghold') sfx.light(); else sfx.build();
        break;
      case 'buy':
        if (e.p === me && e.card) {
          const c = cardInfo(e.card);
          toast(`${miniCard(cardArt(R, e.card), 'tcard') || icon(c.icon)} New card: <b>${esc(c.name)}</b>${c.effect === 'point' ? ` (+${c.points || 1} point)` : '. Ready next turn.'}`);
        }
        break;
      case 'card':
        if (e.p !== me) toast(`${miniCard(cardArt(R, e.card), 'tcard') || icon(cardInfo(e.card).icon)} ${nameOf(v, e.p)} played <b>${esc(cardInfo(e.card).name)}</b>`);
        break;
      case 'market':
        if (e.p !== me) toast(`${nameOf(v, e.p)} ran the Black Market on ${rchip(e.res)} and got ${e.got}`, 'error');
        break;
      case 'bonus':
        if (e.p !== null) toast(`${R.bonuses[e.kind] ? miniCard(bonusArt(R, e.kind), 'tcard') : ''} ${nameOf(v, e.p)} has the <b>${esc(R.bonuses[e.kind] ? R.bonuses[e.kind].name : 'bonus')}</b>`);
        break;
      case 'traded':
        if (e.a === me || e.b === me) {
          sfx.trade();
          toast(`${icon('trade')} Deal done`);
          if (e.a === me && G.sheet && G.sheet.type === 'trade') resetDrafts();
        }
        break;
      case 'nodeal':
        if (e.p === me) toast('No takers on that one');
        break;
      case 'offer':
        if (e.p !== me) sfx.tap();
        break;
      case 'turn':
        if (e.p === me) {
          sfx.turn();
          vibrate(40);
          if (!(sess().kind === 'local' && sess().hotseat)) toast('Your turn', 'mine');
        }
        break;
      default:
        break;
    }
  }
}

function bannerIdent(v) {
  if (!v || v.status !== 'playing') return 'over';
  if (v.phase === 'setup') return `setup:${v.turn}:${setupRound(v)}`;
  return `turn:${v.round}:${v.turn}`;
}

function startAnnounce() {
  clearTimeout(G.bannerTimer);
  G.bannerAnnounce = true;
  G.bannerOut = false;
  G.bannerTimer = setTimeout(() => {
    G.bannerOut = true;
    const cur = view();
    if (cur) renderBanner(cur);
    G.bannerTimer = setTimeout(() => {
      G.bannerAnnounce = false;
      G.bannerOut = false;
      const later = view();
      if (later) renderBanner(later);
    }, 400);
  }, 2200);
}

function maybeAnnounce(v, fromCover = false) {
  if (TOUR.on) { G.bannerAnnounce = false; return; }
  if (!v || v.status !== 'playing') {
    clearTimeout(G.bannerTimer);
    G.bannerIdent = null;
    G.bannerAnnounce = false;
    G.bannerOut = false;
    return;
  }
  const ident = bannerIdent(v);
  if (!fromCover && ident === G.bannerIdent) return;
  if (!fromCover) G.bannerIdent = ident;
  if (G.coverFor) return;
  startAnnounce();
}

function renderBanner(v) {
  const el = $('g-banner');
  if (!el) return;
  const show = G.bannerAnnounce && v.status === 'playing' && !G.coverFor && (v.phase === 'setup' || v.phase === 'roll');
  if (!show) {
    el.hidden = true;
    el.className = 'turn-banner';
    el.innerHTML = '';
    return;
  }
  const { head, sub } = statusParts(v);
  const mine = myTurn(v);
  el.hidden = false;
  el.className = `turn-banner on${mine ? ' mine' : ''}${G.bannerOut ? ' out' : ''}`;
  el.innerHTML = `<div class="turn-banner-in"><b>${head}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
}

function rollDice() {
  G.rolling = true;
  setTimeout(() => { G.rolling = false; renderDice(view()); }, 750);
}

// ------------------------------------------------------------------ regions

function timerFor(v) {
  const s = sess();
  if (!s || s.kind !== 'online' || !s.deadlines || v.status !== 'playing') return null;
  const me = v.players[v.me];
  let pid = null;
  if (me && s.deadlines[me.id]) pid = me.id;
  else if (s.deadlines[v.players[v.turn].id]) pid = v.players[v.turn].id;
  if (!pid) return null;
  const left = Math.max(0, Math.round((s.deadlines[pid] - (Date.now() + s.offset)) / 1000));
  return left <= 60 ? left : null;
}

function setupRound(v) {
  return v.setup.step < v.players.length ? 1 : 2;
}

function raidDropLine(v, { waiting = true } = {}) {
  const need = v.discard || {};
  const parts = Object.keys(need).map((key) => {
    const j = +key;
    const n = need[j];
    const who = j === v.me ? 'You' : nameOf(v, j);
    const verb = j === v.me ? 'drop' : 'drops';
    return `${who} ${verb} ${n}`;
  });
  if (!parts.length) return waiting ? 'Waiting on the raid…' : '';
  return parts.join(' · ');
}

function statusParts(v) {
  const me = v.me;
  const curName = nameOf(v, v.turn);
  const mine = myTurn(v);
  const you = mine ? 'YOUR TURN' : `${curName}'s turn`;
  if (v.status !== 'playing') {
    return { head: nameOf(v, v.winner), sub: 'got the grid back on!' };
  }
  switch (v.phase) {
    case 'setup': {
      const round = setupRound(v);
      const label = `Setup round ${round} of 2`;
      if (!mine) {
        const doing = v.setup.need === 'camp' ? 'placing a camp' : 'placing a route';
        return { head: you, sub: `${label} — ${doing}` };
      }
      if (v.setup.need === 'camp') {
        const sub = round === 1
          ? `${label} — place a camp then a route`
          : `${label} — second camp pays out right away`;
        return { head: you, sub };
      }
      return { head: you, sub: `${label} — place a route touching that camp` };
    }
    case 'roll':
      return { head: you, sub: mine ? 'Roll the dice' : 'About to roll…' };
    case 'discard':
      return { head: 'RAID!', sub: raidDropLine(v) };
    case 'raiders':
      return { head: you, sub: mine ? 'Move the Raiders — tap a zone' : 'Moving the Raiders…' };
    case 'steal':
      return { head: you, sub: mine ? 'Pick who to rob' : 'Picking who to rob…' };
    case 'main':
      if (mine) {
        if (G.mode === 'camp') return { head: you, sub: 'Tap a spot for your camp' };
        if (G.mode === 'route') {
          const sub = v.freeRoutes > 0
            ? `Convoy: place ${v.freeRoutes} free route${v.freeRoutes > 1 ? 's' : ''}`
            : 'Tap a street for your route';
          return { head: you, sub };
        }
        if (G.mode === 'stronghold') return { head: you, sub: 'Tap a camp to make it a stronghold' };
        if (v.trade && v.trade.from === me) return { head: you, sub: 'Your offer is out…' };
        return { head: you, sub: 'Build, trade, or end your turn' };
      }
      if (v.trade && v.trade.from === v.turn) return { head: you, sub: 'Wants to trade…' };
      return { head: you, sub: '' };
    default:
      return { head: you, sub: '' };
  }
}

function renderStatus(v) {
  const el = $('g-status');
  if (!el) return;
  const t = timerFor(v);
  const mine = v.status === 'playing' && (myTurn(v) || (v.phase === 'discard' && v.discard && v.discard[v.me] !== undefined));
  const danger = v.phase === 'discard' || v.phase === 'raiders' || v.phase === 'steal';
  const { head, sub } = statusParts(v);
  el.className = `status${mine ? ' mine' : ''}${danger ? ' danger' : ''}`;
  el.style.setProperty('--pc', colorHex(v.players[v.turn].color));
  const timer = t !== null ? `<span class="timer${t <= 15 ? ' low' : ''}">${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</span>` : '';
  el.innerHTML = `<i class="dot"></i><span class="st-text"><b class="st-head">${head}</b>${sub ? `<span class="st-sub">${sub}</span>` : ''}</span>${timer}`;
}

function renderPlayers(v) {
  const s = sess();
  const room = s && s.kind === 'online' ? s.room : null;
  const online = (id) => !room || (room.players.find((p) => p.id === id) || {}).connected !== false;
  $('g-players').classList.toggle('many', v.players.length > 4);
  $('g-players').innerHTML = v.players.map((p, j) => {
    const active = v.status === 'playing' && j === v.turn;
    const won = v.status !== 'playing' && j === v.winner;
    return `<div class="pchip${active ? ' active' : ''}${j === v.me ? ' me' : ''}${won ? ' won' : ''}" style="--pc:${colorHex(p.color)}">
      <div class="pname"><i class="dot"></i><span>${esc(p.name)}</span>${p.isBot ? icon('cpu', 'mini') : ''}${!online(p.id) && !p.isBot ? '<em>away</em>' : ''}</div>
      <div class="pstats"><b class="pts">${p.points}</b><span class="st" title="Resource cards">${icon('cards')}${p.handCount}</span><span class="st" title="${esc(R.cardName)}s">${icon('radio')}${p.cardCount}</span>${v.longest === j ? `<span class="bonus" title="${esc(R.bonuses.longest.name)}">${icon('route')}</span>` : ''}${v.army === j ? `<span class="bonus" title="${esc(R.bonuses.army.name)}">${icon('shield')}</span>` : ''}</div>
    </div>`;
  }).join('');
}

function renderBoard(v) {
  const spots = G.mode ? spotsFor(v, G.mode) : [];
  const three = !!B3.board && want3D();
  const loading = !three && want3D() && !!B3.loading;
  const key = `${three}|${loading}|${v.seq}|${G.mode}|${spots.join(',')}|${[...G.flash].join(',')}|${G.newest ? `${G.newest.what}${G.newest.at}` : ''}`;
  const wrap = $('g-boardwrap');
  wrap.classList.toggle('zoom', G.zoom && !three);
  wrap.classList.toggle('picking', !!G.mode);
  wrap.classList.toggle('three', three);
  if (key === G.boardKey) return;
  G.boardKey = key;
  renderTools(three, loading);
  if (three) {
    $('g-board').innerHTML = '';
    B3.board.mount($('g-board3d'));
    B3.board.update(v, { mode: G.mode, spots, flash: G.flash, newest: G.newest });
  } else {
    if (B3.board) B3.board.unmount();
    $('g-board').innerHTML = boardSVG(v, { mode: G.mode, spots, flash: G.flash, newest: G.newest });
  }
}

function renderTools(three, loading) {
  const el = $('g-tools');
  if (!el) return;
  const can3D = hasWebGL() && !B3.failed;
  if (three) {
    el.innerHTML = `<button class="iconbtn" data-act="turn" aria-label="Turn the board">${icon('rotate')}</button>
      <button class="iconbtn" data-act="recenter" aria-label="Show the whole city">${icon('center')}</button>
      <button class="iconbtn viewbtn" data-act="view" aria-label="Switch to the flat map">${icon('map')}</button>`;
  } else {
    el.innerHTML = `${loading ? `<span class="loading3d"><i class="pulse"></i>3D city loading</span>` : ''}
      <button class="iconbtn zoombtn" data-act="zoom" aria-label="Zoom">${icon(G.zoom ? 'unzoom' : 'zoom')}</button>
      ${can3D && !loading ? `<button class="iconbtn viewbtn" data-act="view" aria-label="Switch to the 3D board">${icon('cube')}</button>` : ''}`;
  }
}

const PIP_POS = { 1: [[12, 12]], 2: [[7, 7], [17, 17]], 3: [[7, 7], [12, 12], [17, 17]], 4: [[7, 7], [17, 7], [7, 17], [17, 17]], 5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]], 6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]] };
const die = (n) => `<svg class="die" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5"/>${PIP_POS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join('')}</svg>`;

function renderDice(v) {
  const el = $('g-dice');
  if (!el || !v) return;
  if (!v.dice) { el.innerHTML = ''; return; }
  const d = G.rolling ? [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)] : v.dice;
  const sum = v.dice[0] + v.dice[1];
  el.className = `dice${G.rolling ? ' rolling' : ''}${sum === 7 && !G.rolling ? ' seven' : ''}`;
  el.innerHTML = `${die(d[0])}${die(d[1])}${G.rolling ? '' : `<b>${sum}</b>`}`;
  if (G.rolling) setTimeout(() => { if (G.rolling) renderDice(view()); }, 90);
}

function renderTicker(v) {
  const el = $('g-ticker');
  if (!el || !v) return;
  const last = v.log[v.log.length - 1];
  el.innerHTML = `<span>${last ? esc(last.text) : ''}</span>${icon('chat')}`;
  const u = $('g-unread');
  if (u) { u.textContent = G.unread ? String(G.unread) : ''; u.classList.toggle('on', G.unread > 0); }
}

function renderHand(v) {
  const p = v.players[v.me];
  const el = $('g-hand');
  if (!p || !p.hand) { el.innerHTML = ''; el.dataset.key = ''; return; }
  const h = p.hand;
  const key = `${R.id}|${R.res.join(',')}`;
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.style.setProperty('--n', R.res.length);
    el.innerHTML = R.res.map((r) => {
      const art = resArt(R, r);
      return `<div class="rcard${art ? ' has-art' : ''}" data-r="${r}" style="--rc:${rcol(r)}">${art ? `<img class="art" src="${art}" alt="" decoding="async">` : ''}${ric(r)}<b></b><small>${rname(r)}</small></div>`;
    }).join('');
  }
  for (const tile of el.children) {
    const n = h[tile.dataset.r] || 0;
    tile.querySelector('b').textContent = n;
    tile.classList.toggle('zero', !n);
  }
}

function hasPlayableCard(v) {
  if (!myTurn(v) || v.cardPlayed) return false;
  const p = v.players[v.me];
  if (!p) return false;
  return (p.cards || []).some((k) => {
    const c = cardInfo(k);
    if (!c || c.effect === 'point') return false;
    if (c.effect === 'knight') return v.phase === 'roll' || v.phase === 'main';
    return v.phase === 'main';
  });
}

function leftoverMoves(v) {
  const items = [];
  if (!v || !myTurn(v) || v.phase !== 'main') return items;
  const me = v.me;
  const p = v.players[me];
  const h = p.hand;
  const routes = routeSpotsFor(v, me).length;
  if (v.freeRoutes > 0 && p.left.route > 0 && routes) {
    items.push(`You have ${v.freeRoutes} free Convoy route${v.freeRoutes > 1 ? 's' : ''} left`);
  }
  const can = (k, spots) => p.left[k] > 0 && spots > 0 && canPay(h, pieceCost(k));
  if (can('route', routes) && v.freeRoutes === 0) items.push(`You can still build a ${pieceName('route')}`);
  if (can('camp', campSpotsFor(v, me).length)) items.push(`You can still build a ${pieceName('camp')}`);
  if (can('stronghold', strongholdSpotsFor(v, me).length)) items.push(`You can still upgrade a camp to a ${pieceName('stronghold')}`);
  if (v.deckCount > 0 && canPay(h, pieceCost('radio'))) items.push(`You can still buy a ${pieceName('radio')}`);
  return items;
}

function renderActions(v) {
  const el = $('g-actions');
  const p = v.players[v.me];
  const mine = myTurn(v);
  const nCards = p ? p.cards.length + p.fresh.length : 0;
  const pulseCards = hasPlayableCard(v) ? ' pulse' : '';
  const cardsBtn = `<button class="btn act${pulseCards}" data-act="cards">${icon('radio')}<span>Cards</span>${nCards ? `<i class="badge-n on">${nCards}</i>` : ''}</button>`;
  const endBtn = `<button class="btn act end" data-act="end">${icon('end')}<span>End turn</span></button>`;
  const prompt = (text, cls = '') => `<div class="act-prompt${cls ? ` ${cls}` : ''}">${text}</div>`;
  let html;
  if (v.status !== 'playing') {
    html = `<button class="btn primary wide" data-act="results">${icon('crown')} Results</button>`;
  } else if (v.phase === 'discard') {
    const need = v.discard && v.discard[v.me];
    html = need !== undefined
      ? prompt(`${icon('dead')}<span>Drop <b>${need}</b> card${need === 1 ? '' : 's'}</span>`, 'danger')
      : prompt(`${icon('dead')}<span>${esc(raidDropLine(v))}</span>`, 'danger');
  } else if (v.phase === 'raiders') {
    html = prompt(`${icon('dead')}<span>${mine ? 'Tap a zone to move the Raiders' : `${nameOf(v, v.turn)} is moving the Raiders…`}</span>`, 'danger');
  } else if (v.phase === 'steal') {
    html = prompt(`<span>${mine ? 'Pick who to rob' : `${nameOf(v, v.turn)} is picking who to rob…`}</span>`, 'danger');
  } else if (v.phase === 'setup') {
    const hint = myTurn(v)
      ? (v.setup.need === 'camp' ? 'Tap a glowing spot for your camp' : 'Tap a street touching that camp')
      : `${nameOf(v, v.turn)} is picking a spot…`;
    html = prompt(`<span>${hint}</span>`);
  } else if (mine && v.phase === 'roll') {
    html = `${cardsBtn}<button class="btn primary roll pulse" data-act="roll">${icon('dice')} Roll dice</button>`;
  } else if (G.mode && mine && v.phase === 'main') {
    html = `<button class="btn wide" data-act="cancel-mode">${icon('x')} ${v.freeRoutes > 0 && G.mode === 'route' ? 'Place them later' : 'Cancel'}</button>${endBtn}`;
  } else if (mine && v.phase === 'main') {
    const offerOut = v.trade && v.trade.from === v.me;
    html = `<button class="btn act" data-act="build">${icon('build')}<span>Build</span></button>
      <button class="btn act${offerOut ? ' lit' : ''}" data-act="trade">${icon('trade')}<span>Trade</span></button>
      ${cardsBtn}
      ${endBtn}`;
  } else {
    html = `${cardsBtn}${prompt(`<span>${nameOf(v, v.turn)}'s turn</span>`)}`;
  }
  el.innerHTML = html;
}

function renderCover(v) {
  const el = $('g-cover');
  if (!el) return;
  if (!G.coverFor || v.status !== 'playing') { el.className = 'cover'; el.innerHTML = ''; return; }
  const p = v.players[v.me];
  let why = 'Your turn.';
  if (v.phase === 'setup') why = 'Time to pick your spot.';
  else if (v.phase === 'discard') why = 'Raid! You have to drop some cards.';
  else if (v.trade && v.trade.from !== v.me) why = 'Somebody wants to trade with you.';
  el.className = 'cover on';
  el.style.setProperty('--pc', colorHex(p.color));
  el.innerHTML = `<div class="cover-in"><div class="tape"><span>PASS THE PHONE</span></div><div class="cover-name">${esc(p.name)}</div><p>${why}</p><button class="btn primary big" data-act="cover-ok">I'm ${esc(p.name)} · show my cards</button></div>`;
}

// ------------------------------------------------------------------ sheets

function renderSheet(v, force = false) {
  const host = $('g-sheet');
  if (!host) return;
  const sh = G.sheet;
  if (!sh) { host.innerHTML = ''; G.sheetKey = ''; return; }
  const fixed = ['discard', 'steal', 'offer'].includes(sh.type);
  let body = '';
  switch (sh.type) {
    case 'build': body = sheetBuild(v); break;
    case 'trade': body = sheetTrade(v); break;
    case 'cards': body = sheetCards(v); break;
    case 'discard': body = sheetDiscard(v); break;
    case 'steal': body = sheetSteal(v); break;
    case 'offer': body = sheetOffer(v); break;
    case 'drop': body = sheetDrop(v); break;
    case 'market': body = sheetMarket(v); break;
    case 'log': body = sheetLog(v); break;
    case 'menu': body = sheetMenu(v); break;
    case 'rules': body = `<h2>How to play</h2>${sess() && sess().kind === 'local' ? tourButton() : ''}${rulesHTML()}`; break;
    case 'end': body = sheetEnd(v); break;
    case 'over': body = sheetOver(v); break;
    default: body = '';
  }
  // Keep the chat box (and what's typed in it) when the log refreshes.
  if (sh.type === 'log' && !force && G.sheetKey === 'log' && $('log-list')) {
    $('log-list').outerHTML = logList(v);
    const tabs = $('log-tabs');
    if (tabs) tabs.outerHTML = logTabs();
    scrollLog();
    return;
  }
  const inner = `${fixed || sh.type === 'over' ? '' : `<button class="iconbtn sheet-x" data-act="close-sheet" aria-label="Close">${icon('x')}</button>`}${body}`;
  const open = host.querySelector('.sheet');
  if (open && G.sheetKey === sh.type) {
    // Same panel, new numbers: swap the contents only, so it doesn't slide in again.
    const top = open.scrollTop;
    open.innerHTML = inner;
    open.scrollTop = top;
  } else {
    host.innerHTML = `<div class="sheet-bg" ${fixed ? '' : 'data-act="close-sheet"'}></div><div class="sheet s-${sh.type}">${inner}</div>`;
  }
  G.sheetKey = sh.type;
  if (sh.type === 'log') scrollLog();
}

function sheetBuild(v) {
  const p = v.players[v.me];
  const h = p.hand;
  const free = v.freeRoutes > 0;
  const rows = [
    { k: 'route', name: pieceName('route'), pts: '', left: p.left.route, spots: routeSpotsFor(v, v.me).length, pay: free || canPay(h, pieceCost('route')), free },
    { k: 'camp', name: pieceName('camp'), pts: `${R.pieces.camp.points} point${R.pieces.camp.points === 1 ? '' : 's'}`, left: p.left.camp, spots: campSpotsFor(v, v.me).length, pay: canPay(h, pieceCost('camp')) },
    { k: 'stronghold', name: pieceName('stronghold'), pts: `${R.pieces.stronghold.points} points`, left: p.left.stronghold, spots: strongholdSpotsFor(v, v.me).length, pay: canPay(h, pieceCost('stronghold')) },
    { k: 'radio', name: pieceName('radio'), pts: 'draw one', left: v.deckCount, spots: 1, pay: canPay(h, pieceCost('radio')) },
  ];
  const why = (r) => {
    if (r.left <= 0) return r.k === 'radio' ? 'Sold out' : 'All used';
    if (!r.spots) return r.k === 'camp' ? 'No spot' : r.k === 'stronghold' ? 'No camp' : 'No room';
    if (!r.pay) return 'Need cards';
    return '';
  };
  return `<h2>Build</h2>
  <div class="build-list">${rows.map((r) => {
    const no = why(r);
    return `<div class="build-row${no ? ' off' : ''}">
      <div class="bpic">${pieceIcon(r.k, colorHex(p.color))}</div>
      <div class="binfo"><b>${r.name}</b><small>${r.pts}${r.k !== 'radio' ? `${r.pts ? ' · ' : ''}${r.left} left` : ''}</small>
        <div class="bcost">${r.free ? `<span class="free">FREE ×${v.freeRoutes}</span>` : costChips(pieceCost(r.k), h)}</div>
        ${r.k === 'camp' && !r.spots && r.left > 0 ? '<small class="why">Build a route 2 streets out from your camps first.</small>' : ''}</div>
      <button class="btn ${no ? '' : 'primary'}" data-act="pick-build" data-k="${r.k}" ${no ? 'disabled' : ''}>${no ? esc(no) : r.k === 'radio' ? 'Buy' : 'Build'}</button>
    </div>`;
  }).join('')}</div>`;
}

function pieceIcon(k, c) {
  if (k === 'route') return `<svg viewBox="0 0 40 40"><line x1="8" y1="31" x2="32" y2="9" stroke="#000" stroke-width="10" stroke-linecap="round"/><line x1="8" y1="31" x2="32" y2="9" stroke="${c}" stroke-width="6" stroke-linecap="round"/></svg>`;
  if (k === 'camp') return `<svg viewBox="-20 -20 40 40"><path d="M-12 11V-.5L0-11l12 10.5V11z" fill="${c}" stroke="#05060a" stroke-width="2" stroke-linejoin="round"/><rect x="-3.6" y="3" width="7.2" height="8" rx="1" fill="#fff3b0"/></svg>`;
  if (k === 'stronghold') return `<svg viewBox="-20 -20 40 40"><path fill="${c}" stroke="#05060a" stroke-width="2" d="M-15 13V-2h5v-5h5v-7h10v7h5v5h5v15z"/><g fill="#fff3b0"><rect x="-2.5" y="-10" width="5" height="4"/><rect x="-10.5" y="2" width="5" height="4"/><rect x="-2.5" y="2" width="5" height="4"/><rect x="5.5" y="2" width="5" height="4"/></g></svg>`;
  return miniCard(backArt('radio'), 'bpic-card') || `<span class="radio-ic">${icon('radio')}</span>`;
}

function sheetTrade(v) {
  const me = v.me;
  const p = v.players[me];
  const h = p.hand;
  const s = sess();
  const tabs = `<div class="tabs"><button class="${G.tradeTab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">With the supply</button><button class="${G.tradeTab === 'crews' ? 'on' : ''}" data-act="trade-tab" data-tab="crews">With crews</button></div>`;
  if (G.tradeTab === 'supply') {
    const give = G.bankGive;
    const rate = give ? rateFor(v, me, give) : null;
    return `<h2>Trade</h2>${tabs}
      <p class="label">You give</p>
      <div class="rgrid" style="--n:${R.res.length}">${R.res.map((r) => {
        const rt = rateFor(v, me, r);
        return `<button class="rpick${give === r ? ' on' : ''}" style="--rc:${rcol(r)}" data-act="bank-give" data-r="${r}" ${h[r] >= rt ? '' : 'disabled'}>${ric(r)}<b>${rt}</b><small>have ${h[r]}</small></button>`;
      }).join('')}</div>
      <p class="label">You get 1</p>
      <div class="rgrid" style="--n:${R.res.length}">${R.res.map((r) => `<button class="rpick${G.bankGet === r ? ' on' : ''}" style="--rc:${rcol(r)}" data-act="bank-get" data-r="${r}" ${v.bank[r] > 0 && r !== give ? '' : 'disabled'}>${ric(r)}<small>${rname(r)}</small></button>`).join('')}</div>
      <button class="btn primary big" data-act="bank-go" ${give && G.bankGet && G.bankGet !== give && h[give] >= rate ? '' : 'disabled'}>${give && G.bankGet ? `Trade ${rate} ${rname(give)} → 1 ${rname(G.bankGet)}` : 'Pick what to give and get'}</button>
      <p class="hint">Trading posts you've built on lower your rate: ${R.config.anyPortRate} for 1 on anything, or ${R.config.portRate} for 1 on one resource.</p>`;
  }
  const t = v.trade;
  if (t && t.from === me) {
    const others = v.players.map((q, j) => ({ q, j })).filter(({ j }) => j !== me);
    return `<h2>Trade</h2>${tabs}
      <div class="offer-box"><div><span class="label">You give</span>${bundleChips(t.give)}</div><div><span class="label">You want</span>${bundleChips(t.want)}</div></div>
      <div class="answers">${others.map(({ q, j }) => `<div class="ans" style="--pc:${colorHex(q.color)}"><i class="dot"></i>${esc(q.name)}<em>${t.declined.includes(j) ? 'passed' : 'thinking…'}</em></div>`).join('')}</div>
      <button class="btn big" data-act="offer-cancel">${icon('x')} Cancel offer</button>`;
  }
  const step = (side, r) => {
    const n = G.trade[side][r];
    const max = side === 'give' ? h[r] : 9;
    return `<div class="stepper" style="--rc:${rcol(r)}">${ric(r)}<button data-act="step" data-side="${side}" data-r="${r}" data-d="-1" ${n > 0 ? '' : 'disabled'}>${icon('minus')}</button><b>${n}</b><button data-act="step" data-side="${side}" data-r="${r}" data-d="1" ${n < max ? '' : 'disabled'}>${icon('plus')}</button></div>`;
  };
  const ready = total(G.trade.give) > 0 && total(G.trade.want) > 0 && R.res.every((r) => !(G.trade.give[r] && G.trade.want[r]));
  const hot = s.kind === 'local' && s.hotseat;
  return `<h2>Trade</h2>${tabs}
    <div class="trade-cols"><div><p class="label">You give</p>${R.res.map((r) => step('give', r)).join('')}</div><div><p class="label">You want</p>${R.res.map((r) => step('want', r)).join('')}</div></div>
    ${hot
    ? `<p class="label">Shake on it with</p><div class="deal-with">${v.players.map((q, j) => (j === me ? '' : `<button class="btn" style="--pc:${colorHex(q.color)}" data-act="deal" data-j="${j}" ${ready ? '' : 'disabled'}><i class="dot"></i>${esc(q.name)}</button>`)).join('')}</div>`
    : `<button class="btn primary big" data-act="offer-send" ${ready ? '' : 'disabled'}>Offer it to everyone</button>`}`;
}

function sheetCards(v) {
  const p = v.players[v.me];
  const mine = myTurn(v);
  const ready = {};
  for (const c of p.cards) ready[c] = (ready[c] || 0) + 1;
  const fresh = {};
  for (const c of p.fresh) fresh[c] = (fresh[c] || 0) + 1;
  const canPlay = (k) => {
    const c = cardInfo(k);
    if (!mine || v.cardPlayed || c.effect === 'point' || !ready[k]) return false;
    if (c.effect === 'knight') return v.phase === 'roll' || v.phase === 'main';
    return v.phase === 'main';
  };
  const keys = Object.keys(R.cards).filter((k) => ready[k] || fresh[k]);
  const title = `${esc(R.cardName)}s`;
  if (!keys.length) {
    return `<h2>${title}</h2><div class="deck-empty">${miniCard(backArt('radio'), 'back')}<p>None yet. Pick one up for ${costChips(R.cardCost)} from Build.</p></div>`;
  }
  return `<h2>${title}</h2>
    ${v.cardPlayed && mine ? '<p class="hint">You already played a card this turn.</p>' : ''}
    <div class="deck">${keys.map((k) => {
      const c = cardInfo(k);
      const n = (ready[k] || 0) + (fresh[k] || 0);
      const point = c.effect === 'point';
      const art = cardArt(R, k);
      const pts = c.points || 1;
      return `
      <div class="gcard">
        <div class="gface${art ? '' : ' no-art'}">${art ? `<img class="art" src="${art}" alt="" decoding="async">` : `<span class="gic">${icon(c.icon)}</span>`}
          ${n > 1 ? `<span class="gnum">×${n}</span>` : ''}
          <div class="gtext"><b>${esc(c.name)}</b><small>${esc(c.text)}</small></div>
        </div>
        ${fresh[k] && !point ? `<em class="gnew">${fresh[k]} new · ready next turn</em>` : ''}
        ${point ? `<span class="ctag">+${pts} point${pts > 1 ? 's' : ''} each · kept secret</span>` : `<button class="btn ${canPlay(k) ? 'primary' : ''}" data-act="play" data-card="${esc(k)}" ${canPlay(k) ? '' : 'disabled'}>Play</button>`}
      </div>`;
    }).join('')}</div>`;
}

function sheetDiscard(v) {
  const need = v.discard[v.me];
  const h = v.players[v.me].hand;
  const n = total(G.discard);
  return `<h2 class="danger">${icon('dead')} Raid!</h2>
    <p>You're holding ${total(h)} cards. Drop <b>${need}</b> of them.</p>
    <div class="discard-list">${R.res.map((r) => `<div class="stepper" style="--rc:${rcol(r)}">${ric(r)}<small>${h[r]}</small><button data-act="dstep" data-r="${r}" data-d="-1" ${G.discard[r] > 0 ? '' : 'disabled'}>${icon('minus')}</button><b>${G.discard[r]}</b><button data-act="dstep" data-r="${r}" data-d="1" ${G.discard[r] < h[r] && n < need ? '' : 'disabled'}>${icon('plus')}</button></div>`).join('')}</div>
    <button class="btn primary big" data-act="discard-go" ${n === need ? '' : 'disabled'}>Drop ${n} / ${need}</button>`;
}

function sheetSteal(v) {
  return `<h2>Who are you robbing?</h2>
    <div class="steal-list">${(v.stealFrom || []).map((j) => {
      const q = v.players[j];
      return `<button class="btn big" style="--pc:${colorHex(q.color)}" data-act="steal" data-j="${j}"><i class="dot"></i>${esc(q.name)}<span class="steal-hand">${miniCard(backArt('resource'), 'sback')}<small>${q.handCount} card${q.handCount === 1 ? '' : 's'}</small></span></button>`;
    }).join('')}</div>`;
}

function sheetOffer(v) {
  const t = v.trade;
  if (!t) return '';
  const from = v.players[t.from];
  const h = v.players[v.me].hand;
  const can = canPay(h, t.want);
  return `<h2><i class="dot" style="--pc:${colorHex(from.color)}"></i>${esc(from.name)} wants to trade</h2>
    <div class="offer-box"><div><span class="label">You get</span>${bundleChips(t.give)}</div><div><span class="label">You give</span>${bundleChips(t.want)}</div></div>
    <div class="row2">
      <button class="btn big" data-act="decline">Pass</button>
      <button class="btn primary big" data-act="accept" ${can ? '' : 'disabled'}>${can ? 'Deal' : "You don't have it"}</button>
    </div>`;
}

// "Pick n resources" for a plenty-type card (n can repeat), or one for a monopoly.
function sheetDrop(v) {
  const c = cardInfo(G.sheet.card);
  const n = c.n || 2;
  const picks = G.drop;
  return `<h2>${icon(c.icon)} ${esc(c.name)}</h2><p>Pick any ${n} resources (the same one more than once is fine).</p>
    <div class="rgrid" style="--n:${R.res.length}">${R.res.map((r) => {
      const k = picks.filter((x) => x === r).length;
      return `<button class="rpick${k ? ' on' : ''}" style="--rc:${rcol(r)}" data-act="drop-pick" data-r="${r}" ${v.bank[r] > k && picks.length < n ? '' : 'disabled'}>${ric(r)}<small>${rname(r)}</small>${k ? `<b>${k}</b>` : ''}</button>`;
    }).join('')}</div>
    <div class="row2"><button class="btn" data-act="drop-clear" ${picks.length ? '' : 'disabled'}>Clear</button><button class="btn primary" data-act="drop-go" ${picks.length === n ? '' : 'disabled'}>Take them</button></div>`;
}

function sheetMarket(v) {
  const c = cardInfo(G.sheet.card);
  return `<h2>${icon(c.icon)} ${esc(c.name)}</h2><p>${esc(c.text)}</p>
    <div class="rgrid" style="--n:${R.res.length}">${R.res.map((r) => `<button class="rpick${G.market === r ? ' on' : ''}" style="--rc:${rcol(r)}" data-act="market-pick" data-r="${r}">${ric(r)}<small>${rname(r)}</small></button>`).join('')}</div>
    <button class="btn primary big" data-act="market-go" ${G.market ? '' : 'disabled'}>Collect ${G.market ? rname(G.market) : ''}</button>`;
}

function logTabs() {
  const s = sess();
  if (!s || s.kind !== 'online') return '<div id="log-tabs"></div>';
  return `<div class="tabs" id="log-tabs"><button class="${G.logTab === 'log' ? 'on' : ''}" data-act="log-tab" data-tab="log">Game log</button><button class="${G.logTab === 'chat' ? 'on' : ''}" data-act="log-tab" data-tab="chat">Chat${G.unread ? ` (${G.unread})` : ''}</button></div>`;
}

function logList(v) {
  if (G.logTab === 'chat') {
    return `<div class="log-list" id="log-list">${G.chat.length ? G.chat.map((m) => `<p><b style="color:${colorHex(m.color)}">${esc(m.name)}</b> ${esc(m.text)}</p>`).join('') : '<p class="muted">No messages yet. Say what you need.</p>'}</div>`;
  }
  return `<div class="log-list" id="log-list">${v.log.map((l) => `<p>${esc(l.text)}</p>`).join('')}</div>`;
}

function sheetLog(v) {
  const s = sess();
  const chat = s && s.kind === 'online' && G.logTab === 'chat';
  if (chat) G.unread = 0;
  return `<h2>${chat ? 'Chat' : 'What happened'}</h2>${logTabs()}${logList(v)}
    ${chat ? `<form class="chat-form" data-form="chat"><input id="chat-in" maxlength="140" placeholder="Need water, got fuel…" autocomplete="off"><button class="btn primary" type="submit">Send</button></form>` : ''}`;
}

function scrollLog() {
  const el = $('log-list');
  if (el) el.scrollTop = el.scrollHeight;
}

function sheetMenu(v) {
  const s = sess();
  if (G.sheet.confirm) {
    return `<h2>Leave this game?</h2>
      <p>${s.kind === 'online' ? 'Your seat stays open for a while. Open the invite link again to get back in.' : 'Your game is saved. You can resume it from the home screen.'}</p>
      <div class="row2"><button class="btn" data-act="menu">Stay</button><button class="btn danger" data-act="leave-confirm">Leave</button></div>`;
  }
  return `<h2>Menu</h2>
    <div class="menu-list">
      <button class="btn" data-act="rules">${icon('info')} How to play</button>
      ${s.kind === 'local' ? `<button class="btn" data-act="tour-start">${icon('dice')} Walkthrough</button>` : ''}
      <button class="btn" data-act="sound">${icon(isMuted() ? 'mute' : 'sound')} Sound: ${isMuted() ? 'off' : 'on'}</button>
      ${hasWebGL() && !B3.failed ? `<button class="btn" data-act="view">${icon(want3D() ? 'cube' : 'map')} Board: ${want3D() ? '3D city' : 'flat map'}</button>` : ''}
      ${s.kind === 'local' && !s.hotseat ? `<button class="btn" data-act="speed">${icon('bolt')} CPU speed: ${s.speed > 1 ? 'fast' : 'normal'}</button>` : ''}
      ${s.kind === 'online' ? `<button class="btn" data-act="copy">${icon('copy')} Copy invite link</button>` : ''}
      <button class="btn danger" data-act="leave-game">${icon('home')} Leave game</button>
    </div>`;
}

const plural = (n, word) => `${n} ${esc(word.toLowerCase())}${n === 1 ? '' : 's'}`;

function sheetEnd(v) {
  const items = leftoverMoves(v);
  return `<h2>End your turn?</h2>
    <p>You can still make a move:</p>
    <ul class="end-left">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    <div class="row2">
      <button class="btn big" data-act="end-keep">Keep playing</button>
      <button class="btn primary big" data-act="end-confirm">End turn</button>
    </div>`;
}

function sheetOver(v) {
  const s = sess();
  const rows = v.players.map((p, j) => {
    const camps = v.verts.filter((b) => b && b.p === j && b.lvl === 1).length;
    const strong = v.verts.filter((b) => b && b.p === j && b.lvl === 2).length;
    const blocks = [...(p.cards || []), ...(p.fresh || [])].filter((c) => cardInfo(c).effect === 'point').length;
    return { p, j, camps, strong, blocks, pts: p.points };
  }).sort((a, b) => b.pts - a.pts);
  const w = v.players[v.winner];
  const isHost = s.kind === 'online' && s.room && s.room.hostId === s.pid;
  return `<div class="over-head" style="--pc:${colorHex(w.color)}">
      <div class="tape"><span>LIGHTS ON</span></div>
      <h2>${esc(w.name)}</h2><p>got the grid back on and runs the city.</p>
    </div>
    <div class="standings">${rows.map((r, k) => `
      <div class="stand${r.j === v.winner ? ' win' : ''}" style="--pc:${colorHex(r.p.color)}">
        <span class="rank">${k + 1}</span><i class="dot"></i><b class="nm">${esc(r.p.name)}</b>
        <small>${plural(r.camps, R.pieces.camp.name)} · ${plural(r.strong, R.pieces.stronghold.name)}${v.longest === r.j ? ` · ${esc(R.bonuses.longest.name.toLowerCase())}` : ''}${v.army === r.j ? ` · ${esc(R.bonuses.army.name.toLowerCase())}` : ''}${r.blocks ? ` · ${r.blocks} secret point card${r.blocks > 1 ? 's' : ''}` : ''}</small>
        <b class="pts">${r.pts}</b>
      </div>`).join('')}</div>
    <div class="row2">
      ${s.kind === 'online'
    ? (isHost ? `<button class="btn primary big" data-act="rematch">Play again</button>` : '<p class="waiting"><span class="pulse"></span>Waiting on the host…</p>')
    : `<button class="btn primary big" data-act="rematch">Play again</button>`}
      <button class="btn big" data-act="home">${icon('home')} Home</button>
    </div>
    <button class="link" data-act="close-sheet">See the final map</button>`;
}

// ================================================================== taps

async function send(move) {
  const s = sess();
  if (!s || G.busy) return { ok: false };
  G.busy = true;
  let r;
  try { r = await s.send(move); } finally { G.busy = false; }
  if (!r.ok && r.error) {
    toast(esc(r.error), 'error');
    sfx.error();
  }
  return r;
}

function openSheet(type, extra = {}) {
  G.sheet = { type, ...extra };
  renderSheet(view(), true);
}

function closeSheet() {
  G.sheet = null;
  renderSheet(view());
}

const ACTIONS = {
  // home
  create: () => goOnline('create'),
  join: () => goOnline('join', ($('code')?.value || '').toUpperCase().trim()),
  'join-invite': () => goOnline('join', INVITE),
  practice: () => { readName(); S.panel = 'practice'; renderHomePanel(); },
  pass: () => {
    const n = readName();
    if (n && !S.pass[0]) S.pass[0] = n;
    S.panel = 'pass';
    renderHomePanel();
  },
  rules: () => {
    if (S.screen === 'game') openSheet('rules');
    else { S.panel = 'rules'; renderHomePanel(); }
  },
  'close-panel': () => { S.panel = null; renderHomePanel(); },
  'tour-start': () => startTour(),
  'tour-later': () => closeTourOffer(),
  'tour-next': () => tourGo(TOUR.i + 1),
  'tour-back': () => tourGo(TOUR.i - 1),
  'tour-skip': () => endTour(),
  'tour-done': () => endTour(),
  'tour-play': () => endTour('practice'),
  cpus: (el) => { S.cpus = Number(el.dataset.n); renderHomePanel(); },
  map: (el) => { S.map = el.dataset.id; store.set('gd.map', S.map); renderHomePanel(); },
  'room-map': async (el) => {
    const r = await sess().setRules(el.dataset.id);
    if (!r.ok && r.error) toast(esc(r.error), 'error');
  },
  'pass-add': () => { if (S.pass.length < getRules(S.map).players.max) S.pass.push(''); renderHomePanel(); },
  'pass-remove': (el) => { S.pass.splice(Number(el.dataset.i), 1); renderHomePanel(); },
  'start-practice': () => {
    const name = readName() || 'You';
    const colors = shuffled(PLAYER_COLORS.map((c) => c.id));
    const seats = [{ id: 'you', name, color: colors[0] }];
    fitCounts();
    pickBotNames(S.cpus, [name]).forEach((b, k) => seats.push({ id: `cpu${k}`, name: b, color: colors[k + 1], isBot: true }));
    clearSaved();
    startLocal(new LocalGame({ seats: shuffled(seats), rules: S.map }));
  },
  'start-pass': () => {
    fitCounts();
    const names = S.pass.map((n, k) => (n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || `Player ${k + 1}`);
    const seats = names.map((n, k) => ({ id: `p${k}`, name: n, color: PLAYER_COLORS[k].id }));
    clearSaved();
    startLocal(new LocalGame({ seats, hotseat: true, rules: S.map }));
  },
  resume: () => {
    const saved = loadSaved();
    if (!saved) { renderHome(); return; }
    startLocal(new LocalGame({ saved }));
  },

  // lobby
  'leave-room': () => exitToHome(),
  copy: async () => {
    const s = sess();
    if (!s || s.kind !== 'online') return;
    toast((await copyText(inviteLink(s.code))) ? `${icon('check')} Invite link copied` : 'Copy failed. The code is ' + esc(s.code));
  },
  share: async () => {
    const s = sess();
    if (!s || s.kind !== 'online') return;
    const url = inviteLink(s.code);
    if (navigator.share) {
      try { await navigator.share({ title: 'Grid Down', text: `The grid is down. Join my crew in room ${s.code}:`, url }); return; } catch { /* cancelled */ }
    }
    toast((await copyText(url)) ? `${icon('check')} Invite link copied. Paste it in a text.` : esc(url));
  },
  addbot: async () => { const r = await sess().addBot(); if (!r.ok && r.error) toast(esc(r.error), 'error'); },
  kick: async (el) => { await sess().kick(el.dataset.id); },
  start: async () => { const r = await sess().start(); if (!r.ok && r.error) toast(esc(r.error), 'error'); },

  // game
  menu: () => openSheet('menu'),
  log: () => { openSheet('log'); },
  'log-tab': (el) => { G.logTab = el.dataset.tab; renderSheet(view(), true); renderTicker(view()); },
  view: () => {
    const to3D = !(B3.board && want3D());
    store.set('gd.view', to3D ? '3d' : '2d');
    G.zoom = false;
    G.boardKey = '';
    if (to3D) start3D();
    paint();
    if (G.sheet && G.sheet.type === 'menu') renderSheet(view(), true);
  },
  turn: () => { if (B3.board) B3.board.turn(1); },
  recenter: () => { if (B3.board) B3.board.resetView(); },
  zoom: () => {
    G.zoom = !G.zoom;
    const wrap = $('g-boardwrap');
    wrap.classList.toggle('zoom', G.zoom);
    const btn = wrap.querySelector('.zoombtn');
    if (btn) btn.innerHTML = icon(G.zoom ? 'unzoom' : 'zoom');
    if (G.zoom) requestAnimationFrame(() => { wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2; wrap.scrollTop = (wrap.scrollHeight - wrap.clientHeight) / 2; });
  },
  roll: () => send({ type: 'ROLL' }),
  build: () => openSheet('build'),
  trade: () => { resetDrafts(); openSheet('trade'); },
  cards: () => openSheet('cards'),
  end: () => {
    const v = view();
    if (v && leftoverMoves(v).length) { openSheet('end'); return; }
    G.mode = null;
    G.skipFree = false;
    return send({ type: 'END_TURN' });
  },
  'end-keep': () => closeSheet(),
  'end-confirm': async () => {
    G.mode = null;
    G.skipFree = false;
    closeSheet();
    await send({ type: 'END_TURN' });
  },
  'cancel-mode': () => { if (view().freeRoutes > 0 && G.mode === 'route') G.skipFree = true; G.mode = null; paint(); },
  'pick-build': async (el) => {
    const k = el.dataset.k;
    if (k === 'radio') {
      const r = await send({ type: 'BUY_CARD' });
      if (r.ok) closeSheet();
      return;
    }
    G.skipFree = false;
    G.mode = k;
    G.sheet = null;
    paint();
  },
  'close-sheet': () => closeSheet(),
  'trade-tab': (el) => { G.tradeTab = el.dataset.tab; renderSheet(view(), true); },
  'bank-give': (el) => { G.bankGive = G.bankGive === el.dataset.r ? null : el.dataset.r; if (G.bankGet === G.bankGive) G.bankGet = null; renderSheet(view(), true); },
  'bank-get': (el) => { G.bankGet = G.bankGet === el.dataset.r ? null : el.dataset.r; renderSheet(view(), true); },
  'bank-go': async () => {
    const r = await send({ type: 'BANK_TRADE', give: G.bankGive, get: G.bankGet });
    if (r.ok) {
      sfx.trade();
      const v = view();
      if (G.bankGive && v.players[v.me].hand[G.bankGive] < rateFor(v, v.me, G.bankGive)) G.bankGive = null;
      G.bankGet = null;
      renderSheet(view(), true);
    }
  },
  step: (el) => {
    const { side, r } = el.dataset;
    const v = view();
    const max = side === 'give' ? v.players[v.me].hand[r] : 9;
    G.trade[side][r] = Math.max(0, Math.min(max, G.trade[side][r] + Number(el.dataset.d)));
    const other = side === 'give' ? 'want' : 'give';
    if (G.trade[side][r] > 0) G.trade[other][r] = 0;
    renderSheet(v, true);
  },
  'offer-send': () => send({ type: 'OFFER', give: G.trade.give, want: G.trade.want }),
  'offer-cancel': async () => { await send({ type: 'CANCEL_OFFER' }); },
  deal: async (el) => {
    const r = await send({ type: 'DEAL', with: Number(el.dataset.j), give: G.trade.give, want: G.trade.want });
    if (r.ok) { resetDrafts(); closeSheet(); }
  },
  accept: async () => { const v = view(); const r = await send({ type: 'ACCEPT', id: v.trade && v.trade.id }); if (r.ok) closeSheet(); },
  decline: async () => { const v = view(); await send({ type: 'DECLINE', id: v.trade && v.trade.id }); G.sheet = null; paint(); },
  play: async (el) => {
    const card = el.dataset.card;
    const fx = cardInfo(card).effect;
    if (fx === 'plenty') { G.drop = []; openSheet('drop', { card }); return; }
    if (fx === 'monopoly') { G.market = null; openSheet('market', { card }); return; }
    const r = await send({ type: 'PLAY_CARD', card });
    if (r.ok) { G.sheet = null; G.skipFree = false; paint(); }
  },
  'drop-pick': (el) => { if (G.drop.length < (cardInfo(G.sheet.card).n || 2)) G.drop.push(el.dataset.r); renderSheet(view(), true); },
  'drop-clear': () => { G.drop = []; renderSheet(view(), true); },
  'drop-go': async () => {
    const r = await send({ type: 'PLAY_CARD', card: G.sheet.card, picks: G.drop });
    if (r.ok) closeSheet();
  },
  'market-pick': (el) => { G.market = el.dataset.r; renderSheet(view(), true); },
  'market-go': async () => {
    const r = await send({ type: 'PLAY_CARD', card: G.sheet.card, res: G.market });
    if (r.ok) closeSheet();
  },
  dstep: (el) => {
    const r = el.dataset.r;
    const v = view();
    const need = v.discard ? v.discard[v.me] : 0;
    const next = G.discard[r] + Number(el.dataset.d);
    if (next < 0 || next > v.players[v.me].hand[r]) return;
    if (Number(el.dataset.d) > 0 && total(G.discard) >= need) return;
    G.discard[r] = next;
    renderSheet(v, true);
  },
  'discard-go': async () => {
    const r = await send({ type: 'DISCARD', give: G.discard });
    if (r.ok) { G.discard = emptyHand(R); G.sheet = null; paint(); }
  },
  steal: async (el) => {
    const r = await send({ type: 'STEAL', target: Number(el.dataset.j) });
    if (r.ok) { G.sheet = null; paint(); }
  },
  'cover-ok': () => { G.coverFor = null; maybeAnnounce(view(), true); paint(); },
  results: () => openSheet('over'),
  rematch: async () => {
    const s = sess();
    if (s.kind === 'online') {
      const r = await s.rematch();
      if (!r.ok && r.error) toast(esc(r.error), 'error');
      return;
    }
    const next = s.rematch();
    startLocal(next);
  },
  home: () => exitToHome(),
  sound: () => { setMuted(!isMuted()); unlock(); renderSheet(view(), true); },
  speed: () => { const s = sess(); s.speed = s.speed > 1 ? 1 : 2.2; renderSheet(view(), true); },
  'leave-game': () => { G.sheet = { type: 'menu', confirm: true }; renderSheet(view(), true); },
  'leave-confirm': () => exitToHome(),
};

// A tap on a glowing spot, from either board. kind: 'v' intersection, 'e' street, 'h' zone.
function boardAction(kind, id) {
  const v = view();
  if (!v || !myTurn(v) || S.screen !== 'game') return;
  unlock();
  if (kind === 'v') {
    if (v.phase === 'setup') send({ type: 'PLACE_CAMP', v: id });
    else if (G.mode === 'camp' || G.mode === 'stronghold') build(G.mode, id);
  } else if (kind === 'e') {
    if (v.phase === 'setup') send({ type: 'PLACE_ROUTE', e: id });
    else build('route', id);
  } else if (kind === 'h') {
    send({ type: 'MOVE_RAIDERS', hex: id });
  }
}

function onBoardTap(target) {
  const d = target.dataset;
  if (d.v !== undefined) boardAction('v', Number(d.v));
  else if (d.e !== undefined) boardAction('e', Number(d.e));
  else if (d.h !== undefined) boardAction('h', Number(d.h));
}

async function build(what, at) {
  const r = await send({ type: 'BUILD', what, at });
  if (r.ok) {
    const v = view();
    G.mode = what === 'route' && v.freeRoutes > 0 ? 'route' : null;
    paint();
  }
}

document.addEventListener('click', (e) => {
  unlock();
  const s = S.session;
  if (s && s.kind === 'online') s.poke();
  const spot = e.target.closest('[data-v],[data-e],[data-h]');
  if (spot && spot.closest('#g-board')) {
    onBoardTap(spot);
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-form="chat"]');
  if (!f) return;
  e.preventDefault();
  const input = $('chat-in');
  const text = (input?.value || '').trim();
  const s = sess();
  if (!text || !s || s.kind !== 'online') return;
  s.chat(text);
  input.value = '';
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'name') store.set('gd.name', e.target.value.trim().slice(0, 14));
  if (e.target.id === 'code') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (e.target.dataset && e.target.dataset.pass !== undefined) S.pass[Number(e.target.dataset.pass)] = e.target.value;
});

document.addEventListener('keydown', (e) => {
  if (TOUR.on) {
    if (e.key === 'Escape') endTour();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { if (TOUR.i < TOUR_STEPS.length - 1) tourGo(TOUR.i + 1); }
    else if (e.key === 'ArrowLeft') tourGo(TOUR.i - 1);
    e.preventDefault();
    return;
  }
  if (e.key === 'Enter' && e.target.id === 'code') ACTIONS.join();
  if (e.key === 'Escape' && S.screen === 'game' && G.sheet && !['discard', 'steal', 'offer', 'over'].includes(G.sheet.type)) closeSheet();
});

document.addEventListener('visibilitychange', () => {
  const s = S.session;
  if (document.visibilityState === 'visible' && s && s.kind === 'online') s.poke();
});

// Online turn timers tick once a second.
setInterval(() => {
  const s = S.session;
  if (S.screen === 'game' && s && s.kind === 'online' && s.deadlines) renderStatus(s.view());
}, 1000);

// ================================================================== WALKTHROUGH

// A guided tour on a scripted Practice board: coach marks point at the real screens (see
// ui/tutorial.js for the steps). It never saves, never touches a saved game, and never
// changes how a real game plays.

const TOUR = { on: false, i: 0, data: null, timers: [] };
const TOUR_KEY = 'gd.tour';

const tourButton = () => `<button class="btn primary big tour-cta" data-act="tour-start">${icon('dice')} Take the walkthrough</button>`;

function tourOffer() {
  if (store.get(TOUR_KEY) || INVITE || TOUR.on || document.getElementById('tour-offer')) return;
  store.set(TOUR_KEY, 'offered');
  const host = document.createElement('div');
  host.id = 'tour-offer';
  host.innerHTML = `<div class="sheet-bg" data-act="tour-later"></div>
    <div class="sheet s-tour">
      <h2>${icon('dice')} New to Grid Down?</h2>
      <p>Take a 1-minute walkthrough on a practice board: how turns, rolls, raids, trades and building work. You can skip it any time.</p>
      <div class="row2"><button class="btn big" data-act="tour-later">Maybe later</button><button class="btn primary big" data-act="tour-start">Show me</button></div>
    </div>`;
  document.body.appendChild(host);
}

function closeTourOffer() {
  const host = document.getElementById('tour-offer');
  if (host) host.remove();
}

function startTour() {
  closeTourOffer();
  store.set(TOUR_KEY, 'done');
  TOUR.data = buildTutorial();
  const game = new LocalGame({ saved: { hotseat: false, viewer: TOUR_VIEWER, state: JSON.parse(JSON.stringify(TOUR.data.states.setup)) } });
  // The walkthrough board is scripted: no CPU turns, and nothing saved over a real game.
  game.tutorial = true;
  game.schedule = () => {};
  game.save = () => {};
  startLocal(game);
  TOUR.on = true;
  TOUR.i = 0;
  document.body.classList.add('tour-on');
  let host = document.getElementById('tour');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'tour';
  host.className = 'tour';
  host.innerHTML = '<div class="tour-block"></div><div class="tour-spot none" id="tour-spot"></div><div class="tour-card center" id="tour-card" role="dialog" aria-live="polite"></div>';
  document.body.appendChild(host);
  tourGo(0);
}

function tourGo(i) {
  if (!TOUR.on) return;
  const last = TOUR_STEPS.length - 1;
  i = Math.max(0, Math.min(last, i));
  TOUR.i = i;
  const step = TOUR_STEPS[i];
  const s = sess();
  if (!s || !s.tutorial) { endTour(); return; }
  s.state = JSON.parse(JSON.stringify(TOUR.data.states[step.state]));
  s.viewer = TOUR_VIEWER;
  R = rulesOf(s.state);
  G.sheet = null;
  G.mode = null;
  G.lastSeq = null;
  G.skipFree = false;
  G.tradeTab = 'supply';
  resetDrafts();
  G.flash = new Set(step.flash ? TOUR.data.flash : []);
  G.boardKey = '';
  if (step.sheet) G.sheet = { type: step.sheet };
  s.emit();
  renderTourCard(step, i);
  TOUR.timers.forEach(clearTimeout);
  TOUR.timers = [setTimeout(tourLayout, 30), setTimeout(tourLayout, 450), setTimeout(tourLayout, 1100)];
  tourLayout();
}

function renderTourCard(step, i) {
  const card = $('tour-card');
  if (!card) return;
  const total = TOUR_STEPS.length;
  const text = typeof step.text === 'function' ? step.text(TOUR.data) : step.text;
  const first = i === 0;
  const finish = !!step.last;
  card.innerHTML = `<div class="tour-top"><span class="tour-count">${i + 1} / ${total}</span><div class="tour-bar"><i style="width:${Math.round(((i + 1) / total) * 100)}%"></i></div><button class="link tour-skip" data-act="${finish ? 'tour-done' : 'tour-skip'}">${finish ? 'Close' : 'Skip'}</button></div>
    <h3>${step.title}</h3>
    <p>${text}</p>
    <div class="tour-nav">${finish
    ? `<button class="btn" data-act="tour-back">Back</button><button class="btn primary" data-act="tour-play">${icon('cpu')} Play practice</button>`
    : `${first ? '<span></span>' : '<button class="btn" data-act="tour-back">Back</button>'}<button class="btn primary" data-act="tour-next">Next</button>`}</div>`;
}

function tourLayout() {
  if (!TOUR.on) return;
  const step = TOUR_STEPS[TOUR.i];
  const spot = $('tour-spot');
  const card = $('tour-card');
  if (!step || !spot || !card) return;
  const el = step.target ? document.querySelector(step.target) : null;
  const r = el ? el.getBoundingClientRect() : null;
  let place = step.place || 'bottom';
  if (r && r.width > 0 && r.height > 0) {
    const pad = 6;
    const left = Math.max(2, r.left - pad);
    const top = Math.max(2, r.top - pad);
    spot.classList.remove('none');
    spot.style.left = `${left}px`;
    spot.style.top = `${top}px`;
    spot.style.width = `${Math.min(window.innerWidth - left - 2, r.width + pad * 2)}px`;
    spot.style.height = `${Math.min(window.innerHeight - top - 2, r.height + pad * 2)}px`;
    // If the card would land on top of what it points at, move it to the roomier side.
    const room = { top: r.top, bottom: window.innerHeight - r.bottom };
    const need = card.offsetHeight + 24;
    if (place !== 'center' && room[place] < need) place = room.top > room.bottom ? 'top' : 'bottom';
  } else {
    spot.classList.add('none');
    place = 'center';
  }
  // 'top' / 'bottom' name the side of the screen the card sits on.
  card.className = `tour-card ${place === 'center' ? 'center' : place === 'top' ? 'at-top' : 'at-bottom'}`;
}

function endTour(then = null) {
  if (!TOUR.on) return;
  TOUR.on = false;
  document.body.classList.remove('tour-on');
  TOUR.timers.forEach(clearTimeout);
  TOUR.timers = [];
  const host = document.getElementById('tour');
  if (host) host.remove();
  exitToHome();
  if (then === 'practice') {
    S.panel = 'practice';
    renderHomePanel();
  }
}

window.addEventListener('resize', () => { if (TOUR.on) tourLayout(); });

// ================================================================== start

function boot() {
  renderHome();
  setTimeout(tourOffer, 600);
  if (ONLINE_OK && INVITE && store.get('gd.room') === INVITE && store.get('gd.name')) {
    // Refreshed the page mid-game: take the seat back.
    goOnline('join', INVITE);
  }
}

boot();
