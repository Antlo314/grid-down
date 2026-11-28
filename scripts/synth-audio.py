#!/usr/bin/env python3
"""GridDown audio pack: every sound is synthesized here from scratch (numpy/scipy).
No samples or third-party material are used. Output: mono SFX wav + stereo music wav,
which are then encoded to mp3 by build_audio.sh. Released CC0 (public domain)."""
import sys, numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
class Sig(np.ndarray):
    """ndarray whose + and - zero-pad the shorter operand (so layers of different length just add)."""
    def _pad(a, b):
        b = np.asarray(b)
        if b.ndim == 0 or len(a) == len(b): return np.asarray(a), b
        n = max(len(a), len(b)); A = np.zeros(n); B = np.zeros(n); A[:len(a)] = a; B[:len(b)] = b; return A, B
    def __add__(a, b): A, B = Sig._pad(a, b); return (A + B).view(Sig)
    __radd__ = __add__
    def __sub__(a, b): A, B = Sig._pad(a, b); return (A - B).view(Sig)
def _S(f):
    def g(*a, **k):
        r = f(*a, **k); return np.asarray(r).view(Sig) if np.ndim(r) == 1 else r
    return g
rng = np.random.default_rng(1337)
T = lambda d: np.arange(int(d * SR)) / SR

# ---------------------------------------------------------------- helpers
def noise(d): return rng.uniform(-1, 1, int(d * SR))
def sine(f, d, ph=0): return np.sin(2 * np.pi * f * T(d) + ph)
def sweep(f0, f1, d, exp=True):
    t = T(d)
    f = f0 * (f1 / f0) ** (t / d) if exp else f0 + (f1 - f0) * t / d
    return np.sin(2 * np.pi * np.cumsum(f) / SR)
def saw(f, d, detune=(0,), ):
    t = T(d); out = 0
    for c in detune:
        ff = f * 2 ** (c / 1200)
        out = out + 2 * ((t * ff + rng.random()) % 1) - 1
    return out / len(detune)
def square(f, d): return np.sign(np.sin(2 * np.pi * f * T(d)))
def tri(f, d): return 2 * np.abs(2 * ((T(d) * f) % 1) - 1) - 1
def adsr(n, a=0.005, d=0.05, s=0.6, r=0.1):
    a, d, r = int(a * SR), int(d * SR), int(r * SR)
    n = max(n, a + d + r + 1)
    e = np.concatenate([np.linspace(0, 1, a, endpoint=False), np.linspace(1, s, d, endpoint=False),
                        np.full(n - a - d - r, s), np.linspace(s, 0, r)])
    return e[:n]
def expdec(d, tau): return np.exp(-T(d) / tau)
def lp(x, fc, o=2): return signal.sosfilt(signal.butter(o, fc, 'low', fs=SR, output='sos'), x)
def hp(x, fc, o=2): return signal.sosfilt(signal.butter(o, fc, 'high', fs=SR, output='sos'), x)
def bp(x, f0, f1, o=2): return signal.sosfilt(signal.butter(o, [f0, f1], 'band', fs=SR, output='sos'), x)
def sat(x, g=2.0): return np.tanh(x * g) / np.tanh(g)
def crush(x, bits=8, hold=1):
    q = 2 ** bits; x = np.round(x * q) / q
    return np.repeat(x[::hold], hold)[:len(x)] if hold > 1 else x
def place(buf, sig, at, gain=1.0, wrap=False):
    i = int(at * SR)
    if wrap:
        idx = (np.arange(len(sig)) + i) % len(buf); np.add.at(buf, idx, sig * gain); return buf
    if i >= len(buf): return buf
    n = min(len(sig), len(buf) - i); buf[i:i + n] += sig[:n] * gain; return buf
def reverb(x, rt=1.2, wet=0.3, damp=3500, circular=False, pre=0.012):
    n = int((rt * 1.3) * SR)
    t = np.arange(n) / SR
    ir = rng.uniform(-1, 1, n) * np.exp(-6.9 * t / rt)
    ir = lp(ir, damp, 1); ir[:int(pre * SR)] = 0; ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    if circular:
        N = len(x); irp = np.zeros(N); m = min(n, N); irp[:m] = ir[:m]
        y = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(irp), N)
        return x * (1 - wet * 0.5) + y * wet * 3
    y = signal.fftconvolve(x, ir)[:len(x)]
    return x * (1 - wet * 0.5) + y * wet * 3
def echo(x, dt, fb=0.4, n=4, tone=2500):
    out = x.copy(); cur = x
    for k in range(1, n + 1):
        cur = lp(np.roll(cur, int(dt * SR)), tone, 1) * fb
        out = out + cur
    return out
def fade(x, a=0.002, r=0.01):
    a, r = int(a * SR), int(r * SR); e = np.ones(len(x))
    e[:a] = np.linspace(0, 1, a); e[-r:] = np.linspace(1, 0, r); return x * e
def norm(x, peak=0.89): return x / (np.max(np.abs(x)) + 1e-9) * peak
def pluck(f, d, decay=0.15, bright=0.5):
    # Karplus-Strong
    n = int(SR / f); buf = rng.uniform(-1, 1, n); out = np.zeros(int(d * SR))
    for i in range(len(out)):
        out[i] = buf[i % n]; buf[i % n] = (buf[i % n] + buf[(i + 1) % n]) * 0.5 * (1 - decay * 0.02 * (1 - bright))
    return out
def bell(f, d, tau=0.25, ratios=(1, 2.76, 5.4, 8.9), amps=(1, .5, .25, .12)):
    t = T(d); out = 0
    for r, a in zip(ratios, amps): out = out + a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (tau / (1 + .5 * (r > 1))))
    return out
def metal(f, d, tau=0.4):
    return bell(f, d, tau, ratios=(1, 1.59, 2.14, 2.65, 3.52, 4.3), amps=(1, .8, .6, .5, .35, .25))
def click(freq=3000, d=0.012, q=1.0): return bp(noise(d), freq * .6, min(freq * 1.6, SR / 2 - 100), 2) * np.exp(-T(d) / (d / 4))
def thump(f0=120, f1=40, d=0.25, tau=0.08): return sweep(f0, f1, d) * expdec(d, tau)

for _n in ['noise','sine','sweep','saw','square','tri','adsr','expdec','lp','hp','bp','sat','pluck','bell','metal','click','thump','fade','reverb','echo']:
    globals()[_n] = _S(globals()[_n])
SFX = {}
# ---------------------------------------------------------------- SFX
def dice_roll():
    d = 1.3; out = np.zeros(int(d * SR))
    for die in range(2):
        t = 0.0 + 0.04 * die; gap = 0.12 + 0.02 * die; amp = 1.0
        while t < 1.05:
            f = rng.uniform(1800, 4200)
            hit = click(f, 0.02) * 1.4 + thump(rng.uniform(180, 320), 90, 0.06, 0.02) * 0.9 + bp(noise(.03), 800, 2500) * expdec(.03, .008) * .5
            place(out, hit, t, amp * rng.uniform(.7, 1))
            t += gap; gap *= rng.uniform(.72, .85); amp *= .84
            if gap < 0.025: break
    out += lp(noise(d), 700, 1) * 0.04 * np.minimum(1, 1.1 - T(d)) .clip(0, 1) * (T(d) < 0.9)
    return reverb(out, .25, .12)

def production_chime():
    d = 1.0; out = np.zeros(int(d * SR))
    for k, f in enumerate([659.3, 880.0, 1318.5]):   # E5 A5 E6, amber warm
        n = bell(f, d - k * .08, .45, ratios=(1, 2, 3.01), amps=(1, .35, .12))
        place(out, lp(n, 5000, 1) * (.8 - k * .1), k * .075)
    place(out, noise(.03) * expdec(.03, .006) * .1, 0)
    return reverb(out, .7, .25)

def build_route():
    d = 0.8; out = np.zeros(int(d * SR))
    for k in range(7):                                  # gravel crunch
        place(out, bp(noise(.05), 600, 5000) * expdec(.05, .012) * rng.uniform(.4, .9), 0.02 + k * 0.035 + rng.uniform(0, .01))
    tw = pluck(98, .5, .3, .7); place(out, lp(tw, 2500) * .9, 0.26)    # cable snapping taut
    place(out, metal(1400, .35, .12) * .35, 0.27)
    place(out, thump(110, 55, .15, .05) * .7, 0.26)
    return reverb(out, .35, .12)

def build_camp():
    d = 1.15; out = np.zeros(int(d * SR))
    for k, tt in enumerate([0.0, 0.2, 0.37]):           # hammer on corrugated metal
        hit = click(2500, .02) * 1.2 + thump(260, 130, .1, .03) * .8 + metal(rng.uniform(900, 1200), .3, .09) * .5
        place(out, hit, tt, 1 - k * .08)
    sw = lp(bp(noise(.35), 300, 3000), 2200) * np.sin(np.linspace(0, np.pi, int(.35 * SR))) ** 2   # canvas flap
    place(out, sw, 0.6, .45); place(out, thump(90, 50, .12, .04) * .6, 0.82)
    return reverb(out, .45, .15)

def build_stronghold():
    d = 1.6; out = np.zeros(int(d * SR))
    place(out, thump(110, 38, .6, .22) * 1.4, 0); place(out, lp(noise(.25), 900) * expdec(.25, .07) * .9, 0)
    place(out, metal(180, 1.0, .5) * .7 + metal(540, .8, .3) * .3, 0.01)
    place(out, thump(95, 42, .4, .14) * 1.0, 0.42); place(out, metal(260, .8, .35) * .5, 0.42)  # second clank (bolt)
    place(out, click(1800, .03) * .6, 0.7)
    return reverb(out, 1.1, .3, damp=2500)

def draw_card():
    d = .5; out = np.zeros(int(d * SR))
    fl = hp(noise(.12), 1500) * np.sin(np.linspace(0, np.pi, int(.12 * SR))) ** 1.5; place(out, fl, 0, .8)
    place(out, click(5000, .01), .1, .6)
    place(out, sine(1850, .05) * adsr(int(.05 * SR), .002, .01, .6, .03) * .25, .17)   # radio blip
    place(out, bp(noise(.06), 1000, 4000) * expdec(.06, .02) * .12, .17)
    return out

def play_card():
    d = .6; out = np.zeros(int(d * SR))
    place(out, lp(noise(.08), 2000) * expdec(.08, .02) * .9 + thump(200, 90, .08, .03) * 1.1, 0)
    for k, f in enumerate([1250, 1660]):
        place(out, sine(f, .06) * adsr(int(.06 * SR), .002, .01, .6, .03) * .28, .09 + k * .08)
    place(out, bp(noise(.04), 1200, 3800) * expdec(.04, .015) * .15, .09)
    return reverb(out, .25, .1)

def raiders_alarm():
    d = 2.3; t = T(d); out = np.zeros(len(t))
    lfo = 0.5 + 0.5 * np.sin(2 * np.pi * 1.35 * t - np.pi / 2)    # slow siren wail
    f = 520 + 440 * lfo; ph = np.cumsum(f) / SR * 2 * np.pi
    s = np.sign(np.sin(ph)) * .5 + saw(1, d) * 0 + np.sin(ph) * .5 + np.sin(2 * ph) * .2
    s = sat(bp(s, 350, 3800, 2), 3.0)
    env = adsr(len(t), .01, .05, .85, .25)
    out = s * env * .8
    place(out, thump(90, 35, .5, .18) * 1.2, 0); place(out, lp(noise(.3), 600) * expdec(.3, .1) * .6, 0)
    out += 0.15 * lp(noise(d), 500, 1) * env
    return reverb(out, .5, .12)

def steal():
    d = .55; out = np.zeros(int(d * SR))
    n = bp(noise(.22), 400, 4500); sw = n * np.sin(np.linspace(0, np.pi, len(n))) ** 2
    place(out, sw, 0, .8)
    place(out, sweep(700, 180, .18) * expdec(.18, .07) * .5, .14)    # sneaky drop
    place(out, click(2200, .015) * .9, .31); place(out, metal(2000, .12, .04) * .15, .31)  # pocketed token
    return reverb(out, .2, .08)

def trade_accepted():
    d = 1.0; out = np.zeros(int(d * SR))
    for k, f in enumerate([523.3, 784.0, 1046.5]):   # C5 G5 C6
        place(out, lp(bell(f, .7, .3, (1, 2, 3), (1, .3, .1)), 5000, 1) * .8, k * .09)
    place(out, metal(3200, .15, .04) * .22, .04); place(out, metal(3800, .15, .04) * .18, .13)  # coin clinks
    return reverb(out, .6, .2)

def trade_declined():
    d = .6; out = np.zeros(int(d * SR))
    for k, f in enumerate([196.0, 146.8]):
        s = lp(sat(square(f, .28) * .6 + saw(f, .28) * .4, 1.5), 900) * adsr(int(.28 * SR), .005, .05, .6, .15)
        place(out, s, k * .15, .9)
    return reverb(out, .3, .1)

def your_turn():
    d = 1.0; out = np.zeros(int(d * SR))
    place(out, bp(noise(.07), 800, 4500) * np.sin(np.linspace(0, np.pi, int(.07 * SR))) * .35, 0)  # radio squelch
    for k, f in enumerate([880.0, 1318.5]):
        s = (tri(f, .5) * .7 + sine(f * 2, .5) * .2) * adsr(int(.5 * SR), .004, .08, .35, .35)
        place(out, s, .08 + k * .13, .75)
    return reverb(echo(out, .17, .35, 3), .45, .15)

def end_turn():
    d = .45; out = np.zeros(int(d * SR))
    place(out, click(2800, .015) * 1.0 + thump(300, 150, .04, .012) * .5, 0)
    place(out, sweep(640, 300, .2) * adsr(int(.2 * SR), .005, .03, .6, .1) * .5, .05)
    return reverb(out, .2, .08)

def button_click():
    d = .09; out = np.zeros(int(d * SR))
    place(out, click(3600, .012) + thump(900, 400, .03, .008) * .5, 0)
    return out

def _brass(f, d, vel=1.0, bright=2400):
    s = saw(f, d, (-9, 0, 8)) * .55 + saw(f * 2, d, (-6, 7)) * .25
    return lp(s, bright, 2) * adsr(int(d * SR), .03, .1, .75, .25) * vel

def victory():
    d = 3.2; out = np.zeros(int(d * SR))
    seq = [(293.7, 0), (440.0, .22), (587.3, .44)]       # D4 A4 D5 rising call
    for f, t0 in seq: place(out, _brass(f, .5, .8), t0)
    for f in [293.7, 370.0, 440.0, 587.3, 740.0]:         # D major land
        place(out, _brass(f, 2.3, .55, 2800), .72)
    place(out, thump(90, 45, .7, .25) * .9, .72); place(out, metal(1200, 1.5, .6) * .15, .72)
    place(out, bell(1174.7, 1.5, .8, (1, 2, 3), (1, .3, .1)) * .25, .8)
    return reverb(out, 1.4, .3)

def defeat():
    d = 3.0; out = np.zeros(int(d * SR))
    for k, (f, t0) in enumerate([(220.0, 0), (207.7, .45), (185.0, .95)]):   # sinking minor
        place(out, lp(saw(f, 1.6, (-12, 0, 11)) * .6 + saw(f / 2, 1.6) * .4, 800 - k * 150) * adsr(int(1.6 * SR), .05, .2, .6, .8), t0, .85)
    place(out, sweep(400, 70, 1.8) * adsr(int(1.8 * SR), .02, .1, .5, .9) * .35, .3)
    place(out, thump(80, 30, 1.0, .4) * 1.2, 1.5)
    st = hp(noise(1.3), 2000) * np.linspace(.35, 0, int(1.3 * SR)) ** 2 * (rng.random(int(1.3 * SR)) > .6); place(out, st, 1.2, .5)  # dying static
    return reverb(out, 1.3, .3, damp=2200)


def card_shuffle():
    d = 1.0; out = np.zeros(int(d * SR)); t = 0.02
    for k in range(16):                                   # riffle: fast overlapping card flicks
        fl = hp(noise(.05), 1800 + rng.uniform(0, 1500)) * np.sin(np.linspace(0, np.pi, int(.05 * SR))) ** 1.3
        place(out, fl, t, rng.uniform(.5, 1)); t += rng.uniform(.03, .045)
    place(out, thump(160, 90, .08, .03) * .5, t + .02); place(out, click(3000, .01) * .5, t + .04)   # squared-up tap
    return out

def card_deal():
    d = .5; out = np.zeros(int(d * SR))
    for k in range(3):
        fl = hp(noise(.07), 1600) * np.sin(np.linspace(0, np.pi, int(.07 * SR))) ** 1.5
        place(out, fl, k * .11, .9 - k * .15); place(out, click(4500, .008) * .3, k * .11 + .04)
    return out

def tile_place():
    d = .22; out = np.zeros(int(d * SR))
    place(out, thump(210, 100, .12, .035) * 1.0 + click(1800, .015) * .6, 0)
    place(out, metal(700, .2, .05) * .12, 0)
    return reverb(out, .15, .06)

SFX_FUNCS_EXTRA = dict(card_shuffle=card_shuffle, card_deal=card_deal, tile_place=tile_place)

SFX_FUNCS = dict(dice_roll=dice_roll, resource_gain=production_chime, build_route=build_route, build_camp=build_camp,
    build_stronghold=build_stronghold, draw_card=draw_card, play_card=play_card, raiders_alarm=raiders_alarm,
    steal=steal, trade_accepted=trade_accepted, trade_declined=trade_declined, your_turn=your_turn,
    end_turn=end_turn, button_click=button_click, victory=victory, defeat=defeat)
SFX_FUNCS.update(SFX_FUNCS_EXTRA)
LEVEL = dict(card_shuffle=.5, card_deal=.75, tile_place=.8, button_click=.6, end_turn=.7, draw_card=.8, play_card=.8, resource_gain=.7, dice_roll=.9, steal=.8,
             raiders_alarm=.7, victory=.85, defeat=.85, trade_accepted=.6, trade_declined=.65, your_turn=.75)

# ---------------------------------------------------------------- music (circular loops)
def circ_noise_bp(N, f0, f1, o=2):
    x = np.tile(rng.uniform(-1, 1, N), 3); return bp(x, f0, f1, o)[N:2 * N]
def circ_filter(x, fn):
    N = len(x); return fn(np.tile(x, 3))[N:2 * N]
def midi(n): return 440 * 2 ** ((n - 69) / 12)

def render_music(bpm, bars, kind):
    beat = 60 / bpm; bar = beat * 4; L = bar * bars; N = int(L * SR)
    L = N / SR
    mix = np.zeros((2, N))
    # chord roots per 4-bar section (Dm, Bb, Gm, A) -> i VI iv V
    roots = [2, -2, -5, 0]     # semitones relative to A
    chords = [[62, 65, 69], [58, 62, 65], [55, 58, 62], [57, 61, 64]]   # Dm Bb Gm A
    sec = bar * 4
    mono = np.zeros(N)
    def put(sig, at, g=1.0, pan=0.0, wrap=True, to=None):
        tgt = to if to is not None else mix
        l, r = g * (1 - max(0, pan)), g * (1 + min(0, pan))
        place(tgt[0], sig, at, l, wrap); place(tgt[1], sig, at, r, wrap)
    dry = np.zeros((2, N)); wetb = np.zeros((2, N))
    for s in range(bars // 4):
        ch = chords[s % 4]; t0 = s * sec
        rootf = midi(ch[0] - 24 if kind == 'menu' else ch[0] - 24)
        # sub drone + dark pad
        dr = lp(saw(rootf, sec + 1.5, (-7, 0, 6)), 220 if kind == 'menu' else 160) * adsr(int((sec + 1.5) * SR), 2.0, .5, .9, 1.5)
        put(dr, t0, .5 if kind == 'menu' else .38, to=dry)
        for j, n in enumerate(ch):
            f = midi(n - (12 if kind == 'menu' else 0))
            pad = saw(f, sec + 2, (-11, -4, 5, 12)) * .5
            cut = 700 if kind == 'menu' else 520
            pad = lp(pad, cut, 2) * adsr(int((sec + 2) * SR), 2.5, .5, .85, 2.0)
            lfo = .65 + .35 * np.sin(2 * np.pi * (.07 + .02 * j) * T(sec + 2) + j)
            put(pad * lfo, t0 - .5, (.13 if kind == 'menu' else .09), pan=(j - 1) * .5, to=wetb)
    # wind (circular noise), two layers panned
    for p, (a, b) in zip((-.6, .6), ((250, 1100), (400, 1700))):
        w = circ_noise_bp(N, a, b, 2)
        lfo = .5 + .5 * np.sin(2 * np.pi * np.arange(N) / SR / (L / (2 if p < 0 else 3)) + (0 if p < 0 else 1.3))
        w = w * (.25 + .75 * lfo) * (.07 if kind == 'menu' else .12)
        put(w, 0, 1, pan=p, to=dry)
    # hum + crackle (ambient has more)
    hum = (np.sin(2 * np.pi * 50 * np.arange(N) / SR) * .5 + np.sin(2 * np.pi * 100 * np.arange(N) / SR) * .25)
    put(hum, 0, .012 if kind == 'menu' else .02, to=dry)
    for _ in range(int(L * (.6 if kind == 'menu' else 1.2))):
        put(click(rng.uniform(1500, 6000), .004) * rng.uniform(.03, .1), rng.uniform(0, L), 1, rng.uniform(-.8, .8), to=dry)
    if kind == 'menu':
        # war-drum / heartbeat, distorted
        for b in range(bars * 4):
            t = b * beat; hitb = b % 4
            if hitb == 0: put(sat(thump(95, 36, .55, .2) * 1.3, 2), t, .9, to=dry)
            if hitb == 2 and (b // 16) % 2 == 1 or (hitb == 2 and b >= bars * 2): put(sat(thump(120, 45, .4, .14), 2), t, .6, to=dry)
            if b >= bars * 2 - 0 and hitb in (1, 3): put(lp(noise(.1), 1800) * expdec(.1, .03) * .5, t + beat * .5, .5, to=wetb)
        # metallic clanks at offbeats
        for b in range(4, bars * 4, 8):
            put(metal(rng.choice([310, 420, 520]), 1.8, .5) * .35, b * beat + beat * 1.5, .22, rng.uniform(-.7, .7), to=wetb)
        # radio-synth motif, echoing, every two bars (A minor-ish D dorian: D F A G / F E D)
        motifs = [[62, 65, 69, 67], [65, 64, 62, 60], [62, 65, 69, 72], [70, 69, 65, 62]]
        for k in range(bars // 2):
            m = motifs[(k // 2) % 4 if k % 2 == 0 else (k + 1) % 4]
            if k % 2 == 1 and k < bars // 2 - 2 and bars > 8 and (k // 2) % 2 == 0: continue
            for j, n in enumerate(m):
                t = k * 2 * bar + j * beat * 1.0 + bar * .0
                note = lp(sat(tri(midi(n), .5) * .6 + square(midi(n), .5) * .15, 1.4), 2600) * adsr(int(.5 * SR), .008, .1, .3, .3)
                put(note, t + 1.0 * beat * (0 if j else 0), .12, pan=.25, to=wetb)
    else:
        # distant creaks/clanks, very sparse, reverb-soaked; slow soft pulse
        for k in range(bars // 2):
            t = (k * 2 + rng.uniform(0.2, 1.6)) * bar
            if k % 3 == 0: put(metal(rng.choice([180, 240, 330]), 2.5, .8) * .22, t, .2, rng.uniform(-.8, .8), to=wetb)
            if k % 4 == 2: put(lp(noise(1.2), 400) * np.sin(np.linspace(0, np.pi, int(1.2 * SR))) ** 2 * .3, t, .15, rng.uniform(-.8, .8), to=wetb)
        for b in range(0, bars * 4, 4):
            put(thump(70, 36, .6, .25) * .45, b * beat, .35, to=dry)
        # tiny high ethereal bell every 4 bars, minimal
        for k in range(0, bars, 4):
            put(bell(midi(81), 3.0, 1.2, (1, 2.01), (1, .2)) * .08, (k + 1.5) * bar, 1, .4, to=wetb)
    # reverb on wet bus (circular), then sum
    wetb = np.array([reverb(wetb[0], 2.2, .5, 3000, True), reverb(wetb[1], 2.5, .5, 3000, True)])
    mix = dry + wetb
    # tape-ish saturation + gentle lowpass
    mix = np.array([sat(circ_filter(m, lambda x: lp(x, 9000 if kind == 'menu' else 6500, 1)), 1.3) for m in mix])
    # loudness target
    rms = np.sqrt(np.mean(mix ** 2)); target = 10 ** ((-19 if kind == 'menu' else -25) / 20)
    mix *= target / rms
    pk = np.max(np.abs(mix));
    if pk > .95: mix *= .95 / pk
    return mix

def save(path, x, stereo=False):
    x = x.T if stereo else x
    wavfile.write(path, SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))

if __name__ == '__main__':
    out = sys.argv[1]
    only = sys.argv[2:]
    for name, fn in SFX_FUNCS.items():
        if only and name not in only: continue
        x = fn(); x = norm(x, LEVEL.get(name, .85)); x = fade(x, .001, .02)
        save(f'{out}/{name}.wav', x); print('sfx', name, round(len(x) / SR, 2), 's')
    if not only or 'menu_theme' in only:
        m = render_music(72, 16, 'menu'); save(f'{out}/menu_theme.wav', m, True); print('music menu', m.shape[1] / SR)
    if not only or 'ambient_loop' in only:
        m = render_music(60, 16, 'ambient'); save(f'{out}/ambient_loop.wav', m, True); print('music ambient', m.shape[1] / SR)
