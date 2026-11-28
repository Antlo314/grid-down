// Admin + analytics checks: passcode and rate limit, token expiry, event intake, the numbers,
// hub hooks, saving through a store, and the HTTP endpoints on a real server.
//   node scripts/test-admin.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdminAuth } from '../server/admin-auth.js';
import { createAnalytics, deviceOf, refHost } from '../server/analytics.js';
import { createHub } from '../server/hub.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (cond, msg, extra) => { if (cond) console.log(`ok  ${msg}`); else { failed++; console.log(`FAIL ${msg}`, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- passcode + rate limit
{
  let t = 1_000_000_000_000;
  const A = createAdminAuth({ passcode: 'open-sesame', now: () => t, failDelayMs: 0, maxFails: 3, lockMinutes: 15, globalFails: 6 });
  const bad = await A.login('1.1.1.1', 'nope');
  ok(bad.status === 401 && bad.left === 2, 'wrong passcode is refused and counts down', bad);
  const good = await A.login('2.2.2.2', 'open-sesame');
  ok(good.status === 200 && A.verify(good.token), 'right passcode gives a working token');
  ok(!JSON.stringify(good).includes('open-sesame'), 'the token does not contain the passcode');
  ok(!A.verify('garbage') && !A.verify(`${good.token}x`) && !A.verify(`${t + 1e9}.${good.token.split('.')[1]}`), 'forged or edited tokens fail');
  await A.login('1.1.1.1', 'x'); const third = await A.login('1.1.1.1', 'x');
  ok(third.status === 401 && third.left === 0, 'third wrong guess locks that address', third);
  const locked = await A.login('1.1.1.1', 'open-sesame');
  ok(locked.status === 429 && locked.retryAfter > 800, 'a locked address is refused even with the right passcode', locked);
  t += 16 * 60_000;
  const back = await A.login('1.1.1.1', 'open-sesame');
  ok(back.status === 200, 'the lockout ends on its own');
  ok(A.verify(good.token), 'a token is still good a few minutes later');
  t += 9 * 3600_000;
  ok(!A.verify(good.token), 'tokens expire (8 hours)');
  const G = createAdminAuth({ passcode: 'abc12345', now: () => t, failDelayMs: 0, maxFails: 99, globalFails: 4 });
  for (let i = 0; i < 4; i++) await G.login(`9.9.9.${i}`, 'bad');
  const g = await G.login('8.8.8.8', 'abc12345');
  ok(g.status === 429, 'many wrong guesses from many addresses trip the server-wide limit', g);
  const off = createAdminAuth({ passcode: '', failDelayMs: 0 });
  ok((await off.login('1.1.1.1', '')).status === 503 && !off.verify('1.abc'), 'with no ADMIN_PASSCODE set, Admin is off');
}

// ---------------------------------------------------------------- analytics numbers
{
  let t = Date.UTC(2026, 10, 28, 15, 0, 0);
  const saved = [];
  const store = { kind: 'fake', async load() { return []; }, async append(rows) { saved.push(...rows); } };
  const X = createAnalytics({ store, now: () => t, tz: 'America/New_York', flushMs: 3_600_000, log: () => {} });
  await X.ready;
  const ua = { phone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', desk: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120' };
  ok(deviceOf(ua.phone) === 'phone' && deviceOf(ua.desk) === 'desktop' && deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0)') === 'tablet', 'device type from the user agent');
  ok(refHost('https://www.instagram.com/x?y=1') === 'instagram.com' && refHost('') === 'direct', 'referrer host');
  const post = (k, vid, d, c = {}) => X.ingest(JSON.stringify({ k, vid, d }), { ip: '5.5.5.5', ua: ua.phone, ...c });
  ok(post('visit', 'aaaaaaaa1', { w: 390, ref: 'https://www.instagram.com/', src: 'sms1', tz: 'America/Chicago', invite: true }), 'a visit is taken');
  post('invite_open', 'aaaaaaaa1', { room: 'abcd' });
  post('intro_start', 'aaaaaaaa1'); post('intro_skip', 'aaaaaaaa1', { scene: 2 });
  post('pdf_open', 'aaaaaaaa1', { from: 'menu' }); post('donate_click', 'aaaaaaaa1'); post('lumen_click', 'aaaaaaaa1');
  post('visit', 'bbbbbbbb2', { w: 1280 }, { ua: ua.desk, country: 'US' }); post('intro_done', 'bbbbbbbb2', { scene: 5 });
  ok(!post('hack', 'cccccccc3', {}) && !post('visit', 'x', {}) && !post('visit', '', {}) && !X.ingest('not json', {}), 'unknown kinds, bad ids and junk are dropped');
  ok(!X.ingest(JSON.stringify({ k: 'room_create', vid: 'dddddddd4' }), { ip: '6.6.6.6' }), 'a page cannot fake server events');
  X.track('room_create', { rules: 'base' }, 'bbbbbbbb2', 'ABCD');
  X.track('room_join', { seats: 2 }, 'aaaaaaaa1', 'ABCD');
  X.track('game_start', { humans: 2, bots: 0, vids: ['aaaaaaaa1', 'bbbbbbbb2'] }, null, 'ABCD');
  X.track('game_finish', { rounds: 22, vids: ['aaaaaaaa1', 'bbbbbbbb2'] }, null, 'ABCD');
  X.track('voice_join', {}, 'aaaaaaaa1', 'ABCD');
  X.notePlayers(2); X.notePlayers(1); X.notePlayers(3);
  t += 3_600_000 * 30; // a day and a bit later
  post('visit', 'aaaaaaaa1', { w: 390 }); post('ping', 'aaaaaaaa1');
  const S = X.stats({ players: 2, rooms: 1, playing: 1, voice: 1 });
  ok(S.all.visits === 3 && S.all.visitors === 2 && S.all.returning === 1, 'visits, unique visitors, returning', S.all);
  ok(S.today.visits === 1 && S.today.roomsCreated === 0, 'today only counts today', S.today);
  ok(S.all.inviteOpens === 1 && S.all.introSkipped === 1 && S.all.introFinished === 1 && S.all.introStarted === 1, 'intro watched vs skipped, invite opens');
  ok(S.all.pdfOpens === 1 && S.all.donateClicks === 1 && S.all.lumenClicks === 1, 'rulebook, donate and Lumen link taps');
  ok(S.all.roomsCreated === 1 && S.all.roomsJoined === 1 && S.all.gamesStarted === 1 && S.all.gamesFinished === 1 && S.all.voiceJoins === 1, 'rooms, games, voice');
  ok(S.all.peakPlayers === 3 && S.live.players === 2 && S.live.visitors === 1, 'peak players, players now, visitors now', { peak: S.all.peakPlayers, live: S.live });
  ok(S.funnel.invite.map((x) => x.n).join() === '1,1,1,1', 'invite funnel: opened → joined → played → finished', S.funnel.invite);
  ok(S.funnel.everyone.map((x) => x.n).join() === '2,2,2,2', 'everyone funnel', S.funnel.everyone);
  ok(S.devices.find((d) => d.name === 'phone')?.n === 1 && S.devices.find((d) => d.name === 'desktop')?.n === 1, 'devices', S.devices);
  ok(S.referrers.some((r) => r.name === 'instagram.com') && S.countries.some((c) => c.name === 'US') && S.countries.some((c) => c.name === 'tz America/Chicago'), 'referrer and place (country or time zone)');
  ok(S.sources[0]?.name === 'sms1' && S.sources[0].opened === 1 && S.sources[0].joined === 1, 'per-batch (src) numbers', S.sources);
  ok(S.days.length === 14 && S.hours.length === 24 && S.days.reduce((a, d) => a + d.visits, 0) === 3, 'day and hour series are filled out');
  ok(S.recent.length > 5 && S.recent[0].text.includes('visited'), 'latest activity feed');
  ok(S.storage.kind === 'fake' && S.storage.persistent, 'dashboard knows where data is kept');
  await X.flush();
  ok(saved.length === X._events().filter((e) => e.k !== 'ping').length && saved.every((e) => !('ip' in e) && e.k !== 'ping'), `events are saved in a batch (${saved.length}), pings and addresses are not`);
  // restart: a new instance reads what was saved
  const Y = createAnalytics({ store: { kind: 'fake', async load() { return saved; }, async append() {} }, now: () => t, tz: 'America/New_York', log: () => {} });
  await Y.ready;
  const S2 = Y.stats({});
  ok(S2.all.visits === 3 && S2.all.gamesFinished === 1 && S2.all.peakPlayers === 3, 'after a restart the numbers come back from the store', S2.all);
  const Z = createAnalytics({ store: { kind: 'fake', async load() { throw new Error('db down'); }, async append() {} }, now: () => t, log: () => {} });
  await Z.ready;
  ok(Z.stats({}).storage.persistent === false && Z.stats({}).storage.loadError, 'a database that is down is reported, not hidden');
  const R = createAnalytics({ now: () => t, log: () => {} });
  let allowed = 0; for (let i = 0; i < 120; i++) if (R.ingest(JSON.stringify({ k: 'visit', vid: 'eeeeeeee5', d: {} }), { ip: '7.7.7.7' })) allowed++;
  ok(allowed === 90 && R.stats({}).storage.kind === 'memory' && R.stats({}).storage.persistent === false, 'a flood from one address is capped; no store means "memory only"', allowed);
}

// ---------------------------------------------------------------- hub hooks
{
  const seen = [];
  const sent = [];
  const hub = createHub({ send: (id, m) => sent.push([id, m]), track: (k, p, v, r) => seen.push({ k, p, v, r }), log: () => {}, timers: { setTimeout: () => 0, clearTimeout() {} } });
  const reply = (id) => sent.filter(([i, m]) => i === id && m.t === 'reply').pop()?.[1];
  hub.connect('c1'); hub.connect('c2');
  hub.message('c1', { t: 'create', name: 'Host', pid: 'pid-host-0001', vid: 'vvvvvvvv1', rid: 1 });
  const code = reply('c1')?.code;
  hub.message('c2', { t: 'join', code, name: 'Guest', pid: 'pid-guest-001', vid: 'vvvvvvvv2', rid: 2 });
  hub.message('c2', { t: 'join', code, name: 'Guest', pid: 'pid-guest-001', vid: 'vvvvvvvv2', rid: 3 }); // a reconnect
  ok(seen.filter((e) => e.k === 'room_create').length === 1 && seen[0].v === 'vvvvvvvv1', 'room_create is tracked with the visitor id');
  ok(seen.filter((e) => e.k === 'room_join').length === 1 && seen.find((e) => e.k === 'room_join').v === 'vvvvvvvv2', 'room_join counts once (a reconnect is not a new join)', seen);
  hub.message('c1', { t: 'start', rid: 4 });
  const gs = seen.find((e) => e.k === 'game_start');
  ok(gs && gs.p.humans === 2 && gs.p.vids.length === 2 && gs.r === code, 'game_start carries both visitor ids', gs);
  hub.message('c1', { t: 'voice', op: 'state', on: true });
  hub.message('c1', { t: 'voice', op: 'state', on: true });
  ok(seen.filter((e) => e.k === 'voice_join').length === 1, 'voice_join counts turning voice on, once');
  ok(hub.stats().players === 2 && hub.stats().voice === 1, 'hub stats include players and voice');
}

// ---------------------------------------------------------------- the real server over HTTP
async function http() {
  const PORT = 3911;
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), ADMIN_PASSCODE: 'test-pass-123', DATABASE_URL: '' }, stdio: 'ignore' });
  const U = `http://127.0.0.1:${PORT}`;
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${U}/healthz`); break; } catch { await sleep(100); } }
    const login = (code, origin) => fetch(`${U}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify({ passcode: code }) });
    const stats = (token, origin) => fetch(`${U}/api/admin/stats`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}) } });
    ok((await stats()).status === 401, 'stats need a token');
    ok((await stats('1.nope')).status === 401, 'a bad token is refused');
    ok((await login('wrong')).status === 401, 'wrong passcode over HTTP is 401');
    const r = await login('test-pass-123');
    const j = await r.json();
    ok(r.status === 200 && j.token, 'right passcode over HTTP gives a token');
    const pf = await fetch(`${U}/api/event`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ k: 'visit', vid: 'httpvisit1', d: { w: 390, ref: 'https://example.com/' } }) });
    ok(pf.status === 204 && pf.headers.get('access-control-allow-origin') === '*', 'the page beacon is accepted (204, open CORS)');
    await fetch(`${U}/api/event`, { method: 'POST', body: 'garbage' });
    const s = await (await stats(j.token)).json();
    ok(s.all.visits === 1 && s.storage.persistent === false && s.storage.kind === 'memory', 'stats show the visit, and that this run is memory only', s.all);
    const odd = await stats(j.token, 'https://evil.example');
    ok(odd.status === 403, 'admin API refuses other websites');
    const good = await stats(j.token, 'https://www.lumenlabsatl.com');
    ok(good.status === 200 && good.headers.get('access-control-allow-origin') === 'https://www.lumenlabsatl.com', 'admin API allows the Lumen site');
    const pre = await fetch(`${U}/api/admin/login`, { method: 'OPTIONS', headers: { Origin: 'https://grid-down-iota.vercel.app', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    ok(pre.status === 204 && /content-type/i.test(pre.headers.get('access-control-allow-headers') || ''), 'CORS preflight works for the Vercel site');
    const body = JSON.stringify(j);
    const page = await (await fetch(`${U}/js/ui/admin.js`)).text() + await (await fetch(`${U}/js/main.js`)).text() + await (await fetch(`${U}/index.html`)).text();
    ok(!page.includes('test-pass-123') && !body.includes('test-pass-123'), 'the passcode is never in anything the server sends');
    for (let i = 0; i < 6; i++) await login('wrong');
    ok((await login('test-pass-123')).status === 429, 'after repeated wrong tries even the right passcode is held back');
  } finally { child.kill(); }
}
await http();

console.log(failed ? `${failed} admin check(s) FAILED` : 'all admin checks passed');
process.exit(failed ? 1 : 0);
