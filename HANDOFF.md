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

## Not used yet

Painted art in `public/assets/ui/` that isn't wired in: `plate-player`, `sign-port`, `piece-raiders`, `bg-loading`.
Pass & play seats have no face picker yet; they show initials.
