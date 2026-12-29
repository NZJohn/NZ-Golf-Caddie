# NZ golf caddie

Phone web app (PWA) that recommends a golf club by simulating ball flight. The full brief is `docs/BRIEF.md`, the owner's own words, so don't edit it. The plan is `docs/PLAN.md`. Choices are logged in `DECISIONS.md`. `docs/DONE.md` goes through the brief line by line, for the owner to rely on: say there what is done, what isn't and what no test can show, and change its line when that changes.

**Status: Phases 0 to 5 are built and tested in a browser, never on a real phone or a real course, in Safari, on Windows or with a real LINZ key. Phases 2, 3 and 4 were published on 29 December 2026 NZ time. Phase 5, stats and learning, is built on `phase-5`. Phase 6 follows on `phase-6`. On 28 December 2026 the owner said yes to building them straight on, and to publishing each stage once all its tests pass. `main` publishes to the owner's phone, which holds the only copy of their bag and rounds, so merge a stage only when it is finished and everything passes. What is live is the last commit on `main` that passed everything.**

## Commands

- `npm run dev`: the app at http://localhost:5173
- `npm run typecheck`, `npm test`, `npm run e2e`: run all three before calling anything finished
- `npm run build`: typecheck, then build into `dist`. `npm run preview` serves it
- `npm run check-packs`: validates every built pack, and every photo if `data/photos` is there. Run after rebuilding. `-- --photo-files` checks only that the photos the app will ask for are there
- `npm run audit [-- --refresh]`: national audit into `reports/`
- `npm run build-course -- <id or name> [--refresh]`: one pack into `data/courses`, report and map into `reports/courses`. Leaves the app's list alone
- `npm run build-region -- south-island [--refresh]`: every course in a region, plus `data/courses/index.json` (the app's list) and `reports/south-island.md`
- `npm run build-photos [-- <id> | --refresh]`: aerial photos into `data/photos`, sizes and versions into `data/courses/photos.json`, sources into `scripts/photo-sets.json`
- `npm run publish-photos [-- --dry-run]`: replaces the branch `course-photos` with what is in `data/photos`

## GitHub

- A push to `main` runs `deploy.yml`: typecheck, unit tests, photos from `course-photos`, browser tests, then GitHub Pages at https://nzjohn.github.io/NZ-Golf-Caddie/. Nothing is published if a check fails. New photos have to be published first.
- A push to `phase-*` or `p2-*` to `p6-*` runs `check.yml`, which never publishes. It runs the browser tests only, so run the other checks yourself.
- To run some browser tests on a work branch, list the files in `e2e/focus.txt`, one to a line. Delete it before merging.
- `shot(page, name)` from `e2e/shots.ts` keeps a screenshot. On GitHub they end up in the log as base64.

## Layout

- `src/flight`: `physics.ts` (the simulation), `clubs.ts` (tour averages, launch and spin, speed for a carry), `roll.ts`. Pure
- `src/bag`: `model.ts` (clubs, bags, settings, the club list), `estimate.ts` (missing distances, part swings, scatter). Pure
- `src/caddie`: `calibrate.ts` (tune a club to the player's carry), `calculator.ts` (recommendation, plays-like), `shot.ts` (the same over a course's real ground, and the competition gate), `lies.ts` (what a lie does, which clubs suit it, guessing it from the map), `hazards.ts` (bunkers and water ahead, to reach and to carry), `wind.ts`, `words.ts` (the sentences shown). Pure
  - The smart caddie: `caddie.ts` (`chooseShot`: every club and line, a few hundred times each), on `scene.ts` (the hole as a grid: what is where, heights, trees, and `known`, which says what isn't mapped), `spread.ts` (scatter), `strokes.ts` (strokes to finish from each place), `trees.ts` (does it clear), `ways.ts` (over, round, under or out), `stance.ts` (the slope underfoot), `plan.ts` (the whole hole), `tee.ts` (what is ahead off a tee), `side.ts` (the view from the side), `joined.ts`
  - Around the green: `short.ts` (chip, pitch, bump and run, sand), on `greenside.ts` (the ground there, and how a ball rolls on it)
- `src/geo`: `geo.ts` (local metre frame, polygons), `nztm.ts` (EPSG:2193), `clip.ts`. Pure
- `src/course`: pure, apart from the downloads in `shipped.ts` and the key check in `linz.ts`
  - The files: `types.ts` (pack format), `terrain.ts` (heights), `photo.ts` (photo file), `unzip.ts`, `provider.ts` (where courses come from), `shipped.ts` (the ones published with the app), `linz.ts` (the player's own LINZ key)
  - The player's changes: `mine.ts` (scorecards, changes and the `Course` every screen reads), `edits.ts` (`buildCourse` puts changes on top of a pack), `link.ts` (which features go with which hole, shared with the build), `update.ts` (questions when the map has moved on), `check.ts` (checks on records from files), `share.ts` (GeoJSON), `draw.ts` (outlines, undo steps)
  - What screens show: `scorecard.ts` (par, stroke index and length to show, card warnings), `cardTyping.ts`, `completeness.ts` (score and gaps), `search.ts`, `measure.ts` (distances, climbs, map views), `slope.ts` (green slopes), `fix.ts` (steadies raw GPS)
- `src/worker`: `caddie.worker.ts`, asked through `useAsk` in `client.ts`, which runs it twice: one worker for the plain club, and one for the smart caddie, so that the first never waits for the second. The second keeps the hole's scene, and a new one is told it again. `terrain.ts` and its worker unpack heights
- How the two answers join on the screen: `src/ui/play/smart.ts` (`useScene`, `useSmart`), `src/caddie/joined.ts` (how long a smart answer stays up while they walk, and its club in the plain answer), `Advice.tsx` (the board, with `ShortGame` in place of the club near a green), `WhySheet.tsx` and `SideView.tsx` (behind it), `HolePlan.tsx` and `PlanOnMap.tsx` (the plan), and `Shown`, which is what `RoundScreen` marks and draws. The plain club always comes first, and stays if the smart one has nothing to say
- `src/store`: `db.ts` (Dexie), `backup.ts` (backup file checks and merging), `downloads.ts` (getting courses, the queue), `courses.ts` (`useCourse`, `loadTerrain`, `loadPhoto`, `useLinz`, saving changes and cards)
  - Rounds: `rounds.ts` (`record` is the only way to add to a round, `openRound` and `useRound` read one), `held.ts` (each tap is in localStorage until the database has it), `competition.ts` (`useCompetition`), `weather.ts` (one forecast a course, `useWeather`)
- Statistics: `src/stats`, pure. Read the comments in `types.ts` first
  - `facts.ts` turns one finished round into `RoundFacts`: every hole and shot worked out. Raise `FACTS_VERSION` when the same events would give something else, so that phones make them again
  - What is said of them: `summary.ts` (the usual numbers, over time, and whether one has really changed), `records.ts`, `lost.ts` with `cost.ts` and `practise.ts` (where shots are lost, and what to practise), `first.ts` (the one thing said first), `csv.ts`. The words are in `statWords.ts`, `lostWords.ts` and `learnWords.ts`. After changing `lost.ts` or `cost.ts`, run `scripts/lost-check.ts`
  - `src/store/stats.ts` (`useFacts`, `loadFacts`) has them made in `stats.worker.ts` by `makeFacts.ts` and keeps them in the table `roundFacts`, which is in no backup. `past.ts` gives a hole's past to the plan card
  - The screens are in `src/ui/stats`, under `#play/stats`. `StatsArea.tsx` leaves out Ambrose rounds and holds which rounds were picked. `charts.tsx` draws by hand
- Learning from shots: `src/stats/learn.ts` (each club's middle, scatter, miss and lies, and when to suggest a change), on `level.ts` (a shot worked back to a calm day on level ground with the flight engine) and `middle.ts` (which shots were good ones). Pure. `src/store/learned.ts` runs it in `learn.worker.ts`, which reads the facts itself (`learnFrom.ts`), when a round, a range session or the bag has changed, never with a round on the screen, and keeps the last answer in localStorage. `withScatter` lends each club its own scatter for the caddie, which must never be saved with the club. `src/ui/bag` shows it. After changing any of this, run `npx tsx scripts/learn-check.ts right 0 10` and `wrong 0 5 40`, and look for the word FALSE
- `src/round`: a round of golf, pure. Read the comments in `types.ts` first
  - What happened: `replay.ts` (events to `RoundState`, and undo), `holes.ts` (which holes, the shots on each, adding them up), `check.ts` (rounds from files), `competition.ts` (what a competition takes away, and the stamp)
  - Scores: `scoring.ts`, `handicap.ts`, `marks.ts` (a first guess at a score from marked shots), `scoreWords.ts`, `headline.ts`
  - On the course: `detect.ts` (which hole they are on, which only makes offers), `aim.ts` (the flag and the target), `pace.ts`, `sun.ts`, `weather.ts` (reads a forecast), `setup.ts` (choices to a `Round`)
  - Practice: `simulate.ts` (where a shot finishes, putts) and `practice.ts` (where the ball is now). All chance comes from the shot's id, so nothing extra is saved and a reload gives the same ball
- `src/ui/play`: everything under `#play`, picked by `PlayArea.tsx`
  - Before: `HomeScreen` (the list), `NewRound` with `PickCourse`, `PlayerSheet`, `Checks` and `draft.ts` (choices kept until it starts)
  - The hole being played: `RoundScreen` (where the player is, marking, moving on), `Advice` and `ShotSheet` (the club, and what can change it), `RoundSheets` (everything else that slides up), `RoundMap` (loaded by itself, so the club never waits for the map library), `Practice`, `Clock`, `kept.ts` (what is set for the next shot, kept over a reload), `say.ts`, `wakelock.ts`. The figures and buttons it shares with the course map are in `src/ui/courses/board.tsx`, which must not import the map
  - `explain`: the ? button, then a tap on anything to see what it means. `things.ts` has where each thing is and its words, made only from what the screen says at that moment, with `messages.ts` for the line above the big button and `ground.ts` for what the map draws. `Layer.tsx` lies over the screen and takes every tap. Anything new on the round screen needs a line in `things.ts`, or `e2e/explain.spec.ts` fails
  - Scores: `ScoreEntry`, `CardScreen` with `RoundCard`, `ChangeRound` with `change.ts` (players and format part way), `SummaryScreen` with `ShotMap` and `BackupPrompt`. `Competition` has the locked screen and the stamp
- `src/ui`: screens. `App.tsx` picks one from the address after `#`, and `route.ts` moves between them. `layout.tsx`, `controls.tsx`, `styles.css`, `toast.tsx`, `announce.tsx`, `bounce.ts` (ignores double taps) and `units.ts` are shared. `gps.ts` is the one GPS watch for the whole app. `phone.ts` holds the install, GPS and storage checks, and `saveFile.ts` gives the player a backup or a round as a file. From 700 px wide (`WIDE` in `layout.tsx`) two screens show side by side in `Panes`
- `src/ui/share`: everything that can leave the phone after a round, in one "Share or save" sheet (`ShareSheet.tsx`), on the summary and in Your game. The picture of the card is made in three steps: `card.ts` (what is on it, in words and numbers), `layout.ts` (where each thing goes, given a way to measure words) and `paint.ts` (draws it on a canvas). The first two are pure, so `tests/cardPicture.test.ts` checks every format for words that overlap or run off. Nothing is sent by the app: the phone's own share sheet asks who gets it. `fileName.ts` names every file the app gives
- Battery: the GPS can rest between shots, but only while the round saves battery (`useSaving` in `src/ui/battery.ts`: turned on in Settings, or by itself at 30% where the browser gives the level). `src/round/rest.ts` says when nobody could notice and for how long, `gps.ts` does it, and `src/ui/play/calm.ts` says how far they walk before the board, the map and the smart caddie follow. `src/round/battery.ts` adds up what a round used. After changing any of it, read the figures `tests/rest.test.ts` prints with `--disable-console-intercept`: `tests/phoneGps.ts` walks six real courses with the app's own GPS code, with rests and without
- When the app won't open: `src/rescue.ts` is written into `index.html` by `vite.config.ts` and uses nothing of the app's. It gives a backup file, or starts clean with a new database and leaves the old one (`src/store/aside.ts` brings it back). A new table goes in its list too. `src/store/keep.ts` asks the phone to keep the storage
- Range mode, `#bag/range`: `src/range` is the pure part (`session.ts`: what each tap does and how two copies join; `numbers.ts`: the middle, the scatter and what they mean for the bag; `onCourse` takes a range distance to the player's own ball and the bag's air; `words.ts`; `check.ts`). `src/store/ranges.ts` saves it, and `heldRange.ts` holds each tap until the database has it, as `held.ts` does for rounds. The screens are in `src/ui/range`
- `src/ui/welcome`: the first run and Help. `Welcome.tsx` (the first screen, only on a phone with nothing in it), then `QuickSetup`, then `WelcomeArea.tsx` under `#welcome`. `progress.ts` keeps how far they got in localStorage. It is written only by a tap on that first screen, so nobody who already had the app has it, and everything here, the hints on the round screen included (`hints.ts`), shows only to someone who does. `install.ts` has the home screen steps for each browser, and `answers.ts` every answer in Help
- `src/ui/settings`: Caddie (how much risk, lay-ups, the strokes table), Courses on this phone, Aerial photos, Lies, credits
- `src/ui/courses`: one file per screen, picked by `CoursesArea.tsx` from `#courses/<course>/<map, cards or edit>/<hole or card>`. Build links with `coursePath`. `CoursesScreen` is the list. `place.ts` keeps the scroll place
- `src/ui/courses/edit`: the course editor. `Editor.tsx` (state and taps), `EditMap.tsx` (cross and drawing), `tools.ts` (what each tool saves, pure), `visit.ts` (save, undo, reload), `about.ts` (words), and the panels
- `src/ui/map`: `CourseMap.tsx` (children get the map from `useMap`), `drawn.ts` (colours and layers), `overlays.tsx` (`Shapes`, `Pin`), `HoleDetails`, `WhereAmI`, `GreenSlopes`, `GreenCloseUp`, `slopeLook.tsx`, `maplibre.ts` (the only file that imports the map library). Loaded only when a map opens
- `scripts`: one file per command. `caddie-check.ts` (`npx tsx scripts/caddie-check.ts`) writes what the caddie says on 42 real shots into `docs/caddie-check.md`. Run it after changing how shots are judged, and read what changed. `scripts/lib`: `overpass.ts`, `nz.ts` (the queries), `osm.ts` (parsing), `facilities.ts` (find courses, own features), `features.ts` (tag to kind), `holes.ts`, `lidar.ts` (LINZ COG reads), `pack.ts` (build and write one pack), `version.ts`, `photos.ts` (cut tiles), `photo-sets.ts` (choose photos), `photo-files.ts` (are they all there), `report.ts`, `preview.ts`, `args.ts` (flags)
- `tests`: Vitest. `e2e`: Playwright. `server.ts` builds into `e2e/.dist` and serves it from a folder, as GitHub Pages does. Steps to reuse are in `golfer.ts`, `course-steps.ts`, `on-course.ts` (puts a course on the phone), `drawing.ts` (the editor), `play-steps.ts` (puts rounds on the phone), `season.ts` (whole seasons of finished rounds on the phone), `range-steps.ts`, `forecast.ts`, `sizes.ts` (every screen size and the layout checks) and `gps/stand.ts`. `full-round.spec.ts` plays whole rounds: `gps/outing.ts` is a phone whose GPS and clock walk the course, and `golf-round.ts` the golfer who reads the screen and taps. In `tests`, `walk.ts` walks real courses for the hole detection, and `madeRounds.ts` makes seasons of rounds with a known truth inside, such as a 7-iron that really goes 127. `update.spec.ts` updates from the version that is live now to this one and checks nothing is lost. `live.ts` builds that live version into `.live`, which isn't in git
- `data/courses`: built packs. `data/photos` and `data/cache` aren't in git. `e2e/photos` holds two real photos, Wānaka and Queenstown, for the browser tests
- `reports/photo-check.md`: each course's map compared with its photo

## Rules

- Never invent course data. Missing is `{ value: null, source: 'none' }` and is shown as missing. Ambiguous links go in `ambiguous`, they are not resolved silently.
- Estimates are marked in the data (`estimate: true`, or `source: 'estimate'` in packs) and must look like estimates in the UI.
- Never change a distance the player has confirmed, or a change they made to a course. If new map data disagrees, ask.
- The player's work is only on their phone. For a new table add a new `version()` in `db.ts`, never change an old one. Then add it to `makeBackup`, `loadBackup` and the checks in `backup.ts`, and raise `BACKUP_VERSION`. Old backups must still load.
- An iPhone opens its share sheet only straight after a tap, so make what takes time, like a picture, before the tap.
- The caddie never makes up an answer. Out of range, too high and no clubs each have their own reply.
- A round is its events. They are only ever added, with `record`, and never changed. An undo is one more event.
- A new kind of event, or a new field on a shot, needs its check in `src/round/check.ts`, or backups with one in them are turned down. Raise `BACKUP_VERSION` too, so an older app says to update and not that the file is damaged. Older rounds won't have the field.
- Competition mode works where values are made, not in the screens: `shot.ts` gives the distance and nothing else, `getCourse` leaves out heights, `loadTerrain` gives none and `openRound` drops old advice. Any unfinished competition round locks the whole app. A screen that shows a height, a club, a line or a lie must also ask `useCompetition()`. `e2e/competition.spec.ts` walks every address in the app, so add new ones to its list.
- The flight tests come from the brief. Don't loosen one without telling the user.
- "None mapped" is not "none there". Say "bunkers not mapped", never "no bunkers".
- Player height comes from the DEM, never from GPS. Climbs and slopes need the laser survey (`lidar-1m`), never the 8 m model.
- Never bring up the phone's location question by itself. Wait for a tap. The one exception is a round where the GPS has already worked.
- `useGps(on, round.practice)`: only a practice round reads the pretend position. Without the second argument a screen always gets the real one.
- Nothing is claimed about someone's game from too few shots. Say how many more it takes. "7 of 14", never "50%" of a few. A wrong lesson is worse than none.
- Nothing the app works out changes the bag without a yes.
- A club's shape is in the player's own words, so a left-hander's draw goes left to right. Use `pattern.shape` or `curveOf`, never `club.shape`, to work out where a ball goes. A miss is always as they look at the target.
- When a screen changes, read its answer in `src/ui/welcome/answers.ts` again. Those words mustn't have a height, a club or a line in them, because Help stays open in a competition.
- Everything is metres inside and is converted only for display (`units.ts`). Wind speed is km/h.
- Wind direction is where it comes from. `windFromDeg` is clockwise from the target line: 0 is a headwind.
- Coordinates are `[lng, lat]`. Rasters are EPSG:2193, heights NZVD2016.
- `src/` has no Node imports. TypeScript is strict with `noUncheckedIndexedAccess`.
- A screen where the player types keeps its own copy. A live update from the database must not replace what they are typing (see `CardEditor.tsx`).
- Commands must work in Windows PowerShell. No bash scripts.
- The repository is public. No keys, emails or personal details in files, request headers or URLs.
- One Overpass request at a time, always cached. At most 8 requests at once to LINZ's photo storage.
- Words on screen and in documents are plain, short New Zealand English. Don't say something was tested unless it was.

## Scope

The user wants every South Island course covered. Rebuild the region after changing the pack format or the hole logic. The hole logic in `link.ts` also runs on the phone, so a change to it needs the packs rebuilt in the same release.

## Traps

- The build uses `base: './'` so it runs from any folder. Don't write addresses that start with `/`.
- Browsers block GPS, install, offline use and `crypto.randomUUID` on plain http, so the app can't be tested on a phone from the dev server's network address. Use the published site.
- Vite allows one build per project folder at a time.
- The iPhone Duo folds down the middle of its open sideways screen (951 px wide). Keep anything tappable off the centre line, and keep a screen's place in the tree when the width changes, or folding loses what was typed.
- The Playwright iPhone project is Chromium at iPhone size, not Safari.
- An average over a round is for 18 holes, so a round of nine is doubled. Say a single round with `sayRound`, which gives what was on the card.
- Browser tests fail on any console error or warning, missing file or request to another computer. Tests with a map have to allow the "GPU stall due to ReadPixels" warning through `watch.expected`.
- Chromium keeps the time a fake position was set, and the app ignores one older than ten seconds. Use `standAt` in `e2e/gps/stand.ts`.
- `layers()` in `drawn.ts` must return the same layers in the same order for every look and theme, because the map changes only what differs.
- Open-Meteo's gusts and rain are for the hour just gone. `parseWeather` moves them to the hour they fall in.
- A browser test that opens a round, or sets one up, asks for a forecast. Call `forecast(context, watch)` from `e2e/forecast.ts` first, or it fails for asking another computer.
- `useGps` gives only the positions worth drawing. Anything that adds up where the player has been listens to `onPosition`, or it misses some.
- Until the phone has answered, `useCompetition()` says true, to be safe. `useCompetitionKnown()` says whether it has.
- A browser remembers a file that failed to load and won't ask again, so a map that never arrived needs the app opened again (`missing` in `RoundScreen.tsx`).
- Chromium's warning that a preload is "not used because it is a cross-world service worker resource mismatch" comes from Playwright looking at the page while it loads. `golfer.ts` leaves it out, and nothing else.
- A test with a time limit fails by chance on GitHub's machines unless it takes the quickest of a few tries, or counts something instead. `e2e/speed.spec.ts` measures at length when it is named in `e2e/focus.txt`, and briefly otherwise.
- Slowing the browser down in a test doesn't slow its workers, unless it calls `slowPhone` from `e2e/slow-phone.ts`. The speed tests for the club and the smart caddie multiply by six instead.
- A worker's first answers are slow because the browser is still tuning the code, and it starts again if the functions or the kind of object change. So the hot part of `caddie.ts` stands outside `range` and takes a `Here`, and `ON` is written out. `node --trace-deopt` shows what is thrown away.
- Tests tap faster than people. A second tap on one spot within half a second is a bounce to the app, so wait 600 ms where the last button was in the same place.
- What changes when the smart answer arrives goes under the lies on the board. Anything above them that moves puts them out from under a thumb.
- Every style file ends up on every screen, so a class with an everyday name reaches further than its own screen. `.two` in `round.css` put the double marks on the scorecard out of shape, and `.tool` in `map.css` made two keys at the range half as wide. Write `.sheet .two`, or give it a name of its own.
- Something sticky with a solid background, inside the board, left a strip of the map undrawn in Chromium. Give it a background that is partly clear, as `.advice-lies` has.
- How far a practice ball goes is up to chance, so the words about it can be one line or four. `clear-view.spec.ts` puts the longest ones in, at every size, to check that they cover nothing.
- A test that wants the smart club has to wait for `button.advice-chance`. Before that the plain one is up. `e2e/made-up.ts` makes the smart caddie slow, silent or broken.
- One sheet can open another. The first one's `onClose` comes a moment later, so it may only close itself: see `shut` in `RoundSheets.tsx`.
- A fresh copy of the project has no photos. Fetch them from `course-photos` (see the README). Making them again can change every version, and then every phone is offered an update.
- PowerShell drops the bare `--`, so npm keeps the flags for itself. Read `process.env.npm_config_<flag>` as well as `process.argv`.
- Closing the score sheet or marking a shot doesn't tell the hole follower which hole they are on. Only a hole picked by hand, or "No", does (`touched` in `detect.ts`). Taking either as proof put shots on the wrong hole for anyone who closes that sheet with the cross.
- Every event keeps its time in `at`. A penalty's place goes in as `at` too, and `record` moves it to `place`.
- One OSM hole line can be two holes (`ref=3;12`). It becomes two `Hole` records, ids `osm:w1#3` and `osm:w1#12`. `mapLine` gives what they share.
- Par and stroke index are often tagged per tee and gender (`par:women:red`). Use `holeInfo` in `scorecard.ts`, which sorts that out. Wānaka is like this.
- Overpass reports timeouts inside a 200 response, in `remark`.
- Behind a proxy, Node needs `NODE_USE_ENV_PROXY=1`.
