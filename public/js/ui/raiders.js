// Raiders mode screens: the strip (the Boss, hideouts held, the next raider turn), the
// Raiders part of the Build sheet (tear down a hideout, put up a roadblock), the raider
// card as it's drawn, and the results when the gang takes the city.
// Plain HTML builders; main.js sends the moves. Rules: shared/raiders.js.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { colorHex } from '../shared/board.js';
import { topoOf, canPay } from '../shared/engine.js';
import { artImg, hasArt, art } from './art.js';
import {
  RAID_CARDS, RAID_EVERY, ROADBLOCKS, BOUNTY, ROADBLOCK_COST, maxFor,
  takedownSpots, roadblockSpots, takedownCost, costLine,
} from '../shared/raiders.js';

export const rdOn = (v) => !!(v && v.mode === 'raiders' && v.rd);

// The pick modes main.js puts the board in.
export const RD_MODES = ['rd-down', 'rd-block'];

// Where a pick can go, for the board.
export function rdSpots(v, mode) {
  if (!rdOn(v) || v.me < 0) return [];
  const T = topoOf(v);
  if (mode === 'rd-down') return takedownSpots(v, T, v.me);
  if (mode === 'rd-block') return v.rd.left[v.me] > 0 ? roadblockSpots(v, T, v.me) : [];
  return [];
}

// The hint on the Practice screen: how many hideouts lose the game, for that map and table.
export function rdMaxHint(R, crews) {
  const lairs = Object.values(R.zones).filter((z) => z.raiders).reduce((a, z) => a + (z.count || 0), 0) || 1;
  return maxFor(lairs, crews);
}

const cardPic = (k, cls) => (RAID_CARDS[k] ? artImg(RAID_CARDS[k].art, cls, RAID_CARDS[k].name) : '');
export const rdCardFace = (k) => {
  const c = RAID_CARDS[k];
  const u = c && art(c.art);
  return u ? `<img src="${u}" alt="">` : `<span class="fxic rd-fxic">${icon('dead')}<b>${c ? esc(c.name) : ''}</b></span>`;
};
export const rdCardBack = () => {
  const u = art('card-back-raider');
  return u ? `<img src="${u}" alt="">` : `<span class="fxic rd-fxic">${icon('dead')}</span>`;
};

// ------------------------------------------------------------------ the strip

export function rdStrip(v) {
  if (!rdOn(v) || !v.rd.max) return '';
  const rd = v.rd;
  const n = rd.hideouts.length;
  const pct = Math.min(100, Math.round((100 * n) / rd.max));
  const hot = rd.max - n <= 2;
  const boss = artImg('card-role-boss', 'rd-boss-art', 'The Boss');
  const last = rd.drawn && RAID_CARDS[rd.drawn];
  const hide = hasArt('ic-hideout') ? artImg('ic-hideout', 'rd-ic') : icon('dead');
  const blk = hasArt('ic-roadblock') ? artImg('ic-roadblock', 'rd-ic') : icon('ban');
  const left = v.me >= 0 ? rd.left[v.me] : null;
  return `<button class="rd-boss${boss ? ' has-art' : ''}" data-act="rd-info" title="The Raider gang">${boss || icon('dead')}<span>${last ? `Last: <b>${esc(last.name)}</b>` : '<b>The Boss</b>'}</span></button>
    <div class="rd-hold${hot ? ' hot' : ''}" title="Hideouts the gang holds. At ${rd.max} they take the city.">${hide}<span class="rd-hold-l"><b>${n}</b>/${rd.max}</span><i class="ns-bar rd-bar"><i style="width:${pct}%"></i></i></div>
    <span class="rd-clock${rd.clock <= 1 ? ' soon' : ''}" title="Crew turns until the gang moves">${icon('dice')}<span>${rd.clock <= 1 ? '<b>Raid next</b>' : `Raid in <b>${rd.clock}</b>`}</span></span>
    ${rd.armor ? `<span class="rd-armor" title="Ammo Cache: tearing down costs ${rd.armor} more Parts">${icon('shield')}<b>+${rd.armor}</b></span>` : ''}
    ${left !== null ? `<span class="rd-left" title="Your roadblocks left">${blk}<b>${left}</b></span>` : ''}`;
}

// ------------------------------------------------------------------ the Build sheet

// Two rows under the usual ones. chips(cost, hand) and short(cost, hand) come from main.js.
export function rdBuildRows(v, R, chips, short) {
  if (!rdOn(v) || v.me < 0) return '';
  const h = v.players[v.me].hand;
  const down = { k: 'rd-down', name: 'Tear down a hideout', pts: `+${BOUNTY} point`, cost: takedownCost(v), spots: rdSpots(v, 'rd-down').length, left: 1 };
  const block = { k: 'rd-block', name: 'Roadblock', pts: 'the gang can\'t move in', cost: ROADBLOCK_COST, spots: rdSpots(v, 'rd-block').length, left: v.rd.left[v.me] };
  const why = (r) => {
    if (r.left <= 0) return 'All used';
    if (!r.spots) return r.k === 'rd-down' ? 'None near' : 'No zone';
    if (!canPay(h, r.cost)) return 'Need cards';
    return '';
  };
  const pic = (k) => (k === 'rd-down' ? artImg('ic-hideout', 'rd-bpic') || icon('dead') : artImg('ic-roadblock', 'rd-bpic') || icon('ban'));
  const help = (r, no) => {
    if (no === 'None near') return '<small class="why">A hideout has to touch one of your camps or routes. The Boss\'s lair can\'t be torn down.</small>';
    if (no === 'No zone') return '<small class="why">Roadblocks go on a zone next to your camps with no hideout on it.</small>';
    if (no === 'Need cards') return `<small class="why">Short ${short(r.cost, h)}. Tap <b>Trade</b> to get them.</small>`;
    return '';
  };
  return `<p class="label rd-label">${icon('dead')} The Raider gang</p>
  <div class="build-list rd-build">${[down, block].map((r) => {
    const no = why(r);
    return `<div class="build-row${no ? ' off' : ''}">
      <div class="bpic rd-pic">${pic(r.k)}</div>
      <div class="binfo"><b>${r.name}</b><small>${r.pts}${r.k === 'rd-block' ? ` · ${r.left} left` : ''}</small>
        <div class="bcost">${chips(r.cost, h)}</div>${help(r, no)}</div>
      <button class="btn ${no ? '' : 'primary'}" data-act="pick-build" data-k="${r.k}" ${no ? 'disabled' : ''}>${no ? esc(no) : r.k === 'rd-down' ? 'Tear down' : 'Block'}</button>
    </div>`;
  }).join('')}</div>`;
}

// ------------------------------------------------------------------ the gang, up close

export function rdInfoSheet(v, R) {
  const rd = v.rd;
  const last = rd.drawn && RAID_CARDS[rd.drawn];
  const boss = artImg('card-role-boss', 'rd-info-boss', 'The Boss');
  return `<h2>The Raider gang</h2>
    <div class="rd-info-top">${boss}<div>
      <p>The gang holds <b>${rd.hideouts.length}</b> hideout${rd.hideouts.length === 1 ? '' : 's'}. At <b>${rd.max}</b> they take the city and every crew loses.</p>
      <p>${rd.clock <= 1 ? 'The Boss moves <b>after this turn</b>.' : `The Boss moves in <b>${rd.clock}</b> crew turns.`} ${rd.deckCount} card${rd.deckCount === 1 ? '' : 's'} left in the Raider deck.</p>
      ${rd.armor ? `<p>Ammo Cache: tearing down a hideout costs <b>${rd.armor} more Parts</b> until someone does it.</p>` : ''}
    </div></div>
    ${last ? `<p class="label">Last card</p><div class="rd-last">${cardPic(rd.drawn, 'rd-last-art')}<div><b>${esc(last.name)}</b><small>${esc(last.text)}</small></div></div>` : ''}
    <p class="label">What you can do on your turn</p>
    <ul class="rd-list">
      <li><b>Tear down</b> a hideout that touches your camps or routes for ${esc(costLine(R, takedownCost(v)))}. +${BOUNTY} point each.</li>
      <li>Put up a <b>Roadblock</b> on a zone next to your camps for ${esc(costLine(R, ROADBLOCK_COST))}. The gang can never move in there. ${ROADBLOCKS} each.</li>
    </ul>
    <p class="muted small">Both are under <b>Build</b>.</p>`;
}

// What the Boss's card did, in a line (for the banner).
export function rdCardLine(v, e, name) {
  const c = RAID_CARDS[e.card];
  if (!c) return '';
  const lost = Object.entries(e.lost || {}).map(([j, n]) => `${name(+j)} −${n}`);
  if (e.card === 'scrap' || (e.card === 'burn' && !e.burned)) return e.spread !== null && e.spread !== undefined ? 'A new hideout goes up.' : 'Nowhere left to spread.';
  if (e.card === 'burn') return `${name(e.burned.p)} lost a supply route.`;
  if (e.card === 'ammo') return `Tearing down now costs ${e.armor} more Parts.`;
  if (lost.length) return lost.join(' · ');
  return 'Nobody had anything to give up.';
}

// ------------------------------------------------------------------ the results

export function rdOverHead(v, face) {
  const rd = v.rd;
  const splash = artImg('splash-raiders-win', 'over-splash');
  return `<div class="over-head rd-over${splash ? ' has-art' : ''}">${splash}
      <div class="tape"><span>CITY TAKEN</span></div>
      <h2>The Raiders win</h2><p>The gang held ${rd.hideouts.length} hideouts and took the city. Every crew loses.</p>
    </div>
    <div class="standings">${v.players.map((p, j) => ({ p, j })).sort((a, b) => b.p.points - a.p.points).map(({ p, j }) => `<div class="stand" style="--pc:${colorHex(p.color)}">${face(p)}<b class="nm">${esc(p.name)}</b><small>${rd.bounty[j] || 0} hideout${rd.bounty[j] === 1 ? '' : 's'} torn down</small><b class="pts">${p.points}</b></div>`).join('')}</div>`;
}

// A crew won a Raiders game: how many hideouts each tore down, for the standings line.
export const rdTag = (v, j) => (rdOn(v) && v.rd.bounty[j] ? ` · ${v.rd.bounty[j]} hideout${v.rd.bounty[j] === 1 ? '' : 's'} torn down` : '');

// ------------------------------------------------------------------ rules

export function rdRulesHTML(v, R) {
  const max = v && v.rd ? v.rd.max : 7;
  const cards = Object.values(RAID_CARDS).map((c) => `<b>${c.name}</b>: ${c.text}`).join(' · ');
  return `<section class="rsec rd-rules"><h3>Raiders</h3>
    <p>Same city and same race to the points, but a <b>Raider gang</b> run by the game is moving in. Every crew is against it, and still against each other.</p>
    <ul>
      <li>The gang starts with a hideout on the <b>Dead Zone</b>, the Boss's lair. A zone with a hideout <b>pays nobody</b>.</li>
      <li>Every ${RAID_EVERY} crew turns the <b>Boss</b> draws a Raider card: ${cards}. Every few raider turns the gang also grows a new hideout on its own.</li>
      <li>On your turn, under <b>Build</b>: <b>tear down</b> a hideout that touches your camps or routes (${esc(costLine(R, takedownCost(v || { rd: null })))}) for <b>+${BOUNTY} point</b>, or put up a <b>Roadblock</b> on a zone next to your camps (${esc(costLine(R, ROADBLOCK_COST))}) so the gang can never move in. ${ROADBLOCKS} roadblocks each. The lair can't be torn down.</li>
      <li>A 7 still sends the old Raiders token as usual.</li>
      <li>The first crew to the points wins. If the gang holds <b>${max}</b> hideouts at once, they take the city and <b>every crew loses</b>.</li>
    </ul></section>`;
}
