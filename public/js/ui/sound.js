// GridDown audio manager.
//  - SFX + music are small mp3 files in assets/audio/ (decoded once, played with Web Audio).
//  - Nothing makes noise until the first tap/click/key (browser autoplay rules).
//  - Music crossfades between the menu theme and the in-game ambient loop.
//  - "Sound effects" and "Music" toggles + a volume level are saved in localStorage.
//  - If a file is missing or can't decode, the old tiny synthesized beeps are used instead.

const BASE = 'assets/audio/';
const SFX_FILES = {
  dice: 'dice_roll', gain: 'resource_gain', route: 'build_route', camp: 'build_camp', stronghold: 'build_stronghold',
  draw: 'draw_card', card: 'play_card', raid: 'raiders_alarm', steal: 'steal', trade: 'trade_accepted',
  declined: 'trade_declined', turn: 'your_turn', endTurn: 'end_turn', click: 'button_click', win: 'victory', lose: 'defeat',
  shuffle: 'card_shuffle', deal: 'card_deal', place: 'tile_place',
};
const MUSIC_FILES = { menu: 'menu_theme', game: 'ambient_loop' };
const SFX_LEVEL = { click: 0.55, gain: 0.9, dice: 1, raid: 0.9, win: 0.95, lose: 0.95, place: 0.6, deal: 0.8 };
const MUSIC_LEVEL = 0.7;
const FADE = 1.8; // seconds, music crossfade

// ---- saved settings ------------------------------------------------------
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const legacyMute = get('gd.mute') === '1'; // from the old single Sound toggle
let sfxOn = get('gd.sfx') === null ? !legacyMute : get('gd.sfx') === '1';
let musicOn = get('gd.music') === null ? !legacyMute : get('gd.music') === '1';
let vol = (() => { const n = parseFloat(get('gd.vol')); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.8; })();

export const audio = () => ({ sfx: sfxOn, music: musicOn, vol });
export const isMuted = () => !sfxOn && !musicOn;
export function setMuted(m) { setSfxOn(!m); setMusicOn(!m); }
export function setSfxOn(on) { sfxOn = !!on; put('gd.sfx', sfxOn ? '1' : '0'); if (sfxOn) { unlock(); preloadSfx(); } }
export function setMusicOn(on) { musicOn = !!on; put('gd.music', musicOn ? '1' : '0'); if (musicOn) unlock(); syncMusic(); }
export function setVolume(v) {
  vol = Math.min(1, Math.max(0, Number(v) || 0));
  put('gd.vol', String(vol));
  if (master) master.gain.setTargetAtTime(vol * vol, ctx.currentTime, 0.03);
}

// ---- engine ----------------------------------------------------------------
let ctx = null; let master = null; let sfxBus = null; let musicBus = null;
const buffers = {}; const loading = {}; const failed = {};
let want = null;          // music track the screen wants ('menu' | 'game' | null)
let cur = null;           // { name, src, gain } currently audible track

function build() {
  if (ctx) return true;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = vol * vol; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_LEVEL; musicBus.connect(master);
    return true;
  } catch { ctx = null; return false; }
}

// Browsers only allow sound after a tap; this is called from tap handlers (and the first-gesture hooks below).
export function unlock() {
  if (!build()) return;
  if (ctx.state !== 'running') { try { ctx.resume(); } catch { /* ignore */ } }
  if (sfxOn) preloadSfx();
  syncMusic();
}

function load(kind, name) {
  const key = `${kind}/${name}`;
  if (buffers[key]) return Promise.resolve(buffers[key]);
  if (loading[key]) return loading[key];
  loading[key] = fetch(`${BASE}${key}.mp3`)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then((ab) => new Promise((ok, no) => ctx.decodeAudioData(ab, ok, no)))
    .then((b) => { buffers[key] = b; return b; })
    .catch(() => { failed[key] = true; return null; });
  return loading[key];
}
function preloadSfx() { if (ctx) Object.values(SFX_FILES).forEach((f) => load('sfx', f)); }

const lastAt = {};
function playSfx(name, level = 1) {
  if (!sfxOn) return;
  if (!build()) return;
  const t = ctx.currentTime;
  if (t - (lastAt[name] || -1) < 0.04) return; // never stack the same sound within 40 ms
  lastAt[name] = t;
  const file = SFX_FILES[name];
  const buf = buffers[`sfx/${file}`];
  if (buf && ctx.state === 'running') {
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = (SFX_LEVEL[name] || 1) * level;
    src.connect(g).connect(sfxBus); src.start();
  } else if (failed[`sfx/${file}`] && SYNTH[name]) {
    SYNTH[name](level);
  } else if (!buf) {
    load('sfx', file); // not decoded yet: skip this one, it will be ready next time
  }
}

// ---- music --------------------------------------------------------------------
export function setMusic(track) { want = track || null; syncMusic(); }

function syncMusic() {
  if (!ctx || ctx.state === 'closed') return;
  const name = musicOn ? want : null;
  if ((cur && cur.name) === name) return;
  if (!name) { fadeOut(cur, 0.5); cur = null; return; }
  load('music', MUSIC_FILES[name]).then((buf) => {
    if (!buf || !ctx) return;
    if ((musicOn ? want : null) !== name || (cur && cur.name === name)) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + FADE);
    src.connect(g).connect(musicBus); src.start();
    fadeOut(cur, FADE);
    cur = { name, src, gain: g };
  });
}
function fadeOut(tr, secs) {
  if (!tr || !ctx) return;
  const t = ctx.currentTime;
  tr.gain.gain.cancelScheduledValues(t); tr.gain.gain.setValueAtTime(tr.gain.gain.value, t);
  tr.gain.gain.linearRampToValueAtTime(0, t + secs);
  try { tr.src.stop(t + secs + 0.05); } catch { /* already stopped */ }
}

// Lower the music for a moment (used under the win/lose sting).
// Voice chat uses the same levels as Out Da Hood: almost full while the room
// is in voice, and a deeper dip only while somebody is actually talking.
let voiceBed = 'off'; // 'off' | 'room' | 'talk'
const musicScale = () => (voiceBed === 'talk' ? 0.25 : voiceBed === 'room' ? 0.8 : 1);
const musicLevel = () => MUSIC_LEVEL * musicScale();
export function duck(secs = 4) {
  if (!ctx || !musicBus) return;
  const t = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(musicBus.gain.value, t);
  musicBus.gain.linearRampToValueAtTime(MUSIC_LEVEL * 0.2, t + 0.3);
  musicBus.gain.setValueAtTime(MUSIC_LEVEL * 0.2, t + secs);
  musicBus.gain.linearRampToValueAtTime(musicLevel(), t + secs + 2);
}

function applyMusicBed() {
  if (!ctx || !musicBus) return;
  const t = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(t);
  musicBus.gain.setValueAtTime(musicBus.gain.value, t);
  musicBus.gain.linearRampToValueAtTime(musicLevel(), t + 0.28);
}

// 'off' leaves the music alone, 'room' is the quiet bed under an open mic,
// 'talk' dips further for the current speaker. Sound effects are not on this bus.
export function setVoiceBed(mode) {
  const next = mode === 'talk' || mode === 'room' ? mode : 'off';
  if (next === voiceBed) return;
  voiceBed = next;
  applyMusicBed();
}

export function holdDuck(on) { setVoiceBed(on ? 'talk' : 'off'); }

// ---- first-gesture + tab visibility hooks ------------------------------------------------
if (typeof document !== 'undefined') {
  const first = () => {
    unlock();
    if (ctx && ctx.state === 'running') ['pointerdown', 'touchend', 'keydown', 'click'].forEach((e) => document.removeEventListener(e, first, true));
  };
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach((e) => document.addEventListener(e, first, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {}); else if (sfxOn || musicOn) ctx.resume().catch(() => {});
  });
}

// ---- public SFX calls. Argument = loudness 0..1 (other players' actions are played quieter) ----
const call = (name) => (level) => playSfx(name, level);
export const sfx = {
  dice: call('dice'), gain: call('gain'), route: call('route'), camp: call('camp'), stronghold: call('stronghold'),
  draw: call('draw'), card: call('card'), raid: call('raid'), steal: call('steal'), trade: call('trade'),
  declined: call('declined'), turn: call('turn'), endTurn: call('endTurn'), click: call('click'), win: call('win'), lose: call('lose'),
  shuffle: call('shuffle'), deal: call('deal'), place: call('place'),
  flip: (level) => playSfx('draw', level),
  // the opening die: rattling in your hand, then clacking off the table (synthesized, no file needed)
  rattle: () => { if (!sfxOn || !ctx) return; noise(0.035, { gain: 0.06, freq: 2400 + Math.random() * 1600 }); noise(0.03, { gain: 0.045, freq: 3200, at: 0.03 + Math.random() * 0.03 }); },
  clack: (s = 0.5) => { if (!sfxOn || !ctx) return; noise(0.03 + s * 0.03, { gain: 0.025 + s * 0.09, freq: 1800 + Math.random() * 1800 }); tone(900 + Math.random() * 500, 0.025, { type: 'square', gain: 0.008 + s * 0.02 }); },
  // the intro's blackout: a low thump and a crackle of static under the defeat sting (no file needed)
  blackout: () => {
    if (!sfxOn || !build()) return;
    tone(64, 1.1, { type: 'sawtooth', gain: 0.2, slide: -24 }); tone(42, 1.5, { type: 'sine', gain: 0.32 });
    noise(0.8, { gain: 0.16, freq: 260 }); noise(0.14, { gain: 0.22, freq: 5200 });
    playSfx('lose', 0.85);
  },
  // older names still used around the code
  build: call('camp'), light: call('stronghold'), tap: call('click'), error: call('declined'),
};

// ---- fallback: the original tiny synthesized beeps (used only if a file can't load) ----------
function tone(freq, dur, { type = 'sine', gain = 0.08, at = 0, slide = 0 } = {}, lv = 1) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * lv, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, { gain = 0.05, freq = 2000, at = 0 } = {}) {
  if (!ctx || !sfxBus) return;
  const t = ctx.currentTime + at;
  const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(sfxBus); src.start(t);
}
const SYNTH = {
  dice: (l) => { for (let k = 0; k < 5; k++) tone(300 + k * 90, 0.05, { type: 'square', gain: 0.03, at: k * 0.07 }, l); },
  gain: (l) => { tone(880, 0.08, { gain: 0.035 }, l); tone(1175, 0.1, { gain: 0.03, at: 0.06 }, l); },
  route: (l) => tone(220, 0.09, { type: 'square', gain: 0.04 }, l),
  camp: (l) => { tone(220, 0.09, { type: 'square', gain: 0.04 }, l); tone(330, 0.12, { type: 'square', gain: 0.035, at: 0.08 }, l); },
  stronghold: (l) => { tone(523, 0.18, { gain: 0.05 }, l); tone(784, 0.3, { gain: 0.05, at: 0.12 }, l); },
  draw: (l) => tone(900, 0.06, { gain: 0.03 }, l),
  card: (l) => tone(600, 0.08, { type: 'triangle', gain: 0.04 }, l),
  raid: (l) => { tone(420, 0.5, { type: 'sawtooth', gain: 0.035, slide: 380 }, l); tone(800, 0.5, { type: 'sawtooth', gain: 0.03, at: 0.5, slide: -380 }, l); },
  steal: (l) => tone(180, 0.15, { type: 'square', gain: 0.03 }, l),
  trade: (l) => { tone(740, 0.08, { gain: 0.05 }, l); tone(587, 0.12, { gain: 0.05, at: 0.08 }, l); },
  declined: (l) => tone(160, 0.16, { type: 'square', gain: 0.04 }, l),
  turn: (l) => { tone(660, 0.12, { type: 'triangle', gain: 0.07 }, l); tone(990, 0.2, { type: 'triangle', gain: 0.06, at: 0.11 }, l); },
  endTurn: (l) => tone(400, 0.1, { gain: 0.04, slide: -150 }, l),
  click: (l) => tone(1200, 0.03, { gain: 0.02 }, l),
  win: (l) => { [523, 659, 784, 1046, 1318].forEach((n, k) => tone(n, 0.35, { type: 'triangle', gain: 0.06, at: k * 0.12 }, l)); },
  shuffle: (l) => { for (let k = 0; k < 8; k++) tone(1800 + (k % 3) * 300, 0.03, { type: 'square', gain: 0.012, at: k * 0.04 }, l); },
  deal: (l) => { for (let k = 0; k < 3; k++) tone(1500, 0.04, { type: 'square', gain: 0.015, at: k * 0.1 }, l); },
  place: (l) => tone(150, 0.05, { type: 'triangle', gain: 0.03 }, l),
  lose: (l) => { [392, 330, 262, 196].forEach((n, k) => tone(n, 0.4, { type: 'triangle', gain: 0.05, at: k * 0.18 }, l)); },
};
