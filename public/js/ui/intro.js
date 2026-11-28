// Grid Down opening cutscene: five still frames with slow Ken Burns moves, crossfades,
// letterbox bars and amber captions, with a narrator, a sound bed per scene and its own score
// (~25 seconds). If the audio files can't load it falls back to the old synth hits.
//
// It only ever sits on top of the home screen. It never touches a game, a room or a save.
//   playIntro()  → Promise that resolves when the intro is skipped or finished.
//   shouldAutoPlay()  → true on a first visit (localStorage 'gd.intro'), invite links included; ?intro=0 turns it off (dev), ?intro=1 forces it.
//
// Browsers only allow sound after a tap, so it starts on a "Tap to begin" gate; that tap
// unlocks the audio and the menu theme fades in. After the first scene, any tap moves on to
// the next scene; "Skip" (always on screen) ends it.

import { unlock, setMusic, sfx, playCue, stopCue, speak, stopSpeech, playClip, preload, clipMs } from './sound.js';
import { store } from './dom.js';

export const INTRO_KEY = 'gd.intro';
const DIR = 'assets/intro/';
const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const VIDEO_SECS = 5.03; // every clip is ~5s
// Video only on portrait screens, with motion allowed, and not when the phone asks to save data.
// The clips are vertical: phones show them full screen, wide screens show them as a tall
// panel in the middle with the scene's still, blurred, behind (see .in-vid in style.css).
const videoOk = () => !reduced() && !(navigator.connection && navigator.connection.saveData);

// Where each frame is cropped on a tall phone screen (object-fit: cover + object-position),
// and how the camera drifts: x/y are focal points in %, z is zoom. The pan moves the focal
// point, so a 9:16 screen sweeps across the frame instead of showing one fixed slice.
// bed = the scene's sound (assets/audio/intro/<bed>.mp3), vo = the narrator's line, said as the caption comes up.
// video = a vertical clip that plays over the still on portrait screens (phones). Wide screens keep the stills.
const SCENES = [
  { img: 's1-city.webp', dur: 5200, cap: 'The city. Before.', capAt: 900, bed: 'city', vo: 'vo-1',
    from: { x: 36, y: 55, z: 1.04 }, to: { x: 62, y: 55, z: 1.15 } },
  { img: 's2-blackout.webp', dur: 5000, cap: 'Then the grid went down.', capAt: 900, blackout: true, bed: 'blackout', vo: 'vo-2', video: 'v-blackout.mp4',
    from: { x: 50, y: 42, z: 1.02 }, to: { x: 55, y: 50, z: 1.14 } },
  { img: 's3-survivors.webp', dur: 5600, cap: 'Now every crew fights for food, fuel, water, power, and parts.', capAt: 800, bed: 'survivors', vo: 'vo-3', video: 'v-survivors.mp4',
    from: { x: 42, y: 62, z: 1.05 }, to: { x: 60, y: 58, z: 1.15 } },
  { img: 's4-raiders.webp', dur: 4800, cap: 'And the raiders are always coming.', capAt: 800, alarm: true, bed: 'raiders', vo: 'vo-4', video: 'v-raiders.mp4',
    from: { x: 28, y: 56, z: 1.05 }, to: { x: 52, y: 54, z: 1.2 } },
  { img: 's5-grid.webp', dur: 0, last: true, bed: 'power_up', vo: 'vo-5', voAt: 700, video: 'v-grid.mp4',
    from: { x: 18, y: 70, z: 1.14 }, to: { x: 58, y: 66, z: 1.0 } },
];
const SOUNDS = [...SCENES.flatMap((s) => [['intro', s.bed], ['intro', s.vo]]), ['intro', 'logo_slam'], ['music', 'intro_score']];

let current = null; // only one intro at a time

export function shouldAutoPlay() {
  const q = new URLSearchParams(location.search);
  if (q.get('intro') === '1') return true;     // force it (testing, or a link that wants it)
  if (q.get('intro') === '0' || q.has('shots')) return false;
  return !store.get(INTRO_KEY);
}

export function playIntro() {
  if (current) return current.promise;
  const calm = reduced();
  const useVideo = videoOk();
  const root = document.createElement('div');
  root.id = 'intro';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Grid Down intro');
  root.innerHTML = `
    <div class="in-stage">${SCENES.map((s, i) => `<img class="in-img" data-i="${i}" src="${DIR}${s.img}" alt="" decoding="async" draggable="false">${useVideo && s.video ? `<video class="in-vid" data-i="${i}" src="${DIR}${s.video}" muted playsinline preload="auto" disablepictureinpicture></video>` : ''}`).join('')}</div>
    <div class="in-vig"></div>
    <div class="in-bar in-top"></div><div class="in-bar in-bot"></div>
    <div class="in-flash"></div>
    <div class="in-cap" aria-live="polite"><span></span></div>
    <div class="in-end">
      <div class="tape"><span>CITYWIDE OUTAGE</span><span>DAY ONE</span></div>
      <h1 class="logo"><span class="g1">GRID</span><span class="g2">DOWN</span></h1>
      <p class="in-tap">Tap to start</p>
    </div>
    <div class="in-gate">
      <div class="in-gate-in">
        <div class="in-gate-t">GRID <b>DOWN</b></div>
        <button class="btn primary big in-begin" data-in="begin">Tap to begin</button>
        <p>Sound on for the full effect</p>
      </div>
    </div>
    <button class="in-skip" data-in="skip" aria-label="Skip intro">Skip <span aria-hidden="true">›</span></button>`;
  document.body.appendChild(root);
  document.body.classList.add('intro-on');

  const imgs = [...root.querySelectorAll('.in-img')];
  const vids = new Map([...root.querySelectorAll('.in-vid')].map((v) => [Number(v.dataset.i), v]));
  vids.forEach((v) => { v.muted = true; }); // iOS wants the property, not only the attribute
  const capEl = root.querySelector('.in-cap');
  const capSpan = capEl.firstElementChild;
  const flash = root.querySelector('.in-flash');
  const stage = root.querySelector('.in-stage');
  let state = 'gate';       // gate → playing → done
  let idx = -1;
  let logoShown = false;
  let startedAt = 0;
  const timers = [];
  const anims = new Map();
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  current = { promise };

  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.splice(0).forEach(clearTimeout); };

  // First frame is ready behind the gate; the rest (and the sound) load while the gate is up.
  imgs.forEach((im) => { try { im.decode().catch(() => {}); } catch { /* ignore */ } });
  preload(SOUNDS);
  let bed = null;
  const stopBed = (secs) => { if (bed) { bed.stop(secs); bed = null; } };
  imgs[0].classList.add('on', 'dim');
  root.classList.add('is-gate');
  requestAnimationFrame(() => root.classList.add('in'));

  function drift(i) {
    const s = SCENES[i];
    const im = imgs[i];
    const set = (p) => { im.style.objectPosition = `${p.x}% ${p.y}%`; };
    if (calm) { set({ x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 }); im.style.transform = 'scale(1.06)'; return; }
    set(s.from);
    const len = (s.dur || 9000) + 2200;
    const a = im.animate([
      { transform: `scale(${s.from.z})`, objectPosition: `${s.from.x}% ${s.from.y}%` },
      { transform: `scale(${s.to.z})`, objectPosition: `${s.to.x}% ${s.to.y}%` },
    ], { duration: len, easing: 'cubic-bezier(.35,.1,.55,.95)', fill: 'forwards' });
    anims.set(i, a);
  }

  function caption(text) {
    capEl.classList.remove('on');
    if (!text) return;
    // let the old line finish fading before the new one comes up
    later(() => { capSpan.textContent = text; capEl.classList.add('on'); }, 160);
  }

  function showLogo() {
    if (logoShown) return;
    logoShown = true;
    root.classList.add('show-logo');
    capEl.classList.remove('on');
    playClip('intro', 'logo_slam', 0.9);
    later(() => root.classList.add('show-tap'), calm ? 300 : 1800);
  }

  function enter(i) {
    clearTimers();
    const prev = idx;
    idx = i;
    const s = SCENES[i];
    const hard = !!s.blackout && !calm; // the blackout is a cut, not a fade
    imgs.forEach((im, k) => {
      im.style.transitionDuration = hard ? '0s' : '';
      im.classList.toggle('on', k === i);
      if (k === i) im.classList.remove('dim');
    });
    // stop the camera on frames that are fully faded out
    anims.forEach((a, k) => { if (k !== i && k !== prev) { a.cancel(); anims.delete(k); } });
    drift(i);
    vids.forEach((v, k) => {
      v.style.transitionDuration = hard ? '0s' : '';
      if (k !== i) { v.classList.remove('on'); if (k !== prev) v.pause(); }
    });
    root.dataset.scene = String(i + 1);
    root.classList.toggle('on-last', !!s.last);
    caption('');
    stopSpeech();
    stopBed(0.6);
    bed = playClip('intro', s.bed);
    if (s.blackout) {
      if (!bed) sfx.blackout();
      if (!calm) {
        flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
        try {
          stage.animate([
            { transform: 'translate(0,0)' }, { transform: 'translate(-14px,8px)' }, { transform: 'translate(12px,-10px)' },
            { transform: 'translate(-9px,-6px)' }, { transform: 'translate(7px,9px)' }, { transform: 'translate(-3px,2px)' }, { transform: 'translate(0,0)' },
          ], { duration: 900, easing: 'ease-out' });
        } catch { /* no animations API */ }
      }
    }
    if (s.alarm && !bed) later(() => sfx.raid(), 250);
    const voAt = s.voAt || s.capAt || 800;
    if (s.vo) later(() => speak('intro', s.vo), voAt);
    // the scene holds until the narrator has finished its line
    const vo = clipMs('intro', s.vo);
    const dur = vo ? Math.max(s.dur, voAt + vo + 450) : s.dur;
    const vid = vids.get(i);
    if (vid) {
      // a scene held longer than the clip plays it a little slower instead of freezing on the last frame
      vid.playbackRate = s.last ? 1 : Math.max(0.75, Math.min(1, (VIDEO_SECS * 1000) / dur));
      try { vid.currentTime = 0; } catch { /* not loaded yet */ }
      const p = vid.play();
      const show = () => { if (idx === i && state === 'playing') vid.classList.add('on'); };
      if (p && p.then) p.then(show).catch(() => { /* the still stays up */ }); else show();
    }
    if (s.cap) later(() => caption(s.cap), s.capAt || 800);
    if (s.cap) later(() => capEl.classList.remove('on'), dur - 700);
    // with the clip, the logo waits for the lights to spread across the city
    if (s.last) later(showLogo, calm ? 600 : vid ? 4900 : 2200);
    else later(() => enter(i + 1), dur);
  }

  function finish() {
    if (state === 'done') return;
    state = 'done';
    clearTimers();
    stopSpeech();
    stopBed(0.5);
    vids.forEach((v) => v.pause());
    stopCue(1);
    store.set(INTRO_KEY, '1');
    root.classList.add('out');
    document.body.classList.remove('intro-on');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => {
      anims.forEach((a) => a.cancel());
      root.remove();
      current = null;
      resolve();
    }, calm ? 60 : 700);
  }

  function begin() {
    if (state !== 'gate') return;
    state = 'playing';
    startedAt = performance.now();
    unlock();          // the tap that lets sound start
    setMusic('menu');  // the menu theme waits under the intro's own score, and comes in when it ends
    playCue('intro');
    root.classList.remove('is-gate');
    root.classList.add('is-playing');
    enter(0);
  }

  function advance() {
    if (state !== 'playing') return;
    if (idx === 0) return;                      // the first scene always gets to land
    const s = SCENES[idx];
    if (s.last) { if (!logoShown) showLogo(); else finish(); return; }
    enter(idx + 1);
  }

  function onClick(e) {
    const act = e.target.closest && e.target.closest('[data-in]');
    if (act && act.dataset.in === 'skip') { e.stopPropagation(); finish(); return; }
    if (state === 'gate') { begin(); return; }
    advance();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); finish(); }
    else if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); if (state === 'gate') begin(); else advance(); }
  }
  root.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey, true);
  root.querySelector('.in-begin').focus({ preventScroll: true });

  current.skip = finish;
  return promise;
}
