// Online rooms without a network: fake connections and a fake clock drive the hub.
//   node scripts/test-hub.js
import assert from 'node:assert/strict';
import { createHub } from '../server/hub.js';
import { botAction } from '../public/js/shared/bot.js';

let clock = 0;
const queue = [];
let tid = 0;
const timers = {
  setTimeout(fn, ms) { const id = ++tid; queue.push({ at: clock + ms, fn, id }); return id; },
  clearTimeout(id) { const k = queue.findIndex((q) => q.id === id); if (k >= 0) queue.splice(k, 1); },
};
function advance(ms) {
  const end = clock + ms;
  for (;;) {
    queue.sort((a, b) => a.at - b.at || a.id - b.id);
    const q = queue[0];
    if (!q || q.at > end) break;
    queue.shift();
    clock = q.at;
    q.fn();
  }
  clock = end;
}

const inbox = {};
const closed = new Set();
const hub = createHub({
  send: (id, m) => (inbox[id] ||= []).push(m),
  close: (id) => closed.add(id),
  now: () => clock,
  timers,
  log: () => {},
});

let rid = 0;
function ask(conn, msg) {
  const r = ++rid;
  hub.message(conn, { ...msg, rid: r });
  const rep = (inbox[conn] || []).find((m) => m.t === 'reply' && m.rid === r);
  assert.ok(rep, `no reply to ${msg.t}`);
  return rep;
}
const last = (conn, t) => [...(inbox[conn] || [])].reverse().find((m) => m.t === t);

// ---------------------------------------------------------------- lobby
const A = 'connA';
const B = 'connB';
const C = 'connC';
const pidA = 'player-aaaa-1111';
const pidB = 'player-bbbb-2222';
const pidC = 'player-cccc-3333';
[A, B, C].forEach((c) => hub.connect(c));

const made = ask(A, { t: 'create', name: 'Eastside', pid: pidA });
assert.ok(made.ok && /^[A-Z0-9]{4}$/.test(made.code));
const code = made.code;
assert.equal(ask(B, { t: 'join', code: 'ZZZZ', name: 'B', pid: pidB }).ok, false);
assert.ok(ask(B, { t: 'join', code: code.toLowerCase(), name: '<b>Westside</b>', pid: pidB }).ok);
let room = last(A, 'room').room;
assert.equal(room.players.length, 2);
assert.equal(room.hostId, pidA);
assert.equal(room.players[1].name, 'bWestside/b'); // no tags in names
assert.equal(ask(B, { t: 'start' }).ok, false, 'only the host starts');
assert.equal(ask(B, { t: 'addBot' }).ok, false, 'only the host adds CPUs');
assert.ok(ask(A, { t: 'addBot' }).ok);
assert.ok(ask(C, { t: 'join', code, name: 'Third', pid: pidC }).ok);
assert.ok(ask(A, { t: 'kick', id: pidC }).ok);
assert.ok(inbox[C].some((m) => m.t === 'kicked'));
room = last(A, 'room').room;
assert.equal(room.players.length, 3);
console.log('ok  lobby: create, join, host-only controls, CPU, kick');

// ---------------------------------------------------------------- start + play
assert.ok(ask(A, { t: 'start' }).ok);
const gA = last(A, 'game');
const gB = last(B, 'game');
assert.ok(gA && gB);
const meA = gA.state.players.findIndex((p) => p.id === pidA);
gA.state.players.forEach((p, j) => { if (j !== meA) assert.equal(p.hand, null, 'others hands hidden'); });
assert.equal(gA.state.deck, undefined);
assert.equal(gA.state.rng, undefined);
assert.equal(ask(C, { t: 'join', code, name: 'Late', pid: 'player-late-9999' }).ok, false, 'no joining mid-game');
console.log('ok  start: everyone gets their own view');

const conns = { [pidA]: A, [pidB]: B };
const full = () => hub.rooms.get(code).state;
let moves = 0;
let rejoinDone = false;
let timeoutDone = false;
while (full().status === 'playing' && moves < 8000) {
  const s = full();
  // a person who does nothing: the server moves for them after the timer
  if (!timeoutDone && s.phase === 'roll' && s.players[s.turn].id === pidB) {
    const seq = s.seq;
    const due = hub.rooms.get(code).deadlines[pidB];
    assert.ok(due - clock > 100_000, 'about two minutes to act');
    advance(due - clock - 1000);
    assert.equal(full().seq, seq, 'not before the timer');
    advance(2000);
    assert.ok(full().seq > seq, 'timer rolled for them');
    timeoutDone = true;
    continue;
  }
  // B drops off mid-game, the CPU covers, then B comes back on a new connection
  if (!rejoinDone && s.round >= 3) {
    hub.disconnect(B);
    advance(60_000);
    const B2 = 'connB2';
    hub.connect(B2);
    const back = ask(B2, { t: 'join', code, name: 'Westside', pid: pidB });
    assert.ok(back.ok, back.error);
    assert.ok(last(B2, 'game'), 'rejoined player gets the game');
    conns[pidB] = B2;
    rejoinDone = true;
    continue;
  }
  let acted = false;
  for (const pid of [pidA, pidB]) {
    const mv = botAction(full(), pid);
    if (!mv) continue;
    const r = ask(conns[pid], { t: 'act', move: mv });
    assert.ok(r.ok, `${mv.type}: ${r.error}`);
    acted = true;
    moves++;
    break;
  }
  if (!acted) advance(2000); // let the CPU crew take its turn
}
assert.equal(full().status, 'over', 'game finished');
assert.ok(rejoinDone && timeoutDone);
const end = last(A, 'game').state;
assert.equal(end.status, 'over');
assert.ok(end.players.every((p) => p.hand), 'hands revealed at the end');
console.log(`ok  full online game: ${moves} moves, round ${full().round}, winner ${end.players[end.winner].name}`);

// ---------------------------------------------------------------- rematch, leave, cleanup
assert.ok(ask(A, { t: 'rematch' }).ok);
assert.ok(inbox[A].some((m) => m.t === 'reset'));
assert.equal(hub.rooms.get(code).state, null);
hub.message(A, { t: 'leave' });
room = last(conns[pidB], 'room').room;
assert.equal(room.hostId, pidB, 'host passes on');
hub.disconnect(conns[pidB]);
advance(11 * 60_000);
assert.equal(hub.rooms.has(code), false, 'empty room closes');
console.log('ok  rematch, host hand-off, empty rooms close');

// ---------------------------------------------------------------- Metro: map choice, 5 crews
{
  const H = 'connH';
  hub.connect(H);
  const mk = ask(H, { t: 'create', name: 'Host', pid: 'player-host-0001' });
  const mcode = mk.code;
  assert.equal(last(H, 'room').room.rules, 'base');
  assert.equal(ask(H, { t: 'setRules', rules: 'nope' }).ok, false);
  assert.equal(ask(H, { t: 'setRules', rules: 'test-hidden' }).ok, false);
  assert.ok(ask(H, { t: 'setRules', rules: 'metro' }).ok);
  assert.equal(last(H, 'room').room.winPoints, 10, 'full length by default');
  assert.ok(ask(H, { t: 'setLength', points: 3 }).ok);
  assert.equal(last(H, 'room').room.winPoints, 10, 'only the offered lengths');
  assert.ok(ask(H, { t: 'setLength', points: 7 }).ok);
  assert.equal(last(H, 'room').room.winPoints, 7);
  assert.equal(last(H, 'room').room.rules, 'metro');
  for (let k = 0; k < 4; k++) assert.ok(ask(H, { t: 'addBot' }).ok);
  assert.equal(ask(H, { t: 'setRules', rules: 'base' }).ok, false, 'base fits 4, not 5');
  assert.ok(ask(H, { t: 'addBot' }).ok);
  assert.equal(ask(H, { t: 'addBot' }).ok, false, 'metro fits 6');
  assert.ok(ask(H, { t: 'start' }).ok);
  const g = last(H, 'game').state;
  assert.equal(g.rules, 'metro');
  assert.equal(g.winPoints, 7, 'the game plays to the length the host picked');
  assert.equal(g.tiles.length, 29);
  assert.equal(g.players.length, 6);
  const fullM = () => hub.rooms.get(mcode).state;
  let n = 0;
  while (fullM().status === 'playing' && n < 4000) {
    const mv = botAction(fullM(), 'player-host-0001');
    if (mv) { assert.ok(ask(H, { t: 'act', move: mv }).ok); n++; } else advance(2500);
  }
  assert.equal(fullM().status, 'over');
  console.log(`ok  Metro room: map switch rules, 6 crews, game finished in round ${fullM().round}`);
}

// ---------------------------------------------------------------- junk and floods
hub.connect('junk');
for (const m of [null, 5, 'x', {}, { t: 5 }, { t: 'act' }, { t: 'act', move: { type: 'ROLL' } }, { t: 'constructor' }, { t: '__proto__' }, { t: 'join', code: { a: 1 } }]) hub.message('junk', m);
for (let k = 0; k < 500; k++) hub.message('junk', { t: 'ping' });
assert.ok((inbox.junk || []).filter((m) => m.t === 'pong').length < 100, 'flood guard');
console.log('ok  bad messages and floods are ignored');

// ---------------------------------------------------------------- idle hang-up
hub.connect('sleepy');
advance(16 * 60_000);
hub.idleSweep();
assert.ok(closed.has('sleepy'));
console.log('ok  idle connections get hung up');

// ---------------------------------------------------------------- voice signaling stays inside the room
{
  const V1 = 'voice1';
  const V2 = 'voice2';
  const V3 = 'voice3';
  const OUT = 'voiceOut';
  const p1 = 'player-voice-0001';
  const p2 = 'player-voice-0002';
  const p3 = 'player-voice-0003';
  [V1, V2, V3, OUT].forEach((c) => hub.connect(c));
  const room1 = ask(V1, { t: 'create', name: 'Volt', pid: p1 });
  assert.ok(room1.ok);
  assert.ok(ask(V2, { t: 'join', code: room1.code, name: 'Wrench', pid: p2 }).ok);
  const room2 = ask(V3, { t: 'create', name: 'Other', pid: p3 });
  assert.ok(room2.ok && room2.code !== room1.code);
  assert.ok(ask(V1, { t: 'addBot' }).ok);

  const sdpText = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
  const offer = { type: 'offer', sdp: sdpText };
  const voices = (conn) => (inbox[conn] || []).filter((m) => m.t === 'voice');
  const seat = (conn, id) => last(conn, 'room').room.players.find((p) => p.id === id);

  hub.message(V1, { t: 'voice', op: 'state', on: true, muted: false, from: p3 });
  assert.equal(seat(V2, p1).voice, true, 'room list shows who turned voice on');
  assert.equal(seat(V2, p1).muted, false);
  assert.equal(seat(V3, p1), undefined, 'voice state does not leave the room');
  assert.equal(voices(V3).length, 0);
  assert.equal(voices(OUT).length, 0);
  hub.message(V1, { t: 'voice', op: 'state', on: true, muted: true });
  assert.equal(seat(V2, p1).muted, true);
  hub.message(V2, { t: 'voice', op: 'state', on: true, muted: false });
  assert.equal(seat(V1, p2).voice, true);

  hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { sdp: offer }, from: 'nope' });
  const relayed = voices(V2).at(-1);
  assert.equal(relayed.op, 'rtc');
  assert.equal(relayed.from, p1, 'server sets the sender');
  assert.equal(relayed.data.sdp.type, 'offer');
  assert.equal(relayed.data.sdp.sdp, sdpText);
  assert.equal(voices(V1).some((m) => m.op === 'rtc'), false, 'rtc is not echoed');
  assert.equal(voices(V3).some((m) => m.op === 'rtc'), false);

  hub.message(V2, { t: 'voice', op: 'rtc', to: p1, data: { sdp: { type: 'answer', sdp: sdpText } } });
  const answer = voices(V1).at(-1);
  assert.equal(answer.data.sdp.type, 'answer');
  assert.equal(answer.from, p2);

  const cand = { candidate: 'candidate:1 1 UDP 2122194687 192.168.0.8 54000 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd' };
  hub.message(V2, { t: 'voice', op: 'rtc', to: p1, data: { ice: cand } });
  const ice = voices(V1).at(-1);
  assert.equal(ice.data.ice.candidate, cand.candidate);
  assert.equal(ice.data.ice.sdpMid, '0');
  assert.equal(ice.data.ice.sdpMLineIndex, 0);

  const beforeLeak = voices(V3).length;
  const beforeMate = voices(V2).length;
  hub.message(V1, { t: 'voice', op: 'rtc', to: p3, data: { sdp: offer } });
  hub.message(V1, { t: 'voice', op: 'rtc', to: p1, data: { sdp: offer } });
  hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { ice: { candidate: 'not-a-candidate', sdpMid: '0', sdpMLineIndex: 0 } } });
  hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { sdp: { type: 'offer', sdp: 'not-sdp' } } });
  hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { sdp: { type: 'offer', sdp: `v=0\r\n${'x'.repeat(30000)}` } } });
  hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { sdp: offer, ice: cand } });
  hub.message(OUT, { t: 'voice', op: 'state', on: true });
  hub.message(OUT, { t: 'voice', op: 'rtc', to: p1, data: { sdp: offer } });
  assert.equal(voices(V3).length, beforeLeak, 'other room and outsider cannot inject signaling');
  assert.equal(voices(V2).length, beforeMate, 'bad sdp, self-target, and mixed payloads are dropped');

  const mark = voices(V2).length;
  for (let i = 0; i < 150; i++) hub.message(V1, { t: 'voice', op: 'rtc', to: p2, data: { sdp: offer } });
  const flooded = voices(V2).length - mark;
  assert.ok(flooded > 0 && flooded < 150, `voice flood is capped (got ${flooded})`);

  hub.message(V2, { t: 'leave' });
  assert.equal(seat(V1, p2), undefined, 'leaving drops them out of voice with the seat');

  const back = ask(V2, { t: 'join', code: room1.code, name: 'Wrench', pid: p2 });
  assert.ok(back.ok, back.error);
  hub.message(V2, { t: 'voice', op: 'state', on: true });
  assert.equal(seat(V1, p2).voice, true);
  hub.message(V1, { t: 'kick', id: p2 });
  assert.ok(inbox[V2].some((m) => m.t === 'kicked'));
  assert.equal(seat(V1, p2), undefined, 'a kick drops their voice with the seat');

  hub.connect('voice4');
  const p4 = 'player-voice-0004';
  assert.ok(ask('voice4', { t: 'join', code: room1.code, name: 'Nova', pid: p4 }).ok);
  hub.message('voice4', { t: 'voice', op: 'state', on: true, muted: false });
  assert.equal(seat(V1, p4).voice, true);
  hub.disconnect('voice4');
  assert.equal(seat(V1, p4).voice, false, 'a disconnect clears voice immediately');
  assert.equal(seat(V1, p4).connected, false);
  console.log('ok  voice signaling stays in the room and clears when someone leaves');
}

// ---------------------------------------------------------------- the open lobby and watchers
{
  const L1 = 'lob1';
  const L2 = 'lob2';
  const H = 'lobHost';
  const W = 'lobWatch';
  [L1, L2, H, W].forEach((c) => hub.connect(c));
  assert.ok(ask(L1, { t: 'lobby', name: 'Ant', avatar: null }).ok);
  assert.ok(ask(L2, { t: 'lobby', name: 'Bea' }).ok);
  const first = last(L2, 'lobby');
  assert.ok(Array.isArray(first.chat), 'a newcomer gets the recent chat');
  advance(500);
  const seen = last(L1, 'lobby');
  assert.deepEqual(seen.people.map((p) => p.name).sort(), ['Ant', 'Bea']);
  assert.ok(seen.people.every((p) => !('pid' in p) && !('id' in p)), 'no player ids leak into the lobby');
  hub.message(L1, { t: 'lobbyChat', text: 'anyone up for a game?' });
  assert.equal(last(L2, 'lobbyChat').text, 'anyone up for a game?');
  assert.equal(last(L2, 'lobbyChat').name, 'Ant');

  const made = ask(H, { t: 'create', name: 'Host', pid: 'player-lobby-host1' });
  assert.ok(made.ok);
  advance(500);
  const listed = last(L1, 'lobby').rooms.find((r) => r.code === made.code);
  assert.ok(listed && listed.status === 'waiting' && listed.n === 1, 'a new room shows in the lobby');
  assert.equal(ask(W, { t: 'watch', code: made.code, name: 'Eye' }).ok, false, "can't watch before the game starts");

  // joining a room from the lobby takes you out of the lobby
  assert.ok(ask(L2, { t: 'join', code: made.code, name: 'Bea', pid: 'player-lobby-bea1' }).ok);
  advance(500);
  assert.deepEqual(last(L1, 'lobby').people.map((p) => p.name), ['Ant']);
  assert.ok(ask(H, { t: 'start' }).ok);
  advance(500);
  assert.equal(last(L1, 'lobby').rooms.find((r) => r.code === made.code).status, 'playing');

  const w = ask(W, { t: 'watch', code: made.code, name: 'Eye' });
  assert.ok(w.ok);
  const g = last(W, 'game');
  assert.ok(g && g.watching && g.state.me === -1, 'the watcher gets a seatless view');
  assert.ok(g.state.players.every((p) => p.hand === null), "a watcher can't see anyone's hand");
  assert.equal(last(H, 'room').room.watchers, 1);
  assert.equal(ask(W, { t: 'act', move: { type: 'ROLL_ORDER' } }).ok, false, "a watcher can't play");
  advance(1000);
  hub.message(W, { t: 'chat', text: 'nice' });
  const said = last(H, 'chat');
  assert.ok(said && said.watching && said.name === 'Eye');

  // the host can hide the room: it leaves the list and the watchers are sent off
  assert.ok(ask(H, { t: 'setOpen', open: false }).ok);
  assert.equal(last(W, 'kicked').closed, true);
  advance(500);
  assert.equal(last(L1, 'lobby').rooms.some((r) => r.code === made.code), false);
  assert.equal(ask(W, { t: 'watch', code: made.code }).ok, false);

  hub.disconnect(L1);
  assert.equal(hub.stats().lobby, 0);
  console.log('ok  open lobby: people, chat, room list, watchers, private rooms');
}

// ---------------------------------------------------------------- open mic in the lobby
{
  const box = {};
  const h = createHub({ send: (id, m) => (box[id] ||= []).push(m), now: () => clock, timers, log: () => {}, lobbyVoiceMax: 2 });
  const lastOf = (id, t) => [...(box[id] || [])].reverse().find((m) => m.t === t);
  const sdp = { sdp: { type: 'offer', sdp: 'v=0 o=- 1 1 IN IP4 0.0.0.0' } };
  ['v1', 'v2', 'v3', 'v4'].forEach((id) => { h.connect(id); h.message(id, { t: 'lobby', name: id, rid: 1 }); });
  const nums = Object.fromEntries(['v1', 'v2', 'v3', 'v4'].map((id) => [id, box[id].find((m) => m.t === 'reply').me]));
  const num = (id) => nums[id];
  h.message('v1', { t: 'voice', op: 'state', on: true });
  h.message('v2', { t: 'voice', op: 'state', on: true, muted: true });
  let people = lastOf('v4', 'lobby').people;
  assert.deepEqual(people.map((p) => [p.voice, p.muted]), [[true, false], [true, true], [false, false], [false, false]], 'everyone sees who is on the mic, right away');
  h.message('v3', { t: 'voice', op: 'state', on: true });
  assert.equal(lastOf('v3', 'voice').op, 'full', 'the open mic has a cap');
  assert.equal(lastOf('v4', 'lobby').people[2].voice, false);
  h.message('v1', { t: 'voice', op: 'rtc', to: `L${num('v2')}`, data: sdp });
  const got = lastOf('v2', 'voice');
  assert.equal(got.op, 'rtc');
  assert.equal(got.from, `L${num('v1')}`, 'known by lobby number, not player id');
  box.v3 = [];
  h.message('v1', { t: 'voice', op: 'rtc', to: `L${num('v3')}`, data: sdp });
  assert.equal(lastOf('v3', 'voice'), undefined, 'no signals to someone off the mic');
  h.disconnect('v1');
  people = lastOf('v4', 'lobby').people;
  assert.equal(people.filter((p) => p.voice).length, 1, 'leaving frees the mic spot');
  h.message('v3', { t: 'voice', op: 'state', on: true });
  assert.equal(lastOf('v4', 'lobby').people.find((p) => p.n === num('v3')).voice, true);
  console.log('ok  open mic in the lobby: who is on, cap, signals by lobby number');
}

// ---------------------------------------------------------------- admin: mute, kick, block, close
{
  const box = {};
  const shut = new Set();
  const flags = { pa: { muted: false, banned: false }, pb: { muted: false, banned: false }, pc: { muted: false, banned: true } };
  const profiles = { idFor: async (t) => t || null, flagsFor: async (id) => flags[id] || null };
  const h = createHub({ profiles, send: (id, m) => (box[id] ||= []).push(m), close: (id) => shut.add(id), now: () => clock, timers, log: () => {} });
  const lastOf = (id, t) => [...(box[id] || [])].reverse().find((m) => m.t === t);
  let r = 0;
  const askH = (id, msg) => { const n = ++r; h.message(id, { ...msg, rid: n }); return (box[id] || []).find((m) => m.t === 'reply' && m.rid === n); };
  const tick = () => new Promise((res) => setImmediate(res));
  ['m1', 'm2', 'm3'].forEach((id) => h.connect(id));
  h.message('m1', { t: 'auth', token: 'pa', rid: -2 });
  h.message('m2', { t: 'auth', token: 'pb', rid: -2 });
  h.message('m3', { t: 'auth', token: 'pc', rid: -2 });
  await tick(); await tick();
  assert.equal(lastOf('m3', 'bye').blocked, true, 'a blocked profile is told why');
  assert.ok(shut.has('m3') && !shut.has('m1'), 'and hung up on');

  const room = askH('m1', { t: 'create', name: 'Host', pid: 'player-admin-0001' }).code;
  assert.ok(askH('m2', { t: 'join', code: room, name: 'Loud', pid: 'player-loud-0002' }).ok);
  h.message('m2', { t: 'chat', text: 'hello' });
  assert.equal(lastOf('m1', 'chat').text, 'hello');
  box.m1 = [];
  h.message('m2', { t: 'voice', op: 'state', on: true });
  assert.equal(h.rooms.get(room).players[1].voice, true);

  h.admin.setMod('pb', { muted: true });
  assert.equal(lastOf('m2', 'mod').muted, true, 'the muted player is told');
  assert.equal(h.rooms.get(room).players[1].voice, false, 'and taken off voice');
  clock += 2000;
  h.message('m2', { t: 'chat', text: 'spam' });
  assert.equal(lastOf('m1', 'chat'), undefined, 'a muted player cannot chat');
  h.message('m2', { t: 'voice', op: 'state', on: true });
  assert.equal(h.rooms.get(room).players[1].voice, false, 'or get back on voice');

  const live = h.admin.live();
  assert.equal(live.rooms.length, 1);
  assert.deepEqual(live.rooms[0].players.map((p) => [p.profile, p.host, p.muted]), [['pa', true, false], ['pb', false, true]]);

  assert.equal(h.admin.kick({ profile: 'pb' }).kicked, 1);
  assert.equal(lastOf('m2', 'kicked').admin, true);
  assert.ok(shut.has('m2'), 'kicked player is hung up on');
  h.disconnect('m2');
  assert.equal(h.rooms.get(room).players.length, 1, 'and off the seat list');
  h.connect('m2b');
  h.message('m2b', { t: 'auth', token: 'pb', rid: -2 });
  await tick(); await tick();
  const back = askH('m2b', { t: 'join', code: room, name: 'Loud', pid: 'player-new-0003' });
  assert.equal(back.ok, false, 'a kicked profile cannot rejoin that room, even with a new player id');

  h.admin.setMod('pa', { supporter: true });
  assert.equal(lastOf('m1', 'perk').supporter, true, 'a new supporter is told right away');
  assert.equal(lastOf('m1', 'room').room.players[0].sup, true, 'and the room shows the mark');
  assert.ok(h.admin.closeRoom(room).ok);
  assert.equal(lastOf('m1', 'kicked').closed, true);
  assert.equal(h.rooms.has(room), false, 'closing a room removes it');

  h.admin.setMod('pa', { banned: true });
  assert.equal(lastOf('m1', 'bye').blocked, true);
  assert.ok(shut.has('m1'), 'blocking hangs up on them right away');
  console.log('ok  admin: mute stops chat and voice, kick sticks to the room, block hangs up, supporter mark, close room');
}

// ---------------------------------------------------------------- Night Shift room
{
  const N1 = 'connNS1';
  const N2 = 'connNS2';
  hub.connect(N1);
  hub.connect(N2);
  const made2 = ask(N1, { t: 'create', name: 'Host', pid: 'player-ns-0001', mode: 'nightshift' });
  assert.ok(made2.ok);
  assert.equal(last(N1, 'room').room.mode, 'nightshift');
  assert.ok(ask(N2, { t: 'join', code: made2.code, name: 'Guest', pid: 'player-ns-0002' }).ok);
  assert.equal(ask(N2, { t: 'setMode', mode: null }).ok, false, 'only the host picks the game');
  assert.ok(ask(N1, { t: 'setMode', mode: 'nonsense' }).ok);
  assert.equal(last(N1, 'room').room.mode, null, 'an unknown game is classic');
  assert.ok(ask(N1, { t: 'setMode', mode: 'nightshift' }).ok);
  assert.ok(ask(N1, { t: 'addBot' }).ok);
  const short = ask(N1, { t: 'start' });
  assert.equal(short.ok, false);
  assert.match(short.error, /at least 4/);
  assert.ok(ask(N1, { t: 'addBot' }).ok);
  assert.ok(ask(N1, { t: 'start' }).ok);
  let g1 = last(N1, 'game');
  assert.equal(g1.state.mode, 'nightshift');
  const me1 = g1.state.me;
  g1.state.ns.roles.forEach((r, j) => { if (j !== me1 && g1.state.ns.roles[me1] !== 'looter') assert.equal(r, null, 'a crew sees only its own role'); });
  assert.ok(g1.state.ns.roles[me1], 'and does see its own');
  // Nobody human moves: their timers run out, the CPUs play, and the game reaches the first night.
  let dusk = null;
  for (let k = 0; k < 3000 && !dusk; k++) {
    advance(5000);
    const g = last(N1, 'game');
    if (g.state.phase === 'dusk') dusk = g;
  }
  assert.ok(dusk, 'night falls');
  const ends = Object.values(dusk.deadlines || {});
  assert.equal(ends.length, 2, 'both people have a clock at night');
  assert.equal(ends[0], ends[1], 'one clock for the whole night');
  assert.ok(ends[0] - dusk.now <= 41000, 'about 40 seconds to pick');
  // After a CPU picks, the clock doesn't restart.
  advance(2000);
  const later = last(N1, 'game');
  if (later.state.phase === 'dusk') assert.equal(Object.values(later.deadlines)[0], ends[0], 'the night clock stays put');
  for (let k = 0; k < 2000 && last(N1, 'game').state.status === 'playing'; k++) advance(10000);
  g1 = last(N1, 'game');
  assert.equal(g1.state.status, 'over', 'the game finishes with nobody moving');
  assert.ok(['crew', 'looter'].includes(g1.state.ns.won));
  assert.ok(g1.state.ns.roles.every((r) => r), 'every role shown at the end');
  assert.ok(ask(N1, { t: 'rematch' }).ok);
  assert.equal(last(N1, 'room').room.mode, 'nightshift', 'a rematch is Night Shift again');
  console.log('ok  Night Shift room: host picks it, 4+ crews, one clock per night phase, plays to the end');
}

// Teams room: the host picks it, it starts with 4 (or 6) crews only, partners sit across.
{
  const T1 = 'connTM1';
  const T2 = 'connTM2';
  hub.connect(T1);
  hub.connect(T2);
  const made3 = ask(T1, { t: 'create', name: 'Host', pid: 'player-tm-0001' });
  assert.ok(made3.ok);
  assert.ok(ask(T2, { t: 'join', code: made3.code, name: 'Guest', pid: 'player-tm-0002' }).ok);
  assert.ok(ask(T1, { t: 'setMode', mode: 'teams' }).ok);
  assert.equal(last(T1, 'room').room.mode, 'teams');
  assert.ok(ask(T1, { t: 'addBot' }).ok);
  const short = ask(T1, { t: 'start' });
  assert.equal(short.ok, false, 'Teams with 3 crews');
  assert.match(short.error, /4 or 6/);
  assert.ok(ask(T1, { t: 'addBot' }).ok);
  assert.ok(ask(T1, { t: 'start' }).ok);
  const g = last(T1, 'game');
  assert.equal(g.state.mode, 'teams');
  assert.deepEqual(g.state.teams.of, [0, 1, 0, 1]);
  assert.equal(g.state.teams.points.length, 2);
  console.log('ok  Teams room: host picks it, 4 or 6 crews, partners across');
}

console.log('all hub checks passed');
