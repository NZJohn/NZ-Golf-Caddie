# Plan

## Where it's up to

| Phase | State |
|---|---|
| 0. Data audit and plan | Done |
| 1. Flight engine, bag and calculator | Built, tested in a browser and published. Not yet tried on a real phone |
| 2. Courses, map, editor, scorecards | Built and tested in a browser. Not yet tried on a real phone |
| 3. Playable round | Not started |
| 4. Smart caddie | Not started |
| 5. Stats and learning | Not started |
| 6. Polish | Not started |

On 28 December 2026 you said that each stage can be published once all its tests pass, and that Phases 3 to 6 can be built straight on. The brief asked for a stop after every phase so you could test it on your phone. That no longer applies.

The rest of this page was written after the Phase 0 audit and has been brought up to date since.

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

## What Phase 2 has and hasn't

Everything the brief lists for Phase 2 is in, and nothing moved to a later phase. Three things are more than was planned: courses can be drawn from nothing, greens have a slope map, and the map measures to any spot you tap.

These are not there:

- **Courses that aren't in the list.** You can add holes to a course that is only an outline, but you can't start one that the app has never heard of.
- **The North Island.** The build command has an option for it, but nothing has been built yet, and the photo script only knows the South Island's regions.
- **Drawing trees and rough.** The editor covers tees, greens, hole lines, fairways, bunkers, water and out of bounds.
- **Club advice on the map.** That is Phase 3 and 4. So is hiding slopes and climbs in competition mode, which doesn't exist yet.

## Proposed changes to the brief

1. **Put scorecard entry ahead of the course editor in Phase 2.** Done. The editor was going to be a small one, with drawing whole courses left until Phase 4. It can draw them already, so nothing is left over for Phase 4.
2. **Support men's and women's scorecards.** Done. Wānaka is par 70 for men and 72 for women, with different stroke indexes by tee. Each card is for one set of tees, for men or for women, with its own par, stroke index, lengths, rating and slope.
3. **Let you set a tee by standing on it.** Done, for tees, greens and anything else you draw. Wānaka's tees are nearly all labelled already. Otago's are not.
4. **Define "plays like" precisely.** The brief's test values come out within 0.4 m if launch and spin follow the same club between the LPGA and PGA columns, extended past both ends, as ball speed changes. Holding launch and spin fixed misses two of the seven by up to 3 m. The first method is the rule, and Phase 1 is built on it. The main flight test table comes out within the brief's 1 m.
5. **Turn elevation off by default on the 18 courses without LiDAR.** The fallback model is typically 4 to 5 m out on a hole's climb, which is about half a club. On the map those courses show no climb at all. There is no switch to turn it on yet.
6. **Download packs one course at a time.** Done. The 164 South Island packs total 77 MB and their photos 262 MB. The app ships a small index and fetches a course when you choose it: about 2 MB on average with its photo, and 7 MB for the biggest, Jacks Point.
7. **Allow forecast wind in competition mode, if the rule confirms it.** A search summary of the R&A's Rule 4 page says forecast wind is allowed but measuring wind at the course is not. I could not open randa.org from here, so Phase 3 starts by checking it.

Phases otherwise stay as written.

## Architecture

```
Build time (your PC)                             Phone (static site, no server)
OpenStreetMap ─┐                                 UI (React, MapLibre)
LINZ heights ──┼─ scripts ─ packs, photos ─ web ─┼─ course on the phone + your changes
LINZ photos ───┘     └─ audit reports            ├─ workers (caddie, unpacking heights)
                                                 ├─ Dexie (bag, courses, scorecards, changes)
                                                 └─ round engine (GPS, holes, scoring): Phase 3
                                                 Live, if there's signal: closer LINZ photos with
                                                 your own key. In Phase 3, Open-Meteo wind
```

| Module | Job | Depends on |
|---|---|---|
| `src/geo` | Coordinates and polygons | nothing |
| `src/flight` | Ball flight, launch and spin for each club, roll | nothing |
| `src/bag` | Clubs, bags, settings, and estimates for what you haven't entered | flight |
| `src/course` | Pack format, heights and photos, merging your changes, scorecards, search, the score out of 100, green slopes, distances, sharing, and steadying the GPS position | geo |
| `src/caddie` | Tuning clubs to your distances, plays-like, recommendation. Later: lie, spread, scoring options | flight, bag, and the unit names in `ui/units.ts`. Later course |
| `src/worker` | Runs the caddie, and unpacks a course's heights, in the background so the screen never stutters | caddie, bag, course |
| `src/round` | Hole detection, scoring, competition mode. Comes in Phase 3 | course |
| `src/store` | Dexie, downloads, backups | bag, course, worker |
| `src/ui` | Screens. `ui/courses` has the course screens, `ui/map` the map and slopes, `ui/settings` the newer settings pages | everything above |

- Everything except `ui`, `store` and `worker` is plain TypeScript, so the simulator and tests drive the same code as a real round. In `course`, only `shipped.ts` (downloads) and `linz.ts` (the key check) use the network.
- **A course is a pack plus your changes.** `buildCourse` puts the changes on top and works out which bunkers and tees go with which hole, by the same rules as the build scripts (`src/course/link.ts`). The pack itself is never altered.
- **`CourseProvider` has one implementation,** which reads the files published next to the app. A paid source could be added behind it.
- **Photos are apart from the code.** Making them needs no key. They go on the branch `course-photos`, and publishing the app puts the two together.
- **Competition mode,** when it comes in Phase 3, is enforced where recommendations are produced: the caddie returns nothing restricted. The UI cannot leak what it never receives. The map's slopes and climbs will need the same switch.

## Data model

**Shipped, read only.** `CoursePack` and terrain, defined in `src/course/types.ts`. Every value has a source, and missing stays missing.

**On your phone now:**

| Table | Holds |
|---|---|
| `bags` | Name, handicap, and the temperature and altitude the distances were measured at. A mate gets their own bag |
| `clubs` | Clubs with carry, total, part swings, trajectory, shape and miss. Each carry is marked confirmed or estimated |
| `settings` | Units, theme, wind setting, bag in use, last backup, photo or drawn map, and your LINZ key if you have one |
| `scorecards` | One for each set of tees, for men or for women: par, stroke index and length for each hole, rating and slope |
| `courseEdits` | Your changes to a course, one for each thing changed, tied to that thing's id on the map |
| `myCourses` | Starred courses, and when you last opened each one |
| `downloads` | Which courses are on the phone, their versions, size and date. Not in backups |
| `packs`, `packFiles` | The downloaded courses, with their heights and photos. Not in backups, because they can be downloaded again |
| `deleted` | Ids of deleted bags, clubs, scorecards and course changes, for a future sync. Not in backups |

What you're in the middle of is kept apart, in the browser's small storage, so a reload loses nothing: the last shot typed in, a half-typed scorecard, and the editor's undo list. It isn't in backups either.

**On your phone, later:**

| Table | Holds |
|---|---|
| `rounds` | Course, tees, format, players, competition flag |
| `roundEvents` | Everything that happens in a round, in order: shot, score, penalty, hole change, undo |

- **Rounds are an append-only event list.** Each tap is saved before the screen changes, so a dead battery loses nothing. Undo adds an event, and a reload replays the list.
- **Edits sit on top of the pack.** Rebuilding a course from newer map data keeps them. Each one remembers what the map showed at the time, so if that thing has since changed or gone, the app asks you.
- Every bag, club and scorecard has a random id and a time stamp, and later records will too, so sync could be added. A course change is named after the thing it changes, so the same change on two phones is one record.

## Checked and not checked

| What | Result |
|---|---|
| LINZ S3 ground model (DEM) | Works with no key at the path in the brief. LERC compression reads fine with `geotiff` |
| LINZ S3 surface model (DSM) | Found at `new-zealand/new-zealand/dsm_1m/2193/`, on the same grid |
| Coarse fallback | `new-zealand/new-zealand-contour/dem_8m/2193/`, same bucket |
| Overpass | Works, though servers were often busy. `overpass-api.de` refused connections from here |
| LINZ open photo storage (`nz-imagery`) | Works with no key. A photo was made for all 164 courses on 28 December 2026. This is where each course's photo comes from |
| Course maps against the photos | Every course looked at. 155 of the 159 with holes look right. Three are about 3 m out, and so are some holes of a fourth. See `reports/photo-check.md` |
| LINZ Basemaps | Works. Checked on 28 December 2026 with your key, before the app had a place to put it. It is optional: with a key, the map can fetch closer photos while there's signal |
| The app with a real LINZ key | **Not checked.** The tests use a stand-in for LINZ |
| The app in Chromium | Unit tests, and browser tests at two phone sizes, run on GitHub. The layout is also checked at other sizes, folded, unfolded and sideways |
| Safari, and any real iPhone or Android phone | **Not checked** |
| The app and the commands on Windows | **Not checked.** They are written to work in PowerShell but have only been run on Linux |
| Open-Meteo, randa.org | **Not checked.** Blocked by the network settings where this was built. Both are needed in Phase 3 |

## Risks now

1. **It has never run on a real phone.** The parts most likely to differ are the map in Safari, the memory a big course needs, storage, working offline, and real GPS. Publishing before a phone test means that the first try is on the live app, so save a backup before you update.
2. **Map mistakes on a real course.** 97% of tagged pars suit the hole's length, and the greens match the photos on nearly every course, but nobody has walked these. At least 28 courses have bunkers you can see in the photo and none on the map. The app says "Bunkers not mapped" there. Your first rounds are the real test.
3. **Battery.** Only a real phone can show it.
4. **Old surveys.** Trees have grown or been felled since the laser surveys, and a green rebuilt since then would show its old slope. The surveys at the two test courses are from 2021 and 2022–2023. Greens that clearly weren't there yet are left out.
5. **Everything you enter is on one phone.** A browser can clear its storage when space runs short, and only a backup brings your work back.
6. **Size.** The published site is about 340 MB, nearly all photos. Check GitHub's limits before adding the North Island.
