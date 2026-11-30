// Online rooms: one WebSocket to the game server (server.js), which runs the rules.
// Reconnects on its own and takes its seat back (the player id lives in this browser).

import { account } from './account.js';

const PID_KEY = 'gd.pid';

export function myPid() {
  let id = null;
  try { id = localStorage.getItem(PID_KEY); } catch { /* ignore */ }
  if (!/^[\w-]{8,40}$/.test(id || '')) {
    id = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    try { localStorage.setItem(PID_KEY, id); } catch { /* ignore */ }
  }
  return id;
}

// window.GD_SERVER (config.js) points a copy of the page hosted elsewhere (Vercel)
// at the game server (Cloud Run). Empty = the server that served this page.
export function serverConfigured() {
  if (typeof window === 'undefined') return false;
  if (window.GD_OFFLINE) return false;
  return !!window.GD_SERVER || !/^file:/.test(location.protocol);
}

function wsUrl() {
  // ?localserver on a local copy talks to the server that served the page (for testing)
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]localserver(&|=|$)/.test(location.search);
  const base = local ? '' : (window.GD_SERVER || '').trim();
  if (base) return `${base.replace(/^http/, 'ws').replace(/\/+$/, '')}/ws`;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

export class Online {
  constructor() {
    this.kind = 'online';
    this.pid = myPid();
    this.code = null;
    this.name = '';
    this.room = null;
    this.state = null;
    this.deadlines = null;
    this.offset = 0;
    this.connected = false;
    this.handlers = {};
    this.pending = new Map();
    this.rid = 0;
    this.ws = null;
    this.closed = false;
    this.idle = false;
    this.backoff = 600;
    this.waiters = [];
    this.pinger = null;
    this.inLobby = null;    // { name, avatar } while in the open lobby
    this.lobby = null;      // its latest { people, rooms, playing }
    this.lobbyChatLog = [];
    this.watching = null;   // room code while watching a game without a seat
  }

  get me() { return this.pid; }
  view() { return this.state; }

  on(type, fn) {
    (this.handlers[type] ||= new Set()).add(fn);
    return () => this.handlers[type].delete(fn);
  }

  emit(type, data) {
    for (const fn of this.handlers[type] || []) {
      try { fn(data); } catch (err) { console.error(err); }
    }
  }

  open() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    this.closed = false;
    this.idle = false;
    let ws;
    try { ws = new WebSocket(wsUrl()); } catch (err) {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.backoff = 600;
      this.emit('status', true);
      const acct = account(); // signed in: finished games count toward the profile
      if (acct) this.raw({ t: 'auth', token: acct.token, rid: -2 });
      if (this.code) this.raw({ t: 'join', code: this.code, name: this.name, avatar: this.avatar, pid: this.pid, rid: 0 });
      else if (this.watching) this.raw({ t: 'watch', code: this.watching, name: this.name, rid: 0 });
      else if (this.inLobby) this.raw({ t: 'lobby', ...this.inLobby, rid: -1 });
      for (const w of this.waiters.splice(0)) w();
      clearInterval(this.pinger);
      this.pinger = setInterval(() => this.raw({ t: 'ping' }), 25000);
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.handle(msg);
    };
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      clearInterval(this.pinger);
      for (const [, done] of this.pending) done({ ok: false, error: 'Lost the connection' });
      this.pending.clear();
      if (was) this.emit('status', false);
      if (!this.closed && !this.idle) this.retry();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  retry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), this.backoff);
    this.backoff = Math.min(8000, Math.round(this.backoff * 1.7));
  }

  // Wakes the connection back up after an idle hang-up (call on any tap).
  poke() {
    if (!this.closed && !this.connected) {
      this.backoff = 600;
      this.open();
    }
  }

  ready(ms = 8000) {
    if (this.connected) return Promise.resolve(true);
    this.open();
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), ms);
      this.waiters.push(() => { clearTimeout(t); resolve(true); });
    });
  }

  raw(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  async request(msg, ms = 10000) {
    if (!(await this.ready())) return { ok: false, error: "Can't reach the game server" };
    return new Promise((resolve) => {
      const rid = ++this.rid;
      const t = setTimeout(() => {
        if (this.pending.delete(rid)) resolve({ ok: false, error: 'The server took too long' });
      }, ms);
      this.pending.set(rid, (r) => { clearTimeout(t); resolve(r); });
      this.raw({ ...msg, rid });
    });
  }

  handle(msg) {
    switch (msg.t) {
      case 'reply': {
        const done = this.pending.get(msg.rid);
        if (done) { this.pending.delete(msg.rid); done(msg); }
        if (msg.rid === -1 && msg.ok && msg.me) this.lobbyMe = msg.me; // back in the lobby after a reconnect
        if (msg.rid === 0 && !msg.ok) {
          // the automatic rejoin failed (room closed while we were away)
          this.code = null;
          this.watching = null;
          this.emit('lost', msg.error);
        }
        break;
      }
      case 'room':
        this.room = msg.room;
        this.emit('room', msg.room);
        break;
      case 'game':
        this.state = msg.state;
        this.deadlines = msg.deadlines || null;
        this.offset = (msg.now || Date.now()) - Date.now();
        this.emit('game', msg.state);
        break;
      case 'reset':
        this.state = null;
        this.deadlines = null;
        this.emit('reset');
        break;
      case 'chat':
        this.emit('chat', msg);
        break;
      case 'lobby':
        this.lobby = { people: msg.people, rooms: msg.rooms, playing: msg.playing };
        if (msg.chat) this.lobbyChatLog = msg.chat.slice();
        this.emit('lobby', this.lobby);
        break;
      case 'lobbyChat':
        this.lobbyChatLog.push(msg);
        if (this.lobbyChatLog.length > 40) this.lobbyChatLog.shift();
        this.emit('lobbychat', msg);
        break;
      case 'record':
        this.emit('record', msg);
        break;
      case 'voice':
        this.emit('voice', msg);
        break;
      case 'kicked':
        this.code = null;
        this.watching = null;
        this.room = null;
        this.state = null;
        this.emit('kicked', msg);
        break;
      case 'bye':
        this.idle = true;
        // an admin took this player out or blocked them: don't reconnect by itself
        if (msg.blocked || msg.kicked) { this.closed = true; this.emit('removed', msg); }
        break;
      case 'mod':
        this.emit('mod', msg);
        break;
      case 'perk':
        this.emit('perk', msg);
        break;
      default:
        break;
    }
  }

  async create(name, rules, avatar = null, winPoints = 10) {
    this.name = name;
    this.avatar = avatar;
    const r = await this.request({ t: 'create', name, avatar, pid: this.pid, rules, winPoints });
    if (r.ok) this.code = r.code;
    return r;
  }

  async join(code, name, avatar = null) {
    this.name = name;
    this.avatar = avatar;
    const r = await this.request({ t: 'join', code: String(code).toUpperCase().trim(), name, avatar, pid: this.pid });
    if (r.ok) this.code = r.code;
    return r;
  }

  // The open lobby: who's around, open rooms, and a shared chat.
  async enterLobby(name, avatar = null) {
    this.name = name;
    this.inLobby = { name, avatar };
    const r = await this.request({ t: 'lobby', name, avatar });
    if (r.ok) this.lobbyMe = r.me;
    return r;
  }

  lobbyChat(text) { this.raw({ t: 'lobbyChat', text }); }

  // Watch a game without a seat (no hand, no moves).
  async watch(code, name) {
    this.name = name;
    const r = await this.request({ t: 'watch', code: String(code).toUpperCase().trim(), name });
    if (r.ok) { this.watching = r.code; this.inLobby = null; }
    return r;
  }

  setOpen(open) { return this.request({ t: 'setOpen', open }); }

  send(move) { return this.request({ t: 'act', move }); }
  addBot() { return this.request({ t: 'addBot' }); }
  setRules(rules) { return this.request({ t: 'setRules', rules }); }
  setLength(points) { return this.request({ t: 'setLength', points }); }
  setMode(mode) { return this.request({ t: 'setMode', mode }); }
  kick(id) { return this.request({ t: 'kick', id }); }
  start() { return this.request({ t: 'start' }); }
  rematch() { return this.request({ t: 'rematch' }); }
  chat(text) { this.raw({ t: 'chat', text }); }
  voice(msg) { this.raw({ t: 'voice', ...msg }); }

  leave() {
    this.raw({ t: 'leave' });
    this.code = null;
    this.room = null;
    this.state = null;
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.pinger);
    try { this.ws && this.ws.close(); } catch { /* ignore */ }
    this.handlers = {};
  }
}
