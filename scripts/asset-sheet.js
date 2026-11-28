// Builds dist/asset-sheet.html: every piece of art in the game, drawn by the
// game's own code (so the sheet can't drift from what players see).
//   node scripts/asset-sheet.js [rules=base]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRules } from '../public/js/shared/rules/index.js';
import { PLAYER_COLORS } from '../public/js/shared/board.js';
import { createGame, act, actors, viewFor } from '../public/js/shared/engine.js';
import { botAction } from '../public/js/shared/bot.js';
import { boardSVG, tileSVG, defsFor, chip, portBadgeSVG, campSVG, strongholdSVG, raidersSVG, routeSVG } from '../public/js/ui/boardView.js';
import { icon } from '../public/js/ui/icons.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const R = getRules(process.argv[2] || 'base');
const css = fs.readFileSync(path.join(ROOT, 'public/css/style.css'), 'utf8');
const svg = (vb, body, cls = '') => `<svg class="board ${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

// ---- zones
const sampleNums = [8, 5, 9, 6, 10, 4, 11, 3];
let k = 0;
const zones = Object.entries(R.zones).map(([id, z], i) => {
  const t = { zone: id, res: z.makes, num: z.makes ? sampleNums[k++ % sampleNums.length] : 0 };
  const extra = z.raiders ? `<g class="raiders" transform="translate(0,-13)">${raidersSVG()}</g>` : '';
  return `<figure class="zone">${svg('-58 -54 116 108', `<g class="tile">${tileSVG(R, t, i + 2, { held: !!z.raiders })}</g>${extra}`)}
    <figcaption><b>${z.name}</b><span>${z.makes ? `makes ${R.resources[z.makes].name}` : 'makes nothing · Raiders start here'}</span></figcaption></figure>`;
}).join('');

// ---- crews: route, camp, stronghold in every color, with their light
const crews = PLAYER_COLORS.map((c) => `<figure class="crew">${svg('-70 -44 210 88', `
  <rect x="-70" y="-44" width="210" height="88" fill="#191c23"/>
  <circle cx="0" cy="4" r="62" fill="url(#light-${c.id})" style="mix-blend-mode:screen"/>
  <circle cx="105" cy="4" r="80" fill="url(#light-${c.id})" style="mix-blend-mode:screen"/>
  <g filter="url(#glow)">${routeSVG(-58, 22, -22, 4, c.hex)}</g>
  <g filter="url(#glow)" transform="translate(0,4)">${campSVG(c.hex)}</g>
  <g filter="url(#glow)" transform="translate(105,4) scale(1.15)">${strongholdSVG(c.hex)}</g>`)}
  <figcaption><b>${c.name}</b><span>route · ${R.pieces.camp.name.toLowerCase()} · ${R.pieces.stronghold.name.toLowerCase()}</span></figcaption></figure>`).join('');

// ---- tokens
const nums = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map((n) => svg('-18 -18 36 36', chip(n, false).replace('transform="translate(0,14)"', ''), 'tok')).join('');
const ports = ['any', ...R.res].map((p) => svg('-27 -15 54 30', `<g class="port">${portBadgeSVG(R, p)}</g>`, 'portsvg')).join('');

// ---- cards and controls (the real UI classes)
const hand = R.res.map((r, n) => `<div class="rcard" style="--rc:${R.resources[r].color}">${icon(R.resources[r].icon)}<b>${[3, 1, 2, 0, 4][n % 5]}</b><small>${R.resources[r].name}</small></div>`).join('');
const radio = Object.values(R.cards).map((c) => `<div class="rc-row"><div class="rc-ic">${icon(c.icon)}</div><div class="rc-info"><b>${c.name}</b><small>${c.text}</small></div></div>`).join('');
const PIP = { 1: [[12, 12]], 2: [[7, 7], [17, 17]], 3: [[7, 7], [12, 12], [17, 17]], 4: [[7, 7], [17, 7], [7, 17], [17, 17]], 5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]], 6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]] };
const dice = [1, 2, 3, 4, 5, 6].map((n) => `<svg class="die" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5"/>${PIP[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join('')}</svg>`).join('');

// ---- a real mid-game board: 4 CPU crews play until round 9
let s = createGame(['Aaron', 'Taj', 'Volt', 'Juice'].map((name, i) => ({ id: `p${i}`, name, isBot: true, color: PLAYER_COLORS[i].id })), { rules: R.id, seed: 2026 });
for (let n = 0; n < 3000 && s.status === 'playing' && s.round < 9; n++) {
  const j = actors(s).find((x) => botAction(s, s.players[x].id));
  if (j === undefined) break;
  s = act(s, s.players[j].id, botAction(s, s.players[j].id)).state;
}
const board = boardSVG(viewFor(s, 'p0'), {});

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Grid Down: style sheet</title><style>${css}
body { padding: 0; }
.sheet-page { max-width: 560px; margin: 0 auto; padding: 22px 16px 40px; }
.sheet-page section { margin: 0 0 26px; padding: 16px; border-radius: 18px; background: rgba(16, 18, 24, .92); border: 1px solid var(--line); }
.sheet-page h2 { margin: 0 0 4px; font: 900 22px var(--display); letter-spacing: .06em; color: var(--amber); text-transform: uppercase; }
.sheet-page .sub { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; }
.zones { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
figure { margin: 0; }
.zone svg { width: 100%; display: block; }
figcaption { text-align: center; font-size: 12.5px; line-height: 1.3; margin-top: 4px; }
figcaption b { display: block; font-size: 13.5px; }
figcaption span { color: var(--muted); }
.crews { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.crew svg { width: 100%; display: block; border-radius: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.tok { width: 44px; height: 44px; }
.portsvg { width: 70px; height: 39px; }
.raid { width: 92px; height: 92px; }
.hand { padding: 0; margin-bottom: 12px; }
.card-list { gap: 8px; }
.dice { position: static; display: flex; gap: 8px; }
.die { width: 34px; height: 34px; }
.boardbox { height: 640px; border-radius: 14px; overflow: hidden; background: #07080b; }
.boardbox svg { width: 100%; height: 100%; display: block; }
.logo { margin: 12px 0 2px; }
.ui-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
</style></head><body>
<svg width="0" height="0" style="position:absolute">${defsFor(R)}</svg>
<div class="sheet-page">
<section id="s-brand">
  <div class="tape"><span>CITYWIDE OUTAGE</span><span>DAY ONE</span></div>
  <h1 class="logo"><span class="g1">GRID</span><span class="g2">DOWN</span></h1>
  <p class="sub">Style sheet · ${R.name}. Night city, power out, neon light where the crews rebuild. Everything here is drawn by the game's own code.</p>
  <div class="ui-row"><button class="btn primary">${icon('dice')} Roll dice</button><button class="btn">${icon('build')} Build</button></div>
  <div class="status mine" style="margin:10px 0 0;--pc:#ff3355"><i class="dot"></i><span class="st-text"><b>Your turn.</b> Roll the dice</span></div>
</section>
<section id="s-zones"><h2>Zones</h2><p class="sub">Each zone pays out its resource when its number is rolled.</p><div class="zones">${zones}</div></section>
<section id="s-crews"><h2>Crews</h2><p class="sub">Supply route, ${R.pieces.camp.name.toLowerCase()}, ${R.pieces.stronghold.name.toLowerCase()}. Buildings light up the city around them.</p><div class="crews">${crews}</div></section>
<section id="s-tokens"><h2>Raiders, numbers, trading posts</h2><p class="sub">Red numbers (6 and 8) come up most. The dots show the odds.</p>
  <div class="row">${svg('-36 -36 72 72', `<g class="raiders">${raidersSVG()}</g>`, 'raid')}<div class="row" style="flex:1">${nums}</div></div>
  <p class="sub" style="margin:14px 0 8px">Trading posts: ${R.config.anyPortRate} for 1 on anything, or ${R.config.portRate} for 1 on one resource.</p><div class="row">${ports}</div></section>
<section id="s-cards"><h2>Cards and dice</h2><p class="sub">Resource cards in your hand, and the ${R.cardName.toLowerCase()}s.</p>
  <div class="hand" style="--n:${R.res.length}">${hand}</div>
  <div class="card-list">${radio}</div>
  <div class="dice" style="margin-top:14px">${dice}</div></section>
<section id="s-board"><h2>The city, mid-game</h2><p class="sub">Four crews, round ${s.round}.</p><div class="boardbox">${board}</div></section>
</div></body></html>`;

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const out = path.join(ROOT, `dist/asset-sheet${R.id === 'base' ? '' : `-${R.id}`}.html`);
fs.writeFileSync(out, html);
console.log(`wrote ${out}`);
