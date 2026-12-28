# Plan after the Phase 0 audit

## What the audit changes

The brief called OpenStreetMap coverage the biggest risk. It is not. Of 409 NZ courses, 327 (80%) have every hole numbered with par and a green outline, and another 43 (11%) have every hole but lack some pars or greens. LiDAR covers 390 (95%).

The real gaps are:

| Gap | Size | Effect |
|---|---|---|
| Stroke index | Missing on 89% of holes | No net scoring until entered |
| Tee lengths, rating, slope | Missing everywhere | No course handicap until entered |
| Tees | Mapped on about half of holes, and only about a quarter of those tees say which colour they are | The app often cannot know which tee is yours |
| Bunkers | 131 courses have none mapped | The app must say "bunkers not mapped" |
| No LiDAR | 18 courses, including Cromwell, Lake Hāwea and Tarras | No trustworthy elevation |

## South Island

You asked for every South Island course. 164 of the 168 entries on the map are built, with 2,433 holes.

- 145 have par and a green outline on every hole.
- 13 have no LiDAR, so their elevation is rough: Allan Grange, Clinton, Cromwell, Glenorchy, Heriot, Lake Hāwea, Lawrence, Maniototo, Naseby, Patearoa, Tapanui, Tarras and one unnamed course near Cromwell.
- 5 are only an outline, with no holes drawn: Castle Hill and four unnamed courses.
- 3 are only a dot on the map, so there was nothing to build: Over The Top, The Shearers Quarters and Waimakariri. The fourth is a driving range.
- 11 have a stroke index for every hole. The rest need it entered.

## Proposed changes to the brief

1. **Put scorecard entry ahead of the course editor in Phase 2.** Build a small editor first: number holes, move a tee or green, add or delete a bunker or water. Leave drawing whole courses from scratch until Phase 4, because about 30 courses need it.
2. **Support men's and women's scorecards.** Wānaka is par 70 for men and 72 for women, with different stroke indexes by tee. Tees therefore have a name, a gender, their own par and stroke index, and later a length, rating and slope.
3. **Let you set a tee by standing on it.** Where the map has no tee or no colour, you tap "I'm on the white tee" and the app remembers it. Wānaka's tees are nearly all labelled already. Otago's are not.
4. **Define "plays like" precisely.** The brief's test values come out within 0.4 m if launch and spin follow the same club between the LPGA and PGA columns, extended past both ends, as ball speed changes. Holding launch and spin fixed misses two of the seven by up to 3 m. The first method becomes the rule. The main flight test table already reproduces exactly.
5. **Turn elevation off by default on the 18 courses without LiDAR.** The fallback model is typically 4 to 5 m out on a hole's climb, which is about half a club. You could switch it on, marked "rough".
6. **Download packs one course at a time.** The 164 South Island packs total 77 MB, and all of NZ would be roughly 0.2 GB. The app ships a small index and fetches a course when you choose it, about 0.5 MB on average and 1.8 MB at most, plus aerial photos.
7. **Allow forecast wind in competition mode, if the rule confirms it.** A search summary of the R&A's Rule 4 page says forecast wind is allowed but measuring wind at the course is not. I could not open randa.org from here, so Phase 3 starts by checking it.

Phases otherwise stay as written.

## Architecture

```
Build time (your PC)                     Phone (static site, no server)
OpenStreetMap ─┐                         UI (React, MapLibre)
LINZ LiDAR ────┼─ scripts ─ packs ─ web ─┼─ round engine (GPS, holes, scoring)
               │                         ├─ caddie worker (flight, spread, strategy)
               └─ audit reports          └─ Dexie (bag, rounds, scorecards, edits)
                                         Live: Open-Meteo wind, LINZ aerial tiles
```

| Module | Job | Depends on |
|---|---|---|
| `src/geo` | Coordinates and polygons | nothing |
| `src/flight` | Ball flight, calibration, roll, plays-like | nothing |
| `src/course` | Pack format, terrain lookup, merging your edits | geo |
| `src/caddie` | Lie, spread, scoring options, recommendation | flight, course |
| `src/round` | GPS filter, hole detection, scoring, competition mode | course |
| `src/store` | Dexie, export, import | types only |
| `src/ui` | Screens | everything above |

- `flight` and `caddie` run in a Web Worker. Everything except `ui` and `store` is plain TypeScript, so the simulator and tests drive the same code as a real round.
- Competition mode is enforced where recommendations are produced: the caddie returns nothing restricted. The UI cannot leak what it never receives.
- `CourseProvider` has one implementation, reading packs. A paid source could be added behind it.

## Data model

**Shipped, read only.** `CoursePack` and terrain, defined in `src/course/types.ts`. Every value has a source, and missing stays missing.

**On your phone:**

| Table | Holds |
|---|---|
| `players` | Name, handicap index, units, theme |
| `bags`, `clubs` | Clubs with carry, total, trajectory, shape, spread, each marked measured or estimated |
| `scorecards` | Per course and tee: gender, par, stroke index, length, rating, slope |
| `courseEdits` | Your changes, one per field, keyed by the map feature's id |
| `rounds` | Course, tees, format, players, competition flag |
| `roundEvents` | Everything that happens in a round, in order: shot, score, penalty, hole change, undo |
| `packs` | Downloaded packs and tile lists |

- **Rounds are an append-only event list.** Each tap is saved before the screen changes, so a dead battery loses nothing. Undo adds an event, and a reload replays the list.
- **Edits sit on top of the pack.** Rebuilding a course from newer map data keeps them. If a feature you edited has gone from the map, the app asks you.
- Every record has a random id and a time stamp, so sync could be added later.

## Checked and not checked

| Source | Result |
|---|---|
| LINZ S3 ground model (DEM) | Works with no key at the path in the brief. LERC compression reads fine with `geotiff` |
| LINZ S3 surface model (DSM) | Found at `new-zealand/new-zealand/dsm_1m/2193/`, on the same grid |
| Coarse fallback | `new-zealand/new-zealand-contour/dem_8m/2193/`, same bucket |
| Overpass | Works, though servers were often busy. `overpass-api.de` refused connections from here |
| LINZ Basemaps, Open-Meteo, randa.org | **Not checked.** Blocked by this environment's network settings. Needed from Phase 1 (wind) and Phase 2 (photos) |

## Risks now

1. **Map mistakes on a real course.** 97% of tagged pars suit the hole's length, but nobody has walked these. Your first rounds are the real test.
2. **iPhone and battery behaviour.** Only a real phone can show this, so Phase 1 puts the app on yours early.
3. **Old tree heights.** The surveys at the two test courses are from 2021 and 2022–2023. Trees have grown or been felled since.
