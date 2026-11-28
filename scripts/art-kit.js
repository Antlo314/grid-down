// Builds the art kit from art/kit.js:
//   art/ART-KIT.md          (for the project and AI coding tools)
//   dist/art-kit.html       (phone-friendly page with copy buttons)
//   node scripts/art-kit.js

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOK, TRIPO, CARDS, tripoPrompt, tripoNegative, cardPrompt } from '../art/kit.js';
import { icon } from '../public/js/ui/icons.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const groups = (list) => list.reduce((m, x) => ((m[x.group] ||= []).push(x), m), {});
const slug = (f) => f.replace(/\.(glb|png)$/, '');
const modelIcon = { 'zone-fuel.glb': 'fuel', 'zone-parts.glb': 'parts', 'zone-water.glb': 'water', 'zone-food.glb': 'food', 'zone-power.glb': 'power', 'zone-dead.glb': 'dead', 'piece-camp.glb': 'home', 'piece-stronghold.glb': 'block', 'raiders.glb': 'shield', 'trading-post.glb': 'trade', 'prop-streetlight.glb': 'bolt', 'prop-wreck.glb': 'convoy' };
const modelColor = { 'zone-fuel.glb': '#c2652a', 'zone-parts.glb': '#7d8b99', 'zone-water.glb': '#4f7f9e', 'zone-food.glb': '#6b8a4a', 'zone-power.glb': '#c9a227', 'zone-dead.glb': '#b0473b' };

// ---------------------------------------------------------------- markdown

function markdown() {
  const L = [];
  L.push('# Grid Down art kit', '', LOOK.summary, '', '## The look', '');
  for (const r of LOOK.rules) L.push(`- ${r}`);
  L.push('', `Palette: ${LOOK.palette.map(([n, h]) => `${n} \`${h}\``).join(' · ')}`, '');
  L.push(`Do: ${LOOK.do.join('; ')}.`, '', `Don't: ${LOOK.dont.join('; ')}.`, '');

  L.push('## 3D models (Tripo)', '', '| Setting | Value |', '| --- | --- |');
  for (const [k, v] of TRIPO.settings) L.push(`| ${k} | ${v} |`);
  L.push('', 'Keeping them one set:', '');
  TRIPO.consistency.forEach((c, i) => L.push(`${i + 1}. ${c}`));
  L.push('', 'Negative prompt (every model except Raiders):', '', '```', TRIPO.negative, '```', '');
  for (const [g, list] of Object.entries(groups(TRIPO.models))) {
    L.push(`### ${g}`, '');
    for (const m of list) {
      L.push(`**${m.name}**${m.makes ? ` (makes ${m.makes})` : ''}: save as \`public/assets/models/${m.file}\`, face limit ${m.faces.toLocaleString('en-US')}${m.glow ? `, glow: ${m.glow}` : ''}`);
      if (m.note) L.push('', m.note);
      L.push('', '```', tripoPrompt(m), '```');
      if (m.people) L.push('', 'Negative prompt for this one:', '', '```', tripoNegative(m), '```');
      L.push('');
    }
  }
  L.push('What the game does for you:', '');
  for (const g of TRIPO.gameDoes) L.push(`- ${g}`);
  L.push('', 'Optional cleanup in Blender:', '');
  TRIPO.cleanup.forEach((c, i) => L.push(`${i + 1}. ${c}`));

  L.push('', '## Card images (Dreamina, Image 5.0 / Seedream 5.0)', '', '| Setting | Value |', '| --- | --- |');
  for (const [k, v] of CARDS.settings) L.push(`| ${k} | ${v} |`);
  L.push('', 'Keeping them one set:', '');
  CARDS.consistency.forEach((c, i) => L.push(`${i + 1}. ${c}`));
  L.push('', 'Negative prompt:', '', '```', CARDS.negative, '```', '');
  L.push('Card layout: 2:3 art fills the whole card. The game adds a type badge top left and the name (plus the card text on radio cards) over a dark band across the bottom third.', '');
  for (const [g, list] of Object.entries(groups(CARDS.cards))) {
    L.push(`### ${g}`, '');
    for (const c of list) {
      L.push(`**${c.name}**: save as \`public/assets/cards/${c.file}\`${c.ratio ? `, aspect ${c.ratio}` : ', aspect 2:3'}${c.master ? ', style master (no reference image)' : ', upload the master as reference'}`);
      if (c.note) L.push('', c.note);
      L.push('', '```', cardPrompt(c), '```', '');
    }
  }
  L.push('## Where the files go', '', '- Models: `public/assets/models/` (GLB), names exactly as above.', '- Cards: `public/assets/cards/` (PNG), names exactly as above. Card ids match the rules pack, so an expansion\'s new cards follow the same pattern: `card-<id>.png`.', '- Until a file exists, the game keeps using its built-in drawings.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------- page

function promptCard(key, title, meta, note, text, ic, color, negKey) {
  return `<article class="pc">
  <div class="pc-head"><span class="pc-ic" style="--c:${color}">${icon(ic)}</span><div><h3>${esc(title)}</h3><p class="meta">${meta}</p></div></div>
  ${note ? `<p class="note">${esc(note)}</p>` : ''}
  <div class="ptext" id="t-${key}">${esc(text)}</div>
  <div class="pc-actions"><button class="copy" data-copy="${key}">Copy prompt</button>${negKey ? `<button class="copy ghost" data-copy="${negKey}">Copy negative</button>` : ''}</div>
</article>`;
}

function cardFrame(c, kind) {
  const color = c.color || '#ffb020';
  if (kind === 'back') {
    return `<figure class="cf-wrap"><div class="cardf back" style="--c:${color}"><div class="art"><span class="ghost">${icon('radio')}</span></div><div class="logo"><b>GRID</b><b>DOWN</b></div></div><figcaption>Card back<br><small>logo added by the game</small></figcaption></figure>`;
  }
  return `<figure class="cf-wrap"><div class="cardf" style="--c:${color}">
    <div class="art"><span class="ghost">${icon(c.icon || 'radio')}</span><small>your art</small></div>
    <span class="badge">${icon(c.icon || 'radio')}</span>${kind === 'bonus' ? '<span class="pts">+2</span>' : ''}
    <div class="band"><b>${esc(c.name)}</b>${kind === 'resource' ? '' : `<small>${kind === 'bonus' ? (c.file.includes('army') ? '3+ Guards played' : '5+ routes in a row') : 'Chase the Raiders and take a card.'}</small>`}</div>
    <div class="safe"><span>text area</span></div>
  </div><figcaption>${kind === 'resource' ? 'Resource card' : kind === 'bonus' ? 'Bonus card' : 'Radio card'}</figcaption></figure>`;
}

function page() {
  const texts = { 'neg-tripo': TRIPO.negative, 'neg-tripo-people': TRIPO.negative.replace('people, ', ''), 'neg-cards': CARDS.negative };
  const modelGroups = Object.entries(groups(TRIPO.models)).map(([g, list]) => `<h3 class="grp">${esc(g)}</h3>${list.map((m) => {
    const key = slug(m.file);
    texts[key] = tripoPrompt(m);
    const meta = [m.makes ? `makes ${esc(m.makes)}` : '', `<code>${esc(m.file)}</code>`, `${m.faces.toLocaleString('en-US')} faces`, m.glow ? `glow: ${esc(m.glow)}` : '', m.master ? '<b class="master">style master</b>' : ''].filter(Boolean).join(' · ');
    return promptCard(key, m.name, meta, m.note, texts[key], modelIcon[m.file] || 'box', modelColor[m.file] || '#ffb020', m.people ? 'neg-tripo-people' : 'neg-tripo');
  }).join('')}`).join('');
  const cardGroups = Object.entries(groups(CARDS.cards)).map(([g, list]) => `<h3 class="grp">${esc(g)}</h3>${list.map((c) => {
    const key = slug(c.file);
    texts[key] = cardPrompt(c);
    const meta = [`<code>${esc(c.file)}</code>`, `aspect ${c.ratio || '2:3'}`, c.master ? '<b class="master">style master</b>' : 'reference: your master card'].join(' · ');
    return promptCard(key, c.name, meta, c.note, texts[key], c.icon || (c.keyart ? 'map' : 'cards'), c.color || '#ffb020', 'neg-cards');
  }).join('')}`).join('');
  const fuel = CARDS.cards.find((c) => c.file === 'card-fuel.png');
  const guards = CARDS.cards.find((c) => c.file === 'card-guards.png');
  const crew = CARDS.cards.find((c) => c.file === 'card-bonus-army.png');
  const list = (arr, tag = 'ul') => `<${tag}>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</${tag}>`;
  const table = (rows) => `<div class="settings">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Grid Down Art Kit</title>
<style>
/* VOICE: a production binder for one board game's art: direct, practical, calm.
   IDEA: the art bible a studio hands its modelers and illustrators.
   PICTURE: the card template frames and the palette swatches.
   COLOUR and TYPE: night asphalt ground, warm lamp amber as the one accent; system sans with condensed titles.
   LAYOUT: one column of sections, section links up top, prompt cards with copy buttons. */
:root { color-scheme: dark; --bg: #0a0b0e; --panel: #13161c; --panel2: #1a1d24; --line: rgba(255,255,255,.09); --ink: #e9ecf2; --muted: #98a0ae; --amber: #ffb020; --warm: #ffc76b;
  --display: "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Impact, sans-serif; }
* { box-sizing: border-box; min-width: 0; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; overflow-x: clip; }
.wrap { max-width: 760px; margin: 0 auto; padding: 0 max(16px, env(safe-area-inset-left)) 48px; }
.hero { padding: calc(28px + env(safe-area-inset-top)) 0 18px; }
.tape { display: inline-block; padding: 5px 14px; background: var(--amber); background-image: repeating-linear-gradient(-45deg, transparent 0 12px, rgba(0,0,0,.14) 12px 24px); color: #0b0b0b; font: 800 12px/1.2 var(--display); letter-spacing: .18em; transform: rotate(-1.4deg); }
h1 { font: 900 clamp(38px, 9vw, 52px)/1.02 var(--display); margin: 14px 0 8px; text-wrap: balance; }
h1 span { color: var(--amber); }
.lead { color: #c9ced8; margin: 0 0 16px; max-width: 62ch; }
nav { display: flex; gap: 8px; flex-wrap: wrap; }
nav a { color: var(--ink); text-decoration: none; padding: 8px 14px; border-radius: 999px; background: var(--panel2); border: 1px solid var(--line); font-weight: 600; font-size: 14px; min-height: 40px; display: inline-flex; align-items: center; }
section { margin-top: 28px; padding: 18px; border-radius: 18px; background: var(--panel); border: 1px solid var(--line); scroll-margin-top: 16px; }
h2 { font: 900 30px/1.05 var(--display); margin: 0 0 6px; letter-spacing: .02em; }
h3 { margin: 0; font-size: 17px; }
h3.grp { margin: 22px 0 10px; font: 800 15px var(--display); letter-spacing: .12em; text-transform: uppercase; color: var(--amber); }
.sub { color: var(--muted); margin: 0 0 14px; }
ul, ol { padding-left: 20px; margin: 8px 0 14px; } li { margin: 4px 0; }
.ic { width: 20px; height: 20px; flex: none; }
.palette { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; margin: 12px 0 16px; }
.sw { display: flex; gap: 10px; align-items: center; padding: 8px; border-radius: 12px; background: var(--panel2); font-size: 13px; }
.sw i { width: 34px; height: 34px; border-radius: 9px; flex: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
.sw small { display: block; color: var(--muted); font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11.5px; }
.dodont { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.dodont > div { padding: 12px 14px; border-radius: 12px; background: var(--panel2); }
.dodont b { display: block; margin-bottom: 4px; }
.dodont .yes b { color: #8fd18f; } .dodont .no b { color: #ff8a80; }
.dodont ul { margin: 0; padding-left: 18px; font-size: 14.5px; }
.settings { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; margin: 10px 0 14px; }
.settings div { padding: 10px 12px; border-radius: 12px; background: var(--panel2); }
.settings span { display: block; color: var(--muted); font-size: 12.5px; }
.settings b { font-size: 14.5px; font-weight: 650; }
.box { padding: 14px; border-radius: 14px; background: var(--panel2); border: 1px solid var(--line); margin: 12px 0; }
.box h3 { font-size: 15px; margin-bottom: 4px; }
.pc { padding: 14px; border-radius: 14px; background: var(--panel2); border: 1px solid var(--line); margin-bottom: 10px; }
.pc-head { display: flex; gap: 12px; align-items: center; }
.pc-ic { width: 42px; height: 42px; border-radius: 11px; display: grid; place-items: center; flex: none; color: var(--c); background: color-mix(in srgb, var(--c) 18%, #0c0e13); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); }
.pc-ic .ic { width: 22px; height: 22px; }
.meta { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
.meta code, code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px; color: var(--warm); overflow-wrap: anywhere; }
.master { color: var(--amber); }
.note { margin: 10px 0 0; font-size: 14px; color: #d8c79c; }
.ptext { margin: 10px 0; padding: 12px; border-radius: 10px; background: #0c0e13; border: 1px solid var(--line); font-size: 14px; line-height: 1.5; color: #d5dae3; white-space: pre-wrap; overflow-wrap: anywhere; }
.pc-actions { display: flex; gap: 8px; flex-wrap: wrap; }
button.copy { min-height: 44px; padding: 0 16px; border-radius: 11px; border: 0; background: linear-gradient(180deg, #ffc24a, #ff9a1a); color: #170d00; font-weight: 700; font-size: 15px; cursor: pointer; }
button.copy.ghost { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); }
button.copy.done { background: #2e7d4f; color: #fff; }
button:focus-visible, nav a:focus-visible { outline: 2px solid var(--amber); outline-offset: 2px; }
.frames { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 14px 0 6px; }
.cf-wrap { margin: 0; }
.cf-wrap figcaption { text-align: center; font-size: 13px; margin-top: 6px; color: var(--muted); line-height: 1.3; }
.cardf { position: relative; aspect-ratio: 2 / 3; border-radius: 14px; overflow: hidden; box-shadow: 0 12px 28px rgba(0,0,0,.55), inset 0 0 0 1px rgba(255,255,255,.14); }
.cardf .art { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(120% 80% at 50% 30%, color-mix(in srgb, var(--c) 40%, #1d2028), #101217 70%); }
.cardf .ghost { width: 46%; color: var(--c); opacity: .4; display: grid; }
.cardf .ghost .ic { width: 100%; height: auto; }
.cardf .art small { position: absolute; top: 12%; left: 0; right: 0; text-align: center; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.55); }
.cardf .badge { position: absolute; left: 7px; top: 7px; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: rgba(5,6,9,.78); color: var(--c); box-shadow: inset 0 0 0 1.5px var(--c); }
.cardf .badge .ic { width: 16px; height: 16px; }
.cardf .pts { position: absolute; right: 7px; top: 7px; padding: 2px 8px; border-radius: 999px; background: var(--amber); color: #160d00; font: 900 13px var(--display); }
.cardf .band { position: absolute; left: 0; right: 0; bottom: 0; height: 42%; padding: 10px; display: flex; flex-direction: column; justify-content: flex-end; gap: 2px; background: linear-gradient(transparent, rgba(5,6,9,.94) 48%); }
.cardf .band b { font: 900 15px/1.05 var(--display); letter-spacing: .05em; text-transform: uppercase; }
.cardf .band small { font-size: 10.5px; line-height: 1.3; color: #c3c9d4; }
.cardf .safe { position: absolute; left: 0; right: 0; bottom: 0; height: 33.4%; border-top: 1px dashed rgba(255,176,32,.7); pointer-events: none; }
.cardf .safe span { position: absolute; right: 6px; top: -9px; font-size: 9.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--amber); background: #101217; padding: 0 4px; }
.cardf.back .logo { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; font: 900 26px/.9 var(--display); }
.cardf.back .logo b:last-child { color: var(--amber); }
.files { width: 100%; border-collapse: collapse; font-size: 14.5px; margin: 8px 0 14px; }
.files td { padding: 9px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
.files td:first-child { white-space: nowrap; font-weight: 650; padding-right: 12px; }
@media (max-width: 600px) {
  .frames { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dodont { grid-template-columns: 1fr; }
  section { padding: 14px; }
  .files td:first-child { white-space: normal; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<div class="wrap">
<header class="hero">
  <span class="tape">ONE LOOK FOR EVERY MODEL AND CARD</span>
  <h1>Grid Down <span>art kit</span></h1>
  <p class="lead">${esc(LOOK.summary)}</p>
  <nav><a href="#look">The look</a><a href="#models">3D models (Tripo)</a><a href="#cards">Cards (Dreamina)</a><a href="#files">Where files go</a></nav>
</header>

<section id="look">
  <h2>The look</h2>
  ${list(LOOK.rules)}
  <div class="palette">${LOOK.palette.map(([n, h]) => `<div class="sw"><i style="background:${h}"></i><span>${esc(n)}<small>${h}</small></span></div>`).join('')}</div>
  <div class="dodont"><div class="yes"><b>Do</b>${list(LOOK.do)}</div><div class="no"><b>Don't</b>${list(LOOK.dont)}</div></div>
</section>

<section id="models">
  <h2>3D models in Tripo</h2>
  <p class="sub">Every prompt below already ends with the shared style, so all the models come out as one set.</p>
  ${table(TRIPO.settings)}
  <div class="box"><h3>Keeping them one set</h3>${list(TRIPO.consistency, 'ol')}</div>
  <div class="box"><h3>Negative prompt</h3><p class="sub" style="margin:0">Paste into Tripo's negative prompt field for every model. Raiders has its own (no "people").</p><div class="ptext" id="t-neg-tripo">${esc(TRIPO.negative)}</div><button class="copy ghost" data-copy="neg-tripo">Copy negative prompt</button></div>
  ${modelGroups}
  <div class="box"><h3>What the game does for you</h3>${list(TRIPO.gameDoes)}</div>
</section>

<section id="cards">
  <h2>Card images in Dreamina</h2>
  <p class="sub">Image 5.0 (Seedream 5.0). The art fills the whole card; the game adds the badge, the name and the text on a dark band across the bottom third.</p>
  <div class="frames">${cardFrame(fuel, 'resource')}${cardFrame(guards, 'radio')}${cardFrame(crew, 'bonus')}${cardFrame({ color: '#ffb020' }, 'back')}</div>
  ${table(CARDS.settings)}
  <div class="box"><h3>Keeping them one set</h3>${list(CARDS.consistency, 'ol')}</div>
  <div class="box"><h3>Negative prompt</h3><div class="ptext" id="t-neg-cards">${esc(CARDS.negative)}</div><button class="copy ghost" data-copy="neg-cards">Copy negative prompt</button></div>
  ${cardGroups}
</section>

<section id="files">
  <h2>Where the files go</h2>
  <table class="files">
    <tr><td>3D models</td><td><code>public/assets/models/</code> as .glb, named exactly like the cards above</td></tr>
    <tr><td>Card images</td><td><code>public/assets/cards/</code> as .png, named exactly like the cards above</td></tr>
    <tr><td>New expansion cards</td><td>Same pattern: <code>card-&lt;card id&gt;.png</code></td></tr>
    <tr><td>Missing files</td><td>The game keeps its built-in drawings until a file shows up</td></tr>
  </table>
  <div class="box"><h3>Optional cleanup in Blender</h3>${list(TRIPO.cleanup, 'ol')}</div>
</section>
</div>
<script>
{
  const TEXTS = ${JSON.stringify(texts).replace(/</g, '\\u003c')};
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove(); return ok;
    }
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button.copy');
    if (!b) return;
    const key = b.dataset.copy;
    const ok = await copyText(TEXTS[key] || '');
    const label = b.textContent;
    if (!ok) {
      const box = document.getElementById('t-' + key);
      if (box) { const r = document.createRange(); r.selectNodeContents(box); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      b.textContent = 'Selected: copy it';
    } else { b.textContent = 'Copied'; b.classList.add('done'); }
    setTimeout(() => { b.textContent = label; b.classList.remove('done'); }, 1600);
  });
}
</script>
</body>
</html>`;
}

fs.writeFileSync(path.join(ROOT, 'art/ART-KIT.md'), markdown());
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist/art-kit.html'), page());
console.log('wrote art/ART-KIT.md and dist/art-kit.html');
