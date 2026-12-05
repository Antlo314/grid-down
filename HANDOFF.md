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
  hand and actions unless the step is about them), so the glow is never covered. Steps with
  `film` (goal, raid, bonus, done) are full-screen video scenes from `public/assets/clips/`.
  A player who has never finished an online game gets the walkthrough right after signing in
  (once per profile per phone; not when they came from an invite link). "Skip tour" ends it.
- **Narrator.** He reads every walkthrough card (plus its Try it and "Nice!" lines) and the How to
  play sheet, section by section. The script is built in `public/js/ui/narration.js` from the
  same text the screen shows. After changing that text, run `node scripts/eleven/generate.mjs`
  (re-records only lines whose text changed) and `node scripts/eleven/import.mjs --only walk/`
  (or `rules/`); `npm test` fails if a line has no recording. One on/off switch (`gd.narrator`)
  on the walkthrough card, the How to play sheet and in Sound.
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

- **Crew-colored 3D pieces.** Camps and strongholds use the same models, repainted in the crew's
  color (`paint()` in `board3d.js`: keeps the texture's light and shade, color from the crew).
  Routes are thicker and glow. The board lighting is darker so pieces stand out.
- **Game length.** Quick (5 points), Medium (7) or Full (10), picked in Practice, Pass & play and by
  the host of an online room (`setLength` in `server/hub.js`, `LENGTHS` in `shared/rules/index.js`).
- **Profiles and leaderboard** (`server/profiles.js`, `public/js/net/account.js`). A name + 4-digit
  PIN (scrypt-hashed, 5 wrong tries locks the name for 15 min). HTTP API at `/api/p/*` on the game
  server. Online games played while signed in count toward games, wins, rating (Elo between the
  signed-in players at the table) and lifetime stats; badges sync up from the page. Stored in
  Neon Postgres when `DATABASE_URL` is set (tables `gd_profiles`, `gd_sessions`, `gd_games`, made
  on boot). **On Cloud Run profiles stay off (and hidden in the page) until `DATABASE_URL` is set.**
  Locally they live in memory. Tests: `scripts/test-profiles.js`.

- **Open mic in the lobby.** The lobby chat is docked at the bottom with a mic button. Voice is the
  same phone-to-phone mesh as rooms, with people known as `L<lobby number>`; up to 8 on the mic at
  once (`lobbyVoiceMax`, `lobbyVoice()` in `server/hub.js`, `attachVoice(o, { lobby: true })`).
  `VOICE_MODE=lobby node scripts/test-voice-browsers.js` checks real audio between two Chromes
  (on Windows set `CHROME` to chrome.exe).

## Not used yet

Painted art in `public/assets/ui/` that isn't wired in: `plate-player`, `sign-port`, `piece-raiders`, `bg-loading`.
Pass & play seats have no face picker yet; they show initials.

## Intro film (Nov 28)
- The intro is now one 20s film: `public/assets/intro/film.mp4` (+ `film-poster.webp`), made from Ant's Seedance video (Downloads\gridvid.mp4).
- The narrator is mixed into the film's sound, so captions and voice can't drift. Lines and start times: vo-1 0.5s, vo-2 3.0s, vo-3 6.2s, vo-4 11.3s, vo-5 15.0s. The video's own sound is ducked to 0.32 under each line, 0.7 elsewhere. Captions follow the video clock (`FILM_CUES` in intro.js); change both together.
- Rebuild (from the repo): ffmpeg with `adelay` per vo-N.mp3, `amix normalize=0`, x264 crf 27, 30fps, `+faststart`.
- Reduced motion or data saver still get the old five stills with beds and score. The old 5s clips were removed.

## Continue with Google (Nov 28)
- Client ID: 463412067652-nsive3vqtjo5ggcc65rp9sdavshm54nh.apps.googleusercontent.com (public). Off until the Cloud Run service has `GOOGLE_CLIENT_ID` (a public Web client ID from Google Cloud, no secret). `/api/p/status` hands it to the page, which then shows Google's button on the profile screens.
- server/google.js checks the ID token (Google's keys, our client ID, issuer, expiry). Keeps the Google account number and the verified email (`google`, `email` columns), plus `news` (ticked "Email me about tournaments and updates"). Only email players with news = true, and give them a way to stop.
- New Google account → pick a crew name → profile with no PIN. Signed-in PIN profiles can add Google from their profile screen. PIN sign-in on a Google-only profile says to use Google.
- Authorized JavaScript origins on the client ID must include https://lumenlabsatl.com, https://www.lumenlabsatl.com, https://grid-down-iota.vercel.app (and http://localhost:3000 for testing).
- Google blocks its sign-in inside some in-app browsers (Instagram, TikTok); name + PIN still works there.

## Sign-in wall (Nov 28)
- Online builds: nobody plays until they sign in (Google or name + PIN). `walled()` in main.js; play buttons are swapped for the sign-in card and `NEED_SIGNIN` actions are blocked.
- While /api/p/status is loading the card says "Connecting to the city…" (Cloud Run cold start). If the server keeps no profiles (S.pro false), there's no wall.
- Privacy page (lumenlabsatl.com/privacy, Lumen repo app/privacy/page.js) has a Grid Down section.

## Admin tools and Download button (Nov 29)
- Admin = a Google sign-in whose verified email is in `ADMIN_EMAILS` (comma-separated env var on Cloud Run; set to Ant's Lumen Labs Gmail). PIN-only profiles are never admin. The server checks on every admin call (`profiles.adminFor`); the `admin` flag kept in the browser only shows the button.
- Home → **Admin tools**: "Online now" (lobby + every room, who's host/away/on mic) and "All players" (search by name or email, games, rating, last seen). Buttons: Mute/Unmute, Kick, Block/Unblock, Close room. Kick, Block and Close take two taps.
- Mute: no chat (room or lobby) and no voice; they're told. Kick: out of their room or the lobby, connection closed, and they can't rejoin that room. Block: signed out everywhere, can't sign in until unblocked. Admins can't be muted or blocked. Flags are `muted`/`banned` columns on gd_profiles (added on start-up).
- Code: server/admin.js (API at /api/p/admin/live|players|act), hub.admin (live, kick, setMod, closeRoom), public/js/ui/admin.js (the screen). Tests in test-hub.js and test-profiles.js.
- Download the app: button under the home card. Greyed out "Coming soon" for everyone else. For the admin it installs the game as an app (manifest.webmanifest + sw.js, added to the page only for the admin), or shows Add to Home Screen steps (iPhone has no install prompt). sw.js is network-first, so new versions show right away. To open it to everyone later: make `appEarly()` in main.js return true.
- The Neon queries for mute/block/player list only run live; memory-store tests cover the logic.

## Auto end turn (Nov 29)
- After the roll the turn ends by itself (main.js "auto end turn"): 6 seconds when there's nothing to build, buy, play or trade with the supply; otherwise 25 seconds with no taps. Any tap restarts the 25. An open panel, a build being placed, a trade on the table or a move playing out holds it. The last 10 seconds show on End turn and in the status line. Menu → Auto end turn (on by default, saved as gd.autoend). Rules unchanged: roll first, then trade and build. The server's 2-minute turn timer is still the backstop.
- Ant considered "build first, the roll ends your turn"; parked for after launch.
- Link previews: index.html's og:image is the full Vercel address; export-static swaps in the --url one.

## Supporter badge and early app (Nov 29)
- Admin tools → All players → find them by email or crew name → **Make supporter** (or Remove supporter). Saved as a `supporter` column on gd_profiles (added on start-up). Admins can be supporters too.
- Supporters get a gold heart next to their name (home chip, profile, leaderboard, lobby, room seats, in-game names) and the Download button unlocked (`appEarly()` = admin or supporter). If they're online they're told right away (hub sends `perk`); otherwise on their next visit.
- Everyone else: Download is greyed out; a tap opens "Get the app first", which points to the Support page and asks them to use their sign-in email or put their crew name where Stripe asks.
- Under each "Support the game" button (home, end of game) one line says what giving gets you, or thanks once you're a supporter (`supportPerk`). Names that get cut short use `nameSup`, so the heart stays in view. Admin styles are `adm-gold`, not `sup` (that's the supply card style).
- Not automatic: someone gives on Stripe, Ant marks them by hand. Ant still needs to add a "Crew name" custom field and the after-payment link (?thanks=1) on the Stripe payment link.

## Lobby link and lobby guide (Nov 29)
- Lobby link = the game's address plus `?lobby=1` (live: https://www.lumenlabsatl.com/griddown/?lobby=1). Signed out, the sign-in card says "You're invited to the open lobby"; after signing in (any way) they go straight into the open lobby. Signed in, straight in. `lobby` comes off the address once used; a room link (`?room=`) wins over it.
- Share it from Home → **Share lobby link** (admin only) or the share button at the top of the open lobby (everyone). `shareInvite` puts the message in the share sheet's text; with no share sheet it copies message and link together.
- Every invite starts with `GIFT_LINE` ("Hey! Grid Down is a gift from Lumen Labs, free to play in open beta."). Lobby: `LOBBY_INVITE`; rooms: `roomInvite(code)`. index.html's og:description (the link preview) says it too.
- Lobby guide (public/js/ui/lobbyguide.js, run by `startLobbyGuide` in main.js): 6 cards, each lighting up the part it's about (who's here, Start a game, the games list, chat and mic, How to play). Opens by itself the first time someone enters the lobby (gd.lobbyguide; not for anyone who closed the old help box, gd.lobbyhelp); the **i** up top opens it again. The last card has How to play (the narrator reads the rules) and Walkthrough (back to the lobby after).
- Someone who came by lobby link isn't sent into the walkthrough or offered the tour on Home; the guide offers it.
- The narrator reads each card (recorded Nov 29, 828 characters, public/assets/audio/lobby). The narrator reads the card's own words, so to change one: edit LOBBY_STEPS, then `node scripts/eleven/generate.mjs --list --only lobby/` (cost, spends nothing), `node scripts/eleven/generate.mjs --only lobby/` (records only the changed lines) and `node scripts/eleven/import.mjs --only lobby/`. `LOBBY_VOICED = false` turns the voice off; test-audio checks the files are there while it's on.

## Profile setup, step by step (Nov 29)
- Making a profile walks through one step at a time (`setupHTML`/`setupNext` in main.js, state `S.acct = { mode: 'setup', via, step }`). Name + PIN: crew name → face → PIN. Google (a new Google account): crew name → face → "Want the news?". The last button, **Make my profile**, makes it. A taken name is caught on step 1 (`player(name)`).
- Then a **You're in** card takes the sign-in card's place (`welcomeCard`): Start the walkthrough / Skip it, show me the menu for someone new; Go to the open lobby if they came by lobby link; Join room X if they came by invite. A returning sign-in still just gets a toast.
- Start screen: Continue with Google, then "Use a name and PIN instead" (just "Make your profile" where Google is off), then "Already have a crew name and PIN? Sign in".

## Admin Stats and playtime (Nov 29)
- Admin tools opens on **Stats**: players (Google / name + PIN), new players today and this week, players today and this week with time played, total time played and the average, online games, emails and how many said yes to news, supporters, then a 14-day table (new, played, time, online games). Days run midnight to midnight, Atlanta time (`tz` in createProfiles).
- **Copy the news emails** copies only the players who said yes to news (paste into Bcc). **Download every player** saves a spreadsheet (CSV): crew name, email, sign-in, news yes/no, joined, last seen, minutes played, online games and wins, rating, all games with practice, supporter, blocked. Players tab rows show "Played … · joined …".
- Playtime: a signed-in page that's visible and in use POSTs /api/p/ping once a minute; each counted ping is a minute (the server counts one per profile per 50 s). No tap or key for 5 minutes (15 in a game) and it stops counting. The server adds the minutes up in memory and writes them every 10 minutes, before Stats or a download, and on SIGTERM (Cloud Run stopping the instance), so the free database isn't woken every minute. Kept in `gd_profiles.played` (seconds) and `gd_play_days (day, profile, secs)`, both made on start-up. Playtime starts counting from this release; nothing before it was tracked.
- Code: server/profiles.js (ping, flushPlay, adminStats, adminExport; store.play/stats/exportAll), server/admin.js (/api/p/admin/stats, /api/p/admin/export), public/js/ui/admin.js (statsTab). Tests in test-profiles.js. The Neon queries were checked against the live database on temp tables only.

## Admin Social, posting through Zernio (Nov 29)
- Admin tools → **Social** posts to the Lumen Labs accounts through Zernio (zernio.com, formerly Late). Zernio's free plan covers it: 2 connected accounts and unlimited posts. Linked in Zernio's lumen_labs_atl profile: Facebook (lumenlabsatl) and Instagram (lumenceo).
- Ant connects it once: make an API key at zernio.com/dashboard/api-keys and paste it into the Social tab. Never put the key in chat, in code or on a command line. The server checks the key with Zernio, then saves it sealed (AES-256-GCM, key derived from DATABASE_URL) in a new `gd_settings` table (k = `zernio`), made on start-up. The key is never sent back to the browser or logged; the tab shows only its last 4 characters. **Disconnect Zernio** deletes it. A server with a different DATABASE_URL can't open it and asks for the key again.
- Posting: tick the accounts, write the post (2,200 characters max, Instagram's limit), add the game link (lumenlabsatl.com/griddown?lobby=1) if you want, add one photo or video (it goes straight from the phone to Zernio's storage), then **Right now** or **Pick a time** (at least a few minutes ahead and within 6 months, sent in the phone's time zone). The post button takes two taps. Instagram needs a photo or video; photos are resized and padded on the phone to a shape Instagram takes. Each post carries an idempotency key, so a double tap or a retry can't post twice.
- The tab lists the latest posts with their status. A scheduled post can be cancelled and a failed one removed (two taps). One that already went out stays; delete it on the platform itself.
- Accounts whose sign-in has expired show greyed out with a "reconnect in Zernio" note, and nothing can post to them. On Nov 29 both had expired: Facebook since Aug 28 and Instagram since Oct 16. Ant must reconnect them in Zernio before the first post.
- Code: server/social.js (all Zernio calls, at /api/p/admin/social; GET = status, POST do = connect | forget | pick | presign | post | cancel), server/admin.js (route), server.js (wiring), public/js/ui/admin.js (`socialTab`), main.js (`zPost`, `zUpload`, `zPhoto`). Tests in scripts/test-social.js use a fake Zernio; nothing in the tests reaches the real one. The live account was checked read-only (profiles, accounts, posts). No real post has gone out through it yet.

## Night Shift mode (Nov 29)
- A social deduction mode on the normal board: `createGame(seats, { rules, mode: 'nightshift' })`. Rules in public/js/shared/nightshift.js; the engine calls it at a few points (createGame, act, END_TURN, actors, viewFor, produce). Playable in Practice and in online rooms.
- 4 to 6 crews. Looters: 1 (4 or 5 players) or 2 plus a Night Watch (6). Looters know each other. Days play as normal Grid Down plus **FEED** (put supplies in the City Generator; Power cells count 2). Each round ends in a night: `dusk` (everyone sends **NIGHT**: guard a crew or 'gen', patrol a crew, rest; Looters can also raid a crew or sabotage), the night resolves, `dawn` (**TALK**, optionally saying someone caught / went out / stayed home), then `vote` (**VOTE** a crew or null to skip; most votes, more than the skips, no tie, is cut off and their role shown).
- Night: a raid takes 2 random supplies unless a crew guards that camp (Looter guards don't count); the guards see who it was 1 time in 3. Sabotage knocks 4 off the Power meter unless the generator is guarded. Rest = +1 supply. Patrol = learn if they went out; the Night Watch learns where. Each crew's notes (`ns.notes`) are theirs alone.
- Win: crews when Power reaches the target (`targetFor`: 44 / 58 / 40 for 4 / 5 / 6) or every Looter is cut off; Looters when they equal the crews or night 8 ends with the city dark. `s.winner` is one crew on the winning side; `ns.won` is the side; `winners(s)` lists the side.
- Cut-off crews: their supplies go back to the bank, their camps stop producing, no turns, never asked to trade, can't act.
- CPUs play from their own view only (viewFor), so they can't see roles: crews guard, patrol, share what they saw at dawn and vote on suspicion; Looters raid, sabotage, lie and blend in. Bot balance (crews win): ~63% at 4, ~71% at 5, ~43% at 6. Real people will differ; tune after playtests.
- Tests: scripts/test-nightshift.js (every rule, hidden info on every screen, timeouts, junk moves, 120 bot games; `--stats` for balance by table). scripts/test-hub.js has a Night Shift room block.
- Rooms (server/hub.js): the host picks Classic or Night Shift in the lobby (`setMode`, host only, before the game; `room.mode` is in the room view and the open lobby list). Start refuses under 4 crews. Night phases run on one clock for everyone: dusk 40 s, dawn 60 s, vote 30 s (`phaseMs`), set once per night and phase; when it runs out, whoever hasn't moved rests / says nothing / skips. Rematch keeps the mode. Profiles: a Night Shift win counts for everyone on the winning side; ratings don't move.
- Screens: public/js/ui/nightshift.js (strip with role button, generator bar and night counter; night / dawn / vote / feed / role sheets; results; rules) wired into main.js. Practice has a Classic / Night Shift picker (at least 3 CPUs; no game length, since it's always 8 nights). The night sheet opens on its own at dusk, dawn and the vote. Banners: NIGHT n, DAWN, and who was cut off (their role shown); no turn banners while the night plays out. The 3D board goes dark (hemisphere and moon lights down, blue sky) with a warm flashlight sweeping the city at dusk; the 2D board uses a CSS filter (no hue shift, so crew colors stay readable). Pass & play never offers Night Shift (secrets on one phone).
- How it works (public/js/ui/howto.js): every new game (Classic or Night Shift, practice, pass & play or online) opens with a few pages of text, Skip on each; the opening roll waits until it closes. Not shown in the guided walkthrough or to watchers. Reopen from How to play. The action bar slims its plates when there are 5 buttons (Night Shift adds Feed).
- Dec 1 upgrade: the City Generator takes the middle zone (one fewer Dead Zone; NS.board in shared/nightshift.js; 3D model built in code in public/js/ui/generator3d.js; flat-map glow + power ring in boardView.js). Camps all next to it are in its light (inLight): raids there are seen more. Night cards (NIGHT_CARDS, hidden in view; start with 1, +1 per 5 Power fed, Looters +1 on a raid that takes something, hand 3) ride on the NIGHT move as card/cardAt. Night events (NIGHT_EVENTS) drawn each dusk. Nights and Power target are per table size (nightsFor/targetFor), tuned with bot games to crews 49-59%. At dusk you can tap a camp on the board (mode ns). Dawn markers on raided camps. Sound: public/js/ui/nsaudio.js (narrator lines in assets/audio/ns/, recorded by scripts/eleven/generate.mjs NS_LINES). First-time notes on the night/dawn/vote/feed panels (nsFirst in main.js) and Night Shift tips.
- Testing tip: a local copy of the page talks to the LIVE Cloud Run server (config.js GD_SERVER). Add `?localserver` to the URL to use the local server when testing rooms.

## New art (Dec 1, branch new-art)
- `python scripts/import-art.py [C:\Users\aarons\Downloads\Grid] --contact sheet.png` cuts the 19 sheets (gutters found automatically), writes the webps and `public/assets/manifest.json`. Which sheet is which is the `SHEETS` list at the top (matched by looking; the file names don't match the plan).
- `art.js` reads the manifest (`art()`, `artImg()`, `hasArt()`). Anything not in it keeps the old look; an image that fails to load removes itself.
- Wired: Night cards (tiles + the count badge), role cards, event cards (strip chip, night/dawn banners), generator states (Feed panel), splashes (Night Shift wins, night/dawn/vote panels, Teams win), team cards (Partner tab), mode tiles (mode picker), How it works pictures (Night Shift + Teams pages). Team emblems are wired but the art doesn't exist yet (no "signs-1" sheet), so the text tags show.
- Raiders art is wired since Dec 5 (see Raiders mode below): card-raid-*, card-role-boss, card-back-raider, ic-hideout, ic-roadblock, howto-raid-*, tile-raiders, splash-raiders-win. Still not wired: poster-raiders, the other new icons, sign-*, poster-*, share-<mode>.jpg.
- `node scripts/art-shots.mjs --out <dir>` (with `npm start` running) takes 375x812 shots of every wired spot.

## Phone and looks pass (Dec 4, branch mobile-visual-polish)
- **The city around the 3D board.** `buildSkyline()` in board3d.js: a blacked-out city past the ring road (one instanced mesh of blocks, low near the board and taller toward the fog so nothing hides a zone from the lowest camera angle), a few candle-lit windows, and a pool of moonlight on the ground. No shadows, so it costs almost nothing. On a phone held upright the camera looks down a little more steeply (`polarFor`), so the city fills more of the tall board area.
- **Embers.** public/js/ui/ambient.js draws slow embers and ash on one small canvas (about 30 frames a second, off for reduced motion and data saver, stops by itself when its screen goes away). `ambient(host)` is called on the home screen and in `enterGame`; `sparks()` puffs in the crew's color where a piece is built (`pieceScreen()` in main.js finds the spot on either board); `celebrate()` is the win.
- **Crew chips.** The CPU mark sits on the face (`.pface` / `.cpu-b`) instead of in the name row, so names fit with four crews across a phone. With four in a row the bonus marks (and Night Shift role tags) hang on the chip's top edge instead of pushing the counts off the side. The same rules cover a phone turned sideways.
- **Flat map.** Number tokens are ivory with dark numbers (the same as the 3D city's), zone colors are stronger, and the table has a moonlit pool and dark edges.
- **Short phones.** Under 700px tall the top bar, status line, dice, supply strip, hand and buttons each give a few pixels back to the board. The 3D tools lie along the bottom when the board area is tall (`watchBoardShape()` sets `.tall`).
- **Panels.** On a phone, any panel with an X can be pulled down by its top edge to close it (public/js/ui/sheetdrag.js; it taps the X, so every close rule still applies). Panels that need an answer don't move.
- **Headline font.** Android and Windows have no Avenir Next Condensed, so headings fell back to a plain or stretched font. Barlow Condensed 800/900 is bundled (public/assets/fonts/, SIL Open Font License, 44 KB) as `"GD Condensed"`, second in `--display`: iPhones and Macs keep Avenir and never download it. The GRID DOWN sign on the home screen always uses it, sized to fill a phone. server.js serves `.woff2`.
- **Home.** The first paint rises in (a redraw moments later carries on from where it was, `homeAt`), DOWN surges now and then, embers drift past the sign.
- The walkthrough's pictures (public/assets/tour/) still show the old tokens and chips. Retake them with `node scripts/tour-shots.js` on the PC, so the fonts match what players see.
- Everything is in the page (public/) except the one line in server.js; the Cloud Run server doesn't need a redeploy for it.


## Team emblem (Dec 5, branch team-emblem, on top of mobile-visual-polish)
- Team Sun's emblem is in: `public/assets/ui/emblem-sun.webp` (256px, cut to a circle on a transparent background from Ant's 1024px ElevenLabs PNG) and `emblem-sun` in `public/assets/manifest.json`. It shows on each Sun crew's tag on the crew chips and on Team Sun's score bar (20px there, was 18).
- A 512px copy is kept in `art/source/emblem-sun-512.webp` for bigger uses later.
- Team Tide's emblem (Ant's blue wave badge, same cut) is in too: `public/assets/ui/emblem-tide.webp`, `emblem-tide` in the manifest, 512px copy in `art/source/emblem-tide-512.webp`. Both teams now show emblems.

## Raiders mode (Dec 5, branch raiders-mode, on top of team-emblem)
- Every crew against a Raider gang run by the game, and still racing each other to the points. No design notes existed, so these calls were made here: the gang is CPU-run (the Boss), tearing down a hideout scores, roadblocks only stop spreading (and keep routes safe from Burn), the classic 7 and its Raiders token stay as they are, and Pass & play doesn't offer it.
- Rules: public/js/shared/raiders.js (state in `s.rd`; the engine calls RD.init/board/afterTurn/moves/extraPoints/view). The gang holds a hideout on every Dead Zone (the lair, can't be torn down). A zone with a hideout pays nobody. Every `RAID_EVERY` (5) crew turns the Boss draws a Raider card (Scrap Run, Toll, Burn, Gas Siphon, Ambush, Ammo Cache; the deck order is hidden in the view), and every 3rd raider turn the gang also grows. Moves: `TAKEDOWN {hex}` (Parts + Fuel, +1 Parts per Ammo Cache, +1 point) and `ROADBLOCK {hex}` (Parts + Water, 2 per crew). The gang takes the city at `maxFor(lairs, crews)` hideouts (7 on the base map, 8 on Metro, +1 at 2 crews): status over, winner null, `rd.won = 'raiders'`.
- CPUs (shared/bot.js `rdMove`) tear down when they can and roadblock threatened zones. `node scripts/test-raiders.js --stats 300`: every game finishes, median 21 rounds, the gang wins about 31% (more at small tables, less on Metro).
- Screens: public/js/ui/raiders.js. Strip under the status line (the Boss, hideouts n/max, next raid, Ammo Cache, your roadblocks; tap the Boss for the gang panel). Tear down and Roadblock are two extra rows in Build, then tap a glowing zone. Hideout shacks and roadblocks on both boards (boardView.js, `syncGang` in board3d.js). Raider cards flip up in the middle of the board with a RAIDER TURN banner. Results use splash-raiders-win when the gang wins. How it works pages with howto-raid-1..3, rules section, coach tips.
- Server: hub.js accepts `mode: 'raiders'` for rooms; profiles.js counts a crew win like Classic (Elo moves) and a gang win as nobody's. Online Raiders rooms need the Cloud Run server redeployed; Practice works without it.

