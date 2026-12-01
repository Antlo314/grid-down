// Grid Down voice + sound effects from ElevenLabs. One take each: a file that already
// exists is never generated again, so re-running only fills in what's missing.
//
//   node scripts/eleven/generate.mjs [--out <dir>]          generate everything missing
//   node scripts/eleven/generate.mjs --list [--out <dir>]   show what would be made, spend nothing
// Raw takes go to <dir> (default: ../eleven-audio next to the repo). scripts/eleven/import.mjs
// then levels and compresses them into public/assets/audio.
//
// The key comes from the ELEVENLABS_API_KEY user environment variable. It is never printed.

import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { walkLines, rulesLines } from '../../public/js/ui/narration.js';
import { lobbyLines } from '../../public/js/ui/lobbyguide.js';
import { listRules } from '../../public/js/shared/rules/index.js';

const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? process.argv[outArg + 1] : join(dirname(fileURLToPath(import.meta.url)), '../../../eleven-audio');
const API = 'https://api.elevenlabs.io/v1';

// Deep, gritty narrator. Tried in order; the first one the account has is used.
const NARRATOR = [
  { name: 'Brian', id: 'nPczCjzI2devNBz1zQrb' },
  { name: 'Adam', id: 'pNInz6obpgDQGcFmaJgB' },
  { name: 'Bill', id: 'pqHfZKP75CvOlQylNhV4' },
];
const TTS_MODEL = 'eleven_multilingual_v2';
const NARRATION_VOICE = { stability: 0.45, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true };
const HINT_VOICE = { stability: 0.6, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true };

// Intro narration: one line per cutscene scene, so each can start with its picture.
const NARRATION = [
  ['intro/vo-1-city', 'The city. Before the lights went out.'],
  ['intro/vo-2-blackout', 'Then one night, the grid went down... and it never came back.'],
  ['intro/vo-3-survivors', "Now every crew fights for what's left. Food. Fuel. Water. Power. Parts."],
  ['intro/vo-4-raiders', 'And the raiders... are always coming.'],
  ['intro/vo-5-grid', 'Build your crew. Take the city. Bring the grid back.'],
];

// The walkthrough and How to play: the narrator reads every word on the card or sheet.
// The script lives in public/js/ui/narration.js, built from the same text the screen shows.
// These lines are re-recorded whenever their text changes (the text of each take is kept next to it).
const WALK = walkLines();
const RULES = rulesLines(listRules());
// The open lobby's guide (public/js/ui/lobbyguide.js).
const LOBBY = lobbyLines();
// Night Shift's narrator: night falls, each night event, dawn, the vote, the end.
// (Names match NS_VOICE in public/js/ui/nsaudio.js.)
const NS_LINES = [
  ['ns/night-falls', 'Night falls. Everyone... pick your move.'],
  ['ns/ev-moon', 'A full moon tonight. Nothing hides in this light.'],
  ['ns/ev-storm', 'A storm rolls in. Nobody will see a thing out there.'],
  ['ns/ev-fog', 'Thick fog tonight. A guard can stop a raid... but not see who it was.'],
  ['ns/ev-sirens', 'Sirens all over the city. Everyone is on edge tonight.'],
  ['ns/ev-drop', 'A supply drop came in. Stay home tonight, and you eat well.'],
  ['ns/ev-surge', 'A power surge is coming. Tomorrow, everything you feed the generator counts double.'],
  ['ns/dawn-quiet', 'Dawn. A quiet night. Nothing was taken.'],
  ['ns/dawn-hit', 'Dawn. Somebody got hit last night.'],
  ['ns/dawn-sabotage', 'Dawn. Someone got to the generator.'],
  ['ns/vote', "Time to vote. Who's keeping this city dark?"],
  ['ns/cut-looter', 'Cut off the grid. They were a Looter.'],
  ['ns/cut-crew', 'Cut off the grid. They were... an honest crew.'],
  ['ns/cut-none', 'Nobody is cut off. Not tonight.'],
  ['ns/win-crew', 'The generator roars to life. The lights are back. The crews win.'],
  ['ns/win-looter', 'The city stays dark. The Looters win.'],
  ['ns/role-looter', 'You are a Looter. Keep it secret.'],
  ['ns/role-crew', 'You are a crew. Find the Looters... before the last night.'],
];

// Spoken hints when a player sits idle on their own move.
const HINTS = [
  ['hints/order', 'Hold the screen, shake the die, and let go.'],
  ['hints/layout', 'Tap a spot to lay the next zone. Or place the rest.'],
  ['hints/setup-camp', 'Pick a corner for your camp.'],
  ['hints/setup-route', 'Now run a supply route off that camp.'],
  ['hints/roll', 'Your turn. Roll the dice.'],
  ['hints/build', "You've got the cards. Build something."],
  ['hints/trade', 'Short on something? Try a trade.'],
  ['hints/end', 'Nothing left to do? End your turn.'],
  ['hints/raiders', 'Move the raiders. Pick a zone to hit.'],
  ['hints/steal', 'Pick a crew to rob.'],
  ['hints/discard', 'Too many cards. Drop half.'],
];

// Sound effects. Names match the existing files in assets/audio/sfx so they can drop in.
// [file, prompt, seconds, loop]
const SFX = [
  ['sfx/blackout', 'A whole city power grid failing: a loud electrical transformer pop, a deep hum dying away, then silence', 4, false],
  ['sfx/dice_roll', 'Two plastic dice shaken in a cupped hand, then thrown and bouncing across a wooden table and settling', 2, false],
  ['sfx/build_route', 'A heavy steel cable dragged over gravel and snapped tight, short', 1.2, false],
  ['sfx/build_camp', 'Quick hammering on wooden boards and a canvas tarp pulled tight, short', 1.6, false],
  ['sfx/build_stronghold', 'A heavy steel plate slammed into place and bolted down, metallic and solid', 1.6, false],
  ['sfx/trade_accepted', 'Two bottle caps and coins slid across a metal counter, a satisfying deal done', 1.2, false],
  ['sfx/raiders_alarm', 'A distant hand-cranked air raid siren rising, with motorcycle engines revving, tense', 3, false],
  ['sfx/your_turn', 'A walkie-talkie radio squelch followed by a short clean ping', 1, false],
  ['sfx/victory', 'Big power coming back on: generators roaring to life, floodlights clunking on one by one, triumphant', 4, false],
  ['sfx/button_click', 'A single short crisp mechanical toggle switch click', 0.5, false],
  ['sfx/generator_hum', 'Steady low diesel generator hum with a faint electrical buzz, seamless background', 8, true],
  // Night Shift
  ['ns/night_ambience', 'A blacked-out city at night: crickets, a faint cold wind, a dog barking far away, a distant siren, very quiet and tense, seamless background', 15, true],
  ['ns/heartbeat', 'A slow tense human heartbeat, low muffled thumps, steady, seamless background', 6, true],
  ['ns/night_fall', 'Ominous low cinematic swell with a single deep distant bell toll as night falls', 2.5, false],
  ['ns/dawn', 'Early dawn in an empty city: a few birds start to chirp, a soft warm swell', 2.5, false],
  ['ns/glass_break', 'A window smashed with a crowbar, glass shattering, then quick footsteps running away', 1.6, false],
  ['ns/sparks', 'Electrical sparks crackling and a breaker popping, a generator sputtering and coughing', 1.6, false],
  ['ns/radio_tip', 'A burst of radio static with a short garbled voice and a click', 1.2, false],
  ['ns/cutoff', 'A heavy power switch thrown off with a falling electrical whine, then a metal door slammed shut', 1.6, false],
  ['ns/night_card', 'A playing card flipped onto a table with a soft eerie shimmer', 0.8, false],
];

// Cinematic batch: intro beds and hits, plus the rest of the in-game set (names match the
// existing synth files where there is one, so they can replace them).
const CINE = [
  // intro, one per scene, plus the logo
  ['cine/intro_city', 'Cinematic night city ambience from a rooftop: distant traffic, faint sirens, a low electrical hum from a power substation', 6, false],
  ['cine/intro_blackout', 'Massive cinematic impact boom with a deep sub-bass drop, a power-down whine falling in pitch, glass rattling, then dead silence', 5, false],
  ['cine/intro_survivors', 'Cold wind through an empty ruined street, a crackling barrel fire, footsteps on gravel and broken glass, a distant dog barking', 6, false],
  ['cine/intro_raiders', 'Motorcycles roaring past from left to right, engines revving hard, chains rattling, a distant siren, aggressive and cinematic', 5, false],
  ['cine/intro_power_up', 'A rising electrical surge building into a huge cinematic braam hit as giant floodlights clunk on one after another', 5, false],
  ['cine/logo_slam', 'Movie trailer logo slam: deep metallic impact with a sub boom and a long dark reverb tail', 3, false],
  // in-game
  ['sfx/tile_place', 'A heavy stone tile dropped onto a wooden table with a solid thud and a little rubble', 0.8, false],
  ['cine/tile_flip', 'A fast heavy whoosh of a thick board tile flipping over', 0.7, false],
  ['cine/city_ready', 'Power surging across a whole city: transformers humming on in a wave, a cinematic rising swell ending on a soft hit', 3, false],
  ['cine/raiders_move', 'Heavy boots stomping and a menacing motorcycle engine rev, short', 1.6, false],
  ['sfx/steal', 'A quick pickpocket swipe: cloth rustle and a coin clink snatched away', 0.8, false],
  ['sfx/draw_card', 'A burst of radio static and a crisp card flick', 0.8, false],
  ['sfx/play_card', 'A card slapped down on a table followed by a short walkie-talkie click', 0.8, false],
  ['sfx/card_deal', 'Three playing cards dealt quickly onto a table', 0.8, false],
  ['sfx/card_shuffle', 'A deck of cards riffle shuffled and bridged', 1.5, false],
  ['sfx/resource_gain', 'Supplies landing in a crate: a soft wooden knock, a can rattle and a small bright metallic chime', 1, false],
  ['sfx/trade_declined', 'A dull low metal clunk, like a door shut on a deal', 0.7, false],
  ['sfx/end_turn', 'A heavy switch thrown off with a falling electrical hum', 0.9, false],
  ['cine/bonus_earned', 'Cinematic rising hit with a bright metallic shimmer, an achievement unlocked', 2, false],
  ['sfx/defeat', 'Power failing: a low sinking boom, lights buzzing out, radio static dying to silence', 3, false],
  ['cine/turn_whoosh', 'A short cinematic transition whoosh with a low rumble', 1, false],
  ['cine/wind_loop', 'Desolate wind blowing through ruined buildings with faint distant metal creaks, steady background', 15, true],
];

// Music, instrumental only. [file, prompt, seconds]
const MUSIC = [
  ['music/menu_theme', 'Dark cinematic post-apocalyptic main theme for a strategy game. Slow, 72 BPM, D minor. Deep low strings, a pulsing analog synth bass, distant taiko drums and metallic hits, and a lonely piano motif. Builds to a big hopeful swell, then settles back so it can loop. Instrumental, no vocals.', 75],
  ['music/ambient_loop', 'Sparse, tense ambient underscore for a strategy board game set in a blacked-out city at night. Soft drones, faint ticking percussion, distant metallic textures, warm low synth pads. Steady and unobtrusive with no big hits, so it sits under gameplay and loops. Instrumental, no vocals.', 90],
  ['music/intro_score', 'Cinematic 28-second trailer score. Opens quiet with a soft piano and city hum, then a massive impact around 5 seconds and everything drops to a low drone. Slowly builds with strings and drums, turns aggressive with pounding percussion around 20 seconds, and ends on a heroic brass swell and a final hit. Instrumental, no vocals.', 28],
  ['music/raid_sting', 'Short tense action sting: pounding war drums, distorted low brass blasts and a rising string tremolo, for when raiders attack. Instrumental.', 10],
  ['music/victory', 'Triumphant cinematic victory theme: heroic brass, big drums and soaring strings resolving to a major chord, a city getting its power back. Instrumental, no vocals.', 20],
  ['music/defeat', 'Somber short defeat cue: slow low strings and a fading piano in a minor key, ending in quiet. Instrumental.', 12],
];

function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  if (process.platform === 'win32') {
    const k = execFileSync('powershell', ['-NoProfile', '-Command',
      "[Environment]::GetEnvironmentVariable('ELEVENLABS_API_KEY','User')"], { encoding: 'utf8' }).trim();
    if (k) return k;
  }
  throw new Error('No ELEVENLABS_API_KEY set.');
}

async function post(key, path, body) {
  const r = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const msg = (await r.text()).slice(0, 300);
    const err = new Error(`${r.status} ${msg}`);
    err.status = r.status;
    throw err;
  }
  return Buffer.from(await r.arrayBuffer());
}

function save(name, buf) {
  const file = join(OUT, `${name}.mp3`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buf);
  console.log(`made ${name}.mp3 (${Math.round(buf.length / 1024)} KB)`);
}

const has = (name) => existsSync(join(OUT, `${name}.mp3`));
// A read-aloud line counts as made only if it was recorded from the text it has now.
const SCRIPTED = new Map([...WALK, ...RULES, ...LOBBY, ...NS_LINES]);
const takeText = (name) => { try { return readFileSync(join(OUT, `${name}.txt`), 'utf8'); } catch { return null; } };
const current = (name) => has(name) && (!SCRIPTED.has(name) || takeText(name) === SCRIPTED.get(name));

async function main() {
  const list = process.argv.includes('--list');
  // --only <prefix> makes just those files (e.g. --only lobby/), and spends nothing on the rest.
  const onlyArg = process.argv.indexOf('--only');
  const only = onlyArg > 0 ? process.argv[onlyArg + 1] : '';
  const mine = ([n]) => n.startsWith(only);
  const todo = [...NARRATION, ...WALK, ...RULES, ...LOBBY, ...NS_LINES, ...HINTS, ...SFX, ...CINE, ...MUSIC].filter(mine).filter(([n]) => !current(n));
  const chars = [...NARRATION, ...WALK, ...RULES, ...LOBBY, ...NS_LINES, ...HINTS].filter(mine).filter(([n]) => !current(n)).reduce((a, [, t]) => a + t.length, 0);
  const secs = [...SFX, ...CINE].filter(mine).filter(([n]) => !has(n)).reduce((a, [, , s]) => a + s, 0);
  const mus = MUSIC.filter(mine).filter(([n]) => !has(n)).reduce((a, [, , s]) => a + s, 0);
  console.log(`${todo.length} to make: ${chars} characters of speech, ${secs.toFixed(1)}s of sound effects, ${mus}s of music`);
  if (list) { todo.forEach(([n]) => console.log(`  ${n}`)); return; }
  if (!todo.length) return;

  const key = apiKey();
  let voice = null;
  const speak = async (name, text, settings) => {
    if (current(name)) return;
    for (const v of voice ? [voice] : NARRATOR) {
      try {
        const buf = await post(key, `/text-to-speech/${v.id}?output_format=mp3_44100_128`,
          { text, model_id: TTS_MODEL, voice_settings: settings });
        voice = v;
        save(name, buf);
        if (SCRIPTED.has(name)) writeFileSync(join(OUT, `${name}.txt`), text);
        return;
      } catch (e) {
        if (voice || ![400, 404, 422].includes(e.status)) throw e; // only fall through on "no such voice"
      }
    }
    throw new Error('None of the narrator voices are available on this account.');
  };

  for (const [name, text] of NARRATION.filter(mine)) await speak(name, text, NARRATION_VOICE);
  for (const [name, text] of [...WALK, ...RULES, ...LOBBY, ...NS_LINES].filter(mine)) await speak(name, text, NARRATION_VOICE);
  for (const [name, text] of HINTS.filter(mine)) await speak(name, text, HINT_VOICE);
  for (const [name, text, seconds, loop] of [...SFX, ...CINE].filter(mine)) {
    if (has(name)) continue;
    const body = { text, duration_seconds: seconds, prompt_influence: 0.5 };
    if (loop) body.loop = true;
    save(name, await post(key, '/sound-generation', body));
  }
  for (const [name, prompt, seconds] of MUSIC.filter(mine)) {
    if (has(name)) continue;
    save(name, await post(key, '/music?output_format=mp3_44100_128',
      { prompt, music_length_ms: seconds * 1000, model_id: 'music_v1', force_instrumental: true }));
  }

  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({
    made: new Date().toISOString(),
    narrator: voice || NARRATOR[0], model: TTS_MODEL,
    narration: NARRATION, walk: WALK, rules: RULES, nightshift: NS_LINES, hints: HINTS, sfx: SFX, cine: CINE, music: MUSIC,
  }, null, 2));
  console.log(`done. narrator voice: ${voice ? voice.name : 'n/a'}`);
}

main().catch((e) => { console.error(`stopped: ${e.message}`); process.exit(1); });
