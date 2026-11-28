# GridDown audio — sources and licenses

Every file in this pack is **original work**, synthesized from scratch by `synth_audio.py`
(numpy/scipy: oscillators, filtered noise, physical-model plucks, simple reverb) and encoded
by `build_audio.sh` (ffmpeg / LAME). **No samples, recordings, or third-party audio were used.**

- **License:** CC0 1.0 Universal (public domain dedication). Commercial use is fine, no attribution required.
- **Source URL:** none. There is no upstream; the generator scripts in this folder are the source
  (copied into the game repo as `scripts/synth-audio.py` + `scripts/build-audio.sh`).
- **Accounts / payments:** none used. (ElevenLabs was not used; that route was blocked by a failed invoice.)

| File | What it is | Source | License |
|---|---|---|---|
| sfx/dice_roll.mp3 | two dice bouncing on a table | synthesized (`synth_audio.py: dice_roll`) | CC0 |
| sfx/resource_gain.mp3 | production chime | synthesized (`production_chime`) | CC0 |
| sfx/build_route.mp3 | gravel + cable snap | synthesized (`build_route`) | CC0 |
| sfx/build_camp.mp3 | hammering + canvas | synthesized (`build_camp`) | CC0 |
| sfx/build_stronghold.mp3 | heavy steel slam | synthesized (`build_stronghold`) | CC0 |
| sfx/draw_card.mp3 | card flick + radio blip | synthesized (`draw_card`) | CC0 |
| sfx/play_card.mp3 | card slap + radio click | synthesized (`play_card`) | CC0 |
| sfx/raiders_alarm.mp3 | raider siren (on a 7) | synthesized (`raiders_alarm`) | CC0 |
| sfx/steal.mp3 | swipe + pocketed token | synthesized (`steal`) | CC0 |
| sfx/trade_accepted.mp3 | two-note handshake chime | synthesized (`trade_accepted`) | CC0 |
| sfx/trade_declined.mp3 | muted low buzz | synthesized (`trade_declined`) | CC0 |
| sfx/your_turn.mp3 | radio squelch + ping | synthesized (`your_turn`) | CC0 |
| sfx/end_turn.mp3 | switch click + down tone | synthesized (`end_turn`) | CC0 |
| sfx/button_click.mp3 | UI tick | synthesized (`button_click`) | CC0 |
| sfx/victory.mp3 | brass sting, major resolve | synthesized (`victory`) | CC0 |
| sfx/defeat.mp3 | sinking minor + dead static | synthesized (`defeat`) | CC0 |
| sfx/card_shuffle.mp3 | riffle shuffle (deck opening) | synthesized (`card_shuffle`) | CC0 |
| sfx/card_deal.mp3 | cards dealt / resources landing | synthesized (`card_deal`) | CC0 |
| sfx/tile_place.mp3 | board tile set down | synthesized (`tile_place`) | CC0 |
| music/menu_theme.mp3 | 53s seamless loop, 72 BPM D minor | synthesized (`render_music('menu')`) | CC0 |
| music/ambient_loop.mp3 | 64s seamless loop, in-game bed | synthesized (`render_music('ambient')`) | CC0 |
