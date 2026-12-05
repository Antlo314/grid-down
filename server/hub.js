// Online rooms, with no networking in it: server.js feeds it messages from
// WebSockets, and the tests feed it messages directly.
//
//   const hub = createHub({ send(connId, msg), close(connId) })
//   hub.connect(id) · hub.message(id, msg) · hub.disconnect(id) · hub.idleSweep()
//
// The server holds the real game state and runs every move through the rules
// engine; each player is sent only what they may see (viewFor). CPU crews and
// the turn timers run here too.

import crypto from 'node:crypto';
import { createGame, act, actors, viewFor } from '../public/js/shared/engine.js';
import { botAction, timeoutMove } from '../public/js/shared/bot.js';
import { animMs } from '../public/js/shared/pace.js';
import { PLAYER_COLORS, BOT_NAMES, cleanAvatar } from '../public/js/shared/board.js';
import { getRules, hasRules, cleanLength } from '../public/js/shared/rules/index.js';
import { MODE as NIGHT_SHIFT, MIN_PLAYERS as NS_MIN } from '../public/js/shared/nightshift.js';
import { MODE as TEAMS, SIZES as TEAM_SIZES } from '../public/js/shared/teams.js';
import { MODE as RAIDERS } from '../public/js/shared/raiders.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createHub(opts = {}) {
  const send = opts.send || (() => {});
  const close = opts.close || (() => {});
  const now = opts.now || (() => Date.now());
  const T = opts.timers || { setTimeout, clearTimeout };
  const turnMs = (opts.turnSeconds ?? 120) * 1000;
  const answerMs = (opts.answerSeconds ?? 40) * 1000;
  const thinkMs = opts.thinkMs ?? 900;
  // Night Shift: everyone acts at once, against one clock per phase.
  const phaseMs = { dusk: 40000, dawn: 60000, vote: 30000, ...(opts.phaseMs || {}) };
  const awayMs = opts.awayMs ?? 3000;
  const closeAfterMs = opts.closeAfterMs ?? 10 * 60 * 1000;
  const lobbyGraceMs = opts.lobbyGraceMs ?? 15000;
  const idleMs = opts.idleMs ?? 15 * 60 * 1000;
  const maxRooms = opts.maxRooms ?? 500;
  const lobbyVoiceMax = opts.lobbyVoiceMax ?? 8; // voice is phone-to-phone, so the open mic has a cap
  const log = opts.log || ((...a) => console.log(...a));
  const profiles = opts.profiles || null; // server/profiles.js: records finished games for signed-in players

  const rooms = new Map();
  const conns = new Map(); // connId → { code, pid, seen, bucket, lastChat, lobby, watch }
  // Admin moderation, by profile id: muted (no chat, no voice) or banned (blocked from playing).
  // Filled in when a connection signs in (auth) and when the admin changes it.
  const mod = new Map();
  const isMuted = (connId) => { const c = conns.get(connId); return !!(c && c.profile && mod.get(c.profile)?.muted); };
  const isSupporter = (profile) => !!(profile && mod.get(profile)?.supporter);
  const MUTED_NOTE = { t: 'mod', muted: true };

  // The open lobby: everyone who's in it, its chat, and the list of open rooms.
  // People here are known by a number, never their player id (that id is their seat key).
  const lobby = { members: new Map(), chat: [], timer: null, seq: 0 }; // connId → { n, name, avatar }

  // ---------------------------------------------------------------- helpers

  function makeCode() {
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 14) || 'Crew';
  const validPid = (p) => typeof p === 'string' && /^[\w-]{8,40}$/.test(p);

  function freeColor(room) {
    const used = new Set(room.players.map((p) => p.color));
    return (PLAYER_COLORS.find((c) => !used.has(c.id)) || PLAYER_COLORS[0]).id;
  }

  const pickable = (id) => typeof id === 'string' && hasRules(id) && !getRules(id).hidden;
  const cleanMode = (m) => (m === NIGHT_SHIFT || m === TEAMS || m === RAIDERS ? m : null);
  const rulesFor = (room) => getRules(room.rules);

  function roomView(room) {
    return {
      code: room.code,
      rules: room.rules,
      mode: room.mode || null,
      modes: [NIGHT_SHIFT, TEAMS, RAIDERS], // the modes this server runs (an older client page hides what its server lacks)
      winPoints: room.winPoints || 10,
      hostId: room.hostId,
      status: room.state ? room.state.status : 'lobby',
      open: room.open !== false,
      watchers: room.watchers ? room.watchers.size : 0,
      players: room.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, isBot: p.isBot, avatar: p.avatar || null, connected: p.isBot || p.connected,
        voice: !!(p.voice && !p.isBot), muted: !!(p.voice && p.voiceMuted), pro: !!p.profile, sup: isSupporter(p.profile),
      })),
    };
  }

  function seatsOnline(room) {
    return room.players.filter((p) => !p.isBot && p.connected && p.connId);
  }

  function broadcastRoom(room) {
    const msg = { t: 'room', room: roomView(room) };
    for (const p of seatsOnline(room)) send(p.connId, msg);
    for (const w of room.watchers || []) send(w, msg);
    lobbyDirty();
  }

  function sendGame(room, seat) {
    if (!room.state || !seat.connId) return;
    send(seat.connId, { t: 'game', state: viewFor(room.state, seat.id), deadlines: room.deadlines, now: now() });
  }

  // Watchers see what everyone at the table sees: the board, the counts, no one's hand.
  function sendWatch(room, connId) {
    if (!room.state) return;
    send(connId, { t: 'game', state: viewFor(room.state, ''), deadlines: room.deadlines, now: now(), watching: true });
  }

  function broadcastGame(room) {
    for (const p of seatsOnline(room)) sendGame(room, p);
    for (const w of room.watchers || []) sendWatch(room, w);
  }

  // ---------------------------------------------------------------- the open lobby

  function openRooms() {
    const out = [];
    for (const room of rooms.values()) {
      if (room.open === false) continue;
      const people = room.players.filter((p) => !p.isBot && p.connected);
      if (!people.length) continue;
      const host = room.players.find((p) => p.id === room.hostId);
      const st = room.state;
      out.push({
        code: room.code,
        rules: room.rules,
        mode: room.mode || null,
        winPoints: room.winPoints || 10,
        host: host ? host.name : people[0].name,
        names: room.players.map((p) => p.name).slice(0, 6),
        n: room.players.length,
        max: rulesFor(room).players.max,
        status: !st ? 'waiting' : st.status === 'playing' ? 'playing' : 'over',
        round: st ? st.round : 0,
        watchers: room.watchers ? room.watchers.size : 0,
      });
    }
    const rank = { waiting: 0, playing: 1, over: 2 };
    return out.sort((a, b) => rank[a.status] - rank[b.status] || b.n - a.n).slice(0, 40);
  }

  function lobbyState() {
    let playing = 0;
    for (const r of rooms.values()) playing += r.players.filter((p) => !p.isBot && p.connected).length;
    return {
      t: 'lobby',
      people: [...lobby.members].map(([id, m]) => ({ n: m.n, name: m.name, avatar: m.avatar, voice: !!m.voice, muted: !!(m.voice && m.muted), sup: isSupporter(conns.get(id)?.profile) })),
      voiceMax: lobbyVoiceMax,
      rooms: openRooms(),
      playing,
    };
  }

  // Room changes come in bursts; the lobby hears about them a moment later, once.
  function lobbyDirty() {
    if (!lobby.members.size || lobby.timer) return;
    lobby.timer = T.setTimeout(() => {
      lobby.timer = null;
      const msg = lobbyState();
      for (const id of lobby.members.keys()) send(id, msg);
    }, 400);
  }

  function leaveLobby(connId) {
    const was = lobby.members.get(connId);
    if (!lobby.members.delete(connId)) return;
    const c = conns.get(connId);
    if (c) c.lobby = false;
    if (was && was.voice) lobbyNow();
    else lobbyDirty();
  }

  // Voice changes should be heard right away, not 400 ms later.
  function lobbyNow() {
    T.clearTimeout(lobby.timer);
    lobby.timer = null;
    const msg = lobbyState();
    for (const id of lobby.members.keys()) send(id, msg);
  }

  // The open mic in the lobby: people are 'L<n>' (their lobby number, never their player id).
  function lobbyVoice(connId, m) {
    const me = lobby.members.get(connId);
    if (!me) return;
    const op = m && m.op;
    if (op === 'state') {
      const on = !!m.on;
      if (on && !me.voice && [...lobby.members.values()].filter((x) => x.voice).length >= lobbyVoiceMax) {
        send(connId, { t: 'voice', op: 'full', max: lobbyVoiceMax });
        return;
      }
      me.voice = on;
      me.muted = on && !!m.muted;
      lobbyNow();
      return;
    }
    if (op !== 'rtc' || !me.voice || typeof m.to !== 'string') return;
    const n = Number((/^L(\d{1,9})$/.exec(m.to) || [])[1]);
    if (!n || n === me.n) return;
    let destId = null;
    for (const [id, x] of lobby.members) if (x.n === n && x.voice) { destId = id; break; }
    if (!destId) return;
    const data = cleanRtc(m.data);
    if (!data) return;
    send(destId, { t: 'voice', op: 'rtc', from: `L${me.n}`, data });
  }

  function unwatch(connId) {
    const c = conns.get(connId);
    const room = c && c.watch && rooms.get(c.watch);
    if (c) c.watch = null;
    if (!room || !room.watchers) return;
    room.watchers.delete(connId);
    broadcastRoom(room);
    if (!room.players.some((p) => !p.isBot && p.connected) && !room.watchers.size) closeRoomLater(room);
  }

  const reply = (connId, rid, obj) => send(connId, { t: 'reply', rid: rid ?? null, ...obj });

  // ---------------------------------------------------------------- timers and CPUs

  // CPUs wait for clients to finish showing the last move (see shared/pace.js).

  function schedule(room) {
    T.clearTimeout(room.timer);
    room.timer = null;
    room.deadlines = null;
    const s = room.state;
    if (!s || s.status !== 'playing') return;
    const t = now();
    const extra = animMs(s.ev);
    const deadlines = {};
    let best = null;
    // A Night Shift phase has one clock for everybody, set when the phase starts.
    const together = !!(s.mode && phaseMs[s.phase]);
    if (together) {
      const key = `${s.ns.night}:${s.phase}`;
      if (room.phaseKey !== key) { room.phaseKey = key; room.phaseEnd = t + phaseMs[s.phase] + extra; }
    }
    for (const j of actors(s)) {
      const pid = s.players[j].id;
      const seat = room.players.find((p) => p.id === pid);
      let delay;
      let move = null;
      if (!seat || seat.isBot || !seat.connected) {
        move = botAction(s, pid);
        if (!move) continue;
        delay = (seat && seat.isBot ? thinkMs : awayMs) + extra;
      } else {
        const answering = s.phase === 'discard' || (s.trade && j !== s.turn);
        delay = together ? Math.max(0, room.phaseEnd - t) : (answering ? answerMs : turnMs) + extra;
        deadlines[pid] = t + delay;
      }
      if (!best || delay < best.delay) best = { delay, pid, move };
    }
    room.deadlines = Object.keys(deadlines).length ? deadlines : null;
    if (best) room.timer = T.setTimeout(() => autoPlay(room, best.pid, best.move), best.delay);
  }

  function autoPlay(room, pid, move) {
    room.timer = null;
    const s = room.state;
    if (!s || s.status !== 'playing') return;
    const m = move || timeoutMove(s, pid);
    if (!m) { schedule(room); return; }
    let r = act(s, pid, m);
    if (!r.ok) {
      // Shouldn't happen; keep the game moving rather than stall.
      log(`autoplay rejected in ${room.code}: ${JSON.stringify(m)} → ${r.error}`);
      const fallback = timeoutMove(s, pid);
      r = fallback ? act(s, pid, fallback) : r;
      if (!r.ok) { room.timer = T.setTimeout(() => schedule(room), 5000); return; }
    }
    applyState(room, r.state);
  }

  function applyState(room, state) {
    room.state = state;
    schedule(room);
    broadcastGame(room);
    if (state.status !== 'playing') {
      lobbyDirty();
      T.clearTimeout(room.timer);
      log(`game over in ${room.code}: ${state.players[state.winner]?.name} won in round ${state.round}`);
      recordForProfiles(room, state);
    }
  }

  // Once per game: count it for every seat that had a profile, then tell each of them.
  function recordForProfiles(room, state) {
    if (!profiles || room.recorded === state) return;
    room.recorded = state;
    const players = [];
    state.players.forEach((pl, j) => {
      const seat = room.players.find((p) => p.id === pl.id);
      if (seat && !seat.isBot && seat.profile) players.push({ profile: seat.profile, name: seat.name, seat: j });
    });
    if (!players.length) return;
    profiles.recordGame({ state, room: room.code, players }).then((out) => {
      for (const r of out) {
        const seat = room.players.find((p) => p.profile === r.profile);
        if (seat && seat.connId) send(seat.connId, { t: 'record', ...r });
      }
    }).catch((err) => log(`profiles: record failed in ${room.code}: ${err && err.stack ? err.stack : err}`));
  }

  // ---------------------------------------------------------------- rooms

  function closeRoomLater(room) {
    T.clearTimeout(room.closeTimer);
    room.closeTimer = T.setTimeout(() => {
      if (!room.players.some((p) => !p.isBot && p.connected)) {
        for (const w of room.watchers || []) { const wc = conns.get(w); if (wc) wc.watch = null; send(w, { t: 'kicked', closed: true }); }
        T.clearTimeout(room.timer);
        rooms.delete(room.code);
      }
    }, closeAfterMs);
  }

  function pickHost(room) {
    if (room.players.some((p) => p.id === room.hostId && !p.isBot && p.connected)) return;
    const next = room.players.find((p) => !p.isBot && p.connected) || room.players.find((p) => !p.isBot);
    room.hostId = next ? next.id : null;
  }

  function joinRoom(connId, room, name, pid, rid, avatar) {
    const c = conns.get(connId);
    if (!c) return;
    const id = validPid(pid) ? pid : crypto.randomUUID();
    if (room.kicked && (room.kicked.has(id) || (c.profile && room.kicked.has(c.profile)))) return reply(connId, rid, { ok: false, error: 'You were removed from that room' });
    let seat = room.players.find((p) => p.id === id);
    if (!seat) {
      if (room.state && room.state.status === 'playing') return reply(connId, rid, { ok: false, error: 'That game already started' });
      const max = rulesFor(room).players.max;
      if (room.players.length >= max) return reply(connId, rid, { ok: false, error: `That room is full (${max} max)` });
      seat = { id, name: cleanName(name), color: freeColor(room), isBot: false, avatar: cleanAvatar(avatar), connected: true, connId };
      room.players.push(seat);
    } else if (!room.state && name) {
      seat.name = cleanName(name);
      if (avatar !== undefined) seat.avatar = cleanAvatar(avatar);
    }
    if (c.code && c.code !== room.code) leaveRoom(connId);
    leaveLobby(connId);
    unwatch(connId);
    seat.connected = true;
    seat.connId = connId;
    if (c.profile && (!room.state || room.state.status !== 'playing' || !seat.profile)) seat.profile = c.profile;
    c.code = room.code;
    c.pid = id;
    T.clearTimeout(room.closeTimer);
    pickHost(room);
    if (!room.hostId) room.hostId = id;
    reply(connId, rid, { ok: true, code: room.code, pid: id });
    broadcastRoom(room);
    if (room.state) {
      schedule(room);
      broadcastGame(room);
    }
  }

  function leaveRoom(connId) {
    const c = conns.get(connId);
    const room = c && rooms.get(c.code);
    if (c) c.code = null;
    if (!room) return;
    const seat = room.players.find((p) => p.id === c.pid);
    if (!seat || seat.connId !== connId) return;
    seat.connId = null;
    seat.voice = false;
    seat.voiceMuted = false;
    if (!room.state || room.state.status !== 'playing') room.players = room.players.filter((p) => p !== seat);
    else seat.connected = false;
    pickHost(room);
    if (!room.players.some((p) => !p.isBot && p.connected)) closeRoomLater(room);
    broadcastRoom(room);
    if (room.state && room.state.status === 'playing') { schedule(room); broadcastGame(room); }
  }

  // ---------------------------------------------------------------- messages

  const HANDLERS = {
    ping(connId) { send(connId, { t: 'pong' }); },

    // Links this connection (and its seat) to a signed-in profile, so finished games count.
    auth(connId, m) {
      if (!profiles) return reply(connId, m.rid, { ok: false, error: 'Profiles are off' });
      profiles.idFor(m.token).then(async (id) => {
        const c = conns.get(connId);
        if (!c) return;
        c.profile = id || null;
        const flags = id && profiles.flagsFor ? await profiles.flagsFor(id) : null;
        if (flags) mod.set(id, { muted: flags.muted, banned: flags.banned, supporter: !!flags.supporter });
        if (flags && flags.banned) { hangUp(connId, { blocked: true }); return; }
        if (flags && flags.supporter) { if (lobby.members.has(connId)) lobbyNow(); const r = rooms.get(c.code); if (r) broadcastRoom(r); }
        const room = rooms.get(c.code);
        const seat = room && room.players.find((p) => p.id === c.pid && p.connId === connId);
        if (seat && id && (!room.state || room.state.status !== 'playing' || !seat.profile)) { seat.profile = id; broadcastRoom(room); }
        reply(connId, m.rid, { ok: !!id, error: id ? undefined : 'Signed out' });
      }).catch((err) => {
        log(`profiles: auth failed: ${err}`);
        reply(connId, m.rid, { ok: false, error: 'Profiles are down right now' });
      });
    },

    create(connId, m) {
      if (rooms.size >= maxRooms) return reply(connId, m.rid, { ok: false, error: 'Too many rooms open right now. Try again in a bit.' });
      leaveRoom(connId);
      const code = makeCode();
      const room = { code, rules: pickable(m.rules) ? m.rules : 'base', mode: cleanMode(m.mode), hostId: null, players: [], state: null, timer: null, deadlines: null, createdAt: now(), open: m.open !== false, watchers: new Set(), winPoints: cleanLength(m.winPoints) };
      rooms.set(code, room);
      log(`room ${code} opened`);
      joinRoom(connId, room, m.name, m.pid, m.rid, m.avatar);
    },

    join(connId, m) {
      const code = String(m.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return reply(connId, m.rid, { ok: false, error: `No room with the code ${code.slice(0, 4) || '?'}` });
      joinRoom(connId, room, m.name, m.pid, m.rid, m.avatar);
    },

    leave(connId) { leaveRoom(connId); },

    // the open lobby
    lobby(connId, m) {
      const c = conns.get(connId);
      leaveRoom(connId);
      unwatch(connId);
      if (!lobby.members.has(connId)) lobby.members.set(connId, { n: ++lobby.seq, name: cleanName(m.name), avatar: cleanAvatar(m.avatar) });
      else Object.assign(lobby.members.get(connId), { name: cleanName(m.name), avatar: cleanAvatar(m.avatar) });
      c.lobby = true;
      reply(connId, m.rid, { ok: true, me: lobby.members.get(connId).n });
      send(connId, { ...lobbyState(), chat: lobby.chat });
      lobbyDirty();
    },

    lobbyLeave(connId) { leaveLobby(connId); },

    lobbyChat(connId, m) {
      const c = conns.get(connId);
      const who = lobby.members.get(connId);
      const text = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 140);
      if (who && text && isMuted(connId)) { send(connId, MUTED_NOTE); return; }
      if (!who || !text || now() - (c.lastChat || 0) < 800) return;
      c.lastChat = now();
      const msg = { t: 'lobbyChat', n: who.n, name: who.name, avatar: who.avatar, text, at: now() };
      lobby.chat.push(msg);
      if (lobby.chat.length > 40) lobby.chat.shift();
      for (const id of lobby.members.keys()) send(id, msg);
    },

    // watch a game without a seat
    watch(connId, m) {
      const c = conns.get(connId);
      const code = String(m.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room || !room.state) return reply(connId, m.rid, { ok: false, error: room ? "That game hasn't started yet" : 'That game is over' });
      if (room.open === false) return reply(connId, m.rid, { ok: false, error: 'That room is private' });
      if (!room.watchers) room.watchers = new Set();
      if (room.watchers.size >= 30) return reply(connId, m.rid, { ok: false, error: 'That game has a full crowd watching' });
      leaveRoom(connId);
      leaveLobby(connId);
      if (c.watch && c.watch !== code) unwatch(connId);
      c.watch = code;
      c.watchName = cleanName(m.name);
      room.watchers.add(connId);
      T.clearTimeout(room.closeTimer);
      reply(connId, m.rid, { ok: true, code });
      broadcastRoom(room);
      sendWatch(room, connId);
    },

    unwatch(connId) { unwatch(connId); },

    setOpen(connId, m) {
      const room = hostRoom(connId);
      if (!room) return reply(connId, m.rid, { ok: false, error: 'Only the host can change that' });
      room.open = !!m.open;
      if (!room.open && room.watchers) {
        for (const w of room.watchers) { const wc = conns.get(w); if (wc) wc.watch = null; send(w, { t: 'kicked', closed: true }); }
        room.watchers.clear();
      }
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
    },

    addBot(connId, m) {
      const room = hostRoom(connId);
      if (!room || room.state) return reply(connId, m.rid, { ok: false, error: 'Only the host can add CPUs before the game' });
      if (room.players.length >= rulesFor(room).players.max) return reply(connId, m.rid, { ok: false, error: 'The room is full' });
      const taken = new Set(room.players.map((p) => p.name));
      const name = BOT_NAMES.find((n) => !taken.has(n)) || `CPU ${room.players.length + 1}`;
      room.players.push({ id: `bot-${crypto.randomUUID().slice(0, 8)}`, name, color: freeColor(room), isBot: true, avatar: cleanAvatar(name.toLowerCase()), connected: true, connId: null });
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
    },

    setRules(connId, m) {
      const room = hostRoom(connId);
      if (!room || room.state) return reply(connId, m.rid, { ok: false, error: 'Only the host can pick the map, before the game' });
      if (!pickable(m.rules)) return reply(connId, m.rid, { ok: false, error: 'Unknown map' });
      const R = getRules(m.rules);
      if (room.players.length > R.players.max) return reply(connId, m.rid, { ok: false, error: `${R.short} fits ${R.players.max} crews. Remove someone first.` });
      room.rules = R.id;
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
    },

    // Classic, or Night Shift (secret Looters, nights and votes; 4+ crews).
    setMode(connId, m) {
      const room = hostRoom(connId);
      if (!room || room.state) return reply(connId, m.rid, { ok: false, error: 'Only the host can pick the game, before it starts' });
      room.mode = cleanMode(m.mode);
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
    },

    setLength(connId, m) {
      const room = hostRoom(connId);
      if (!room || room.state) return reply(connId, m.rid, { ok: false, error: 'Only the host can pick the game length, before the game' });
      room.winPoints = cleanLength(m.points);
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
      lobbyDirty();
    },

    kick(connId, m) {
      const room = hostRoom(connId);
      if (!room || room.state || m.id === room.hostId) return reply(connId, m.rid, { ok: false });
      const seat = room.players.find((p) => p.id === m.id);
      room.players = room.players.filter((p) => p.id !== m.id);
      if (seat && seat.connId) {
        const other = conns.get(seat.connId);
        if (other) other.code = null;
        send(seat.connId, { t: 'kicked' });
      }
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
    },

    start(connId, m) {
      const room = hostRoom(connId);
      if (!room) return reply(connId, m.rid, { ok: false, error: 'Only the host can start' });
      if (room.state && room.state.status === 'playing') return reply(connId, m.rid, { ok: false, error: 'Already playing' });
      room.players = room.players.filter((p) => p.isBot || p.connected);
      const R = rulesFor(room);
      if (room.players.length < R.players.min) return reply(connId, m.rid, { ok: false, error: `${R.name} needs at least ${R.players.min} crews` });
      if (room.players.length > R.players.max) return reply(connId, m.rid, { ok: false, error: `${R.name} fits ${R.players.max} crews at most` });
      if (room.mode === TEAMS && !TEAM_SIZES.includes(room.players.length)) return reply(connId, m.rid, { ok: false, error: 'Teams needs 4 or 6 crews. Add CPUs or wait for people.' });
      if (room.mode === NIGHT_SHIFT && room.players.length < NS_MIN) return reply(connId, m.rid, { ok: false, error: `Night Shift needs at least ${NS_MIN} crews. Add CPUs or wait for people.` });
      // random seating = random turn order
      const order = room.players.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      room.state = createGame(order.map((p) => ({ id: p.id, name: p.name, color: p.color, isBot: p.isBot, avatar: p.avatar })), { rules: room.rules, mode: room.mode || undefined, winPoints: room.winPoints || 10, seed: crypto.randomInt(2 ** 31) });
      room.startedAt = now();
      room.phaseKey = null;
      log(`game started in ${room.code}: ${R.id}${room.mode ? ` ${room.mode}` : ''}, ${room.players.length} crews (${room.players.filter((p) => p.isBot).length} CPU)`);
      reply(connId, m.rid, { ok: true });
      broadcastRoom(room);
      schedule(room);
      broadcastGame(room);
    },

    rematch(connId, m) {
      const room = hostRoom(connId);
      if (!room || !room.state || room.state.status === 'playing') return reply(connId, m.rid, { ok: false, error: 'Nothing to restart' });
      T.clearTimeout(room.timer);
      room.state = null;
      room.deadlines = null;
      room.players = room.players.filter((p) => p.isBot || p.connected);
      reply(connId, m.rid, { ok: true });
      for (const p of seatsOnline(room)) send(p.connId, { t: 'reset' });
      broadcastRoom(room);
    },

    act(connId, m) {
      const c = conns.get(connId);
      const room = c && rooms.get(c.code);
      if (!room || !room.state) return reply(connId, m.rid, { ok: false, error: 'No game running' });
      const seat = room.players.find((p) => p.id === c.pid);
      if (!seat || seat.connId !== connId) return reply(connId, m.rid, { ok: false, error: 'This tab is not your seat anymore' });
      const r = act(room.state, c.pid, m.move || {});
      if (!r.ok) return reply(connId, m.rid, { ok: false, error: r.error });
      applyState(room, r.state);
      reply(connId, m.rid, { ok: true });
    },

    chat(connId, m) {
      const c = conns.get(connId);
      const room = c && rooms.get(c.code || c.watch);
      if (!room) return;
      const seat = c.code ? room.players.find((p) => p.id === c.pid) : null;
      const text = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 140);
      if (text && isMuted(connId)) { send(connId, MUTED_NOTE); return; }
      if ((!seat && !c.watch) || !text || now() - (c.lastChat || 0) < 800) return;
      c.lastChat = now();
      const msg = seat
        ? { t: 'chat', from: seat.id, name: seat.name, color: seat.color, text }
        : { t: 'chat', from: `watch-${connId}`, name: c.watchName || 'Watcher', color: null, watching: true, text };
      for (const p of seatsOnline(room)) send(p.connId, msg);
      for (const w of room.watchers || []) send(w, msg);
    },
  };

  const SDP_MAX = 24000;

  function voiceSeat(connId) {
    const c = conns.get(connId);
    const room = c && rooms.get(c.code);
    if (!room || !c.pid) return null;
    const seat = room.players.find((p) => p.id === c.pid);
    if (!seat || seat.isBot || seat.connId !== connId) return null;
    return { room, seat };
  }

  function cleanCandidate(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    const candidate = typeof c.candidate === 'string' ? c.candidate : '';
    if (!candidate.startsWith('candidate:') || candidate.length > 2000) return null;
    const sdpMid = c.sdpMid == null ? null : String(c.sdpMid).slice(0, 32);
    let sdpMLineIndex = null;
    if (c.sdpMLineIndex != null) {
      if (!Number.isInteger(c.sdpMLineIndex) || c.sdpMLineIndex < 0 || c.sdpMLineIndex > 16) return null;
      sdpMLineIndex = c.sdpMLineIndex;
    }
    const out = { candidate, sdpMid, sdpMLineIndex };
    if (typeof c.usernameFragment === 'string' && c.usernameFragment.length <= 256) out.usernameFragment = c.usernameFragment;
    return out;
  }

  // Same shape as Out Da Hood: the room list says who turned voice on, and
  // one rtc message carries either a full SDP description or one ICE candidate
  // to a single other seat. The audio never touches the server.
  function cleanRtc(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (data.sdp && data.ice) return null;
    if (data.sdp) {
      const sdp = data.sdp;
      if (!sdp || (sdp.type !== 'offer' && sdp.type !== 'answer')) return null;
      if (typeof sdp.sdp !== 'string' || sdp.sdp.length > SDP_MAX || !sdp.sdp.startsWith('v=0')) return null;
      return { sdp: { type: sdp.type, sdp: sdp.sdp } };
    }
    if (data.ice) {
      const ice = cleanCandidate(data.ice);
      return ice ? { ice } : null;
    }
    return null;
  }

  function voiceSignal(connId, m) {
    if (isMuted(connId)) { if (m && m.op === 'state' && m.on) send(connId, MUTED_NOTE); return; }
    if (lobby.members.has(connId)) { lobbyVoice(connId, m); return; }
    const found = voiceSeat(connId);
    if (!found) return;
    const { room, seat } = found;
    const op = m && m.op;
    if (op === 'state') {
      seat.voice = !!m.on;
      seat.voiceMuted = seat.voice && !!m.muted;
      broadcastRoom(room);
      return;
    }
    if (op !== 'rtc' || !seat.voice) return;
    if (typeof m.to !== 'string' || m.to === seat.id) return;
    const dest = room.players.find((p) => p.id === m.to && !p.isBot && p.connected && p.connId && p.voice);
    if (!dest) return;
    const data = cleanRtc(m.data);
    if (!data) return;
    send(dest.connId, { t: 'voice', op: 'rtc', from: seat.id, data });
  }

  function hostRoom(connId) {
    const c = conns.get(connId);
    const room = c && rooms.get(c.code);
    return room && room.hostId === c.pid ? room : null;
  }

  // ---------------------------------------------------------------- transport hooks

  function connect(connId) {
    conns.set(connId, { code: null, pid: null, lobby: false, watch: null, seen: now(), bucket: 40, refill: now(), voiceBucket: 80, voiceRefill: now() });
  }

  function message(connId, m) {
    const c = conns.get(connId);
    if (!c || !m || typeof m !== 'object' || typeof m.t !== 'string') return;
    // simple flood guard: 40 messages, refilled at 8 per second.
    // Voice signaling has its own bucket so a burst of ICE candidates can't
    // starve a move, and a noisy tab can't flood the room forever.
    const t = now();
    if (m.t === 'voice') {
      c.voiceBucket = Math.min(80, (c.voiceBucket ?? 80) + ((t - (c.voiceRefill || t)) / 1000) * 40);
      c.voiceRefill = t;
      if (c.voiceBucket < 1) return;
      c.voiceBucket -= 1;
      c.seen = t;
      const room = rooms.get(c.code);
      if (room) room.humanAt = t;
      try { voiceSignal(connId, m); }
      catch (err) { log(`error handling voice: ${err && err.stack ? err.stack : err}`); }
      return;
    }
    c.bucket = Math.min(40, c.bucket + ((t - c.refill) / 1000) * 8);
    c.refill = t;
    if (c.bucket < 1) return;
    c.bucket -= 1;
    c.seen = t;
    const room = rooms.get(c.code);
    if (room && m.t !== 'ping') room.humanAt = t;
    const fn = Object.prototype.hasOwnProperty.call(HANDLERS, m.t) ? HANDLERS[m.t] : null;
    if (!fn) return;
    try {
      fn(connId, m);
    } catch (err) {
      log(`error handling ${m.t}: ${err && err.stack ? err.stack : err}`);
      if (m.rid !== undefined) reply(connId, m.rid, { ok: false, error: 'Server error' });
    }
  }

  function disconnect(connId) {
    leaveLobby(connId);
    unwatch(connId);
    const c = conns.get(connId);
    conns.delete(connId);
    const room = c && rooms.get(c.code);
    if (!room) return;
    const seat = room.players.find((p) => p.id === c.pid);
    if (!seat || seat.connId !== connId) return;
    seat.connected = false;
    seat.connId = null;
    seat.voice = false;
    seat.voiceMuted = false;
    if (!room.state || room.state.status !== 'playing') {
      // give a lobby player a moment to refresh before dropping their seat
      T.setTimeout(() => {
        if (!seat.connected && room.players.includes(seat) && (!room.state || room.state.status !== 'playing')) {
          room.players = room.players.filter((p) => p !== seat);
          pickHost(room);
          broadcastRoom(room);
        }
      }, lobbyGraceMs);
    }
    pickHost(room);
    if (!room.players.some((p) => !p.isBot && p.connected)) closeRoomLater(room);
    broadcastRoom(room);
    if (room.state && room.state.status === 'playing') { schedule(room); broadcastGame(room); }
  }

  // Every open connection keeps Cloud Run awake (and billed): hang up on tabs
  // nobody has touched for a while. The page reconnects on the next tap.
  function idleSweep() {
    const t = now();
    for (const [id, c] of conns) {
      const room = rooms.get(c.code || c.watch); // someone watching stays while the game moves
      const last = Math.max(c.seen || 0, (room && room.humanAt) || 0);
      if (t - last < idleMs) continue;
      send(id, { t: 'bye' });
      close(id);
    }
  }

  // ---------------------------------------------------------------- admin tools (server.js checks who's asking)

  // Tell the page why, then hang up. 'bye' stops the page from reconnecting by itself.
  function hangUp(connId, why) {
    send(connId, { t: 'bye', ...why });
    close(connId);
  }

  const connsOf = (profile) => [...conns].filter(([, c]) => c.profile === profile).map(([id]) => id);

  // Everyone on right now: the lobby and every room.
  function live() {
    const nameOf = (c) => (c && c.profile && mod.get(c.profile)) || {};
    return {
      ok: true,
      connections: conns.size,
      signedIn: [...conns.values()].filter((c) => c.profile).length,
      lobby: [...lobby.members].map(([id, m]) => {
        const c = conns.get(id);
        return { conn: id, name: m.name, profile: (c && c.profile) || null, voice: !!m.voice, muted: !!nameOf(c).muted, sup: !!nameOf(c).supporter };
      }),
      rooms: [...rooms.values()].map((r) => ({
        code: r.code, open: r.open !== false, rules: r.rules, mode: r.mode || null,
        status: !r.state ? 'waiting' : r.state.status === 'playing' ? 'playing' : 'over',
        round: r.state ? r.state.round : 0, watchers: r.watchers ? r.watchers.size : 0,
        players: r.players.map((p) => ({
          name: p.name, bot: !!p.isBot, connected: !!p.connected, profile: p.profile || null, conn: p.connId || null,
          host: p.id === r.hostId, voice: !!p.voice, muted: !!(p.profile && mod.get(p.profile)?.muted), sup: isSupporter(p.profile),
        })),
      })),
    };
  }

  // Take a player out: off the lobby and out of their room (they can't rejoin that room),
  // connection closed. A game in progress carries on; their seat plays itself like anyone away.
  function kick({ profile = null, conn = null } = {}) {
    const ids = new Set(conn ? [conn] : []);
    if (profile) for (const id of connsOf(profile)) ids.add(id);
    let n = 0;
    for (const id of ids) {
      const c = conns.get(id);
      if (!c) continue;
      const room = rooms.get(c.code);
      if (room) {
        room.kicked = room.kicked || new Set();
        if (c.pid) room.kicked.add(c.pid);
        if (c.profile) room.kicked.add(c.profile);
        if (!room.state || room.state.status !== 'playing') {
          room.players = room.players.filter((p) => p.id !== c.pid);
          pickHost(room);
          if (!room.players.some((p) => !p.isBot && p.connected && p.connId !== id)) closeRoomLater(room);
          broadcastRoom(room);
          lobbyDirty();
        }
        send(id, { t: 'kicked', admin: true });
      }
      hangUp(id, { kicked: true });
      n++;
    }
    return { ok: true, kicked: n };
  }

  // The admin muted, unmuted, blocked, unblocked or marked a profile as a supporter.
  function setMod(profile, flags) {
    const before = mod.get(profile) || { muted: false, banned: false, supporter: false };
    const cur = { ...before, ...flags };
    mod.set(profile, cur);
    if (cur.banned) { for (const id of connsOf(profile)) hangUp(id, { blocked: true }); return; }
    if (!!cur.supporter !== !!before.supporter) {
      for (const id of connsOf(profile)) send(id, { t: 'perk', supporter: !!cur.supporter });
      lobbyNow();
      for (const r of rooms.values()) if (r.players.some((p) => p.profile === profile)) broadcastRoom(r);
    }
    if (flags.muted === undefined) return;
    for (const id of connsOf(profile)) {
      send(id, { t: 'mod', muted: !!cur.muted });
      if (!cur.muted) continue;
      // off the open mic, and out of voice in their room
      const me = lobby.members.get(id);
      if (me && me.voice) { me.voice = false; me.muted = false; lobbyNow(); }
      const found = voiceSeat(id);
      if (found && found.seat.voice) { found.seat.voice = false; found.seat.voiceMuted = false; broadcastRoom(found.room); }
    }
  }

  // Close a room for everyone in it.
  function closeRoom(code) {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return { ok: false, error: 'No such room' };
    for (const p of room.players) {
      if (!p.connId) continue;
      const c = conns.get(p.connId);
      if (c) { c.code = null; c.pid = null; }
      send(p.connId, { t: 'kicked', admin: true, closed: true });
    }
    for (const w of room.watchers || []) { const wc = conns.get(w); if (wc) wc.watch = null; send(w, { t: 'kicked', closed: true }); }
    T.clearTimeout(room.timer);
    T.clearTimeout(room.closeTimer);
    rooms.delete(room.code);
    lobbyDirty();
    log(`room ${room.code} closed by an admin`);
    return { ok: true };
  }

  function stats() {
    let players = 0;
    let playing = 0;
    for (const r of rooms.values()) {
      players += r.players.filter((p) => !p.isBot && p.connected).length;
      if (r.state && r.state.status === 'playing') playing++;
    }
    return { rooms: rooms.size, playing, players, connections: conns.size, lobby: lobby.members.size };
  }

  return { connect, message, disconnect, idleSweep, stats, rooms, conns, admin: { live, kick, setMod, closeRoom } };
}
