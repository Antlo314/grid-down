// Player profiles: a name + 4-digit PIN (or a Google account instead of the PIN), kept in Postgres on Neon (DATABASE_URL) or,
// without one, in memory (local testing; lost on restart).
//
// What a profile holds:
//   online games, wins, rating and lifetime stats: counted here by the server, so the
//     leaderboard can be trusted;
//   badges and the all-games count (practice included): kept by the page (awards.js) and
//     copied up, so they follow the player to a new phone. These are for show only.
//
// A sign-in gives the page a token. The page keeps it and sends it with requests
// (HTTP: Authorization: Bearer <token>; WebSocket: { t: 'auth', token }).

import crypto from 'node:crypto';
import { pointsOf } from '../public/js/shared/engine.js';
import { winners as nsWinners } from '../public/js/shared/nightshift.js';
import { gameAwards } from '../public/js/ui/awards.js';

const START_RATING = 1000;
const STAT_KEYS = ['got', 'rolls', 'sevens', 'stole', 'lost', 'dropped', 'routes', 'camps', 'strongholds', 'bought', 'played', 'trades', 'banked'];
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

export const cleanProfileName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
const nameKey = (n) => cleanProfileName(n).toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const h = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${h}`;
}
function pinMatches(pin, stored) {
  if (!stored) return false; // a Google-only profile has no PIN
  const [salt, h] = String(stored || '').split(':');
  if (!salt || !h) return false;
  const got = Buffer.from(crypto.scryptSync(String(pin), salt, 32).toString('hex'));
  const want = Buffer.from(h);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function blankData() {
  return { stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])), awards: {}, points: 0, best: 0, badges: { games: 0, wins: 0, earned: {} }, recent: [] };
}

// ---------------------------------------------------------------- stores

export function memoryStore() {
  const byId = new Map();
  const sessions = new Map();
  const games = [];
  let gamesTotal = 0;
  const days = new Map(); // 'YYYY-MM-DD|profile id' → seconds played that day
  const settings = new Map(); // server settings (the admin's Zernio connection): name → text
  const copy = (p) => (p ? JSON.parse(JSON.stringify(p)) : null);
  return {
    kind: 'memory',
    async getSetting(k) { return settings.has(k) ? settings.get(k) : null; },
    async setSetting(k, v) { settings.set(k, String(v)); },
    async delSetting(k) { settings.delete(k); },
    async byKey(key) { for (const p of byId.values()) if (p.key === key) return copy(p); return null; },
    async byId(id) { return copy(byId.get(id)); },
    async byGoogle(sub) { for (const p of byId.values()) if (p.google === sub) return copy(p); return null; },
    async insert(p) {
      for (const q of byId.values()) if (q.key === p.key || (p.google && q.google === p.google)) return false;
      byId.set(p.id, copy(p));
      return true;
    },
    // save() never touches the moderation flags or the playtime; only setMod() and play() do (so a
    // game finishing at the same moment can't undo a mute or a block, or lose minutes played).
    async save(p) { const old = byId.get(p.id); if (old) byId.set(p.id, { ...copy(p), muted: !!old.muted, banned: !!old.banned, supporter: !!old.supporter, played: old.played || 0 }); },
    async setMod(id, { muted, banned, supporter }) {
      const p = byId.get(id);
      if (!p) return false;
      if (muted !== undefined) p.muted = !!muted;
      if (banned !== undefined) p.banned = !!banned;
      if (supporter !== undefined) p.supporter = !!supporter;
      return true;
    },
    async list({ q = '', limit = 100 } = {}) {
      const k = q.toLowerCase();
      return [...byId.values()].filter((p) => !k || p.key.includes(k) || String(p.email || '').toLowerCase().includes(k))
        .sort((a, b) => b.seen - a.seen).slice(0, limit).map(copy);
    },
    async top(limit) {
      return [...byId.values()].filter((p) => p.games > 0)
        .sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.created - b.created)
        .slice(0, limit).map(copy);
    },
    async rankOf(p) {
      if (!p.games) return null;
      let n = 1;
      for (const q of byId.values()) if (q.games > 0 && (q.rating > p.rating || (q.rating === p.rating && (q.wins > p.wins || (q.wins === p.wins && q.created < p.created))))) n++;
      return n;
    },
    async count() { return byId.size; },
    async addSession(hash, id, t) { sessions.set(hash, { id, t }); },
    async session(hash) { const s = sessions.get(hash); return s ? s.id : null; },
    async dropSession(hash) { sessions.delete(hash); },
    async addGame(g) { games.push(g); gamesTotal++; if (games.length > 500) games.shift(); },
    // rows: [{ id, day, secs, t }], one per profile per day (createProfiles adds them up between saves)
    async play(rows) {
      for (const r of rows) {
        const p = byId.get(r.id);
        if (!p) continue;
        p.played = (p.played || 0) + r.secs;
        p.seen = Math.max(p.seen, r.t);
        const k = `${r.day}|${r.id}`;
        days.set(k, (days.get(k) || 0) + r.secs);
      }
    },
    async stats({ since, fromDay, weekDay }) {
      const all = [...byId.values()];
      const n = (f) => all.filter(f).length;
      const perDay = new Map();
      const week = new Set();
      for (const [k, secs] of days) {
        const [day, id] = k.split('|');
        if (day >= weekDay) week.add(id);
        if (day < fromDay) continue;
        const d = perDay.get(day) || { day, players: 0, secs: 0 };
        d.players++;
        d.secs += secs;
        perDay.set(day, d);
      }
      return {
        totals: {
          total: all.length, google: n((p) => p.google), pin: n((p) => p.pin), emails: n((p) => p.email), news: n((p) => p.news && p.email),
          supporters: n((p) => p.supporter), blocked: n((p) => p.banned), muted: n((p) => p.muted),
          playedBy: n((p) => p.played > 0), played: all.reduce((s, p) => s + (p.played || 0), 0),
        },
        created: all.filter((p) => p.created >= since).map((p) => p.created),
        games: { total: gamesTotal, ts: games.filter((g) => g.ts >= since).map((g) => g.ts) },
        days: [...perDay.values()],
        week: week.size,
      };
    },
    async exportAll(limit) { return [...byId.values()].sort((a, b) => a.created - b.created).slice(0, limit).map(copy); },
  };
}

export async function neonStore(url, { log = console.log } = {}) {
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(url);
  await sql.query(`create table if not exists gd_profiles (
    id text primary key, name text not null, name_key text not null unique, pin text not null,
    avatar text, created bigint not null, seen bigint not null,
    rating integer not null default ${START_RATING}, games integer not null default 0, wins integer not null default 0,
    data jsonb not null default '{}'::jsonb)`);
  await sql.query('alter table gd_profiles add column if not exists google text');
  await sql.query('alter table gd_profiles add column if not exists email text');
  await sql.query('alter table gd_profiles add column if not exists news boolean not null default false');
  await sql.query('alter table gd_profiles add column if not exists muted boolean not null default false');
  await sql.query('alter table gd_profiles add column if not exists banned boolean not null default false');
  await sql.query('alter table gd_profiles add column if not exists supporter boolean not null default false');
  await sql.query('alter table gd_profiles add column if not exists played bigint not null default 0'); // seconds
  await sql.query('create unique index if not exists gd_profiles_google on gd_profiles (google) where google is not null');
  await sql.query('create index if not exists gd_profiles_rank on gd_profiles (rating desc, wins desc, created)');
  await sql.query('create table if not exists gd_sessions (token text primary key, profile text not null, created bigint not null)');
  await sql.query(`create table if not exists gd_games (
    id bigserial primary key, ts bigint not null, room text, rules text, rounds integer, players jsonb not null)`);
  // seconds each profile played each day (the admin's Stats); day = 'YYYY-MM-DD' where the admin is
  await sql.query('create table if not exists gd_play_days (day text not null, profile text not null, secs integer not null default 0, primary key (day, profile))');
  // server settings: the admin's Zernio connection (the API key is sealed first, server/social.js)
  await sql.query('create table if not exists gd_settings (k text primary key, v text not null, t bigint not null default 0)');
  log('profiles: using Neon');
  const row = (r) => (r ? {
    id: r.id, name: r.name, key: r.name_key, pin: r.pin, google: r.google || null, email: r.email || null, news: !!r.news, avatar: r.avatar ? JSON.parse(r.avatar) : null,
    muted: !!r.muted, banned: !!r.banned, supporter: !!r.supporter,
    created: Number(r.created), seen: Number(r.seen), rating: r.rating, games: r.games, wins: r.wins, data: r.data || {},
    played: Number(r.played) || 0,
  } : null);
  return {
    kind: 'neon',
    async getSetting(k) { const r = await sql.query('select v from gd_settings where k = $1', [k]); return r[0] ? r[0].v : null; },
    async setSetting(k, v) {
      await sql.query('insert into gd_settings (k, v, t) values ($1, $2, $3) on conflict (k) do update set v = excluded.v, t = excluded.t', [k, String(v), Date.now()]);
    },
    async delSetting(k) { await sql.query('delete from gd_settings where k = $1', [k]); },
    async byKey(key) { return row((await sql.query('select * from gd_profiles where name_key = $1', [key]))[0]); },
    async byId(id) { return row((await sql.query('select * from gd_profiles where id = $1', [id]))[0]); },
    async byGoogle(sub) { return row((await sql.query('select * from gd_profiles where google = $1', [sub]))[0]); },
    async insert(p) {
      const r = await sql.query(
        `insert into gd_profiles (id, name, name_key, pin, avatar, created, seen, rating, games, wins, data, google, email, news)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict do nothing returning id`,
        [p.id, p.name, p.key, p.pin, p.avatar ? JSON.stringify(p.avatar) : null, p.created, p.seen, p.rating, p.games, p.wins, JSON.stringify(p.data), p.google || null, p.email || null, !!p.news],
      );
      return r.length > 0;
    },
    async save(p) {
      await sql.query(
        'update gd_profiles set name=$2, avatar=$3, seen=$4, rating=$5, games=$6, wins=$7, data=$8, pin=$9, google=$10, email=$11, news=$12 where id=$1',
        [p.id, p.name, p.avatar ? JSON.stringify(p.avatar) : null, p.seen, p.rating, p.games, p.wins, JSON.stringify(p.data), p.pin, p.google || null, p.email || null, !!p.news],
      );
    },
    async top(limit) {
      return (await sql.query('select * from gd_profiles where games > 0 order by rating desc, wins desc, created asc limit $1', [limit])).map(row);
    },
    async setMod(id, { muted, banned, supporter }) {
      const flag = (x) => (x === undefined ? null : !!x);
      const r = await sql.query('update gd_profiles set muted = coalesce($2, muted), banned = coalesce($3, banned), supporter = coalesce($4, supporter) where id = $1 returning id',
        [id, flag(muted), flag(banned), flag(supporter)]);
      return r.length > 0;
    },
    async list({ q = '', limit = 100 } = {}) {
      const k = `%${q.toLowerCase().replace(/[%_\\]/g, '')}%`;
      return (await sql.query('select * from gd_profiles where name_key like $1 or lower(coalesce(email, \'\')) like $1 order by seen desc limit $2', [k, limit])).map(row);
    },
    async rankOf(p) {
      if (!p.games) return null;
      const r = await sql.query(
        `select count(*)::int as n from gd_profiles where games > 0 and
         (rating > $1 or (rating = $1 and (wins > $2 or (wins = $2 and created < $3))))`,
        [p.rating, p.wins, p.created],
      );
      return r[0].n + 1;
    },
    async count() { return (await sql.query('select count(*)::int as n from gd_profiles'))[0].n; },
    async addSession(hash, id, t) { await sql.query('insert into gd_sessions (token, profile, created) values ($1,$2,$3)', [hash, id, t]); },
    async session(hash) { const r = await sql.query('select profile from gd_sessions where token = $1', [hash]); return r[0] ? r[0].profile : null; },
    async dropSession(hash) { await sql.query('delete from gd_sessions where token = $1', [hash]); },
    async addGame(g) {
      await sql.query('insert into gd_games (ts, room, rules, rounds, players) values ($1,$2,$3,$4,$5)', [g.ts, g.room, g.rules, g.rounds, JSON.stringify(g.players)]);
    },
    // Two statements for everyone's minutes, however many players (see memoryStore.play).
    async play(rows) {
      if (!rows.length) return;
      const per = new Map(); // a profile can have two rows (either side of midnight): one update each
      for (const r of rows) {
        const x = per.get(r.id) || { secs: 0, t: 0 };
        x.secs += r.secs;
        x.t = Math.max(x.t, r.t);
        per.set(r.id, x);
      }
      const ids = [...per.keys()];
      await sql.query(
        `update gd_profiles p set played = p.played + u.secs, seen = greatest(p.seen, u.t)
         from unnest($1::text[], $2::bigint[], $3::bigint[]) as u(id, secs, t) where p.id = u.id`,
        [ids, ids.map((i) => per.get(i).secs), ids.map((i) => per.get(i).t)],
      );
      await sql.query(
        `insert into gd_play_days (day, profile, secs)
         select u.day, u.id, u.secs from unnest($1::text[], $2::text[], $3::int[]) as u(day, id, secs)
         where exists (select 1 from gd_profiles p where p.id = u.id)
         on conflict (day, profile) do update set secs = gd_play_days.secs + excluded.secs`,
        [rows.map((r) => r.day), rows.map((r) => r.id), rows.map((r) => r.secs)],
      );
    },
    async stats({ since, fromDay, weekDay }) {
      const t = (await sql.query(`select count(*)::int as total,
          count(*) filter (where google is not null)::int as google,
          count(*) filter (where pin <> '')::int as pin,
          count(*) filter (where email is not null)::int as emails,
          count(*) filter (where news and email is not null)::int as news,
          count(*) filter (where supporter)::int as supporters,
          count(*) filter (where banned)::int as blocked,
          count(*) filter (where muted)::int as muted,
          count(*) filter (where played > 0)::int as played_by,
          coalesce(sum(played), 0)::bigint as played
        from gd_profiles`))[0];
      const created = (await sql.query('select created from gd_profiles where created >= $1', [since])).map((r) => Number(r.created));
      const total = (await sql.query('select count(*)::int as n from gd_games'))[0].n;
      const ts = (await sql.query('select ts from gd_games where ts >= $1', [since])).map((r) => Number(r.ts));
      const days = await sql.query('select day, count(*)::int as players, sum(secs)::int as secs from gd_play_days where day >= $1 group by day', [fromDay]);
      const week = (await sql.query('select count(distinct profile)::int as n from gd_play_days where day >= $1', [weekDay]))[0].n;
      return {
        totals: {
          total: t.total, google: t.google, pin: t.pin, emails: t.emails, news: t.news, supporters: t.supporters, blocked: t.blocked, muted: t.muted,
          playedBy: t.played_by, played: Number(t.played),
        },
        created,
        games: { total, ts },
        days: days.map((d) => ({ day: d.day, players: d.players, secs: d.secs })),
        week,
      };
    },
    async exportAll(limit) { return (await sql.query('select * from gd_profiles order by created asc limit $1', [limit])).map(row); },
  };
}

// ---------------------------------------------------------------- service

// adminEmails: Google emails (verified by Google) whose profiles get the admin tools. Set with the
// ADMIN_EMAILS env var on the server, never in the code.
// tz: where the admin is, so the Stats' days run midnight to midnight there.
export function createProfiles({ store = memoryStore(), now = () => Date.now(), log = console.log, adminEmails = [], tz = 'America/New_York' } = {}) {
  const ADMINS = new Set([].concat(adminEmails).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean));
  const isAdmin = (p) => !!(p && p.google && p.email && ADMINS.has(String(p.email).toLowerCase()));
  const BLOCKED = 'This profile has been blocked';
  const fails = new Map(); // name key → { n, until }
  const cache = new Map(); // token hash → profile id (saves a lookup per reconnect)

  const fail = (error, extra) => ({ ok: false, error, ...extra });

  function fresh(p) {
    p.data = { ...blankData(), ...(p.data || {}) };
    p.data.stats = { ...blankData().stats, ...(p.data.stats || {}) };
    return p;
  }

  // What anyone may see about a player.
  async function card(p, { withRank = true } = {}) {
    p = fresh(p);
    return {
      id: p.id, name: p.name, avatar: p.avatar || null, created: p.created, supporter: !!p.supporter,
      rating: p.rating, games: p.games, wins: p.wins,
      rank: withRank ? await store.rankOf(p) : null,
      stats: p.data.stats, awards: p.data.awards, best: p.data.best,
      badges: p.data.badges, recent: (p.data.recent || []).slice(-10),
    };
  }

  async function session(p) {
    const token = crypto.randomBytes(24).toString('base64url');
    await store.addSession(sha(token), p.id, now());
    cache.set(sha(token), p.id);
    return token;
  }

  async function signup(name, pin, { avatar = null, badges = null, google = null, email = null, news = false } = {}) {
    const clean = cleanProfileName(name);
    if (clean.length < 2) return fail('Pick a name with at least 2 letters');
    if (!google && !/^\d{4}$/.test(String(pin || ''))) return fail('Your PIN is 4 numbers');
    const p = {
      id: crypto.randomUUID(), name: clean, key: nameKey(clean), pin: google ? '' : hashPin(pin), google, email: email || null, news: !!news, avatar,
      created: now(), seen: now(), rating: START_RATING, games: 0, wins: 0, data: blankData(),
    };
    if (badges) p.data.badges = mergeBadges(p.data.badges, badges);
    if (!(await store.insert(p))) return fail('That name is taken. Sign in, or pick another name.');
    log(`profiles: new profile ${clean}`);
    return { ok: true, token: await session(p), profile: await card(p), admin: isAdmin(p) };
  }

  async function signin(name, pin) {
    const key = nameKey(name);
    const f = fails.get(key);
    if (f && f.until > now()) return fail(`Too many tries. Wait ${Math.ceil((f.until - now()) / 60000)} min.`);
    const p = key ? await store.byKey(key) : null;
    if (p && !p.pin) return fail('This profile signs in with Google');
    if (!p || !pinMatches(String(pin || ''), p.pin)) {
      const n = (f && !f.until ? f.n : 0) + 1; // a lock that ran out starts the count over
      fails.set(key, { n, until: n >= MAX_FAILS ? now() + LOCK_MS : 0 });
      return fail(p ? 'Wrong PIN' : 'No profile with that name');
    }
    fails.delete(key);
    if (p.banned) return fail(BLOCKED);
    p.seen = now();
    await store.save(p);
    return { ok: true, token: await session(p), profile: await card(p), admin: isAdmin(p) };
  }

  async function idFor(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 80) return null;
    const h = sha(token);
    if (cache.has(h)) return cache.get(h);
    const id = await store.session(h);
    if (id) cache.set(h, id);
    return id;
  }

  async function me(token) {
    const id = await idFor(token);
    const p = id && await store.byId(id);
    if (!p) return fail('Signed out', { signedOut: true });
    if (p.banned) return fail(BLOCKED, { signedOut: true, blocked: true });
    return { ok: true, admin: isAdmin(p), profile: { ...(await card(p)), google: !!p.google, pin: !!p.pin, email: p.email || null, news: !!p.news } };
  }

  // "Continue with Google", after server/google.js has checked the token (g = { sub, name }).
  //   A Google account we know → signs in to its profile.
  //   Signed in already (token) → adds Google to that profile, so either way works from then on.
  //   New → needs a crew name first: { needName, suggest }, then the page sends it again with name.
  // news: they ticked "email me about tournaments and updates" (a later sign-in never un-ticks it).
  async function google(g, { token = null, name = '', avatar = null, badges = null, news = false } = {}) {
    if (!g || !g.sub) return fail("Google sign-in didn't work");
    const touch = (p) => { if (g.email) p.email = g.email; if (news) p.news = true; p.seen = now(); };
    const known = await store.byGoogle(g.sub);
    if (known) {
      if (known.banned) return fail(BLOCKED);
      touch(known);
      await store.save(known);
      return { ok: true, token: await session(known), profile: await card(known), admin: isAdmin(known) };
    }
    const id = token ? await idFor(token) : null;
    const mine = id && await store.byId(id);
    if (mine) {
      if (mine.banned) return fail(BLOCKED);
      if (mine.google) return fail('This profile is already linked to another Google account');
      mine.google = g.sub;
      touch(mine);
      await store.save(mine);
      log(`profiles: ${mine.name} linked Google`);
      return { ok: true, linked: true, token: await session(mine), profile: await card(mine), admin: isAdmin(mine) };
    }
    if (!cleanProfileName(name)) return { ok: false, needName: true, suggest: cleanProfileName(g.name).split(' ')[0] || '' };
    return signup(name, '', { avatar, badges, google: g.sub, email: g.email || null, news });
  }

  async function signout(token) {
    if (typeof token === 'string') { cache.delete(sha(token)); await store.dropSession(sha(token)); }
    return { ok: true };
  }

  async function view(name) {
    const p = await store.byKey(nameKey(name));
    if (!p) return fail('No profile with that name');
    return { ok: true, profile: await card(p) };
  }

  async function leaders(limit = 50) {
    const top = await store.top(Math.min(100, Math.max(1, limit | 0)));
    return { ok: true, players: top.map((p, i) => ({ rank: i + 1, name: p.name, avatar: p.avatar || null, rating: p.rating, games: p.games, wins: p.wins, supporter: !!p.supporter })), total: await store.count() };
  }

  // The page's badge record (games, wins, earned) copied up. Counts only go up.
  async function saveBadges(token, badges) {
    const id = await idFor(token);
    const p = id && await store.byId(id);
    if (!p) return fail('Signed out', { signedOut: true });
    fresh(p);
    p.data.badges = mergeBadges(p.data.badges, badges);
    p.seen = now();
    await store.save(p);
    return { ok: true, badges: p.data.badges };
  }

  // A finished online game. players: [{ profile, name, seat }] for seats that had a profile.
  // Rating: each pair of profiled players counts as a match the winner took (Elo, K split
  // across the table). Games against CPUs still count as games and wins.
  async function recordGame({ state, room, players }) {
    if (!state || state.status === 'playing' || !players.length) return [];
    const loaded = [];
    for (const pl of players) {
      const p = await store.byId(pl.profile);
      if (p) loaded.push({ ...pl, p: fresh(p) });
    }
    if (!loaded.length) return [];
    const awards = gameAwards(state);
    const winner = state.winner;
    // Night Shift: everyone on the winning side won; it doesn't move ratings (they're for the classic game).
    // Raiders: the crew that got to the points won as usual; if the gang took the city, nobody did.
    const team = state.mode && state.mode !== 'raiders' ? nsWinners(state) : null;
    const isWin = (seat) => (team ? team.includes(seat) : seat === winner);
    const K = 32;
    const delta = new Map(loaded.map((l) => [l.p.id, 0]));
    const w = loaded.find((l) => l.seat === winner);
    if (w && loaded.length > 1 && !team) {
      const k = K / (loaded.length - 1);
      for (const l of loaded) {
        if (l === w) continue;
        const expect = 1 / (1 + 10 ** ((l.p.rating - w.p.rating) / 400));
        const d = Math.round(k * (1 - expect));
        delta.set(w.p.id, delta.get(w.p.id) + d);
        delta.set(l.p.id, delta.get(l.p.id) - d);
      }
    }
    const out = [];
    const t = now();
    for (const l of loaded) {
      const p = l.p;
      const won = isWin(l.seat);
      const pts = pointsOf(state, l.seat);
      const st = state.players[l.seat].stats || {};
      p.games++;
      if (won) p.wins++;
      p.rating += delta.get(p.id);
      for (const k of STAT_KEYS) p.data.stats[k] += Number(st[k]) || 0;
      for (const a of awards) if (a.who.includes(l.seat)) p.data.awards[a.id] = (p.data.awards[a.id] || 0) + 1;
      p.data.points += pts;
      p.data.best = Math.max(p.data.best || 0, pts);
      p.data.recent = [...(p.data.recent || []).slice(-19), { t, won, pts, n: state.players.length, rules: state.rules, mode: state.mode || undefined, to: state.winPoints, change: delta.get(p.id) }];
      p.seen = t;
      await store.save(p);
      out.push({ profile: p.id, seat: l.seat, won, change: delta.get(p.id), rating: p.rating, games: p.games, wins: p.wins });
    }
    try {
      await store.addGame({
        ts: t, room, rules: state.rules, rounds: state.round,
        players: state.players.map((pl, j) => ({ name: pl.name, bot: !!pl.isBot, pts: pointsOf(state, j), won: isWin(j), profile: (loaded.find((l) => l.seat === j) || {}).p?.id || null })),
      });
    } catch (err) { log(`profiles: could not save game: ${err}`); }
    log(`profiles: recorded game in ${room} for ${out.length} profile(s)`);
    return out;
  }

  // ---- admin tools (only for a profile whose verified Google email is in ADMIN_EMAILS)

  async function adminFor(token) {
    const id = await idFor(token);
    const p = id && await store.byId(id);
    return isAdmin(p) ? p : null;
  }

  // What the hub needs to know about a player: muted (no chat or voice) or blocked (can't play).
  async function flagsFor(id) {
    const p = id && await store.byId(id);
    return p ? { muted: !!p.muted, banned: !!p.banned, supporter: !!p.supporter, name: p.name } : null;
  }

  // Players, most recently seen first. The admin sees emails; nobody else ever does.
  async function adminList(q = '', limit = 100) {
    const find = String(q || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 60).toLowerCase(); // a name or an email
    const list = await store.list({ q: find, limit: Math.min(300, Math.max(1, limit | 0)) });
    return {
      ok: true,
      total: await store.count(),
      players: list.map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar || null, email: p.email || null, google: !!p.google, news: !!p.news,
        created: p.created, seen: p.seen, rating: p.rating, games: p.games, wins: p.wins, played: p.played || 0,
        muted: !!p.muted, banned: !!p.banned, supporter: !!p.supporter, admin: isAdmin(p),
      })),
    };
  }

  // ---- playtime: a signed-in page that's open and in use pings once a minute (POST /api/p/ping),
  // and each counted ping is a minute played. The minutes add up here and go to the database
  // every few minutes (flushPlay), not once a minute per player, so the free database can sleep.
  const PLAY_SECS = 60;
  const PING_GAP = 50_000; // two tabs, or a ping that comes early, still count a minute a minute
  const lastPing = new Map(); // profile id → its last counted ping
  const pending = new Map(); // 'day|id' → { id, day, secs, t }, not saved yet
  let flushing = null;
  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayKey = (t) => dayFmt.format(new Date(t)); // '2026-11-29'
  const back = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

  async function ping(token) {
    const id = await idFor(token);
    if (!id) return fail('Signed out', { signedOut: true });
    const t = now();
    if (t - (lastPing.get(id) || 0) < PING_GAP) return { ok: true, counted: false };
    lastPing.set(id, t);
    if (lastPing.size > 5000) for (const [k, v] of lastPing) if (t - v > 10 * 60_000) lastPing.delete(k);
    const day = dayKey(t);
    const k = `${day}|${id}`;
    const x = pending.get(k) || { id, day, secs: 0, t };
    x.secs += PLAY_SECS;
    x.t = t;
    pending.set(k, x);
    return { ok: true, counted: true };
  }

  // Save the minutes counted so far. If the database is down, they wait for the next try.
  async function flushPlay() {
    while (flushing) await flushing;
    if (!pending.size) return;
    const rows = [...pending.values()];
    pending.clear();
    flushing = Promise.resolve().then(() => store.play(rows)).catch((err) => {
      log(`profiles: could not save playtime: ${err}`);
      for (const r of rows) {
        const k = `${r.day}|${r.id}`;
        const x = pending.get(k);
        if (x) { x.secs += r.secs; x.t = Math.max(x.t, r.t); } else pending.set(k, r);
      }
    }).finally(() => { flushing = null; });
    await flushing;
  }

  // The admin's numbers: players, emails, sign-ups, playtime and games, today, this week and per day.
  async function adminStats(nDays = 14) {
    await flushPlay();
    const t = now();
    const today = dayKey(t);
    const keys = Array.from({ length: nDays }, (_, i) => back(today, nDays - 1 - i));
    const s = await store.stats({ since: t - (nDays + 1) * 86_400_000, fromDay: keys[0], weekDay: back(today, 6) });
    const by = new Map(keys.map((day) => [day, { day, signups: 0, players: 0, secs: 0, games: 0 }]));
    for (const c of s.created) { const d = by.get(dayKey(c)); if (d) d.signups++; }
    for (const g of s.games.ts) { const d = by.get(dayKey(g)); if (d) d.games++; }
    for (const p of s.days) { const d = by.get(p.day); if (d) { d.players = p.players; d.secs = p.secs; } }
    const days = [...by.values()];
    const week = days.slice(-7);
    const sum = (f) => week.reduce((n, d) => n + d[f], 0);
    const T = s.totals;
    const d0 = days[days.length - 1];
    return {
      ok: true, tz, today,
      players: { total: T.total, google: T.google, pin: T.pin, emails: T.emails, news: T.news, supporters: T.supporters, blocked: T.blocked, muted: T.muted },
      signups: { today: d0.signups, week: sum('signups') },
      active: { today: d0.players, week: s.week },
      play: { total: T.played, players: T.playedBy, avg: T.playedBy ? Math.round(T.played / T.playedBy) : 0, today: d0.secs, week: sum('secs') },
      games: { online: s.games.total, today: d0.games, week: sum('games') },
      days,
    };
  }

  // Every player, oldest first: the admin's spreadsheet and the news email list.
  async function adminExport() {
    await flushPlay();
    const list = await store.exportAll(5000);
    return {
      ok: true,
      players: list.map((p) => ({
        name: p.name, email: p.email || null, google: !!p.google, news: !!p.news, created: p.created, seen: p.seen,
        played: p.played || 0, games: p.games, wins: p.wins, rating: p.rating,
        all: Math.floor(Number(p.data && p.data.badges && p.data.badges.games)) || 0, // practice too, as their phone counted it
        supporter: !!p.supporter, banned: !!p.banned,
      })),
    };
  }

  // flags: { muted?, banned? }. An admin can't mute or block themselves or another admin.
  async function adminSet(admin, id, flags) {
    const p = id && await store.byId(id);
    if (!p) return fail('No such player');
    const f = {};
    if (flags.muted !== undefined) f.muted = !!flags.muted;
    if (flags.banned !== undefined) f.banned = !!flags.banned;
    if (flags.supporter !== undefined) f.supporter = !!flags.supporter;
    if (isAdmin(p) && (f.muted || f.banned)) return fail("Admins can't be muted or blocked");
    await store.setMod(p.id, f);
    log(`profiles: ${admin.name} set ${p.name} ${JSON.stringify(f)}`);
    return { ok: true, id: p.id, name: p.name, muted: f.muted ?? !!p.muted, banned: f.banned ?? !!p.banned, supporter: f.supporter ?? !!p.supporter };
  }

  return { kind: store.kind, signup, signin, signout, me, google, idFor, view, leaders, saveBadges, recordGame, adminFor, flagsFor, adminList, adminSet, isAdmin, ping, flushPlay, adminStats, adminExport };
}

export function mergeBadges(a, b) {
  const out = { games: 0, wins: 0, earned: {} };
  for (const r of [a, b]) {
    if (!r || typeof r !== 'object') continue;
    out.games = Math.max(out.games, Math.min(1e6, Number(r.games) || 0));
    out.wins = Math.max(out.wins, Math.min(1e6, Number(r.wins) || 0));
    const e = r.earned && typeof r.earned === 'object' ? r.earned : {};
    for (const [k, v] of Object.entries(e).slice(0, 64)) {
      if (!/^[a-z0-9-]{1,24}$/.test(k)) continue;
      const t = Number(v) || 1;
      out.earned[k] = out.earned[k] ? Math.min(out.earned[k], t) : t;
    }
  }
  return out;
}
