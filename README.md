# Grid Down

**The power's out.** A solar storm took down the grid: no lights, no gas, no signal.
Crews build supply routes, set up camps, turn them into strongholds, trade, and survive the
Raiders. First crew to **10 points** gets the grid back on and runs the city.

A hex-map building and trading game: online rooms with a code and an invite link, Practice vs
CPU, and Pass & play on one phone. The city is a **3D board** (three.js) built from the
textured Tripo models, with a flat map as the lite mode. Built for expansions: every rule, number, map and card comes
from a **rules pack**, so new expansions are new packs, not rewrites. Two packs ship today:
**Base city** (2–4 crews) and **Metro** (the first expansion: a bigger map for 3–6 crews). Plain ES modules (no build step), the
same rules engine in the browser and on the server, and a small Node + WebSocket server for
online rooms. It's set up the same way as Out Da Hood: the page on Vercel and the game server
on Google Cloud Run.

## Run it

```bash
npm install
npm start          # http://localhost:3000
```

* **Create online room**: you get a 4-letter code and a link (`?room=CODE`). Send the link;
  friends tap it, type a name and they're in. The host can add CPU crews and starts the game.
  Refreshing or losing signal is fine: the page rejoins its seat on its own.
* **Voice** (online rooms): tap the mic to talk. Mute, voice volume, per-player volume,
  and push-to-talk (hold V) are in the room and the menu. The mic stays off until you tap it.
* **Practice vs CPU**: pick a map and how many CPU crews, runs entirely in the browser.
* **Pass & play**: everyone on one device, with a "pass the phone" screen between players.
* Online, the host picks the map in the lobby.
* Local games are saved in the browser and can be resumed from the home screen.
* **The board**: drag to move around, pinch (or mouse wheel) to zoom, two fingers (or right-drag)
  to tilt and turn. The buttons on the board turn it 60°, show the whole city again, and switch
  between the 3D city and the flat map (also in the menu; the choice is remembered). Phones
  without WebGL, or a 3D board that fails to load, get the flat map on their own.

## The game

| Zone | Makes | | Build | Cost | Points |
| --- | --- | --- | --- | --- | --- |
| Gas Station | Fuel | | Supply Route | Parts + Fuel | |
| Junkyard | Parts | | Camp | Parts + Fuel + Water + Food | 1 |
| Reservoir | Water | | Stronghold (upgrades a camp) | 2 Food + 3 Power | 2 |
| Community Garden | Food | | Radio Card | Water + Food + Power | |
| Substation | Power | | | | |
| Dead Zone | nothing (Raiders start here) | | | | |

* **Who goes first**: every crew rolls one die (press and hold on the board, shake, let go);
  the highest roll wins (a tie at the top rolls again).
* **Laying out the city**: the zones start face down in a pile. The highest roller taps an
  empty spot to drop the next zone there (it flips face up as it lands), or taps **Place the
  rest** to drop the others at random. CPUs place the rest. When the city is full the numbers
  go on and the Raiders start on the Dead Zone. Then that crew places the first camp: setup
  snakes from them (1-2-3-3-2-1) and they take the first turn.
* Roll 2 dice each turn (the same way: hold, shake, let go); every zone with that number pays the crews around it (1 per camp,
  2 per stronghold). A 7 is a **raid**: anyone holding 8+ cards drops half, then the roller
  moves the Raiders onto a zone (it stops paying) and picks one face-down card from a crew there.
* Trade with other crews, or with the supply at 4:1 (trading posts on the edge: 3:1 or 2:1).
* **Radio cards**: Guards (move the Raiders + take a card), Convoy (2 free routes), Supply
  Drop (any 2 resources), Black Market (everyone hands you all of one resource), Restored
  Block (+1 point, secret). The deck is shuffled at the start and you pick your card face
  down. Like Catan, you can play one per turn, even before you roll, but not the turn you got it.
* **Bonuses**: Longest Supply Line (5+ routes in a row) +2, Toughest Crew (3+ Guards) +2.

Every number (costs, piece counts, 10 points to win, raid limit, trade rates…) lives in the
rules pack: `public/js/shared/rules/base.js`.

**On screen, every move plays out like at a table.** The dice tumble onto the board before
anything changes; each zone that pays sends its cards flying to the crews that earned them
(your counts tick up as they land); costs go back to the supply; a stolen card flips over in
the middle of the board; a crew's radio card is held up for everyone; trades and the Black
Market move the actual cards. The supply (what's left of every resource, and the deck) sits
on the board. CPUs wait for each move to finish before their next one, so their turns can be
followed; "CPU speed: fast" in the menu speeds it all up.

| Map | Crews | Zones | Dead Zones | Trading posts | Supply | Radio cards |
| --- | --- | --- | --- | --- | --- | --- |
| Base city | 2–4 | 19 | 1 | 9 | 19 each | 25 |
| Metro | 3–6 | 29 | 2 | 11 | 24 each | 34 |

## Where things live

| What | File |
| --- | --- |
| Rules packs (base game, Metro), the pack registry | `public/js/shared/rules/` |
| Map geometry, crew colors, CPU names | `public/js/shared/board.js` |
| Rules engine (shared by browser + server) | `public/js/shared/engine.js` |
| CPU crews | `public/js/shared/bot.js` |
| Screens, sheets, everything you tap | `public/js/main.js` |
| Card art and title art | `public/assets/cards/`, `public/js/ui/art.js` |
| Dice, flying cards, card flips (the on-screen show) | `public/js/ui/fx.js`, `present()` in `main.js` |
| Embers over the home screen and the board, sparks where a piece is built, the win sparks | `public/js/ui/ambient.js` |
| Pulling a panel down to close it (phones) | `public/js/ui/sheetdrag.js` |
| The headline font for Android and Windows (Barlow Condensed, open license) | `public/assets/fonts/` |
| How long each move takes to show (shared by screen, CPUs, server) | `public/js/shared/pace.js` |
| The 3D city board (three.js) | `public/js/ui/board3d.js` |
| The 3D models (shrunk for phones) | `public/assets/models/` |
| three.js r165 (MIT license, no install needed) | `public/vendor/three/` |
| The flat map (SVG, the lite mode) | `public/js/ui/boardView.js` |
| Art direction and the Tripo / Dreamina prompts | `art/ART-KIT.md` |
| Icons, sounds, small helpers | `public/js/ui/icons.js`, `sound.js`, `dom.js` |
| Voice chat (WebRTC mesh, opt-in mic) | `public/js/ui/voice.js` |
| Online client (WebSocket, reconnect) | `public/js/net/online.js` |
| Practice / pass & play runner | `public/js/net/local.js` |
| Look and layout | `public/css/style.css` |
| Which server the page talks to | `public/config.js` (`GD_SERVER`, empty = same site) |
| Online rooms, timers, CPUs online | `server/hub.js` |
| HTTP + WebSocket server | `server.js` |

## Adding an expansion

An expansion is one file in `public/js/shared/rules/` plus one `registerRules()` line in
`rules/index.js`. The engine, CPU crews, server, lobby, How to play page and map all read the
pack, so a pack that only changes data needs no other code. Start from a copy of `metro.js`,
which builds on the base pack and changes just what's different.

What a pack can change with data alone:

| Field | What it is |
| --- | --- |
| `id`, `name`, `short`, `blurb` | how it shows up in the map picker and lobby |
| `players` `{ min, max }` | crews allowed (up to 6 colors exist) |
| `winPoints` | points to win |
| `board` `{ radius, maxQ }` | map shape: every hex within `radius`, clipped to `maxQ` columns |
| `resources` | resources, their colors and icons; add a sixth and the hand, trades and costs follow |
| `zones` | tile types, what each makes, how many; `raiders: true` marks where the Raiders start |
| `numbers` | one number token per zone that makes something |
| `ports` | trading posts around the edge (`'any'` or a resource) |
| `pieces` | names, costs, counts, points and yields of routes, camps and strongholds |
| `cardName`, `cardCost`, `cards` | the card deck; each card has an `effect`: `knight`, `roads`, `plenty`, `monopoly`, `point`, or the pack's own |
| `bonuses` | Longest Supply Line / Toughest Crew names, thresholds and points |
| `config` | supply size, raid limit, trade rates, offers per turn |
| `bot.weights` | which resources CPU crews favor |

Rule changes go in `hooks` (all optional). Each gets the game state plus helpers (`api`:
`gain`, `pay`, `log`, `no` to refuse a move, `randInt`, `requireTurn`, …):

| Hook | Use it for |
| --- | --- |
| `moves: { TYPE(s, i, move, ev, api) }` | new actions (recruit, build a boat, a special ability) |
| `cardEffects: { effect(s, i, move, ev, card, api) }` | new card effects |
| `extraPoints(s, i, hidden)` | new ways to score |
| `yieldOf(s, hex, building, n)` | change what a zone pays |
| `afterSetup`, `afterRoll`, `afterTurn`, `afterAction` | events, timers, weather, anything on a schedule |
| `botMove(s, i)` | teach CPU crews the new moves |

Per-player and per-game room for an expansion's own counters: `player.extra` and `state.extra`.
Games remember their pack (`state.rules`), so saved games and online rooms keep working when
more packs are added. `scripts/test-expansions.js` is a worked example: a test-only pack that
adds a sixth resource and zone, a new card with its own effect, a new move and its own scoring.

New moves and card effects also need buttons on screen (`public/js/main.js`) and pieces on the
boards (`public/js/ui/board3d.js` and `boardView.js`) when they add something you can see.
A new zone's 3D model is `public/assets/models/zone-<zone id>.glb` (or set `model: 'file-name'`
on the zone). Until the file exists, the 3D board stands in a few blocks in the zone's color.

## The 3D board and models

The models are the Tripo ones from `art/ART-KIT.md`, one file each:

| Model | File | | Model | File |
| --- | --- | --- | --- | --- |
| Gas Station | `zone-fuel.glb` | | Camp | `piece-camp.glb` |
| Junkyard | `zone-parts.glb` | | Stronghold | `piece-stronghold.glb` |
| Reservoir | `zone-water.glb` | | Raiders | `raiders.glb` |
| Community Garden | `zone-food.glb` | | Trading Post | `trading-post.glb` |
| Substation | `zone-power.glb` | | Streetlight | `prop-streetlight.glb` |
| Dead Zone | `zone-dead.glb` | | Abandoned car | `prop-wreck.glb` |

**Adding or replacing models.** Download them from Tripo as GLB with those names (a doubled
`.glb.glb` is fine) into one folder, then run (needs Python 3 with `pip install pillow numpy`):

```bash
python scripts/shrink-models.py C:/Users/aarons/Downloads/cantan
```

It shrinks each model about 10× (4K textures down to 1024 px, 512 px for small pieces, and
compact geometry that three.js reads directly) and writes it to `public/assets/models/`.
Models over 200,000 triangles are skipped: remake those in Tripo with a face limit.

The game does the rest: it scales every model to its spot, adds each crew's color (plinth,
flag, routes), the warm glow and beacon on strongholds, the number tokens and the trade signs.
All 12 models together are about 5.6 MB and load once per visit.

## Card art

The card pictures are the Dreamina ones from `art/ART-KIT.md`, in `public/assets/cards/` as
600×900 WebP (about 40 KB each): `card-fuel`, `card-parts`, `card-water`, `card-food`,
`card-power`, `card-guards`, `card-convoy`, `card-drop`, `card-market`, `card-block`,
`card-bonus-longest`, `card-bonus-army`, `card-back-resource`, `card-back-radio`, plus the title
art `keyart-wide` / `keyart-tall` (home screen and lobby) and `share.jpg` (the picture people see
when you text an invite link). They show in your hand, the Radio Cards panel, Build, the steal
panel, toasts and How to play; `public/js/ui/art.js` says which picture goes where.

To replace one, save the new image at 2:3 and convert it to a 600×900 `.webp` with the same name
(any image editor, or squoosh.app). A new resource or card from an expansion gets its picture from
`art: 'card-name'` on that resource or card; without one it keeps the icon look.

## Tests

```bash
npm test             # rule checks, expansion hooks, online rooms, 200 all-CPU games
npm run simulate     # 500 all-CPU games on every map, checks every rule after every move
npm run fuzz         # throws ~180,000 random moves at the engine: it must never crash
```

The walkthrough's pictures (`public/assets/tour/`) are real screenshots of the game. With
`npm start` running, `node scripts/tour-shots.js` retakes them all in a headless Edge or Chrome
at phone size (390×844). Run it again when the look of the game changes.


`scripts/test-hub.js` plays a whole online game with fake connections and a fake clock:
joining, host-only controls, a player dropping and rejoining, a turn timer running out,
rematch, host hand-off, map switching, a 6-crew Metro room, junk messages and floods.

## Online rooms: how they work

The server holds the real game and runs every move through the rules engine, so nobody can
cheat by editing their page. Each player is only sent what they may see: other crews' hands
and radio cards are hidden (counts only), and so are the deck order and the dice seed.
Picks stay honest: the deck is shuffled once from the server's seed and its order is never
sent, and a stolen card is picked from the victim's hand shuffled on the server, so tapping a
face-down card is a real blind draw. CPUs wait for every screen to finish showing the last
move (`shared/pace.js`) before they act.
If someone sits on their turn for 2 minutes (`TURN_SECONDS`), the server rolls/ends for them;
someone who disconnects is played by the CPU until they come back. Rooms close 10 minutes
after the last person leaves.

**Voice chat** is the same free setup as Out Da Hood. The mic stays off until
someone taps it, then each pair connects directly (WebRTC). STUN is
`stun.l.google.com:19302` and `stun.cloudflare.com:3478`. There is no TURN.
The room list says who is in voice. The player with the lower id places the
call, and the server only relays that SDP and ICE to the other seat in the
same room. A phone that steals the mic (a call, Siri) keeps you in the room
so you can still hear everyone; the mic is opened again when the phone gives
it back. Mute, a voice volume, per-player volume, and push-to-talk (hold V)
are saved on the device. Music stays almost full in voice and dips while
someone is talking. Sound effects stay separate.

The voice signaling lives in the Cloud Run service. Shipping it means redeploying
`griddown` (`server/hub.js` and `server.js`). The page on Vercel picks up the
client on its own deploy. Until the server is redeployed, the mic button has
nowhere to send the signaling.

## Deploying (same setup as Out Da Hood)

**1. The game server on Cloud Run.** From this folder (`.gcloudignore` keeps the junk out).
It can live in the same Google Cloud project as Out Da Hood, as its own service:

```bash
gcloud run deploy griddown --source . --project outdahood-game --region us-east1 --allow-unauthenticated --max-instances 1 --concurrency 1000 --cpu 1 --memory 512Mi --session-affinity --timeout 3600
```

It prints the server address, e.g. `https://griddown-xxxxxxxxxx.us-east1.run.app`. That address
already works on its own: open it and you can play (the server serves the page too).

`--max-instances 1` matters: rooms live in the server's memory, so every player has to land on
the same copy. Cloud Run cuts each connection after `--timeout` (60 min); the page rejoins its
seat on its own. Idle tabs get hung up on after 15 minutes (`IDLE_MINUTES`) so the server can
go to sleep and cost nothing when nobody's playing.

**2. The page on the Lumen site (lumenlabsatl.com/griddown).** Copy `public/` into the Lumen
site, pointed at the server (run from PowerShell or cmd, not Git Bash):

```bash
npm run export -- C:/Users/aarons/.gemini/antigravity/scratch/lumen-labs-bos/public/griddown --server https://griddown-xxxxxxxxxx.us-east1.run.app --base /griddown/ --url https://lumenlabsatl.com/griddown/
```

Next.js doesn't serve a folder's `index.html` by itself, so add a rewrite to the Lumen site's
`next.config.mjs`, next to the existing `/out` one:

```js
{ source: '/griddown', destination: '/griddown/index.html' },
```

**3. Deploy the Lumen site** from its folder: `vercel --prod`.

Invite links then look like `https://lumenlabsatl.com/griddown?room=ABCD`, and texting one shows
the title art as its preview (that's what `--url` is for).

**Or, its own Vercel site:** export to any empty folder without `--base`
(`npm run export -- ../griddown-site --server https://griddown-…run.app`), then run
`vercel --prod` inside that folder.

## Quick preview

`npm i -D esbuild` once, then `npm run preview` writes `dist/preview/`: the page as one file
(three.js bundled in) plus the models beside it. Practice and Pass & play only, no server.
Serve the folder to see the 3D board (`npx serve dist/preview`); opened straight from disk,
the browser won't load the models, so it shows the flat map.

## Name and legal

"Grid Down" is a working title. Run a trademark search before selling it. The game uses the
classic hex-map build-and-trade style of play (rules and mechanics aren't protected), with its
own name, setting, art, terms and rules text. Keep it that way: don't add another game's name,
logo, art or rulebook wording.
