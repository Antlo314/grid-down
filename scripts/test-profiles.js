// Profiles: name + PIN accounts, records from online games, the leaderboard.
//   node scripts/test-profiles.js
import assert from 'node:assert/strict';
import { createProfiles, memoryStore, mergeBadges } from '../server/profiles.js';
import { createHub } from '../server/hub.js';
import { botAction } from '../public/js/shared/bot.js';
import { createGoogleVerifier } from '../server/google.js';
import { createAdminApi } from '../server/admin.js';
import crypto from 'node:crypto';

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
  // bots can finish a game without building (setup camps aren't counted), but every game has rolls
  assert.ok(m1.stats.rolls + m2.stats.rolls > 0 && Object.values(m1.stats).every((n) => Number.isFinite(n)), 'lifetime stats add up');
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

// ---------------------------------------------------------------- Continue with Google
{
  // A pretend Google: our own key pair stands in for theirs.
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  let fetched = 0;
  const fetchKeys = async () => { fetched++; return { list: [jwk], maxAge: 3600 }; };
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const mint = (claims, { key = privateKey, kid = 'k1' } = {}) => {
    const head = enc({ alg: 'RS256', kid, typ: 'JWT' });
    const body = enc({ iss: 'https://accounts.google.com', aud: 'client-123', exp: Math.floor(clock / 1000) + 3600, ...claims });
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
    return `${head}.${body}.${sig}`;
  };
  const G = createGoogleVerifier({ clientId: 'client-123', fetchKeys, now });
  const g = await G.verify(mint({ sub: '1001', given_name: 'Tasha Ray', email: 'tasha@example.com', email_verified: true }));
  assert.deepEqual(g, { sub: '1001', name: 'Tasha Ray', email: 'tasha@example.com' });
  assert.equal((await G.verify(mint({ sub: '9', email: 'x@example.com', email_verified: false }))).email, '', 'unverified emails are not kept');
  await G.verify(mint({ sub: '1001' }));
  assert.equal(fetched, 1, 'Google keys are cached');
  await assert.rejects(G.verify(mint({ sub: '1', aud: 'someone-else' })), /another app/);
  await assert.rejects(G.verify(mint({ sub: '1', iss: 'evil.example' })), /not from Google/);
  await assert.rejects(G.verify(mint({ sub: '1', exp: Math.floor(clock / 1000) - 5 })), /ran out/);
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  await assert.rejects(G.verify(mint({ sub: '1' }, { key: other })), /bad signature/);
  await assert.rejects(G.verify('a.b'), /not a token/);
  await assert.rejects(createGoogleVerifier({ clientId: null }).verify(mint({ sub: '1' })), /off/);

  // new player: asked for a crew name first, then made without a PIN
  const ask1 = await P.google(g, {});
  assert.equal(ask1.needName, true);
  assert.equal(ask1.suggest, 'Tasha');
  assert.match((await P.google(g, { name: 'Eastside' })).error, /taken/, 'names stay unique');
  const made = await P.google(g, { name: 'Tasha', badges: { games: 2 }, news: true });
  assert.ok(made.ok && made.token && made.profile.name === 'Tasha' && made.profile.badges.games === 2);
  const again = await P.google(g, {});
  assert.ok(again.ok && again.profile.id === made.profile.id, 'the same Google account signs back in');
  assert.equal((await P.signin('Tasha', '0000')).error, 'This profile signs in with Google');
  const mine = await P.me(made.token);
  assert.equal(mine.profile.google, true);
  assert.equal(mine.profile.pin, false);
  assert.equal(mine.profile.email, 'tasha@example.com');
  assert.equal(mine.profile.news, true);
  assert.equal((await P.view('Tasha')).profile.email, undefined, 'other players never see an email');
  await P.google(g, { news: false });
  assert.equal((await P.me(made.token)).profile.news, true, 'signing in again never un-ticks news');

  // a PIN profile adds Google, then either way works
  const pinUser = await P.signup('Pinner', '5555');
  const link = await P.google({ sub: '2002', name: 'X' }, { token: pinUser.token });
  assert.ok(link.ok && link.linked && link.profile.id === pinUser.profile.id);
  assert.ok((await P.google({ sub: '2002' }, {})).profile.id === pinUser.profile.id);
  assert.ok((await P.signin('Pinner', '5555')).ok, 'the PIN still works');
  assert.match((await P.google({ sub: '3003' }, { token: pinUser.token })).error, /already linked/);
  console.log('ok  profiles: Continue with Google (token checks, new profile, sign back in, link to a PIN profile)');
}

// ---------------------------------------------------------------- admin
{
  const A = createProfiles({ store: memoryStore(), now, log: () => {}, adminEmails: [' Boss@Example.com ', ''] });
  const boss = await A.google({ sub: '9001', name: 'Boss', email: 'boss@example.com' }, { name: 'Bossman' });
  assert.equal(boss.admin, true, 'a listed Google email is an admin, any case');
  assert.equal((await A.me(boss.token)).admin, true);
  assert.equal((await A.google({ sub: '9001' }, {})).admin, true, 'and stays one when signing back in');
  const fake = await A.signup('boss@example.com', '1234');
  assert.equal(fake.ok ? fake.admin : false, false, 'a PIN profile named like the email is not');
  const noMail = await A.google({ sub: '9002', name: 'Nomail', email: '' }, { name: 'Nomail' });
  assert.equal(noMail.admin, false, 'no verified email, no admin');
  const kid = await A.signup('Loudmouth', '1111');
  assert.equal(kid.admin, false);
  assert.equal(await A.adminFor(kid.token), null, 'a player is not an admin');
  assert.equal(await A.adminFor('nope'), null);
  const me = await A.adminFor(boss.token);
  assert.equal(me.name, 'Bossman');

  const list = await A.adminList('');
  assert.ok(list.ok && list.total === 4 && list.players.some((p) => p.email === 'boss@example.com'), 'the admin sees every player, with emails');
  assert.equal((await A.adminList('loud')).players.length, 1, 'and can search');
  assert.equal((await A.adminList('BOSS@example.com')).players[0].name, 'Bossman', 'by a whole email too');

  assert.equal((await A.adminSet(me, boss.profile.id, { banned: true })).ok, false, "admins can't be blocked");
  const m = await A.adminSet(me, kid.profile.id, { muted: true });
  assert.ok(m.ok && m.muted === true && m.banned === false);
  assert.deepEqual(await A.flagsFor(kid.profile.id), { muted: true, banned: false, supporter: false, name: 'Loudmouth' });
  await A.adminSet(me, kid.profile.id, { banned: true });
  assert.deepEqual(await A.flagsFor(kid.profile.id), { muted: true, banned: true, supporter: false, name: 'Loudmouth' }, 'each flag changes on its own');
  const out = await A.me(kid.token);
  assert.ok(!out.ok && out.blocked && out.signedOut, 'a blocked profile is signed out');
  assert.match((await A.signin('Loudmouth', '1111')).error, /blocked/, 'and cannot sign back in');
  await A.signup('Loudmouth', '2222').then((r) => assert.equal(r.ok, false, 'or take the name again'));
  await A.adminSet(me, kid.profile.id, { banned: false, muted: false });
  assert.ok((await A.signin('Loudmouth', '1111')).ok, 'unblocking lets them back in');

  // the admin API on top: a hub with two connections, one of them Loudmouth's
  const box = {};
  const shut = new Set();
  const hub = createHub({ profiles: A, send: (id, m) => (box[id] ||= []).push(m), close: (id) => shut.add(id), log: () => {} });
  const api = createAdminApi({ profiles: A, hub, log: () => {} });
  const kidTok = (await A.signin('Loudmouth', '1111')).token;
  hub.connect('k1');
  hub.message('k1', { t: 'auth', token: kidTok, rid: -2 });
  hub.message('k1', { t: 'lobby', name: 'Loudmouth', rid: 1 });
  await new Promise((res) => setTimeout(res, 20));
  assert.equal((await api('live', { token: kidTok })).error, 'Admins only', 'players get nothing');
  assert.equal((await api('live', {})).error, 'Admins only');
  const live = await api('live', { token: boss.token });
  assert.ok(live.ok && live.lobby.length === 1 && live.lobby[0].profile === kid.profile.id && live.stats.lobby === 1);
  const pl = await api('players', { token: boss.token, query: new URLSearchParams('q=loud') });
  assert.equal(pl.players[0].online, true, 'the list shows who is online');
  const mu = await api('act', { post: true, token: boss.token, body: { action: 'mute', id: kid.profile.id } });
  assert.ok(mu.ok && mu.muted);
  assert.equal(box.k1.at(-1).t, 'mod', 'muting reaches them live');
  assert.equal((await api('act', { post: true, token: boss.token, body: { action: 'kick', id: me.id } })).ok, false, "can't kick yourself");
  assert.equal((await api('act', { post: true, token: boss.token, body: { action: 'nuke', id: kid.profile.id } })).ok, false);
  assert.equal((await api('act', { post: true, token: kidTok, body: { action: 'ban', id: boss.profile.id } })).error, 'Admins only');
  const bn = await api('act', { post: true, token: boss.token, body: { action: 'ban', id: kid.profile.id } });
  assert.ok(bn.ok && bn.banned);
  assert.ok(shut.has('k1') && box.k1.some((m) => m.t === 'bye' && m.blocked), 'blocking hangs up on them');
  await api('act', { post: true, token: boss.token, body: { action: 'unban', id: kid.profile.id } });
  await api('act', { post: true, token: boss.token, body: { action: 'unmute', id: kid.profile.id } });
  assert.deepEqual(await A.flagsFor(kid.profile.id), { muted: false, banned: false, supporter: false, name: 'Loudmouth' });
  // supporters: the admin marks them; it shows on their profile, the leaderboard and live in the hub
  hub.connect('k2');
  const kidTok2 = (await A.signin('Loudmouth', '1111')).token;
  hub.message('k2', { t: 'auth', token: kidTok2, rid: -2 });
  hub.message('k2', { t: 'lobby', name: 'Loudmouth', rid: 3 });
  await new Promise((res) => setTimeout(res, 20));
  assert.equal((await A.me(kidTok2)).profile.supporter, false);
  const sp = await api('act', { post: true, token: boss.token, body: { action: 'supporter', id: kid.profile.id } });
  assert.ok(sp.ok && sp.supporter === true && sp.muted === false);
  assert.ok(box.k2.some((m) => m.t === 'perk' && m.supporter), 'they are told right away');
  assert.equal(box.k2.filter((m) => m.t === 'lobby').at(-1).people[0].sup, true, 'the lobby shows it');
  assert.equal((await A.me(kidTok2)).profile.supporter, true, 'their profile says so');
  assert.equal((await A.view('Loudmouth')).profile.supporter, true, 'and so does the one others see');
  const sp2 = await api('act', { post: true, token: boss.token, body: { action: 'supporter', id: boss.profile.id } });
  assert.ok(sp2.ok, 'an admin can be a supporter too');
  const pl2 = await api('players', { token: boss.token, query: new URLSearchParams('q=loud') });
  assert.equal(pl2.players[0].supporter, true);
  await api('act', { post: true, token: boss.token, body: { action: 'mute', id: kid.profile.id } });
  assert.equal((await A.flagsFor(kid.profile.id)).supporter, true, 'muting leaves the supporter mark alone');
  await api('act', { post: true, token: boss.token, body: { action: 'unsupporter', id: kid.profile.id } });
  await api('act', { post: true, token: boss.token, body: { action: 'unmute', id: kid.profile.id } });
  assert.deepEqual(await A.flagsFor(kid.profile.id), { muted: false, banned: false, supporter: false, name: 'Loudmouth' });
  console.log('ok  profiles: admin by Google email, player list, mute, block, unblock, supporter, admin API');
}

// ---------------------------------------------------------------- playtime and the admin's Stats
{
  let t = Date.UTC(2026, 10, 29, 17, 0, 0); // noon in Atlanta
  const S = createProfiles({ store: memoryStore(), now: () => t, log: () => {}, adminEmails: ['boss@example.com'] });
  const boss = await S.google({ sub: 'b1', name: 'Boss', email: 'boss@example.com' }, { name: 'Boss', news: true });
  const a = await S.signup('Alpha', '1234');
  const b = await S.google({ sub: 'g2', email: 'b@example.com' }, { name: 'Bravo', news: true });
  await S.google({ sub: 'g3', email: 'c@example.com' }, { name: 'Charlie' });
  const c = await S.google({ sub: 'g3' }, {});
  assert.equal((await S.ping('x'.repeat(30))).signedOut, true, 'a ping needs a profile');
  assert.equal((await S.ping(a.token)).counted, true);
  assert.equal((await S.ping(a.token)).counted, false, 'two pings in a row count one minute');
  t += 61_000;
  assert.equal((await S.ping(a.token)).counted, true);
  await S.ping(b.token);
  assert.equal((await S.adminList('alpha')).players[0].played, 0, 'minutes wait until they are saved');
  const st = await S.adminStats();
  assert.ok(st.ok && st.today === '2026-11-29' && st.days.length === 14 && st.days.at(-1).day === '2026-11-29');
  assert.deepEqual(st.players, { total: 4, google: 3, pin: 1, emails: 3, news: 2, supporters: 0, blocked: 0, muted: 0 });
  assert.deepEqual(st.days.at(-1), { day: '2026-11-29', signups: 4, players: 2, secs: 180, games: 0 });
  assert.deepEqual(st.play, { total: 180, players: 2, avg: 90, today: 180, week: 180 });
  assert.deepEqual(st.active, { today: 2, week: 2 });
  assert.equal((await S.adminList('alpha')).players[0].played, 120, 'the player list shows minutes played');
  await S.signin('Alpha', '1234');
  assert.equal((await S.adminList('alpha')).players[0].played, 120, 'signing in again keeps them');

  t += 24 * 3600_000; // the next day
  await S.ping(c.token);
  const st2 = await S.adminStats();
  assert.deepEqual(st2.days.at(-1), { day: '2026-11-30', signups: 0, players: 1, secs: 60, games: 0 });
  assert.equal(st2.days.at(-2).secs, 180, 'yesterday stays');
  assert.deepEqual(st2.active, { today: 1, week: 3 });
  assert.equal(st2.signups.week, 4);
  t += 20 * 24 * 3600_000;
  const st3 = await S.adminStats();
  assert.ok(st3.days.every((d) => !d.signups && !d.secs) && st3.active.week === 0 && st3.play.total === 240, 'old days drop off the table, totals stay');

  const ex = await S.adminExport();
  assert.equal(ex.players.length, 4);
  assert.deepEqual(ex.players.filter((p) => p.news).map((p) => p.email), ['boss@example.com', 'b@example.com'], 'the news list');
  assert.equal(ex.players.find((p) => p.name === 'Alpha').email, null);

  const hub = createHub({ profiles: S, send: () => {}, close: () => {}, log: () => {} });
  const api = createAdminApi({ profiles: S, hub, log: () => {} });
  assert.equal((await api('stats', { token: a.token })).error, 'Admins only');
  assert.equal((await api('export', { token: b.token })).error, 'Admins only');
  const s4 = await api('stats', { token: boss.token });
  assert.ok(s4.ok && s4.players.total === 4 && s4.online && s4.online.connections === 0, 'stats with who is on right now');
  assert.equal((await api('export', { token: boss.token })).players.length, 4);

  // the database being down doesn't lose minutes: they wait for the next save
  const store = memoryStore();
  let down = true;
  const play = store.play;
  store.play = async (rows) => { if (down) throw new Error('down'); return play(rows); };
  const F = createProfiles({ store, now: () => t, log: () => {} });
  const f = await F.signup('Foxtrot', '1234');
  await F.ping(f.token);
  await F.flushPlay();
  down = false;
  await F.flushPlay();
  assert.equal((await F.adminList('fox')).players[0].played, 60, 'saved on the next try');
  console.log('ok  profiles: playtime pings, Stats per day and this week, export, saving later when the database is down');
}

console.log('all profile checks passed');
