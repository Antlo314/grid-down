// Grid Down analytics: a small event log with counts, charts and funnels computed from it.
//
// Events come from two places:
//   - the page, through POST /api/event (visits, invite opens, intro watched/skipped, PDF opens, clicks)
//   - the hub (rooms created/joined, games started/finished, voice joins, most players at once)
// Everything is anonymous: a random id the browser makes for itself (vid), no names, no addresses.
// Events sit in memory (the dashboard reads from there) and are saved in batches through `store`
// (Postgres on Neon) so a Cloud Run restart does not lose them. With no store it is memory only.

const CLIENT_KINDS = new Set([
  'visit', 'invite_open', 'intro_start', 'intro_done', 'intro_skip', 'intro_replay',
  'pdf_open', 'donate_click', 'lumen_click', 'thanks_return', 'ping',
]);
const MAX_EVENTS = 300_000;
const VID_RE = /^[A-Za-z0-9_-]{8,40}$/;
const s = (x, n = 60) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
const sortCount = (map, top = 8) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([name, n]) => ({ name, n }));
const bump = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

export function deviceOf(ua = '') {
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|phone/i.test(ua)) return 'phone';
  return 'desktop';
}

export function countryOf(headers = {}) {
  const c = headers['x-vercel-ip-country'] || headers['cf-ipcountry'] || headers['x-appengine-country'] || headers['x-country-code'] || '';
  return /^[A-Za-z]{2}$/.test(String(c)) && String(c).toUpperCase() !== 'XX' ? String(c).toUpperCase() : '';
}

export function refHost(ref) {
  const v = s(ref, 200);
  if (!v) return 'direct';
  try { return new URL(v).hostname.replace(/^www\./, '') || 'direct'; } catch { return s(v, 40) || 'direct'; }
}

export function createAnalytics(opts = {}) {
  const store = opts.store || null;
  const now = opts.now || (() => Date.now());
  const tz = opts.tz || 'America/New_York';
  const log = opts.log || ((...a) => console.log(...a));
  const flushMs = opts.flushMs ?? 10_000;
  const bootTs = now();

  let events = [];            // { t, k, v, r, p } oldest first
  let buffer = [];            // not saved yet
  const live = new Map();     // vid → last ping time
  const dayPeak = new Map();  // day key → most players at once
  let loaded = !store;
  let loadError = null;
  let saveError = null;
  let savedCount = 0;
  const rate = new Map();     // ip → { n, t }

  const partsFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const hourCache = new Map();
  function when(t) {
    const hk = Math.floor(t / 3600_000);
    let w = hourCache.get(hk);
    if (!w) {
      const p = Object.fromEntries(partsFmt.formatToParts(new Date(hk * 3600_000)).map((x) => [x.type, x.value]));
      w = { day: `${p.year}-${p.month}-${p.day}`, hour: p.hour };
      if (hourCache.size > 5000) hourCache.clear();
      hourCache.set(hk, w);
    }
    return w;
  }

  function push(e) {
    events.push(e);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    if (e.k === 'peak') {
      const d = when(e.t).day;
      dayPeak.set(d, Math.max(dayPeak.get(d) || 0, Number(e.p.n) || 0));
    }
  }

  // ------------------------------------------------------------ recording

  // From the hub or the server itself.
  function track(kind, props = {}, vid = null, room = null) {
    const e = { t: now(), k: kind, v: vid && VID_RE.test(vid) ? vid : null, r: room ? s(room, 8) : null, p: props };
    push(e);
    buffer.push(e);
    if (buffer.length >= 50) flush();
    return e;
  }

  // Everything a page sends is checked: only known kinds, short strings, a sane id.
  function ingest(body, ctx = {}) {
    let b = body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { return false; } }
    if (!b || typeof b !== 'object' || !CLIENT_KINDS.has(b.k)) return false;
    const vid = typeof b.vid === 'string' && VID_RE.test(b.vid) ? b.vid : null;
    if (!vid) return false;
    const t = now();
    // a runaway page can't fill the log: 90 events a minute per address
    const ip = ctx.ip || '?';
    const r = rate.get(ip) || { n: 0, t };
    if (t - r.t > 60_000) { r.n = 0; r.t = t; }
    r.n += 1; rate.set(ip, r);
    if (rate.size > 5000) rate.clear();
    if (r.n > 90) return false;
    if (b.k === 'ping') { live.set(vid, t); return true; }
    const d = b.d && typeof b.d === 'object' ? b.d : {};
    const p = {};
    if (b.k === 'visit') {
      p.dev = deviceOf(ctx.ua);
      p.w = Math.max(0, Math.min(9999, Number(d.w) || 0)) || undefined;
      p.ref = refHost(d.ref);
      p.src = s(d.src, 30) || undefined;
      p.tz = s(d.tz, 40) || undefined;
      p.lang = s(d.lang, 12) || undefined;
      p.country = ctx.country || undefined;
      p.invite = d.invite ? 1 : undefined;
      p.thanks = d.thanks ? 1 : undefined;
      p.pwa = d.pwa ? 1 : undefined;
      live.set(vid, t);
    } else if (b.k === 'intro_skip' || b.k === 'intro_done') {
      p.scene = Math.max(0, Math.min(9, Number(d.scene) || 0));
    } else if (b.k === 'pdf_open' || b.k === 'donate_click' || b.k === 'lumen_click') {
      p.from = s(d.from, 20) || undefined;
    }
    for (const key of Object.keys(p)) if (p[key] === undefined) delete p[key];
    const room = b.k === 'invite_open' ? s(d.room, 4).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
    track(b.k, p, vid, room);
    return true;
  }

  // The most players seated at once, per day.
  function notePlayers(n) {
    if (!(n > 0)) return;
    const d = when(now()).day;
    if (n > (dayPeak.get(d) || 0)) track('peak', { n });
  }

  // ------------------------------------------------------------ saving

  let flushing = null;
  async function flush() {
    if (!store) return;
    if (flushing) return flushing;
    flushing = (async () => {
      while (buffer.length) {
        const batch = buffer.splice(0, 500);
        try { await store.append(batch); savedCount += batch.length; saveError = null; }
        catch (err) {
          saveError = String(err && err.message || err).slice(0, 160);
          buffer = batch.concat(buffer).slice(-5000);
          log(`analytics: save failed: ${saveError}`);
          break;
        }
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }
  const timer = store ? setInterval(() => { flush(); }, flushMs) : null;
  if (timer && timer.unref) timer.unref();

  // Read what earlier runs saved. Events from before this boot only, so nothing counts twice.
  const ready = store
    ? Promise.resolve().then(() => store.load(bootTs)).then((rows) => {
      const mine = events;
      events = []; dayPeak.clear();
      for (const e of rows) push(e);
      for (const e of mine) push(e);
      loaded = true;
      log(`analytics: loaded ${rows.length} saved event(s)`);
    }).catch((err) => { loadError = String(err && err.message || err).slice(0, 160); loaded = true; log(`analytics: load failed: ${loadError}`); })
    : Promise.resolve();

  // ------------------------------------------------------------ numbers

  const uniq = (list) => new Set(list.filter(Boolean));

  function totals(list) {
    const by = {};
    for (const e of list) (by[e.k] || (by[e.k] = [])).push(e);
    const g = (k) => by[k] || [];
    const visits = g('visit');
    const days = new Map();
    for (const e of visits) { if (!e.v) continue; if (!days.has(e.v)) days.set(e.v, new Set()); days.get(e.v).add(when(e.t).day); }
    let peak = 0;
    for (const e of g('peak')) peak = Math.max(peak, Number(e.p.n) || 0);
    return {
      visits: visits.length,
      visitors: uniq(visits.map((e) => e.v)).size,
      returning: [...days.values()].filter((d) => d.size > 1).length,
      inviteOpens: g('invite_open').length,
      inviteVisitors: uniq(g('invite_open').map((e) => e.v)).size,
      introStarted: g('intro_start').length,
      introFinished: g('intro_done').length,
      introSkipped: g('intro_skip').length,
      introReplays: g('intro_replay').length,
      pdfOpens: g('pdf_open').length,
      donateClicks: g('donate_click').length,
      lumenClicks: g('lumen_click').length,
      thanksReturns: g('thanks_return').length,
      roomsCreated: g('room_create').length,
      roomsJoined: g('room_join').length,
      gamesStarted: g('game_start').length,
      gamesFinished: g('game_finish').length,
      voiceJoins: g('voice_join').length,
      voiceUsers: uniq(g('voice_join').map((e) => e.v)).size,
      peakPlayers: peak,
    };
  }

  function funnel(list) {
    const vids = (k) => uniq(list.filter((e) => e.k === k).map((e) => e.v));
    const vidsIn = (k) => { const out = new Set(); for (const e of list) if (e.k === k && Array.isArray(e.p.vids)) for (const v of e.p.vids) if (v) out.add(v); return out; };
    const visited = vids('visit');
    const opened = vids('invite_open');
    const joined = new Set([...vids('room_join')]);
    const created = vids('room_create');
    const started = vidsIn('game_start');
    const finished = vidsIn('game_finish');
    const meet = (a, b) => new Set([...a].filter((x) => b.has(x)));
    const inRoom = new Set([...joined, ...created]);
    const i1 = opened, i2 = meet(i1, joined), i3 = meet(i2, started), i4 = meet(i3, finished);
    const a1 = visited, a2 = meet(a1, inRoom), a3 = meet(a2, started), a4 = meet(a3, finished);
    return {
      invite: [{ name: 'Opened an invite link', n: i1.size }, { name: 'Joined the room', n: i2.size }, { name: 'Played a game', n: i3.size }, { name: 'Finished a game', n: i4.size }],
      everyone: [{ name: 'Visited', n: a1.size }, { name: 'Created or joined a room', n: a2.size }, { name: 'Played a game', n: a3.size }, { name: 'Finished a game', n: a4.size }],
    };
  }

  function stats(hubStats = {}) {
    const t = now();
    const today = when(t).day;
    const todayList = events.filter((e) => when(e.t).day === today);

    // 14 days and 24 hours, zero filled
    const dayKeys = [];
    for (let i = 13; i >= 0; i--) dayKeys.push(when(t - i * 86400_000).day);
    const dayRows = new Map(dayKeys.map((d) => [d, { d, visits: 0, visitors: new Set(), invites: 0, rooms: 0, started: 0, finished: 0, voice: 0 }]));
    const hourRows = [];
    for (let i = 23; i >= 0; i--) { const w = when(t - i * 3600_000); hourRows.push({ key: `${w.day} ${w.hour}`, h: w.hour, visits: 0, rooms: 0, started: 0, invites: 0 }); }
    const hourIdx = new Map(hourRows.map((h, i) => [h.key, i]));
    for (const e of events) {
      const w = when(e.t);
      const d = dayRows.get(w.day);
      if (d) {
        if (e.k === 'visit') { d.visits++; if (e.v) d.visitors.add(e.v); }
        else if (e.k === 'invite_open') d.invites++;
        else if (e.k === 'room_create') d.rooms++;
        else if (e.k === 'game_start') d.started++;
        else if (e.k === 'game_finish') d.finished++;
        else if (e.k === 'voice_join') d.voice++;
      }
      const hi = hourIdx.get(`${w.day} ${w.hour}`);
      if (hi !== undefined) {
        const h = hourRows[hi];
        if (e.k === 'visit') h.visits++; else if (e.k === 'room_create') h.rooms++; else if (e.k === 'game_start') h.started++; else if (e.k === 'invite_open') h.invites++;
      }
    }

    // who, from where, on what
    const firstVisit = new Map();
    const refs = new Map(); const srcs = new Map(); const srcOpens = new Map(); const srcVids = new Map();
    for (const e of events) {
      if (e.k !== 'visit') continue;
      if (e.v && !firstVisit.has(e.v)) firstVisit.set(e.v, e);
      bump(refs, e.p.ref || 'direct');
    }
    const dev = new Map(); const geo = new Map();
    for (const e of firstVisit.values()) {
      bump(dev, e.p.dev || 'desktop');
      bump(geo, e.p.country || (e.p.tz ? `tz ${e.p.tz}` : 'unknown'));
      if (e.p.src) { bump(srcs, e.p.src); if (!srcVids.has(e.p.src)) srcVids.set(e.p.src, new Set()); srcVids.get(e.p.src).add(e.v); }
    }
    const joinedVids = uniq(events.filter((e) => e.k === 'room_join' || e.k === 'room_create').map((e) => e.v));
    const openedVids = uniq(events.filter((e) => e.k === 'invite_open').map((e) => e.v));
    const sources = [...srcVids.entries()].map(([name, set]) => ({
      name, visitors: set.size,
      opened: [...set].filter((v) => openedVids.has(v)).length,
      joined: [...set].filter((v) => joinedVids.has(v)).length,
    })).sort((a, b) => b.visitors - a.visitors).slice(0, 10);

    const label = (e) => {
      const who = e.v ? e.v.slice(0, 4) : 'server';
      switch (e.k) {
        case 'visit': return `${who} visited (${e.p.dev || '?'}${e.p.ref && e.p.ref !== 'direct' ? `, from ${e.p.ref}` : ''}${e.p.src ? `, src ${e.p.src}` : ''})`;
        case 'invite_open': return `${who} opened invite ${e.r || ''}`.trim();
        case 'intro_start': return `${who} started the intro`;
        case 'intro_done': return `${who} watched the whole intro`;
        case 'intro_skip': return `${who} skipped the intro`;
        case 'intro_replay': return `${who} replayed the intro`;
        case 'pdf_open': return `${who} opened the rulebook PDF`;
        case 'donate_click': return `${who} tapped Support the game`;
        case 'lumen_click': return `${who} tapped the Lumen Labs link`;
        case 'thanks_return': return `${who} came back from donating`;
        case 'room_create': return `${who} opened room ${e.r}`;
        case 'room_join': return `${who} joined room ${e.r}`;
        case 'game_start': return `Game started in ${e.r}: ${e.p.humans || 0} player(s) + ${e.p.bots || 0} CPU`;
        case 'game_finish': return `Game finished in ${e.r}: round ${e.p.rounds || '?'}`;
        case 'voice_join': return `${who} turned on voice in ${e.r}`;
        case 'peak': return `New high: ${e.p.n} players at once`;
        default: return e.k;
      }
    };
    const recent = events.slice(-40).reverse().map((e) => ({ t: e.t, k: e.k, text: label(e) }));

    let allPeak = 0;
    for (const n of dayPeak.values()) allPeak = Math.max(allPeak, n);

    return {
      now: t,
      tz,
      since: events.length ? events[0].t : null,
      eventCount: events.length,
      storage: {
        kind: store ? store.kind : 'memory',
        persistent: !!store && !loadError && !saveError,
        loaded, loadError, saveError, unsaved: buffer.length, saved: savedCount,
      },
      live: {
        players: hubStats.players || 0,
        rooms: hubStats.rooms || 0,
        playing: hubStats.playing || 0,
        voice: hubStats.voice || 0,
        visitors: [...live.values()].filter((x) => t - x < 120_000).length,
      },
      today: { ...totals(todayList), peakPlayers: dayPeak.get(today) || 0 },
      all: { ...totals(events), peakPlayers: allPeak },
      funnel: funnel(events),
      funnelToday: funnel(todayList),
      days: dayKeys.map((k) => { const d = dayRows.get(k); return { d: k, visits: d.visits, visitors: d.visitors.size, invites: d.invites, rooms: d.rooms, started: d.started, finished: d.finished, voice: d.voice }; }),
      hours: hourRows.map(({ h, visits, rooms, started, invites }) => ({ h, visits, rooms, started, invites })),
      devices: sortCount(dev, 4),
      referrers: sortCount(refs, 8),
      countries: sortCount(geo, 8),
      sources,
      recent,
    };
  }

  return { track, ingest, notePlayers, flush, stats, ready, isLoaded: () => loaded, _events: () => events };
}
