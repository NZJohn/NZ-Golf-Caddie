# Plan

## Where it's up to

| Phase | State |
|---|---|
| 0. Data audit and plan | Done |
| 1. Flight engine, bag and calculator | Built, tested in a browser and published. Not yet tried on a real phone |
| 2. Courses, map, editor, scorecards | Built, tested in a browser and published on 29 December 2026 (commit `54e7a48`). Not yet tried on a real phone |
| 3. Playable round | Built, tested in a browser and published on 29 December 2026. Not yet tried on a real phone or a real course |
| 4. Smart caddie | Built, tested in a browser and published on 29 December 2026. Not yet tried on a real phone or a real course |
| 5. Stats and learning | Built, on the branch `phase-5`, and tried only on made-up seasons of golf. Not yet tried on a real phone or with real shots |
| 6. Polish | Not started. Next |

On 28 December 2026 you said that each stage can be published once all its tests pass, and that Phases 3 to 6 can be built straight on. The brief asked for a stop after every phase so you could test it on your phone. That no longer applies.

The rest of this page was written after the Phase 0 audit and has been brought up to date since.

## What the audit changes

The brief called OpenStreetMap coverage the biggest risk. It is not. Of 409 NZ courses, 327 (80%) have every hole numbered with par and a green outline, and another 43 (11%) have every hole but lack some pars or greens. LiDAR covers 390 (95%).

The real gaps are:

| Gap | Size | Effect |
|---|---|---|
| Stroke index | Missing on 89% of holes | The app can't say which holes a player gets a stroke on until entered |
| Tee lengths, rating, slope | Missing everywhere | No course handicap until entered, so the handicap index stands in for it, marked "about" |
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

## What Phase 3 has and hasn't

Everything the brief lists for Phase 3 is in: GPS, moving from hole to hole, green distances, a club with its plays-like distance, marking shots, scoring, practice from a chair and competition mode.

These wait for later phases:

- **Statistics, learned distances, how you've played a hole before, CSV files and a picture of the card.** Done in Phase 5.
- **Slower GPS between shots, a way to measure the battery, and the voice.** Phase 6.

## What Phase 4 has and hasn't

Everything the brief lists for Phase 4 is in: your scatter and the hazards in the choice of club, how much risk to take, lay-ups, trees, the view from the side, sloping lies, chips and pitches, and a plan for each hole.

- **Your scatter is a guess from your handicap.** So are the strokes table, what a slope does and how a chip runs. Since Phase 5 your own shots take over from the first of these, club by club, once there are enough. The app marks the rest as estimates.
- **How you've played a hole before** went into its plan in Phase 5.
- **Checked by eye:** 42 shots on 18 courses, against a drawing of each hole. The list is in `docs/caddie-check.md`. Nobody has tried the advice on a course.
- **What the maps and the laser can't show:** gaps under branches, trees that have grown or gone since the survey, bunkers nobody has drawn, and how deep the rough is. The app says what isn't mapped.

## What Phase 5 has and hasn't

Everything in section 9 of the brief is in: fairways, greens, putts, penalties, up and downs, sand saves, scoring by par and by hole, what your shots say about each club, changes suggested to your bag, where you lose shots and what to practise, trends, records, the caddie's club against your own, range mode, spreadsheets, and a picture of the card. How you've played a hole before is in its plan.

Left for later, or left out:

- **No GPS mode at the range.** You type in how far each ball went. Measuring one by walking to it would need a field.
- **Fairways hit need a fairway on the map.** 103 of the 164 courses have none.
- **The strokes behind "Where you lose shots" are our own estimates,** and so is how much one course differs from another. They were tried on made-up golfers with a known weak spot, and with none.
- **Learned distances have never seen a real shot.** They were tried on hundreds of made-up seasons, where a right bag was left alone and a wrong one was mostly put within 3 m of the truth. A real golfer's GPS, wind and forgotten marks may be rougher than those.
- **Up to 80 shots with a club are used,** the newest first, so an old swing fades. There is no way yet to say "I've bought new clubs, start again" other than adding the club afresh.
- **Text size, the voice, battery and first steps for a new player.** Phase 6.

## Proposed changes to the brief

1. **Put scorecard entry ahead of the course editor in Phase 2.** Done. The editor was going to be a small one, with drawing whole courses left until Phase 4. It can draw them already, so nothing is left over for Phase 4.
2. **Support men's and women's scorecards.** Done. Wānaka is par 70 for men and 72 for women, with different stroke indexes by tee. Each card is for one set of tees, for men or for women, with its own par, stroke index, lengths, rating and slope.
3. **Let you set a tee by standing on it.** Done, for tees, greens and anything else you draw. Wānaka's tees are nearly all labelled already. Otago's are not.
4. **Define "plays like" precisely.** The brief's test values come out within 0.4 m if launch and spin follow the same club between the LPGA and PGA columns, extended past both ends, as ball speed changes. Holding launch and spin fixed misses two of the seven by up to 3 m. The first method is the rule, and Phase 1 is built on it. The main flight test table comes out within the brief's 1 m.
5. **Turn elevation off by default on the 18 courses without LiDAR.** The fallback model is typically 4 to 5 m out on a hole's climb, which is about half a club. On the map those courses show no climb at all, and in a round the club advice leaves hills out and says so. There is no switch to turn it on yet.
6. **Download packs one course at a time.** Done. The 164 South Island packs total 77 MB and their photos 262 MB. The app ships a small index and fetches a course when you choose it: about 2 MB on average with its photo, and 7 MB for the biggest, Jacks Point.
7. **Allow forecast wind in competition mode.** Settled and done. The R&A's own Rule 4 page, read on 28 December 2026, allows wind from a forecast and not wind measured at the course. See 75 to 79 in `DECISIONS.md`.

Phases otherwise stay as written.

## Architecture

```
Build time (your PC)                             Phone (static site, no server)
OpenStreetMap ─┐                                 UI (React, MapLibre)
LINZ heights ──┼─ scripts ─ packs, photos ─ web ─┼─ course on the phone + your changes
LINZ photos ───┘     └─ audit reports            ├─ workers (caddie, heights, statistics, learning)
                                                 ├─ Dexie (bag, courses, cards, changes, rounds, range)
                                                 └─ round engine (GPS, holes, scoring)
                                                 Live, if there's signal: the forecast from
                                                 Open-Meteo, and closer LINZ photos with your own key
```

| Module | Job | Depends on |
|---|---|---|
| `src/geo` | Coordinates and polygons | nothing |
| `src/flight` | Ball flight, launch and spin for each club, roll | nothing |
| `src/bag` | Clubs, bags, settings, and estimates for what you haven't entered | flight |
| `src/course` | Pack format, heights and photos, merging your changes, scorecards, search, the score out of 100, green slopes, distances, sharing, and steadying the GPS position | geo |
| `src/caddie` | Tuning clubs to your distances, plays-like, the club to hit over real ground, lies, bunkers and water ahead. The smart caddie: scatter, hazards, trees, slopes, strokes to finish, the short game and hole plans | flight, bag, course, the round's types, and the unit names in `ui/units.ts` |
| `src/stats` | What finished rounds say: the facts of each round, the usual numbers and records, where shots are lost, what to practise, how far each club really goes, and the spreadsheets | round, course, caddie, bag, flight, range, and the unit names |
| `src/range` | A session at the range: what each tap does, the middle and scatter of each club, and what that means for the bag | bag, caddie, flight |
| `src/worker` | Runs the caddie, unpacks a course's heights, and works out statistics and learned distances, in the background so the screen never stutters | caddie, bag, course, stats |
| `src/round` | What has happened in a round, which hole you're on, scoring, pace, sunset, the forecast, practice shots, competition mode | course, caddie, bag, flight |
| `src/store` | Dexie, downloads, backups, rounds, the forecast, range sessions, and keeping the statistics and learned distances up to date | bag, course, round, range, stats, worker |
| `src/ui` | Screens. `ui/play` has the round, `ui/courses` the course screens, `ui/map` the map and slopes, `ui/stats` Your game, `ui/bag` what your shots say, `ui/range` the range, `ui/share` the picture and files, `ui/settings` the newer settings pages | everything above |

- Everything except `ui`, `store` and `worker` is plain TypeScript, so the simulator and tests drive the same code as a real round. In `course`, only `shipped.ts` (downloads) and `linz.ts` (the key check) use the network.
- **A course is a pack plus your changes.** `buildCourse` puts the changes on top and works out which bunkers and tees go with which hole, by the same rules as the build scripts (`src/course/link.ts`). The pack itself is never altered.
- **`CourseProvider` has one implementation,** which reads the files published next to the app. A paid source could be added behind it.
- **Photos are apart from the code.** Making them needs no key. They go on the branch `course-photos`, and publishing the app puts the two together.
- **Competition mode works where the numbers are made.** The caddie returns the distance and nothing else, courses open without their heights, and older rounds without their advice. So no screen gets anything it shouldn't show. A browser test goes to every screen, taps what it finds there and reads the words, to check.

## Data model

**Shipped, read only.** `CoursePack` and terrain, defined in `src/course/types.ts`. Every value has a source, and missing stays missing.

**On your phone now:**

| Table | Holds |
|---|---|
| `bags` | Name, handicap, and the temperature and altitude the distances were measured at. A mate gets their own bag |
| `clubs` | Clubs with carry, total, part swings, trajectory, shape and miss. Each carry is marked confirmed or estimated |
| `settings` | Units, theme, wind setting, how firm the ground is, your own figures for lies, how much risk to take, your strokes table, the distance you like to leave, the handicap to compare with, changes to your bag you said no to, whose names go on a shared card, bag in use, last backup, photo or drawn map, and your LINZ key if you have one |
| `scorecards` | One for each set of tees, for men or for women: par, stroke index and length for each hole, rating and slope |
| `courseEdits` | Your changes to a course, one for each thing changed, tied to that thing's id on the map |
| `myCourses` | Starred courses, and when you last opened each one |
| `rounds` | How each round was set up: course, holes in playing order, players with their tees and handicaps, copies of the scorecards, format, bag, and whether it is a competition or practice. A competition round also keeps the list of what was hidden |
| `roundEvents` | Everything that happened, numbered 1, 2, 3 in each round: shots, changes to them, penalties, provisionals, scores, hole changes, flag, wind, notes, changes to the players, breaks, finish and undo |
| `ranges` | Range sessions: each ball with its club, distance and side, how short the balls fly, the weather, a note, and which balls were taken out |
| `roundFacts` | What each finished round came to: every hole and shot worked out, and what it was made from, so that it's made again when that changes. Not in backups, because it can be made again |
| `weather` | The last forecast for each course. Not in backups |
| `downloads` | Which courses are on the phone, their versions, size and date. Not in backups |
| `packs`, `packFiles` | The downloaded courses, with their heights and photos. Not in backups, because they can be downloaded again |
| `deleted` | Ids of deleted bags, clubs, scorecards, course changes, rounds and range sessions, for a future sync. Not in backups |

What you're in the middle of is kept apart, in the browser's small storage, so a reload loses nothing: the last shot typed in, a half-typed scorecard, the editor's undo list, a round being set up, what you've set for the next shot, and any tap in a round or at the range that the database doesn't have yet. It isn't in backups, except that last one. What your shots say about your clubs is kept there too, because it can be made again.

- **A round is a list of events that is only ever added to.** Each tap goes into the small storage at once and then into the database. Undo adds one more event. The state of the round is worked out from the list each time, so a reload comes back to the same place.
- **Backup files are version 5.** Version 2 added scorecards, course changes and stars, 3 added `rounds` and `roundEvents`, 4 added `ranges`, and 5 the battery's level among a round's events. Files from versions 1 to 4 still load. A file of one round, or of all of them, is the same kind of file with only rounds in it.
- **Statistics never touch a round.** `roundFacts` is worked out from the events and the course, and holds what it was made from. When either changes, or the app works it out differently, it's made again in the background.
- **A backup only adds to a round.** If two phones carried on with the same one, the events from both are kept, in the order of their times. A backup can't switch competition mode off.
- **Edits sit on top of the pack.** Rebuilding a course from newer map data keeps them. Each one remembers what the map showed at the time, so if that thing has since changed or gone, the app asks you.
- Every bag, club, scorecard, round and event has a random id and a time stamp, so sync could be added. A course change is named after the thing it changes, so the same change on two phones is one record.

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
| The competition rule | Rule 4.3a read on the R&A's own page on 28 December 2026. No rules official has looked at the app |
| Open-Meteo | One real request, sent from GitHub's test machine on 28 December 2026, answered as documented. The machine this was built on can't reach it, so every other test uses made-up weather |
| The app in Chromium | Unit tests, and browser tests at two phone sizes, run on GitHub. The layout is also checked at other sizes, folded, unfolded and sideways |
| A whole round | **In a browser only**, with made-up GPS that walks the course. 18 holes at Wānaka with a reload, a phone call and no signal from the 6th. A nine played twice by four players. Nine holes with the phone locked between shots |
| Knowing which hole you're on | Simulated walks with GPS error like a phone's. The tests walk 16 real courses each time. In a bigger check on 156 courses, no shot in a normal round was saved on the wrong hole. With two holes missed out, 12 shots in 7,135 were. When it isn't sure, it asks |
| Club advice over real ground | On 12 holes of real courses, carries came within half a metre of a separate calculation. On level ground it agrees with the calculator to within a metre |
| The smart caddie's club | Read by eye for 42 shots on 18 courses, in `docs/caddie-check.md`. Not tried on a course |
| Statistics | Holes worked out by hand, and made-up seasons where every shot's truth is known |
| Learned distances | On made-up seasons only. See `scripts/learn-check.ts` |
| Where shots are lost | On made-up golfers with one weak part, and with none. See `scripts/lost-check.ts` |
| Spreadsheets | Read back by tests. **Not opened** in Excel, Google Sheets or Numbers |
| Sunset | Within a minute of 56 times published by LINZ |
| Club within 3 seconds | In a browser slowed to a quarter of its speed, the club came up 2 to 4 seconds after a reload. Not timed on a phone |
| Battery over a round | **Not checked** |
| A real course | **Not checked** |
| Safari, and any real iPhone or Android phone | **Not checked** |
| The app and the commands on Windows | **Not checked.** They are written to work in PowerShell but have only been run on Linux |

## Open questions

None of these holds up Phase 6. Your first rounds will answer most of them.

1. **Are the estimates about right for you?** How far your shots scatter, what each lie and slope does, how far a ball runs, and the usual time for a round. You can change the lies and the strokes table in Settings.
2. **Does the app follow you from hole to hole on your own course?** It was tuned on simulated walks. The hole number is always on the screen, so watch whether it asks too often or gets one wrong, most of all if you miss out some holes.
3. **Does a plays-like number that goes by where the ball stops feel right up a steep hill?** That is where it differs most from the version before.
4. **Does the caddie pick clubs that make sense to you?** If it seems too careful or too bold, try Aggressive or Safe in Settings, Caddie. If one club is plainly wrong, a screenshot shows what it was thinking.
5. **Is the screen readable in full sun?** The "Bright sun" theme has only been seen on a computer.

6. **Do the learned distances ring true?** The first suggestion comes after about five rounds. If one looks wrong, tap Keep, and open the club in My bag to see the shots behind it.

## Risks now

1. **It has never run on a real phone.** The parts most likely to differ are the map in Safari, the memory a big course needs, storage, working offline, and real GPS. Publishing before a phone test means that the first try is on the live app, so save a backup before you update.
2. **The first real round is also the first real test.** Take a paper card as well. If the map fails, distances, marking and scoring are built to carry on without it.
3. **Map mistakes on a real course.** 97% of tagged pars suit the hole's length, and the greens match the photos on nearly every course, but nobody has walked these. At least 28 courses have bunkers you can see in the photo and none on the map. The app says "Bunkers not mapped" there.
4. **Battery.** The screen and GPS are on for the whole round, and the GPS doesn't slow down between shots yet. Only a real phone can show what that costs, so take a power bank.
5. **A locked phone gets no GPS.** The app catches up when you unlock it, but it can miss that you've changed holes. Then you change hole yourself, or it asks a little later.
6. **Competition mode is our reading of the Rules.** It covers this app only, and a committee can ban distance devices altogether.
7. **Open-Meteo is free for non-commercial use,** and nothing promises that it stays up. With no forecast the app leaves wind out and says so, and you can type the wind in.
8. **Old surveys.** Trees have grown or been felled since the laser surveys, and a green rebuilt since then would show its old slope. The surveys at the two test courses are from 2021 and 2022–2023. Greens that clearly weren't there yet are left out.
9. **Everything you enter is on one phone,** rounds too. A browser can clear its storage when space runs short, and only a backup brings your work back.
10. **Size.** The published site is about 340 MB, nearly all photos. Check GitHub's limits before adding the North Island.
