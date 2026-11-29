// Voice chat for online rooms, the same approach as Out Da Hood
// (lumenlabsatl.com/out, public/out/js/net/voice.js).
//
// Everyone who turns their mic on connects straight to everyone else who did
// (WebRTC, one connection per pair). Free STUN only, no TURN. The game server
// says who's in voice on the room list and passes the setup messages along.
// The player with the lower id places the call, so two players never call
// each other at once.
//
// The mic keeps itself alive. A phone call, a text alert or Siri can take the
// mic away mid-game, and iPhones then leave the track muted or ended. When the
// page is back we open a fresh mic and swap it in with replaceTrack, so you
// keep hearing everyone while the phone has the mic and come back on by yourself.

import { setVoiceBed, unlock } from './sound.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
const MUTED_TOO_LONG = 2500;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const clamp = (n) => Math.min(1, Math.max(0, Number(n) || 0));
const flag = (k, fallback) => { const v = read(k); return v == null ? fallback : v === '1'; };
const K = { vol: 'gd.voice.vol', mute: 'gd.voice.mute', ptt: 'gd.voice.ptt', duck: 'gd.voice.duck', peers: 'gd.voice.peers' };

const busyError = (err) =>
  err?.name === 'NotReadableError' || err?.name === 'AbortError' || err?.name === 'InvalidStateError' || /audio device|in use|interrupt/i.test(err?.message || '');

function loadPeers() {
  try {
    const raw = JSON.parse(read(K.peers) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

let live = null;
const listeners = new Set();

function emit(why) {
  const snap = voiceSnapshot();
  for (const fn of [...listeners]) {
    try { fn(snap, why); } catch (err) { console.error(err); }
  }
}

// The open lobby's people, shaped like a room's players (ids are 'L<lobby number>').
const lobbyPlayers = (L) => ({ players: ((L && L.people) || []).map((p) => ({ id: `L${p.n}`, name: p.name, voice: !!p.voice, muted: !!p.muted, isBot: false })) });

class Voice {
  constructor(online, { lobby = false } = {}) {
    this.online = online;
    this.lobby = lobby; // the open mic in the lobby instead of a room
    this.on = false;
    this.muted = flag(K.mute, false);
    this.ptt = flag(K.ptt, false);
    this.duck = flag(K.duck, true);
    this.held = false;
    this.vol = clamp(read(K.vol) == null ? 1 : parseFloat(read(K.vol)));
    this.peerPrefs = loadPeers();
    this.mic = 'off';
    this.notice = null;
    this.needsTap = false;
    this.local = null;
    this.peers = new Map();
    this.players = [];
    this.levels = new Map();
    this.fixing = null;
    this.mutedSince = 0;
    this.ctx = null;
    this.talkingNow = false;
    this.talkRelease = null;
    this.speaking = new Set();
    this.offs = [
      online.on('voice', (m) => {
        if (m && m.op === 'rtc') this.onSignal(m).catch((err) => console.warn('voice', err));
        if (m && m.op === 'full') {
          this.stop();
          this.notice = `The lobby mic is full (${m.max} people on it). You can still chat. Try again in a bit.`;
          emit('layout');
        }
      }),
      lobby ? online.on('lobby', (L) => this.sync(lobbyPlayers(L))) : online.on('room', (room) => this.sync(room)),
      online.on('status', (up) => { if (up) this.rejoin(); }),
    ];
    this.retry = setInterval(() => this.connectAll(), 5000);
    this.meter = setInterval(() => this.paint(), 150);
    this.health = setInterval(() => this.check(), 1500);
    this.onVisible = () => { if (!document.hidden) setTimeout(() => this.check(true), 250); };
    this.onFocus = () => setTimeout(() => this.check(true), 250);
    this.onPointer = () => this.check(true);
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('focus', this.onFocus);
    window.addEventListener('pageshow', this.onFocus);
    document.addEventListener('pointerdown', this.onPointer, { passive: true });
    navigator.mediaDevices?.addEventListener?.('devicechange', this.onFocus);
    this.onKeyDown = (e) => this.key(e, true);
    this.onKeyUp = (e) => this.key(e, false);
    this.onBlur = () => { if (this.held) { this.held = false; this.applyTransmit(); emit('chrome'); } };
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  destroy() {
    clearInterval(this.retry);
    clearInterval(this.meter);
    clearInterval(this.health);
    clearTimeout(this.talkRelease);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('focus', this.onFocus);
    window.removeEventListener('pageshow', this.onFocus);
    document.removeEventListener('pointerdown', this.onPointer);
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.onFocus);
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.stop();
    for (const off of this.offs) { try { off(); } catch { /* ignore */ } }
    setVoiceBed('off');
  }

  me() { return this.lobby ? `L${this.online.lobbyMe}` : this.online.pid; }
  track() { return this.local?.getAudioTracks()[0] || null; }
  transmitting() { return this.on && !this.muted && this.mic !== 'busy' && (!this.ptt || this.held); }

  applyTransmit() {
    const on = this.transmitting();
    this.local?.getAudioTracks().forEach((t) => { t.enabled = on; });
  }

  sink() {
    let el = document.getElementById('voice-sink');
    if (!el) {
      el = document.createElement('div');
      el.id = 'voice-sink';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }
    return el;
  }

  async openMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can\'t do voice chat.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(MIC);
    } catch (err) {
      if (busyError(err)) throw Object.assign(new Error('Your mic is busy (a call or another app has it). You can still hear the room.'), { name: 'MicBusy' });
      throw err;
    }
    const track = stream.getAudioTracks()[0];
    if (!track) throw Object.assign(new Error('No microphone found. Plug one in, or check the browser can see it, then try again.'), { name: 'NotFoundError' });
    track.enabled = this.transmitting();
    track.addEventListener('ended', () => { if (this.track() === track) this.check(true); });
    track.addEventListener('mute', () => { if (this.track() === track) this.mutedSince = Date.now(); });
    track.addEventListener('unmute', () => { if (this.track() === track) this.mutedSince = 0; });
    return stream;
  }

  async useMic(stream) {
    const old = this.local;
    this.local = stream;
    this.mutedSince = 0;
    const track = this.track();
    await Promise.all([...this.peers.values()].map((p) => p.sender?.replaceTrack(track).catch(() => {})));
    if (old && old !== stream) old.getTracks().forEach((t) => t.stop());
    this.levels.delete(this.me());
    this.watch(this.me(), stream);
    this.setMic('ok');
  }

  setMic(state) {
    if (this.mic === state) return;
    this.mic = state;
    if (state === 'busy') this.notice = 'Your mic is busy (a call or another app has it). You can still hear the room, and it comes back on its own.';
    else if (state === 'ok') this.notice = null;
    if (this.on) this.announce();
    emit('layout');
  }

  async start() {
    if (this.on) return;
    this.notice = null;
    this.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    this.ctx.resume?.();
    try { unlock(); } catch { /* game audio is optional */ }
    let stream = null;
    try {
      stream = await this.openMic();
    } catch (err) {
      if (err?.name !== 'MicBusy') throw err;
    }
    this.on = true;
    if (stream) await this.useMic(stream);
    else this.setMic('busy');
    this.announce();
    this.connectAll();
    this.changed();
  }

  stop() {
    if (!this.on && !this.local && !this.peers.size) return;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.levels.clear();
    this.speaking = new Set();
    const was = this.on;
    this.on = false;
    this.held = false;
    this.mic = 'off';
    this.talkingNow = false;
    setVoiceBed('off');
    if (was) this.announce();
    this.changed();
  }

  setSelfMuted(m) {
    this.muted = !!m;
    write(K.mute, this.muted ? '1' : '0');
    this.applyTransmit();
    if (this.on) this.announce();
    this.changed();
  }

  announce() {
    if (!this.online.connected) return;
    this.lastAnnounce = Date.now();
    this.online.voice({ op: 'state', on: this.on, muted: this.muted || this.mic === 'busy' });
  }

  rejoin() {
    if (!this.on) return;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.announce();
    this.check(true);
    this.changed();
  }

  sync(room) {
    this.players = (room && room.players) || [];
    // After a reconnect the lobby forgets who was on the mic: say so again.
    if (this.lobby && this.on && !this.players.some((p) => p.id === this.me() && p.voice) && Date.now() - (this.lastAnnounce || 0) > 2000) this.announce();
    const inVoice = new Set(this.players.filter((p) => p.voice).map((p) => p.id));
    for (const id of [...this.peers.keys()]) if (!inVoice.has(id)) this.drop(id);
    this.connectAll();
    this.changed();
  }

  connectAll() {
    if (!this.on) return;
    const me = this.me();
    for (const p of this.players) {
      if (!p.voice || p.isBot || p.id === me || this.peers.has(p.id)) continue;
      if (me < p.id) this.call(p.id).catch((err) => console.warn('voice call', err));
    }
  }

  makePeer(id) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = new Audio();
    audio.autoplay = true;
    audio.playsInline = true;
    audio.setAttribute('playsinline', '');
    this.sink().appendChild(audio);
    const peer = { pc, audio, queue: [], sender: null };
    this.peers.set(id, peer);
    this.applyPeerVolume(id);
    pc.onicecandidate = (e) => { if (e.candidate) this.send(id, { ice: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e) => {
      const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
      audio.srcObject = stream;
      audio.play().catch(() => {
        this.needsTap = true;
        emit('chrome');
        document.addEventListener('pointerdown', () => audio.play().catch(() => {}), { once: true });
      });
      this.watch(id, stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        if (this.peers.get(id) === peer) this.drop(id);
      }
      emit('chrome');
    };
    return peer;
  }

  drop(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    this.levels.delete(id);
    try { peer.pc.close(); } catch { /* already closed */ }
    peer.audio.srcObject = null;
    peer.audio.remove();
    if (this.speaking.delete(id)) emit('talk');
  }

  send(to, data) {
    if (!this.online.connected) return;
    this.online.voice({ op: 'rtc', to, data: JSON.parse(JSON.stringify(data)) });
  }

  async call(id) {
    if (this.peers.has(id)) return;
    const peer = this.makePeer(id);
    const tr = peer.pc.addTransceiver('audio', { direction: 'sendrecv', streams: this.local ? [this.local] : [] });
    peer.sender = tr.sender;
    await tr.sender.replaceTrack(this.track());
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    this.send(id, { sdp: peer.pc.localDescription });
  }

  async onSignal({ from, data } = {}) {
    if (!this.on || !from || from === this.me() || !data) return;
    if (data.sdp?.type === 'offer') {
      this.drop(from);
      const peer = this.makePeer(from);
      await peer.pc.setRemoteDescription(data.sdp);
      const tr = peer.pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
      if (tr) {
        tr.direction = 'sendrecv';
        peer.sender = tr.sender;
        if (this.local) tr.sender.setStreams?.(this.local);
        await tr.sender.replaceTrack(this.track());
      }
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      this.send(from, { sdp: peer.pc.localDescription });
      await this.flush(peer);
      return;
    }
    const peer = this.peers.get(from);
    if (!peer) return;
    if (data.sdp?.type === 'answer') {
      await peer.pc.setRemoteDescription(data.sdp);
      await this.flush(peer);
    } else if (data.ice) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.ice).catch(() => {});
      else peer.queue.push(data.ice);
    }
  }

  async flush(peer) {
    for (const c of peer.queue.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  check(now = false) {
    if (!this.on || this.fixing) return;
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume?.().catch(() => {});
    this.wakeSpeakers();
    if (document.hidden) return;
    const t = this.track();
    const dead = !t || t.readyState === 'ended';
    const stuck = t?.muted && t.enabled && (now || (this.mutedSince && Date.now() - this.mutedSince > MUTED_TOO_LONG));
    if (t?.muted && t.enabled && !this.mutedSince) this.mutedSince = Date.now();
    if (!dead && !stuck && this.mic === 'ok') return;
    if (!dead && !stuck && this.mic !== 'ok') { this.setMic('ok'); return; }
    if (this.mic === 'busy' && !now && Date.now() - (this.lastTry || 0) < 4000) return;
    this.lastTry = Date.now();
    this.fixing = this.fixMic().finally(() => { this.fixing = null; });
  }

  async fixMic() {
    const t = this.track();
    if (t && t.readyState === 'ended') this.local = null;
    try {
      const stream = await this.openMic();
      if (!this.on) { stream.getTracks().forEach((x) => x.stop()); return; }
      await this.useMic(stream);
    } catch (err) {
      this.setMic('busy');
      if (err?.name === 'NotAllowedError') this.notice = 'The mic is blocked. Allow the microphone for this site, then tap the mic again.';
    }
  }

  wakeSpeakers() {
    for (const p of this.peers.values()) {
      if (p.audio.srcObject && p.audio.paused) p.audio.play().catch(() => {});
    }
  }

  watch(id, stream) {
    if (!this.ctx || !stream) return;
    try {
      const src = this.ctx.createMediaStreamSource(stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      this.levels.set(id, { an, buf: new Uint8Array(an.fftSize) });
    } catch { /* no meter, voice still works */ }
  }

  isTalking(id) {
    if (id === this.me() && !this.transmitting()) return false;
    const l = this.levels.get(id);
    if (!l) return false;
    l.an.getByteTimeDomainData(l.buf);
    let sum = 0;
    for (const v of l.buf) sum += (v - 128) ** 2;
    return Math.sqrt(sum / l.buf.length) > 6;
  }

  paint() {
    const me = this.me();
    const others = this.players.some((p) => p.id !== me && p.voice && !p.muted && this.isTalking(p.id));
    const anyone = this.on && (this.isTalking(me) || others);
    if (anyone) {
      clearTimeout(this.talkRelease);
      this.talkRelease = null;
      this.talkingNow = true;
    } else if (this.talkingNow && !this.talkRelease) {
      this.talkRelease = setTimeout(() => { this.talkRelease = null; this.talkingNow = false; this.applyBed(); }, 1200);
    }
    this.applyBed();
    const next = new Set();
    if (this.on && this.isTalking(me)) next.add(me);
    for (const p of this.players) if (p.voice && !p.muted && this.isTalking(p.id)) next.add(p.id);
    let changed = next.size !== this.speaking.size;
    if (!changed) for (const id of next) if (!this.speaking.has(id)) changed = true;
    if (changed) { this.speaking = next; emit('talk'); }
  }

  applyBed() {
    if (!this.duck || !this.on) setVoiceBed('off');
    else setVoiceBed(this.talkingNow ? 'talk' : 'room');
  }

  changed() { emit('layout'); }

  mix(id) {
    const p = this.peerPrefs[id] || {};
    return { vol: Number.isFinite(p.v) ? clamp(p.v) : 1, mute: !!p.m };
  }

  writeMix(id, patch) {
    const cur = this.mix(id);
    const next = { vol: cur.vol, mute: cur.mute, ...patch };
    this.peerPrefs[id] = { v: clamp(next.vol), m: next.mute ? 1 : 0 };
    const keys = Object.keys(this.peerPrefs);
    while (keys.length > 40) delete this.peerPrefs[keys.shift()];
    write(K.peers, JSON.stringify(this.peerPrefs));
    this.applyPeerVolume(id);
  }

  applyPeerVolume(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    const mix = this.mix(id);
    peer.audio.volume = mix.mute ? 0 : clamp(this.vol * mix.vol);
  }

  setVolume(v) {
    this.vol = clamp(v);
    write(K.vol, String(this.vol));
    for (const id of this.peers.keys()) this.applyPeerVolume(id);
  }

  heard(id) { return this.players.some((p) => p.id === id && p.voice); }

  key(e, down) {
    if (!this.ptt || !this.on) return;
    if (e.key !== 'v' && e.key !== 'V') return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    if (document.body.classList.contains('intro-on') || document.body.classList.contains('tour-on')) return;
    if (down) {
      if (e.repeat || this.held) return;
      this.held = true;
      e.preventDefault();
    } else if (!this.held) return;
    else this.held = false;
    this.applyTransmit();
    emit('chrome');
  }
}

export function voiceSnapshot() {
  const v = live;
  const media = typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  return {
    supported: !!media,
    joined: !!v?.on,
    muted: !!v?.muted,
    ptt: v ? v.ptt : flag(K.ptt, false),
    pttHeld: !!v?.held,
    duck: v ? v.duck : flag(K.duck, true),
    vol: v ? v.vol : clamp(read(K.vol) == null ? 1 : parseFloat(read(K.vol))),
    error: v?.notice || null,
    needsTap: !!v?.needsTap,
    speaking: v ? [...v.speaking] : [],
    me: v ? v.me() : null,
    mic: v?.mic || 'off',
  };
}

export function peerMix(id) { return live ? live.mix(id) : { vol: 1, mute: false }; }
export function peerHeard(id) { return !!(live && live.heard(id)); }
export function onVoice(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export async function joinVoice() {
  if (!live) return { ok: false, error: 'Join an online room before turning the mic on.' };
  try {
    await live.start();
    return { ok: true };
  } catch (err) {
    const name = err?.name || '';
    let error = err?.message || "Couldn't start the microphone. Tap the mic to try again.";
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      error = 'The mic is blocked. Allow the microphone for this site in the browser settings, then tap the mic again.';
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      error = 'No microphone found. Plug one in, or check the browser can see it, then try again.';
    }
    live.notice = error;
    emit('layout');
    return { ok: false, error };
  }
}

export function leaveVoice() {
  if (!live) return;
  live.notice = null;
  live.stop();
}

export function setVoiceMuted(on) {
  write(K.mute, on ? '1' : '0');
  if (live) live.setSelfMuted(on);
  else emit('layout');
}
export function setVoiceVolume(v) {
  const n = clamp(v);
  write(K.vol, String(n));
  if (live) live.setVolume(n);
}
export function setPushToTalk(on) {
  write(K.ptt, on ? '1' : '0');
  if (live) {
    live.ptt = !!on;
    if (!live.ptt) live.held = false;
    live.applyTransmit();
  }
  emit('layout');
}
export function setVoiceDuck(on) {
  write(K.duck, on ? '1' : '0');
  if (live) {
    live.duck = !!on;
    live.applyBed();
  }
  emit('layout');
}
export function setPeerVolume(id, v) { if (id) live?.writeMix(id, { vol: clamp(v) }); }
export function togglePeerMuted(id) {
  if (!id || !live) return;
  live.writeMix(id, { mute: !live.mix(id).mute });
  emit('chrome');
}

export function attachVoice(online, opts = {}) {
  detachVoice();
  live = new Voice(online, opts);
  if (opts.lobby) { if (online.lobby) live.sync(lobbyPlayers(online.lobby)); }
  else if (online.room) live.sync(online.room);
}

export function detachVoice() {
  if (!live) return;
  const v = live;
  live = null;
  v.destroy();
}

export function voiceDebug() {
  if (!live) return { joined: false, peers: [] };
  return {
    joined: live.on,
    peers: [...live.peers.entries()].map(([id, rec]) => ({
      id,
      connectionState: rec.pc.connectionState,
      iceConnectionState: rec.pc.iceConnectionState,
      receivers: rec.pc.getReceivers().filter((r) => r.track).map((r) => ({
        kind: r.track.kind, readyState: r.track.readyState, muted: r.track.muted, enabled: r.track.enabled,
      })),
    })),
  };
}

export async function voiceStats() {
  if (!live) return [];
  const out = [];
  for (const [id, rec] of live.peers) {
    let bytes = 0;
    try {
      const stats = await rec.pc.getStats();
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') bytes += s.bytesReceived || 0;
      });
    } catch { /* closing */ }
    out.push({ id, connectionState: rec.pc.connectionState, iceConnectionState: rec.pc.iceConnectionState, bytes });
  }
  return out;
}
