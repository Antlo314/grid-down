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
  assert.equal(last(H, 'room').room.rules, 'metro');
  for (let k = 0; k < 4; k++) assert.ok(ask(H, { t: 'addBot' }).ok);
  assert.equal(ask(H, { t: 'setRules', rules: 'base' }).ok, false, 'base fits 4, not 5');
  assert.ok(ask(H, { t: 'addBot' }).ok);
  assert.equal(ask(H, { t: 'addBot' }).ok, false, 'metro fits 6');
  assert.ok(ask(H, { t: 'start' }).ok);
  const g = last(H, 'game').state;
  assert.equal(g.rules, 'metro');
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

  const sdp = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
  const voices = (conn) => (inbox[conn] || []).filter((m) => m.t === 'voice');

  hub.message(V1, { t: 'voice', op: 'hello', from: p3 });
  const hello = voices(V2).at(-1);
  assert.ok(hello && hello.op === 'hello', 'roommate hears hello');
  assert.equal(hello.from, p1, 'server sets the sender; client from is ignored');
  assert.equal(voices(V1).some((m) => m.op === 'hello'), false, 'hello is not echoed');
  assert.equal(voices(V3).length, 0, 'hello does not leave the room');
  assert.equal(voices(OUT).length, 0);

  hub.message(V1, { t: 'voice', op: 'offer', to: p2, sdp, from: 'nope' });
  const offer = voices(V2).at(-1);
  assert.equal(offer.op, 'offer');
  assert.equal(offer.from, p1);
  assert.equal(offer.sdp, sdp);
  assert.equal(voices(V3).some((m) => m.op === 'offer'), false);

  hub.message(V2, { t: 'voice', op: 'answer', to: p1, sdp });
  const answer = voices(V1).at(-1);
  assert.equal(answer.op, 'answer');
  assert.equal(answer.from, p2);
  assert.equal(answer.sdp, sdp);

  const cand = { candidate: 'candidate:1 1 UDP 2122194687 192.168.0.8 54000 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd' };
  hub.message(V2, { t: 'voice', op: 'ice', to: p1, candidate: cand });
  const ice = voices(V1).at(-1);
  assert.equal(ice.op, 'ice');
  assert.equal(ice.from, p2);
  assert.equal(ice.candidate.candidate, cand.candidate);
  assert.equal(ice.candidate.sdpMid, '0');
  assert.equal(ice.candidate.sdpMLineIndex, 0);

  const beforeLeak = voices(V3).length;
  const beforeMate = voices(V2).length;
  hub.message(V1, { t: 'voice', op: 'offer', to: p3, sdp });
  hub.message(V1, { t: 'voice', op: 'offer', to: p1, sdp });
  hub.message(V1, { t: 'voice', op: 'ice', to: p2, candidate: { candidate: 'not-a-candidate', sdpMid: '0', sdpMLineIndex: 0 } });
  hub.message(V1, { t: 'voice', op: 'offer', to: p2, sdp: 'not-sdp' });
  hub.message(V1, { t: 'voice', op: 'offer', to: p2, sdp: `v=0\r\n${'x'.repeat(30000)}` });
  hub.message(V1, { t: 'voice', op: 'gone', to: p2 });
  hub.message(OUT, { t: 'voice', op: 'hello' });
  hub.message(OUT, { t: 'voice', op: 'offer', to: p1, sdp });
  assert.equal(voices(V3).length, beforeLeak, 'other room and outsider cannot inject signaling');
  assert.equal(voices(V2).length, beforeMate, 'bad sdp, self-target, and client gone are dropped');

  const mark = voices(V2).length;
  for (let i = 0; i < 150; i++) hub.message(V1, { t: 'voice', op: 'hello' });
  const flooded = voices(V2).length - mark;
  assert.ok(flooded > 0 && flooded < 150, `voice flood is capped (got ${flooded})`);

  hub.message(V2, { t: 'leave' });
  assert.equal(voices(V1).at(-1).op, 'gone');
  assert.equal(voices(V1).at(-1).from, p2);

  const back = ask(V2, { t: 'join', code: room1.code, name: 'Wrench', pid: p2 });
  assert.ok(back.ok, back.error);
  hub.message(V1, { t: 'kick', id: p2 });
  assert.equal(voices(V2).some((m) => m.t === 'kicked') || inbox[V2].some((m) => m.t === 'kicked'), true);
  assert.equal(voices(V1).at(-1).op, 'gone');
  assert.equal(voices(V1).at(-1).from, p2);

  hub.connect('voice4');
  const p4 = 'player-voice-0004';
  assert.ok(ask('voice4', { t: 'join', code: room1.code, name: 'Nova', pid: p4 }).ok);
  hub.disconnect('voice4');
  assert.equal(voices(V1).at(-1).op, 'gone');
  assert.equal(voices(V1).at(-1).from, p4);
  console.log('ok  voice signaling stays in the room and clears when someone leaves');
}

console.log('all hub checks passed');
