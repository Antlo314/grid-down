// "How it works": a short text walkthrough that pops up at the start of every game
// (Classic or Night Shift), a page at a time, with Skip on every page. Plain HTML
// builders; main.js opens it (autoSheet) and turns the pages.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { artImg } from './art.js';
import { RAID_EVERY } from '../shared/raiders.js';

// A picture for the top of each Night Shift and Teams page (public/assets/tour/howto-*.webp).
// No picture for a page (or the file is missing): the page is text only, as before.
const NS_PICS = ['howto-ns-1', 'howto-ns-2', 'howto-ns-3', 'howto-ns-4', 'howto-ns-5', 'howto-ns-6', 'howto-ns-7', 'howto-ns-8'];
const TEAM_PICS = ['howto-team-1', 'howto-team-2', null, 'howto-team-4', 'howto-team-5', 'howto-team-6'];
const RAID_PICS = ['howto-raid-1', null, null, 'howto-raid-2', 'howto-raid-3', null];
const withPics = (pages, pics) => pages.map((p, k) => (pics[k] ? [p[0], p[1], pics[k]] : p));

// Pages for this game: [title, html]. R is the game's rules pack.
export function howtoPages(v, R) {
  const camp = esc(R.pieces.camp.name);
  const strong = esc(R.pieces.stronghold.name);
  const route = esc(R.pieces.route.name);
  const goal = v.winPoints || R.winPoints || 10;
  const limit = (R.config && R.config.raidLimit) || 7;
  const yourTurn = ['Your turn', `<p><b>Roll the dice.</b> Every zone with that number pays a card to each ${camp} touching it (a ${strong} gets 2).</p>
    <p>Then use the buttons at the bottom: <b>Build</b> (more routes and camps), <b>Trade</b> (swap with crews, or 4 for 1 with the supply; the 3:1 and 2:1 signs on the edge get you better deals) and <b>Cards</b>.</p>
    <p>Your turn ends by itself after a short wait, or tap <b>End turn</b>.</p>`];
  const raiders = ['Roll a 7: RAID', `<p>Nobody gets paid. Anyone holding more than ${limit} cards drops half.</p>
    <p>The roller moves the <b>Raiders</b> onto a zone (it stops paying) and takes a card from a crew camped there.</p>`];

  if (v.mode === 'nightshift' && v.ns) {
    const ns = v.ns;
    const role = ns.roles && v.me >= 0 ? ns.roles[v.me] : null;
    const roleLine = role === 'looter'
      ? '<p class="ht-role looter">You are a <b>LOOTER</b>. Keep it secret.</p>'
      : role === 'watch' ? '<p class="ht-role">You are the <b>NIGHT WATCH</b>, a crew who sees more at night.</p>'
        : role ? '<p class="ht-role">You are a <b>CREW</b>.</p>' : '';
    return withPics([
      ['Night Shift', `<p>Same city, same building and trading. But <b>${ns.roles && ns.roles.filter((r) => r === 'looter').length > 1 ? 'two crews are' : 'one crew is'} secretly a Looter</b>, out to keep the city dark.</p>
        ${roleLine}
        <p>Tap your role at the top any time to see it again, plus what you saw at night.</p>`],
      ['Getting set up', `<p>Everyone rolls to see who goes first. Then each crew places <b>2 ${camp}s</b>, each with a <b>${route}</b>.</p>`],
      yourTurn,
      ['The City Generator', `<p>The <b>generator</b> stands in the middle of the city. On your turn, tap <b>Feed</b> to put supplies in. Each one adds 1 Power (Power cells add 2).</p>
        <p>At <b>${ns.target}</b> the lights come on and the crews win. Everyone sees how much each crew feeds.</p>
        <p>At night it's the only light in the city. Camps right next to it are <b>in its light</b>: raiders there are easier to see.</p>`],
      ['Night cards', `<p>You start with a <b>Night card</b>, and every 5 Power you feed earns another (hold up to 3). Play one with your night move.</p>
        <p><b>Crews:</b> Flashlight (see where someone went) · Deadbolt (nobody can raid you) · Radio Tip (names someone who went out).</p>
        <p><b>Looters:</b> Smoke (nobody sees you) · Cut the Lights (patrols see nothing) · Fake Tip (frame someone).</p>`],
      ['When night falls', `<p>After everyone's turn, night falls, with an <b>event</b>: a full moon, a storm, fog, sirens, a supply drop or a power surge.</p>
        <p>Everyone picks a move in secret: <b>Guard</b> a camp or the generator (stops a raid there) · <b>Patrol</b> someone (see if they leave home) · <b>Rest</b> (+1 supply).</p>
        <p>Looters can also <b>Raid</b> a camp (takes 2 supplies) or <b>Sabotage</b> the generator. Tap a camp on the board to pick it.</p>`],
      ['Dawn and the vote', `<p>At dawn the narrator reads what happened, and a marker shows every camp that was hit. Say what you saw, or say nothing. <b>Anyone can lie.</b> Talk it over in chat or on the mic.</p>
        <p>Then vote someone off the grid, or skip. Most votes (more than the skips, no tie) is cut off and their role is shown.</p>`],
      ['How to win', `<p><b>Crews:</b> fill the generator, or cut off every Looter.</p>
        <p><b>Looters:</b> match the crews in number, or keep the city dark until night ${ns.nights} ends.</p>`],
    ], NS_PICS);
  }

  if (v.mode === 'raiders' && v.rd) {
    const rd = v.rd;
    const max = rd.max || 7;
    return withPics([
      ['Raiders', `<p>Same city, same race: <b>first crew to ${goal} points</b> wins. But a <b>Raider gang</b>, run by the game, is moving in.</p>
        <p>The gang's <b>Boss</b> holds the Dead Zone as a lair. Every ${RAID_EVERY} crew turns the Boss plays a Raider card: the gang spreads, takes a toll, burns a route or ambushes the leader.</p>`],
      ['Getting set up', `<p>Everyone rolls to see who goes first. Then each crew places <b>2 ${camp}s</b>, each with a <b>${route}</b>.</p>`],
      yourTurn,
      ['Tear them down', `<p>A zone with a <b>hideout</b> pays nobody. On your turn, open <b>Build</b> and <b>Tear down</b> a hideout that touches your ${camp}s or routes (Parts + Fuel).</p>
        <p>Each one is <b>+1 point</b> for you, and the zone pays again. The lair can't be torn down.</p>`],
      ['Roadblocks', `<p>Under <b>Build</b> you also have <b>2 Roadblocks</b> (Parts + Water). Put one on a zone next to your ${camp}s and the gang can <b>never</b> move in there.</p>`],
      ['Don\'t let them take the city', `<p>The bar at the top shows how many hideouts the gang holds. At <b>${max}</b> they take the city and <b>every crew loses</b>, the leader too.</p>
        <p>A 7 still sends the old Raiders token, as usual.</p>`],
    ], RAID_PICS);
  }

  if (v.mode === 'teams' && v.teams) {
    const t = v.teams;
    const names = ['Team Sun', 'Team Tide'];
    const mate = v.players.map((p, j) => j).filter((j) => j !== v.me && t.of[j] === t.mine).map((j) => esc(v.players[j].name));
    return withPics([
      ['Teams', `<p>Two teams: <b>${names[0]}</b> and <b>${names[1]}</b>. Partners sit across from each other, so the turns go back and forth between the teams.</p>
        ${t.mine !== null && t.mine !== undefined ? `<p class="ht-role">You are on <b>${names[t.mine]}</b> with <b>${mate.join(' and ')}</b>.</p>` : ''}
        <p>Your points and your partner's add up. <b>First team to ${t.goal} points</b> gets the grid back on.</p>`],
      ['Getting set up', `<p>Everyone rolls to see who goes first. Then each crew places <b>2 ${camp}s</b>, each with a <b>${route}</b>.</p>
        <p>Pick spots near your partner's so you can share what you make.</p>`],
      yourTurn,
      ['Help your partner', `<p>On your turn, open <b>Trade</b> and pick <b>Partner</b> to send cards for free, up to 3 a turn.</p>
        <p>You can see your partner's hand. The Raiders never take from your own partner, and a Black Market card leaves their cards alone.</p>`],
      raiders,
      ['Any time', `<p>The bar under the crews shows both teams' points. Tap <b>${icon('info')}</b> for the full rules.</p><p>Good luck out there.</p>`],
    ], TEAM_PICS);
  }

  return [
    ['The goal', `<p>A solar storm took out the power. <b>First crew to ${goal} points</b> gets the grid back on.</p>
      <p>Points: each ${camp} is 1, each ${strong} is 2. ${esc(R.bonuses.longest.name)} and ${esc(R.bonuses.army.name)} are worth 2 more, and some cards are secret points.</p>`],
    ['Getting set up', `<p>Everyone rolls to see who goes first. Then each crew places <b>2 ${camp}s</b>, each with a <b>${route}</b>.</p>
      <p>Pick spots touching zones with good numbers (6 and 8 come up most) and different supplies.</p>`],
    yourTurn,
    raiders,
    ['Any time', `<p>Tap <b>${icon('info')}</b> at the top for the full rules, and the chat bubble to talk with the table.</p>
      <p>That's it. Good luck out there.</p>`],
  ];
}

// The sheet for page i.
export function howtoSheet(v, R, i) {
  const pages = howtoPages(v, R);
  const k = Math.max(0, Math.min(i || 0, pages.length - 1));
  const [title, body, pic] = pages[k];
  const img = pic ? artImg(pic, 'ht-art') : '';
  const last = k === pages.length - 1;
  return `<div class="howto">
      <div class="ht-top"><span class="ht-tag">HOW IT WORKS${v.mode === 'nightshift' ? ' · NIGHT SHIFT' : v.mode === 'teams' ? ' · TEAMS' : ''}</span><span class="ht-n">${k + 1} / ${pages.length}</span></div>
      ${img ? `<div class="ht-pic">${img}</div>` : ''}
      <h2>${title}</h2>
      <div class="ht-body">${body}</div>
      <div class="ht-dots">${pages.map((_, j) => `<i class="${j === k ? 'on' : ''}"></i>`).join('')}</div>
    </div>
    <div class="row2">
      ${last ? (k > 0 ? '<button class="btn" data-act="howto-back">Back</button>' : '') : '<button class="btn" data-act="howto-skip">Skip</button>'}
      <button class="btn primary" data-act="${last ? 'howto-skip' : 'howto-next'}">${last ? "Let's play" : 'Next'}</button>
    </div>`;
}

export const howtoCount = (v, R) => howtoPages(v, R).length;
