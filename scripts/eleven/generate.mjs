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

// The walkthrough: the narrator talks the player through every step (one line per step id).
const TOUR = [
  ['tour/goal', "Listen up. The grid is down, and every crew wants it back. First crew to ten points wins. Camps are worth one, strongholds two."],
  ['tour/board', "This is the city. Every hex is a zone, and each one makes something. The number on it is the roll that makes it pay."],
  ['tour/hand', "These are your cards. Fuel, parts, water, food and power. Everything you build, you pay for with these."],
  ['tour/order', "First, who goes first. Your die is on the board. Press and hold it, give it a shake, and let it fly."],
  ['tour/layout', "Highest roll lays out the city. Tap a spot to drop the next zone, or place the rest at random."],
  ['tour/setup-1', "Now claim your ground. Tap a glowing corner to drop your first camp."],
  ['tour/setup-2', "You get two camps to start. Your second one pays out right away, so pick a good spot."],
  ['tour/roll', "Every turn starts with a roll. Hold the dice, shake them, and let go."],
  ['tour/production', "See that? Every zone with that number pays every crew with a camp on it. Even on someone else's turn."],
  ['tour/raid', "Roll a seven, and the raiders come. Move them onto a zone, shut it down, and steal a card."],
  ['tour/discard', "Holding eight cards or more when a seven hits? You drop half. Spend before the raiders show."],
  ['tour/trade', "Short on something? Trade. Four of one card gets you one of anything, or make a deal with another crew."],
  ['tour/build', "Routes, camps, strongholds, radio cards. If you can't afford it yet, the button tells you why."],
  ['tour/cards', "Radio cards. Guards, convoys, supply drops. Play one a turn, but never the turn you buy it."],
  ['tour/bonus', "Longest supply line and toughest crew are worth two points each. Hold them, or take them."],
  ['tour/end', "Done for now? Tap end turn."],
  ['tour/done', "That's the game. Now go get your city's lights back on."],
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

async function main() {
  const list = process.argv.includes('--list');
  const todo = [...NARRATION, ...TOUR, ...HINTS, ...SFX, ...CINE, ...MUSIC].filter(([n]) => !has(n));
  const chars = [...NARRATION, ...TOUR, ...HINTS].filter(([n]) => !has(n)).reduce((a, [, t]) => a + t.length, 0);
  const secs = [...SFX, ...CINE].filter(([n]) => !has(n)).reduce((a, [, , s]) => a + s, 0);
  const mus = MUSIC.filter(([n]) => !has(n)).reduce((a, [, , s]) => a + s, 0);
  console.log(`${todo.length} to make: ${chars} characters of speech, ${secs.toFixed(1)}s of sound effects, ${mus}s of music`);
  if (list) { todo.forEach(([n]) => console.log(`  ${n}`)); return; }
  if (!todo.length) return;

  const key = apiKey();
  let voice = null;
  const speak = async (name, text, settings) => {
    if (has(name)) return;
    for (const v of voice ? [voice] : NARRATOR) {
      try {
        const buf = await post(key, `/text-to-speech/${v.id}?output_format=mp3_44100_128`,
          { text, model_id: TTS_MODEL, voice_settings: settings });
        voice = v;
        save(name, buf);
        return;
      } catch (e) {
        if (voice || ![400, 404, 422].includes(e.status)) throw e; // only fall through on "no such voice"
      }
    }
    throw new Error('None of the narrator voices are available on this account.');
  };

  for (const [name, text] of NARRATION) await speak(name, text, NARRATION_VOICE);
  for (const [name, text] of TOUR) await speak(name, text, NARRATION_VOICE);
  for (const [name, text] of HINTS) await speak(name, text, HINT_VOICE);
  for (const [name, text, seconds, loop] of [...SFX, ...CINE]) {
    if (has(name)) continue;
    const body = { text, duration_seconds: seconds, prompt_influence: 0.5 };
    if (loop) body.loop = true;
    save(name, await post(key, '/sound-generation', body));
  }
  for (const [name, prompt, seconds] of MUSIC) {
    if (has(name)) continue;
    save(name, await post(key, '/music?output_format=mp3_44100_128',
      { prompt, music_length_ms: seconds * 1000, model_id: 'music_v1', force_instrumental: true }));
  }

  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({
    made: new Date().toISOString(),
    narrator: voice || NARRATOR[0], model: TTS_MODEL,
    narration: NARRATION, tour: TOUR, hints: HINTS, sfx: SFX, cine: CINE, music: MUSIC,
  }, null, 2));
  console.log(`done. narrator voice: ${voice ? voice.name : 'n/a'}`);
}

main().catch((e) => { console.error(`stopped: ${e.message}`); process.exit(1); });
