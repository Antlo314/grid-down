# Handoff

Live: https://grid-down-iota.vercel.app (Vercel deploys `main`).

## Done (merged to main)

- **One-die opening roll, like Out Da Hood.** On your roll the die floats in a ring in the
  middle of the board: press and hold anywhere on the board, shake, let go. It flies the way
  you swiped, bounces off the table edges and lands on the number the engine rolled
  (`public/js/ui/rollDie.js`). Other crews' dice are tossed in from their chip. Ties roll again.
  Enter/Space rolls from the keyboard. Every turn's roll works the same way with two dice
  (they bounce off each other too), and CPUs' and other players' dice are tossed in from
  their chip, then fly up into the dice readout.
- **The winner lays out the city.** Zones start face down (`s.layout.pile`, hidden from every
  view). The winner taps an empty spot (`PLACE_TILE { at }`) or "Place the rest"
  (`PLACE_TILE { all: true }`). Each zone falls face down and flips up, in 2D and 3D. When the
  city is full the numbers and the Raiders go on, and the same crew places the first camp.
  CPUs and timed-out players place the rest. Pacing is `layPlan()` in `shared/pace.js`.
- **Walkthrough.** The card goes on whichever side of the highlight has room. If neither side
  does, the game squeezes into the rest of the screen (and tucks away the status bar, ticker,
  hand and actions unless the step is about them), so the glow is never covered. Each step has
  an in-game picture in `public/assets/tour/`, taken by `scripts/tour-shots.js`.
- Tests cover the face-down start, one-die rolls, layout moves (bad spots, wrong player, the
  rest at random, numbers and Raiders after), the bots' layout move, and the simulator checks
  that no view leaks the pile.

- **3D resource badges.** Every zone on the 3D board has a disc in its resource color with the
  2D icon, above its number (`badgeTex` in `board3d.js`). Zone borders are thicker and brighter.
- **Awards.** The engine counts per-crew stats as moves happen (`player.stats`, `tally()` in
  `engine.js`). The results screen hands out game awards to whoever led a stat, and players
  earn badges kept in localStorage (`public/js/ui/awards.js`, home → Awards). Pass & play and
  watchers earn none.
- **Open lobby and watching.** Home → Open lobby: everyone there sees who's around, the open
  games (waiting ones to join, running ones to watch) and a shared chat (`lobby*` messages in
  `server/hub.js`). Watchers get a seatless view (`viewFor(state, '')`, no hands) and can chat.
  Rooms are listed by default; the host can make one private from the room screen, which also
  sends any watchers off. **These need the Cloud Run server redeployed**, or the lobby button
  hangs on the old server. To test locally against the local server, add `?localserver` to the URL.

## Not used yet

Painted art in `public/assets/ui/` that isn't wired in: `plate-player`, `sign-port`, `piece-raiders`, `bg-loading`.
Pass & play seats have no face picker yet; they show initials.
