// Profiles: name + PIN accounts, records from online games, the leaderboard.
//   node scripts/test-profiles.js
import assert from 'node:assert/strict';
import { createProfiles, memoryStore, mergeBadges } from '../server/profiles.js';
import { createHub } from '../server/hub.js';
import { botAction } from '../public/js/shared/bot.js';

let clock = 1_000_000;
const now = () => clock;
const P = createProfiles({ store: memoryStore(), now, log: () => {} });

// ---------------------------------------------------------------- accounts
{
  assert.equal((await P.signup('A', '1234')).ok, false, 'name too short');
  assert.equal((await P.signup('Ant', '12a4')).ok, false, 'PIN is 4 numbers');
  assert.equal((await P.signup('Ant', '123')).ok, false);
  const a = await P.signup('  Ant  <b>', '1234', { badges: { games: 3, wins: 1, earned: { 'first-game': 5 } } });
  assert.ok(a.ok && a.token && a.profile.name === 'Ant b');
  assert.equal(a.profile.badges.games, 3, 'badges earned before signing up come along');
  assert.equal((await P.signup('ant b', '9999')).ok, false, 'names are unique, any case');
  assert.equal((await P.signin('ANT B', '0000')).error, 'Wrong PIN');
  assert.equal((await P.signin('Nobody', '0000')).error, 'No profile with that name');
  const s = await P.signin('ant b', '1234');
  assert.ok(s.ok && s.token !== a.token);
  assert.equal((await P.me(s.token)).profile.name, 'Ant b');
  assert.equal((await P.me('x'.repeat(30))).ok, false);
  await P.signout(s.token);
  assert.equal((await P.me(s.token)).ok, false, 'signed out');
  assert.ok((await P.me(a.token)).ok, 'other devices stay signed in');

  // five wrong PINs lock the name for a while
  await P.signup('Locky', '4321');
  for (let k = 0; k < 4; k++) assert.equal((await P.signin('Locky', '0000')).error, 'Wrong PIN');
  assert.equal((await P.signin('Locky', '0000')).error, 'Wrong PIN');
  assert.match((await P.signin('Locky', '4321')).error, /Too many tries/);
  clock += 16 * 60_000;
  assert.ok((await P.signin('Locky', '4321')).ok, 'lock runs out');

  const b = await P.saveBadges(a.token, { games: 2, wins: 4, earned: { 'first-win': 9, 'BAD KEY': 1 } });
  assert.deepEqual(b.badges, { games: 3, wins: 4, earned: { 'first-game': 5, 'first-win': 9 } });
  assert.deepEqual(mergeBadges(null, { earned: { x: 5 } }).earned, { x: 5 });
  console.log('ok  profiles: sign up, unique names, PIN, sign out, lockout, badges');
}

// ---------------------------------------------------------------- online games count
{
  const inbox = {};
  let tid = 0;
  const queue = [];
  const timers = {
    setTimeout(fn, ms) { const id = ++tid; queue.push({ at: clock + ms, fn, id }); return id; },
    clearTimeout(id) { const k = queue.findIndex((q) => q.id === id); if (k >= 0) queue.splice(k, 1); },
  };
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      queue.sort((x, y) => x.at - y.at || x.id - y.id);
      const q = queue[0];
      if (!q || q.at > end) break;
      queue.shift();
      clock = q.at;
      q.fn();
    }
    clock = end;
  };
  const hub = createHub({ send: (id, m) => (inbox[id] ||= []).push(m), now, timers, log: () => {}, profiles: P });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  let rid = 0;
  const ask = (conn, msg) => {
    const r = ++rid;
    hub.message(conn, { ...msg, rid: r });
    return (inbox[conn] || []).find((m) => m.t === 'reply' && m.rid === r);
  };
  const last = (conn, t) => [...(inbox[conn] || [])].reverse().find((m) => m.t === t);

  const one = await P.signup('Eastside', '1111');
  const two = await P.signup('Westside', '2222');
  hub.connect('c1');
  hub.connect('c2');
  hub.connect('c3');
  hub.message('c1', { t: 'auth', token: one.token, rid: 900 });
  hub.message('c2', { t: 'auth', token: two.token, rid: 901 });
  hub.message('c3', { t: 'auth', token: 'not-a-real-token-at-all-xx', rid: 902 });
  await flush();
  assert.ok(inbox.c1.find((m) => m.rid === 900).ok);
  assert.equal(inbox.c3.find((m) => m.rid === 902).ok, false);
  const code = ask('c1', { t: 'create', name: 'Eastside', pid: 'pid-one-11111' }).code;
  ask('c2', { t: 'join', code, name: 'Westside', pid: 'pid-two-22222' });
  ask('c3', { t: 'join', code, name: 'Guest', pid: 'pid-three-333' });
  ask('c1', { t: 'addBot' });
  assert.deepEqual(last('c1', 'room').room.players.map((p) => p.pro), [true, true, false, false]);
  ask('c1', { t: 'start' });
  const full = () => hub.rooms.get(code).state;
  const conn = { 'pid-one-11111': 'c1', 'pid-two-22222': 'c2', 'pid-three-333': 'c3' };
  let n = 0;
  while (full().status === 'playing' && n < 6000) {
    const s = full();
    let moved = false;
    for (const pid of Object.keys(conn)) {
      const mv = botAction(s, pid);
      if (mv) { ask(conn[pid], { t: 'act', move: mv }); moved = true; n++; break; }
    }
    if (!moved) advance(2500);
  }
  assert.equal(full().status, 'over');
  await flush();
  await flush();
  const r1 = last('c1', 'record');
  const r2 = last('c2', 'record');
  assert.ok(r1 && r2, 'both profiles hear about the result');
  assert.equal(last('c3', 'record'), undefined, 'no profile, no record');
  assert.equal(r1.change + r2.change, 0, 'rating moves between the two profiles');
  const winnerSeat = full().winner;
  const winPid = full().players[winnerSeat].id;
  const m1 = (await P.me(one.token)).profile;
  const m2 = (await P.me(two.token)).profile;
  assert.equal(m1.games, 1);
  assert.equal(m2.games, 1);
  assert.equal(m1.wins + m2.wins, ['pid-one-11111', 'pid-two-22222'].includes(winPid) ? 1 : 0);
  assert.ok(m1.stats.camps + m1.stats.strongholds > 0, 'lifetime stats add up');
  assert.equal(m1.recent.length, 1);
  // a second look at the same finished state doesn't count it twice
  hub.message('c1', { t: 'act', move: { type: 'END_TURN' } });
  await flush();
  assert.equal((await P.me(one.token)).profile.games, 1);

  const lb = await P.leaders();
  assert.ok(lb.ok);
  assert.deepEqual(lb.players.map((p) => p.name).sort(), ['Eastside', 'Westside'], 'only players with games are ranked');
  assert.ok(lb.players[0].rating >= lb.players[1].rating);
  assert.equal(lb.total, 4);
  const v = await P.view('eastside');
  assert.ok(v.ok && v.profile.rank >= 1 && !('pin' in v.profile) && !('token' in v.profile));
  console.log(`ok  profiles: online game counted (${n} moves), rating ${r1.rating}/${r2.rating}, leaderboard`);
}

console.log('all profile checks passed');
