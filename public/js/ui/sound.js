// GridDown audio manager.
//  - SFX + music are small mp3 files in assets/audio/ (decoded once, played with Web Audio).
//  - Nothing makes noise until the first tap/click/key (browser autoplay rules).
//  - Music crossfades between the menu theme and the in-game ambient loop.
//  - "Sound effects" and "Music" toggles + a volume level are saved in localStorage.
//  - If a file is missing or can't decode, the old tiny synthesized beeps are used instead.
//  - Cues are one-shot music (intro score, raid sting, victory, defeat) that dip the loop under them.
//  - Speech (intro narration, idle hints) plays on its own bus and dips the music while it talks.

const BASE = 'assets/audio/';
const SFX_FILES = {
  dice: 'dice_roll', gain: 'resource_gain', route: 'build_route', camp: 'build_camp', stronghold: 'build_stronghold',
  draw: 'draw_card', card: 'play_card', raid: 'raiders_alarm', steal: 'steal', trade: 'trade_accepted',
  declined: 'trade_declined', turn: 'your_turn', endTurn: 'end_turn', click: 'button_click', win: 'victory', lose: 'defeat',
  shuffle: 'card_shuffle', deal: 'card_deal', place: 'tile_place',
  flipTile: 'tile_flip', cityReady: 'city_ready', raidersMove: 'raiders_move', bonus: 'bonus', whoosh: 'whoosh',
  nightFall: 'night_fall', dawn: 'dawn', glass: 'glass_break', sparks: 'sparks', radioTip: 'radio_tip', cutoff: 'cutoff', nightCard: 'night_card',
};
const MUSIC_FILES = { menu: 'menu_theme', game: 'ambient_loop' };
const CUE_FILES = { intro: 'intro_score', raid: 'raid_sting', win: 'victory', lose: 'defeat' };
const GAME_BED = { file: 'wind_loop', level: 0.32 }; // wind under the in-game loop
const SFX_LEVEL = { click: 0.5, gain: 0.85, dice: 1, raid: 0.8, win: 0.9, lose: 0.9, place: 0.7, deal: 0.8, flipTile: 0.6, whoosh: 0.5, cityReady: 0.85, raidersMove: 0.8, bonus: 0.85 };
const SPEECH_LEVEL = 1.1;
const SPEECH_DIP = 0.4; // music level while someone is speaking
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
export function setSfxOn(on) { sfxOn = !!on; put('gd.sfx', sfxOn ? '1' : '0'); if (sfxOn) { unlock(); preloadSfx(); } else stopLoops(0.3); }
export function setMusicOn(on) { musicOn = !!on; put('gd.music', musicOn ? '1' : '0'); if (musicOn) unlock(); syncMusic(); }
export function setVolume(v) {
  vol = Math.min(1, Math.max(0, Number(v) || 0));
  put('gd.vol', String(vol));
  if (master) master.gain.setTargetAtTime(vol * vol, ctx.currentTime, 0.03);
}

// ---- engine ----------------------------------------------------------------
let ctx = null; let master = null; let sfxBus = null; let musicBus = null; let speechBus = null;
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
    speechBus = ctx.createGain(); speechBus.gain.value = SPEECH_LEVEL; speechBus.connect(master);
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
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(trackLevel(), t + FADE);
    src.connect(g).connect(musicBus); src.start();
    fadeOut(cur, FADE);
    const tr = { name, src, gain: g, extra: [] };
    cur = tr;
    if (name === 'game') {
      load('music', GAME_BED.file).then((b) => {
        if (!b || cur !== tr) return;
        const s2 = ctx.createBufferSource(); s2.buffer = b; s2.loop = true;
        const g2 = ctx.createGain(); g2.gain.value = GAME_BED.level;
        s2.connect(g2).connect(g); s2.start();
        tr.extra.push(s2);
      });
    }
  });
}
function fadeOut(tr, secs) {
  if (!tr || !ctx) return;
  const t = ctx.currentTime;
  tr.gain.gain.cancelScheduledValues(t); tr.gain.gain.setValueAtTime(tr.gain.gain.value, t);
  tr.gain.gain.linearRampToValueAtTime(0, t + secs);
  [tr.src, ...(tr.extra || [])].forEach((s) => { try { s.stop(t + secs + 0.05); } catch { /* already stopped */ } });
}

// ---- cues: one-shot music over (or instead of) the loop -------------------------------------
// dip 0 silences the loop while the cue plays (intro, win, lose); 0.25 keeps it underneath (raid).
let cue = null;
const trackLevel = () => (cue ? cue.dip : 1);
function setTrackLevel(secs) {
  if (!cur || !ctx) return;
  const t = ctx.currentTime;
  cur.gain.gain.cancelScheduledValues(t); cur.gain.gain.setValueAtTime(cur.gain.gain.value, t);
  cur.gain.gain.linearRampToValueAtTime(trackLevel(), t + secs);
}
export function playCue(name, { dip = 0, level = 1 } = {}) {
  if (!musicOn || !build()) return;
  const file = CUE_FILES[name];
  if (!file) return;
  load('music', file).then((buf) => {
    if (!buf || !ctx || !musicOn || ctx.state === 'closed') return; // a cue started on the unlocking tap plays as soon as sound resumes
    if (cue) { const old = cue; cue = null; fadeOut(old, 0.4); }
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.05);
    src.connect(g).connect(musicBus); src.start();
    const me = { name, src, gain: g, dip };
    cue = me;
    setTrackLevel(0.4);
    src.onended = () => { if (cue === me) { cue = null; setTrackLevel(2.5); } };
  });
}
export function stopCue(secs = 0.8) {
  if (!cue) return;
  const old = cue; cue = null;
  fadeOut(old, secs);
  setTrackLevel(secs + 1);
}

// ---- looping beds on the sound-effects bus (Night Shift's night, heartbeat, generator hum) ----
// setLoop(kind, name, level): fades that loop to the level (0 stops it). Safe to call every repaint.
const loops = {};
export function setLoop(kind, name, level = 0, secs = 1.5) {
  const key = `${kind}/${name}`;
  const lp = loops[key];
  const want = sfxOn ? Math.max(0, level) : 0;
  if (!want) {
    if (!lp) return;
    delete loops[key];
    if (lp.pending) return;
    const t = ctx.currentTime;
    lp.gain.gain.cancelScheduledValues(t); lp.gain.gain.setValueAtTime(lp.gain.gain.value, t);
    lp.gain.gain.linearRampToValueAtTime(0, t + secs);
    try { lp.src.stop(t + secs + 0.05); } catch { /* done */ }
    return;
  }
  if (!build()) return;
  if (lp) {
    if (Math.abs(lp.level - want) > 0.01) {
      lp.level = want;
      const t = ctx.currentTime;
      lp.gain.gain.cancelScheduledValues(t); lp.gain.gain.setValueAtTime(lp.gain.gain.value, t);
      lp.gain.gain.linearRampToValueAtTime(want, t + secs);
    }
    return;
  }
  const me = { level: want, src: null, gain: null, pending: true };
  loops[key] = me;
  load(kind, name).then((buf) => {
    if (loops[key] !== me || !buf || !ctx) { if (loops[key] === me) delete loops[key]; return; }
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(me.level, t + secs);
    src.connect(g).connect(sfxBus); src.start();
    me.src = src; me.gain = g; me.pending = false;
  });
}
export function stopLoops(secs = 1) {
  for (const key of Object.keys(loops)) {
    const lp = loops[key];
    if (lp.pending) { delete loops[key]; continue; }
    const [kind, name] = key.split('/');
    setLoop(kind, name, 0, secs);
  }
}

// ---- speech: intro narration and idle hints -------------------------------------------------
let speech = null;
export function speak(kind, name) {
  if (!sfxOn || !build()) return Promise.resolve(0);
  return load(kind, name).then((buf) => {
    if (!buf || !ctx || ctx.state !== 'running' || !sfxOn) return 0;
    stopSpeech();
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.connect(speechBus); src.start();
    const me = { src };
    speech = me;
    applyMusicBed();
    src.onended = () => { if (speech === me) { speech = null; applyMusicBed(); } };
    return buf.duration * 1000;
  });
}
export function stopSpeech() {
  if (!speech) return;
  try { speech.src.stop(); } catch { /* done */ }
  speech = null;
  applyMusicBed();
}

// One-off clips from another folder (the intro's scene sounds). Returns a stop() handle.
export function playClip(kind, name, level = 1) {
  if (!sfxOn || !build()) return null;
  const buf = buffers[`${kind}/${name}`];
  if (!buf) { load(kind, name); return null; }
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = level;
  src.connect(g).connect(sfxBus); src.start();
  return { stop: (secs = 0.4) => { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + secs); try { src.stop(t + secs + 0.05); } catch { /* done */ } } };
}
// Decode files ahead of time (creates the audio context, which stays paused until a tap).
export function preload(list) {
  if (!build()) return;
  list.forEach(([kind, name]) => load(kind, name));
}
export const clipMs = (kind, name) => { const b = buffers[`${kind}/${name}`]; return b ? b.duration * 1000 : 0; };

// Lower the music for a moment (used under the win/lose sting).
// Voice chat uses the same levels as Out Da Hood: almost full while the room
// is in voice, and a deeper dip only while somebody is actually talking.
let voiceBed = 'off'; // 'off' | 'room' | 'talk'
const musicScale = () => Math.min(voiceBed === 'talk' ? 0.25 : voiceBed === 'room' ? 0.8 : 1, speech ? SPEECH_DIP : 1);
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
  flipTile: call('flipTile'), cityReady: call('cityReady'), raidersMove: call('raidersMove'), bonus: call('bonus'), whoosh: call('whoosh'),
  nightFall: call('nightFall'), dawn: call('dawn'), glass: call('glass'), sparks: call('sparks'), radioTip: call('radioTip'), cutoff: call('cutoff'), nightCard: call('nightCard'),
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
  flipTile: (l) => tone(500, 0.06, { type: 'triangle', gain: 0.02 }, l),
  bonus: (l) => { tone(784, 0.2, { gain: 0.05 }, l); tone(1175, 0.3, { gain: 0.04, at: 0.1 }, l); },
  lose: (l) => { [392, 330, 262, 196].forEach((n, k) => tone(n, 0.4, { type: 'triangle', gain: 0.05, at: k * 0.18 }, l)); },
};
