// Audio sanity test: every sound the audio manager asks for exists, is small, and the wiring is in main.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let bad = 0;
const check = (ok, msg) => { if (!ok) { bad++; console.error('FAIL', msg); } };

const sound = read('public/js/ui/sound.js');
const main = read('public/js/main.js');
const pick = (name) => [...sound.match(new RegExp(`const ${name} = \\{([^}]*)\\}`))[1].matchAll(/(\w+):\s*'([^']+)'/g)];
const sfxFiles = pick('SFX_FILES'); const musicFiles = pick('MUSIC_FILES');
check(sfxFiles.length >= 16, `expected at least 16 sfx, found ${sfxFiles.length}`);
check(musicFiles.length === 2, `expected 2 music tracks, found ${musicFiles.length}`);
for (const [, key, f] of sfxFiles) {
  const p = path.join(root, 'public/assets/audio/sfx', `${f}.mp3`);
  check(fs.existsSync(p), `missing sfx ${f}.mp3 (${key})`);
  if (fs.existsSync(p)) check(fs.statSync(p).size < 50_000, `${f}.mp3 is ${fs.statSync(p).size} bytes (limit 50000)`);
}
for (const [, key, f] of musicFiles) {
  const p = path.join(root, 'public/assets/audio/music', `${f}.mp3`);
  check(fs.existsSync(p), `missing music ${f}.mp3 (${key})`);
  if (fs.existsSync(p)) check(fs.statSync(p).size < 2_000_000, `${f}.mp3 is ${fs.statSync(p).size} bytes (limit 2MB)`);
}
check(fs.existsSync(path.join(root, 'public/assets/audio/LICENSES.md')), 'LICENSES.md missing');

// music cues, the wind bed, the intro's narration and scene sounds, and the spoken hints
const cueFiles = pick('CUE_FILES');
check(cueFiles.length === 4, `expected 4 music cues, found ${cueFiles.length}`);
const sizeOk = (rel, limit) => {
  const p = path.join(root, 'public/assets/audio', rel);
  check(fs.existsSync(p), `missing ${rel}`);
  if (fs.existsSync(p)) check(fs.statSync(p).size < limit, `${rel} is ${fs.statSync(p).size} bytes (limit ${limit})`);
};
for (const [, , f] of cueFiles) sizeOk(`music/${f}.mp3`, 600_000);
sizeOk(`music/${sound.match(/GAME_BED = \{ file: '([^']+)'/)[1]}.mp3`, 300_000);
const intro = read('public/js/ui/intro.js');
const introNames = [...intro.matchAll(/(?:bed|vo): '([^']+)'/g)].map((m) => m[1]).concat('logo_slam');
check(introNames.length === 11, `expected 5 beds + 5 lines + logo in the intro, found ${introNames.length}`);
for (const n of introNames) sizeOk(`intro/${n}.mp3`, 100_000);
const hintBody = main.slice(main.indexOf('function hintFor('), main.indexOf('function armHint('));
const hintNames = new Set([...hintBody.matchAll(/return [^;]*/g)].flatMap((m) => [...m[0].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])));
for (const n of ['order', 'layout', 'setup-camp', 'setup-route', 'roll', 'build', 'trade', 'end', 'raiders', 'steal', 'discard']) {
  check(hintNames.has(n), `hint '${n}' is never said`);
  sizeOk(`hints/${n}.mp3`, 50_000);
}
check(main.includes("'hints-toggle'") && main.includes("'gd.hints'"), 'spoken hints toggle missing');

// every sfx.<name> used in the game exists on the manager
const used = new Set([...read('public/js/main.js').matchAll(/\bsfx\.(\w+)\(/g)].map((m) => m[1]));
const defined = new Set([...sound.match(/export const sfx = \{([\s\S]*?)\n\};/)[1].matchAll(/(\w+):/g)].map((m) => m[1]));
for (const n of used) check(defined.has(n), `main.js calls sfx.${n}() but the manager has no such sound`);
check(/sfx\[e\.what/.test(read('public/js/main.js')), 'build events not wired');
for (const n of ['route', 'camp', 'stronghold']) check(defined.has(n), `sfx.${n} not defined`);

// settings + music wiring
for (const needle of ["setMusic('menu')", "setMusic('game')", 'sfx-toggle', 'music-toggle', 'data-vol', 'sfx.endTurn()', 'sfx.draw(', 'sfx.card(', 'sfx.lose()']) check(main.includes(needle), `main.js missing: ${needle}`);
for (const needle of ["'gd.sfx'", "'gd.music'", "'gd.vol'", 'linearRampToValueAtTime']) check(sound.includes(needle), `sound.js missing: ${needle}`);

// the narrator: every walkthrough and How to play line has its recording
const { walkLines, rulesLines, rulesSections, walkName } = await import('../public/js/ui/narration.js');
const { listRules } = await import('../public/js/shared/rules/index.js');
const { TOUR_STEPS, buildTutorial } = await import('../public/js/ui/tutorial.js');
const lines = [...walkLines(), ...rulesLines(listRules())];
for (const [n] of lines) check(fs.existsSync(path.join(root, 'public/assets/audio', `${n}.mp3`)), `missing narrator line ${n}.mp3 (run scripts/eleven/generate.mjs, then import.mjs)`);
// the walkthrough's example roll has its own production line
const tut = buildTutorial();
check(lines.some(([n]) => n === `walk/${walkName(TOUR_STEPS.find((st) => st.id === 'production'), tut)}`), `no production line for the walkthrough's roll of ${tut.n}`);
// a line shared by every rules pack must read the same for each of them
const shared = new Map();
for (const R of listRules()) for (const sec of rulesSections(R)) {
  if (shared.has(sec.file)) check(shared.get(sec.file) === sec.text, `${sec.file} reads differently for ${R.id}: give it its own file`);
  else shared.set(sec.file, sec.text);
}
for (const needle of ["'narrator-toggle'", 'rulesRead(0)', 'tourSay(', 'lgSay(']) check(main.includes(needle), `main.js missing: ${needle}`);
// the lobby guide: once it's marked as voiced, every card needs its recording
const { LOBBY_VOICED, lobbyLines } = await import('../public/js/ui/lobbyguide.js');
if (LOBBY_VOICED) for (const [n] of lobbyLines()) check(fs.existsSync(path.join(root, 'public/assets/audio', `${n}.mp3`)), `missing lobby guide line ${n}.mp3 (run scripts/eleven/generate.mjs --only lobby/, then import.mjs --only lobby/)`);

// Night Shift: the narrator's lines, the night's loops, and the wiring
const nsa = read('public/js/ui/nsaudio.js');
const NS_VOICE = [...nsa.match(/NS_VOICE = \[([\s\S]*?)\]/)[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
const nsBody = nsa.slice(nsa.indexOf('export function nsAudio'));
check(NS_VOICE.length === 18, `expected 18 Night Shift narrator lines, found ${NS_VOICE.length}`);
for (const n of NS_VOICE) {
  sizeOk(`ns/${n}.mp3`, 60_000);
  check(n.startsWith('ev-') ? nsBody.includes('`ev-${') : nsBody.includes(`'${n}'`), `Night Shift line '${n}' is never said`);
}
for (const n of ['night_ambience', 'heartbeat', 'generator_hum']) { sizeOk(`ns/${n}.mp3`, 300_000); check(nsBody.includes(`'${n}'`), `loop ${n} never plays`); }
for (const n of ['nightFall', 'dawn', 'glass', 'sparks', 'radioTip', 'cutoff', 'nightCard']) check(nsBody.includes(`sfx.${n}(`), `sfx.${n} never plays in Night Shift`);
check(main.includes('nsAudio(v,') && main.includes('nsAudioStop()'), 'Night Shift audio not wired into main.js');

if (bad) { console.error(`${bad} audio check(s) failed`); process.exit(1); }
console.log(`audio ok: ${sfxFiles.length} sfx, ${musicFiles.length} music, ${used.size} sfx calls wired, ${lines.length} narrator lines, ${NS_VOICE.length} Night Shift lines`);
