// Card art: the Dreamina images in assets/cards/ (see art/ART-KIT.md).
// Anything without art (an expansion's new resource or card, until its image exists)
// keeps the icon look. A pack can point at its own image with `art: 'card-name'` on a
// resource or card; the file is assets/cards/<art>.webp.

const BUILT_IN = new Set([
  'card-fuel', 'card-parts', 'card-water', 'card-food', 'card-power',
  'card-guards', 'card-convoy', 'card-drop', 'card-market', 'card-block',
  'card-bonus-longest', 'card-bonus-army', 'card-back-resource', 'card-back-radio',
]);

const base = () => (typeof window !== 'undefined' && window.GD_CARDS) || 'assets/cards/';

// A host that serves each file at its own address can list them: window.GD_CARD_URLS = { 'card-fuel': url, … }
export function artUrl(file) {
  const urls = typeof window !== 'undefined' && window.GD_CARD_URLS;
  return (urls && urls[file]) || `${base()}${file}.webp`;
}

function pick(own, fallback) {
  if (own) return artUrl(own);
  return BUILT_IN.has(fallback) ? artUrl(fallback) : null;
}

export const resArt = (R, r) => pick(R.resources[r] && R.resources[r].art, `card-${r}`);
export const cardArt = (R, k) => pick(R.cards[k] && R.cards[k].art, `card-${k}`);
export const bonusArt = (R, kind) => pick(R.bonuses[kind] && R.bonuses[kind].art, kind === 'longest' ? 'card-bonus-longest' : 'card-bonus-army');
export const backArt = (kind) => artUrl(kind === 'radio' ? 'card-back-radio' : 'card-back-resource');

// The title art behind the home screen and lobby: tall on phones, wide on wider screens.
// On phones (portrait) a slow looping video of the ruined city plays over the still,
// unless motion is turned down or the phone asks to save data.
const motionOk = () => typeof window !== 'undefined' && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  && !(navigator.connection && navigator.connection.saveData)
  && !!(window.matchMedia && window.matchMedia('(max-aspect-ratio: 1/1)').matches);
export function keyArt() {
  const vid = motionOk()
    ? `<video class="keyart-vid" src="${base()}keyart-loop.mp4" autoplay muted loop playsinline preload="auto" disablepictureinpicture onplaying="this.classList.add('on')"></video>`
    : '';
  return `<div class="keyart" aria-hidden="true"><picture><source media="(min-aspect-ratio: 1/1)" srcset="${base()}keyart-wide.webp"><img src="${base()}keyart-tall.webp" alt="" decoding="async"></picture>${vid}</div>`;
}

// A little card picture for toasts, rules and lists (empty when there's no art).
export const miniCard = (url, cls = 'mini') => (url ? `<img class="${cls}" src="${url}" alt="" decoding="async">` : '');

// ------------------------------------------------------------------ new art (manifest)
// scripts/import-art.py cuts Ant's sheets and writes public/assets/manifest.json
// ({ art: { name: { src: 'assets/ui/name.webp', w, h } } }). A name that isn't listed gives
// null / '', so every caller keeps its old look; an image that fails to load removes itself
// (and the `has-art` class on its holder) so the old look comes back.
const assetsBase = () => {
  const ui = typeof window !== 'undefined' && window.GD_UI;
  return ui ? ui.replace(/ui\/?$/, '') : 'assets/';
};
let MANIFEST = {};
export function setArtManifest(m) { MANIFEST = (m && m.art) || m || {}; }
async function loadManifest() {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => ctl && ctl.abort(), 2500);
    const r = await fetch(`${assetsBase()}manifest.json`, ctl ? { signal: ctl.signal } : {});
    clearTimeout(t);
    if (r.ok) setArtManifest(await r.json());
  } catch { /* no manifest: everything keeps the old look */ }
}
// Modules that import art.js wait for this (top-level await), so the first screen already has the art.
await loadManifest();

export const hasArt = (name) => !!(name && MANIFEST[name]);
export function art(name) {
  const m = name && MANIFEST[name];
  if (!m) return null;
  const urls = typeof window !== 'undefined' && window.GD_CARD_URLS;
  if (urls && urls[name]) return urls[name];
  return assetsBase() + String(m.src).replace(/^assets\//, '');
}
const FALLBACK = "var h=this.closest('.has-art');if(h)h.classList.remove('has-art');this.remove()";
export function artImg(name, cls = 'art', alt = '') {
  const u = art(name);
  return u ? `<img class="${cls}" src="${u}" alt="${alt}" decoding="async" onerror="${FALLBACK}">` : '';
}
// A background picture for a panel: '' when missing; the class goes on the holder.
export const artBg = (name) => (art(name) ? ` has-art" style="--art:url('${art(name)}')` : '');

// Night Shift
export const nightCardArt = (k) => `card-ns-${k}`;
export const roleArt = (role) => `card-role-${role === 'watch' ? 'watch' : role === 'looter' ? 'looter' : 'crew'}`;
export const eventArt = (e) => (e ? `card-event-${e}` : null);
export function genArt(ns, sabotaged = false) {
  if (!ns) return null;
  if (sabotaged) return 'gen-sabotaged';
  const f = ns.target ? ns.power / ns.target : 0;
  return f <= 0 ? 'gen-empty' : f < 1 ? 'gen-half' : 'gen-full';
}
