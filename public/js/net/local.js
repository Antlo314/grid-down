// Games that run entirely in this browser: Practice vs CPU and Pass & Play.
// Same engine and CPU as the server; the game is saved so a refresh can resume it.

import { createGame, act, actors, viewFor, STATE_VERSION } from '../shared/engine.js';
import { botAction } from '../shared/bot.js';

const SAVE_KEY = 'gd.local.v1';

export function loadSaved() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (d && d.state && d.state.status === 'playing' && d.state.v === STATE_VERSION) return d;
  } catch { /* ignore */ }
  return null;
}

export function clearSaved() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export class LocalGame {
  constructor({ seats, hotseat = false, rules = 'base', saved = null }) {
    this.kind = 'local';
    this.hotseat = saved ? !!saved.hotseat : hotseat;
    this.state = saved ? saved.state : createGame(seats, { hotseat: this.hotseat, rules });
    this.viewer = (saved && saved.viewer) || this.nextHuman() || this.state.players.find((p) => !p.isBot).id;
    this.listeners = new Set();
    this.timer = null;
    this.speed = 1;
  }

  // In pass & play the screen belongs to whichever person the game is waiting on.
  nextHuman() {
    const s = this.state;
    for (const j of actors(s)) if (!s.players[j].isBot) return s.players[j].id;
    return null;
  }

  get me() { return this.viewer; }
  view() { return viewFor(this.state, this.viewer); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }

  start() {
    this.schedule();
    this.emit();
  }

  send(move) {
    return Promise.resolve(this.apply(this.viewer, move));
  }

  apply(pid, move) {
    const r = act(this.state, pid, move);
    if (!r.ok) return { ok: false, error: r.error };
    this.state = r.state;
    if (this.hotseat) {
      const next = this.nextHuman();
      if (next) this.viewer = next;
    }
    this.save();
    this.schedule();
    this.emit();
    return { ok: true };
  }

  schedule() {
    clearTimeout(this.timer);
    const s = this.state;
    if (s.status !== 'playing') return;
    for (const j of actors(s)) {
      const p = s.players[j];
      if (!p.isBot) continue;
      const move = botAction(s, p.id);
      if (!move) continue;
      this.timer = setTimeout(() => this.apply(p.id, move), botDelay(s, move) / this.speed);
      return;
    }
  }

  save() {
    try {
      if (this.state.status === 'playing') {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ hotseat: this.hotseat, viewer: this.viewer, state: this.state, at: Date.now() }));
      } else clearSaved();
    } catch { /* storage full or blocked: the game still plays */ }
  }

  rematch() {
    const seats = this.state.players.map((p) => ({ id: p.id, name: p.name, color: p.color, isBot: p.isBot }));
    return new LocalGame({ seats: shuffleSeats(seats), hotseat: this.hotseat, rules: this.state.rules });
  }

  leave() {
    clearTimeout(this.timer);
    this.listeners.clear();
  }
}

function shuffleSeats(seats) {
  const a = seats.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// CPU pacing: long enough to follow along, short enough not to drag.
function botDelay(s, move) {
  const ev = s.ev || [];
  let ms = 650;
  if (s.phase === 'setup') ms = 550;
  if (ev.some((e) => e.t === 'dice')) ms += 1150;
  if (ev.some((e) => e.t === 'raid')) ms += 500;
  if (move.type === 'ROLL') ms += 200;
  if (move.type === 'ACCEPT' || move.type === 'DECLINE') ms = 1100;
  return ms;
}
