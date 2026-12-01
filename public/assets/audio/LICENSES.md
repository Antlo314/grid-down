# GridDown audio: sources

## ElevenLabs (Nov 28, 2026)

Made with ElevenLabs on Lumen Labs' paid plan (Starter): text to speech (narrator voice "Brian",
`eleven_multilingual_v2`), sound effects, and music (`music_v1`, instrumental). One take each.
Check ElevenLabs' current terms for commercial use of each output type before selling anything built on them.

- The prompts and settings for every file are in `scripts/eleven/generate.mjs`.
- `scripts/eleven/import.mjs` trims silence, levels and compresses the raw takes into this folder,
  and turns the two music loops into seamless loops.

| Folder | What |
|---|---|
| `sfx/` | All in-game sound effects (dice, builds, cards, trades, raid alarm, turn, victory, defeat, tile flip, city power-up, Raiders moving, bonus, whoosh) |
| `music/menu_theme`, `music/ambient_loop` | Menu and in-game music loops |
| `music/intro_score`, `raid_sting`, `victory`, `defeat` | One-shot music cues |
| `music/wind_loop` | Wind bed under the in-game loop |
| `intro/` | Intro narration (`vo-1`…`vo-5`), one sound per scene, and the logo slam |
| `hints/` | Spoken hints when a player sits idle on their move |
| `ns/` | Night Shift: the narrator's night, dawn and vote lines, and the night ambience, heartbeat and generator hum loops |
| `sfx/night_fall`, `dawn`, `glass_break`, `sparks`, `radio_tip`, `cutoff`, `night_card` | Night Shift sound effects |

## Synthesized fallback

If a file can't load, `public/js/ui/sound.js` falls back to small synthesized beeps made in code.
The older synthesized pack (CC0, made by `scripts/synth-audio.py`) has been replaced by the files above.
