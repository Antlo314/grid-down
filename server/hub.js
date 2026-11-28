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
import { getRules, hasRules } from '../public/js/shared/rules/index.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createHub(opts = {}) {
  const send = opts.send || (() => {});
  const close = opts.close || (() => {});
  const now = opts.now || (() => Date.now());
  const T = opts.timers || { setTimeout, clearTimeout };
  const turnMs = (opts.turnSeconds ?? 120) * 1000;
  const answerMs = (opts.answerSeconds ?? 40) * 1000;
  const thinkMs = opts.thinkMs ?? 900;
  const awayMs = opts.awayMs ?? 3000;
  const closeAfterMs = opts.closeAfterMs ?? 10 * 60 * 1000;
  const lobbyGraceMs = opts.lobbyGraceMs ?? 15000;
  const idleMs = opts.idleMs ?? 15 * 60 * 1000;
  const maxRooms = opts.maxRooms ?? 500;
  const log = opts.log || ((...a) => console.log(...a));
  const track = opts.track || (() => {});            // analytics: (kind, props, vid, room)
  const onPresence = opts.onPresence || (() => {});  // called when the number of seated players may have changed

  const rooms = new Map();
  const conns = new Map(); // connId → { code, pid, seen, bucket, lastChat }

  // ---------------------------------------------------------------- helpers

  function makeCode() {
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 14) || 'Crew';
  const validVid = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(v) ? v : null);
  const validPid = (p) => typeof p === 'string' && /^[\w-]{8,40}$/.test(p);

  function freeColor(room) {
    const used = new Set(room.players.map((p) => p.color));
    return (PLAYER_COLORS.find((c) => !used.has(c.id)) || PLAYER_COLORS[0]).id;
  }

  const pickable = (id) => typeof id === 'string' && hasRules(id) && !getRules(id).hidden;
  const rulesFor = (room) => getRules(room.rules);

  function roomView(room) {
    return {
      code: room.code,
      rules: room.rules,
      hostId: room.hostId,
      status: room.state ? room.state.status : 'lobby',
      players: room.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, isBot: p.isBot, avatar: p.avatar || null, connected: p.isBot || p.connected,
        voice: !!(p.voice && !p.isBot), muted: !!(p.voice && p.voiceMuted),
      })),
    };
  }

  function seatsOnline(room) {
    return room.players.filter((p) => !p.isBot && p.connected && p.connId);
  }

  function broadcastRoom(room) {
    const msg = { t: 'room', room: roomView(room) };
    for (const p of seatsOnline(room)) send(p.connId, msg);
  }

  function sendGame(room, seat) {
    if (!room.state || !seat.connId) return;
    send(seat.connId, { t: 'game', state: viewFor(room.state, seat.id), deadlines: room.deadlines, now: now() });
  }

  function broadcastGame(room) {
    for (const p of seatsOnline(room)) sendGame(room, p);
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
        delay = (answering ? answerMs : turnMs) + extra;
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
      T.clearTimeout(room.timer);
      log(`game over in ${room.code}: ${state.players[state.winner]?.name} won in round ${state.round}`);
      if (!room.finishTracked) {
        room.finishTracked = true;
        const winner = room.players.find((p) => p.id === state.players[state.winner]?.id);
        track('game_finish', { rules: room.rules, rounds: state.round, humans: room.players.filter((p) => !p.isBot).length, winnerIsBot: !!(winner && winner.isBot), secs: room.startedAt ? Math.round((now() - room.startedAt) / 1000) : undefined, vids: room.players.filter((p) => !p.isBot && p.vid).map((p) => p.vid).slice(0, 12) }, null, room.code);
      }
    }
  }

  // ---------------------------------------------------------------- rooms

  function closeRoomLater(room) {
    T.clearTimeout(room.closeTimer);
    room.closeTimer = T.setTimeout(() => {
      if (!room.players.some((p) => !p.isBot && p.connected)) {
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

  function joinRoom(connId, room, name, pid, rid, avatar, vid, how) {
    const c = conns.get(connId);
    if (!c) return;
    const id = validPid(pid) ? pid : crypto.randomUUID();
    let seat = room.players.find((p) => p.id === id);
    if (!seat) {
      if (room.state && room.state.status === 'playing') return reply(connId, rid, { ok: false, error: 'That game already started' });
      const max = rulesFor(room).players.max;
      if (room.players.length >= max) return reply(connId, rid, { ok: false, error: `That room is full (${max} max)` });
      seat = { id, name: cleanName(name), color: freeColor(room), isBot: false, avatar: cleanAvatar(avatar), connected: true, connId, vid: validVid(vid) };
      room.players.push(seat);
      if (how === 'join') track('room_join', { seats: room.players.length }, seat.vid, room.code);
    } else if (!room.state && name) {
      seat.name = cleanName(name);
      if (avatar !== undefined) seat.avatar = cleanAvatar(avatar);
    }
    if (c.code && c.code !== room.code) leaveRoom(connId);
    if (!seat.vid) seat.vid = validVid(vid);
    seat.connected = true;
    seat.connId = connId;
    c.code = room.code;
    c.pid = id;
    T.clearTimeout(room.closeTimer);
    pickHost(room);
    if (!room.hostId) room.hostId = id;
    reply(connId, rid, { ok: true, code: room.code, pid: id });
    broadcastRoom(room);
    onPresence();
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

    create(connId, m) {
      if (rooms.size >= maxRooms) return reply(connId, m.rid, { ok: false, error: 'Too many rooms open right now. Try again in a bit.' });
      leaveRoom(connId);
      const code = makeCode();
      const room = { code, rules: pickable(m.rules) ? m.rules : 'base', hostId: null, players: [], state: null, timer: null, deadlines: null, createdAt: now() };
      rooms.set(code, room);
      log(`room ${code} opened`);
      track('room_create', { rules: room.rules }, validVid(m.vid), code);
      joinRoom(connId, room, m.name, m.pid, m.rid, m.avatar, m.vid, 'create');
    },

    join(connId, m) {
      const code = String(m.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return reply(connId, m.rid, { ok: false, error: `No room with the code ${code.slice(0, 4) || '?'}` });
      joinRoom(connId, room, m.name, m.pid, m.rid, m.avatar, m.vid, 'join');
    },

    leave(connId) { leaveRoom(connId); },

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
      // random seating = random turn order
      const order = room.players.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      room.state = createGame(order.map((p) => ({ id: p.id, name: p.name, color: p.color, isBot: p.isBot, avatar: p.avatar })), { rules: room.rules, seed: crypto.randomInt(2 ** 31) });
      room.startedAt = now();
      log(`game started in ${room.code}: ${R.id}, ${room.players.length} crews (${room.players.filter((p) => p.isBot).length} CPU)`);
      room.finishTracked = false;
      track('game_start', { rules: R.id, humans: room.players.filter((p) => !p.isBot).length, bots: room.players.filter((p) => p.isBot).length, vids: room.players.filter((p) => !p.isBot && p.vid).map((p) => p.vid).slice(0, 12) }, null, room.code);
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
      const room = c && rooms.get(c.code);
      if (!room) return;
      const seat = room.players.find((p) => p.id === c.pid);
      const text = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 140);
      if (!seat || !text || now() - (c.lastChat || 0) < 800) return;
      c.lastChat = now();
      const msg = { t: 'chat', from: seat.id, name: seat.name, color: seat.color, text };
      for (const p of seatsOnline(room)) send(p.connId, msg);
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
    const found = voiceSeat(connId);
    if (!found) return;
    const { room, seat } = found;
    const op = m && m.op;
    if (op === 'state') {
      if (m.on && !seat.voice) track('voice_join', {}, seat.vid, room.code);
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
    conns.set(connId, { code: null, pid: null, seen: now(), bucket: 40, refill: now(), voiceBucket: 80, voiceRefill: now() });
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
    onPresence();
  }

  // Every open connection keeps Cloud Run awake (and billed): hang up on tabs
  // nobody has touched for a while. The page reconnects on the next tap.
  function idleSweep() {
    const t = now();
    for (const [id, c] of conns) {
      const room = rooms.get(c.code);
      const last = Math.max(c.seen || 0, (room && room.humanAt) || 0);
      if (t - last < idleMs) continue;
      send(id, { t: 'bye' });
      close(id);
    }
  }

  function stats() {
    let players = 0;
    let playing = 0;
    let voice = 0;
    for (const r of rooms.values()) {
      players += r.players.filter((p) => !p.isBot && p.connected).length;
      voice += r.players.filter((p) => !p.isBot && p.connected && p.voice).length;
      if (r.state && r.state.status === 'playing') playing++;
    }
    return { rooms: rooms.size, playing, players, voice, connections: conns.size };
  }

  return { connect, message, disconnect, idleSweep, stats, rooms, conns };
}
