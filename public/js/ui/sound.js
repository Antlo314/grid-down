// Tiny synthesized sounds (no audio files). Muted state is remembered.

let ctx = null;
let muted = false;
try { muted = localStorage.getItem('gd.mute') === '1'; } catch { /* private mode */ }

export const isMuted = () => muted;
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('gd.mute', muted ? '1' : '0'); } catch { /* ignore */ }
}

// Browsers only allow sound after a tap; call this from any tap handler.
export function unlock() {
  if (muted) return;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}

function tone(freq, dur, { type = 'sine', gain = 0.08, at = 0, slide = 0 } = {}) {
  if (muted || !ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, { gain = 0.05, at = 0, freq = 1800 } = {}) {
  if (muted || !ctx) return;
  const t = ctx.currentTime + at;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(ctx.destination);
  src.start(t);
}

export const sfx = {
  dice() { for (let k = 0; k < 5; k++) noise(0.05, { at: k * 0.07, gain: 0.07, freq: 1400 + k * 260 }); },
  build() { tone(220, 0.09, { type: 'square', gain: 0.04 }); tone(330, 0.12, { type: 'square', gain: 0.035, at: 0.08 }); },
  light() { tone(523, 0.18, { gain: 0.05 }); tone(784, 0.3, { gain: 0.05, at: 0.12 }); tone(1046, 0.4, { gain: 0.04, at: 0.24 }); },
  gain() { tone(880, 0.08, { gain: 0.035 }); tone(1175, 0.1, { gain: 0.03, at: 0.06 }); },
  turn() { tone(660, 0.12, { type: 'triangle', gain: 0.07 }); tone(990, 0.2, { type: 'triangle', gain: 0.06, at: 0.11 }); },
  raid() { tone(420, 0.5, { type: 'sawtooth', gain: 0.035, slide: 380 }); tone(800, 0.5, { type: 'sawtooth', gain: 0.03, at: 0.5, slide: -380 }); },
  steal() { noise(0.12, { gain: 0.05, freq: 600 }); tone(180, 0.15, { type: 'square', gain: 0.03 }); },
  tap() { tone(1200, 0.03, { gain: 0.02 }); },
  // cards: dealt out, flipped over, a deck shuffled
  deal() { for (let k = 0; k < 3; k++) noise(0.04, { at: k * 0.07, gain: 0.035, freq: 3200 }); },
  flip() { noise(0.07, { gain: 0.05, freq: 2600 }); tone(520, 0.06, { type: 'triangle', gain: 0.025, at: 0.03 }); },
  place() { noise(0.035, { gain: 0.04, freq: 900 }); tone(150, 0.05, { type: 'triangle', gain: 0.03 }); },
  shuffle() { for (let k = 0; k < 10; k++) noise(0.03, { at: k * 0.034, gain: 0.03, freq: 2300 + (k % 3) * 500 }); },
  error() { tone(160, 0.16, { type: 'square', gain: 0.04 }); },
  trade() { tone(740, 0.08, { gain: 0.05 }); tone(587, 0.12, { gain: 0.05, at: 0.08 }); },
  // the opening die: rattling in your hand, then clacking off the table
  rattle() { noise(0.035, { gain: 0.06, freq: 2400 + Math.random() * 1600 }); noise(0.03, { gain: 0.045, freq: 3200, at: 0.03 + Math.random() * 0.03 }); },
  clack(s = 0.5) { noise(0.03 + s * 0.03, { gain: 0.025 + s * 0.09, freq: 1800 + Math.random() * 1800 }); tone(900 + Math.random() * 500, 0.025, { type: 'square', gain: 0.008 + s * 0.02 }); },
  win() { [523, 659, 784, 1046, 1318].forEach((n, k) => tone(n, 0.35, { type: 'triangle', gain: 0.06, at: k * 0.12 })); },
};
