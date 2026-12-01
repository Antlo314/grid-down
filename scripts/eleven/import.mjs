// Levels, trims and compresses the ElevenLabs files into the game's assets/audio folder.
//   node scripts/eleven/import.mjs [--from <dir>] [--only <prefix>]   (default: ../eleven-audio next to the repo)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkLines, rulesLines } from '../../public/js/ui/narration.js';
import { lobbyLines } from '../../public/js/ui/lobbyguide.js';
import { listRules } from '../../public/js/shared/rules/index.js';
import { NS_VOICE } from '../../public/js/ui/nsaudio.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const fromArg = process.argv.indexOf('--from');
const SRC = fromArg > 0 ? process.argv[fromArg + 1] : join(HERE, '../../../eleven-audio');
const DEST = join(HERE, '../../public/assets/audio');

// [source, destination, kind]
const MAP = [
  ...['dice_roll', 'build_route', 'build_camp', 'build_stronghold', 'trade_accepted', 'raiders_alarm',
    'your_turn', 'victory', 'button_click', 'tile_place', 'steal', 'draw_card', 'play_card', 'card_deal', 'card_shuffle',
    'resource_gain', 'trade_declined', 'end_turn', 'defeat'].map((n) => [`sfx/${n}`, `sfx/${n}`, 'sfx']),
  ['cine/tile_flip', 'sfx/tile_flip', 'sfx'],
  ['cine/city_ready', 'sfx/city_ready', 'sfx'],
  ['cine/raiders_move', 'sfx/raiders_move', 'sfx'],
  ['cine/bonus_earned', 'sfx/bonus', 'sfx'],
  ['cine/turn_whoosh', 'sfx/whoosh', 'sfx'],
  ...['intro_city', 'intro_blackout', 'intro_survivors', 'intro_raiders', 'intro_power_up', 'logo_slam']
    .map((n) => [`cine/${n}`, `intro/${n.replace('intro_', '')}`, 'bed']),
  ...[1, 2, 3, 4, 5].map((k) => [`intro/vo-${k}-${['city', 'blackout', 'survivors', 'raiders', 'grid'][k - 1]}`, `intro/vo-${k}`, 'voice']),
  // the narrator reading the walkthrough and How to play (public/js/ui/narration.js)
  ...[...walkLines(), ...rulesLines(listRules())].map(([n]) => [n, n, 'voice']),
  // the open lobby's guide (public/js/ui/lobbyguide.js)
  ...lobbyLines().map(([n]) => [n, n, 'voice']),
  ...['order', 'layout', 'setup-camp', 'setup-route', 'roll', 'build', 'trade', 'end', 'raiders', 'steal', 'discard']
    .map((n) => [`hints/${n}`, `hints/${n}`, 'voice']),
  ['music/menu_theme', 'music/menu_theme', 'loop'],
  ['music/ambient_loop', 'music/ambient_loop', 'loop'],
  ['music/intro_score', 'music/intro_score', 'music'],
  ['music/raid_sting', 'music/raid_sting', 'music'],
  ['music/victory', 'music/victory', 'music'],
  ['music/defeat', 'music/defeat', 'music'],
  ['cine/wind_loop', 'music/wind_loop', 'bedloop'],
  // Night Shift: the narrator, one-shot sounds, and the night's loops
  ...NS_VOICE.map((n) => [`ns/${n}`, `ns/${n}`, 'voice']),
  ...['night_fall', 'dawn', 'glass_break', 'sparks', 'radio_tip', 'cutoff', 'night_card'].map((n) => [`ns/${n}`, `sfx/${n}`, 'sfx']),
  ['ns/night_ambience', 'ns/night_ambience', 'bedloop'],
  ['ns/heartbeat', 'ns/heartbeat', 'bedloop'],
  ['sfx/generator_hum', 'ns/generator_hum', 'bedloop'],
];

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
const ffErr = (args) => spawnSync('ffmpeg', ['-hide_banner', ...args], { encoding: 'utf8' }).stderr || '';
const probe = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }));
function vd(f, pre) {
  const txt = ffErr(['-i', f, '-af', `${pre ? pre + ',' : ''}volumedetect`, '-f', 'null', '-']);
  return { mean: Number((txt.match(/mean_volume: (-?[\d.]+)/) || [])[1]), max: Number((txt.match(/max_volume: (-?[\d.]+)/) || [])[1]) };
}

const TRIM_START = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02';
const TRIM_BOTH = `${TRIM_START},areverse,${TRIM_START},areverse`;
const TARGET = { sfx: -19, bed: -21, voice: -18 };

// --only <prefix> imports just those files (e.g. --only walk/), leaving the rest as they are.
const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg > 0 ? process.argv[onlyArg + 1] : '';
for (const [src, dst, kind] of MAP.filter(([, d]) => d.startsWith(ONLY))) {
  const inF = join(SRC, `${src}.mp3`);
  const outF = join(DEST, `${dst}.mp3`);
  mkdirSync(dirname(outF), { recursive: true });
  if (kind === 'sfx' || kind === 'bed' || kind === 'voice') {
    const pre = kind === 'voice' ? TRIM_BOTH : TRIM_START;
    const { mean, max } = vd(inF, pre);
    const gain = Math.min(TARGET[kind] - mean, -1 - max);
    const dur = probe(inF);
    const mono = kind !== 'bed';
    const br = kind === 'voice' ? '64k' : kind === 'bed' ? '96k' : dur > 2.5 ? '64k' : '96k';
    ff(['-i', inF, '-af', `${pre},volume=${gain.toFixed(2)}dB,afade=t=out:st=${Math.max(0, dur - 0.08).toFixed(2)}:d=0.08`,
      ...(mono ? ['-ac', '1'] : []), '-ar', '44100', '-b:a', br, outF]);
  } else {
    // music: two-pass loudness to -18 LUFS
    const m = ffErr(['-i', inF, '-af', 'loudnorm=I=-18:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-']);
    const j = JSON.parse(m.slice(m.lastIndexOf('{'), m.lastIndexOf('}') + 1));
    const norm = `loudnorm=I=-18:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
    const br = kind === 'bedloop' ? '96k' : '112k';
    if (kind === 'loop' || kind === 'bedloop') {
      // seamless loop: the last X seconds fade into the first X (equal power), so the end runs into the start
      const L = probe(inF);
      const X = kind === 'loop' ? 3 : 2;
      const fc = `[0:a]${norm},asplit=3[a][b][c];`
        + `[a]atrim=${(L - X).toFixed(3)}:${L.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=out:d=${X}:curve=qsin[tail];`
        + `[b]atrim=0:${X},asetpts=PTS-STARTPTS,afade=t=in:d=${X}:curve=qsin[head];`
        + `[c]atrim=${X}:${(L - X).toFixed(3)},asetpts=PTS-STARTPTS[mid];`
        + '[tail][head]amix=inputs=2:normalize=0[xf];[xf][mid]concat=n=2:v=0:a=1[out]';
      ff(['-i', inF, '-filter_complex', fc, '-map', '[out]', '-ar', '44100', '-b:a', br, outF]);
    } else {
      const dur = probe(inF);
      ff(['-i', inF, '-af', `${norm},afade=t=out:st=${Math.max(0, dur - 0.6).toFixed(2)}:d=0.6`, '-ar', '44100', '-b:a', br, outF]);
    }
  }
  console.log(`${dst.padEnd(22)} ${(statSync(outF).size / 1024).toFixed(0).padStart(5)} KB  ${probe(outF).toFixed(2)}s`);
}
