// Grid Down: screens (home, lobby, game) and everything you tap.

import { PLAYER_COLORS, colorHex, BOT_NAMES, CREWS, avatarOf, cleanAvatar } from './shared/board.js';
import { rulesOf, topoOf, campSpotsFor, routeSpotsFor, strongholdSpotsFor, canPay, total, rateFor, emptyHand } from './shared/engine.js';
import { PACE, layPlan } from './shared/pace.js';
import { getRules, listRules, LENGTHS, cleanLength, lengthName } from './shared/rules/index.js';
import { boardSVG, tileBackSVG } from './ui/boardView.js';
import { createRoller } from './ui/rollDie.js';
import { icon } from './ui/icons.js';
import { resArt, cardArt, bonusArt, backArt, keyArt, miniCard, artImg, hasArt } from './ui/art.js';
import { sfx, unlock, setMusic, audio, setSfxOn, setMusicOn, setVolume, playCue, speak, stopSpeech, preload } from './ui/sound.js'; // AUDIO-WIRED
import { nsAudio, nsAudioStop } from './ui/nsaudio.js';
import { walkName, walkOkName, rulesSections } from './ui/narration.js';
import { LOBBY_STEPS, LOBBY_VOICED } from './ui/lobbyguide.js';
import { $, esc, store, toast, vibrate, copyText } from './ui/dom.js';
import { LocalGame, loadSaved, clearSaved } from './net/local.js';
import { Online, serverConfigured } from './net/online.js';
import { buildTutorial, TOUR_STEPS, TOUR_VIEWER } from './ui/tutorial.js';
import { playIntro, shouldAutoPlay } from './ui/intro.js';
import { gameAwards, recordGame, record, BADGES, GAME_AWARDS, mergeRecord, badgeSummary } from './ui/awards.js';
import { account, signup, signin, signout, me as myProfile, leaders, player, pushBadges, noteRecord, profileStatus, googleSignIn, isAdmin, isSupporter, noteSupporter, adminLive, adminPlayers, adminAct, adminStats, adminExport, pingPlay, adminSocial, adminSocialDo } from './net/account.js';
import { adminPanelHTML, NEEDS_MEDIA, platName, whenText, localInput } from './ui/admin.js';
import { mountGoogleButton } from './net/google-button.js';
import {
  attachVoice, detachVoice, onVoice, joinVoice, leaveVoice, setVoiceMuted, setVoiceVolume,
  setPushToTalk, setVoiceDuck, setPeerVolume, togglePeerMuted, peerMix, peerHeard, voiceSnapshot,
} from './ui/voice.js';
import { rollDice as throwDice, flyCard, revealCard, spotlight, bump, stamp, clearFx } from './ui/fx.js';
import {
  nsOn, nsPhase, nsOutMe, nsStrip, nsStatus, nsActions, feedBtn, nsNightSheet, nsDawnSheet, nsVoteSheet,
  nsFeedSheet, nsRoleSheet, nsOverHead, nsWon, nsRulesHTML, nightLevel, nsWaitingOnMe,
} from './ui/nightshift.js';
import { howtoSheet, howtoCount } from './ui/howto.js';
import { ambient, sparks, celebrate } from './ui/ambient.js';
import { sheetDrag } from './ui/sheetdrag.js';
import { MIN_PLAYERS as NS_MIN, ROLE_NAMES } from './shared/nightshift.js';
import { RAID_CARDS, ROADBLOCK_COST as RD_BLOCK_COST } from './shared/raiders.js';
import { rdOn, rdSpots, rdMaxHint, rdStrip, rdBuildRows, rdInfoSheet, rdCardLine, rdOverHead, rdTag, rdRulesHTML, rdCardFace, rdCardBack, RD_MODES } from './ui/raiders.js';
import { SIZES as TEAM_SIZES, goalFor as teamGoal, TEAMS, GIFT_MAX } from './shared/teams.js';

const app = $('app');
const ONLINE_OK = serverConfigured();
const params = new URLSearchParams(location.search);
const INVITE = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
// ?lobby=1: a link straight into the open lobby (Share lobby link). Sign in first if needed.
let LOBBY_LINK = !INVITE && params.has('lobby');
const CAME_FOR_LOBBY = LOBBY_LINK;

// Online builds ask everyone to sign in (Google, or a name + PIN) before they play.
// S.pro: undefined while we ask the server, false if it keeps no profiles (then nobody is walled off).
const walled = () => ONLINE_OK && S.pro !== false && !account();
const S = { screen: null, session: null, panel: null, cpus: 2, pass: ['', ''], joining: false, map: store.get('gd.map', 'base'), len: cleanLength(store.get('gd.len', 10)), mode: cleanModeId(store.get('gd.mode', '')) };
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
      .then((m) => { B3.mod = m; return m.loadBoard3D(); })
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
    diceUp: false, chat: [], unread: 0, viewerShown: null, coverFor: null,
    // cards still flying in: the counts on screen wait for them to land
    lag: { hand: {}, chips: {}, cards: {} }, orderShow: false, bannerText: null, pick: null, build: null,
    trade: { give: emptyHand(R), want: emptyHand(R) }, tradeTab: 'supply', bankGive: null, bankGet: null,
    discard: emptyHand(R), drop: [], market: null, logTab: 'log', boardKey: '', sheetKey: '', busy: false,
    skipFree: false, overShown: false,
    // Night Shift: what you've tapped so far in its panels, and the phase its panel last opened for
    ns: { act: null, at: null, about: null, kind: null, vote: undefined, feed: {} }, nsKey: '', nsSeen: '',
    bannerIdent: null, bannerAnnounce: false, bannerOut: false, bannerTimer: null,
  };
}

const rname = (r) => R.resources[r].name;
const ric = (r) => icon(R.resources[r].icon);
const rcol = (r) => R.resources[r].color;
// A crew's face (their portrait, or their initial in their color).
const crewUrl = (id) => `${(window.GD_CREWS || 'assets/crews/')}${id}.webp`;
const faceHTML = (p, cls = '') => {
  const a = avatarOf(p);
  return a ? `<i class="face-av ${cls}" style="background-image:url(${crewUrl(a)})"></i>` : `<i class="face-av init ${cls}">${esc(String(p.name || '?').trim().charAt(0).toUpperCase())}</i>`;
};
const myAvatar = () => cleanAvatar(store.get('gd.avatar', ''));
// A supporter's gold heart, next to their name wherever it shows.
const supMark = (on) => (on ? `<i class="sup-mark" title="Supporter" role="img" aria-label="Supporter">${icon('heart')}</i>` : '');
// A name that may be cut short ("Longnamecr…") with the supporter heart kept in view after it.
const nameSup = (name, on) => `<span class="nm-t">${esc(name)}</span>${supMark(on)}`;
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
const costWords = (cost) => R.res.filter((r) => cost[r]).map((r) => `${cost[r]} ${rname(r)}`).join(' + ');

// ================================================================== HOME

let homeAt = 0;
function renderHome() {
  S.screen = 'home';
  setMusic('menu');
  nsAudioStop();
  S.panel = null;
  R = getRules(S.map);
  const saved = loadSaved();
  const name = store.get('gd.name', '');
  const invite = INVITE && ONLINE_OK;
  // the first time the home screen shows, it rises in; a redraw moments later (the server
  // answering) carries on from where the animation was instead of starting over
  const nowT = performance.now();
  if (!homeAt) homeAt = nowT;
  const entering = nowT - homeAt < 1400;
  app.innerHTML = `
<main class="home${entering ? ' enter' : ''}"${entering ? ` style="--et:${-Math.round(nowT - homeAt)}ms"` : ''}>
  ${keyArt()}
  <div class="home-inner">
    <div class="brand">
      <div class="tape"><span>CITYWIDE OUTAGE</span><span>DAY ONE</span></div>
      <h1 class="logo"><span class="g1">GRID</span><span class="g2" data-t="DOWN">DOWN</span></h1>
      <p class="tag">A solar storm knocked out the power across the whole city. No lights, no gas, no signal. Build supply routes, set up camps, trade, and survive the Raiders. <b>First crew to 10 points gets the grid back on.</b></p>
    </div>
    ${invite ? `<div class="invite-card">${icon('wifi')}<div><b>You're invited.</b> Room <span class="mono">${esc(INVITE)}</span> is waiting on you.</div></div>` : ''}
    ${LOBBY_LINK && ONLINE_OK && walled() ? `<div class="invite-card">${icon('chat')}<div><b>You're invited to the open lobby.</b> Sign in and you'll go straight in.</div></div>` : ''}
    ${S.welcome && account() ? welcomeCard() : walled() ? `<div class="card wall">
      ${S.acct && S.acct.mode === 'setup' ? accountPanel({ wall: true }) : `<h2>Sign in to play</h2>
      <p class="muted">Your wins, badges and rank follow you to any phone.</p>
      ${S.pro === undefined ? '<p class="muted"><span class="pulse"></span> Connecting to the city…</p>' : accountPanel({ wall: true })}`}
    </div>` : `<div class="card home-main">
      ${store.get('gd.tour') !== 'done' ? `<button class="btn tour-new" data-act="tour-start">${icon('dice')}<span><b>New here? Start with the walkthrough.</b><small>2 minutes on a practice board: rolls, building, trading, the Raiders. Everyone who skips it gets lost.</small></span></button>` : ''}
      ${acctStrip()}
      ${isAdmin() ? `<button class="btn admin-btn" data-act="admin">${icon('shield', 'line')} Admin tools<small>Stats, players, social posts</small></button>
      <button class="btn admin-btn" data-act="share-lobby">${icon('share')} Share lobby link<small>Opens the lobby</small></button>` : ''}
      ${account() && S.pro ? `<input id="name" type="hidden" value="${esc(account().name)}">` : `<label class="field"><span>Your crew name</span><input id="name" maxlength="14" autocomplete="nickname" spellcheck="false" placeholder="Eastside" value="${esc(name)}"></label>`}
      <div class="field"><span>Your face</span><div class="faces" role="radiogroup" aria-label="Your face">${CREWS.map((c) => `<button class="face-pick${myAvatar() === c ? ' on' : ''}" data-act="pick-face" data-c="${c}" role="radio" aria-checked="${myAvatar() === c}" aria-label="${c}" style="background-image:url(${crewUrl(c)})"></button>`).join('')}</div></div>
      ${invite ? `<button class="btn primary big" data-act="join-invite">${icon('wifi')} Join room ${esc(INVITE)}</button>` : ''}
      ${ONLINE_OK ? `
      <button class="btn ${invite ? '' : 'primary big'}" data-act="street">${icon('chat')} Open lobby</button>
      <p class="home-sub">Meet people, find a game, or watch one.</p>
      <button class="btn" data-act="create">${icon('wifi')} Create online room</button>
      <div class="joinrow"><input id="code" maxlength="4" placeholder="CODE" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Room code"><button class="btn" data-act="join">Join</button></div>`
    : `<div class="note">${icon('wifi')}<span>Online rooms with a room code work on the live site. Here you can play Practice vs CPU or Pass &amp; play.</span></div>`}
      <div class="row2">
        <button class="btn" data-act="practice">${icon('cpu')} Practice vs CPU</button>
        <button class="btn" data-act="pass">${icon('cards')} Pass &amp; play</button>
      </div>
      ${saved ? `<button class="btn ghost" data-act="resume">${icon('back')} Resume your ${saved.hotseat ? 'pass &amp; play' : 'practice'} game${saved.state.rules && saved.state.rules !== 'base' ? ` (${esc(getRules(saved.state.rules).short)})` : ''} · round ${saved.state.round || 1}</button>` : ''}
    </div>`}
    ${downloadBtn()}
    <div class="home-links">
      <button class="link" data-act="rules">${icon('info')} How to play</button>
      <button class="link tour-link" data-act="tour-start">${icon('dice')} Walkthrough</button>
      <a class="link" href="GridDown-How-To-Play.pdf" target="_blank" rel="noopener noreferrer" data-pdf>${icon('book')} How to Play (PDF)</a>
      <button class="link" data-act="intro-replay">${icon('rotate')} Replay intro</button>
      <button class="link" data-act="sound-panel">${icon('sound')} Sound</button>
      <button class="link" data-act="awards-panel">${icon('crown')} Awards</button>
      ${S.pro ? `<button class="link" data-act="leaders">${icon('crown')} Leaderboard</button>` : ''}
    </div>
    ${supportBtn('ghost')}
    ${supportPerk()}
    <footer>A Lumen Labs game<br><a class="built" href="${STUDIO_URL}" target="_blank" rel="noopener noreferrer">Built by Lumen Labs. Want a game like this? Let's talk</a></footer>
  </div>
  <div id="home-sheet"></div>
</main>`;
  ambient(app.querySelector('.home'), { count: 22 });
  renderHomePanel();
  if (walled()) mountGoogle();
}

// Sound & music settings (saved in localStorage by the audio manager).
function soundControls() {
  const a = audio();
  return `<div class="snd">
    <button class="btn" data-act="sfx-toggle">${icon(a.sfx ? 'sound' : 'mute')} Sound effects: ${a.sfx ? 'on' : 'off'}</button>
    <button class="btn" data-act="music-toggle">${icon(a.music ? 'sound' : 'mute')} Music: ${a.music ? 'on' : 'off'}</button>
    ${narrBtn('btn')}
    <button class="btn" data-act="hints-toggle">${icon(hintsOn() ? 'sound' : 'mute')} Spoken hints: ${hintsOn() ? 'on' : 'off'}</button>
    <label class="snd-vol"><span>Volume</span><input type="range" min="0" max="100" step="5" value="${Math.round(a.vol * 100)}" data-vol aria-label="Volume"></label>
  </div>`;
}

function soundRefresh() {
  if (S.screen === 'game') renderSheet(view(), true);
  else if (S.screen === 'home') renderHomePanel();
}

// Voice is opt-in and only exists in online rooms. Settings live in localStorage.
let voiceUnsub = null;
let voiceErrorShown = null;
let voiceTapTold = false;

function voiceBtn() {
  const st = voiceSnapshot();
  const showMute = st.joined && (st.muted || st.mic === 'busy' || (st.ptt && !st.pttHeld));
  const live = st.joined && !showMute;
  const cls = `iconbtn voice${st.joined ? ' on' : ''}${live ? ' live' : ''}${showMute ? ' muted' : ''}${st.mic === 'busy' ? ' busy' : ''}`;
  const label = !st.joined ? 'Join voice chat' : st.mic === 'busy' ? 'Mic is busy. You can still hear the room' : st.muted ? 'Unmute microphone' : (st.ptt && !st.pttHeld ? 'Muted until you hold V' : 'Mute microphone');
  return `<button class="${cls}" data-act="voice" data-voice-btn data-sig="" aria-label="${label}" title="${label}" aria-pressed="${live ? 'true' : 'false'}">${icon(showMute ? 'mute' : 'mic')}</button>`;
}

function voicePeerBtn(p) {
  const s = sess();
  if (!s || s.kind !== 'online' || !voiceSnapshot().joined || !p || p.isBot || p.id === s.pid) return '';
  const mix = peerMix(p.id);
  return `<button class="iconbtn vpeer" data-act="voice-pop" data-id="${esc(p.id)}" data-name="${esc(p.name)}" aria-label="Voice for ${esc(p.name)}">${icon(mix.mute ? 'mute' : 'sound')}</button>`;
}

function voiceMixList() {
  const s = sess();
  if (!s || s.kind !== 'online' || !s.room) return '';
  const rows = s.room.players.filter((p) => !p.isBot && p.id !== s.pid);
  if (!rows.length) return '';
  return `<div class="vmixes">${rows.map((p) => {
    const mix = peerMix(p.id);
    return `<div class="vmix" style="--pc:${colorHex(p.color)}"><i class="dot"></i><span>${esc(p.name)}${peerHeard(p.id) ? '' : ' <em>not in voice</em>'}</span><button class="iconbtn vpeer" data-act="voice-peer" data-id="${esc(p.id)}" data-name="${esc(p.name)}" aria-label="${mix.mute ? 'Unmute' : 'Mute'} ${esc(p.name)}">${icon(mix.mute ? 'mute' : 'sound')}</button><input type="range" min="0" max="100" step="5" value="${Math.round(mix.vol * 100)}" data-peer-vol="${esc(p.id)}" aria-label="${esc(p.name)} volume"></div>`;
  }).join('')}</div>`;
}

function voiceSettingsBlock() {
  const st = voiceSnapshot();
  if (!st.supported) return `<p class="muted">This browser can't open a microphone here. Voice needs a secure page.</p>`;
  return `<div class="snd voice-set">
    <label class="snd-vol"><span>Voices</span><input type="range" min="0" max="100" step="5" value="${Math.round(st.vol * 100)}" data-voice-vol aria-label="Voice volume"></label>
    <button class="btn" data-act="voice-ptt">${icon('mic')} Push to talk (hold V): ${st.ptt ? 'on' : 'off'}</button>
    <button class="btn" data-act="voice-duck">${icon('sound')} Quiet music while people talk: ${st.duck ? 'on' : 'off'}</button>
    ${st.joined ? `<button class="btn" data-act="voice">${icon(st.muted ? 'mute' : 'mic')} Microphone: ${st.muted ? 'muted' : 'on'}</button><button class="btn danger" data-act="voice-leave">Leave voice chat</button>` : `<p class="muted">Tap the mic in an online room to talk. The browser asks for the microphone only then.</p>`}
    ${voiceMixList()}
  </div>`;
}

function ensureVoicePop() {
  let el = $('vpop');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vpop';
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

function closeVoicePop() {
  const el = $('vpop');
  if (!el) return;
  el.hidden = true;
  el.dataset.id = '';
  el.innerHTML = '';
}

function openVoicePop(id) {
  const s = sess();
  if (!s || s.kind !== 'online' || !voiceSnapshot().joined) return;
  const p = (s.room && s.room.players || []).find((x) => x.id === id);
  if (!p || p.isBot || p.id === s.pid) return;
  const mix = peerMix(id);
  const el = ensureVoicePop();
  el.hidden = false;
  el.dataset.id = id;
  el.innerHTML = `<div class="vpop-bg" data-act="voice-pop-close"></div>
    <div class="vpop-card" style="--pc:${colorHex(p.color)}">
      <div class="vpop-h"><i class="dot"></i><b>${esc(p.name)}</b><button class="iconbtn" data-act="voice-pop-close" aria-label="Close">${icon('x')}</button></div>
      ${peerHeard(id) ? '' : '<p class="muted">Not in voice yet. This is ready for when they join.</p>'}
      <button class="btn" data-act="voice-peer" data-id="${esc(p.id)}" data-name="${esc(p.name)}">${icon(mix.mute ? 'mute' : 'sound')} ${mix.mute ? 'Unmute' : 'Mute'} ${esc(p.name)}</button>
      <label class="snd-vol"><span>Volume</span><input type="range" min="0" max="100" step="5" value="${Math.round(mix.vol * 100)}" data-peer-vol="${esc(p.id)}" aria-label="${esc(p.name)} volume"></label>
    </div>`;
}

function applyVoiceChrome() {
  const st = voiceSnapshot();
  document.querySelectorAll('[data-vp]').forEach((el) => {
    el.classList.toggle('talking', st.speaking.includes(el.dataset.vp));
  });
  document.querySelectorAll('[data-voice-btn]').forEach((btn) => {
    const showMute = st.joined && (st.muted || st.mic === 'busy' || (st.ptt && !st.pttHeld));
    const live = st.joined && !showMute;
    const sig = `${st.joined}|${st.muted}|${st.ptt}|${st.pttHeld}|${st.mic}`;
    btn.classList.toggle('on', st.joined);
    btn.classList.toggle('live', live);
    btn.classList.toggle('muted', showMute);
    btn.classList.toggle('busy', st.mic === 'busy');
    if (btn.dataset.sig === sig) return;
    btn.dataset.sig = sig;
    const label = !st.joined ? 'Join voice chat' : st.mic === 'busy' ? 'Mic is busy. You can still hear the room' : st.muted ? 'Unmute microphone' : (st.ptt && !st.pttHeld ? 'Muted until you hold V' : 'Mute microphone');
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.setAttribute('aria-pressed', st.joined && !st.muted ? 'true' : 'false');
    btn.innerHTML = icon(showMute ? 'mute' : 'mic');
  });
  document.querySelectorAll('[data-act="voice-peer"],[data-act="voice-pop"]').forEach((btn) => {
    if (!btn.dataset.id) return;
    const mix = peerMix(btn.dataset.id);
    const sig = mix.mute ? '1' : '0';
    if (btn.dataset.sig === sig) return;
    btn.dataset.sig = sig;
    const name = btn.dataset.name || '';
    const glyph = icon(mix.mute ? 'mute' : 'sound');
    if (btn.classList.contains('btn') && !btn.classList.contains('vpeer')) btn.innerHTML = `${glyph} ${mix.mute ? 'Unmute' : 'Mute'}${name ? ` ${name}` : ''}`;
    else btn.innerHTML = glyph;
  });
}

function refreshVoiceSurfaces(why) {
  if (why === 'talk' || why === 'chrome') { applyVoiceChrome(); return; }
  closeVoicePop();
  if (S.screen === 'lobby') renderLobby();
  else if (S.screen === 'game') {
    const v = SHOW.shown || view();
    if (v) renderPlayers(v);
    if (G.sheet && G.sheet.type === 'menu') renderSheet(v, true);
    applyVoiceChrome();
  } else if (S.screen === 'home' && S.panel === 'sound') renderHomePanel();
  else if (S.screen === 'street') updateStreet();
  else applyVoiceChrome();
}

function renderHomePanel() {
  const host = $('home-sheet');
  if (!host) return;
  if (!S.panel) { host.innerHTML = ''; return; }
  let body = '';
  R = getRules(S.map);
  fitCounts();
  if (S.panel === 'practice') {
    const lo = Math.max(S.mode === 'nightshift' ? NS_MIN - 1 : 1, R.players.min - 1);
    const hi = R.players.max - 1;
    const counts = S.mode === 'teams' ? TEAM_SIZES.map((n) => n - 1).filter((n) => n <= hi) : Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
    body = `<h2>Practice vs CPU</h2>
      <p class="muted">You against computer crews. Good for learning the city.</p>
      ${modePicker()}
      ${mapPicker()}
      ${S.mode === 'nightshift' ? '' : lengthPicker()}
      ${S.mode === 'teams' ? `<p class="hint">You and a CPU partner against two CPUs (or 3 on 3 in the Metro map). Your team needs ${teamGoal(S.cpus + 1, S.len)} points together.</p>` : ''}
      ${S.mode === 'raiders' ? `<p class="hint">A Raider gang spreads hideouts across the city. Tear them down for points before they hold ${rdMaxHint(R, S.cpus + 1)}, or every crew loses.</p>` : ''}
      <p class="label">CPU crews</p>
      <div class="seg" style="--n:${counts.length}">${counts.map((n) => `<button class="${S.cpus === n ? 'on' : ''}" data-act="cpus" data-n="${n}">${n}</button>`).join('')}</div>
      <button class="btn primary big" data-act="start-practice">Start</button>`;
  } else if (S.panel === 'pass') {
    body = `<h2>Pass &amp; play</h2>
      <p class="muted">${R.players.min} to ${R.players.max} people on this phone. Pass it when the game tells you to.</p>
      ${mapPicker()}
      ${lengthPicker()}
      <div class="pass-list">${S.pass.map((n, k) => `
        <div class="pass-row" style="--pc:${PLAYER_COLORS[k].hex}"><i class="dot"></i><input data-pass="${k}" maxlength="14" placeholder="Player ${k + 1}" value="${esc(n)}">${S.pass.length > R.players.min ? `<button class="iconbtn" data-act="pass-remove" data-i="${k}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`).join('')}
      </div>
      ${S.pass.length < R.players.max ? `<button class="btn ghost" data-act="pass-add">${icon('plus')} Add player</button>` : ''}
      <button class="btn primary big" data-act="start-pass">Start</button>`;
  } else if (S.panel === 'rules') {
    body = `<h2>How to play</h2>${tourButton()}${rulesHTML()}`;
  } else if (S.panel === 'awards') {
    body = awardsPanel();
  } else if (S.panel === 'account') {
    body = accountPanel();
  } else if (S.panel === 'profile') {
    body = profilePanel();
  } else if (S.panel === 'leaders') {
    body = leadersPanel();
  } else if (S.panel === 'admin') {
    body = adminPanelHTML(S.adm || {}, account() && account().id, (p) => faceHTML(p));
  } else if (S.panel === 'install') {
    body = installPanel();
  } else if (S.panel === 'early') {
    body = earlyPanel();
  } else if (S.panel === 'sound') {
    body = `<h2>Sound &amp; music</h2><p class="muted">Saved on this device.</p>${soundControls()}${voiceSettingsBlock()}`;
  }
  host.innerHTML = `<div class="sheet-bg" data-act="close-panel"></div><div class="sheet"><button class="iconbtn sheet-x" data-act="close-panel" aria-label="Close">${icon('x')}</button>${body}</div>`;
  mountGoogle();
}

// Game length: the points it takes to win.
function lengthPicker(act = 'len', current = S.len, enabled = true) {
  return `<p class="label">Game length</p><div class="seg lens" style="--n:${LENGTHS.length}">${LENGTHS.map((l) => `<button class="${l.points === current ? 'on' : ''}" data-act="${act}" data-n="${l.points}" ${enabled ? '' : 'disabled'}><b>${esc(l.name)}</b><small>${l.points} points</small></button>`).join('')}</div>`;
}

// Map choice (one button per rules pack) for practice, pass & play and the lobby.
function mapPicker(act = 'map', current = S.map, enabled = true) {
  const packs = listRules();
  if (packs.length < 2) return '';
  return `<p class="label">Map</p><div class="maps">${packs.map((p) => `<button class="mapbtn${p.id === current ? ' on' : ''}" data-act="${act}" data-id="${esc(p.id)}" ${enabled ? '' : 'disabled'}>${icon('map')}<span><b>${esc(p.short)}</b><small>${esc(p.blurb)}</small></span></button>`).join('')}</div>`;
}

// Classic, Teams (2 on 2 or 3 on 3), Night Shift (secret Looters, nights and votes), or
// Raiders (every crew against a spreading Raider gang).
function modePicker(act = 'mode', current = S.mode, enabled = true, raiders = true) {
  // Each mode's painted tile behind its button (assets/ui/tile-<mode>.webp); plain buttons without it.
  const opt = (id, name, sub) => {
    const pic = artImg(`tile-${id || 'classic'}`, 'mode-art');
    return `<button class="${(current || null) === id ? 'on' : ''}${pic ? ' has-art' : ''}" data-act="${act}" data-id="${id || ''}" ${enabled ? '' : 'disabled'}>${pic}<b>${name}</b><small>${sub}</small></button>`;
  };
  return `<p class="label">Game</p><div class="seg lens ns-modes" style="--n:2">${opt(null, 'Classic', 'First to the points')}${raiders ? opt('raiders', 'Raiders', 'Stop the gang · 2+') : ''}${opt('teams', 'Teams', '2 on 2 · 3 on 3')}${opt('nightshift', 'Night Shift', `Find the Looters · ${NS_MIN}+`)}</div>`;
}
// Online Raiders needs a game server that knows it: an older server leaves the mode out of room.modes.
const roomRunsRaiders = (room) => !!(room && Array.isArray(room.modes) && room.modes.includes('raiders'));
function cleanModeId(m) { return m === 'nightshift' || m === 'teams' || m === 'raiders' ? m : null; }
const MODE_NAMES = { nightshift: 'Night Shift', teams: 'Teams', raiders: 'Raiders' };
// Why a room can't start yet (or '' when it can).
function roomShort(room, n, min) {
  if (room.mode === 'teams' && !TEAM_SIZES.includes(n)) return `Teams needs 4 or 6 crews (you have ${n}). Send the link, or add CPUs.`;
  const need = room.mode === 'nightshift' ? Math.max(min, NS_MIN) : min;
  if (n < need) return `${room.mode === 'nightshift' ? 'Night Shift' : esc(R.short)} needs at least ${need} crews. Send the link, or add CPUs.`;
  return '';
}

// Keep the CPU count and the pass & play names inside what the picked map allows.
function fitCounts() {
  const P = getRules(S.map).players;
  S.cpus = Math.min(P.max - 1, Math.max(Math.max(S.mode === 'nightshift' ? NS_MIN - 1 : 1, P.min - 1), S.cpus));
  if (S.mode === 'teams') S.cpus = P.max >= 6 && S.cpus >= 5 ? 5 : 3;
  while (S.pass.length < P.min) S.pass.push('');
  if (S.pass.length > P.max) S.pass.length = P.max;
}

function rulesHTML() {
  const P = R.pieces;
  const lower = (x) => x.toLowerCase();
  const zones = Object.values(R.zones).filter((z) => z.count).map((z) => `<li style="--rc:${z.color}">${icon(z.icon)}<span><b>${esc(z.name)}</b> → ${z.makes ? rname(z.makes) : `nothing.${z.raiders ? ' The Raiders start here.' : ''}`}${z.count > 1 ? ` <span class="muted">×${z.count}</span>` : ''}</span></li>`).join('');
  const row = (k, extra) => `<tr><td><b>${esc(pieceName(k))}</b>${extra ? `<small>${extra}</small>` : ''}</td><td>${costChips(pieceCost(k))}</td></tr>`;
  const knight = Object.values(R.cards).find((c) => c.effect === 'knight');
  const h = (sec, title) => `<h3>${title}<button class="rsay" data-act="rules-say" data-sec="${sec}" aria-label="Read this part out loud">${icon('sound')}</button></h3>`;
  const on = (sec) => (RS.on && RS.sec === sec ? ' speaking' : '');
  return `<div class="rules">
  <div class="narr-bar">${narrBtn('btn ghost')}</div>
  <section class="rsec${on('lead')}" data-sec="lead"><p class="lead"><b>${esc(R.name)}.</b> A solar storm took out the power across the city. Crews race to rebuild. First to <b>${rulesWin()} points</b> gets the grid back on and runs the city. ${esc(R.blurb)}</p></section>
  <section class="rsec${on('city')}" data-sec="city">${h('city', 'The city')}<p>Every game the zones, their numbers and the trading posts are shuffled and laid out in front of everyone.</p><ul class="zones">${zones}</ul></section>
  <section class="rsec${on('turn')}" data-sec="turn">${h('turn', 'Your turn')}
  <ol>
    <li><b>Roll.</b> Every zone with that number pays the crews around it: ${P.camp.yield} card per ${lower(P.camp.name)}, ${P.stronghold.yield} per ${lower(P.stronghold.name)}. You can play a ${esc(lower(R.cardName))} first.</li>
    <li><b>Trade.</b> Make deals with other crews, or trade with the supply at ${R.config.bankRate} for 1. Trading posts on the edge of the map get you ${R.config.anyPortRate} for 1, or ${R.config.portRate} for 1 on one resource.</li>
    <li><b>Build.</b> Spend your cards, then end your turn.</li>
  </ol></section>
  <section class="rsec${on('costs')}" data-sec="costs">${h('costs', 'What things cost')}
  <table class="costs">${row('route', '')}${row('camp', `${P.camp.points} point${P.camp.points === 1 ? '' : 's'}`)}${row('stronghold', `${P.stronghold.points} points · upgrades a ${lower(P.camp.name)}`)}${row('radio', 'draw a card')}</table></section>
  <section class="rsec${on('building')}" data-sec="building">${h('building', 'Building')}
  <ul>
    <li>${esc(P.route.name)}s run along the streets and have to connect to your ${lower(P.camp.name)}s or routes.</li>
    <li>${esc(P.camp.name)}s go on intersections your routes touch, at least 2 streets away from any other ${lower(P.camp.name)}.</li>
    <li>To start, every crew rolls one die: the highest roll places first (a tie rolls again). Then everyone places 2 ${lower(P.camp.name)}s, each with a route, going around and back so the first crew places last in round two. Your second one pays out right away, and the first crew takes the first turn.</li>
  </ul></section>
  <section class="rsec${on('raids')}" data-sec="raids">${h('raids', 'Raids')}
  <p>Roll a 7 and it's a raid. Anyone holding ${R.config.raidLimit + 1} or more cards drops half. Then you move the Raiders onto a zone: it stops paying out, and you pick one face-down card from a crew there.</p></section>
  <section class="rsec${on('cards')}" data-sec="cards">${h('cards', `${esc(R.cardName)}s`)}
  <ul class="cardlist">${Object.entries(R.cards).map(([k, c]) => `<li>${miniCard(cardArt(R, k), 'thumb') || icon(c.icon)}<span><b>${esc(c.name)}</b> ${esc(c.text)}${c.count ? ` <span class="muted">(${c.count} in the deck)</span>` : ''}</span></li>`).join('')}</ul>
  <p class="muted">The deck is shuffled at the start; buying a card means picking one face down. You can play one card per turn, even before you roll, but not on the turn you got it.</p></section>
  <section class="rsec${on('bonuses')}" data-sec="bonuses">${h('bonuses', 'Bonuses')}
  <ul class="cardlist">
    <li>${miniCard(bonusArt(R, 'longest'), 'thumb')}<span><b>${esc(R.bonuses.longest.name)}</b> (+${R.bonuses.longest.points}): first to ${R.bonuses.longest.min}+ routes in a row. Someone with a longer line takes it.</span></li>
    <li>${miniCard(bonusArt(R, 'army'), 'thumb')}<span><b>${esc(R.bonuses.army.name)}</b> (+${R.bonuses.army.points}): first to play ${R.bonuses.army.min} ${esc(knight ? knight.name : 'knight')} cards. Someone who plays more takes it.</span></li>
  </ul></section>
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

// The open lobby's link: whoever opens it signs in (if they need to) and lands in the lobby.
function lobbyLink() {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('lobby', '1');
  return u.toString();
}

// The message that goes out with an invite: the share sheet puts it in the text, and copying
// (where there's no share sheet) takes the message and the link together.
const GIFT_LINE = 'Hey! Grid Down is a gift from Lumen Labs, free to play in open beta.';
const LOBBY_INVITE = `${GIFT_LINE} The power's out across the city and crews race to get it back on. Come meet people in the open lobby and start a game:`;
const roomInvite = (code) => `${GIFT_LINE} Join my crew in room ${code}:`;

async function shareInvite(text, url) {
  if (navigator.share) {
    try { await navigator.share({ title: 'Grid Down', text, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  toast((await copyText(`${text} ${url}`)) ? `${icon('check')} Invite copied, message and link. Paste it anywhere.` : esc(url));
}

// Came from a lobby link: once they're signed in, straight into the open lobby (once per link).
function goLobbyLink() {
  if (!LOBBY_LINK || walled() || S.screen !== 'home' || TOUR.on || S.session) return;
  LOBBY_LINK = false;
  try {
    const u = new URL(location.href);
    u.searchParams.delete('lobby');
    history.replaceState(null, '', u.toString());
  } catch { /* ignore */ }
  closeTourOffer();
  S.panel = null;
  renderHomePanel();
  if (needName()) enterStreet();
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
  const r = kind === 'create' ? await o.create(name, S.map, myAvatar(), S.len) : await o.join(code, name, myAvatar());
  S.joining = false;
  if (!r.ok) {
    o.leave();
    if (kind === 'join' && store.get('gd.room') === code) store.del('gd.room');
    if (S.screen === 'home') renderHome();
    toast(esc(r.error || "Couldn't connect"), 'error');
    return;
  }
  leaveStreet();
  leaveSession();
  S.session = o;
  wireOnline(o);
  store.set('gd.room', o.code);
  setUrlRoom(o.code);
  if (o.state) enterGame(o);
  else renderLobby();
}

function wireOnline(o) {
  if (voiceUnsub) voiceUnsub();
  o.on('record', (r) => {
    noteRecord(r);
    const ch = r.change ? ` (${r.change > 0 ? '+' : ''}${r.change})` : '';
    setTimeout(() => toast(`Saved to your profile. Rating ${r.rating}${ch}`), 2500);
  });
  if (o.watching) {
    o.on('game', () => {
      if (S.session !== o) return;
      if (S.screen !== 'game') enterGame(o);
      else updateGame();
    });
    o.on('room', () => { if (S.session === o && S.screen === 'game') updateGame(); });
    o.on('reset', () => { if (S.session === o) { toast('That table is setting up a new game'); exitToStreet(); } });
    o.on('chat', (m) => onGameChat(o, m));
    o.on('status', (up) => netBar(!up));
    o.on('kicked', (m) => { if (S.session === o) { toast(m && m.admin ? 'An admin closed that game' : 'That game closed or went private'); exitToStreet(); } });
    o.on('lost', () => { if (S.session === o) { toast('That game is over', 'error'); exitToStreet(); } });
    wireMod(o);
    return;
  }
  wireMod(o);
  attachVoice(o);
  watchVoice(() => S.session === o);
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
  o.on('chat', (m) => onGameChat(o, m));
  o.on('status', (up) => {
    netBar(!up);
    if (up) toast('Back online');
  });
  o.on('kicked', (m) => {
    if (S.session !== o) return;
    toast(!(m && m.admin) ? 'The host took you out of the room' : m.closed ? 'An admin closed that room' : 'An admin took you out of the room', 'error');
    exitToHome();
  });
  o.on('lost', () => { toast('That room closed', 'error'); exitToHome(); });
}

// Toasts for mic trouble, and redraws when someone starts or stops talking.
function watchVoice(mine) {
  if (voiceUnsub) voiceUnsub();
  voiceErrorShown = null;
  voiceTapTold = false;
  voiceUnsub = onVoice((snap, why) => {
    if (!mine()) return;
    if (snap.error && snap.error !== voiceErrorShown) {
      voiceErrorShown = snap.error;
      toast(snap.error, 'error');
    }
    if (!snap.error) voiceErrorShown = null;
    if (snap.needsTap && !voiceTapTold) {
      voiceTapTold = true;
      toast('Tap the screen once so you can hear the room');
    }
    refreshVoiceSurfaces(why);
  });
}

const chatColor = (m) => (m.watching || !m.color ? '#8b94a4' : colorHex(m.color));
const chatName = (m) => `${esc(m.name)}${m.watching ? ' <small>(watching)</small>' : ''}`;

function onGameChat(o, m) {
  if (S.session !== o) return;
  G.chat.push(m);
  if (G.chat.length > 80) G.chat.shift();
  if (!(G.sheet && G.sheet.type === 'log' && G.logTab === 'chat')) {
    G.unread++;
    if (m.from !== o.pid) toast(`<b style="color:${chatColor(m)}">${chatName(m)}:</b> ${esc(m.text)}`);
  }
  if (S.screen === 'game') { renderTicker(SHOW.shown || view()); if (G.sheet && G.sheet.type === 'log') renderSheet(SHOW.shown || view()); }
}

// ================================================================== ADMIN
// Messages the server sends when an admin acts on this player.
let modToldAt = 0;
function wireMod(o) {
  o.on('mod', (m) => {
    if (S.session !== o && S.street !== o) return;
    if (m.muted && voiceSnapshot().joined) leaveVoice();
    if (Date.now() - modToldAt < 4000) return;
    modToldAt = Date.now();
    toast(m.muted ? 'An admin muted you. Chat and voice are off for now.' : 'An admin unmuted you. You can chat and talk again.', m.muted ? 'error' : '');
  });
  o.on('perk', (m) => {
    if (!account() || isSupporter() === !!m.supporter) return;
    noteSupporter(m.supporter);
    supporterNews();
  });
  o.on('removed', (m) => {
    if (m.blocked) { blockedOut(); return; }
    if (S.street === o) { toast('An admin took you out of the lobby', 'error'); leaveStreet(); renderHome(); }
    else if (S.session === o && S.screen !== 'home') exitToHome();
  });
}

// An admin blocked this profile: off every connection, signed out, back to the sign-in wall.
let blockedAt = 0;
function blockedOut() {
  if (Date.now() - blockedAt < 3000) return;
  blockedAt = Date.now();
  stopPresent();
  leaveStreet();
  leaveSession();
  if (B3.board) B3.board.unmount();
  signout().finally(() => { renderHome(); toast('This profile has been blocked', 'error'); });
}

// Redraw the admin sheet in place (keeps its scroll spot; no slide-in again).
function adminRender() {
  const sheet = document.querySelector('#home-sheet .sheet');
  if (S.panel !== 'admin' || !sheet || !sheet.querySelector('.adm-tabs')) { renderHomePanel(); return; }
  const top = sheet.scrollTop;
  sheet.innerHTML = `<button class="iconbtn sheet-x" data-act="close-panel" aria-label="Close">${icon('x')}</button>${adminPanelHTML(S.adm || {}, account() && account().id, (p) => faceHTML(p))}`;
  sheet.scrollTop = top;
}

// The admin screen's data. Each tab loads when it opens; Refresh loads it again.
async function adminLoad() {
  const st = S.adm;
  if (!st) return;
  st.error = '';
  const tab = st.tab;
  const r = tab === 'players' ? await adminPlayers(st.q || '') : tab === 'live' ? await adminLive() : tab === 'social' ? await adminSocial() : await adminStats();
  if (S.adm !== st || st.tab !== tab || S.panel !== 'admin') return;
  if (!r.ok) st.error = r.error || "Couldn't load that";
  else if (tab === 'players') st.players = r;
  else if (tab === 'live') st.live = r;
  else if (tab === 'social') zLoaded(st, r);
  else st.stats = r;
  adminRender();
}

// ---- Admin → Social: post to the Lumen Labs accounts through Zernio. The phone sends a photo
// or video straight to Zernio's storage (the server only hands out the upload link); the
// server checks and sends the post. Every post takes two taps.

const zFresh = () => ({ text: '', ids: null, media: null, up: null, upName: '', when: 'now', at: '', salt: Math.random().toString(36).slice(2, 10).padEnd(8, '0') });
function zLoaded(st, r) {
  st.social = r;
  if (!st.post) st.post = zFresh();
  const have = new Set((r.accounts || []).map((a) => a.id));
  if (st.post.ids) st.post.ids = st.post.ids.filter((id) => have.has(id));
}
// The same post gets the same key, so a double tap or a retry can't post it twice.
const zHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const Z_GAME_LINK = 'https://lumenlabsatl.com/griddown?lobby=1';
const Z_VIDEO = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm' };

// Two taps for anything that can't be taken back: the first one turns the button red.
function zArm(st, key, ask) {
  clearTimeout(admArmTimer);
  if (st.arm === key) { st.arm = null; return true; }
  st.arm = key;
  adminRender();
  toast(ask);
  admArmTimer = setTimeout(() => { if (S.adm === st && st.arm === key) { st.arm = null; adminRender(); } }, 5000);
  return false;
}

async function zConnect() {
  const st = S.adm;
  const input = $('adm-zkey');
  const key = (input?.value || '').trim();
  if (input) input.value = ''; // the key doesn't stay on the screen
  if (!st || st.busy) return;
  if (!key) { toast('Paste the key first', 'error'); return; }
  st.busy = true;
  adminRender();
  const r = await adminSocialDo('connect', { key });
  st.busy = false;
  if (S.adm !== st) return;
  if (!r.ok) { adminRender(); toast(esc(r.error || "Couldn't connect"), 'error'); return; }
  st.post = null;
  zLoaded(st, r);
  adminRender();
  toast(`${icon('check')} Zernio connected${r.profile ? `, posting as ${esc(r.profile.name)}` : ''}`);
}

// Instagram takes feed photos from 9:16 (tall) to 1.91:1 (wide), up to 8 MB. Every photo goes up
// as a JPG inside that shape (a tall phone screenshot gets dark bars on its sides), at most 2160
// px on its long side. iPhone photos (HEIC) come out as a JPG too.
async function zPhoto(file) {
  let img;
  let url = null;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    url = URL.createObjectURL(file);
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  }
  try {
    const w0 = img.naturalWidth || img.width;
    const h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) throw new Error('empty image');
    const k = Math.min(1, 2160 / Math.max(w0, h0));
    const w = Math.round(w0 * k);
    const h = Math.round(h0 * k);
    const cw = w / h < 9 / 16 ? Math.ceil((h * 9) / 16) : w;
    const ch = w / h > 1.91 ? Math.ceil(w / 1.91) : h;
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d');
    g.fillStyle = '#07080b';
    g.fillRect(0, 0, cw, ch);
    g.drawImage(img, Math.round((cw - w) / 2), Math.round((ch - h) / 2), w, h);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    if (!blob) throw new Error('no JPG');
    return blob;
  } finally {
    if (img && img.close) img.close();
    if (url) URL.revokeObjectURL(url);
  }
}

function zPut(url, blob, type, onPct) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    x.onload = () => resolve(x.status >= 200 && x.status < 300);
    x.onerror = x.ontimeout = x.onabort = () => resolve(false);
    x.send(blob);
  });
}

async function zUpload(file) {
  const st = S.adm;
  const p = st && st.post;
  if (!p || !file || p.up != null || st.busy) return;
  let blob = file;
  let type = file.type || Z_VIDEO[(/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1]?.toLowerCase()] || '';
  if (type.startsWith('image/')) {
    try { blob = await zPhoto(file); type = 'image/jpeg'; } catch { toast("Couldn't read that photo. Try a screenshot or a JPG.", 'error'); return; }
  } else if (!Object.values(Z_VIDEO).includes(type)) { toast('Use a photo, or a video (MP4 or MOV)', 'error'); return; }
  if (blob.size > 1024 ** 3) { toast('That video is over 1 GB. Trim it first.', 'error'); return; }
  p.up = 0;
  p.upName = file.name || (type.startsWith('video') ? 'your video' : 'your photo');
  adminRender();
  const pre = await adminSocialDo('presign', { name: file.name || 'griddown', type, size: blob.size });
  if (S.adm !== st) return;
  if (!pre.ok) { p.up = null; adminRender(); toast(esc(pre.error || "Couldn't upload that"), 'error'); return; }
  const ok = await zPut(pre.uploadUrl, blob, type, (pct) => {
    p.up = pct;
    const bar = document.querySelector('.adm-zbar i');
    if (bar) bar.style.width = `${Math.max(3, pct)}%`;
    const t = $('adm-zpct');
    if (t) t.textContent = `${pct}%`;
  });
  p.up = null;
  if (S.adm !== st) return;
  if (!ok) { adminRender(); toast("The upload didn't finish. Try again.", 'error'); return; }
  if (p.media) URL.revokeObjectURL(p.media.preview);
  p.media = { kind: pre.kind, url: pre.publicUrl, preview: URL.createObjectURL(blob) };
  adminRender();
}

async function zPost() {
  const st = S.adm;
  const z = st && st.social;
  const p = st && st.post;
  if (!z || !p || st.busy || p.up != null) return;
  const accts = (z.accounts || []).filter((a) => a.ready);
  const ids = (p.ids || accts.map((a) => a.id)).filter((id) => accts.some((a) => a.id === id));
  const text = (p.text || '').trim();
  if (!ids.length) { toast('Pick an account to post to', 'error'); return; }
  if (!text && !p.media) { toast('Write something or add a photo or video', 'error'); return; }
  const needs = accts.filter((a) => ids.includes(a.id) && NEEDS_MEDIA.has(a.platform));
  if (needs.length && !p.media) { toast(`${esc(needs.map((a) => platName(a.platform)).join(' and '))} needs a photo or video`, 'error'); return; }
  let at = null;
  if (p.when === 'later') {
    const t = new Date(p.at || '').getTime();
    if (!Number.isFinite(t)) { toast('Pick a day and time', 'error'); return; }
    if (t < Date.now() + 3 * 60_000) { toast('Pick a time at least a few minutes from now', 'error'); return; }
    at = new Date(t).toISOString();
  }
  if (!zArm(st, 'zpost', at ? 'Tap again to schedule it' : 'Tap again to post it. It goes out right away.')) return;
  st.busy = true;
  st.posting = true;
  adminRender();
  const media = p.media ? [{ kind: p.media.kind, url: p.media.url }] : [];
  const idem = `${p.salt}-${zHash(JSON.stringify([text, ids, media, at]))}`;
  let tz = 'America/New_York';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch { /* old browser */ }
  const r = await adminSocialDo('post', { text, accounts: ids, media, at, tz, idem });
  st.busy = false;
  st.posting = false;
  if (S.adm !== st) return;
  if (!r.ok) { adminRender(); toast(esc(r.error || "That didn't post"), 'error'); return; }
  const where = accts.filter((a) => ids.includes(a.id)).map((a) => platName(a.platform)).join(' and ');
  const why = (r.failed || []).map((f) => `${f.platform}: ${f.error}`).join('; ');
  if (r.outcome === 'failed') {
    p.salt = zFresh().salt; // trying again after a fix is a new post
    adminRender();
    toast(`That didn't post. ${esc(why)}`, 'error');
    await adminLoad();
    return;
  }
  if (r.outcome === 'scheduled') toast(`${icon('check')} Scheduled for ${esc(whenText(r.at))}`);
  else if (r.outcome === 'partial') toast(`Posted, but not everywhere. ${esc(why)}`, 'error');
  else if (r.outcome === 'again') toast('That one already went out');
  else toast(`${icon('check')} Posted to ${esc(where)}`);
  if (p.media) URL.revokeObjectURL(p.media.preview);
  st.post = { ...zFresh(), ids: p.ids };
  await adminLoad();
}

async function zDo(what, extra, done) {
  const st = S.adm;
  if (!st || st.busy) return;
  st.busy = true;
  adminRender();
  const r = await adminSocialDo(what, extra);
  st.busy = false;
  if (S.adm !== st) return;
  if (!r.ok) { adminRender(); toast(esc(r.error || "That didn't work"), 'error'); return; }
  zLoaded(st, r);
  adminRender();
  if (done) toast(done);
}

// Stats: the news emails on the clipboard, or every player as a spreadsheet (CSV, opens in Excel,
// Numbers or Google Sheets).
async function adminEmails(how) {
  const st = S.adm;
  if (!st || st.busy) return;
  st.busy = true;
  adminRender();
  const r = await adminExport();
  st.busy = false;
  if (S.adm === st) adminRender();
  if (!r.ok) { toast(esc(r.error || "Couldn't get the players"), 'error'); return; }
  if (how === 'news') {
    const mails = [...new Set(r.players.filter((p) => p.news && p.email).map((p) => p.email))];
    if (!mails.length) { toast('Nobody has said yes to news yet'); return; }
    const ok = await copyText(mails.join(', '));
    toast(ok ? `Copied ${mails.length} email${mails.length === 1 ? '' : 's'}. Paste them into Bcc.` : "Couldn't copy. Download the spreadsheet instead.", ok ? '' : 'error');
    return;
  }
  const cell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const safe = (s) => (/^[=+\-@]/.test(s) ? `'${s}` : s); // a crew name like =SUM(...) stays text in Excel
  const iso = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
  const rows = [
    ['Crew name', 'Email', 'Signs in with', 'Said yes to news', 'Joined', 'Last seen', 'Minutes played', 'Online games', 'Online wins', 'Rating', 'All games (with practice)', 'Supporter', 'Blocked'],
    ...r.players.map((p) => [safe(p.name), p.email || '', p.google ? 'Google' : 'Name + PIN', p.news ? 'yes' : 'no', iso(p.created), iso(p.seen), Math.round(p.played / 60), p.games, p.wins, p.rating, p.all, p.supporter ? 'yes' : '', p.banned ? 'yes' : '']),
  ];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿', rows.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `griddown-players-${iso(Date.now())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  toast(`Downloaded ${r.players.length} player${r.players.length === 1 ? '' : 's'}`);
}

const ADM_DONE = { kick: 'Kicked', mute: 'Muted', unmute: 'Unmuted', ban: 'Blocked', unban: 'Unblocked', supporter: 'Now a supporter', unsupporter: 'No longer a supporter', close: 'Room closed' };
const ADM_TWO_TAP = new Set(['kick', 'ban', 'close']);
let admArmTimer = null;
async function adminDo(el) {
  const st = S.adm;
  if (!st || st.busy) return;
  const a = el.dataset.a;
  const target = { id: el.dataset.id || undefined, conn: el.dataset.conn || undefined, code: el.dataset.code || undefined };
  const key = `${a}:${target.id || target.conn || target.code || ''}`;
  clearTimeout(admArmTimer);
  if (ADM_TWO_TAP.has(a) && st.arm !== key) {
    st.arm = key;
    adminRender();
    toast(`Tap again to ${{ kick: 'kick them', ban: 'block them', close: 'close the room' }[a]}`);
    admArmTimer = setTimeout(() => { if (S.adm === st && st.arm === key) { st.arm = null; adminRender(); } }, 4000);
    return;
  }
  st.arm = null;
  st.busy = true;
  adminRender();
  const r = await adminAct(a, target);
  st.busy = false;
  if (S.adm !== st) return;
  if (!r.ok) toast(esc(r.error || "That didn't work"), 'error');
  else toast(a === 'kick' && !r.kicked ? 'They had already left' : `${ADM_DONE[a] || 'Done'}${r.name ? `: ${esc(r.name)}` : ''}`);
  await adminLoad();
}

// ================================================================== DOWNLOAD THE APP
// The game installs as an app (manifest.webmanifest + sw.js). Only the admin and supporters can
// install it for now: everyone else sees the button greyed out (a tap says how to get it early),
// and their page has no manifest or worker.
const INSTALL = { prompt: null, on: false };
const inApp = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); INSTALL.prompt = e; });
window.addEventListener('appinstalled', () => { INSTALL.prompt = null; toast('Grid Down is on your home screen'); });

function installOn() {
  if (INSTALL.on || !appEarly()) return;
  INSTALL.on = true;
  if (!document.querySelector('link[rel="manifest"]')) {
    const l = document.createElement('link');
    l.rel = 'manifest';
    l.href = 'manifest.webmanifest';
    document.head.appendChild(l);
  }
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}

const appEarly = () => isAdmin() || isSupporter();

function downloadBtn() {
  const on = appEarly();
  if (on && inApp()) return '';
  return on
    ? `<button class="btn dl" data-act="download">${icon('download')}<span><b>Download the app</b><small>${isSupporter() ? 'Supporters get it first. Thank you!' : 'Put Grid Down on your home screen'}</small></span></button>`
    : `<button class="btn dl soon" data-act="download-soon" aria-disabled="true">${icon('download')}<span><b>Download the app</b><small>Coming soon. Supporters get it first.</small></span></button>`;
}

// For everyone who isn't a supporter yet: how to get the app early.
function earlyPanel() {
  const a = account();
  return `<h2>Get the app first</h2>
    <p>The Grid Down app is coming soon. <b>Supporters get it first</b>, plus a gold heart <span class="sup-inline">${icon('heart')}</span> next to their name on the leaderboard and in every game.</p>
    <p class="muted">Give any amount on the Support page. So we can find your profile, use the email you sign in with${a ? `, or put your crew name (<b>${esc(a.name)}</b>) where it asks` : ''}. We'll unlock it on your profile.</p>
    ${supportBtn('primary big')}`;
}

// Became a supporter (the admin marked them): say thanks once, and open the app download.
function supporterNews() {
  const a = account();
  if (!a) return;
  installOn();
  const key = `gd.sup.told.${a.id}`;
  if (!store.get(key)) {
    store.set(key, '1');
    toast('You\'re a Grid Down Supporter. Thank you! The app download is unlocked on the home screen.', 'big');
  }
  if (S.screen === 'home' && !S.panel) renderHome();
}

async function installApp() {
  if (!appEarly()) return;
  installOn();
  if (inApp()) { toast("You're already in the app"); return; }
  if (INSTALL.prompt) {
    const p = INSTALL.prompt;
    INSTALL.prompt = null;
    try {
      await p.prompt();
      const c = await p.userChoice;
      if (c && c.outcome === 'accepted') toast('Installing Grid Down…');
    } catch { /* closed */ }
    return;
  }
  S.panel = 'install';
  renderHomePanel();
}

function installPanel() {
  const ios = isIOS();
  const steps = [
    ['On iPhone or iPad (Safari)', 'Tap the <b>Share</b> button (the square with an arrow), then <b>Add to Home Screen</b>.'],
    ['On Android (Chrome)', 'Tap <b>⋮</b> at the top right, then <b>Install app</b> or <b>Add to Home screen</b>.'],
    ['On a computer (Chrome or Edge)', 'Click the install icon at the right end of the address bar, or <b>⋮</b> then <b>Install Grid Down</b>.'],
  ];
  if (!ios) steps.push(steps.shift());
  return `<h2>Download the app</h2>
    <p class="muted">Grid Down goes on your home screen like any app: full screen, its own icon, no browser bar.</p>
    <ol class="dl-steps">${steps.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol>
    <p class="muted small">If your browser doesn't show Install yet, wait a few seconds after the page loads and try again.</p>`;
}

// From watching a game back to the open lobby.
function exitToStreet() {
  stopPresent();
  leaveSession();
  if (B3.board) B3.board.unmount();
  enterStreet();
}

function netBar(show) {
  const el = $('netbar');
  if (el) el.classList.toggle('on', !!show);
}

// ================================================================== THE OPEN LOBBY
// Everyone who opens it is in one place: who's here, the open games, and a shared chat.
// From here you join a game that's waiting, start one, or watch one that's going.

async function enterStreet() {
  const name = needName();
  if (!name) return;
  leaveStreet();
  const o = new Online();
  S.street = o;
  attachVoice(o, { lobby: true });
  watchVoice(() => S.street === o);
  wireMod(o);
  renderStreet();
  o.on('lobby', () => { if (S.street === o && S.screen === 'street') updateStreet(); });
  o.on('lobbychat', (m) => {
    if (S.street !== o || S.screen !== 'street') return;
    addStreetChat(m, true);
    if (m.n !== o.lobbyMe) sfx.click();
  });
  const r = await o.enterLobby(name, myAvatar());
  if (S.street !== o) return;
  if (!r.ok) {
    leaveStreet();
    renderHome();
    toast(esc(r.error || "Couldn't reach the lobby"), 'error');
    return;
  }
  updateStreet();
  // first time here: the guide shows them around (people who closed the old help box have seen it)
  if (!store.get(LG_KEY) && !store.get('gd.lobbyhelp')) setTimeout(() => { if (S.street === o && S.screen === 'street') startLobbyGuide(); }, 450);
}

function leaveStreet() {
  endLobbyGuide();
  if (S.street) {
    detachVoice();
    if (voiceUnsub) { voiceUnsub(); voiceUnsub = null; }
    S.street.leave();
    S.street = null;
  }
}

function renderStreet() {
  S.screen = 'street';
  setMusic('menu');
  app.innerHTML = `
<main class="lobby street">
  ${keyArt()}
  <header class="bar"><button class="iconbtn" data-act="street-back" aria-label="Back">${icon('back')}</button><span class="bar-title">OPEN LOBBY</span><span class="bar-right"><button class="iconbtn" data-act="share-lobby" aria-label="Invite people to the lobby" title="Invite people">${icon('share')}</button><button class="iconbtn" data-act="lobby-guide" aria-label="How the lobby works" title="How the lobby works">${icon('info')}</button></span></header>
  <div class="lobby-inner">
    <p class="st-intro">Meet up here. Jump into a game that&#39;s waiting, start your own, or watch one that&#39;s going. New here? Tap the <b>i</b> up top.</p>
    <section class="st-people" id="st-people"><p class="waiting"><span class="pulse"></span>Connecting…</p></section>
    <button class="btn primary big" data-act="street-create">${icon('plus')} Start a game</button>
    <p class="label" id="st-games">Games</p>
    <p class="st-sub">Green = waiting for players, tap <b>Join</b>. Amber = already playing, tap <b>Watch</b>.</p>
    <section class="st-rooms" id="st-rooms"></section>
  </div>
  <section class="st-dock">
    <div class="st-dock-top"><b>Lobby chat</b><span class="st-mic" id="st-mic"></span>${voiceBtn()}</div>
    <div class="st-chat" id="st-chat" aria-live="polite"></div>
    <form class="chat-form" data-form="lobbychat"><input id="st-chat-in" maxlength="140" placeholder="Say hi, find a game…" autocomplete="off" enterkeyhint="send"><button class="btn primary" type="submit">Send</button></form>
  </section>
  <div id="home-sheet"></div>
</main>`;
}

function updateStreet() {
  const o = S.street;
  if (!o || S.screen !== 'street' || !o.lobby) return;
  const L = o.lobby;
  const people = L.people || [];
  $('st-people').innerHTML = `<div class="st-count"><b>${people.length}</b> here now${L.playing ? ` · <b>${L.playing}</b> in games` : ''}</div>
    <div class="st-faces">${people.slice(0, 30).map((p) => `<span class="st-face${p.n === o.lobbyMe ? ' me' : ''}${p.voice ? ' onmic' : ''}" data-vp="L${p.n}">${faceHTML(p)}${p.voice ? `<i class="st-micdot">${icon(p.muted ? 'mute' : 'mic')}</i>` : ''}<small>${nameSup(p.name, p.sup)}</small></span>`).join('')}</div>`;
  const onMic = people.filter((p) => p.voice).length;
  const mic = $('st-mic');
  if (mic) mic.innerHTML = onMic ? `${icon('mic')} ${onMic}/${L.voiceMax || 8} on the mic` : voiceSnapshot().joined ? '' : 'Tap the mic to talk';
  applyVoiceChrome();
  const rooms = L.rooms || [];
  $('st-rooms').innerHTML = rooms.length ? rooms.map((r) => {
    const RR = getRules(r.rules);
    const full = r.n >= r.max;
    const state = r.status === 'waiting' ? `<em class="st-pill wait">Waiting · ${r.n}/${r.max}</em>` : r.status === 'playing' ? `<em class="st-pill live">Playing · round ${r.round || 1}</em>` : '<em class="st-pill">Finished</em>';
    const btn = r.status === 'waiting'
      ? `<button class="btn primary" data-act="street-join" data-code="${esc(r.code)}" ${full ? 'disabled' : ''}>${full ? 'Full' : 'Join'}</button>`
      : `<button class="btn" data-act="street-watch" data-code="${esc(r.code)}">${icon('zoom')} Watch</button>`;
    return `<div class="st-room">
      <div class="st-room-top"><b>${esc(r.host)}'s game</b>${state}</div>
      <small>${esc(RR.short)} · ${r.mode === 'nightshift' ? 'Night Shift' : `${r.mode === 'teams' ? 'Teams · ' : r.mode === 'raiders' ? 'Raiders · ' : ''}${esc(lengthName(r.winPoints || 10))} (${r.winPoints || 10} pts)`} · ${r.names.map(esc).join(', ')}${r.watchers ? ` · ${r.watchers} watching` : ''}</small>
      ${btn}
    </div>`;
  }).join('') : '<p class="muted st-empty">No open games right now. Tap <b>Start a game</b> and people here can join you.</p>';
  const chat = $('st-chat');
  if (chat && !chat.dataset.filled) {
    chat.dataset.filled = '1';
    chat.innerHTML = '';
    if (!o.lobbyChatLog.length) chat.innerHTML = '<p class="muted st-none">No messages yet. Say hi.</p>';
    for (const m of o.lobbyChatLog) addStreetChat(m, false);
  }
}

function addStreetChat(m, scroll) {
  const chat = $('st-chat');
  if (!chat) return;
  const none = chat.querySelector('.st-none');
  if (none) none.remove();
  const p = document.createElement('p');
  p.innerHTML = `${faceHTML(m, 'sm')}<b>${esc(m.name)}</b> ${esc(m.text)}`;
  chat.appendChild(p);
  while (chat.children.length > 40) chat.firstChild.remove();
  if (scroll || chat.children.length) chat.scrollTop = chat.scrollHeight;
}

// ---- the lobby guide (ui/lobbyguide.js) ---------------------------------------------------------
// One card per part of the lobby: that part lights up, the card says what it does and the
// narrator reads it out. Opens by itself the first time someone lands here; the i up top opens it again.
const LG_KEY = 'gd.lobbyguide';
const LG = { on: false, i: 0, said: 0, timers: [] };

function startLobbyGuide() {
  if (S.screen !== 'street' || LG.on || TOUR.on) return;
  store.set(LG_KEY, '1');
  S.panel = null;
  renderHomePanel();
  rulesStop();
  LG.on = true;
  let host = $('lg');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'lg';
  host.className = 'tour lg';
  host.innerHTML = '<div class="tour-block"></div><div class="tour-spot none" id="lg-spot"></div><div class="tour-card center" id="lg-card" role="dialog" aria-live="polite"></div>';
  document.body.appendChild(host);
  lgGo(0);
}

function lgGo(i) {
  if (!LG.on) return;
  const total = LOBBY_STEPS.length;
  i = Math.max(0, Math.min(total - 1, i));
  LG.i = i;
  const step = LOBBY_STEPS[i];
  const card = $('lg-card');
  if (!card) return;
  card.innerHTML = `<div class="tour-top"><span class="tour-count">${i + 1} / ${total}</span><div class="tour-bar"><i style="width:${Math.round(((i + 1) / total) * 100)}%"></i></div>${LOBBY_VOICED ? narrBtn('icon') : ''}<button class="tour-skip" data-act="lg-close">Close ${icon('x')}</button></div>
    <h3>${step.title}</h3>
    <p>${step.text}</p>
    ${step.last ? `<div class="lg-learn"><button class="btn" data-act="lg-rules">${icon('book')} How to play</button><button class="btn" data-act="lg-tour">${icon('dice')} Walkthrough</button></div>` : ''}
    <div class="tour-nav">${i ? '<button class="btn" data-act="lg-back">Back</button>' : '<span></span>'}<button class="btn primary" data-act="${step.last ? 'lg-close' : 'lg-next'}">${step.last ? 'Got it' : 'Next'}</button></div>`;
  // bring the part it's about into view (the top of the page for the bar up top)
  const r = lgRect(step);
  const first = step.target ? document.querySelector(step.target) : null;
  if (r && first && getComputedStyle(first).position !== 'fixed') window.scrollBy(0, r.top - Math.max(70, window.innerHeight * 0.2));
  LG.timers.forEach(clearTimeout);
  LG.timers = [setTimeout(lgLayout, 60), setTimeout(lgLayout, 400)];
  lgLayout();
  lgSay(step);
}

// What a step lights up: everything its selector matches, as one box.
function lgRect(step) {
  const rects = step.target ? [...document.querySelectorAll(step.target)].map((el) => el.getBoundingClientRect()).filter((x) => x.width && x.height) : [];
  if (!rects.length) return null;
  const left = Math.min(...rects.map((x) => x.left));
  const top = Math.min(...rects.map((x) => x.top));
  const right = Math.max(...rects.map((x) => x.right));
  const bottom = Math.max(...rects.map((x) => x.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

// The card goes on whichever side of the lit-up part has room, and the glow stays clear of it.
function lgLayout() {
  if (!LG.on) return;
  const step = LOBBY_STEPS[LG.i];
  const spot = $('lg-spot');
  const card = $('lg-card');
  if (!step || !spot || !card) return;
  const r = lgRect(step);
  if (!r) {
    spot.className = 'tour-spot none';
    card.className = 'tour-card center';
    return;
  }
  const H = window.innerHeight;
  const room = { top: r.top, bottom: H - r.bottom };
  card.className = 'tour-card at-bottom';
  const need = card.offsetHeight + 24;
  let place = step.place || (room.bottom >= room.top ? 'bottom' : 'top');
  const other = place === 'top' ? 'bottom' : 'top';
  if (room[place] < need && room[other] >= need) place = other;
  card.className = `tour-card ${place === 'top' ? 'at-top' : 'at-bottom'}`;
  const c = card.getBoundingClientRect();
  const pad = 6;
  let top = Math.max(2, r.top - pad);
  let bottom = Math.min(H - 2, r.bottom + pad);
  if (place === 'top') top = Math.max(top, c.bottom + 4);
  else bottom = Math.min(bottom, c.top - 4);
  const left = Math.max(2, r.left - pad);
  spot.className = 'tour-spot';
  spot.style.left = `${left}px`;
  spot.style.top = `${top}px`;
  spot.style.width = `${Math.min(window.innerWidth - left - 2, r.width + pad * 2)}px`;
  spot.style.height = `${Math.max(24, bottom - top)}px`;
}

// The narrator reads the card (once its recordings are in). A newer card cuts off the last line.
function lgSay(step) {
  const n = ++LG.said;
  stopSpeech();
  if (!LOBBY_VOICED || !narratorOn()) return;
  const next = LOBBY_STEPS[LOBBY_STEPS.indexOf(step) + 1];
  preload([step, next].filter(Boolean).map((st) => ['lobby', st.id]));
  speak('lobby', step.id).then((ms) => {
    if (!LG.on || LG.said !== n) { stopSpeech(); return; }
    // sound wasn't allowed yet: say it on their next tap
    if (!ms && audio().sfx) document.addEventListener('pointerdown', () => setTimeout(() => { if (LG.on && LG.said === n) lgSay(step); }, 150), { once: true });
  });
}

function endLobbyGuide() {
  if (!LG.on) return;
  LG.on = false;
  LG.said++;
  stopSpeech();
  LG.timers.forEach(clearTimeout);
  LG.timers = [];
  const host = $('lg');
  if (host) host.remove();
}

window.addEventListener('resize', () => { if (LG.on) lgLayout(); });

// Watch a game that's going, without a seat.
async function watchGame(code) {
  const name = needName() || 'Watcher';
  const o = new Online();
  const r = await o.watch(code, name);
  if (!r.ok) {
    o.leave();
    toast(esc(r.error || "Couldn't open that game"), 'error');
    return;
  }
  leaveStreet();
  leaveSession();
  S.session = o;
  wireOnline(o);
  if (o.state) enterGame(o);
}

const watching = () => { const s = sess(); return !!(s && s.kind === 'online' && s.watching); };

function renderLobby() {
  const o = sess();
  if (!o || o.kind !== 'online') return;
  S.screen = 'lobby';
  setMusic('menu');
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
    seats.push(`<div class="seat" data-vp="${esc(p.id)}" style="--pc:${colorHex(p.color)}">${faceHTML(p)}<span class="nm">${nameSup(p.name, p.sup)}</span>${tags}${voicePeerBtn(p)}${isHost && p.id !== o.pid ? `<button class="iconbtn" data-act="kick" data-id="${esc(p.id)}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`);
  }
  const n = room.players.length;
  app.innerHTML = `
<main class="lobby">
  ${keyArt()}
  <header class="bar"><button class="iconbtn" data-act="leave-room" aria-label="Leave">${icon('back')}</button><span class="bar-title">ONLINE ROOM</span>${voiceBtn()}</header>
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
    <div class="room-help">${isHost
    ? `<b>This is your room.</b> Send the link (or the 4-letter code) to friends, or wait for people from the open lobby. Pick a map, add CPU crews to fill seats, then tap <b>Start game</b>.`
    : `<b>You're in.</b> The host picks the map and starts the game when everyone's here. Tap the mic to talk with the room.`}</div>
    ${isHost ? modePicker('room-mode', room.mode || null, true, roomRunsRaiders(room)) : `<div class="map-now">${icon(room.mode === 'nightshift' ? 'dead' : 'crown')}<span>Game: <b>${MODE_NAMES[room.mode] || 'Classic'}</b>${room.mode === 'nightshift' ? ' · secret Looters, nights and votes' : room.mode === 'teams' ? ' · partners sit across, team points win' : room.mode === 'raiders' ? ' · stop the Raider gang before it takes the city' : ''}</span></div>`}
    ${isHost ? mapPicker('room-map', R.id) : `<div class="map-now">${icon('map')}<span>Map: <b>${esc(R.short)}</b> · ${esc(R.blurb)}</span></div>`}
    ${room.mode === 'nightshift' ? '' : isHost ? lengthPicker('room-len', room.winPoints || 10) : `<div class="map-now">${icon('end')}<span>Length: <b>${esc(lengthName(room.winPoints || 10))}</b> · first to ${room.winPoints || 10} points</span></div>`}
    <div class="seats">${seats.join('')}</div>
    ${isHost ? `<button class="btn ghost open-toggle" data-act="room-open" aria-pressed="${room.open !== false}">${icon(room.open !== false ? 'check' : 'x')} ${room.open !== false ? 'Listed in the open lobby (anyone can join or watch)' : 'Private: only people with the link'}</button>`
    : room.open === false ? '' : '<p class="hint">This room shows in the open lobby, so others can join or watch.</p>'}
    ${voiceSnapshot().joined ? '' : `<p class="hint">Tap the mic to talk with this room. The browser asks for the microphone only then.</p>`}
    ${isHost ? `
      <button class="btn" data-act="addbot" ${n >= max ? 'disabled' : ''}>${icon('cpu')} Add a CPU crew</button>
      <button class="btn primary big" data-act="start" ${roomShort(room, n, min) ? 'disabled' : ''}>Start game</button>
      <p class="hint">${roomShort(room, n, min) || `${n} of ${max} seats filled. Start when everyone's in.`}</p>`
    : `<p class="waiting"><span class="pulse"></span>Waiting for ${esc(host ? host.name : 'the host')} to start…</p>`}
    ${voiceSnapshot().joined ? `<div class="voice-card"><h3>VOICE</h3>${voiceSettingsBlock()}</div>` : ''}
  </div>
</main>`;
  applyVoiceChrome();
}

function leaveSession() {
  if (voiceUnsub) { voiceUnsub(); voiceUnsub = null; }
  detachVoice();
  closeVoicePop();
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
  stopPresent();
  leaveSession();
  if (B3.board) B3.board.unmount();
  renderHome();
}

// ================================================================== GAME

function enterGame(s) {
  stopPresent();
  S.screen = 'game';
  setMusic('game');
  R = rulesOf(s.view());
  G = freshG();
  if (s.kind === 'online' && s.chatLog) G.chat = s.chatLog;
  const mode = s.kind === 'online' ? (s.watching ? `WATCHING ${esc(s.watching)}` : `ROOM ${esc(s.code)}`) : s.hotseat ? 'PASS &amp; PLAY' : 'PRACTICE';
  const goal = s.view().winPoints || 10;
  const ns = s.view().mode === 'nightshift';
  const teams = s.view().mode === 'teams';
  const raid = s.view().mode === 'raiders';
  const label = `${R.id === 'base' ? mode : `${mode} · ${esc(R.short.toUpperCase())}`}${ns ? ' · NIGHT SHIFT' : teams ? ` · TEAMS TO ${goal}` : `${raid ? ' · RAIDERS' : ''}${goal !== 10 ? ` · FIRST TO ${goal}` : ''}`}`;
  app.innerHTML = `
<main class="game${bigBoard() ? ' big-board' : ''}" id="game">
  <header class="topbar">
    <div class="top-side"><button class="iconbtn" data-act="menu" aria-label="Menu">${icon('menu')}</button><button class="iconbtn" data-act="rules" aria-label="How to play" title="How to play">${icon('info')}</button></div>
    <div class="title"><b>GRID DOWN</b><span id="g-sub">${label}</span></div>
    <div class="top-side right">${s.kind === 'online' && !s.watching ? voiceBtn() : '<span class="iconbtn ghosted"></span>'}<button class="iconbtn" data-act="log" aria-label="Game log and chat">${icon('chat')}<i class="badge-n" id="g-unread"></i></button></div>
  </header>
  <section class="players" id="g-players"></section>
  <section class="team-bar" id="g-teams"></section>
  <div class="status" id="g-status"></div>
  <div class="ns-strip" id="g-ns" ${ns ? '' : 'hidden'}></div>
  <div class="ns-strip rd-strip" id="g-rd" hidden></div>
  <section class="board-wrap" id="g-boardwrap">
    <div class="board-holder" id="g-board"></div>
    <div class="board3d-holder" id="g-board3d"></div>
    <div class="dice" id="g-dice"></div>
    <div class="pile" id="g-pile" hidden></div>
    <button class="supply" id="g-supply" data-act="supply" aria-label="The supply and the ${esc(R.cardName.toLowerCase())} deck"></button>
    <div class="board-tools" id="g-tools"></div>
    <div class="turn-banner" id="g-banner" hidden></div>
    <div class="coach" id="g-coach" hidden></div>
  </section>
  <button class="ticker" id="g-ticker" data-act="log"></button>
  <section class="hand" id="g-hand"></section>
  <nav class="actions" id="g-actions"></nav>
  <div id="g-sheet"></div>
  <div class="cover" id="g-cover"></div>
</main>`;
  G.roll = makeRoller();
  ambient($('g-boardwrap'), { count: 14, before: $('g-dice') });
  watchBoardShape();
  if (s.kind === 'local') s.on(() => { if (S.session === s) updateGame(); });
  updateGame();
  start3D();
}

// A tall board area (a phone held upright) has room under the 3D city: the stylesheet lays
// the round tools along the bottom there (.tall) rather than down the side.
let boardShapeObs = null;
function watchBoardShape() {
  const wrap = $('g-boardwrap');
  if (boardShapeObs) boardShapeObs.disconnect();
  if (!wrap || typeof ResizeObserver !== 'function') return;
  boardShapeObs = new ResizeObserver(() => {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (w && h) wrap.classList.toggle('tall', w / h < 0.9);
  });
  boardShapeObs.observe(wrap);
}

// The dice (ui/rollDie.js): every roll, the opening one-die roll and each turn's two dice,
// is held, shaken and let go.
function makeRoller() {
  const r = createRoller($('g-boardwrap'), {
    sound: {
      dice: () => sfx.dice(),
      clack: (k) => sfx.clack(k),
      shakeStart: () => { unlock(); sfx.rattle(); vibrate(15); },
      shakeMove: (speed) => { if (speed > 3) sfx.rattle(); },
      shakeStop: () => {},
    },
  });
  r.onThrow = async () => {
    G.rollThrown = true;
    renderActions(SHOW.shown || view());
    const res = await send({ type: G.rollFor === 'order' ? 'ROLL_ORDER' : 'ROLL' });
    if (!res.ok) {
      // didn't go through (connection, not your roll after all): put the die back
      G.rollThrown = false;
      r.hide();
      paint();
    }
  };
  return r;
}

// The dice wait in the middle of the board whenever it's your roll: one die for the opening
// roll, two at the start of each turn (unless you're busy playing a card or placing routes first).
function renderRollZone(v) {
  const r = G.roll;
  if (!r) return;
  const s = sess();
  const phase = v.status === 'playing' && myTurn(v) ? v.phase : null;
  const ready = (phase === 'order' && !(G.sheet && G.sheet.type === 'howto')) || (phase === 'roll' && !G.mode && !(G.sheet && G.sheet.type !== 'over'));
  // the walkthrough's board only rolls on a try-it step
  const tourHolds = TOUR.on ? !tryOf(TOUR_STEPS[TOUR.i]) || TOUR.tried : !!(s && s.tutorial);
  const mine = ready && !SHOW.busy && !G.coverFor && !G.rollThrown && !tourHolds;
  if (mine) {
    const hot = s && s.kind === 'local' && s.hotseat;
    G.rollFor = phase;
    r.present(hot ? `${(v.players[v.me].name || '').toUpperCase()}'S ROLL` : 'YOUR ROLL', phase === 'order' ? 1 : 2);
  } else if (r.mode === 'present' || r.mode === 'hand') r.hide();
}

// The zones still face down, stacked in the corner while the city is laid out.
function renderPile(v) {
  const el = $('g-pile');
  if (!el) return;
  const left = v.layout ? v.layout.left : 0;
  if (!left || v.status !== 'playing') { el.hidden = true; el.innerHTML = ''; return; }
  const back = `<svg viewBox="-50 -46 100 92">${tileBackSVG()}</svg>`;
  el.hidden = false;
  el.innerHTML = `<div class="pile-stack">${back}${left > 1 ? back : ''}${left > 2 ? back : ''}</div><div class="pile-n"><b>${left}</b><span>face down</span></div>`;
}

function updateGame() {
  const s = sess();
  if (!s || S.screen !== 'game') return;
  const v = s.view();
  if (!v) return;
  R = rulesOf(v);
  if (G.lastSeq === null) {
    G.lastSeq = v.seq;
    SHOW.queue = [];
    // A new game (it starts with everyone rolling), a game already going, a walkthrough
    // step: just show it.
    showView(v, s.me);
    return;
  }
  if (v.seq !== G.lastSeq) {
    G.lastSeq = v.seq;
    SHOW.queue.push({ v, viewer: s.me });
    pump();
    return;
  }
  // Same move, something else changed (who's connected, a timer): refresh what's on screen.
  if (SHOW.busy) paint(SHOW.shown);
  else showView(v, s.me);
}

// Put a settled view on screen: whose screen it is (pass & play), the board mode and
// sheets it calls for, the turn banner, then draw.
function showView(v, viewer) {
  const s = sess();
  SHOW.shown = v;
  if (s && s.kind === 'local' && s.hotseat && G.viewerShown !== viewer) {
    // Pass & play: hide the screen until the next person has the phone (not needed for
    // the opening rolls and laying out the city, where nobody's cards are showing yet).
    if (G.viewerShown !== null && v.status === 'playing' && v.phase !== 'order' && v.phase !== 'layout') G.coverFor = viewer;
    G.viewerShown = viewer;
    G.mode = null;
    if (G.sheet && G.sheet.type !== 'over') G.sheet = null;
    resetDrafts();
  }
  autoMode(v);
  autoSheet(v);
  if (!nsAnnounce(v)) maybeAnnounce(v);
  nsAudio(v, { narrate: narratorOn(), gameId: G.audioId || (G.audioId = String(Math.random())) });
  paint(v);
}

function paint(v = SHOW.shown || view()) {
  if (!v || S.screen !== 'game') return;
  renderPlayers(v);
  renderStatus(v);
  renderNS(v);
  renderRD(v);
  renderBanner(v);
  renderBoard(v);
  renderDice(v);
  renderPile(v);
  renderRollZone(v);
  renderSupply(v);
  renderTicker(v);
  renderHand(v);
  renderActions(v);
  renderSheet(v);
  renderCover(v);
  renderCoach(v);
  armHint(v);
  armAutoEnd(v);
}

// ------------------------------------------------------------------ spoken hints
// If it's your move and nothing happens for a while, the narrator says what to do.
// One line per step, never more often than every 30 seconds. Off in the menu ("Spoken hints").
const HINTS_KEY = 'gd.hints';
const hintsOn = () => store.get(HINTS_KEY) !== '0';

// ---- the narrator: reads the walkthrough and How to play out loud --------------------------------
// One switch for both, kept on this phone. It shows on the walkthrough card, the How to play sheet
// and in Sound.
const BIG_KEY = 'gd.bigboard';
const bigBoard = () => store.get(BIG_KEY) === '1';
const NARR_KEY = 'gd.narrator';
const narratorOn = () => store.get(NARR_KEY) !== '0';
const narrBtn = (cls) => (cls === 'icon'
  ? `<button class="tour-narr" data-act="narrator-toggle" data-narr="icon" aria-label="Narrator ${narratorOn() ? 'on' : 'off'}" title="Narrator ${narratorOn() ? 'on' : 'off'}">${icon(narratorOn() ? 'sound' : 'mute')}</button>`
  : `<button class="${cls}" data-act="narrator-toggle" data-narr="${cls}">${icon(narratorOn() ? 'sound' : 'mute')} Narrator: ${narratorOn() ? 'on' : 'off'}</button>`);
function narratorToggle() {
  store.set(NARR_KEY, narratorOn() ? '0' : '1');
  document.querySelectorAll('[data-act="narrator-toggle"]').forEach((b) => { b.outerHTML = narrBtn(b.dataset.narr); });
  if (!narratorOn()) { rulesStop(); TOUR.said++; LG.said++; stopSpeech(); return; }
  if (TOUR.on) tourSay(TOUR_STEPS[TOUR.i]);
  else if (LG.on) lgSay(LOBBY_STEPS[LG.i]);
  else if (document.querySelector('.rules')) rulesRead(0);
}

// How to play, read section by section. The section being read is lit up; a section's speaker
// button reads from there. Closing the sheet stops him.
const RS = { on: false, n: 0, sec: '', timer: 0, watch: 0 };
const rulesWin = () => (S.screen === 'game' && sess() && sess().state && sess().state.winPoints) || R.winPoints;
function rulesMark() {
  document.querySelectorAll('.rules .rsec').forEach((el) => el.classList.toggle('speaking', RS.on && el.dataset.sec === RS.sec));
}
function rulesStop() {
  RS.n++;
  clearTimeout(RS.timer);
  clearInterval(RS.watch);
  if (RS.on) stopSpeech();
  RS.on = false;
  RS.sec = '';
  rulesMark();
}
function rulesRead(from) {
  rulesStop();
  if (!narratorOn() || !document.querySelector('.rules')) return;
  const secs = rulesSections(R, rulesWin());
  const n = RS.n;
  RS.on = true;
  // the sheet can close any number of ways; when it's gone, so is the voice
  RS.watch = setInterval(() => { if (!document.querySelector('.rules')) rulesStop(); }, 400);
  const say = (i) => {
    if (RS.n !== n) return;
    if (i >= secs.length || !audio().sfx) { rulesStop(); return; }
    RS.sec = secs[i].id;
    rulesMark();
    const kn = (f) => [f.slice(0, f.indexOf('/')), f.slice(f.indexOf('/') + 1)];
    preload(secs.slice(i + 1, i + 2).map((x) => kn(x.file)));
    speak(...kn(secs[i].file)).then((ms) => {
      if (RS.n !== n) return;
      RS.timer = setTimeout(() => say(i + 1), ms ? ms + 450 : 300);
    });
  };
  say(Math.max(0, from));
}
const HINT = { idleMs: 20000, gapMs: 30000, id: '', key: null, timer: 0, lastAt: -1e9, said: new Set() };

function hintFor(v) {
  if (!v || v.status !== 'playing') return null;
  if (v.phase === 'discard') return v.discard && v.discard[v.me] !== undefined ? 'discard' : null;
  if (!myTurn(v)) return null;
  switch (v.phase) {
    case 'order': return G.rollThrown ? null : 'order';
    case 'layout': return 'layout';
    case 'setup': return v.setup.need === 'camp' ? 'setup-camp' : 'setup-route';
    case 'roll': return G.mode ? null : 'roll';
    case 'raiders': return 'raiders';
    case 'steal': return 'steal';
    case 'main': {
      if (G.mode || (G.sheet && G.sheet.type !== 'cards')) return null;
      if (leftoverMoves(v).length) return 'build';
      if (total(v.players[v.me].hand) >= 4 && !HINT.said.has(`trade:${v.round}`)) return 'trade';
      return autoEndOn() ? null : 'end';
    }
    default: return null;
  }
}

function armHint(v) {
  const s = sess();
  const quiet = !hintsOn() || !audio().sfx || TOUR.on || RS.on || (s && s.tutorial) || S.screen !== 'game' || SHOW.busy || G.coverFor || (G.build && G.build.big);
  const key = quiet ? null : hintFor(v);
  const id = key ? `${key}:${v.phase}:${v.turn}:${v.round}:${v.seq}` : '';
  if (id === HINT.id) return;
  HINT.id = id;
  HINT.key = key;
  clearTimeout(HINT.timer);
  if (key) HINT.timer = setTimeout(sayHint, HINT.idleMs);
}

function sayHint() {
  const id = HINT.id;
  if (!id || !HINT.key || S.screen !== 'game' || document.hidden) return;
  if (HINT.said.has(id)) return;
  const now = performance.now();
  if (now - HINT.lastAt < HINT.gapMs) { HINT.timer = setTimeout(sayHint, HINT.gapMs - (now - HINT.lastAt)); return; }
  HINT.said.add(id);
  if (HINT.key === 'trade') { const v = view(); if (v) HINT.said.add(`trade:${v.round}`); }
  HINT.lastAt = now;
  speak('hints', HINT.key);
}

// Any tap or key restarts the wait.
['pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, () => {
  autoEndTouch();
  if (!HINT.id) return;
  clearTimeout(HINT.timer);
  HINT.timer = setTimeout(sayHint, HINT.idleMs);
}, { capture: true, passive: true }));

// ------------------------------------------------------------------ auto end turn
// After your roll, your turn ends by itself, so nobody sits there forgetting to tap End turn.
// Nothing left you can build, buy, play or trade with the supply: it ends in 6 seconds.
// Otherwise it ends after 25 seconds with no taps; any tap starts the wait again. An open
// panel, a build being placed or a trade on the table holds it. Menu → Auto end turn.
const AE_KEY = 'gd.autoend';
const AE_IDLE = 25000;
const AE_QUICK = 6000;
const AE_SHOW = 10000; // the seconds show on End turn for the last 10
const autoEndOn = () => store.get(AE_KEY) !== 'off';
const AE = { id: '', until: 0, quick: false, tick: null, shown: '' };

// Something you could still do this turn (other than dealing with another crew).
function canStillAct(v) {
  const p = v.players[v.me];
  if (!p || !p.hand) return false;
  return leftoverMoves(v).length > 0 || hasPlayableCard(v) || R.res.some((r) => (p.hand[r] || 0) >= rateFor(v, v.me, r));
}

function autoEndLive(v) {
  const s = sess();
  return !!(autoEndOn() && s && v && S.screen === 'game' && !TOUR.on && !s.tutorial && !watching()
    && v.status === 'playing' && myTurn(v) && v.phase === 'main');
}

function armAutoEnd(v) {
  v = view() || v;
  if (!autoEndLive(v)) { stopAutoEnd(); return; }
  const id = `${v.seq}:${v.round}:${v.turn}`;
  if (id === AE.id && AE.tick) return;
  AE.id = id;
  AE.quick = !canStillAct(v);
  AE.until = Date.now() + (AE.quick ? AE_QUICK : AE_IDLE);
  clearInterval(AE.tick);
  AE.tick = setInterval(autoEndTick, 250);
  autoEndTick();
}

function stopAutoEnd() {
  clearInterval(AE.tick);
  AE.tick = null;
  AE.until = 0;
  showAutoEnd(null);
}

// A tap: they're still there, so give them the full wait again.
function autoEndTouch() {
  if (!AE.tick) return;
  AE.quick = false;
  AE.until = Date.now() + AE_IDLE;
}

function autoEndTick() {
  const v = view();
  if (!autoEndLive(v)) { stopAutoEnd(); return; }
  const now = Date.now();
  // busy on something: wait (a move playing out keeps a quick end quick)
  const engaged = G.sheet || G.mode || v.trade || G.coverFor;
  if (engaged || SHOW.busy || G.busy) {
    if (engaged) AE.quick = false;
    AE.until = Math.max(AE.until, now + (AE.quick ? AE_QUICK : AE_IDLE));
    showAutoEnd(null);
    return;
  }
  const left = AE.until - now;
  if (left > 0) { showAutoEnd(left); return; }
  stopAutoEnd();
  G.mode = null;
  G.skipFree = false;
  sfx.endTurn();
  send({ type: 'END_TURN' }).then((r) => {
    if (r && r.ok && !store.get('gd.autoend.told')) {
      store.set('gd.autoend.told', '1');
      toast('Your turn ended by itself. You can turn that off in the menu.');
    }
  });
}

function showAutoEnd(left) {
  const on = left !== null && left <= AE_SHOW;
  const n = on ? String(Math.ceil(left / 1000)) : '';
  const was = AE.shown;
  AE.shown = n;
  if (n !== was) { const v = SHOW.shown || view(); if (v && S.screen === 'game') renderStatus(v); }
  const btn = $('g-end');
  const count = $('ae-count');
  if (!btn || !count) return;
  btn.classList.toggle('ae-soon', on);
  if (count.textContent !== n) count.textContent = n;
}

// The status line while the last seconds count down.
const autoEndSub = () => (AE.tick && AE.shown ? `Ends in ${AE.shown}. Tap anywhere for more time.` : null);

// ------------------------------------------------------------------ first-game tips
//
// A new player's first games come with short tips at the moment they matter (whose roll
// it is, where to put a camp, what a 7 does...). Each shows until it's done or dismissed,
// then never again. Menu → Tips turns them off (or back on).

const TIPS_KEY = 'gd.tips';
function tipsSeen() {
  try { return new Set(JSON.parse(store.get(TIPS_KEY, '[]'))); } catch { return new Set(); }
}
const tipsOn = () => store.get('gd.tipsOff') !== '1';
function markTip(id) {
  const seen = tipsSeen();
  if (seen.has(id)) return;
  seen.add(id);
  store.set(TIPS_KEY, JSON.stringify([...seen]));
}

// Night Shift's walkthrough for a first game: a short "first time" note at the top of the
// night, dawn, vote and feed panels, each shown until you've done that step once.
const NS_FIRST = {
  'ns-night': (role) => ['Your first night', role === 'looter'
    ? '<b>Raid</b> a camp out in the dark (a guard may see you), or <b>Sabotage</b> the generator. Play <b>Smoke</b> or <b>Cut the Lights</b> to stay unseen, or a <b>Fake Tip</b> to frame someone.'
    : '<b>Guard</b> the richest camp or the generator, or <b>Patrol</b> someone you doubt. A Night card is optional: a <b>Flashlight</b> shows where someone went.'],
  'ns-dawn': (role) => ['Your first dawn', role === 'looter'
    ? 'Read what happened. Then blend in: say you stayed home, or point at a crew. <b>Anyone can lie.</b>'
    : 'Read what happened and what only <b>you</b> know. Say what you saw, or nothing. <b>Anyone can lie</b>, Looters most of all.'],
  'ns-vote': (role) => ['Your first vote', role === 'looter'
    ? 'Vote with the crowd, or push for a crew. Every honest crew cut off brings you closer to winning.'
    : 'Only vote if you are fairly sure. Every honest crew cut off brings the Looters closer to winning. <b>Skip</b> is fine.'],
  'ns-feed': (role) => ['Feeding the generator', role === 'looter'
    ? 'Feed a little so you do not stand out (everyone sees how much each crew feeds), but not enough to turn the lights on.'
    : 'Filling it wins the game for the crews, and every 5 Power you feed earns a Night card. Keep what you need to build.'],
};
function nsFirst(v, id) {
  if (!tipsOn() || !nsOn(v) || v.me < 0 || tipsSeen().has(id)) return '';
  const [head, text] = NS_FIRST[id](v.ns.roles[v.me]);
  return `<div class="ns-first"><span class="coach-tag">${icon('info')} ${head}</span><p>${text}</p></div>`;
}

function tipFor(v) {
  const me = v.me;
  const p = v.players[me];
  if (!p || v.status !== 'playing') return null;
  const mine = myTurn(v);
  const list = [];
  if (nsOn(v)) {
    const quietNs = v.phase === 'main' && mine && !G.mode && !G.sheet;
    if (v.phase === 'setup' && mine && v.setup.need === 'camp') list.push(['ns-light', 'Night Shift: the <b>City Generator</b> is in the middle. Corners around it are in its <b>light</b>, where raiders are easier to see at night.']);
    if (quietNs) list.push(['ns-feedbtn', `Tap <b>Feed</b> to put supplies in the generator (${v.ns.power}/${v.ns.target} so far). Every 5 Power you feed earns a <b>Night card</b>.`]);
    if ((v.phase === 'main' || v.phase === 'roll') && !G.sheet) list.push(['ns-rolechip', 'Tap <b>your role</b> at the top any time: your Night cards, what you saw at night, and how to win.']);
    if (v.phase === 'dusk' && nsWaitingOnMe(v) && !G.sheet) list.push(['ns-tapcamp', 'Pick <b>Guard</b> or <b>Patrol</b> in the night panel, then you can tap a glowing camp right on the board.']);
  }
  if (rdOn(v) && v.rd.max) {
    const quietRd = v.phase === 'main' && mine && !G.mode && !G.sheet;
    if ((v.phase === 'main' || v.phase === 'roll') && !G.sheet) list.push(['rd-strip', `Raiders: the gang holds <b>${v.rd.hideouts.length}</b> hideouts. At <b>${v.rd.max}</b> they take the city and everyone loses. Tap <b>the Boss</b> at the top to see what's coming.`]);
    if (quietRd && rdSpots(v, 'rd-down').length) list.push(['rd-down', 'A hideout touches your crew. Tap <b>Build</b> and <b>Tear down</b> to clear it for <b>+1 point</b>. The zone pays again.']);
    if (quietRd && v.rd.hideouts.length >= v.rd.max - 2) list.push(['rd-close', `The gang is ${v.rd.max - v.rd.hideouts.length} hideout${v.rd.max - v.rd.hideouts.length === 1 ? '' : 's'} from taking the city. Tear one down or put up a <b>Roadblock</b> (under <b>Build</b>).`]);
  }
  if (v.phase === 'order' && mine) list.push(['order', 'Everyone rolls one die. <b>Press and hold</b> anywhere on the board, shake, and <b>let go</b> to roll. The highest roll lays out the city and places first.']);
  if (v.phase === 'layout' && mine) list.push(['layout', 'You rolled highest, so <b>you lay out the city</b>. Tap an empty spot to drop the next face-down zone there, or tap <b>Place the rest</b> to drop them all at random. Then you place the first camp.']);
  if (v.phase === 'setup' && mine && v.setup.need === 'camp' && setupRound(v) === 1) list.push(['camp1', 'Tap a glowing corner for your first camp. Corners touching <b>6s and 8s</b> pay most often, and touching different resources lets you build more.']);
  if (v.phase === 'setup' && mine && v.setup.need === 'route') list.push(['route', 'Now tap a street touching that camp for a <b>supply route</b>. Routes are how you reach new corners later.']);
  if (v.phase === 'setup' && mine && v.setup.need === 'camp' && setupRound(v) === 2) list.push(['camp2', 'Your <b>second camp pays out right away</b>: one card from every zone around it. Pick resources your first camp is missing.']);
  if (v.phase === 'roll' && mine && !G.mode) list.push(['roll', 'Every turn starts with a roll: <b>press and hold</b> the board, shake, and <b>let go</b>. Each zone showing that number pays <b>everyone</b> with a camp on it, not only you.']);
  if (v.phase === 'main' && mine && !G.mode && !G.sheet) list.push(['main', `Now spend your cards. <b>Build</b> shows what you can afford, <b>Trade</b> swaps 4 for 1 with the supply or makes deals with crews. ${autoEndOn() ? 'Your turn ends by itself after a short wait, or tap <b>End turn</b> when you\'re done.' : 'Tap <b>End turn</b> when you\'re done.'}`]);
  if (v.phase === 'main' && mine && !G.mode && !G.sheet && (canPay(p.hand, pieceCost('camp')) && campSpotsFor(v, me).length)) list.push(['afford', 'You can afford a <b>camp</b> (1 point). Tap <b>Build</b>.']);
  if (v.phase === 'raiders' && mine) list.push(['raiders', 'A 7! Tap any zone to send the <b>Raiders</b> there. It stops paying out, and you take a card from a crew next to it. Pick a zone that hurts the leader.']);
  if ((v.phase === 'main' || v.phase === 'roll') && mine && hasPlayableCard(v)) list.push(['cards', 'You have a <b>radio card</b> ready. Tap <b>Cards</b> to play it, one per turn, even before you roll.']);
  const quiet = v.phase === 'main' && mine && !G.mode && !G.sheet;
  if (quiet && canPay(p.hand, pieceCost('route')) && routeSpotsFor(v, me).length && !canPay(p.hand, pieceCost('camp'))) list.push(['route-afford', 'You can afford a <b>route</b> (Parts + Fuel). Routes reach new corners, and you need a new corner for every new camp. Tap <b>Build</b>.']);
  if (quiet && canPay(p.hand, pieceCost('stronghold')) && strongholdSpotsFor(v, me).length) list.push(['strong-afford', 'You can turn a camp into a <b>stronghold</b>: worth 2 points and it pays double. Tap <b>Build</b>.']);
  if (quiet && v.deckCount > 0 && canPay(p.hand, R.cardCost)) list.push(['radio-afford', 'You can buy a <b>radio card</b> (Water + Food + Power). Guards chase the Raiders, some cards are a secret point. Tap <b>Build</b>.']);
  if (quiet && R.res.some((r) => (p.hand[r] || 0) >= 4) && !canPay(p.hand, pieceCost('route'))) list.push(['trade-stuck', 'Stuck? You have 4 of one card. Tap <b>Trade</b> and swap 4 of them for 1 card you need.']);
  if (quiet && total(p.hand) >= 7) list.push(['too-many', 'You are holding a lot of cards. If anyone rolls a 7 while you hold <b>8 or more</b>, you lose half. Spend or trade some.']);
  if (quiet && v.round >= 2) list.push(['end', `Done for this turn? Tap <b>End turn</b>${autoEndOn() ? ', or leave it and it ends by itself' : ''}. Your cards carry over to your next turn.`]);
  if (!mine && v.phase !== 'setup' && v.phase !== 'order' && v.phase !== 'layout' && v.phase !== 'discard') list.push(['waiting', 'Another crew is up. Keep an eye on the dice: when they roll a number on a zone your camp touches, <b>you get paid too</b>.']);
  const seen = tipsSeen();
  const hit = list.find(([id]) => !seen.has(id));
  return hit ? { id: hit[0], text: hit[1] } : null;
}

function renderCoach(v) {
  const el = $('g-coach');
  if (!el) return;
  const s = sess();
  const off = !tipsOn() || TOUR.on || (s && s.tutorial) || G.build || G.coverFor || SHOW.busy || (G.sheet && G.sheet.type !== 'cards');
  const tip = off ? null : tipFor(v);
  // a tip that was showing and no longer applies did its job
  if (G.tipShown && (!tip || tip.id !== G.tipShown) && !off) markTip(G.tipShown);
  G.tipShown = tip ? tip.id : (off ? G.tipShown : null);
  if (!tip) { el.hidden = true; el.innerHTML = ''; return; }
  // while the die waits in the middle of the board, the tip sits up top, clear of it
  el.classList.toggle('top', v.phase === 'order' || v.phase === 'roll');
  if (el.dataset.id === tip.id && !el.hidden) return;
  el.dataset.id = tip.id;
  el.hidden = false;
  el.innerHTML = `<div class="coach-in"><span class="coach-tag">${icon('info')} Tip</span><p>${tip.text}</p><div class="coach-row"><button class="link" data-act="tips-off">No more tips</button><button class="btn" data-act="tip-ok">Got it</button></div></div>`;
}

function resetDrafts() {
  G.trade = { give: emptyHand(R), want: emptyHand(R) };
  G.bankGive = null;
  G.goal = null;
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
  if (mode === 'layout') return v.tiles.map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
  if (RD_MODES.includes(mode)) return rdSpots(v, mode);
  if (mode === 'ns') return nsTapSpots(v);
  return [];
}

// Night Shift, at dusk: once you've picked a move that needs a target, the camps you
// could pick light up on the board, so you can tap one instead of a name.
function nsTapSpots(v) {
  const act = G.ns && G.ns.act;
  if (!['guard', 'patrol', 'raid'].includes(act)) return [];
  const ok = (j) => !v.ns.out[j] && (act === 'guard' || j !== v.me) && !(act === 'raid' && v.ns.roles[j] === 'looter');
  return v.verts.map((b, id) => (b && ok(b.p) ? id : -1)).filter((id) => id >= 0);
}

function autoMode(v) {
  if (nsOn(v) && v.phase === 'dusk') { G.mode = nsWaitingOnMe(v) && nsTapSpots(v).length ? 'ns' : null; return; }
  if (!myTurn(v)) { G.mode = null; return; }
  if (v.phase === 'setup') G.mode = v.setup.need === 'camp' ? 'camp' : 'route';
  else if (v.phase === 'layout') G.mode = 'layout';
  else if (v.phase === 'raiders') G.mode = 'raiders';
  else if (v.phase === 'main' || v.phase === 'roll') {
    if (G.mode === 'raiders') G.mode = null;
    if (v.freeRoutes > 0 && !G.mode && !G.skipFree) G.mode = 'route';
    // before the roll the only thing to place is a free Convoy route
    if (v.phase === 'roll' && G.mode && !(G.mode === 'route' && v.freeRoutes > 0)) G.mode = null;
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
      const s = sess();
      G.newBadges = s && !s.tour ? recordGame(v, { online: s.kind === 'online', hotseat: !!s.hotseat }) : [];
      if (G.newBadges.length) setTimeout(() => sfx.bonus(1), 1600);
      if (s && !s.tour && account()) pushBadges(badgeSummary());
      const won = (nsOn(v) ? nsWon(v) : v.winner === me) || (sess() && sess().hotseat) || watching();
      playCue(won ? 'win' : 'lose');
      setTimeout(() => (won ? sfx.win() : sfx.lose()), 200);
      if (won && !(s && s.tour)) setTimeout(() => celebrate(['#ffb020', '#ffe7a8', me >= 0 ? colorHex(v.players[me].color) : '#ffffff']), 350);
    }
    return;
  }
  if (me < 0) { // watching: nothing pops up that's meant for a player
    if (G.sheet && ['offer', 'discard', 'steal', 'market', 'plenty'].includes(G.sheet.type)) G.sheet = null;
    return;
  }
  // Every new game opens with "How it works" (a few pages of text, Skip on each).
  if (!G.howtoDone && ['order', 'layout', 'setup'].includes(v.phase)) {
    G.howtoDone = true;
    const s = sess();
    if (!TOUR.on && !(s && (s.tutorial || s.tour))) { G.sheet = { type: 'howto', i: 0 }; return; }
  }
  if (type === 'howto' && ['order', 'layout', 'setup'].includes(v.phase)) return; // later, a trade or a raid takes the panel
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
  if (nsOn(v)) {
    // Each Night Shift phase opens its panel once (it can be closed to look at the board).
    const want = { dusk: 'ns-night', dawn: 'ns-dawn', vote: 'ns-vote' }[v.phase] || null;
    const key = want ? `${v.ns.night}:${v.phase}` : '';
    if (key && key !== G.nsKey) {
      G.nsKey = key;
      G.ns = { act: null, at: null, card: null, cardAt: null, about: null, kind: null, vote: undefined, feed: {} };
      if (!v.ns.out[me]) G.sheet = { type: want };
    }
    if (G.sheet && /^ns-(night|dawn|vote)$/.test(G.sheet.type) && G.sheet.type !== want) G.sheet = null;
    if (G.sheet && G.sheet.type === 'ns-feed' && !(myTurn(v) && v.phase === 'main')) G.sheet = null;
  }
  const mainOnly = ['build', 'trade', 'end', 'deck'];
  const turnOnly = ['drop', 'market']; // a card's picks: before or after the roll
  if (G.sheet && mainOnly.includes(G.sheet.type) && !(myTurn(v) && v.phase === 'main')) G.sheet = null;
  if (G.sheet && turnOnly.includes(G.sheet.type) && !(myTurn(v) && (v.phase === 'main' || v.phase === 'roll'))) G.sheet = null;
}

// ------------------------------------------------------------------ moves → what you see
//
// Every move plays out on screen before the next one shows, in three beats:
//   pre   the screen still shows the moment before while something plays (dice tumbling)
//   land  the new state appears and cards fly to wherever they went; the counts on
//         screen wait for each card to land
//   post  a beat to take it in (RAID!, "Maya goes first", a played card held up)
// Taps on the game wait until a move has played out. The CPUs and the server wait the
// same amounts (shared/pace.js), so the screen keeps up with the game.

const SHOW = { queue: [], busy: false, shown: null, timers: [], gen: 0, skip: null };

function stopPresent() {
  SHOW.gen++;
  SHOW.timers.forEach(clearTimeout);
  SHOW.timers = [];
  SHOW.queue = [];
  SHOW.busy = false;
  SHOW.shown = null;
  SHOW.skip = null;
  clearFx();
  if (G) {
    G.build = null;
    G.rollThrown = false;
    if (G.roll) G.roll.hide();
  }
}

// A timer that dies with the game (or walkthrough step) it was set for.
function later(ms, fn) {
  const gen = SHOW.gen;
  SHOW.timers.push(setTimeout(() => { if (gen === SHOW.gen) fn(); }, Math.max(0, ms)));
}
// After the next frame, when the screen has redrawn and the things cards fly between are there.
function afterPaint(fn) {
  const gen = SHOW.gen;
  requestAnimationFrame(() => { if (gen === SHOW.gen) fn(); });
}
// "CPU speed: fast" speeds the show up as well.
function pace(ms) {
  const s = sess();
  return s && s.kind === 'local' && s.speed > 1 ? Math.round(ms / s.speed) : ms;
}

function pump() {
  if (SHOW.busy) return;
  const step = SHOW.queue.shift();
  if (!step) return;
  const { v, viewer } = step;
  const prev = SHOW.shown;
  const s = sess();
  // Pass & play changing hands: the person who moved still sees their dice land, then the
  // next person gets the cover before anything of theirs shows.
  const handOff = s && s.kind === 'local' && s.hotseat && G.viewerShown !== null && viewer !== G.viewerShown && v.phase !== 'order' && v.phase !== 'layout';
  let plan = present(prev, v, v.ev || []);
  if (handOff) plan = { pre: plan.pre, before: plan.before, post: 0, land: () => { G.diceUp = false; } };
  const gen = SHOW.gen;
  let done = false;
  const land = () => {
    SHOW.shown = v;
    if (plan.land) plan.land();
    paint(v);
  };
  const finish = () => {
    if (gen !== SHOW.gen || done) return;
    done = true;
    SHOW.busy = false;
    SHOW.skip = null;
    if (plan.finish) plan.finish();
    showView(v, viewer);
    pump();
  };
  // Some moments can be cut short (laying out the city): Skip jumps to the end.
  SHOW.skip = plan.skippable ? () => { if (plan.skip) plan.skip(); finish(); } : null;
  if (plan.before) plan.before();
  if (!plan.pre && !plan.post) {
    if (plan.land) land();
    finish();
    return;
  }
  SHOW.busy = true;
  if (plan.pre) {
    paint(prev);
    later(plan.pre, () => { land(); later(plan.post, finish); });
  } else {
    land();
    later(plan.post, finish);
  }
}

// Where things are on screen, looked up when a card takes off.
const handTile = (r) => document.querySelector(`#g-hand .rcard[data-r="${r}"]`);
const chipEl = (j) => document.querySelector(`#g-players .pchip[data-j="${j}"]`);
const supplyEl = (k) => document.querySelector(`#g-supply [data-sup="${k}"]`) || $('g-supply');
// Resource cards for crew j: into your own hand tiles, or onto their chip up top.
const resSpot = (v, j, r) => () => (j === v.me && handTile(r)) || chipEl(j);

// A zone's centre on screen, on either board (kept inside the board's edges).
function boardPoint(v, h) {
  const wrap = $('g-boardwrap');
  if (!wrap) return null;
  let p = null;
  if (wrap.classList.contains('three') && B3.board) p = B3.board.hexScreen(h);
  else {
    const svg = $('g-board') && $('g-board').querySelector('svg');
    const m = svg && svg.getScreenCTM && svg.getScreenCTM();
    const hex = topoOf(v).hexes[h];
    if (m && hex) {
      const q = svg.createSVGPoint();
      q.x = hex.x;
      q.y = hex.y;
      const t = q.matrixTransform(m);
      p = { x: t.x, y: t.y };
    }
  }
  if (!p) return null;
  const r = wrap.getBoundingClientRect();
  return { x: Math.min(r.right - 18, Math.max(r.left + 18, p.x)), y: Math.min(r.bottom - 18, Math.max(r.top + 18, p.y)) };
}

// Where a piece that was just built is on screen: a camp or stronghold's corner, or the
// middle of a route's street.
function pieceScreen(v, e) {
  const wrap = $('g-boardwrap');
  if (!wrap) return null;
  const T = topoOf(v);
  let m = null;
  if (e.what === 'route') {
    const ed = T.edges[e.at];
    if (ed) m = { x: (T.verts[ed.a].x + T.verts[ed.b].x) / 2, y: (T.verts[ed.a].y + T.verts[ed.b].y) / 2 };
  } else if (T.verts[e.at]) m = { x: T.verts[e.at].x, y: T.verts[e.at].y };
  if (!m) return null;
  if (wrap.classList.contains('three') && B3.board) return B3.board.mapScreen(m.x, m.y);
  const svg = $('g-board') && $('g-board').querySelector('svg');
  const ctm = svg && svg.getScreenCTM && svg.getScreenCTM();
  if (!ctm) return null;
  const q = svg.createSVGPoint();
  q.x = m.x;
  q.y = m.y;
  const t = q.matrixTransform(ctm);
  return { x: t.x, y: t.y };
}

// The middle of the board: where a stolen card turns over for you to see.
function boardMiddle() {
  const wrap = $('g-boardwrap');
  const r = wrap && wrap.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height * 0.45 } : null;
}

const resFace = (r) => {
  const art = resArt(R, r);
  return art ? `<img src="${art}" alt="">` : `<span class="fxic" style="--rc:${rcol(r)}">${ric(r)}</span>`;
};
const backFace = (kind = 'resource') => `<img src="${backArt(kind)}" alt="">`;
const radioFace = (k) => {
  const art = cardArt(R, k);
  return art ? `<img src="${art}" alt="">` : `<span class="fxic">${icon(cardInfo(k).icon)}</span>`;
};

// A card on its way to crew j: the count on screen holds it back until it lands.
// kind 'chips' = resource cards (and your hand tile for r), 'cards' = radio cards.
function lagIn(v, j, r, n = 1, kind = 'chips') {
  if (!n) return;
  if (kind === 'cards') { G.lag.cards[j] = (G.lag.cards[j] || 0) + n; return; }
  G.lag.chips[j] = (G.lag.chips[j] || 0) + n;
  if (r && j === v.me) G.lag.hand[r] = (G.lag.hand[r] || 0) + n;
}
function lagOut(v, j, r, kind = 'chips') {
  const dec = (o, k) => { o[k] = Math.max(0, (o[k] || 0) - 1); };
  if (kind === 'cards') dec(G.lag.cards, j);
  else {
    dec(G.lag.chips, j);
    if (r && j === v.me) dec(G.lag.hand, r);
  }
  const cur = SHOW.shown;
  if (cur && S.screen === 'game') { renderPlayers(cur); renderHand(cur); }
}

// One card flying; from/to are looked up as it takes off. land(ok) runs when it arrives.
function fly(from, to, html, { delay = 0, ms = 620, cls = '', land = null } = {}) {
  const gen = SHOW.gen;
  flyCard({ from: from(), to: to(), html, delay: pace(delay), ms: pace(ms), cls }).then((ok) => {
    if (gen !== SHOW.gen) return;
    if (land) land(ok);
    if (ok) bump(to());
  });
}

// What a crew paid goes back to the supply.
function flyCost(v, j, cost) {
  if (!cost) return;
  let k = 0;
  for (const r of R.res) {
    for (let c = 0; c < (cost[r] || 0); c++) fly(() => (j === v.me ? handTile(r) : chipEl(j)), () => supplyEl(r), resFace(r), { delay: k++ * 70, ms: 560, cls: 'spent' });
  }
}

// Which zone pays which crew: one card per camp, two per stronghold, as far as what each
// crew actually got (the supply can run short).
function produceFlights(v, e) {
  const T = topoOf(v);
  const left = (e.gains || []).map((g) => ({ ...(g || {}) }));
  const out = [];
  for (const h of e.hexes || []) {
    if (h === e.blocked) continue;
    const t = v.tiles[h];
    if (!t || !t.res) continue;
    for (const vid of T.hexes[h].v) {
      const b = v.verts[vid];
      if (!b || !left[b.p]) continue;
      const n = Math.min(b.lvl || 1, left[b.p][t.res] || 0);
      for (let k = 0; k < n; k++) out.push({ h, j: b.p, r: t.res });
      left[b.p][t.res] -= n;
    }
  }
  return out;
}

// The order a new city is laid out in: the outer ring of zones first, around each ring
// (like the number spiral in Catan), into the middle; the trading posts around the edge.
function buildLayout(v) {
  const T = topoOf(v);
  const n = T.hexes.length;
  const cx = T.hexes.reduce((a, h) => a + h.x, 0) / n;
  const cy = T.hexes.reduce((a, h) => a + h.y, 0) / n;
  const near = T.hexes.map(() => []);
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (T.hexes[a].v.filter((x) => T.hexes[b].v.includes(x)).length >= 2) { near[a].push(b); near[b].push(a); }
    }
  }
  let mid = 0;
  T.hexes.forEach((h, i) => { if (Math.hypot(h.x - cx, h.y - cy) < Math.hypot(T.hexes[mid].x - cx, T.hexes[mid].y - cy)) mid = i; });
  const ring = Array(n).fill(-1);
  ring[mid] = 0;
  for (const q = [mid]; q.length;) {
    const a = q.shift();
    for (const b of near[a]) if (ring[b] < 0) { ring[b] = ring[a] + 1; q.push(b); }
  }
  // counterclockwise from the top
  const turn = (x, y) => (Math.PI * 2.5 - Math.atan2(y - cy, x - cx)) % (Math.PI * 2);
  const seq = [...Array(n).keys()].sort((a, b) => ring[b] - ring[a] || turn(T.hexes[a].x, T.hexes[a].y) - turn(T.hexes[b].x, T.hexes[b].y));
  const order = [];
  seq.forEach((h, k) => { order[h] = k; });
  const pseq = T.ports.map((p, k) => k).sort((a, b) => turn(T.ports[a].x, T.ports[a].y) - turn(T.ports[b].x, T.ports[b].y));
  const portOrder = [];
  pseq.forEach((p, k) => { portOrder[p] = k; });
  return { order, portOrder };
}

// Little clicks as the zones land and flip, the numbers go on and the Raiders drop in.
function buildSounds(b, n) {
  const P = b.plan;
  const on = (fn) => () => { if (G.build === b) fn(); }; // quiet once skipped
  if (n > 2) sfx.shuffle();
  for (let k = 0; k < n; k += n > 6 ? 2 : 1) {
    later(pace(k * P.tileGap + P.dropMs * 0.8), on(() => sfx.place()));
    if (n <= 6) later(pace(k * P.tileGap + P.dropMs + P.flipMs * 0.2), on(() => sfx.flipTile()));
  }
  if (!b.numbers) return;
  later(pace(P.tokensAt + 100), on(() => sfx.deal()));
  later(pace(P.raidersAt + P.raidersMs * 0.6), on(() => sfx.raidersMove(0.8)));
  later(pace(P.raidersAt + P.raidersMs + 150), on(() => sfx.cityReady()));
}

// Turn one move's events into what plays on screen.
function present(prev, v, ev) {
  const me = v.me;
  const same = !!prev && prev.me === v.me && !!prev.players[me] && !!prev.players[me].hand;
  const wrap = $('g-boardwrap');
  const plan = { pre: 0, post: 0, before: null, land: null, finish: null };
  const lands = [];
  const after = [];
  const finish = [];
  const who = (j) => (j === me ? 'You' : nameOf(v, j));
  for (const e of ev) {
    switch (e.t) {
      case 'board': {
        // Zones dropped from the face-down pile fall onto their spots and flip over; when the
        // last one is down, the numbers go on and the Raiders drop onto the Dead Zone.
        const n = (e.tiles || []).length;
        const plan2 = layPlan(n, e.all || 0);
        const big = n > 3 || !!e.numbers;
        plan.post += pace(plan2.total);
        plan.skippable = big;
        const laid = {};
        (e.tiles || []).forEach((h, k) => { laid[h] = k; });
        lands.push(() => {
          G.build = { t0: performance.now(), plan: plan2, laid, numbers: !!e.numbers, big, ...buildLayout(v) };
          buildSounds(G.build, n);
          if (e.numbers) vibrate(25);
        });
        plan.skip = () => { G.build = null; const s = sess(); if (s && s.nudge) s.nudge(); };
        finish.push(() => { G.build = null; });
        break;
      }
      case 'dice': {
        if (e.order) {
          // The opening roll: one die. Yours is already in the air (you threw it); anyone
          // else's gets tossed in from their chip.
          const r = G.roll;
          const label = `${who(e.p)} rolled`;
          plan.pre = pace(PACE.dice);
          plan.before = () => {
            bannerOff();
            G.diceUp = true;
            if (!r) return;
            if (r.thrown) r.land(e.d[0], plan.pre); else r.toss(e.d[0], chipEl(e.p), plan.pre);
            r.label(label);
          };
          lands.push(() => { G.diceUp = false; G.rollThrown = false; vibrate(20); });
          plan.post += pace(PACE.orderRoll);
          // a beat to read it, then it goes onto their chip
          after.push(() => later(pace(PACE.orderRoll), () => { if (r) r.stow(chipEl(e.p)); }));
          finish.push(() => { if (r && r.mode === 'rest') r.stow(chipEl(e.p)); });
          break;
        }
        // A turn's roll: two dice. Yours are already in the air (you threw them); anyone else's
        // get tossed in from their chip. Then they fly up into the dice readout.
        const sum = e.d[0] + e.d[1];
        const r = G.roll;
        plan.pre = pace(PACE.dice);
        plan.before = () => {
          bannerOff();
          G.diceUp = true;
          renderDice(prev || v);
          if (!r) { sfx.dice(); throwDice(wrap, e.d, { ms: plan.pre, seven: sum === 7 }); return; }
          if (r.thrown) r.land(e.d, plan.pre); else r.toss(e.d, chipEl(e.p), plan.pre);
          r.label(`${who(e.p)} rolled`);
        };
        lands.push(() => { G.diceUp = false; G.rollThrown = false; vibrate(20); });
        after.push(() => later(pace(550), () => { if (r) r.stow($('g-dice')); }));
        finish.push(() => { if (r && r.mode === 'rest') r.stow($('g-dice')); });
        break;
      }
      case 'produce': {
        const flights = produceFlights(v, e);
        lands.push(() => {
          G.flash = new Set(e.hexes);
          later(1500, () => { G.flash = new Set(); G.boardKey = ''; paint(); });
          flights.forEach((f) => lagIn(v, f.j, f.r));
        });
        after.push(() => {
          flights.forEach((f, k) => fly(() => boardPoint(v, f.h), resSpot(v, f.j, f.r), resFace(f.r), { delay: k * 70, ms: 680, land: () => lagOut(v, f.j, f.r) }));
          if (flights.length) later(pace(260), () => sfx.deal());
          const g = e.gains && e.gains[me];
          if (g && total(g)) later(pace(950), () => { toast(`${gainText(g)}`, 'gain'); sfx.gain(); });
        });
        break;
      }
      case 'raid':
        plan.post += pace(PACE.seven);
        lands.push(() => {
          stamp(wrap, `<img src="${window.GD_UI || 'assets/ui/'}splash-raid.webp" alt=""><b>RAID!</b>`, 'raid', pace(PACE.seven) + 300);
          sfx.raid();
          playCue('raid', { dip: 0.2, level: 0.9 });
          vibrate([70, 50, 70]);
        });
        break;
      case 'ordertie':
        plan.post += pace(PACE.ordertie);
        lands.push(() => announce('Tie!', `${e.who.map(who).join(' and ')} rolled ${e.sum}. Roll again.`, pace(PACE.ordertie) + 500));
        break;
      case 'first': {
        // after whatever plays before it (the die's beat, the city being laid out)
        const wait = plan.post;
        plan.post += pace(e.layout ? PACE.layout : PACE.first);
        let said = false;
        const say = () => {
          if (said) return;
          said = true;
          G.orderShow = true;
          const d = v.order && v.order.rolls[e.p];
          const n = d ? d.reduce((a, x) => a + x, 0) : 0;
          const tiebreak = v.order && v.order.round > 1;
          const they = e.p === me ? 'You' : 'They';
          if (e.layout) {
            const sub = !d ? 'Highest roll lays out the city' : tiebreak ? `${they} won the tie-break with a ${n}` : `${they} rolled a ${n}, the highest`;
            announce(e.p === me ? 'YOU LAY OUT THE CITY' : `${nameOf(v, e.p)} lays out the city`, sub, pace(PACE.layout) - 150, e.p === me);
          } else if (prev && prev.phase === 'layout') {
            announce(e.p === me ? 'YOU GO FIRST' : `${nameOf(v, e.p)} goes first`, e.p === me ? 'The city is set. Place your first camp' : 'The city is set. They place the first camp', pace(PACE.first) - 150, e.p === me);
          } else {
            const sub = !d ? 'Highest roll goes first' : tiebreak ? `${they} won the tie-break with ${n}` : `${they} rolled ${n}, the highest`;
            announce(e.p === me ? 'YOU GO FIRST' : `${nameOf(v, e.p)} goes first`, sub, pace(PACE.first) - 150, e.p === me);
          }
          sfx.turn();
        };
        lands.push(() => later(wait, say));
        // skipped the layout: say it now
        finish.push(() => { say(); G.orderShow = false; });
        break;
      }
      // Raiders mode: the Boss draws a card, the gang spreads, crews hit back
      case 'rd-card': {
        const c = RAID_CARDS[e.card];
        if (!c) break;
        plan.post += pace(2600);
        after.push(() => {
          sfx.raid(0.6);
          announce(`RAIDER TURN · ${c.name.toUpperCase()}`, rdCardLine(v, e, who), pace(3200));
          const boss = document.querySelector('#g-rd .rd-boss');
          revealCard({ at: boss || boardMiddle(), mid: boardMiddle(), back: rdCardBack(), face: rdCardFace(e.card), to: boss, cls: 'rd-reveal', hold: pace(1100), ms: pace(2400) });
          if (e.lost && e.lost[me]) later(pace(1500), () => { toast(`The Raiders took ${e.lost[me]} card${e.lost[me] > 1 ? 's' : ''} from you`, 'error'); vibrate(30); });
          if (e.burned) later(pace(1300), () => { G.flash = new Set(); G.boardKey = ''; paint(); });
        });
        break;
      }
      case 'rd-hideout':
        after.push(() => later(pace(900), () => {
          sfx.raidersMove(0.8);
          G.flash = new Set([e.hex]);
          G.boardKey = '';
          paint();
          later(1300, () => { G.flash = new Set(); G.boardKey = ''; paint(); });
        }));
        break;
      case 'rd-takedown':
        lands.push(() => {
          sfx.stronghold(e.p === me ? 1 : 0.6);
          vibrate(25);
          later(200, () => {
            const at = boardPoint(v, e.hex);
            if (at) sparks($('g-boardwrap'), at.x, at.y, { color: colorHex(v.players[e.p].color), n: 34, power: 1.1 });
          });
          if (e.p === me) later(pace(500), () => toast('Hideout torn down · +1 point', 'gain'));
        });
        break;
      case 'rd-block':
        lands.push(() => {
          sfx.camp(e.p === me ? 1 : 0.6);
          later(200, () => {
            const at = boardPoint(v, e.hex);
            if (at) sparks($('g-boardwrap'), at.x, at.y, { color: colorHex(v.players[e.p].color), n: 16, power: 0.7 });
          });
        });
        after.push(() => flyCost(v, e.p, RD_BLOCK_COST));
        break;
      case 'raiders':
        plan.post += pace(PACE.raiders);
        lands.push(() => {
          sfx.raidersMove(e.p === me ? 1 : 0.7);
          G.flash = new Set([e.hex]);
          later(1200, () => { G.flash = new Set(); G.boardKey = ''; paint(); });
        });
        break;
      case 'steal': {
        const mine = e.to === me || e.from === me;
        plan.post += pace(mine ? PACE.steal : Math.round(PACE.steal * 0.7));
        lands.push(() => {
          if (e.to === me && G.sheet && G.sheet.type === 'steal') G.sheet = null;
          lagIn(v, e.to, e.res);
        });
        after.push(() => {
          sfx.steal();
          const landed = () => lagOut(v, e.to, e.res);
          if (e.to === me && e.res) {
            const at = G.pick || chipEl(e.from);
            G.pick = null;
            revealCard({ at, mid: boardMiddle(), back: backFace(), face: resFace(e.res), to: () => handTile(e.res), ms: pace(PACE.steal) }).then(() => {
              landed();
              bump(handTile(e.res));
              toast(`You took ${rchip(e.res, 1)} from ${nameOf(v, e.from)}`);
            });
          } else if (e.from === me && e.res) {
            fly(() => handTile(e.res), () => chipEl(e.to), resFace(e.res), { ms: 760, land: landed });
            toast(`${nameOf(v, e.to)} took your ${rchip(e.res, 1)}`, 'error');
          } else {
            fly(() => chipEl(e.from), () => chipEl(e.to), backFace(), { ms: 760, land: landed });
          }
        });
        break;
      }
      case 'buy':
        after.push(() => flyCost(v, e.p, R.cardCost));
        if (e.p === me && e.card) {
          lands.push(() => {
            if (G.sheet && G.sheet.type === 'deck' && Number.isInteger(G.sheet.picking)) {
              G.sheet.reveal = { card: e.card, slot: G.sheet.picking };
              G.sheet.flipped = false;
            } else {
              const c = cardInfo(e.card);
              sfx.draw();
              toast(`${miniCard(cardArt(R, e.card), 'tcard') || icon(c.icon)} New card: <b>${esc(c.name)}</b>${c.effect === 'point' ? ` (+${c.points || 1} point)` : '. Ready next turn.'}`);
            }
          });
        } else {
          plan.post += pace(Math.round(PACE.buy * 0.6));
          lands.push(() => sfx.draw(0.55));
          lands.push(() => lagIn(v, e.p, null, 1, 'cards'));
          after.push(() => fly(() => supplyEl('deck'), () => chipEl(e.p), backFace('radio'), { delay: 200, ms: 720, land: () => lagOut(v, e.p, null, 'cards') }));
        }
        break;
      case 'card':
        if (e.p === me) { after.push(() => sfx.card()); break; }
        plan.post += pace(PACE.card);
        after.push(() => {
          const c = cardInfo(e.card);
          sfx.card(0.7);
          spotlight({
            html: `${radioFace(e.card)}<div class="fxspot-txt"><b>${esc(c.name)}</b><small>${esc(c.text)}</small></div>`,
            caption: `<i class="dot" style="--pc:${colorHex(v.players[e.p].color)}"></i>${nameOf(v, e.p)} played`,
            from: chipEl(e.p),
            to: chipEl(e.p),
            ms: pace(PACE.card),
          });
        });
        break;
      case 'market': {
        const from = e.from || {};
        const n = Object.values(from).reduce((a, b) => a + b, 0);
        const wait = e.p === me ? 0 : 650;
        lands.push(() => lagIn(v, e.p, e.res, n));
        after.push(() => {
          let k = 0;
          for (const [key, cnt] of Object.entries(from)) {
            const j = Number(key);
            for (let c = 0; c < cnt; c++) fly(() => (j === me ? handTile(e.res) : chipEl(j)), resSpot(v, e.p, e.res), resFace(e.res), { delay: wait + k++ * 80, ms: 700, land: () => lagOut(v, e.p, e.res) });
          }
          if (e.p !== me) toast(`${nameOf(v, e.p)} ran the Black Market on ${rchip(e.res)}${from[me] ? ` and took your ${from[me]}` : ` and got ${e.got}`}`, 'error');
        });
        break;
      }
      case 'plenty': {
        const list = R.res.flatMap((r) => Array((e.got && e.got[r]) || 0).fill(r));
        const wait = e.p === me ? 0 : 650;
        lands.push(() => list.forEach((r) => lagIn(v, e.p, r)));
        after.push(() => list.forEach((r, k) => fly(() => supplyEl(r), resSpot(v, e.p, r), resFace(r), { delay: wait + k * 110, ms: 700, land: () => lagOut(v, e.p, r) })));
        break;
      }
      case 'build': {
        lands.push(() => {
          G.newest = e;
          later(1300, () => { if (G.newest === e) { G.newest = null; G.boardKey = ''; } });
          sfx[e.what === 'stronghold' ? 'stronghold' : e.what === 'camp' ? 'camp' : 'route'](e.p === me ? 1 : 0.6);
          // a puff of sparks in the crew's color where the piece goes down
          later(e.what === 'route' ? 60 : 260, () => {
            const at = pieceScreen(v, e);
            if (at) sparks($('g-boardwrap'), at.x, at.y, { color: colorHex(v.players[e.p].color), n: e.what === 'stronghold' ? 30 : e.what === 'camp' ? 20 : 10, power: e.what === 'route' ? 0.6 : 1 });
          });
        });
        if (!e.setup && !(e.what === 'route' && e.free)) after.push(() => flyCost(v, e.p, R.pieces[e.what] && R.pieces[e.what].cost));
        if (e.got && total(e.got)) {
          // the second camp's starting cards, one from each zone around it
          const T = topoOf(v);
          const left = { ...e.got };
          const list = [];
          for (const h of (T.verts[e.at] || { hexes: [] }).hexes) {
            const r = v.tiles[h] && v.tiles[h].res;
            if (r && left[r] > 0) { list.push({ h, r }); left[r]--; }
          }
          lands.push(() => list.forEach((f) => lagIn(v, e.p, f.r)));
          after.push(() => list.forEach((f, k) => fly(() => boardPoint(v, f.h), resSpot(v, e.p, f.r), resFace(f.r), { delay: 250 + k * 110, ms: 700, land: () => lagOut(v, e.p, f.r) })));
        }
        break;
      }
      case 'bank':
        lands.push(() => { if (e.p !== me) sfx.trade(0.4); lagIn(v, e.p, e.get); });
        after.push(() => {
          for (let c = 0; c < e.rate; c++) fly(() => (e.p === me ? handTile(e.give) : chipEl(e.p)), () => supplyEl(e.give), resFace(e.give), { delay: c * 60, ms: 520, cls: 'spent' });
          fly(() => supplyEl(e.get), resSpot(v, e.p, e.get), resFace(e.get), { delay: 320, ms: 600, land: () => lagOut(v, e.p, e.get) });
        });
        break;
      case 'traded': {
        const give = e.give || {};
        const want = e.want || {};
        lands.push(() => {
          R.res.forEach((r) => {
            if (give[r]) lagIn(v, e.b, r, give[r]);
            if (want[r]) lagIn(v, e.a, r, want[r]);
          });
          if (e.a !== me && e.b !== me) sfx.trade(0.4);
          if (e.a === me || e.b === me) {
            sfx.trade();
            toast(`${icon('trade')} Deal done`);
            if (e.a === me && G.sheet && G.sheet.type === 'trade') resetDrafts();
          }
        });
        after.push(() => {
          let k = 0;
          const send = (bundle, x, y) => R.res.forEach((r) => {
            for (let c = 0; c < (bundle[r] || 0); c++) fly(() => (x === me ? handTile(r) : chipEl(x)), resSpot(v, y, r), resFace(r), { delay: k++ * 80, ms: 700, land: () => lagOut(v, y, r) });
          });
          send(give, e.a, e.b);
          send(want, e.b, e.a);
        });
        break;
      }
      case 'discard':
        after.push(() => {
          if (e.p === me && same && prev) {
            const was = prev.players[me].hand;
            const now = v.players[me].hand;
            let k = 0;
            R.res.forEach((r) => {
              for (let c = 0; c < (was[r] || 0) - (now[r] || 0); c++) fly(() => handTile(r), () => supplyEl(r), resFace(r), { delay: k++ * 60, ms: 560, cls: 'spent' });
            });
          } else {
            for (let c = 0; c < e.n; c++) fly(() => chipEl(e.p), () => $('g-supply'), backFace(), { delay: c * 60, ms: 600, cls: 'spent' });
          }
        });
        break;
      case 'bonus':
        lands.push(() => {
          if (e.p !== null) sfx.bonus(e.p === me ? 1 : 0.6);
          if (e.p !== null) toast(`${R.bonuses[e.kind] ? miniCard(bonusArt(R, e.kind), 'tcard') : ''} ${nameOf(v, e.p)} has the <b>${esc(R.bonuses[e.kind] ? R.bonuses[e.kind].name : 'bonus')}</b>`);
        });
        break;
      case 'nodeal':
        lands.push(() => { sfx.declined(e.p === me ? 1 : 0.5); if (e.p === me) toast('No takers on that one'); });
        break;
      case 'offer':
        if (e.p !== me) lands.push(() => sfx.tap());
        break;
      case 'turn':
        if (e.p !== me) lands.push(() => sfx.whoosh(0.35));
        if (e.p === me) {
          lands.push(() => {
            sfx.turn();
            vibrate(40);
            if (!(sess().kind === 'local' && sess().hotseat)) toast('Your turn', 'mine');
          });
        }
        break;
      default:
        break;
    }
  }
  if (lands.length || after.length) {
    plan.land = () => {
      lands.forEach((fn) => fn());
      if (after.length) afterPaint(() => after.forEach((fn) => fn()));
    };
  }
  if (finish.length) plan.finish = () => finish.forEach((fn) => fn());
  return plan;
}

function bannerIdent(v) {
  if (!v || v.status !== 'playing') return 'over';
  if (v.phase === 'order') return 'order';
  if (v.phase === 'layout') return 'layout';
  if (v.phase === 'setup') return `setup:${v.turn}:${setupRound(v)}`;
  return `turn:${v.round}:${v.turn}`;
}

function startAnnounce() {
  clearTimeout(G.bannerTimer);
  G.bannerText = null;
  G.bannerAnnounce = true;
  G.bannerOut = false;
  G.bannerTimer = setTimeout(bannerOff, 2200);
}

// A banner with its own words (a tie, who goes first) for `ms`.
function announce(head, sub = '', ms = 1800, mine = false) {
  clearTimeout(G.bannerTimer);
  G.bannerText = { head, sub, mine };
  G.bannerAnnounce = true;
  G.bannerOut = false;
  const cur = SHOW.shown || view();
  if (cur) renderBanner(cur);
  G.bannerTimer = setTimeout(bannerOff, ms);
}

// Fade the banner out (now, if the dice are coming).
function bannerOff() {
  if (!G.bannerAnnounce) return;
  clearTimeout(G.bannerTimer);
  G.bannerOut = true;
  const cur = SHOW.shown || view();
  if (cur) renderBanner(cur);
  G.bannerTimer = setTimeout(() => {
    G.bannerAnnounce = false;
    G.bannerOut = false;
    G.bannerText = null;
    const now = SHOW.shown || view();
    if (now) renderBanner(now);
  }, 400);
}

function maybeAnnounce(v, fromCover = false) {
  if (TOUR.on) { G.bannerAnnounce = false; return; }
  if (!v || v.status !== 'playing') {
    clearTimeout(G.bannerTimer);
    G.bannerIdent = null;
    G.bannerAnnounce = false;
    G.bannerOut = false;
    G.bannerText = null;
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
  const custom = G.bannerText;
  // (your own opening roll: the die in the middle of the board says it, so no banner over it)
  const myRoll = v.phase === 'order' && myTurn(v) && !custom;
  const show = G.bannerAnnounce && v.status === 'playing' && !G.coverFor && !myRoll && (custom || ['order', 'layout', 'setup', 'roll'].includes(v.phase));
  if (!show) {
    el.hidden = true;
    el.className = 'turn-banner';
    el.innerHTML = '';
    return;
  }
  let parts = custom;
  if (!parts && v.phase === 'order') parts = { head: 'Who goes first?', sub: 'Every crew rolls one die. The highest lays out the city and places first.', mine: myTurn(v) };
  if (!parts) parts = { ...statusParts(v), mine: myTurn(v) };
  el.hidden = false;
  el.className = `turn-banner on${parts.mine ? ' mine' : ''}${G.bannerOut ? ' out' : ''}`;
  el.innerHTML = `<div class="turn-banner-in"><b>${parts.head}</b>${parts.sub ? `<span>${parts.sub}</span>` : ''}</div>`;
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
    if (nsOn(v)) return v.ns.won === 'crew' ? { head: 'THE CREWS WIN', sub: 'The lights are back on' } : { head: 'THE LOOTERS WIN', sub: 'The city stays dark' };
    if (v.teams) return { head: `${TEAMS[v.teams.won].name.toUpperCase()} WINS`, sub: v.teams.mine === v.teams.won ? 'You and your partner got the grid back on!' : 'got the grid back on!' };
    if (rdOn(v) && v.rd.won === 'raiders') return { head: 'THE RAIDERS WIN', sub: 'The gang took the city' };
    return { head: nameOf(v, v.winner), sub: 'got the grid back on!' };
  }
  const nss = nsStatus(v);
  if (nss) return nss;
  if (G.build && G.build.numbers) return { head: 'The city is set', sub: 'The numbers go on and the Raiders move in' };
  switch (v.phase) {
    case 'order': {
      const again = v.order && v.order.round > 1;
      if (mine) return { head: 'YOUR ROLL', sub: again ? 'Tie! Roll again: hold the die, shake, let go' : 'Hold the die, shake it, let go. Highest lays out the city' };
      return { head: `${curName} is rolling`, sub: again ? 'Tie-break: highest lays out the city' : 'Highest roll lays out the city and places first' };
    }
    case 'layout': {
      const left = v.layout ? v.layout.left : 0;
      if (mine) return { head: 'LAY OUT THE CITY', sub: `Tap an empty spot to drop the next zone · ${left} face down` };
      return { head: `${curName} is laying out the city`, sub: `${left} zone${left === 1 ? '' : 's'} still face down` };
    }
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
      if (mine && G.mode === 'route' && v.freeRoutes > 0) return { head: you, sub: `Convoy: place ${v.freeRoutes} free route${v.freeRoutes > 1 ? 's' : ''}, then roll` };
      return { head: you, sub: mine ? 'Roll the dice (or play a card first)' : 'About to roll…' };
    case 'discard':
      return { head: 'RAID!', sub: raidDropLine(v) };
    case 'raiders':
      return { head: you, sub: mine ? 'Move the Raiders — tap a zone' : 'Moving the Raiders…' };
    case 'steal':
      return { head: you, sub: mine ? 'Pick a card to take' : 'Picking a card to take…' };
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
        return { head: you, sub: autoEndOn() ? 'Build or trade. Your turn ends by itself.' : 'Build, trade, or end your turn' };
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
  const mine = !(G.build && G.build.big) && v.status === 'playing' && (myTurn(v) || (v.phase === 'discard' && v.discard && v.discard[v.me] !== undefined) || nsWaitingOnMe(v));
  const danger = v.phase === 'discard' || v.phase === 'raiders' || v.phase === 'steal';
  const night = nsPhase(v) && v.status === 'playing';
  const { head } = statusParts(v);
  const sub = (myTurn(v) && autoEndSub()) || statusParts(v).sub;
  el.className = `status${mine ? ' mine' : ''}${danger ? ' danger' : ''}${night ? ' night' : ''}`;
  el.style.setProperty('--pc', colorHex(v.players[v.turn].color));
  const timer = t !== null ? `<span class="timer${t <= 15 ? ' low' : ''}">${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</span>` : '';
  el.innerHTML = `<i class="dot"></i><span class="st-text"><b class="st-head">${head}</b>${sub ? `<span class="st-sub">${sub}</span>` : ''}</span>${timer}`;
}

// ------------------------------------------------------------------ Night Shift bits

// The strip under the status line: your role, the generator, the night count.
function renderNS(v) {
  const el = $('g-ns');
  if (!el) return;
  el.hidden = !nsOn(v);
  if (!nsOn(v)) return;
  const html = nsStrip(v);
  if (G.nsStrip !== html) { G.nsStrip = html; el.innerHTML = html; }
  el.classList.toggle('dark', v.status === 'playing' && v.phase === 'dusk');
}

// Raiders: the Boss, the hideouts the gang holds, the next raider turn.
function renderRD(v) {
  const el = $('g-rd');
  if (!el) return;
  const html = rdStrip(v);
  el.hidden = !html;
  if (G.rdStrip !== html) { G.rdStrip = html; el.innerHTML = html; }
}

// On a crew's chip: cut off (and what they were), a Looter you know, ready or not this phase.
function nsTag(v, j) {
  if (!nsOn(v)) return '';
  const r = v.ns.roles[j];
  const tags = [];
  if (v.ns.out[j]) tags.push(`<em class="ns-t out">${r ? esc(ROLE_NAMES[r]) : 'out'}</em>`);
  else if (r === 'looter' && (j !== v.me || v.status !== 'playing')) tags.push('<em class="ns-t looter">Looter</em>');
  if (v.status === 'playing' && !v.ns.out[j]) {
    const done = v.phase === 'dusk' ? v.ns.picked.includes(j) : v.phase === 'dawn' ? v.ns.ready.includes(j) : v.phase === 'vote' ? v.ns.voted.includes(j) : null;
    if (done !== null) tags.push(`<em class="ns-t ${done ? 'done' : 'wait'}">${done ? icon('check') : '…'}</em>`);
  }
  return tags.join('');
}

// A banner when night falls, at dawn, and when the vote is in. True if it showed one.
function nsAnnounce(v) {
  if (!nsOn(v) || v.status !== 'playing' || TOUR.on) return false;
  const phase = ['dusk', 'dawn', 'vote'].includes(v.phase) ? v.phase : 'day';
  const key = `${v.ns.night}:${phase}`;
  const night = phase !== 'day';
  // No turn banners while the night plays out (each pick would cover NIGHT or DAWN).
  if (night) G.bannerIdent = bannerIdent(v);
  if (key === G.nsSeen) return night;
  const first = !G.nsSeen;
  G.nsSeen = key;
  if (first && phase === 'day') return false; // opening the game mid-day: the usual turn banner
  if (phase === 'dusk') {
    announce(`NIGHT ${v.ns.night}`, 'The lights go out. Everyone picks a move in secret.', 2400);
    sfx.blackout();
    return true;
  }
  if (phase === 'dawn') {
    const rep = v.ns.reports[v.ns.reports.length - 1];
    const hit = !!rep && (rep.raids.some((r) => !r.blocked) || !!(rep.sabotage && !rep.sabotage.blocked));
    const tried = !!rep && (rep.raids.length > 0 || !!rep.sabotage); // a raid a guard stopped still counts
    announce('DAWN', tried ? 'Something happened last night…' : 'A quiet night…', 2000);
    if (hit) sfx.raid(); else sfx.turn();
    return true;
  }
  if (phase === 'vote') return true;
  const res = v.ns.results[v.ns.results.length - 1];
  if (!res || res.night !== v.ns.night) return false;
  if (res.out !== null) {
    announce(`${esc(v.players[res.out].name)} is cut off`, `They were ${res.role === 'looter' ? 'a LOOTER!' : res.role === 'watch' ? 'the Night Watch.' : 'a crew.'}`, 2600);
    if (res.role === 'looter') sfx.bonus(); else sfx.lose();
  } else announce('Nobody is cut off', `Day ${v.ns.night + 1}`, 2000);
  G.bannerIdent = bannerIdent(v); // this turn's banner can sit this one out
  return true;
}

function renderPlayers(v) {
  const s = sess();
  const room = s && s.kind === 'online' ? s.room : null;
  const online = (id) => !room || (room.players.find((p) => p.id === id) || {}).connected !== false;
  const o = v.order;
  const opening = !!o && v.status === 'playing' && (v.phase === 'order' || v.phase === 'layout' || G.orderShow);
  const host = $('g-players');
  host.classList.toggle('many', v.players.length > 4);
  host.classList.toggle('opening', opening);
  host.innerHTML = v.players.map((p, j) => {
    const active = v.status === 'playing' && j === v.turn && !(G.build && G.build.big);
    const won = v.status !== 'playing' && (nsOn(v) ? (v.ns.roles[j] === 'looter') === (v.ns.won === 'looter') : v.teams ? v.teams.of[j] === v.teams.won : j === v.winner);
    let stats;
    let extra = '';
    if (opening) {
      // The opening roll: each crew's dice on their chip.
      const d = o.rolls[j];
      const first = v.phase !== 'order' && o.first === j;
      // out of the running: lost the first round of a tie-break, or not the one going first
      const out = v.phase === 'order' ? o.round > 1 && !o.queue.includes(j) : !first;
      extra = `${out ? ' out' : ''}${first ? ' first' : ''}`;
      stats = `<div class="pstats oroll">${d ? `${d.map((x) => die(x, 'mdie')).join('')}<b class="pts">${d.reduce((a, x) => a + x, 0)}</b>` : `<span class="owait">${active && v.phase === 'order' ? 'rolling…' : 'to roll'}</span>`}${first ? '<span class="ofirst">1st</span>' : ''}</div>`;
    } else {
      const hand = Math.max(0, p.handCount - (G.lag.chips[j] || 0));
      const cards = Math.max(0, p.cardCount - (G.lag.cards[j] || 0));
      stats = `<div class="pstats"><b class="pts">${p.points}</b><span class="st" title="Resource cards">${icon('cards')}${hand}</span><span class="st" title="${esc(R.cardName)}s">${icon('radio')}${cards}</span>${v.longest === j ? `<span class="bonus" title="${esc(R.bonuses.longest.name)}">${icon('route')}</span>` : ''}${v.army === j ? `<span class="bonus" title="${esc(R.bonuses.army.name)}">${icon('shield')}</span>` : ''}</div>`;
    }
    return `<div class="pchip${active && !nsPhase(v) ? ' active' : ''}${j === v.me ? ' me' : ''}${won ? ' won' : ''}${extra}${nsOn(v) && v.ns.out[j] ? ' ns-out' : ''}${v.teams ? ' tm' : ''}" data-j="${j}" data-vp="${esc(p.id)}" style="--pc:${colorHex(p.color)}${v.teams ? `;--tc:${TEAMS[v.teams.of[j]].hex}` : ''}">
      <div class="prow"><div class="pname"><i class="pface">${faceHTML(p)}${p.isBot ? `<i class="cpu-b" title="CPU crew">${icon('cpu')}</i>` : ''}</i><span>${esc(p.name)}</span>${nsTag(v, j)}${supMark(room && (room.players.find((rp) => rp.id === p.id) || {}).sup)}${!online(p.id) && !p.isBot ? '<em>away</em>' : ''}</div>${voicePeerBtn(p)}</div>
      ${stats}
    </div>`;
  }).join('');
  renderTeamBar(v);
  applyVoiceChrome();
}

// Teams: a small tag on each crew's chip, and the two teams' scores under the chips.
function teamTag(v, j) {
  if (!v.teams) return '';
  const t = TEAMS[v.teams.of[j]];
  const emb = artImg(`emblem-${t.id}`, 'tm-emb');
  return `<em class="tm-tag${emb ? ' has-art' : ''}" style="--tc:${t.hex}">${emb}${v.teams.mine === v.teams.of[j] && j !== v.me ? 'PARTNER' : t.name.replace('Team ', '').toUpperCase()}</em>`;
}
function renderTeamBar(v) {
  const el = $('g-teams');
  if (!el) return;
  if (!v.teams) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = TEAMS.map((t, k) => {
    const pts = v.teams.points[k];
    const pct = Math.min(100, Math.round((pts / v.teams.goal) * 100));
    const emb = artImg(`emblem-${t.id}`, 'tm-emb');
    return `<div class="tm-score${v.teams.mine === k ? ' mine' : ''}${v.teams.won === k ? ' won' : ''}${emb ? ' has-art' : ''}" style="--tc:${t.hex}"><b>${emb}${esc(t.name)}${v.teams.mine === k ? ' (you)' : ''}</b><span class="tm-bar"><i style="width:${pct}%"></i></span><b class="tm-pts">${pts}<small>/${v.teams.goal}</small></b></div>`;
  }).join('');
}

function renderBoard(v) {
  const spots = G.mode ? spotsFor(v, G.mode) : [];
  const three = !!B3.board && want3D();
  const loading = !three && want3D() && !!B3.loading;
  const night = nightLevel(v);
  const key = `${three}|${loading}|${v.seq}|${G.mode}|${spots.join(',')}|${[...G.flash].join(',')}|${G.newest ? `${G.newest.what}${G.newest.at}` : ''}|${G.build ? G.build.t0 : ''}|${night}`;
  const wrap = $('g-boardwrap');
  wrap.classList.toggle('ns-dark', night > 0.5);
  wrap.classList.toggle('ns-dim', night > 0 && night <= 0.5);
  wrap.classList.toggle('zoom', G.zoom && !three);
  wrap.classList.toggle('picking', !!G.mode);
  wrap.classList.toggle('three', three);
  wrap.classList.toggle('building', !!(G.build && G.build.big));
  if (key === G.boardKey) return;
  G.boardKey = key;
  renderTools(three, loading);
  const build = G.build ? { ...G.build, el: performance.now() - G.build.t0 } : null;
  if (three) {
    $('g-board').innerHTML = '';
    B3.board.mount($('g-board3d'));
    B3.board.update(v, { mode: G.mode, spots, flash: G.flash, newest: G.newest, build, night });
  } else {
    if (B3.board) B3.board.unmount();
    $('g-board').innerHTML = boardSVG(v, { mode: G.mode, spots, flash: G.flash, newest: G.newest, build });
  }
}

function renderTools(three, loading) {
  const el = $('g-tools');
  if (!el) return;
  const can3D = hasWebGL() && !B3.failed;
  const big = `<button class="iconbtn" data-act="bigboard" aria-label="${bigBoard() ? 'Show cards and players' : 'Bigger board'}" title="${bigBoard() ? 'Show cards and players' : 'Bigger board'}">${icon(bigBoard() ? 'shrink' : 'expand')}</button>`;
  if (three) {
    el.innerHTML = `${big}<button class="iconbtn" data-act="turn" aria-label="Turn the board">${icon('rotate')}</button>
      <button class="iconbtn" data-act="recenter" aria-label="Show the whole city">${icon('center')}</button>
      <button class="iconbtn viewbtn" data-act="view" aria-label="Switch to the flat map">${icon('map')}</button>`;
  } else {
    el.innerHTML = `${loading ? `<span class="loading3d"><i class="pulse"></i>3D city loading</span>` : ''}
      ${big}<button class="iconbtn zoombtn" data-act="zoom" aria-label="Zoom">${icon(G.zoom ? 'unzoom' : 'zoom')}</button>
      ${can3D && !loading ? `<button class="iconbtn viewbtn" data-act="view" aria-label="Switch to the 3D board">${icon('cube')}</button>` : ''}`;
  }
}

const PIP_POS = { 1: [[12, 12]], 2: [[7, 7], [17, 17]], 3: [[7, 7], [12, 12], [17, 17]], 4: [[7, 7], [17, 7], [7, 17], [17, 17]], 5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]], 6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]] };
const die = (n, cls = 'die') => `<svg class="${cls}" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5"/>${PIP_POS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join('')}</svg>`;

function renderDice(v) {
  const el = $('g-dice');
  if (!el || !v) return;
  // (the opening rolls show on the crews' chips instead)
  if (!v.dice || G.diceUp || v.phase === 'order') { el.innerHTML = ''; return; }
  const sum = v.dice[0] + v.dice[1];
  el.className = `dice${sum === 7 ? ' seven' : ''}`;
  el.innerHTML = `${die(v.dice[0])}${die(v.dice[1])}<b>${sum}</b>`;
}

// The supply on the board: what's left of each resource, and the radio deck.
function renderSupply(v) {
  const el = $('g-supply');
  if (!el) return;
  const key = `${R.id}|${R.res.map((r) => v.bank[r]).join(',')}|${v.deckCount}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = `${R.res.map((r) => {
    const n = v.bank[r];
    const art = resArt(R, r);
    return `<span class="sup${n <= 0 ? ' out' : n <= 3 ? ' low' : ''}" data-sup="${r}" style="--rc:${rcol(r)}">${art ? `<img src="${art}" alt="" decoding="async">` : ric(r)}<b>${n}</b></span>`;
  }).join('')}<span class="sup deck${v.deckCount ? '' : ' out'}" data-sup="deck">${miniCard(backArt('radio'), '') || icon('radio')}<b>${v.deckCount}</b></span>`;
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
    const n = Math.max(0, (h[tile.dataset.r] || 0) - (G.lag.hand[tile.dataset.r] || 0));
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
    // Any card can be played before the roll, but only Guards get the nudge there.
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
  const endBtn = `<button class="btn act end${AE.shown ? ' ae-soon' : ''}" data-act="end" id="g-end">${icon('end')}<span>End turn</span><i class="ae-count" id="ae-count" aria-live="polite">${AE.shown}</i></button>`;
  const prompt = (text, cls = '') => `<div class="act-prompt${cls ? ` ${cls}` : ''}">${text}</div>`;
  let html;
  if (watching()) {
    const room = sess().room;
    const n = room ? room.watchers : 0;
    html = `<div class="act-prompt watch-bar">${icon('zoom')} Watching${n > 1 ? ` with ${n - 1} other${n > 2 ? 's' : ''}` : ''}. You can chat, not play.</div>
      <button class="btn act" data-act="watch-leave">${icon('back')}<span>Lobby</span></button>`;
  } else if (v.status !== 'playing') {
    html = `<button class="btn primary wide" data-act="results">${icon('crown')} Results</button>`;
  } else if (nsOn(v) && (nsPhase(v) || nsOutMe(v))) {
    html = nsActions(v) || prompt('<span>Night falls…</span>');
  } else if (G.build && G.build.big) {
    html = `${prompt(`<span>${G.build.numbers ? 'The numbers are going on…' : 'Laying out the city…'}</span>`)}<button class="btn skip" data-act="skip-build">Skip</button>`;
  } else if (v.phase === 'discard') {
    const need = v.discard && v.discard[v.me];
    html = need !== undefined
      ? prompt(`${icon('dead')}<span>Drop <b>${need}</b> card${need === 1 ? '' : 's'}</span>`, 'danger')
      : prompt(`${icon('dead')}<span>${esc(raidDropLine(v))}</span>`, 'danger');
  } else if (v.phase === 'raiders') {
    html = prompt(`${icon('dead')}<span>${mine ? 'Tap a zone to move the Raiders' : `${nameOf(v, v.turn)} is moving the Raiders…`}</span>`, 'danger');
  } else if (v.phase === 'steal') {
    html = prompt(`<span>${mine ? 'Pick who to rob' : `${nameOf(v, v.turn)} is picking who to rob…`}</span>`, 'danger');
  } else if (v.phase === 'order') {
    html = mine
      ? prompt(`${icon('dice')}<span>${G.rollThrown ? 'Rolling…' : '<b>Hold</b> the die, <b>shake</b>, <b>let go</b>'}</span>`, 'roll-hint')
      : prompt(`<span>${nameOf(v, v.turn)} is rolling for first…</span>`);
  } else if (v.phase === 'layout') {
    const left = v.layout ? v.layout.left : 0;
    html = mine
      ? `${prompt(`<span>Tap an empty spot · <b>${left}</b> left</span>`)}<button class="btn primary" data-act="lay-rest">${icon('build')} Place the rest</button>`
      : prompt(`<span>${nameOf(v, v.turn)} is laying out the city…</span>`);
  } else if (v.phase === 'setup') {
    const hint = myTurn(v)
      ? (v.setup.need === 'camp' ? 'Tap a glowing spot for your camp' : 'Tap a street touching that camp')
      : `${nameOf(v, v.turn)} is picking a spot…`;
    html = prompt(`<span>${hint}</span>`);
  } else if (mine && v.phase === 'roll' && G.mode === 'route' && v.freeRoutes > 0) {
    html = `<button class="btn wide" data-act="cancel-mode">${icon('x')} Later</button><button class="btn primary roll" data-act="roll">${icon('dice')} Roll dice</button>`;
  } else if (mine && v.phase === 'roll') {
    html = `${cardsBtn}${prompt(`${icon('dice')}<span>${G.rollThrown ? 'Rolling…' : '<b>Hold</b> the dice, <b>shake</b>, <b>let go</b>'}</span>`, 'roll-hint')}`;
  } else if (G.mode && mine && v.phase === 'main') {
    html = `<button class="btn wide" data-act="cancel-mode">${icon('x')} ${v.freeRoutes > 0 && G.mode === 'route' ? 'Place them later' : 'Cancel'}</button>${endBtn}`;
  } else if (mine && v.phase === 'main') {
    const offerOut = v.trade && v.trade.from === v.me;
    html = `<button class="btn act" data-act="build">${icon('build')}<span>Build</span></button>
      <button class="btn act${offerOut ? ' lit' : ''}" data-act="trade">${icon('trade')}<span>Trade</span></button>
      ${cardsBtn}
      ${nsOn(v) ? feedBtn() : ''}
      ${endBtn}`;
  } else {
    html = `${cardsBtn}${prompt(`<span>${nameOf(v, v.turn)}'s turn</span>`)}`;
  }
  el.innerHTML = html;
  // While a move plays out, the buttons wait (except Skip).
  el.classList.toggle('held', SHOW.busy && !(G.build && G.build.big) && !(v.phase === 'layout' && myTurn(v)));
}

function renderCover(v) {
  const el = $('g-cover');
  if (!el) return;
  if (!G.coverFor || v.status !== 'playing') { el.className = 'cover'; el.innerHTML = ''; return; }
  const p = v.players[v.me];
  let why = 'Your turn.';
  if (v.phase === 'setup') why = 'Time to pick your spot.';
  else if (v.phase === 'order') why = 'Roll to see who goes first.';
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
    case 'deck': body = sheetDeck(v); break;
    case 'supply': body = sheetSupply(v); break;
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
    case 'rules': body = `<h2>How to play</h2><button class="btn ht-open" data-act="howto-open">${icon('info')} Quick walkthrough</button>${nsOn(v) ? nsRulesHTML(v) : ''}${rdOn(v) ? rdRulesHTML(v, R) : ''}${sess() && sess().kind === 'local' && !nsOn(v) ? tourButton() : ''}${rulesHTML()}`; break;
    case 'end': body = sheetEnd(v); break;
    case 'over': body = sheetOver(v); break;
    case 'ns-night': body = nsFirst(v, 'ns-night') + nsNightSheet(v, G.ns, faceHTML); break;
    case 'ns-dawn': body = nsFirst(v, 'ns-dawn') + nsDawnSheet(v, G.ns, faceHTML); break;
    case 'ns-vote': body = nsFirst(v, 'ns-vote') + nsVoteSheet(v, G.ns, faceHTML); break;
    case 'ns-feed': body = nsFirst(v, 'ns-feed') + nsFeedSheet(v, G.ns.feed, R, (r, n) => rchip(r, n)); break;
    case 'ns-role': body = nsRoleSheet(v); break;
    case 'rd-info': body = rdOn(v) ? rdInfoSheet(v, R) : ''; break;
    case 'howto': body = howtoSheet(v, R, sh.i); break;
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
    // Same panel: leave it be if nothing in it changed (so card animations aren't
    // restarted), otherwise swap the contents only, so it doesn't slide in again.
    if (G.sheetHTML === inner && !force) return;
    const top = open.scrollTop;
    open.innerHTML = inner;
    open.scrollTop = top;
  } else {
    host.innerHTML = `<div class="sheet-bg" ${fixed ? '' : 'data-act="close-sheet"'}></div><div class="sheet s-${sh.type}">${inner}</div>`;
  }
  G.sheetKey = sh.type;
  G.sheetHTML = inner;
  if (sh.type === 'log') scrollLog();
  afterSheet(sh);
}

// Card moments inside a sheet: the deck deals itself out once, a drawn card flips once.
function afterSheet(sh) {
  if (sh.type !== 'deck') return;
  if (sh.deal) setTimeout(() => { if (G.sheet === sh) sh.deal = false; }, 900);
  if (sh.reveal && !sh.flipped) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (G.sheet !== sh) return;
      const card = document.querySelector('.s-deck .fc.picked');
      if (card) card.classList.add('flipped');
      sh.flipped = true;
      sfx.flip();
      const c = cardInfo(sh.reveal.card);
      setTimeout(() => { if (c.effect === 'point') sfx.light(); else sfx.gain(); }, 380);
    }));
  }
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
        ${r.k === 'camp' && !r.spots && r.left > 0 ? '<small class="why">Build a route 2 streets out from your camps first.</small>' : ''}
        ${no === 'Need cards' ? `<small class="why">Short ${missingFor(pieceCost(r.k), h).map(([q, n]) => `${n} ${rname(q)}`).join(' + ')}. Tap <b>Trade</b> to get them.</small>` : ''}</div>
      <button class="btn ${no ? '' : 'primary'}" data-act="pick-build" data-k="${r.k}" ${no ? 'disabled' : ''}>${no ? esc(no) : r.k === 'radio' ? 'Buy' : 'Build'}</button>
    </div>`;
  }).join('')}</div>${rdBuildRows(v, R, costChips, (cost, hand) => missingFor(cost, hand).map(([q, n]) => `${n} ${rname(q)}`).join(' + '))}`;
}

function pieceIcon(k, c) {
  if (k === 'route') return `<svg viewBox="0 0 40 40"><line x1="8" y1="31" x2="32" y2="9" stroke="#000" stroke-width="10" stroke-linecap="round"/><line x1="8" y1="31" x2="32" y2="9" stroke="${c}" stroke-width="6" stroke-linecap="round"/></svg>`;
  if (k === 'camp' || k === 'stronghold') return `<span class="bpiece" style="--pc:${c}"><img src="${window.GD_UI || 'assets/ui/'}piece-${k}.webp" alt=""></span>`;
  if (k === 'camp') return `<svg viewBox="-20 -20 40 40"><path d="M-12 11V-.5L0-11l12 10.5V11z" fill="${c}" stroke="#05060a" stroke-width="2" stroke-linejoin="round"/><rect x="-3.6" y="3" width="7.2" height="8" rx="1" fill="#fff3b0"/></svg>`;
  if (k === 'stronghold') return `<svg viewBox="-20 -20 40 40"><path fill="${c}" stroke="#05060a" stroke-width="2" d="M-15 13V-2h5v-5h5v-7h10v7h5v5h5v15z"/><g fill="#fff3b0"><rect x="-2.5" y="-10" width="5" height="4"/><rect x="-10.5" y="2" width="5" height="4"/><rect x="-2.5" y="2" width="5" height="4"/><rect x="5.5" y="2" width="5" height="4"/></g></svg>`;
  return miniCard(backArt('radio'), 'bpic-card') || `<span class="radio-ic">${icon('radio')}</span>`;
}

// Top of the Trade sheet: what you hold, what the supply has left, and what each build still
// needs. Tapping a build fills in the trade (see 'trade-goal').
const GOALS = ['route', 'camp', 'stronghold', 'radio'];
const missingFor = (cost, h) => R.res.filter((r) => (cost[r] || 0) > (h[r] || 0)).map((r) => [r, cost[r] - (h[r] || 0)]);

function tradeGuide(v) {
  const h = v.players[v.me].hand;
  const goals = GOALS.filter((k) => k !== 'radio' || v.deckCount > 0);
  const goal = G.goal && goals.includes(G.goal) ? G.goal : null;
  const miss = goal ? missingFor(pieceCost(goal), h) : [];
  return `<div class="tg">
    <p class="label">Your cards <span class="tg-note">and what the supply has left</span></p>
    <div class="tg-hand" style="--n:${R.res.length}">${R.res.map((r) => `<div class="tg-r${miss.some(([m]) => m === r) ? ' need' : ''}" style="--rc:${rcol(r)}">${ric(r)}<b>${h[r] || 0}</b><small>${rname(r)}</small><em>${v.bank[r]} left</em></div>`).join('')}</div>
    <p class="label">What are you trading for? <span class="tg-note">tap one</span></p>
    <div class="tg-goals">${goals.map((k) => {
      const m = missingFor(pieceCost(k), h);
      return `<button class="tg-goal${m.length ? '' : ' ready'}${goal === k ? ' on' : ''}" data-act="trade-goal" data-k="${k}"><b>${esc(pieceName(k))}</b><span class="tg-cost">${costChips(pieceCost(k), h)}</span><small>${m.length ? `Need ${m.map(([r, n]) => `${n} ${rname(r)}`).join(' + ')}` : `${icon('check')} You can build it`}</small></button>`;
    }).join('')}</div>
  </div>`;
}

function sheetTrade(v) {
  const me = v.me;
  const p = v.players[me];
  const h = p.hand;
  const s = sess();
  const mates = v.teams ? v.players.map((q, j) => j).filter((j) => j !== me && v.teams.of[j] === v.teams.of[me]) : [];
  const tabs = `<div class="tabs"><button class="${G.tradeTab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">With the supply</button><button class="${G.tradeTab === 'crews' ? 'on' : ''}" data-act="trade-tab" data-tab="crews">With crews</button>${mates.length ? `<button class="${G.tradeTab === 'partner' ? 'on' : ''}" data-act="trade-tab" data-tab="partner">Partner</button>` : ''}</div>`;
  if (G.tradeTab === 'partner' && mates.length) {
    const left = GIFT_MAX - (v.teams.gifts || 0);
    const n = total(G.trade.give);
    const stepG = (r) => {
      const k = G.trade.give[r];
      return `<div class="stepper" style="--rc:${rcol(r)}">${ric(r)}<i class="st-have">have<br>${h[r]}</i><button data-act="step" data-side="give" data-r="${r}" data-d="-1" ${k > 0 ? '' : 'disabled'}>${icon('minus')}</button><b>${k}</b><button data-act="step" data-side="give" data-r="${r}" data-d="1" ${k < h[r] && n < left ? '' : 'disabled'}>${icon('plus')}</button></div>`;
    };
    const myTurnNow = myTurn(v) && v.phase === 'main';
    const team = TEAMS[v.teams.of[me]];
    const cards = [artImg(`card-team-${team.id}`, 'pt-card', team.name), artImg('card-partner', 'pt-card', 'Partner')].filter(Boolean).join('');
    return `<h2>Trade</h2>${tabs}
      ${cards ? `<div class="partner-cards">${cards}</div>` : ''}
      <p class="muted">Send cards to your partner for free, up to ${GIFT_MAX} a turn (${left} left this turn).</p>
      <div class="partner-hands">${mates.map((j) => { const q = v.players[j]; return `<div class="ph-row" style="--pc:${colorHex(q.color)}"><b>${esc(q.name)} has</b>${q.hand ? bundleChips(q.hand) : ''}</div>`; }).join('')}</div>
      <p class="label">You send</p>${R.res.map(stepG).join('')}
      <div class="deal-with">${mates.map((j) => `<button class="btn primary" style="--pc:${colorHex(v.players[j].color)}" data-act="gift" data-j="${j}" ${myTurnNow && n > 0 && n <= left ? '' : 'disabled'}><i class="dot"></i>Send to ${esc(v.players[j].name)}</button>`).join('')}</div>
      ${myTurnNow ? '' : '<p class="hint">You can send cards on your own turn, after you roll.</p>'}`;
  }
  if (G.tradeTab === 'supply') {
    const give = G.bankGive;
    const rate = give ? rateFor(v, me, give) : null;
    return `<h2>Trade</h2>${tabs}${tradeGuide(v)}
      <p class="label">You give <span class="tg-note">${give ? `${rate} ${rname(give)}` : 'the number is how many it takes'}</span></p>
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
    return `<div class="stepper" style="--rc:${rcol(r)}">${ric(r)}${side === 'give' ? `<i class="st-have">have<br>${h[r]}</i>` : ''}<button data-act="step" data-side="${side}" data-r="${r}" data-d="-1" ${n > 0 ? '' : 'disabled'}>${icon('minus')}</button><b>${n}</b><button data-act="step" data-side="${side}" data-r="${r}" data-d="1" ${n < max ? '' : 'disabled'}>${icon('plus')}</button></div>`;
  };
  const ready = total(G.trade.give) > 0 && total(G.trade.want) > 0 && R.res.every((r) => !(G.trade.give[r] && G.trade.want[r]));
  const hot = s.kind === 'local' && s.hotseat;
  return `<h2>Trade</h2>${tabs}${tradeGuide(v)}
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
    return v.phase === 'roll' || v.phase === 'main';
  };
  const keys = Object.keys(R.cards).filter((k) => ready[k] || fresh[k]);
  const title = `${esc(R.cardName)}s`;
  const canDraw = mine && v.phase === 'main' && v.deckCount > 0;
  const draw = canDraw ? `<button class="btn deck-draw" data-act="deck-open">${miniCard(backArt('radio'), 'sback') || icon('radio')}<span>Draw from the deck <small>${v.deckCount} left</small></span>${costChips(R.cardCost, p.hand)}</button>` : '';
  if (!keys.length) {
    return `<h2>${title}</h2><div class="deck-empty">${miniCard(backArt('radio'), 'back')}<p>None yet. Pick one from the shuffled deck for ${costChips(R.cardCost)}${mine && v.phase === 'roll' ? ' after you roll' : ''}.</p></div>${draw}`;
  }
  return `<h2>${title}</h2>
    ${v.cardPlayed && mine ? '<p class="hint">You already played a card this turn.</p>' : mine && v.phase === 'roll' ? '<p class="hint">You can play one before you roll.</p>' : ''}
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
    }).join('')}</div>${draw}`;
}

// The radio deck, shuffled and face down: pay, then pick a card. It flips to show what you got.
const FAN_MAX = 7;
function sheetDeck(v) {
  const sh = G.sheet;
  const p = v.players[v.me];
  const D = v.deckCount;
  const can = myTurn(v) && v.phase === 'main' && D > 0 && canPay(p.hand, R.cardCost);
  const rev = sh.reveal;
  const n = rev ? (sh.fan || 1) : Math.min(D, FAN_MAX);
  if (!rev) sh.fan = n;
  const back = miniCard(backArt('radio'), '') || `<span class="fxic">${icon('radio')}</span>`;
  const cards = Array.from({ length: n }, (_, k) => {
    const a = k - (n - 1) / 2;
    const picked = rev ? rev.slot === k : sh.picking === k;
    const face = rev && rev.slot === k ? `<span class="fc-side fc-face">${radioFace(rev.card)}</span>` : '';
    return `<button class="fc${picked ? ' picked' : ''}${rev && !picked ? ' dim' : ''}${rev && picked && sh.flipped ? ' flipped' : ''}" style="--i:${k};--a:${a};--y:${Math.abs(a) * 5}px" data-act="deck-pick" data-k="${k}" ${can && !rev && !Number.isInteger(sh.picking) ? '' : 'disabled'} aria-label="Card ${k + 1}"><span class="fc-in"><span class="fc-side fc-back">${back}</span>${face}</span></button>`;
  }).join('');
  if (rev) {
    const c = cardInfo(rev.card);
    const pts = c.points || 1;
    const again = can;
    return `<h2>${icon('radio')} ${esc(c.name)}</h2>
      <div class="fan revealed">${cards}</div>
      <p class="deck-say">${esc(c.text)}</p>
      <p class="hint">${c.effect === 'point' ? `+${pts} point${pts > 1 ? 's' : ''} right away. It stays secret until the game ends.` : 'Ready to play from your next turn.'}</p>
      <div class="row2"><button class="btn big" data-act="deck-done">Done</button><button class="btn ${again ? 'primary' : ''} big" data-act="deck-again" ${again ? '' : 'disabled'}>${again ? 'Draw another' : D ? 'Need more cards' : 'Deck empty'}</button></div>`;
  }
  return `<h2>${icon('radio')} ${esc(R.cardName)} deck</h2>
    <p class="deck-sub"><b>${D}</b> card${D === 1 ? '' : 's'} left, shuffled face down. Pay ${costChips(R.cardCost, p.hand)} and pick one.</p>
    <div class="fan${sh.deal ? ' deal' : ''}">${cards || '<p class="muted">The deck is empty.</p>'}</div>
    <p class="hint">${!D ? 'Every card has been drawn.' : can ? (Number.isInteger(sh.picking) ? 'Drawing…' : 'Tap a card to draw it.') : `You need ${costWords(R.cardCost)} to draw.`}</p>`;
}

// The supply: what's left of every resource, and the radio deck.
function sheetSupply(v) {
  return `<h2>The supply</h2>
    <p>Every resource starts with ${R.config.bankEach} cards. If a roll owes more of one than is left, nobody gets that one.</p>
    <div class="sup-grid" style="--n:${R.res.length + 1}">${R.res.map((r) => {
      const art = resArt(R, r);
      return `<div class="sup-big${v.bank[r] <= 0 ? ' out' : ''}" style="--rc:${rcol(r)}">${art ? `<img src="${art}" alt="">` : ric(r)}<b>${v.bank[r]}</b><small>${rname(r)}</small></div>`;
    }).join('')}<div class="sup-big deck${v.deckCount ? '' : ' out'}">${miniCard(backArt('radio'), '') || icon('radio')}<b>${v.deckCount}</b><small>${esc(R.cardName)}s</small></div></div>
    <p class="hint">The ${esc(R.cardName.toLowerCase())} deck is shuffled when the game starts. Buying one means picking a card face down.</p>`;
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

const STEAL_MAX = 9;
function sheetSteal(v) {
  const list = v.stealFrom || [];
  const pk = G.sheet.picking;
  const back = miniCard(backArt('resource'), '') || '<span class="fxic"></span>';
  return `<h2 class="danger">${icon('dead')} Take a card</h2>
    <p>${list.length > 1 ? 'Pick a crew next to the Raiders, then one of their cards.' : `Pick one of ${nameOf(v, list[0])}'s cards.`} You won't know what it is until you take it.</p>
    <div class="steal-list">${list.map((j) => {
      const q = v.players[j];
      const n = q.handCount;
      const shown = Math.min(n, STEAL_MAX);
      return `<div class="steal-row" style="--pc:${colorHex(q.color)}">
        <div class="steal-who"><i class="dot"></i><b>${esc(q.name)}</b><small>${n} card${n === 1 ? '' : 's'}</small></div>
        <div class="sfan" style="--n:${shown}">${Array.from({ length: shown }, (_, k) => `<button class="sc${pk && pk.j === j && pk.k === k ? ' picked' : ''}" style="--a:${k - (shown - 1) / 2}" data-act="steal-pick" data-j="${j}" data-k="${k}" ${pk ? 'disabled' : ''} aria-label="${esc(q.name)}'s card ${k + 1}">${back}</button>`).join('')}</div>
      </div>`;
    }).join('')}</div>`;
}

// Your cards right now, under a trade offer: what it would take (or what you're short)
// and what it would bring in, so you can decide without closing the panel.
function offerHand(h, t) {
  return `<div class="offer-hand"><span class="label">Your cards</span><div class="oh-row" style="--n:${R.res.length}">${R.res.map((r) => {
    const have = h[r] || 0;
    const out = (t.want && t.want[r]) || 0;
    const inn = (t.give && t.give[r]) || 0;
    const short = out > have;
    const tag = out ? (short ? `need ${out}` : `−${out}`) : inn ? `+${inn}` : esc(rname(r));
    return `<div class="oh${out ? (short ? ' short' : ' out') : ''}${inn ? ' in' : ''}" style="--rc:${rcol(r)}" title="${esc(rname(r))}">${ric(r)}<b>${have}</b><small>${tag}</small></div>`;
  }).join('')}</div></div>`;
}

function sheetOffer(v) {
  const t = v.trade;
  if (!t) return '';
  const from = v.players[t.from];
  const h = v.players[v.me].hand;
  const can = canPay(h, t.want);
  return `<h2><i class="dot" style="--pc:${colorHex(from.color)}"></i>${esc(from.name)} wants to trade</h2>
    <div class="offer-box"><div><span class="label">You get</span>${bundleChips(t.give)}</div><div><span class="label">You give</span>${bundleChips(t.want)}</div></div>
    ${offerHand(h, t)}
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
    return `<div class="log-list" id="log-list">${G.chat.length ? G.chat.map((m) => `<p><b style="color:${chatColor(m)}">${chatName(m)}</b> ${esc(m.text)}</p>`).join('') : '<p class="muted">No messages yet. Say what you need.</p>'}</div>`;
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
      ${soundControls()}
      ${s.kind === 'online' ? voiceSettingsBlock() : ''}
      <button class="btn" data-act="tips">${icon('info')} Tips for new players: ${tipsOn() ? 'on' : 'off'}</button>
      <button class="btn" data-act="autoend-toggle">${icon('end')} Auto end turn: ${autoEndOn() ? 'on' : 'off'}</button>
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

// This game's awards, and any badges you just earned.
function awardsBlock(v) {
  const list = gameAwards(v);
  const fresh = G.newBadges || [];
  const names = (who) => who.map((j) => `<b style="color:${colorHex(v.players[j].color)}">${esc(v.players[j].name)}</b>`).join(' &amp; ');
  return `${list.length ? `<p class="label aw-label">Awards this game</p>
    <div class="aw-list">${list.map((a) => `<div class="aw">${icon(a.icon)}<div><span class="aw-nm">${esc(a.name)}</span><small>${names(a.who)} · ${esc(a.line)} (${a.n})</small></div></div>`).join('')}</div>` : ''}
    ${fresh.length ? `<div class="badge-new"><p class="label">New badge${fresh.length > 1 ? 's' : ''} for you</p>
      <div class="badges">${fresh.map((b) => badgeHTML(b)).join('')}</div></div>` : ''}`;
}

function badgeHTML(b, got = true, prog = null) {
  return `<div class="bdg${got ? ' on' : ''}">${icon(b[2])}<div><b>${esc(b[1])}</b><small>${esc(b[3])}${prog ? ` <span class="bdg-prog">${Math.min(prog[0], prog[1])}/${prog[1]}</span>` : ''}</small></div></div>`;
}

// ================================================================== profiles

function acctStrip() {
  if (!S.pro) return '';
  const a = account();
  if (!a) {
    return `<button class="btn acct-new" data-act="acct-open" data-m="signup">${icon('crown')}<span><b>Make your profile</b><small>Keep your wins, badges and rank on the leaderboard. ${S.google ? 'One tap with Google, or a name and PIN.' : 'Just a name and a 4-digit PIN.'}</small></span></button>
      <button class="link acct-have" data-act="acct-open" data-m="signin">Already have one? Sign in</button>`;
  }
  return `<button class="acct-chip" data-act="profile-me">${faceHTML({ name: a.name, avatar: myAvatar() })}<span><b>${esc(a.name)}${supMark(a.supporter)}</b><small>${a.supporter ? 'Supporter · ' : ''}Rating ${a.rating ?? 1000}${a.rank ? ` · #${a.rank}` : ''} · tap for your profile</small></span>${icon('crown')}</button>`;
}

// The sign-in panel: in the home sheet, or (wall) right on the home screen before anyone can play.
//   start:  Continue with Google, or "Make a profile with a name + PIN" (both walk through setup when new)
//   signin: crew name + PIN, for someone who already made one
//   setup:  making a profile, one step at a time (setupHTML)
function accountPanel({ wall = false } = {}) {
  const st = S.acct || { mode: 'signup' };
  if (st.mode === 'setup') return setupHTML(st);
  const privacy = wall ? ' <a class="link" href="https://lumenlabsatl.com/privacy" target="_blank" rel="noopener noreferrer">Privacy</a>' : '';
  if (st.mode === 'signin') {
    return `${wall ? '' : '<h2>Sign in</h2>'}
    <p class="muted">Use the crew name and PIN you picked. You can be signed in on more than one phone.</p>
    <form class="acct-form" data-form="acct" autocomplete="off">
      <label class="field"><span>Crew name</span><input id="acct-name" maxlength="14" autocomplete="username" spellcheck="false" placeholder="Eastside" value="${esc(st.name ?? '')}"></label>
      <label class="field"><span>4-digit PIN</span><input id="acct-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="current-password" placeholder="••••"></label>
      ${st.error ? `<p class="acct-err">${esc(st.error)}</p>` : ''}
      <button class="btn primary big" data-act="acct-submit" ${st.busy ? 'disabled' : ''}>${st.busy ? '<span class="pulse"></span> One moment…' : 'Sign in'}</button>
    </form>
    ${S.google ? '<p class="muted small">Made yours with Google? Go back and tap Continue with Google.</p>' : ''}
    <button class="link acct-have" data-act="acct-mode" data-m="signup">${icon('back')} Back</button>`;
  }
  const g = S.google ? `<div class="g-wrap"><div class="g-btn" data-g="${wall ? 'continue_with' : 'signup_with'}"></div>${st.error && st.gerr ? `<p class="acct-err">${esc(st.error)}</p>` : ''}</div><p class="g-or"><span>or</span></p>` : '';
  return `${wall ? '' : '<h2>Make your profile</h2>'}
    ${g}
    <button class="btn ${S.google ? '' : 'primary '}big" data-act="setup-start">${icon('people')} ${S.google ? 'Use a name and PIN instead' : 'Make your profile'}</button>
    <button class="link acct-have" data-act="acct-mode" data-m="signin">Already have a crew name and PIN? Sign in</button>
    <p class="muted small">Only online games count toward your rating. Practice games still count for badges.${privacy}</p>`;
}

// ---- making a profile, one step at a time --------------------------------------------------
// Name + PIN: crew name → face → PIN. Google (a new Google account): crew name → face → news.
// The last step's button makes the profile; then a "you're in" card says what's next.
const SETUP = { pin: ['name', 'face', 'pin'], google: ['name', 'face', 'news'] };
const capWord = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const cleanCrewName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);

function setupHTML(st) {
  const steps = SETUP[st.via] || SETUP.pin;
  const k = steps[st.step] || steps[0];
  const n = steps.length;
  const last = st.step >= n - 1;
  const err = st.error ? `<p class="acct-err" role="alert">${esc(st.error)}</p>` : '';
  const nav = `<div class="row2 setup-nav">
      <button class="btn" type="button" data-act="setup-back" ${st.busy ? 'disabled' : ''}>${st.step ? 'Back' : 'Cancel'}</button>
      <button class="btn primary" type="submit" data-act="setup-next" ${st.busy ? 'disabled' : ''}>${st.busy ? '<span class="pulse"></span> One moment…' : last ? 'Make my profile' : 'Next'}</button>
    </div>`;
  const top = `<div class="setup-top"><span class="tour-count">Step ${st.step + 1} of ${n}</span><div class="tour-bar"><i style="width:${Math.round(((st.step + 1) / n) * 100)}%"></i></div></div>`;
  const sum = `<div class="setup-sum">${faceHTML({ name: st.name, avatar: st.avatar })}<span><b>${esc(st.name)}</b><small>${st.via === 'google' ? 'Signing in with Google' : 'Signs in with a crew name and PIN'}</small></span></div>`;
  if (k === 'name') {
    return `<div class="setup">${top}
      <h2>Name your crew</h2>
      <p class="muted">It's the name everyone sees in the lobby, in games and on the leaderboard.</p>
      <form class="acct-form" data-form="acct" autocomplete="off">
        <label class="field"><span>Crew name</span><input id="acct-name" maxlength="14" autocomplete="nickname" spellcheck="false" placeholder="Eastside" value="${esc(st.name || '')}"></label>
        ${err}${nav}
      </form></div>`;
  }
  if (k === 'face') {
    return `<div class="setup">${top}
      <h2>Pick your face</h2>
      <p class="muted">It shows next to your name. You can change it on the home screen any time.</p>
      <div class="setup-faces" role="radiogroup" aria-label="Your face">${CREWS.map((c) => `<button type="button" class="setup-face${st.avatar === c ? ' on' : ''}" data-act="setup-face" data-c="${c}" role="radio" aria-checked="${st.avatar === c}" aria-label="${esc(capWord(c))}"><i style="background-image:url(${crewUrl(c)})"></i><span>${esc(capWord(c))}</span></button>`).join('')}</div>
      ${err}${nav}</div>`;
  }
  if (k === 'pin') {
    return `<div class="setup">${top}${sum}
      <h2>Pick a 4-digit PIN</h2>
      <p class="muted">Your crew name and this PIN sign you in on any phone. Remember it: there's no email to reset it.</p>
      <form class="acct-form" data-form="acct" autocomplete="off">
        <label class="field"><span>4-digit PIN</span><input id="acct-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="••••"></label>
        ${err}${nav}
      </form></div>`;
  }
  return `<div class="setup">${top}${sum}
    <h2>Want the news?</h2>
    <p class="muted">Tournaments, new maps and updates, sent to the email on your Google account. Leave it unticked if you'd rather not.</p>
    <label class="news-box setup-news"><input type="checkbox" id="acct-news" ${st.news ? 'checked' : ''} data-setup-news><span>Email me about tournaments and updates</span></label>
    ${err}${nav}</div>`;
}

// Draw the current step, bring it into view, and put the cursor where the typing goes.
function setupShow() {
  acctRender();
  const st = S.acct;
  const k = st && st.mode === 'setup' ? (SETUP[st.via] || SETUP.pin)[st.step] : null;
  setTimeout(() => {
    const box = document.querySelector('.setup');
    if (!box) return;
    if (!S.panel) box.closest('.card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (st && !st.busy) {
      if (k === 'name') $('acct-name')?.focus({ preventScroll: true });
      else if (k === 'pin') $('acct-pin')?.focus({ preventScroll: true });
    }
  }, 60);
}

async function setupNext() {
  const st = S.acct;
  if (!st || st.mode !== 'setup' || st.busy) return;
  const steps = SETUP[st.via] || SETUP.pin;
  const k = steps[st.step];
  st.error = '';
  if (k === 'name') {
    st.name = cleanCrewName($('acct-name')?.value);
    if (st.name.length < 2) { st.error = 'Type a crew name (2 letters or more)'; setupShow(); return; }
    st.busy = true;
    setupShow();
    const taken = await player(st.name); // ok = there's already a profile with that name
    st.busy = false;
    if (S.acct !== st) return;
    if (taken.ok) { st.error = `${st.name} is taken. Try another crew name.`; setupShow(); return; }
  } else if (k === 'face') {
    if (!st.avatar) { st.error = 'Tap a face to pick it'; setupShow(); return; }
  } else if (k === 'pin') {
    st.pin = ($('acct-pin')?.value || '').trim();
    if (!/^\d{4}$/.test(st.pin)) { st.error = 'Your PIN is 4 numbers'; setupShow(); return; }
  } else if (k === 'news') {
    st.news = !!$('acct-news')?.checked;
  }
  if (st.step < steps.length - 1) { st.step++; setupShow(); return; }
  setupMake();
}

function setupBack() {
  const st = S.acct;
  if (!st || st.mode !== 'setup' || st.busy) return;
  if (!st.step) { S.acct = { mode: 'signup', busy: false, error: '' }; acctRender(); return; }
  st.error = '';
  st.step--;
  setupShow();
}

async function setupMake() {
  const st = S.acct;
  st.busy = true;
  setupShow();
  const extra = { avatar: st.avatar || null, badges: badgeSummary() };
  const r = st.via === 'google'
    ? await googleSignIn(st.gcred, { ...extra, name: st.name, news: !!st.news })
    : await signup(st.name, st.pin, extra);
  st.busy = false;
  if (S.acct !== st) return;
  if (r.ok) { acctDone(r, '', { via: st.via, avatar: st.avatar }); return; }
  if (/taken/i.test(r.error || '') || r.needName) {
    st.step = 0;
    st.error = `${st.name} was just taken. Try another crew name.`;
  } else if (st.via === 'google') {
    // the Google sign-in can run out if the setup sat open a long time: start it again
    S.acct = { mode: 'signup', busy: false, error: `${r.error || "That didn't work"} Tap Continue with Google again.`, gerr: true };
    acctRender();
    return;
  } else st.error = r.error || "That didn't work. Try again.";
  setupShow();
}

// After making a profile: you're in, and the one thing to do next.
function welcomeCard() {
  const w = S.welcome;
  const fresh = store.get(TOUR_KEY) !== 'done';
  let main = `<button class="btn primary big" data-act="welcome-go" data-to="home">Let's go</button>`;
  let alt = '';
  let next = '';
  if (LOBBY_LINK && ONLINE_OK) main = `<button class="btn primary big" data-act="welcome-go" data-to="lobby">${icon('chat')} Go to the open lobby</button>`;
  else if (INVITE && ONLINE_OK) main = `<button class="btn primary big" data-act="welcome-go" data-to="room">${icon('wifi')} Join room ${esc(INVITE)}</button>`;
  else if (fresh) {
    next = '<p class="welcome-next">Next: a 2-minute walkthrough on a practice board. You roll, build and end a turn yourself.</p>';
    main = `<button class="btn primary big" data-act="welcome-go" data-to="tour">${icon('dice')} Start the walkthrough</button>`;
    alt = '<button class="link welcome-skip" data-act="welcome-go" data-to="home">Skip it, show me the menu</button>';
  }
  return `<div class="card welcome">
    <div class="welcome-face">${faceHTML({ name: w.name, avatar: w.avatar }, 'huge')}<span class="welcome-ok">${icon('check')}</span></div>
    <h2>You're in, ${esc(w.name)}!</h2>
    <p class="muted">Your profile is made. Your wins, badges and rank follow you to any phone ${w.via === 'google' ? 'when you sign in with Google' : 'with your crew name and PIN'}.</p>
    ${next}${main}${alt}
  </div>`;
}

function welcomeGo(to) {
  S.welcome = null;
  renderHome();
  if (to === 'lobby') goLobbyLink();
  else if (to === 'room') ACTIONS['join-invite']();
  else if (to === 'tour') startTour();
  else {
    if (!store.get(TOUR_KEY)) store.set(TOUR_KEY, 'skipped');
    // the menu card is taller than the welcome card was: start it at its top
    setTimeout(() => document.querySelector('.card.home-main')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  }
}

// Redraw wherever the sign-in forms are: the home sheet, or the wall on the home screen.
function acctRender() {
  if (S.panel) renderHomePanel(); else renderHome();
}

async function acctSubmit() {
  const st = S.acct || (S.acct = { mode: 'signup' });
  if (st.mode === 'setup') { setupNext(); return; }
  if (st.busy || st.mode !== 'signin') return;
  const name = ($('acct-name')?.value || '').trim();
  st.gerr = false;
  st.name = name;
  const pin = ($('acct-pin')?.value || '').trim();
  if (name.length < 2) { st.error = 'Type your crew name (2 letters or more)'; acctRender(); return; }
  if (!/^\d{4}$/.test(pin)) { st.error = 'Your PIN is 4 numbers'; acctRender(); return; }
  st.busy = true;
  st.error = '';
  acctRender();
  const r = await signin(name, pin);
  st.busy = false;
  if (!r.ok) {
    st.error = r.error || "That didn't work";
    acctRender();
    const pinEl = $('acct-pin');
    if (pinEl) pinEl.value = '';
    return;
  }
  acctDone(r, `Signed in as ${esc(r.profile.name)}`);
}

// Signed in. made = { via, avatar } when this made a new profile: then a "you're in" card takes the
// sign-in card's place and says what's next (instead of a toast that's easy to miss).
function acctDone(r, msg, made = null) {
  const wall = !S.panel || !!(S.acct && S.acct.fromWall); // signed in from the wall on the home screen
  S.acct = null;
  store.set('gd.name', r.profile.name);
  if (made && made.avatar) store.set('gd.avatar', made.avatar);
  else if (r.profile.avatar && !myAvatar()) store.set('gd.avatar', r.profile.avatar);
  mergeRecord(r.profile.badges);
  pushBadges(badgeSummary());
  sfx.bonus && sfx.bonus(1);
  S.prof = { data: r.profile, own: true };
  installOn();
  if (made) {
    S.welcome = { name: r.profile.name, avatar: made.avatar || r.profile.avatar || null, via: made.via };
    S.panel = null;
    renderHome();
    setTimeout(() => document.querySelector('.card.welcome')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
    return;
  }
  toast(msg);
  renderHome();
  if (wall) {
    // came from a lobby link: straight in (the lobby's guide shows them around)
    if (LOBBY_LINK) { setTimeout(goLobbyLink, 300); return; }
    // A player who has never finished an online game gets the walkthrough straight away, once per
    // profile on this phone (Skip tour is right there). Someone who came from an invite link is
    // offered it when they tap Join instead, so their friends aren't left waiting.
    const p = r.profile || {};
    const seen = `gd.tour.${p.id}`;
    if (!p.games && !store.get(seen) && !INVITE) {
      store.set(seen, '1');
      setTimeout(() => { if (S.screen === 'home' && !TOUR.on) { S.panel = null; startTour(); } }, 600);
    } else if (!store.get(TOUR_KEY)) setTimeout(() => { if (S.screen === 'home' && !S.panel) { store.set(TOUR_KEY, 'offered'); tourOffer(); } }, 600);
    return;
  }
  S.panel = 'profile';
  renderHomePanel();
}

// Google's button, wherever a panel left a .g-btn spot for it.
function mountGoogle() {
  const el = document.querySelector('#home-sheet .g-btn') || document.querySelector('.wall .g-btn');
  if (!el || !S.google) return;
  mountGoogleButton(el, S.google, googleDone, { text: el.dataset.g || 'continue_with' }).then((ok) => {
    if (!ok && el.isConnected) el.innerHTML = '<p class="muted small">Google sign-in is blocked on this browser. Use a name and PIN.</p>';
  });
}

async function googleDone(credential) {
  const linking = S.panel === 'profile' && !!account();
  const st = S.acct || (S.acct = { mode: 'signup' });
  if (st.busy) return;
  st.busy = true;
  const r = await googleSignIn(credential, { avatar: myAvatar(), badges: badgeSummary() });
  st.busy = false;
  if (r.needName) {
    S.acct = { mode: 'setup', via: 'google', step: 0, gcred: credential, name: cleanCrewName(store.get('gd.name', '') || r.suggest || ''), avatar: myAvatar() || '', news: false, busy: false, error: '', fromWall: !S.panel };
    setupShow();
    return;
  }
  if (!r.ok) {
    if (linking) { toast(esc(r.error || "That didn't work")); return; }
    st.error = r.error || "That didn't work";
    st.gerr = true;
    acctRender();
    return;
  }
  acctDone(r, r.linked ? 'Google added. Sign in with it on any phone.' : `Signed in as ${esc(r.profile.name)}`);
  if (r.linked) showProfile(null);
}

async function showProfile(name) {
  const own = !name || (account() && name.toLowerCase() === account().name.toLowerCase());
  S.prof = { loading: true, own };
  S.panel = 'profile';
  renderHomePanel();
  const r = own ? await myProfile() : await player(name);
  if (S.panel !== 'profile') return;
  S.prof = r.ok ? { data: r.profile, own } : { error: r.error || "Couldn't load that profile", own };
  if (own && !r.ok && !account()) { S.panel = null; renderHome(); toast('Signed out. Sign in again to see your profile'); return; }
  if (own && r.ok) mergeRecord(r.profile.badges);
  renderHomePanel();
}

function profilePanel() {
  const st = S.prof || {};
  if (st.loading) return `<h2>Profile</h2><p class="muted"><span class="pulse"></span> Loading…</p>`;
  if (st.error) return `<h2>Profile</h2><p class="acct-err">${esc(st.error)}</p><button class="btn" data-act="leaders">${icon('back')} Leaderboard</button>`;
  const p = st.data;
  const pct = p.games ? Math.round((p.wins / p.games) * 100) : 0;
  const s = p.stats || {};
  const lines = [['Camps built', s.camps], ['Strongholds', s.strongholds], ['Routes', s.routes], ['Trades with crews', s.trades], ['Cards from the dice', s.got], ['Cards taken', s.stole], ['7s rolled', s.sevens], ['Radio cards played', s.played]];
  const earned = (p.badges && p.badges.earned) || {};
  const awards = GAME_AWARDS.filter((a) => p.awards && p.awards[a[0]]);
  const recent = (p.recent || []).slice().reverse();
  return `<div class="prof-head">${faceHTML({ name: p.name, avatar: p.avatar }, 'big')}<div><h2>${esc(p.name)}${supMark(p.supporter)}</h2><p class="muted small">${p.supporter ? '<b class="sup-line">Supporter</b> · ' : ''}Joined ${new Date(p.created).toLocaleDateString()}</p></div></div>
    <div class="prof-nums">
      <div><b>${p.rating}</b><small>Rating</small></div>
      <div><b>${p.rank ? `#${p.rank}` : '–'}</b><small>Rank</small></div>
      <div><b>${p.wins}/${p.games}</b><small>Online wins</small></div>
      <div><b>${p.games ? `${pct}%` : '–'}</b><small>Win rate</small></div>
    </div>
    <p class="muted small">${p.badges && p.badges.games ? `${p.badges.games} game${p.badges.games === 1 ? '' : 's'} played in all (practice too) · ${p.badges.wins} won · ` : ''}best score ${p.best || 0}</p>
    ${p.games ? `<p class="label">Online, all time</p><div class="prof-stats">${lines.map(([k, n]) => `<div><b>${n || 0}</b><small>${k}</small></div>`).join('')}</div>` : '<p class="muted">No online games yet. Play one from the Open lobby to get a rating.</p>'}
    ${awards.length ? `<p class="label">Game awards</p><div class="prof-awards">${awards.map((a) => `<span class="pa">${icon(a[2])}${esc(a[1])} <b>×${p.awards[a[0]]}</b></span>`).join('')}</div>` : ''}
    <p class="label">Badges · ${BADGES.filter((b) => earned[b[0]]).length} of ${BADGES.length}</p>
    <div class="badges">${BADGES.map((b) => badgeHTML(b, !!earned[b[0]])).join('')}</div>
    ${recent.length ? `<p class="label">Recent online games</p><div class="prof-recent">${recent.map((g) => `<div class="pr${g.won ? ' win' : ''}"><b>${g.won ? 'Won' : 'Lost'}</b><span>${g.pts} pts · ${g.n} crews${g.rules && g.rules !== 'base' ? ` · ${esc(g.rules)}` : ''}</span><em>${g.change > 0 ? '+' : ''}${g.change || 0}</em></div>`).join('')}</div>` : ''}
    ${st.own && S.google && p.google === false ? `<p class="label">Sign in faster</p><p class="muted small">Add your Google account to this profile. Then you can sign in with Google on any phone, no PIN needed.</p><div class="g-wrap"><div class="g-btn" data-g="continue_with"></div></div>` : ''}
    <div class="row2"><button class="btn" data-act="leaders">${icon('crown')} Leaderboard</button>${st.own ? `<button class="btn ghost" data-act="acct-out">Sign out</button>` : ''}</div>`;
}

async function showLeaders() {
  S.lead = { loading: true };
  S.panel = 'leaders';
  renderHomePanel();
  const r = await leaders();
  if (S.panel !== 'leaders') return;
  S.lead = r.ok ? r : { error: r.error || "Couldn't load the leaderboard" };
  renderHomePanel();
}

function leadersPanel() {
  const st = S.lead || {};
  const head = `<h2>Leaderboard</h2>`;
  if (st.loading) return `${head}<p class="muted"><span class="pulse"></span> Loading…</p>`;
  if (st.error) return `${head}<p class="acct-err">${esc(st.error)}</p>`;
  const mine = account() && account().name.toLowerCase();
  const rows = st.players || [];
  return `${head}<p class="muted">Ranked by rating from online games. Beat a higher-rated crew to climb faster.</p>
    ${rows.length ? `<div class="lb">${rows.map((p) => `<button class="lb-row${p.name.toLowerCase() === mine ? ' me' : ''}${p.rank <= 3 ? ` top${p.rank}` : ''}" data-act="profile-of" data-name="${esc(p.name)}"><span class="lb-rank">${p.rank}</span>${faceHTML(p)}<b class="lb-name">${nameSup(p.name, p.supporter)}</b><span class="lb-wg">${p.wins}W · ${p.games}G</span><b class="lb-rt">${p.rating}</b></button>`).join('')}</div>` : '<p class="muted">Nobody is ranked yet. Win an online game to get on the board first.</p>'}
    <p class="muted small">${st.total || 0} profile${st.total === 1 ? '' : 's'} so far.</p>
    ${account() ? '' : `<button class="btn primary" data-act="acct-open" data-m="signup">${icon('crown')} Make your profile</button>`}`;
}

function awardsPanel() {
  const r = record();
  const got = BADGES.filter((b) => r.earned[b[0]]).length;
  return `<h2>Awards</h2>
    <p class="muted">${r.games ? `${r.games} game${r.games > 1 ? 's' : ''} played · ${r.wins} won · ` : ''}${got} of ${BADGES.length} badges. Saved on this device. Pass &amp; play games don't count.</p>
    <div class="badges">${BADGES.map((b) => badgeHTML(b, !!r.earned[b[0]], !r.earned[b[0]] && b[5] ? b[5](r) : null)).join('')}</div>
    <p class="label">Every game also hands out</p>
    <p class="muted small">Top Producer, Road Crew, Deal Maker, Sticky Fingers, On the Radio, Raid Caller and Hard Luck, to whoever led that stat. They show on the results screen.</p>`;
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
  const tw = v.teams ? TEAMS[v.teams.won] : null;
  if (nsOn(v) || (rdOn(v) && v.rd.won === 'raiders')) {
    return `${nsOn(v) ? nsOverHead(v, faceHTML) : rdOverHead(v, faceHTML)}
    <div class="row2">
      ${s.watching ? `<button class="btn primary big" data-act="watch-leave">${icon('back')} Back to the lobby</button>` : s.kind === 'online'
    ? (isHost ? `<button class="btn primary big" data-act="rematch">Play again</button>` : '<p class="waiting"><span class="pulse"></span>Waiting on the host…</p>')
    : `<button class="btn primary big" data-act="rematch">Play again</button>`}
      <button class="btn big" data-act="home">${icon('home')} Home</button>
    </div>
    ${supportBtn('ghost')}
    <button class="link" data-act="close-sheet">See the final map</button>`;
  }
  const teamSplash = tw ? artImg(`splash-${tw.id}-wins`, 'over-splash') || artImg('splash-crews-win', 'over-splash') : '';
  return `<div class="over-head${teamSplash ? ' has-art' : ''}" style="--pc:${colorHex(w.color)}">
      ${teamSplash || clipHTML('grid-on', 'over-clip')}
      <img class="trophy" src="${window.GD_UI || 'assets/ui/'}trophy.webp" alt="">
      <div class="tape"><span>LIGHTS ON</span></div>
      ${tw ? `<h2 style="color:${tw.hex}">${esc(tw.name)}</h2><p>${v.players.map((q, j) => (v.teams.of[j] === v.teams.won ? esc(q.name) : null)).filter(Boolean).join(' + ')} got the grid back on with ${v.teams.points[v.teams.won]} points.</p>`
    : `<h2>${faceHTML(w, 'big')}${esc(w.name)}</h2><p>got the grid back on and runs the city.</p>`}
    </div>
    <div class="standings">${rows.map((r, k) => `
      <div class="stand${(v.teams ? v.teams.of[r.j] === v.teams.won : r.j === v.winner) ? ' win' : ''}" style="--pc:${colorHex(r.p.color)}">
        <span class="rank">${k + 1}</span>${faceHTML(r.p)}<b class="nm">${nameSup(r.p.name, s.kind === 'online' && s.room && (s.room.players.find((rp) => rp.id === r.p.id) || {}).sup)}${teamTag(v, r.j)}</b>
        <small>${plural(r.camps, R.pieces.camp.name)} · ${plural(r.strong, R.pieces.stronghold.name)}${v.longest === r.j ? ` · ${esc(R.bonuses.longest.name.toLowerCase())}` : ''}${v.army === r.j ? ` · ${esc(R.bonuses.army.name.toLowerCase())}` : ''}${r.blocks ? ` · ${r.blocks} secret point card${r.blocks > 1 ? 's' : ''}` : ''}${rdTag(v, r.j)}</small>
        <b class="pts">${r.pts}</b>
      </div>`).join('')}</div>
    ${awardsBlock(v)}
    <div class="row2">
      ${s.watching ? `<button class="btn primary big" data-act="watch-leave">${icon('back')} Back to the lobby</button>` : s.kind === 'online'
    ? (isHost ? `<button class="btn primary big" data-act="rematch">Play again</button>` : '<p class="waiting"><span class="pulse"></span>Waiting on the host…</p>')
    : `<button class="btn primary big" data-act="rematch">Play again</button>`}
      <button class="btn big" data-act="home">${icon('home')} Home</button>
    </div>
    ${supportBtn('ghost')}
    ${supportPerk()}
    <button class="link" data-act="close-sheet">See the final map</button>
    <a class="built" href="${STUDIO_URL}" target="_blank" rel="noopener noreferrer">Built by Lumen Labs. Want a game like this? Let's talk</a>`;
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

// The radio deck, freshly fanned out (it's already shuffled: the game shuffles it at the start).
function openDeck() {
  G.sheet = { type: 'deck', deal: true, picking: null, reveal: null };
  renderSheet(view(), true);
  sfx.shuffle();
}

function scrollSheetTop() { const el = document.querySelector('#g-sheet .sheet'); if (el) el.scrollTop = 0; }

function closeSheet() {
  const was = G.sheet && G.sheet.type;
  G.sheet = null;
  if (was === 'howto' && S.screen === 'game') paint(); else renderSheet(view());
}

const ACTIONS = {
  // home
  create: () => tourFirst(() => goOnline('create')),
  join: () => { const code = ($('code')?.value || '').toUpperCase().trim(); tourFirst(() => goOnline('join', code)); },
  'join-invite': () => tourFirst(() => goOnline('join', INVITE)),
  practice: () => tourFirst(() => { readName(); S.panel = 'practice'; renderHomePanel(); }),
  pass: () => {
    const n = readName();
    if (n && !S.pass[0]) S.pass[0] = n;
    S.panel = 'pass';
    renderHomePanel();
  },
  'narrator-toggle': () => narratorToggle(),
  'rules-say': (el) => { const i = rulesSections(R, rulesWin()).findIndex((x) => x.id === el.dataset.sec); if (!narratorOn()) narratorToggle(); rulesRead(i); },
  rules: () => {
    if (S.screen === 'game') openSheet('rules');
    else { S.panel = 'rules'; renderHomePanel(); }
    setTimeout(() => rulesRead(0), 250);
  },
  'close-panel': () => { S.panel = null; renderHomePanel(); },
  'intro-replay': () => { playIntro(); },
  'tour-start': () => {
    // from the lobby: leave it for the walkthrough, and come back to it after
    if (S.screen === 'street') { leaveStreet(); TOUR.after = () => enterStreet(); }
    startTour();
  },
  'tour-later': () => { closeTourOffer(); const next = TOUR.after; TOUR.after = null; if (next) { store.set(TOUR_KEY, 'skipped'); next(); } },
  'tour-next': () => tourGo(TOUR.i + 1),
  'tour-back': () => tourGo(TOUR.i - 1),
  'tour-skip': () => endTour(),
  'tour-done': () => endTour(),
  'tour-play': () => endTour('practice'),
  cpus: (el) => { S.cpus = Number(el.dataset.n); renderHomePanel(); },
  mode: (el) => {
    S.mode = cleanModeId(el.dataset.id);
    store.set('gd.mode', S.mode || '');
    if (S.mode === 'teams' && getRules(S.map).players.max < 4) S.map = 'base';
    renderHomePanel();
  },
  'room-mode': async (el) => {
    const r = await sess().setMode(cleanModeId(el.dataset.id));
    if (!r.ok && r.error) toast(esc(r.error), 'error');
  },
  // Night Shift
  'ns-role': () => openSheet('ns-role'),
  'rd-info': () => openSheet('rd-info'),
  'ns-open': () => { const v = view(); const t = { dusk: 'ns-night', dawn: 'ns-dawn', vote: 'ns-vote' }[v.phase]; if (t) openSheet(t); },
  'ns-move': (el) => { const v = view(); G.ns.act = el.dataset.m; G.ns.at = null; autoMode(v); renderBoard(v); renderSheet(v, true); },
  'ns-at': (el) => { G.ns.at = el.dataset.j === 'gen' ? 'gen' : Number(el.dataset.j); renderSheet(view(), true); },
  'ns-card': (el) => { const k = el.dataset.c; G.ns.card = G.ns.card === k ? null : k; G.ns.cardAt = null; sfx.tap(); renderSheet(view(), true); },
  'ns-card-at': (el) => { G.ns.cardAt = Number(el.dataset.j); renderSheet(view(), true); },
  'ns-night': async () => {
    const r = await send({ type: 'NIGHT', act: G.ns.act, at: G.ns.at, ...(G.ns.card ? { card: G.ns.card, cardAt: G.ns.cardAt } : {}) });
    if (r.ok) markTip('ns-night');
    if (r.ok) { sfx.place(); if (G.sheet && G.sheet.type === 'ns-night') closeSheet(); } // (if it was the last pick, dawn's panel is already up)
  },
  'ns-about': (el) => { const j = Number(el.dataset.j); G.ns.about = G.ns.about === j ? null : j; G.ns.kind = null; renderSheet(view(), true); },
  'ns-kind': (el) => { G.ns.kind = el.dataset.k; renderSheet(view(), true); },
  'ns-talk': async (el) => {
    const say = el.dataset.say === '1' && G.ns.about !== null && G.ns.kind;
    const r = await send(say ? { type: 'TALK', about: G.ns.about, kind: G.ns.kind } : { type: 'TALK' });
    if (r.ok) { markTip('ns-dawn'); sfx.tap(); renderSheet(view(), true); }
  },
  'ns-pick': (el) => { const j = Number(el.dataset.j); G.ns.vote = G.ns.vote === j ? undefined : j; renderSheet(view(), true); },
  'ns-vote': async (el) => {
    const at = el.dataset.skip ? null : G.ns.vote;
    if (at === undefined) return;
    const r = await send({ type: 'VOTE', at });
    if (r.ok) { markTip('ns-vote'); sfx.place(); renderSheet(view(), true); }
  },
  'ns-feed': () => { G.ns.feed = {}; openSheet('ns-feed'); },
  'ns-fd': (el) => {
    const v = view();
    const r = el.dataset.r;
    const n = Math.max(0, Math.min(v.players[v.me].hand[r], (G.ns.feed[r] || 0) + Number(el.dataset.d)));
    G.ns.feed = { ...G.ns.feed, [r]: n };
    sfx.tap();
    renderSheet(v, true);
  },
  'ns-fd-all': () => { const v = view(); G.ns.feed = { ...v.players[v.me].hand }; renderSheet(v, true); },
  'ns-feed-go': async () => {
    const give = Object.fromEntries(R.res.map((r) => [r, G.ns.feed[r] || 0]));
    const r = await send({ type: 'FEED', give });
    if (r.ok) { markTip('ns-feed'); sfx.light(); G.ns.feed = {}; if (G.sheet && G.sheet.type === 'ns-feed') closeSheet(); }
  },
  map: (el) => { S.map = el.dataset.id; store.set('gd.map', S.map); renderHomePanel(); },
  len: (el) => { S.len = cleanLength(el.dataset.n); store.set('gd.len', S.len); renderHomePanel(); },
  'room-len': async (el) => {
    const r = await sess().setLength(Number(el.dataset.n));
    if (!r.ok && r.error) toast(esc(r.error), 'error');
  },
  'room-map': async (el) => {
    const r = await sess().setRules(el.dataset.id);
    if (!r.ok && r.error) toast(esc(r.error), 'error');
  },
  'pass-add': () => { if (S.pass.length < getRules(S.map).players.max) S.pass.push(''); renderHomePanel(); },
  'pass-remove': (el) => { S.pass.splice(Number(el.dataset.i), 1); renderHomePanel(); },
  'pick-face': (el) => {
    const c = el.dataset.c;
    store.set('gd.avatar', myAvatar() === c ? '' : c);
    app.querySelectorAll('.face-pick').forEach((b) => { const on = b.dataset.c === myAvatar(); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    sfx.tap();
  },
  'start-practice': () => {
    const name = readName() || 'You';
    const colors = shuffled(PLAYER_COLORS.map((c) => c.id));
    const seats = [{ id: 'you', name, color: colors[0], avatar: myAvatar() }];
    fitCounts();
    pickBotNames(S.cpus, [name]).forEach((b, k) => seats.push({ id: `cpu${k}`, name: b, color: colors[k + 1], isBot: true }));
    clearSaved();
    startLocal(new LocalGame({ seats: shuffled(seats), rules: S.map, winPoints: S.len, mode: S.mode }));
  },
  'start-pass': () => {
    fitCounts();
    const names = S.pass.map((n, k) => (n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || `Player ${k + 1}`);
    const seats = names.map((n, k) => ({ id: `p${k}`, name: n, color: PLAYER_COLORS[k].id }));
    clearSaved();
    startLocal(new LocalGame({ seats, hotseat: true, rules: S.map, winPoints: S.len }));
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
    await shareInvite(roomInvite(s.code), inviteLink(s.code));
  },
  'share-lobby': () => shareInvite(LOBBY_INVITE, lobbyLink()),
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
  // Bigger board: the players row and the log line step aside and the cards shrink to a strip,
  // so the city gets most of the screen. Kept on this phone.
  bigboard: () => {
    store.set(BIG_KEY, bigBoard() ? '0' : '1');
    const g = $('game');
    if (g) g.classList.toggle('big-board', bigBoard());
    G.boardKey = '';
    const v = view();
    if (v) renderBoard(v);
  },
  zoom: () => {
    G.zoom = !G.zoom;
    const wrap = $('g-boardwrap');
    wrap.classList.toggle('zoom', G.zoom);
    const btn = wrap.querySelector('.zoombtn');
    if (btn) btn.innerHTML = icon(G.zoom ? 'unzoom' : 'zoom');
    if (G.zoom) requestAnimationFrame(() => { wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2; wrap.scrollTop = (wrap.scrollHeight - wrap.clientHeight) / 2; });
  },
  roll: () => send({ type: 'ROLL' }),
  'roll-order': () => send({ type: 'ROLL_ORDER' }),
  'lay-rest': () => send({ type: 'PLACE_TILE', all: true }),
  'skip-build': () => { if (SHOW.skip) SHOW.skip(); },
  'tip-ok': () => { const el = $('g-coach'); if (el && el.dataset.id) markTip(el.dataset.id); G.tipShown = null; if (el) el.dataset.id = ''; renderCoach(SHOW.shown || view()); },
  'tips-off': () => { store.set('gd.tipsOff', '1'); renderCoach(SHOW.shown || view()); toast('Tips are off. Turn them back on in the menu.'); },
  tips: () => { store.set('gd.tipsOff', tipsOn() ? '1' : '0'); if (tipsOn()) store.set(TIPS_KEY, '[]'); renderSheet(view(), true); renderCoach(SHOW.shown || view()); },
  supply: () => openSheet('supply'),
  'deck-open': () => openDeck(),
  'deck-again': () => openDeck(),
  'deck-done': () => closeSheet(),
  'deck-pick': async (el) => {
    const sh = G.sheet;
    if (!sh || sh.type !== 'deck' || sh.reveal || Number.isInteger(sh.picking)) return;
    const v = view();
    const k = Number(el.dataset.k);
    const n = sh.fan || Math.min(v.deckCount, FAN_MAX);
    sh.picking = k;
    sh.deal = false;
    sfx.tap();
    renderSheet(v, true);
    const r = await send({ type: 'BUY_CARD', pick: Math.min(v.deckCount - 1, Math.floor(((k + 0.5) * v.deckCount) / n)) });
    if (!r.ok && G.sheet === sh) { sh.picking = null; renderSheet(view(), true); }
  },
  build: () => openSheet('build'),
  trade: () => { resetDrafts(); openSheet('trade'); },
  cards: () => openSheet('cards'),
  end: () => {
    const v = view();
    if (v && leftoverMoves(v).length && !TOUR.on) { openSheet('end'); return; } // the walkthrough's practice turn just ends
    G.mode = null;
    G.skipFree = false;
    sfx.endTurn();
    return send({ type: 'END_TURN' });
  },
  'end-keep': () => closeSheet(),
  'autoend-toggle': () => {
    store.set(AE_KEY, autoEndOn() ? 'off' : 'on');
    toast(autoEndOn() ? 'Your turn ends by itself after a short wait' : 'Auto end turn is off. Tap End turn when you\'re done.');
    AE.id = '';
    renderSheet(view(), true);
    paint();
  },
  'end-confirm': async () => {
    sfx.endTurn();
    G.mode = null;
    G.skipFree = false;
    closeSheet();
    await send({ type: 'END_TURN' });
  },
  'cancel-mode': () => { if (view().freeRoutes > 0 && G.mode === 'route') G.skipFree = true; G.mode = null; paint(); },
  'pick-build': async (el) => {
    const k = el.dataset.k;
    if (k === 'radio') { openDeck(); return; }
    G.skipFree = false;
    G.mode = k;
    G.sheet = null;
    paint();
  },
  'close-sheet': () => closeSheet(),
  'howto-open': () => openSheet('howto', { i: 0 }),
  'howto-next': () => { const v = view(); G.sheet = { type: 'howto', i: Math.min((G.sheet && G.sheet.i || 0) + 1, howtoCount(v, R) - 1) }; renderSheet(v, true); scrollSheetTop(); },
  'howto-back': () => { G.sheet = { type: 'howto', i: Math.max((G.sheet && G.sheet.i || 0) - 1, 0) }; renderSheet(view(), true); scrollSheetTop(); },
  'howto-skip': () => closeSheet(),
  'trade-tab': (el) => { G.tradeTab = el.dataset.tab; renderSheet(view(), true); },
  // "What are you trading for?": fill in the trade from what that build still needs
  'trade-goal': (el) => {
    const v = view();
    const k = el.dataset.k;
    if (G.goal === k) { G.goal = null; renderSheet(v, true); return; }
    G.goal = k;
    const h = v.players[v.me].hand;
    const cost = pieceCost(k);
    const miss = missingFor(cost, h);
    if (!miss.length) {
      toast(`You can already build a ${esc(pieceName(k))}. Close this and tap <b>Build</b>.`);
      renderSheet(v, true);
      return;
    }
    // spare = what you hold beyond this build's cost
    const spare = (r) => (h[r] || 0) - (cost[r] || 0);
    if (G.tradeTab === 'supply') {
      const get = miss.map(([r]) => r).find((r) => v.bank[r] > 0) || null;
      const give = R.res.filter((r) => r !== get && spare(r) >= rateFor(v, v.me, r)).sort((a, b) => spare(b) - spare(a))[0] || null;
      G.bankGet = get;
      G.bankGive = give;
      if (!give) toast(`Not enough spare cards to trade with the supply yet. Try <b>With crews</b>.`);
    } else {
      G.trade.want = emptyHand(R);
      for (const [r, n] of miss) G.trade.want[r] = n;
      G.trade.give = emptyHand(R);
      const extra = R.res.filter((r) => spare(r) > 0 && !G.trade.want[r]).sort((a, b) => spare(b) - spare(a));
      let owed = miss.reduce((a, [, n]) => a + n, 0);
      for (const r of extra) { const n = Math.min(spare(r), owed); G.trade.give[r] = n; owed -= n; if (!owed) break; }
    }
    renderSheet(v, true);
  },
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
  gift: async (el) => {
    const r = await send({ type: 'GIFT', to: Number(el.dataset.j), give: G.trade.give });
    if (r.ok) { sfx.trade(); resetDrafts(); renderSheet(view(), true); }
  },
  deal: async (el) => {
    const r = await send({ type: 'DEAL', with: Number(el.dataset.j), give: G.trade.give, want: G.trade.want });
    if (r.ok) { resetDrafts(); closeSheet(); }
  },
  accept: async () => { const v = view(); const r = await send({ type: 'ACCEPT', id: v.trade && v.trade.id }); if (r.ok) closeSheet(); },
  decline: async () => { sfx.declined(); const v = view(); await send({ type: 'DECLINE', id: v.trade && v.trade.id }); G.sheet = null; paint(); },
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
  'steal-pick': async (el) => {
    const sh = G.sheet;
    if (!sh || sh.type !== 'steal' || sh.picking) return;
    const v = view();
    const j = Number(el.dataset.j);
    const k = Number(el.dataset.k);
    const n = v.players[j].handCount;
    const shown = Math.min(n, STEAL_MAX);
    G.pick = el.getBoundingClientRect();
    sh.picking = { j, k };
    sfx.tap();
    renderSheet(v, true);
    const r = await send({ type: 'STEAL', target: j, pick: Math.min(n - 1, Math.floor(((k + 0.5) * n) / shown)) });
    if (!r.ok && G.sheet === sh) { sh.picking = null; G.pick = null; renderSheet(view(), true); }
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
  'sfx-toggle': () => { setSfxOn(!audio().sfx); soundRefresh(); sfx.click(); },
  'music-toggle': () => { setMusicOn(!audio().music); soundRefresh(); },
  'hints-toggle': () => { store.set(HINTS_KEY, hintsOn() ? '0' : '1'); if (!hintsOn()) { stopSpeech(); HINT.id = ''; clearTimeout(HINT.timer); } soundRefresh(); },
  voice: async () => {
    const st = voiceSnapshot();
    if (!st.joined) await joinVoice();
    else setVoiceMuted(!st.muted);
  },
  'voice-leave': () => leaveVoice(),
  'voice-ptt': () => setPushToTalk(!voiceSnapshot().ptt),
  'voice-duck': () => setVoiceDuck(!voiceSnapshot().duck),
  'voice-peer': (el) => { togglePeerMuted(el.dataset.id); applyVoiceChrome(); },
  'voice-pop': (el) => openVoicePop(el.dataset.id),
  'voice-pop-close': () => closeVoicePop(),
  'sound-panel': () => { S.panel = 'sound'; renderHomePanel(); },
  admin: () => { if (!isAdmin()) return; S.adm = { tab: 'stats' }; S.panel = 'admin'; renderHomePanel(); adminLoad(); },
  'adm-news': () => adminEmails('news'),
  'adm-csv': () => adminEmails('csv'),
  'adm-tab': (el) => { if (!S.adm) return; S.adm.tab = el.dataset.t; S.adm.arm = null; adminRender(); adminLoad(); },
  'adm-refresh': () => adminLoad(),
  'adm-search': () => { if (!S.adm) return; S.adm.q = ($('adm-q')?.value || '').trim(); S.adm.players = null; adminRender(); adminLoad(); },
  'adm-act': (el) => adminDo(el),
  // Admin → Social (Zernio)
  'adm-zwhen': (el) => {
    const p = S.adm && S.adm.post;
    if (!p) return;
    p.when = el.dataset.w === 'later' ? 'later' : 'now';
    if (p.when === 'later' && !p.at) p.at = localInput(Math.ceil((Date.now() + 60 * 60_000) / (15 * 60_000)) * 15 * 60_000); // an hour out, on the quarter hour
    S.adm.arm = null;
    adminRender();
  },
  'adm-zlink': () => {
    const p = S.adm && S.adm.post;
    if (!p || (p.text || '').includes(Z_GAME_LINK)) return;
    const t = (p.text || '').trimEnd();
    p.text = `${t}${t ? '\n\n' : ''}Play Grid Down free: ${Z_GAME_LINK}`.slice(0, 2200);
    adminRender();
  },
  'adm-zdrop': () => {
    const p = S.adm && S.adm.post;
    if (!p || !p.media) return;
    URL.revokeObjectURL(p.media.preview);
    p.media = null;
    adminRender();
  },
  'adm-zpost': () => zPost(),
  'adm-zcancel': (el) => {
    const st = S.adm;
    const id = el.dataset.id;
    if (!st || st.busy || !id) return;
    const verb = el.textContent.trim().startsWith('Cancel') ? 'cancel' : 'remove';
    if (!zArm(st, `zcancel:${id}`, `Tap again to ${verb} it`)) return;
    zDo('cancel', { id }, verb === 'cancel' ? 'Canceled. It won\'t go out.' : 'Removed');
  },
  'adm-zforget': () => {
    const st = S.adm;
    if (!st || st.busy) return;
    if (!zArm(st, 'zforget', 'Tap again to disconnect Zernio')) return;
    zDo('forget', {}, 'Disconnected. To switch the key off for good, delete it on Zernio\'s API keys page too.');
  },
  download: () => installApp(),
  'download-soon': () => { S.panel = 'early'; renderHomePanel(); },
  'awards-panel': () => { S.panel = 'awards'; renderHomePanel(); },
  'acct-open': (el) => { S.acct = { mode: el.dataset.m || 'signup', busy: false, error: '' }; S.panel = 'account'; renderHomePanel(); setTimeout(() => $('acct-name')?.focus(), 50); },
  'acct-mode': (el) => { S.acct = { mode: el.dataset.m, busy: false, error: '' }; acctRender(); if (el.dataset.m === 'signin') setTimeout(() => $('acct-name')?.focus(), 60); },
  'acct-submit': () => acctSubmit(),
  'acct-out': async () => { await signout(); toast('Signed out on this device'); S.panel = null; S.welcome = null; renderHome(); },
  'setup-start': () => { S.acct = { mode: 'setup', via: 'pin', step: 0, name: cleanCrewName(store.get('gd.name', '')), avatar: myAvatar() || '', busy: false, error: '' }; setupShow(); },
  'setup-next': () => setupNext(),
  'setup-back': () => setupBack(),
  'setup-face': (el) => {
    const st = S.acct;
    if (!st || st.mode !== 'setup') return;
    st.avatar = el.dataset.c;
    st.error = '';
    app.querySelectorAll('.setup-face').forEach((b) => { const on = b.dataset.c === st.avatar; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    app.querySelector('.setup .acct-err')?.remove();
    sfx.tap();
  },
  'welcome-go': (el) => welcomeGo(el.dataset.to),
  'profile-me': () => showProfile(null),
  'profile-of': (el) => showProfile(el.dataset.name),
  leaders: () => showLeaders(),
  street: () => { if (needName()) tourFirst(() => enterStreet()); },
  'street-back': () => { leaveStreet(); renderHome(); },
  'street-create': () => goOnline('create'),
  'street-join': (el) => goOnline('join', el.dataset.code),
  'street-watch': (el) => watchGame(el.dataset.code),
  'watch-leave': () => exitToStreet(),
  'lobby-guide': () => startLobbyGuide(),
  'lg-next': () => lgGo(LG.i + 1),
  'lg-back': () => lgGo(LG.i - 1),
  'lg-close': () => endLobbyGuide(),
  'lg-rules': () => { endLobbyGuide(); ACTIONS.rules(); },
  'lg-tour': () => { endLobbyGuide(); ACTIONS['tour-start'](); },
  'room-open': async () => {
    const s = sess();
    if (!s || s.kind !== 'online' || !s.room) return;
    const r = await s.setOpen(s.room.open === false);
    if (!r.ok) toast(esc(r.error || "Couldn't change that"), 'error');
  },
  speed: () => { const s = sess(); s.speed = s.speed > 1 ? 1 : 2.2; renderSheet(view(), true); },
  'leave-game': () => { G.sheet = { type: 'menu', confirm: true }; renderSheet(view(), true); },
  'leave-confirm': () => exitToHome(),
};

// A tap on a glowing spot, from either board. kind: 'v' intersection, 'e' street, 'h' zone.
function boardAction(kind, id) {
  const v = view();
  if (v && S.screen === 'game' && G.mode === 'ns' && kind === 'v' && v.phase === 'dusk' && nsWaitingOnMe(v)) {
    // tapped a camp at dusk: that's who the move is on
    const b = v.verts[id];
    if (!b) return;
    unlock();
    sfx.tap();
    G.ns.at = b.p;
    openSheet('ns-night');
    return;
  }
  if (!v || !myTurn(v) || S.screen !== 'game') return;
  if (kind === 'h' && v.phase === 'layout') {
    // laying out the city: taps can come quickly, one zone after another
    if (v.tiles[id] !== null || (SHOW.busy && G.build && G.build.big)) return;
    unlock();
    sfx.tap();
    send({ type: 'PLACE_TILE', at: id });
    return;
  }
  if (SHOW.busy) return;
  unlock();
  if (kind === 'v') {
    if (v.phase === 'setup') send({ type: 'PLACE_CAMP', v: id });
    else if (G.mode === 'camp' || G.mode === 'stronghold') build(G.mode, id);
  } else if (kind === 'e') {
    if (v.phase === 'setup') send({ type: 'PLACE_ROUTE', e: id });
    else build('route', id);
  } else if (kind === 'h' && G.mode === 'rd-down') {
    G.mode = null;
    send({ type: 'TAKEDOWN', hex: id });
  } else if (kind === 'h' && G.mode === 'rd-block') {
    G.mode = null;
    send({ type: 'ROADBLOCK', hex: id });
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

// Taps that are fine while a move is still playing out on screen.
const FREE_ACTS = new Set(['howto-open', 'howto-next', 'howto-back', 'howto-skip', 'autoend-toggle', 'bigboard', 'narrator-toggle', 'rules-say', 'menu', 'log', 'log-tab', 'close-sheet', 'sfx-toggle', 'music-toggle', 'hints-toggle', 'sound-panel', 'view', 'turn', 'recenter', 'zoom', 'rules', 'supply', 'speed', 'copy', 'share', 'leave-game', 'leave-confirm', 'home', 'results', 'rd-info', 'cover-ok', 'skip-build', 'tip-ok', 'tips-off', 'voice', 'voice-leave', 'voice-ptt', 'voice-duck', 'voice-peer', 'voice-pop', 'voice-pop-close']);

// ---- playtime (the admin's Stats): a signed-in player with the game open and in use counts a
// minute played, once a minute. A hidden tab never counts, and neither does a game left open
// untouched for 5 minutes (15 in a game, where you may be waiting on the others).
let lastInput = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
setInterval(() => {
  if (!account() || document.visibilityState !== 'visible') return;
  if (Date.now() - lastInput > (S.screen === 'game' ? 15 : 5) * 60_000) return;
  pingPlay().then((r) => { if (r && r.signedOut && S.screen === 'home' && !S.panel) renderHome(); });
}, 60_000);

const NO_CLICK = new Set(['end-confirm', 'decline', 'bank-go', 'roll']); // these have their own sounds
const NEED_SIGNIN = new Set(['create', 'join', 'join-invite', 'practice', 'pass', 'street', 'resume', 'tour-start']);

document.addEventListener('click', (e) => {
  unlock();
  const s = S.session;
  if (s && s.kind === 'online') s.poke();
  if (S.street) S.street.poke();
  const spot = e.target.closest('[data-v],[data-e],[data-h]');
  if (spot && spot.closest('#g-board')) {
    onBoardTap(spot);
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (SHOW.busy && S.screen === 'game' && !FREE_ACTS.has(act) && !act.startsWith('tour')) { e.preventDefault(); return; }
  if (NEED_SIGNIN.has(act) && walled()) { e.preventDefault(); toast('Sign in first. It takes a few seconds.'); if (S.screen === 'home' && S.panel) { S.panel = null; renderHomePanel(); } return; }
  const fn = ACTIONS[act];
  if (fn) {
    if (!NO_CLICK.has(act)) sfx.click();
    e.preventDefault();
    fn(el, e);
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t.matches) return;
  if (t.matches('[data-setup-news]') && S.acct && S.acct.mode === 'setup') S.acct.news = t.checked;
  // Admin → Social
  const p = S.adm && S.adm.post;
  if (t.matches('[data-zfile]')) {
    const f = t.files && t.files[0];
    t.value = ''; // the same file can be picked again
    if (f) zUpload(f);
  } else if (t.matches('[data-zacct]') && p) {
    p.ids = [...document.querySelectorAll('[data-zacct]:checked')].map((x) => x.dataset.zacct);
    S.adm.arm = null;
    adminRender();
  } else if (t.matches('[data-zprofile]') && p) {
    p.ids = null;
    zDo('pick', { profile: t.value }, null);
  } else if (t.matches('[data-zat]') && p) p.at = t.value;
});

document.addEventListener('submit', (e) => {
  if (e.target.closest('[data-form="acct"]')) {
    e.preventDefault();
    acctSubmit();
    return;
  }
  if (e.target.closest('[data-form="adm-search"]')) {
    e.preventDefault();
    ACTIONS['adm-search']();
    return;
  }
  if (e.target.closest('[data-form="adm-zkey"]')) {
    e.preventDefault();
    zConnect();
    return;
  }
  if (e.target.closest('[data-form="lobbychat"]')) {
    e.preventDefault();
    const input = $('st-chat-in');
    const text = (input?.value || '').trim();
    if (!text || !S.street) return;
    S.street.lobbyChat(text);
    input.value = '';
    return;
  }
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
  if (e.target.dataset && e.target.dataset.ztext !== undefined && S.adm && S.adm.post) {
    S.adm.post.text = e.target.value;
    const n = $('adm-zlen');
    if (n) n.textContent = `${e.target.value.length}/2200`;
    return;
  }
  if (e.target.dataset && e.target.dataset.zat !== undefined && S.adm && S.adm.post) { S.adm.post.at = e.target.value; return; }
  if (e.target.dataset && e.target.dataset.vol !== undefined) { setVolume(Number(e.target.value) / 100); return; }
  if (e.target.dataset && e.target.dataset.voiceVol !== undefined) { setVoiceVolume(Number(e.target.value) / 100); return; }
  if (e.target.dataset && e.target.dataset.peerVol !== undefined) { setPeerVolume(e.target.dataset.peerVol, Number(e.target.value) / 100); return; }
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
  if (S.screen === 'game' && s && s.kind === 'online' && s.deadlines) renderStatus(SHOW.shown || s.view());
}, 1000);

// ================================================================== WALKTHROUGH

// A guided tour on a scripted Practice board: coach marks point at the real screens (see
// ui/tutorial.js for the steps). It never saves, never touches a saved game, and never
// changes how a real game plays.

const TOUR = { on: false, i: 0, data: null, timers: [], watch: 0, seq: null, tried: false, said: 0 };

// A step's "try it" part (the player does it for real on the practice board), if any.
const tryOf = (step) => step && step.try;
// What the card points at and where it sits: a try-it step points at where you do it.
const tourTarget = (step) => (tryOf(step) && tryOf(step).target) || step.target;
const tourPlace = (step) => (tryOf(step) && tryOf(step).place) || step.place;
// Short silent clips for the walkthrough and the win screen (assets/clips/), skipped when motion is turned down or data is saved.
const clipsOk = () => !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) && !(navigator.connection && navigator.connection.saveData);
const clipBase = () => (window.GD_UI ? window.GD_UI.replace(/ui\/?$/, 'clips/') : 'assets/clips/');
const clipHTML = (name, cls = '') => (clipsOk() ? `<video class="${cls}" src="${clipBase()}${name}.mp4" poster="${clipBase()}${name}.webp" autoplay muted loop playsinline preload="auto" disablepictureinpicture aria-hidden="true" oncanplay="this.classList.add('in')"></video>` : '');
const TOUR_KEY = 'gd.tour';

const tourButton = () => `<button class="btn primary big tour-cta" data-act="tour-start">${icon('dice')} Take the walkthrough</button>`;

// First time someone heads into a game (practice, the lobby, a room), offer the walkthrough
// first; "Skip" carries on to where they were going.
function tourFirst(next) {
  const k = store.get(TOUR_KEY);
  if (k === 'done' || k === 'skipped' || TOUR.on) { next(); return; }
  TOUR.after = next;
  tourOffer();
}

function tourOffer() {
  if (TOUR.on || document.getElementById('tour-offer')) return;
  const host = document.createElement('div');
  host.id = 'tour-offer';
  host.innerHTML = `<div class="sheet-bg" data-act="tour-later"></div>
    <div class="sheet s-tour">
      ${clipHTML('dice', 'tour-offer-clip')}
      <h2>${icon('dice')} First time playing?</h2>
      <p>Grid Down is simple once you've seen one turn. The walkthrough puts you on a practice board: you <b>throw the dice, drop a camp and end a turn yourself</b>, and it shows you collecting, building, trading and the Raiders. <b>About 2 minutes.</b> You can leave it any time.</p>
      <button class="btn primary big" data-act="tour-start">${icon('dice')} Show me how to play</button>
      <button class="btn ghost" data-act="tour-later">Skip, I know how to play</button>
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
  rulesStop();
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
  TOUR.tried = false;
  const step = TOUR_STEPS[i];
  const s = sess();
  if (!s || !s.tutorial) { endTour(); return; }
  stopPresent();
  const tr = tryOf(step);
  s.state = JSON.parse(JSON.stringify(TOUR.data.states[(tr && tr.state) || step.state]));
  s.viewer = TOUR_VIEWER;
  R = rulesOf(s.state);
  G.sheet = null;
  G.mode = null;
  G.lastSeq = null;
  G.skipFree = false;
  G.tradeTab = 'supply';
  G.rollThrown = false;
  if (G.roll && G.roll.hide) G.roll.hide();
  resetDrafts();
  G.flash = new Set(step.flash ? TOUR.data.flash : []);
  G.boardKey = '';
  if (step.sheet) G.sheet = { type: step.sheet };
  s.emit();
  renderTourCard(step, i);
  tourSay(step);
  clearInterval(TOUR.watch);
  TOUR.tried = false;
  TOUR.seq = s.state.seq;
  const host = document.getElementById('tour');
  if (host) host.classList.toggle('live', !!tr);
  if (tr) TOUR.watch = setInterval(() => tourWatch(i), 250);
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
  const tr = tryOf(step);
  const tryLine = tr ? `<p class="tour-try" id="tour-try">${icon('dice')} <span><b>Try it:</b> ${tr.say}</span></p>` : '';
  tourFilm(step);
  card.innerHTML = `<div class="tour-top"><span class="tour-count">${i + 1} / ${total}</span><div class="tour-bar"><i style="width:${Math.round(((i + 1) / total) * 100)}%"></i></div>${narrBtn('icon')}<button class="tour-skip" data-act="${finish ? 'tour-done' : 'tour-skip'}">${finish ? 'Close' : `Skip tour ${icon('x')}`}</button></div>
    <h3>${step.title}</h3>
    <p>${text}</p>
    ${tryLine}
    <div class="tour-nav">${finish
    ? `<button class="btn" data-act="tour-back">Back</button><button class="btn primary" data-act="tour-play">${icon('cpu')} Play practice</button>`
    : `${first ? '<span></span>' : '<button class="btn" data-act="tour-back">Back</button>'}<button class="btn ${tr ? '' : 'primary'}" data-act="tour-next" id="tour-next">${tr ? 'Skip this' : 'Next'}</button>`}</div>`;
}

// A video scene: the clips fill the screen (they're phone-shaped), one after another, looping.
const filmOf = (step) => (step && step.film && step.film.length ? step.film : null);
function tourFilm(step) {
  const host = $('tour');
  if (!host) return;
  const list = filmOf(step);
  host.classList.toggle('film', !!list);
  let el = $('tour-film');
  const key = list ? list.join(',') : '';
  if (el && el.dataset.key === key) return;
  if (el) el.remove();
  if (!list) return;
  el = document.createElement('div');
  el.id = 'tour-film';
  el.className = 'tour-film';
  el.dataset.key = key;
  const src = (name, ext) => `${clipBase()}${name}.${ext}`;
  if (clipsOk()) {
    el.innerHTML = `<video src="${src(list[0], 'mp4')}" poster="${src(list[0], 'webp')}" autoplay muted playsinline ${list.length === 1 ? 'loop' : ''} preload="auto" disablepictureinpicture aria-hidden="true"></video>`;
    const v = el.querySelector('video');
    v.muted = true;
    let k = 0;
    v.addEventListener('canplay', () => v.classList.add('in'));
    v.addEventListener('ended', () => { k = (k + 1) % list.length; v.src = src(list[k], 'mp4'); v.play().catch(() => {}); });
  } else {
    el.innerHTML = `<img class="in" src="${src(list[0], 'webp')}" alt="">`;
  }
  host.insertBefore(el, $('tour-card'));
}

// A try-it step: once the player's move lands (and the dice have finished), say well done and move on.
function tourWatch(i) {
  const s = sess();
  const step = TOUR_STEPS[i];
  if (!TOUR.on || TOUR.i !== i || !s || !tryOf(step)) { clearInterval(TOUR.watch); return; }
  if (TOUR.tried || s.state.seq === TOUR.seq || SHOW.busy) return;
  TOUR.tried = true;
  clearInterval(TOUR.watch);
  const tr = tryOf(step);
  const last = (s.state.log || []).slice(-1)[0];
  const said = tr.ok ? tr.ok(s.state) : `Nice! ${last && last.text ? esc(last.text) : ''}`;
  const line = $('tour-try');
  if (line) { line.className = 'tour-try ok'; line.innerHTML = `${icon('check')} <span>${said}</span>`; }
  const next = $('tour-next');
  if (next) { next.textContent = 'Next'; next.classList.add('primary'); }
  const host = document.getElementById('tour');
  if (host) host.classList.remove('live');
  sfx.bonus && sfx.bonus(1);
  // the narrator says it too; the walkthrough moves on once he's finished
  const go = (ms) => TOUR.timers.push(setTimeout(() => { if (TOUR.on && TOUR.i === i) tourGo(i + 1); }, Math.max(2600, ms + 700)));
  if (!narratorOn()) { go(0); return; }
  TOUR.said++;
  speak('walk', walkOkName(step)).then((ms) => go(ms || 0));
}

// Where the card goes: on whichever side of the highlighted part has room for it, so the
// glow is never under the card. When neither side has room (the board fills most of a phone),
// the game makes room: it squeezes into the rest of the screen and the highlight follows.
function tourLayout() {
  if (!TOUR.on) return;
  const step = TOUR_STEPS[TOUR.i];
  const spot = $('tour-spot');
  const card = $('tour-card');
  if (!step || !spot || !card) return;
  const body = document.body.style;
  const reserve = (top, bottom) => {
    body.setProperty('--tour-top', `${top}px`);
    body.setProperty('--tour-bot', `${bottom}px`);
  };
  const H = window.innerHeight;
  const gap = 12;
  const tsel = tourTarget(step);
  const target = tsel ? document.querySelector(tsel) : null;
  const find = () => {
    const r = target ? target.getBoundingClientRect() : null;
    return r && r.width > 0 && r.height > 0 ? r : null;
  };
  // parts of the game screen the step isn't about, tucked away when it needs the room
  const extras = ['g-status', 'g-ticker', 'g-hand', 'g-actions'].map((id) => $(id)).filter((el) => el && !(target && (el.contains(target) || target.contains(el))));
  const tuck = () => extras.forEach((el) => el.classList.add('tour-tuck'));
  reserve(0, 0);
  document.querySelectorAll('.tour-tuck').forEach((el) => el.classList.remove('tour-tuck'));
  if (filmOf(step)) {
    spot.classList.add('none');
    card.className = 'tour-card film';
    const block = document.querySelector('#tour .tour-block');
    if (block) block.style.clipPath = '';
    return;
  }
  let r = find();
  if (!r) {
    spot.classList.add('none');
    card.className = 'tour-card center';
    const block = document.querySelector('#tour .tour-block');
    if (block) block.style.clipPath = '';
    return;
  }
  const want = tourPlace(step);
  card.className = `tour-card ${want === 'top' ? 'at-top' : 'at-bottom'}`;
  const need = card.offsetHeight + gap * 2;
  const room = { top: r.top, bottom: H - r.bottom };
  let place = want === 'top' ? 'top' : 'bottom';
  if (room[place] < need) {
    const other = place === 'top' ? 'bottom' : 'top';
    if (room[other] >= need) place = other;
    else {
      // no room either side: the game moves over for the card
      if (place === 'top') reserve(need, 0); else reserve(0, need);
      tuck();
      r = find() || r;
    }
  }
  card.className = `tour-card ${place === 'top' ? 'at-top' : 'at-bottom'}`;
  // the highlight, kept clear of the card
  const cardR = card.getBoundingClientRect();
  const pad = 6;
  let top = Math.max(2, r.top - pad);
  let bottom = Math.min(H - 2, r.bottom + pad);
  if (place === 'top') top = Math.max(top, cardR.bottom + 4);
  else bottom = Math.min(bottom, cardR.top - 4);
  const left = Math.max(2, r.left - pad);
  spot.classList.remove('none');
  spot.style.left = `${left}px`;
  spot.style.top = `${top}px`;
  spot.style.width = `${Math.min(window.innerWidth - left - 2, r.width + pad * 2)}px`;
  spot.style.height = `${Math.max(24, bottom - top)}px`;
  // a try-it step lets taps through to the lit-up part only
  const block = document.querySelector('#tour .tour-block');
  if (block) {
    const w = Math.min(window.innerWidth - left - 2, r.width + pad * 2);
    const h = Math.max(24, bottom - top);
    block.style.clipPath = tryOf(step) && !TOUR.tried
      ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${left + w}px ${top}px, ${left + w}px ${top + h}px, ${left}px ${top + h}px, ${left}px ${top}px)`
      : '';
  }
}

// The narrator reads each step out loud (sound on). A newer step cuts off the last line.
function tourSay(step) {
  const n = ++TOUR.said;
  stopSpeech();
  if (!narratorOn()) return;
  // fetch this step's line and the next one's, not the whole walkthrough at once (phone data)
  const next = TOUR_STEPS[TOUR_STEPS.indexOf(step) + 1];
  preload([step, next].filter(Boolean).flatMap((st) => [['walk', walkName(st, TOUR.data)], ...(st.try ? [['walk', walkOkName(st)]] : [])]));
  speak('walk', walkName(step, TOUR.data)).then((ms) => {
    if (!TOUR.on || TOUR.said !== n) { stopSpeech(); return; }
    if (!ms && audio().sfx) document.addEventListener('pointerdown', () => setTimeout(() => { if (TOUR.on && TOUR.said === n) tourSay(step); }, 150), { once: true });
  });
}

function endTour(then = null) {
  if (!TOUR.on) return;
  TOUR.on = false;
  TOUR.said++;
  stopSpeech();
  document.body.classList.remove('tour-on');
  document.body.style.removeProperty('--tour-top');
  document.body.style.removeProperty('--tour-bot');
  document.querySelectorAll('.tour-tuck').forEach((el) => el.classList.remove('tour-tuck'));
  TOUR.timers.forEach(clearTimeout);
  TOUR.timers = [];
  clearInterval(TOUR.watch);
  const host = document.getElementById('tour');
  if (host) host.remove();
  exitToHome();
  const next = TOUR.after; // where they were headed before the walkthrough
  TOUR.after = null;
  if (then === 'practice') {
    S.panel = 'practice';
    renderHomePanel();
  } else if (next) next();
}

window.addEventListener('resize', () => { if (TOUR.on) tourLayout(); });

// The walkthrough's pictures are taken by scripts/tour-shots.js, which drives the game from
// outside. Nothing else uses this, and it's only there with ?shots in the address.
if (params.has('shots')) window.__gd = { B3, S, TOUR, SHOW, sess, paint, tourGo, openSheet, renderHome, startLocal, LocalGame, get G() { return G; } };

// ================================================================== start

// Support the game (Stripe donation page) and the studio link.
const DONATE_URL = 'https://donate.stripe.com/bJefZi9Po4MW6cr9Nb8EM0g';
const STUDIO_URL = 'https://lumenlabsatl.com';
const supportBtn = (cls = '') => `<a class="btn support ${cls}" href="${DONATE_URL}" target="_blank" rel="noopener noreferrer" data-donate>${icon('heart')} Support the game</a>`;
// Under the Support button: what giving gets you (thanks instead, once you're a supporter).
const supportPerk = () => `<p class="support-perk">${isSupporter()
  ? `You're a supporter <span class="sup-inline">${icon('heart')}</span> Thank you!`
  : `Give any amount and get a <span class="nw">gold heart <span class="sup-inline">${icon('heart')}</span></span> by your name, plus the app first.`}</p>`;

// Back from the Stripe page with ?thanks=1: say thanks once, then tidy the address bar.
function thanksToast() {
  if (new URLSearchParams(location.search).get('thanks') !== '1') return;
  try {
    const u = new URL(location.href); u.searchParams.delete('thanks');
    history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
  } catch { /* ignore */ }
  setTimeout(() => toast(isSupporter() ? 'Thank you for supporting Grid Down!' : 'Thank you for supporting Grid Down! Your gold heart and the app unlock once we match your gift to your profile.', 'big'), 500);
}

function boot() {
  sheetDrag();
  renderHome();
  // First visit (invite links too): the opening cutscene. ?intro=0 skips it for dev.
  const intro = shouldAutoPlay() ? playIntro() : null;
  // Profiles show once the game server says it keeps them.
  if (ONLINE_OK) profileStatus().then((st) => {
    S.pro = !!st.ok;
    S.google = (st.ok && st.google) || null;
    if (S.screen === 'home' && !S.panel) renderHome();
    // a lobby link on a server without profiles: nobody signs in, so straight in
    if (!S.pro && LOBBY_LINK) Promise.resolve(intro).then(goLobbyLink);
    // signed in already: check the profile is still good (and whether it's the admin's)
    if (S.pro && account()) {
      const was = isAdmin();
      const wasSup = isSupporter();
      myProfile().then((r) => {
        if (r.blocked) toast('This profile has been blocked', 'error');
        // came from a lobby link: into the lobby once the intro (if any) is done
        if (r.ok && LOBBY_LINK) Promise.resolve(intro).then(goLobbyLink);
        if (r.ok && isSupporter() && !wasSup) { supporterNews(); return; }
        if ((r.signedOut || isAdmin() !== was) && S.screen === 'home' && !S.panel) renderHome();
        installOn();
      });
    }
  });
  installOn();
  // a first visit gets the walkthrough offer once on the home screen (and again before their first game);
  // invite and lobby links skip it (the room, or the lobby's guide, comes first)
  const firstOffer = () => { if (!store.get(TOUR_KEY) && !INVITE && !CAME_FOR_LOBBY && S.screen === 'home' && !walled()) { store.set(TOUR_KEY, 'offered'); tourOffer(); } };
  if (intro) intro.then(() => { thanksToast(); setTimeout(firstOffer, 400); });
  else { thanksToast(); setTimeout(firstOffer, 600); }
  // Start fetching the 3D city now, so it's there by the time a game starts.
  if (want3D()) setTimeout(() => ensure3D(), 250);
  if (ONLINE_OK && INVITE && store.get('gd.room') === INVITE && store.get('gd.name')) {
    // Refreshed the page mid-game: take the seat back.
    goOnline('join', INVITE);
  }
}

boot();
