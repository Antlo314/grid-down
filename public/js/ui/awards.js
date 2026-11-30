// Awards.
//   Game awards: handed out on the results screen to whichever crew led a stat that game
//   (the engine keeps the counts in player.stats).
//   Badges: yours to keep on this device, earned across games, listed on the home screen.

const KEY = 'gd.awards';

// [id, name, icon, line, stat, at least]
export const GAME_AWARDS = [
  ['producer', 'Top Producer', 'bolt', 'most cards from the dice', 'got', 1],
  ['builder', 'Road Crew', 'route', 'most routes built', 'routes', 2],
  ['trader', 'Deal Maker', 'trade', 'most trades with crews', 'trades', 1],
  ['thief', 'Sticky Fingers', 'guards', 'most cards taken', 'stole', 1],
  ['radio', 'On the Radio', 'radio', 'most Radio cards played', 'played', 1],
  ['raid', 'Raid Caller', 'dead', 'rolled the most 7s', 'sevens', 2],
  ['hardluck', 'Hard Luck', 'shield', 'lost the most cards to raids and thieves', null, 3],
];

// Who won each award this game. A tie at the top shares it.
export function gameAwards(v) {
  const out = [];
  for (const [id, name, ic, line, stat, min] of GAME_AWARDS) {
    const val = (p) => (p.stats ? (stat ? p.stats[stat] : p.stats.lost + p.stats.dropped) : 0);
    const top = Math.max(...v.players.map(val));
    if (!(top >= min)) continue;
    const who = v.players.flatMap((p, j) => (val(p) === top ? [j] : []));
    if (who.length > 2) continue; // half the table tied: nobody stood out
    out.push({ id, name, icon: ic, line, who, n: top });
  }
  return out;
}

// [id, name, icon, how to earn it, test(ctx) -> bool, progress(rec) -> [have, need] (optional)]
//   ctx: { v, me, won, online, stats, strongholds, rec }
export const BADGES = [
  ['first-game', 'First Night', 'home', 'Finish a game.', () => true],
  ['first-win', 'Lights On', 'bolt', 'Win a game.', (c) => c.won],
  ['wins-5', 'Block Boss', 'crown', 'Win 5 games.', (c) => c.rec.wins >= 5, (r) => [r.wins, 5]],
  ['wins-25', 'City Legend', 'crown', 'Win 25 games.', (c) => c.rec.wins >= 25, (r) => [r.wins, 25]],
  ['games-10', 'Regular', 'dice', 'Play 10 games.', (c) => c.rec.games >= 10, (r) => [r.games, 10]],
  ['online-win', 'Street Cred', 'wifi', 'Win an online game.', (c) => c.won && c.online],
  ['full-table', 'Full Table', 'cpu', 'Win against 3 or more crews.', (c) => c.won && c.v.players.length >= 4],
  ['speed', 'Fast Hands', 'end', 'Win within 15 rounds.', (c) => c.won && c.v.round <= 15],
  ['clean', 'Clean Hands', 'shield', 'Win without losing a card to the Raiders.', (c) => c.won && c.stats.lost + c.stats.dropped === 0],
  ['fortress', 'Fortress', 'build', 'Finish with 4 strongholds.', (c) => c.strongholds >= 4],
  ['longest', 'Long Haul', 'route', 'Hold Longest Supply Line at the end.', (c) => c.v.longest === c.me],
  ['army', 'Toughest Crew', 'guards', 'Hold Toughest Crew at the end.', (c) => c.v.army === c.me],
  ['thief', 'Sticky Fingers', 'guards', 'Take 4 cards in one game.', (c) => c.stats.stole >= 4],
  ['dealer', 'Deal Maker', 'trade', 'Trade with other crews 5 times in one game.', (c) => c.stats.trades >= 5],
  ['haul', 'Big Haul', 'cards', 'Collect 50 cards from the dice in one game.', (c) => c.stats.got >= 50],
  ['metro', 'Metro Runner', 'map', 'Finish a game on the Metro map.', (c) => c.v.rules === 'metro'],
];

function load() {
  let r = null;
  try { r = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { r = null; }
  return { games: 0, wins: 0, earned: {}, seen: [], ...(r || {}) };
}
function save(r) {
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode: nothing kept */ }
}

export const record = () => load();

// A finished game, once per game: counts it and returns the badges it just earned.
// Pass & play and watching earn nothing (it isn't clear whose game it is).
export function recordGame(v, { online = false, hotseat = false } = {}) {
  const me = v.me;
  if (hotseat || !(me >= 0) || v.status === 'playing') return [];
  const rec = load();
  const key = `${v.players.map((p) => p.id).join(',')}|${v.seq}|${v.winner}`;
  if (rec.seen.includes(key)) return [];
  rec.seen = [...rec.seen.slice(-29), key];
  const won = v.ns && v.ns.won ? (v.ns.roles[me] === 'looter') === (v.ns.won === 'looter') : v.winner === me;
  rec.games++;
  if (won) rec.wins++;
  const p = v.players[me];
  const ctx = {
    v, me, won, online, rec,
    stats: p.stats || { got: 0, stole: 0, lost: 0, dropped: 0, trades: 0 },
    strongholds: (v.verts || []).filter((b) => b && b.p === me && b.lvl === 2).length,
  };
  const fresh = [];
  for (const b of BADGES) {
    if (rec.earned[b[0]]) continue;
    let ok = false;
    try { ok = !!b[4](ctx); } catch { ok = false; }
    if (ok) { rec.earned[b[0]] = Date.now(); fresh.push(b); }
  }
  save(rec);
  return fresh;
}

// Badges kept on a profile (another phone) folded into this device's record. Counts only go up.
export function mergeRecord(b) {
  if (!b || typeof b !== 'object') return record();
  const r = load();
  r.games = Math.max(r.games, Number(b.games) || 0);
  r.wins = Math.max(r.wins, Number(b.wins) || 0);
  for (const [k, t] of Object.entries(b.earned || {})) {
    if (!BADGES.some((x) => x[0] === k)) continue;
    r.earned[k] = r.earned[k] ? Math.min(r.earned[k], Number(t) || 1) : Number(t) || 1;
  }
  save(r);
  return r;
}

// What gets copied up to a profile.
export const badgeSummary = () => { const r = load(); return { games: r.games, wins: r.wins, earned: r.earned }; };
