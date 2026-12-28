# NZ golf caddie

Phone web app (PWA) that recommends a golf club by simulating ball flight over real terrain. The full brief is `docs/BRIEF.md`. The plan is `docs/PLAN.md`. Choices are logged in `DECISIONS.md`.

**Status: Phase 0 done. Do not start a phase until the user says so.**

## Commands

- `npm run check-packs`: validates every built pack. Run after rebuilding
- `npm test`, `npm run typecheck`: run both before calling anything finished
- `npm run audit [-- --refresh]`: national audit into `reports/`
- `npm run build-course -- <id or name> [--refresh]`: one pack into `data/courses`, report and map into `reports/courses`
- `npm run build-region -- south-island [--refresh]`: every course in a region, plus `data/courses/index.json` and `reports/south-island.md`

## Layout

- `src/geo`: pure geometry. `geo.ts` (local metre frame, polygons), `nztm.ts` (EPSG:2193), `clip.ts`
- `src/course`: `types.ts` (the pack format), `terrain.ts` (terrain encode, decode, sample). Shared with the app
- `scripts`: `audit.ts`, `build-course.ts`, `build-region.ts`, `check-packs.ts`
- `scripts/lib`: `overpass.ts`, `osm.ts` (parsing), `facilities.ts` (find courses, own features), `features.ts` (tag to kind), `holes.ts` (link features to holes, loops), `lidar.ts` (LINZ COG reads), `pack.ts` (build and write one pack), `report.ts`, `preview.ts`
- `data/cache`: raw downloads, not kept in git. `data/courses`: built packs

## Rules

- Never invent course data. Missing is `{ value: null, source: 'none' }` and is shown as missing. Ambiguous links go in `ambiguous`, they are not resolved silently.
- Estimates carry `source: 'estimate'` and must look like estimates in the UI.
- "None mapped" is not "none there". Say "bunkers not mapped", never "no bunkers".
- Player height comes from the DEM, never from GPS.
- Coordinates are `[lng, lat]`. Rasters are EPSG:2193, heights NZVD2016.
- `src/` has no Node imports. TypeScript is strict with `noUncheckedIndexedAccess`.
- Commands must work in Windows PowerShell. No bash scripts.
- No personal details in request headers or URLs.
- One Overpass request at a time, always cached.

## Scope

The user wants every South Island course covered. Rebuild the region after changing the pack format or the hole logic.

## Traps

- One OSM hole line can be two holes (`ref=3;12`). It becomes two `Hole` records, ids `osm:w1#3` and `osm:w1#12`.
- Par and stroke index are often tagged per tee and gender (`par:women:red`). Use `byTee` when the plain value is null. Wānaka is like this.
- Overpass reports timeouts inside a 200 response, in `remark`.
- Behind a proxy, Node needs `NODE_USE_ENV_PROXY=1`.
