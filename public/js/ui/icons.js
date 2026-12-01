// Line icons (24×24, drawn with currentColor). icon('dice') → '<svg …>'.

const P = {
  fuel: '<rect x="4" y="3" width="10" height="18" rx="1.6"/><path d="M6.6 7.2h4.8"/><path d="M14 8.5h2.3l2.7 3v6.3a1.6 1.6 0 0 1-3.2 0V14.5H14"/>',
  parts: '<circle cx="12" cy="12" r="2.8"/><circle cx="12" cy="12" r="6.4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  water: '<path d="M12 3c3.6 4.6 6.2 7.9 6.2 11.1a6.2 6.2 0 0 1-12.4 0C5.8 10.9 8.4 7.6 12 3z"/><path d="M9.2 14.6a2.9 2.9 0 0 0 2.8 2.6"/>',
  food: '<path d="M12 21.5v-9.2"/><path d="M12 12.3c0-4.3 2.6-7.4 7.3-7.4 0 4.7-3 7.4-7.3 7.4z"/><path d="M12 14.6c0-3.2-2.1-5.8-6.3-5.8 0 3.7 2.6 5.8 6.3 5.8z"/>',
  power: '<path d="M13.2 2.5 5 13.4h6.2l-1.1 8.1 8.4-11.2h-6.3l1-7.8z"/>',
  dead: '<path d="M12 3.2 21.6 20H2.4z"/><path d="M12 9.8v4.8"/><path d="M12 17.3v.4"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/>',
  build: '<path d="M14.5 5.5 18.5 9.5"/><path d="M12.6 7.4 4 16a2 2 0 0 0 2.8 2.8l8.6-8.6"/><path d="M13.2 4.2 15 2.4l6.6 6.6-1.8 1.8"/>',
  trade: '<path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/>',
  radio: '<rect x="3" y="8" width="18" height="12.5" rx="2.2"/><path d="M7 8 17 3"/><circle cx="15.5" cy="14.2" r="2.6"/><path d="M6.5 12.2h4M6.5 15.6h4"/>',
  end: '<path d="M6 5.5v13l9-6.5z"/><path d="M18.5 5.5v13"/>',
  heart: '<path d="M12 20.2S4 15.1 4 9.4a4.4 4.4 0 0 1 8-2.5 4.4 4.4 0 0 1 8 2.5c0 5.7-8 10.8-8 10.8z"/>',
  book: '<path d="M4.5 5.5a2 2 0 0 1 2-2H19v15H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 20.5v-15"/><path d="M9 8h6.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sound: '<path d="M4 9.5v5h3.5l4.5 4V5.5l-4.5 4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a7.6 7.6 0 0 1 0 11"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M6.5 11a5.5 5.5 0 0 0 11 0"/><path d="M12 16.5V20"/><path d="M8.5 20h7"/>',
  mute: '<path d="M4 9.5v5h3.5l4.5 4V5.5l-4.5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  share: '<path d="M12 3v12"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/><path d="M5 12.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  route: '<path d="M4 19 10 5l4 10 6-10"/>',
  shield: '<path d="M12 3 19.5 6v5.6c0 4.6-3.2 8.2-7.5 9.4-4.3-1.2-7.5-4.8-7.5-9.4V6z"/>',
  cards: '<rect x="3.5" y="6" width="11" height="15" rx="2"/><path d="M8.5 6V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
  crown: '<path d="M3.5 18.5h17L19 7.5l-4.5 4L12 5l-2.5 6.5-4.5-4z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6"/>',
  unzoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.5 10.5h6"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  chat: '<path d="M4 5.5h16v10.5H9.5L5 20v-4H4z"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.8 12.6a9.2 9.2 0 0 1 12.4 0"/><path d="M9 16.1a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="19.2" r="1" fill="currentColor"/>',
  guards: '<path d="M12 3 19.5 6v5.6c0 4.6-3.2 8.2-7.5 9.4-4.3-1.2-7.5-4.8-7.5-9.4V6z"/><path d="m9 12 2.2 2.2L15.5 9.8"/>',
  convoy: '<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.5v2.5h-7"/><circle cx="6.5" cy="17.2" r="1.8"/><circle cx="16.5" cy="17.2" r="1.8"/>',
  drop: '<path d="M4 9.5a8 6.5 0 0 1 16 0z"/><path d="M4 9.5l6 7M20 9.5l-6 7M12 9.5v7"/><rect x="9.5" y="16.5" width="5" height="4.5" rx=".8"/>',
  market: '<circle cx="9" cy="9" r="5.5"/><path d="M15.2 6.6A5.5 5.5 0 1 1 11.4 17"/><path d="M9 6.8v4.4M7.4 8.2h3.2"/>',
  block: '<path d="M4.5 21V8.5l7.5-5 7.5 5V21z"/><path d="M9.5 21v-5h5v5"/><path d="M8.5 11h2M13.5 11h2"/>',
  bolt: '<path d="M13.2 2.5 5 13.4h6.2l-1.1 8.1 8.4-11.2h-6.3l1-7.8z"/>',
  home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  box: '<path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  map: '<path d="M3.5 6.5 9 4l6 2.5 5.5-2.5v13.5L15 20l-6-2.5-5.5 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  cube: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  rotate: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 4v4.2h-4.2"/>',
  download: '<path d="M12 3.5v11.5M7 10.5l5 5 5-5M4.5 19.5h15"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.8 14c2.4.1 4.1 1.8 4.7 4.6"/>',
  center: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  // Night Shift: events and Night cards
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>',
  flashlight: '<path d="M4 8.5h7l2.5 2v3L11 15.5H4z"/><path d="M13.5 10.5 20 7v10l-6.5-3.5"/><path d="M7 12h1"/>',
  storm: '<path d="M7 16.5a4.5 4.5 0 1 1 1.2-8.8A5.5 5.5 0 0 1 18.5 9a3.8 3.8 0 0 1-.5 7.5"/><path d="m12.5 13-2 4h3l-2 4"/>',
  fog: '<path d="M4 8h12M7 12h13M4 16h11M8 20h9"/>',
  siren: '<path d="M6.5 18v-5.5a5.5 5.5 0 0 1 11 0V18"/><path d="M4.5 18h15v2.5h-15z"/><path d="M12 3.5v2M5 6l1.4 1.4M19 6l-1.4 1.4"/>',
  smoke: '<path d="M6 19c-2 0-3-1.5-3-3s1.5-3 3-3c0-2.5 2-4 4-4 1.5-3 6-3 7.5 0 2 0 3.5 1.5 3.5 3.5s-1.5 3.5-3.5 3.5H9"/><path d="M8 19h9"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  glass: '<rect x="4.5" y="4" width="15" height="16" rx="1"/><path d="M11 11 6.5 6.5M11 11l6.5-4M11 11l5 8M11 11l-4 7"/>',
};

// Painted icons (public/assets/ui/ic-*.webp) replace the line icon where one exists.
const PAINTED = new Set(['fuel', 'parts', 'water', 'food', 'power', 'dead', 'dice', 'build', 'trade', 'radio', 'end', 'cards', 'crown', 'shield', 'route']);
const uiBase = () => (typeof window !== 'undefined' && window.GD_UI) || 'assets/ui/';

export function icon(name, cls = '') {
  if (PAINTED.has(name) && !cls.includes('line')) return `<img class="ic img ${cls}" src="${uiBase()}ic-${name}.webp" alt="" aria-hidden="true" decoding="async">`;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.box}</svg>`;
}

// The raw path data, for drawing on the board.
export const ICON_PATHS = P;
