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
