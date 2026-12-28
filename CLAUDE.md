# NZ golf caddie

Phone web app (PWA) that recommends a golf club by simulating ball flight. The full brief is `docs/BRIEF.md`, the owner's own words, so don't edit it. The plan is `docs/PLAN.md`. Choices are logged in `DECISIONS.md`.

**Status: Phases 0 to 2 are built and tested in a browser, never on a real phone, in Safari, on Windows or with a real LINZ key. On 28 December 2026 the owner said yes to publishing each stage once all its tests pass, and to building Phases 3 to 6 straight on. Later phases go on branches `phase-3`, `phase-4` and so on. `main` publishes to the owner's phone, which holds the only copy of their bag, so merge a stage only when it is finished and everything passes.**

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
- `src/geo`: `geo.ts` (local metre frame, polygons), `nztm.ts` (EPSG:2193), `clip.ts`. Pure
- `src/course`: pure, apart from the downloads in `shipped.ts` and the key check in `linz.ts`
  - The files: `types.ts` (pack format), `terrain.ts` (heights), `photo.ts` (photo file), `unzip.ts`, `provider.ts` (where courses come from), `shipped.ts` (the ones published with the app), `linz.ts` (the player's own LINZ key)
  - The player's changes: `mine.ts` (scorecards, changes and the `Course` every screen reads), `edits.ts` (`buildCourse` puts changes on top of a pack), `link.ts` (which features go with which hole, shared with the build), `update.ts` (questions when the map has moved on), `check.ts` (checks on records from files), `share.ts` (GeoJSON), `draw.ts` (outlines, undo steps)
  - What screens show: `scorecard.ts` (par, stroke index and length to show, card warnings), `cardTyping.ts`, `completeness.ts` (score and gaps), `search.ts`, `measure.ts` (distances, climbs, map views), `slope.ts` (green slopes), `fix.ts` (steadies raw GPS)
- `src/worker`: `caddie.worker.ts`, asked through `useAsk` in `client.ts`. `terrain.ts` and its worker unpack heights
- `src/store`: `db.ts` (Dexie), `backup.ts` (backup file checks and merging), `downloads.ts` (getting courses, the queue), `courses.ts` (`useCourse`, `loadTerrain`, `loadPhoto`, `useLinz`, saving changes and cards)
  - Rounds: `rounds.ts` (`record` is the only way to add to a round), `held.ts` (each tap is in localStorage until the database has it, so a killed app or a full phone loses nothing), `competition.ts` (`useCompetition`)
- `src/round/check.ts` checks rounds from files, and `competition.ts` says what competition mode takes away
- `src/round/setup.ts` turns a few choices into a `Round`, `weather.ts` reads a forecast, `headline.ts` puts a round in a few words. `src/store/weather.ts` keeps one forecast a course: `useWeather` fetches it again when it is over half an hour old and there is a signal
- Practice rounds: `src/round/simulate.ts` (where a shot finishes, putts), `practice.ts` (where the ball is now, worked out from the round's events) and `src/ui/play/Practice.tsx`. All chance comes from the shot's id, so nothing extra is saved and a reload or an undo gives the same ball. `useGps(on, round.practice)` reads the pretend position. Without the second argument a screen always gets the real one
- The hole being played, in `src/ui/play`: `RoundScreen` (where the player is, what to aim at, marking, moving on), `RoundSheets` (everything that slides up), `RoundMap` (loaded by itself, so the club never waits for the map library), `Clock` (pace and sunset), `kept.ts` (what is set for the next shot, kept over a reload), `say.ts` (words), `wakelock.ts`. Its pure part is `src/round/aim.ts`. The figures and buttons it shares with the course map are in `src/ui/courses/board.tsx`, which must not import the map
- `src/ui/play`: `HomeScreen` (the list), `NewRound` with `PickCourse`, `PlayerSheet`, `Checks` (before the start) and `draft.ts` (choices kept until it starts). `App.tsx` opens on a real round touched in the last 12 hours
- `src/ui`: screens. `App.tsx` picks one from the address after `#`, and `route.ts` moves between them. `layout.tsx`, `controls.tsx`, `styles.css`, `toast.tsx`, `announce.tsx` and `units.ts` are shared. `gps.ts` is the one GPS watch for the whole app. `phone.ts` holds the install, GPS and storage checks. From 700 px wide (`WIDE` in `layout.tsx`) two screens show side by side in `Panes`
- `src/ui/settings`: Courses on this phone, Aerial photos, credits
- `src/ui/courses`: one file per screen, picked by `CoursesArea.tsx` from `#courses/<course>/<map, cards or edit>/<hole or card>`. Build links with `coursePath`. `CoursesScreen` is the list. `place.ts` keeps the scroll place
- `src/ui/courses/edit`: the course editor. `Editor.tsx` (state and taps), `EditMap.tsx` (cross and drawing), `tools.ts` (what each tool saves, pure), `visit.ts` (save, undo, reload), `about.ts` (words), and the panels
- `src/ui/map`: `CourseMap.tsx` (children get the map from `useMap`), `drawn.ts` (colours and layers), `overlays.tsx` (`Shapes`, `Pin`), `HoleDetails`, `WhereAmI`, `GreenSlopes`, `GreenCloseUp`, `slopeLook.tsx`, `maplibre.ts` (the only file that imports the map library). Loaded only when a map opens
- `scripts`: one file per command. `scripts/lib`: `overpass.ts`, `nz.ts` (the queries), `osm.ts` (parsing), `facilities.ts` (find courses, own features), `features.ts` (tag to kind), `holes.ts`, `lidar.ts` (LINZ COG reads), `pack.ts` (build and write one pack), `version.ts`, `photos.ts` (cut tiles), `photo-sets.ts` (choose photos), `photo-files.ts` (are they all there), `report.ts`, `preview.ts`, `args.ts` (flags)
- `tests`: Vitest. `e2e`: Playwright. `server.ts` builds into `e2e/.dist` and serves it from a folder, as GitHub Pages does. Steps to reuse are in `golfer.ts`, `course-steps.ts`, `on-course.ts` (puts a course on the phone), `drawing.ts` (the editor) and `gps/stand.ts`. `full-round.spec.ts` plays whole rounds: `gps/outing.ts` is a phone whose GPS and clock walk the course, and `golf-round.ts` the golfer who reads the screen and taps. `update.spec.ts` updates from the version that is live now to this one and checks nothing is lost. `live.ts` builds that live version into `.live`, which isn't in git
- `data/courses`: built packs. `data/photos` and `data/cache` aren't in git. `e2e/photos` holds two real photos, Wānaka and Queenstown, for the browser tests
- `reports/photo-check.md`: each course's map compared with its photo

## Rules

- Never invent course data. Missing is `{ value: null, source: 'none' }` and is shown as missing. Ambiguous links go in `ambiguous`, they are not resolved silently.
- Estimates are marked in the data (`estimate: true`, or `source: 'estimate'` in packs) and must look like estimates in the UI.
- Never change a distance the player has confirmed, or a change they made to a course. If new map data disagrees, ask.
- The player's work is only on their phone. For a new table add a new `version()` in `db.ts`, never change an old one. Then add it to `makeBackup`, `loadBackup` and the checks in `backup.ts`, and raise `BACKUP_VERSION`. Old backups must still load.
- The caddie never makes up an answer. Out of range, too high and no clubs each have their own reply.
- A round is its events. They are only ever added, never changed. An undo is one more event.
- While a competition round is under way, `getCourse` leaves out heights, `loadTerrain` gives none and `openRound` drops old advice. A screen that shows a height, a club, a line or a lie must also ask `useCompetition()`. `e2e/competition.spec.ts` walks every address in the app, so add new ones to its list.
- The flight tests come from the brief. Don't loosen one without telling the user.
- "None mapped" is not "none there". Say "bunkers not mapped", never "no bunkers".
- Player height comes from the DEM, never from GPS. Climbs and slopes need the laser survey (`lidar-1m`), never the 8 m model.
- Never bring up the phone's location question by itself. Wait for a tap.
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
- Browser tests fail on any console error or warning, missing file or request to another computer. Tests with a map have to allow the "GPU stall due to ReadPixels" warning through `watch.expected`.
- Chromium keeps the time a fake position was set, and the app ignores one older than ten seconds. Use `standAt` in `e2e/gps/stand.ts`.
- `layers()` in `drawn.ts` must return the same layers in the same order for every look and theme, because the map changes only what differs.
- Open-Meteo's gusts and rain are for the hour just gone. `parseWeather` moves them to the hour they fall in.
- A browser test that opens a round, or sets one up, asks for a forecast. Call `forecast(context, watch)` from `e2e/forecast.ts` first, or it fails for asking another computer. `e2e/sizes.ts` has every screen size and the layout checks.
- One sheet can open another. The first one's `onClose` comes a moment later, so it may only close itself: see `shut` in `RoundSheets.tsx`.
- A fresh copy of the project has no photos. Fetch them from `course-photos` (see the README). Making them again can change every version, and then every phone is offered an update.
- PowerShell drops the bare `--`, so npm keeps the flags for itself. Read `process.env.npm_config_<flag>` as well as `process.argv`.
- Closing the score sheet or marking a shot doesn't tell the hole follower which hole they are on. Only a hole picked by hand, or "No", does (`touched` in `detect.ts`). Taking either as proof put shots on the wrong hole for anyone who closes that sheet with the cross.
- Every event keeps its time in `at`. A penalty's place goes in as `at` too, and `record` moves it to `place`.
- One OSM hole line can be two holes (`ref=3;12`). It becomes two `Hole` records, ids `osm:w1#3` and `osm:w1#12`. `mapLine` gives what they share.
- Par and stroke index are often tagged per tee and gender (`par:women:red`). Use `holeInfo` in `scorecard.ts`, which sorts that out. Wānaka is like this.
- Overpass reports timeouts inside a 200 response, in `remark`.
- Behind a proxy, Node needs `NODE_USE_ENV_PROXY=1`.
