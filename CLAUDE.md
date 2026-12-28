# NZ golf caddie

Phone web app (PWA) that recommends a golf club by simulating ball flight. The full brief is `docs/BRIEF.md`, the owner's own words, so don't edit it. The plan is `docs/PLAN.md`. Choices are logged in `DECISIONS.md`.

**Status: Phases 0 and 1 done. Phase 2 (courses, map, editor, scorecards) is being built on the branch `phase-2`. `main` publishes to the owner's phone, so merge only when it is finished. Do not start Phase 3 until the user says so.**

## Commands

- `npm run dev`: the app at http://localhost:5173
- `npm run typecheck`, `npm test`, `npm run e2e`: run all three before calling anything finished
- `npm run build`: typecheck, then build into `dist`. `npm run preview` serves it
- `npm run check-packs`: validates every built pack. Run after rebuilding
- `npm run audit [-- --refresh]`: national audit into `reports/`
- `npm run build-course -- <id or name> [--refresh]`: one pack into `data/courses`, report and map into `reports/courses`
- `npm run build-region -- south-island [--refresh]`: every course in a region, plus `data/courses/index.json` and `reports/south-island.md`

A push to `main` runs `.github/workflows/deploy.yml`: checks, unit tests, browser tests, then GitHub Pages at https://nzjohn.github.io/NZ-Golf-Caddie/. Nothing is published if a check fails.

## Layout

- `src/flight`: `physics.ts` (the simulation), `clubs.ts` (tour averages, launch and spin, speed for a carry), `roll.ts`. Pure
- `src/bag`: `model.ts` (clubs, bags, settings, the club list), `estimate.ts` (missing distances, part swings, scatter). Pure
- `src/caddie`: `calibrate.ts` (tune a club to the player's carry), `calculator.ts` (recommendation, plays-like), `wind.ts`, `words.ts` (the sentences shown). Pure
- `src/worker`: runs the caddie off the main thread. Screens ask it through `useAsk` in `client.ts`
- `src/store`: `db.ts` (Dexie. Add a new `version()` for a new table, never change an old one), `backup.ts` (backup file checks and merging)
- `src/ui`: screens. `App.tsx` picks one from the address after `#`. From 700 px wide (`WIDE` in `layout.tsx`) two show side by side in `Panes`. `phone.ts` holds install, GPS and storage checks
- `src/geo`: pure geometry. `geo.ts` (local metre frame, polygons), `nztm.ts` (EPSG:2193), `clip.ts`
- `src/course`: `types.ts` (the pack format), `terrain.ts` (terrain encode, decode, sample), `photo.ts` (photo file), `mine.ts` (scorecards, changes and the `Course` every screen reads), `edits.ts` (puts changes on top of a pack), `provider.ts` (where courses come from), `shipped.ts` (the ones published with the app). Pure
- `src/store/courses.ts`: downloads, `useCourse`, `loadTerrain`, `loadPhoto`, saving changes and cards
- `src/ui/courses`: one file per screen, picked by `CoursesArea.tsx` from `#courses/<course>/<screen>/<hole or card>`. Build links with `coursePath`
- `src/ui/map`: `CourseMap.tsx` (children get the map from `useMap`), `overlays.tsx` (`Shapes`, `Pin`), `maplibre.ts` (the only file that imports the map library). Loaded only when a map opens
- `scripts`: `audit.ts`, `build-course.ts`, `build-region.ts`, `check-packs.ts`
- `scripts/lib`: `overpass.ts`, `osm.ts` (parsing), `facilities.ts` (find courses, own features), `features.ts` (tag to kind), `holes.ts` (link features to holes, loops), `lidar.ts` (LINZ COG reads), `pack.ts` (build and write one pack), `report.ts`, `preview.ts`
- `tests`: Vitest. `e2e`: Playwright, which builds into `e2e/.dist` and serves it from a folder, as GitHub Pages does
- `data/cache`: raw downloads, not kept in git. `data/courses`: built packs

## Rules

- Never invent course data. Missing is `{ value: null, source: 'none' }` and is shown as missing. Ambiguous links go in `ambiguous`, they are not resolved silently.
- Estimates are marked in the data (`estimate: true`, or `source: 'estimate'` in packs) and must look like estimates in the UI.
- Never change a distance the player has confirmed.
- The caddie never makes up an answer. Out of range, too high and no clubs each have their own reply.
- The flight tests come from the brief. Don't loosen one without telling the user.
- "None mapped" is not "none there". Say "bunkers not mapped", never "no bunkers".
- Player height comes from the DEM, never from GPS.
- Everything is metres inside and is converted only for display (`units.ts`). Wind speed is km/h.
- Wind direction is where it comes from. `windFromDeg` is clockwise from the target line: 0 is a headwind.
- Coordinates are `[lng, lat]`. Rasters are EPSG:2193, heights NZVD2016.
- `src/` has no Node imports. TypeScript is strict with `noUncheckedIndexedAccess`.
- Commands must work in Windows PowerShell. No bash scripts.
- The repository is public. No keys, emails or personal details in files, request headers or URLs.
- One Overpass request at a time, always cached.
- Words on screen and in documents are plain, short New Zealand English. Don't say something was tested unless it was.

## Scope

The user wants every South Island course covered. Rebuild the region after changing the pack format or the hole logic.

## Traps

- The build uses `base: './'` so it runs from any folder. Don't write addresses that start with `/`.
- Browsers block GPS, install, offline use and `crypto.randomUUID` on plain http, so the app can't be tested on a phone from the dev server's network address. Use the published site.
- Vite allows one build per project folder at a time.
- The iPhone Duo folds down the middle of its open sideways screen (951 px wide). Keep anything tappable off the centre line, and keep a screen's place in the tree when the width changes, or folding loses what was typed.
- The Playwright iPhone project is Chromium at iPhone size, not Safari.
- One OSM hole line can be two holes (`ref=3;12`). It becomes two `Hole` records, ids `osm:w1#3` and `osm:w1#12`.
- Par and stroke index are often tagged per tee and gender (`par:women:red`). Use `byTee` when the plain value is null. Wānaka is like this.
- Overpass reports timeouts inside a 200 response, in `remark`.
- Behind a proxy, Node needs `NODE_USE_ENV_PROXY=1`.
