// Games that run entirely in this browser: Practice vs CPU and Pass & Play.
// Same engine and CPU as the server; the game is saved so a refresh can resume it.

import { createGame, act, actors, viewFor, STATE_VERSION } from '../shared/engine.js';
import { botAction } from '../shared/bot.js';
import { animMs } from '../shared/pace.js';

const SAVE_KEY = 'gd.local.v1';

export function loadSaved() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (d && d.state && d.state.status === 'playing') {
      // A save from before the opening roll (v2) or before the city was laid out by hand (v3)
      // plays on unchanged.
      if (d.state.v === 2 || d.state.v === 3) Object.assign(d.state, { v: STATE_VERSION, order: d.state.order ?? null, first: d.state.first ?? 0, layout: d.state.layout ?? null });
      if (d.state.v === STATE_VERSION) return d;
    }
  } catch { /* ignore */ }
  return null;
}

export function clearSaved() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export class LocalGame {
  constructor({ seats, hotseat = false, rules = 'base', winPoints = 10, mode = null, saved = null }) {
    this.kind = 'local';
    this.hotseat = saved ? !!saved.hotseat : hotseat;
    // Night Shift has secrets, so it's practice only (never pass & play on one screen).
    this.state = saved ? saved.state : createGame(seats, { hotseat: this.hotseat, rules, winPoints, mode: this.hotseat ? undefined : mode || undefined });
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

  // shown: the screen has already finished showing the last move (it was skipped), so a
  // CPU only takes its moment to think.
  schedule(shown = false) {
    clearTimeout(this.timer);
    const s = this.state;
    if (s.status !== 'playing') return;
    for (const j of actors(s)) {
      const p = s.players[j];
      if (!p.isBot) continue;
      const move = botAction(s, p.id);
      if (!move) continue;
      this.timer = setTimeout(() => this.apply(p.id, move), botDelay(s, move, shown) / this.speed);
      return;
    }
  }

  // The player skipped the city being laid out: a CPU waiting on it can go now.
  nudge() {
    this.schedule(true);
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
    return new LocalGame({ seats: shuffleSeats(seats), hotseat: this.hotseat, rules: this.state.rules, winPoints: this.state.winPoints, mode: this.state.mode });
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

// CPU pacing: the screen finishes showing the last move (dice, flying cards...), then
// the CPU takes a moment to "think", long enough to follow along without dragging.
function botDelay(s, move, shown = false) {
  let think = 850;
  if (s.phase === 'setup') think = 750;
  if (s.phase === 'order') think = 600;
  if (s.phase === 'layout') think = 900;
  if (move.type === 'ROLL' || move.type === 'ROLL_ORDER') think += 150;
  if (move.type === 'ACCEPT' || move.type === 'DECLINE') think = 1100;
  if (move.type === 'NIGHT' || move.type === 'VOTE') think = 700;
  if (move.type === 'TALK') think = 1300; // long enough to read what each one says
  if (move.type === 'FEED') think = 900;
  return think + (shown ? 0 : animMs(s.ev));
}
