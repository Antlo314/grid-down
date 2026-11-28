// Opt-in voice chat for an online room. WebRTC mesh: each pair of players
// connects directly. The game server only forwards the signaling (see hub.js).
// Music and sound effects stay on their own audio graph in sound.js.

import { holdDuck, unlock } from './sound.js';

const ICE_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
const K = { vol: 'gd.voice.vol', mute: 'gd.voice.mute', ptt: 'gd.voice.ptt', duck: 'gd.voice.duck', peers: 'gd.voice.peers' };

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const clamp = (n) => Math.min(1, Math.max(0, Number(n) || 0));
const flag = (k, fallback) => { const v = read(k); return v == null ? fallback : v === '1'; };

let masterVol = clamp(read(K.vol) == null ? 1 : parseFloat(read(K.vol)));
let muted = flag(K.mute, false);
let ptt = flag(K.ptt, false);
let duckOn = flag(K.duck, true);
let peerPrefs = loadPeers();

let current = null;
let unlisten = [];
let joined = false;
let held = false;
let closing = false;
let error = null;
let needsTap = false;
let remoteTalk = false;
let vctx = null;
let localStream = null;
let localSrc = null;
let localAnalyser = null;
let localHotUntil = 0;
let raf = 0;
const peers = new Map();
const heard = new Set();
let speaking = new Set();
const listeners = new Set();

function loadPeers() {
  try {
    const raw = JSON.parse(read(K.peers) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

export function iceServers() {
  const servers = [{ urls: ICE_STUN.slice() }];
  let turn = [];
  try { turn = (typeof window !== 'undefined' && window.GD_TURN) || []; } catch { turn = []; }
  if (Array.isArray(turn)) {
    for (const s of turn) {
      if (!s || (typeof s.urls !== 'string' && !Array.isArray(s.urls)) || !s.urls || (Array.isArray(s.urls) && !s.urls.length)) continue;
      const entry = { urls: s.urls };
      if (s.username) entry.username = String(s.username);
      if (s.credential) entry.credential = String(s.credential);
      servers.push(entry);
    }
  }
  return servers;
}

export function voiceSnapshot() {
  const media = typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  return {
    supported: !!media,
    joined, muted, ptt, pttHeld: held, duck: duckOn, vol: masterVol,
    error, needsTap,
    speaking: [...speaking],
    me: current ? current.pid : null,
  };
}

export function peerMix(id) {
  const p = peerPrefs[id] || {};
  const vol = Number.isFinite(p.v) ? clamp(p.v) : 1;
  return { vol, mute: !!p.m };
}

export function peerHeard(id) { return heard.has(id); }

export function onVoice(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(why) {
  const snap = voiceSnapshot();
  for (const fn of [...listeners]) {
    try { fn(snap, why); } catch (err) { console.error(err); }
  }
}

function signal(msg) {
  if (current && current.connected) current.voice(msg);
}

function voiceCtx() {
  if (vctx) return vctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { vctx = new AC(); return vctx; } catch { return null; }
}

function sink() {
  let el = document.getElementById('voice-sink');
  if (!el) {
    el = document.createElement('div');
    el.id = 'voice-sink';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function micError(err) {
  const name = (err && err.name) || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'The mic is blocked. Allow the microphone for this site in the browser settings, then tap the mic again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone found. Plug one in, or check the browser can see it, then try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'The microphone is busy in another app. Close that and tap the mic again.';
  }
  return "Couldn't start the microphone. Tap the mic to try again.";
}

async function openMic() {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: false });
  } catch (err) {
    if (err && (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')) {
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    throw err;
  }
}

function transmitting() {
  return joined && !muted && (!ptt || held);
}

function applyTransmit() {
  if (!localStream) return;
  const on = transmitting();
  for (const track of localStream.getAudioTracks()) track.enabled = on;
}

function applyPeerVolume(id) {
  const rec = peers.get(id);
  if (!rec || !rec.audio) return;
  const mix = peerMix(id);
  rec.audio.volume = mix.mute ? 0 : clamp(masterVol * mix.vol);
}

function writePref(id, patch) {
  const cur = peerMix(id);
  const next = { vol: cur.vol, mute: cur.mute, ...patch };
  peerPrefs[id] = { v: clamp(next.vol), m: next.mute ? 1 : 0 };
  const keys = Object.keys(peerPrefs);
  while (keys.length > 40) delete peerPrefs[keys.shift()];
  write(K.peers, JSON.stringify(peerPrefs));
  applyPeerVolume(id);
}

export function setVoiceVolume(v) {
  masterVol = clamp(v);
  write(K.vol, String(masterVol));
  for (const id of peers.keys()) applyPeerVolume(id);
}

export function setVoiceMuted(on) {
  muted = !!on;
  write(K.mute, muted ? '1' : '0');
  applyTransmit();
  emit('layout');
}

export function setPushToTalk(on) {
  ptt = !!on;
  write(K.ptt, ptt ? '1' : '0');
  if (!ptt) held = false;
  applyTransmit();
  emit('layout');
}

export function setVoiceDuck(on) {
  duckOn = !!on;
  write(K.duck, duckOn ? '1' : '0');
  holdDuck(duckOn && remoteTalk);
  emit('layout');
}

export function setPeerVolume(id, v) {
  if (!id) return;
  writePref(id, { vol: clamp(v) });
}

export function togglePeerMuted(id) {
  if (!id) return;
  const mix = peerMix(id);
  writePref(id, { mute: !mix.mute });
  emit('chrome');
}

function setRemoteTalk(on) {
  if (on === remoteTalk) return;
  remoteTalk = on;
  if (duckOn) holdDuck(on);
  else if (!on) holdDuck(false);
}

function levelOf(analyser) {
  const buf = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = (buf[i] - 128) / 128;
    sum += x * x;
  }
  return Math.sqrt(sum / buf.length);
}

function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function meter() {
  const now = performance.now();
  const next = new Set();
  if (localAnalyser && transmitting() && levelOf(localAnalyser) > 0.06) localHotUntil = now + 280;
  if (current && now < localHotUntil) next.add(current.pid);
  let anyone = false;
  for (const [pid, rec] of peers) {
    if (!rec.analyser) continue;
    if (levelOf(rec.analyser) > 0.05) rec.hotUntil = now + 280;
    if (now < (rec.hotUntil || 0)) { next.add(pid); anyone = true; }
  }
  setRemoteTalk(anyone);
  if (!sameSet(next, speaking)) {
    speaking = next;
    emit('talk');
  }
  raf = requestAnimationFrame(meter);
}

function startMeter() {
  if (!raf) raf = requestAnimationFrame(meter);
}

function stopMeter() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  speaking = new Set();
  localHotUntil = 0;
  setRemoteTalk(false);
}

function hookLocal() {
  const ctx = voiceCtx();
  if (!ctx || !localStream) return;
  try {
    if (localSrc) localSrc.disconnect();
    localSrc = ctx.createMediaStreamSource(localStream);
    localAnalyser = ctx.createAnalyser();
    localAnalyser.fftSize = 512;
    localSrc.connect(localAnalyser);
  } catch { localAnalyser = null; }
}

function playEl(el) {
  const p = el.play();
  if (p && p.catch) {
    p.catch(() => {
      if (!needsTap) { needsTap = true; emit('chrome'); }
    });
  } else if (needsTap) {
    needsTap = false;
  }
}

function hookRemote(pid, stream) {
  const rec = peers.get(pid);
  if (!rec) return;
  rec.remoteStream = stream;
  if (!rec.audio) {
    const el = document.createElement('audio');
    el.autoplay = true;
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    sink().appendChild(el);
    rec.audio = el;
  }
  rec.audio.srcObject = stream;
  applyPeerVolume(pid);
  playEl(rec.audio);
  const ctx = voiceCtx();
  if (!ctx) return;
  try {
    if (rec.src) rec.src.disconnect();
    rec.src = ctx.createMediaStreamSource(stream);
    rec.analyser = ctx.createAnalyser();
    rec.analyser.fftSize = 512;
    rec.src.connect(rec.analyser);
  } catch { /* the meter is optional; the audio element still plays */ }
}

function dropPeer(pid) {
  const rec = peers.get(pid);
  if (!rec) return;
  peers.delete(pid);
  try { rec.pc.onconnectionstatechange = null; rec.pc.close(); } catch { /* already closed */ }
  if (rec.src) try { rec.src.disconnect(); } catch { /* ignore */ }
  if (rec.audio) { rec.audio.srcObject = null; rec.audio.remove(); }
  if (speaking.delete(pid)) emit('talk');
}

function createPeer(pid) {
  let rec = peers.get(pid);
  if (rec) return rec;
  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  rec = { pc, polite: !!(current && current.pid > pid), makingOffer: false, ignoreOffer: false, busy: false, tries: 0, iceQueue: [], audio: null, analyser: null, src: null, hotUntil: 0 };
  peers.set(pid, rec);
  if (localStream) {
    for (const track of localStream.getAudioTracks()) pc.addTrack(track, localStream);
  }
  pc.onicecandidate = (ev) => {
    if (!ev.candidate || !joined) return;
    const json = ev.candidate.toJSON ? ev.candidate.toJSON() : { candidate: ev.candidate.candidate, sdpMid: ev.candidate.sdpMid, sdpMLineIndex: ev.candidate.sdpMLineIndex };
    signal({ op: 'ice', to: pid, candidate: json });
  };
  pc.ontrack = (ev) => {
    const stream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
    hookRemote(pid, stream);
  };
  pc.onconnectionstatechange = () => onConn(pid);
  pc.onnegotiationneeded = async () => {
    if (rec.busy || !joined) return;
    try {
      rec.makingOffer = true;
      await pc.setLocalDescription();
      const desc = pc.localDescription;
      if (desc && desc.type === 'offer') signal({ op: 'offer', to: pid, sdp: desc.sdp });
    } catch (err) {
      console.error('voice offer', err);
    } finally {
      rec.makingOffer = false;
    }
  };
  return rec;
}

function onConn(pid) {
  const rec = peers.get(pid);
  if (!rec) return;
  if (rec.pc.connectionState === 'failed') {
    const tries = (rec.tries || 0) + 1;
    dropPeer(pid);
    if (tries <= 2 && joined && heard.has(pid)) {
      setTimeout(() => {
        if (!joined || !heard.has(pid) || peers.has(pid)) return;
        const next = createPeer(pid);
        next.tries = tries;
      }, 700);
    }
  }
  emit('chrome');
}

async function flushIce(rec) {
  const queued = rec.iceQueue.splice(0);
  for (const c of queued) await addIce(rec, c);
}

async function addIce(rec, candidate) {
  if (!rec.pc.remoteDescription) { rec.iceQueue.push(candidate); return; }
  try {
    await rec.pc.addIceCandidate(candidate ? new RTCIceCandidate(candidate) : null);
  } catch (err) {
    if (!rec.ignoreOffer) console.error('voice ice', err);
  }
}

async function onOffer(from, sdp) {
  if (!joined || !localStream || !from || !sdp) return;
  heard.add(from);
  const rec = createPeer(from);
  const pc = rec.pc;
  rec.busy = true;
  try {
    const collision = rec.makingOffer || pc.signalingState !== 'stable';
    rec.ignoreOffer = !rec.polite && collision;
    if (rec.ignoreOffer) return;
    if (collision) {
      await Promise.all([
        pc.setLocalDescription({ type: 'rollback' }),
        pc.setRemoteDescription({ type: 'offer', sdp }),
      ]);
    } else {
      await pc.setRemoteDescription({ type: 'offer', sdp });
    }
    await flushIce(rec);
    await pc.setLocalDescription();
    if (pc.localDescription) signal({ op: 'answer', to: from, sdp: pc.localDescription.sdp });
  } catch (err) {
    console.error('voice answer', err);
    dropPeer(from);
  } finally {
    rec.busy = false;
  }
}

async function onAnswer(from, sdp) {
  const rec = peers.get(from);
  if (!rec || !sdp || rec.ignoreOffer) return;
  try {
    await rec.pc.setRemoteDescription({ type: 'answer', sdp });
    await flushIce(rec);
  } catch (err) {
    console.error('voice answer', err);
  }
}

function onHello(from) {
  if (!from || (current && from === current.pid)) return;
  heard.add(from);
  if (!joined || !localStream) return;
  createPeer(from);
  emit('layout');
}

function forget(pid) {
  if (!pid) return;
  heard.delete(pid);
  dropPeer(pid);
  emit('layout');
}

function onSignal(msg) {
  if (!msg || !current || msg.from === current.pid) return;
  if (msg.op === 'hello') onHello(msg.from);
  else if (msg.op === 'bye' || msg.op === 'gone') forget(msg.from);
  else if (msg.op === 'offer') onOffer(msg.from, msg.sdp);
  else if (msg.op === 'answer') onAnswer(msg.from, msg.sdp);
  else if (msg.op === 'ice') {
    const rec = peers.get(msg.from) || (joined && localStream ? createPeer(msg.from) : null);
    if (rec) addIce(rec, msg.candidate);
  }
}

function onStatus(up) {
  if (!up) {
    for (const pid of [...peers.keys()]) dropPeer(pid);
    heard.clear();
    emit('chrome');
    return;
  }
  if (joined) signal({ op: 'hello' });
}

function onRoom(room) {
  const ids = new Set(((room && room.players) || []).filter((p) => p && !p.isBot && p.connected !== false).map((p) => p.id));
  let changed = false;
  for (const pid of [...heard]) {
    if (!ids.has(pid)) { heard.delete(pid); dropPeer(pid); changed = true; }
  }
  for (const pid of [...peers.keys()]) {
    if (!ids.has(pid)) { dropPeer(pid); changed = true; }
  }
  if (changed) emit('layout');
}

function stopLocal() {
  closing = true;
  if (localStream) {
    for (const track of localStream.getAudioTracks()) track.stop();
  }
  closing = false;
  localStream = null;
  if (localSrc) { try { localSrc.disconnect(); } catch { /* ignore */ } localSrc = null; }
  localAnalyser = null;
}

function teardown() {
  joined = false;
  held = false;
  stopMeter();
  for (const pid of [...peers.keys()]) dropPeer(pid);
  heard.clear();
  stopLocal();
  needsTap = false;
}

export async function joinVoice() {
  if (joined && localStream) return { ok: true };
  if (error) { error = null; emit('chrome'); }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    error = "This browser can't open the microphone here. Voice chat needs a secure page (https).";
    emit('layout');
    return { ok: false, error };
  }
  const ctx = voiceCtx();
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  try { unlock(); } catch { /* game audio is optional */ }
  let stream;
  try {
    stream = await openMic();
  } catch (err) {
    error = micError(err);
    emit('layout');
    return { ok: false, error };
  }
  error = null;
  localStream = stream;
  joined = true;
  for (const track of stream.getAudioTracks()) {
    track.onended = () => {
      if (closing || !joined) return;
      error = 'The microphone stopped. Tap the mic to join voice again.';
      leaveVoice();
      emit('layout');
    };
  }
  applyTransmit();
  hookLocal();
  startMeter();
  signal({ op: 'hello' });
  for (const pid of heard) createPeer(pid);
  emit('layout');
  return { ok: true };
}

export function leaveVoice() {
  if (joined) signal({ op: 'bye' });
  const hadError = error;
  teardown();
  error = hadError;
  emit('layout');
}

export function attachVoice(online) {
  detachVoice();
  current = online;
  unlisten = [
    online.on('voice', onSignal),
    online.on('status', onStatus),
    online.on('room', onRoom),
  ];
}

export function detachVoice() {
  if (joined && current) {
    try { signal({ op: 'bye' }); } catch { /* socket already gone */ }
  }
  teardown();
  for (const off of unlisten) { try { off(); } catch { /* ignore */ } }
  unlisten = [];
  current = null;
  error = null;
}

export function voiceDebug() {
  return {
    joined,
    peers: [...peers.entries()].map(([id, rec]) => ({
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
  const out = [];
  for (const [id, rec] of peers) {
    let bytes = 0;
    try {
      const stats = await rec.pc.getStats();
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') bytes += s.bytesReceived || 0;
      });
    } catch { /* stats can fail while the peer is closing */ }
    out.push({ id, connectionState: rec.pc.connectionState, iceConnectionState: rec.pc.iceConnectionState, bytes });
  }
  return out;
}

function retryPlayback() {
  if (!needsTap) return;
  let blocked = false;
  for (const rec of peers.values()) {
    if (!rec.audio) continue;
    const p = rec.audio.play();
    if (p && p.catch) p.catch(() => { blocked = true; });
  }
  const ctx = vctx;
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  if (!blocked && needsTap) { needsTap = false; emit('chrome'); }
}

function typingTarget(el) {
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { retryPlayback(); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.repeat || !ptt || !joined) return;
    if (e.key !== 'v' && e.key !== 'V') return;
    if (typingTarget(e.target)) return;
    if (document.body.classList.contains('intro-on') || document.body.classList.contains('tour-on')) return;
    held = true;
    applyTransmit();
    emit('chrome');
    e.preventDefault();
  });
  document.addEventListener('keyup', (e) => {
    if (e.key !== 'v' && e.key !== 'V') return;
    if (!held) return;
    held = false;
    applyTransmit();
    emit('chrome');
  });
  window.addEventListener('blur', () => {
    if (!held) return;
    held = false;
    applyTransmit();
    emit('chrome');
  });
}
