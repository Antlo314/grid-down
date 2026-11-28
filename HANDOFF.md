# Handoff: work in progress

Live: https://grid-down-iota.vercel.app (Vercel deploys `main`).
`main` has everything shipped so far, including the painted art and crew faces.
This branch (`wip/winner-lays-out`) holds unfinished engine work for the next feature.

## 1. One-die roll, winner lays out the city (started on this branch)

What the owner wants:
- Every player rolls ONE die, the same way rolling works in his Out Tha Hood game on lumenlabsatl.com. Players tap to roll themselves. Look at how Out Tha Hood does it before building this.
- The highest roller lays the face-down tiles onto the board: tap an empty spot to drop the next tile, or "place the rest" to drop the remaining tiles at random.
- That player also places the first camp.

Already done in `public/js/shared/engine.js` (this branch):
- `STATE_VERSION` 4.
- `makeBoard(s, R, T, ready)` keeps a face-down pile in `s.layout = { pile }`, and `numberTiles()` puts the numbers on once the board is full.
- ROLL_ORDER rolls one die: `d = [1 + randInt(s, 6)]`.
- New phase `'layout'`, with the `PLACE_TILE { at } | { all: true }` move. `viewFor` exposes `v.layout = { left }`.
- The creation-time `'board'` event was removed.

Still to do:
- UI in `public/js/main.js`: a slot mode for picking an empty hex, a "Place the rest" button, and a face-down tile look.
- The 2D and 3D renderers (`board3d.js`) need to handle null tiles and a null raider position during layout.
- Bots: play `PLACE_TILE { all: true }` (server/hub.js and local CPU).
- Animate tiles flipping and landing (reuse the `'board'` event and `boardPlan` in `shared/pace.js`).
- Tests: `npm test` runs the engine checks, the hub checks, and 200 bot games. Extend them for the layout phase.

## 2. Walkthrough fixes

- The tour popup covers the highlighted area. Move it to the side or edge that leaves the glow visible.
- Add in-game screenshots to the tour steps.

## Not used yet

Painted art in `public/assets/ui/` that isn't wired in: `plate-player`, `sign-port`, `piece-raiders`, `bg-loading`.
Pass & play seats have no face picker yet; they show initials.

## Owner's PC copy

`C:\Users\aarons\Desktop\cantan\GridDown` matched `main` at commit 5cdac57.
