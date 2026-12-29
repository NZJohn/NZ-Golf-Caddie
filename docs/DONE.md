# What is done, against the brief

Every line of `docs/BRIEF.md`, sections 2 to 11 and 13, as it stood on 30 December 2026 during Phase 6. Section 12 is the order of work, and is in `docs/PLAN.md`.

**How to read it**

- **Done**: it is built, and the tests named beside it pass.
- **Partly**: some of it is missing, or it works another way than you asked. The line says which.
- **Not done**: it isn't there.
- **Being built**: another part of Phase 6 is working on it now. Its line has to be read again when that is joined in.
- A name ending in `.spec` is a browser test in `e2e`. The others are in `tests`.

**Nothing here has run on a real phone, in Safari, or on a golf course.** The browser tests use Chromium at phone sizes with made-up GPS. "Done" means as far as that can show. The last column says what only you can find out.

## 2. Platform

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Installable web app, one codebase, no app store | Done | install.spec, offline.spec | Adding it to the Home Screen on a real iPhone and a real Android phone |
| React, strict TypeScript, Vite, MapLibre, Dexie, vite-plugin-pwa, Vitest, Playwright | Done | All tests run on them | |
| Flight simulation in a Web Worker | Done. Two of them, so the plain club never waits for the smart one | client, in-between.spec | |
| Node scripts for the course data | Done. Written for PowerShell, only ever run on Linux | linz, link, tools | Running them on your Windows PC |
| No backend, no login, everything on the phone, with export and import | Done | backup.spec, roundBackup | |
| Storage that sync could be added to | Done. No sync, as asked | store, rounds | |
| Free HTTPS host | Done. GitHub Pages | Published after the tests pass | |
| Screen stays on in a round, and is asked for again on return | Done | play.spec, phone.spec | That your phone does it, in low power mode too |
| The round comes back exactly after a reload | Done | recovery.spec, full-round.spec | A battery that really dies |
| Ask the phone to keep storage | Done. Asked when you set up a bag, start a round, download a course or open the installed app. Settings, Backup says what the phone answered | rescue.spec | What your phone answers |
| Ask for a backup after each round | Done | score.spec, rescue.spec | Saving the file on a real iPhone |
| iPhone's tap before the compass, and usable without one | Done by leaving the compass out. Nothing uses it: the map turns with the hole, and the way to the next tee goes by how you walk | play.spec | |

## 3. Data sources

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Courses from OpenStreetMap: holes, tees, greens, bunkers, water, trees, buildings, paths | Partly. All 164 South Island courses are in the app. **The North Island isn't built.** Tracks and buildings are read and not used for advice | link, round-holes, courses.spec | Whether the map matches the course you stand on |
| Par, stroke index and length, per tee too | Done | scorecards | |
| Link greens, tees and bunkers to holes, and flag what isn't clear | Done | link | |
| Nine holes, 27 and 36, loops played twice, shared greens | Done | round-holes, full-round.spec | |
| One versioned file a course, shipped with the app. No Overpass from the phone | Done | downloads, offline.spec | |
| Attribution for OpenStreetMap and LINZ | Done | downloads.spec, map.spec | |
| Measure coverage first | Done. `reports/nz-courses.csv`, the whole country | | |
| Ground and tree heights from the 1 m laser survey | Done | terrain, trees | Trees that have grown or gone since the survey |
| Say so when there is no laser survey, and use the coarser one | Done | advice.spec, side-view.spec | |
| Small file for offline use | Done. 0.2 to 0.8 MB a course | terrain | |
| No putt reading | Done. Greens show their general tilt and say what it can't tell | slopes.spec, short-game.spec | |
| Aerial photos from LINZ Basemaps with a key, and a word when it runs out | Partly. The photos come with each course from LINZ's open storage, with no key. Your key adds closer photos while there is signal. A key running out is tested against a stand-in, **never against LINZ itself** | linz, downloads.spec, map.spec | What LINZ says to your key after 90 days |
| Download a course's photo for offline play | Done, in that other way. Photos fetched with your own key aren't kept for offline | downloads.spec, map.spec | |
| Weather from Open-Meteo: wind, gusts, temperature, pressure, humidity, rain | Partly. Wind, temperature and pressure count. Gusts are shown. **Humidity and rain are fetched and shown nowhere** | weather, weatherStore | Whether the forecast's wind is anything like the wind on the course |
| Refresh with signal, use the forecast hour without, always show how old it is | Partly. The age always shows on the sheet behind the club. The board itself says it only once the forecast is over three hours old | start.spec, advice.spec | |
| Wind is where it comes from, with a test | Done | caddie, weather | |
| Fast scorecard entry, two minutes for 18 holes | Done. **Two minutes has never been timed with a person** | scorecard.spec | How long it takes you |
| No scraping | Done | | |
| `CourseProvider` interface, nothing paid | Done | downloads | |

## 4. Ball flight

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Point-mass model with the brief's own numbers | Done, not refitted. Landing angles still come out about 4° shallow | flight | |
| Wind growing with height, switchable | Done. Off at first | flight, caddie | |
| Both tour tables, launch and spin between them by ball speed | Done | flight | |
| My own carry gives each club its flight, within 0.5 m | Done | caddie | |
| Gap, sand and lob wedges and empty cells from loft, marked as estimates | Done | flight | |
| Low, normal and high, or launch monitor numbers | Done | caddie, bag.spec | |
| The conditions my distances were measured in | Done | caddie | |
| Fly the ball over the real ground | Done in a round. On the Shot tab the ground is flat, with one height | flight, shot | |
| A rising bank, a target above the apex, and "can't reach" | Done | flight, caddie, calculator.spec | |
| Roll by my own total, firmness, landing angle and slope | Done. The amounts are estimates | flight | How far balls run where you play |
| Plays-like, split into height, wind and air | Done. In a round it goes by where the ball stops, not where it lands | caddie, calculator.spec, advice.spec | Whether that feels right up a steep hill |
| Every figure in the test tables | Done | flight, caddie | |
| More carry with more speed, left and right the same, draw mirrors fade | Done | flight | |

## 5. My bag

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Add, edit, reorder, turn off. A warning over 14 | Done | bag.spec, first-run.spec | |
| Name, loft, carry, total, flight, shape, miss, off the ground, from rough | Done | bag.spec | |
| Full, three-quarter and half swings | Done | caddie, bag.spec | |
| Quick setup from two or three clubs, marked until confirmed | Done | first-run.spec | |
| Gap chart and all the flights in one drawing | Done | charts.spec | |
| Metres, or yards | Done | units-and-screen.spec | |
| Scatter from handicap, then from my own shots | Done | spread, learn, learn.spec | Whether it looks like your scatter |
| More than one bag or player | Done | second-bag.spec | |

## 6. Club recommendation

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Every club and swing over the ground, about 300 to 500 shots each | Done. The likeliest few get 400, the rest fewer | smart, spread | |
| Where they finish: green, fairway, rough, bunker, water, trees, out of bounds | Done where it is mapped. The course's edge counts as trouble too, and is called that | scene, smart | |
| Expected strokes from an editable table, marked approximate | Done | strokes, smart.spec | |
| Best club with an aim point | Done | smart.spec, smart-check | **Whether the clubs make sense to you. This is the biggest open question** |
| Club, swing and aim first and big, then distance, plays-like and why | Done | advice.spec, layout.spec | Reading it in full sun |
| The clubs either side, chance of the green, confidence | Done | smart.spec, advice.spec | |
| The working and the side view behind a tap | Done | advice.spec, side-view.spec | |
| My typical shot, not my best | Done | spread | |
| Eight lies, with distance, spin and scatter to change | Done. All estimates | lies, advice.spec | Whether the estimates are near |
| Lie guessed from the map, changed in one tap | Done | lies, clear-view.spec | |
| Uphill, downhill and sidehill lies | Done, where there is a laser survey. The amounts are estimates | stance | |
| Safe, normal, aggressive | Done | smart, smart.spec | |
| Lay-ups to my favourite distance, away from trouble | Done, once you type that distance in | smart, plan | |
| Tee shots: what to carry, where the fairway ends, when driver isn't the club | Done where they are mapped. 103 of the 164 courses have no fairways on the map | tee, plan, plan.spec | |
| Trees: will it clear, with a punch or a way round | Done where there is a laser survey, and a warning elsewhere | trees, side-view.spec | Gaps under branches, which the survey can't see |
| Chip, pitch or bump and run, with a landing spot and roll | Done. All estimates | short, short-game.spec | |
| Say so when GPS is poor, and widen the scatter | Done | gps.spec, in-the-hand.spec | How good the GPS is on your phone |
| Type in a laser distance. Type in the wind | Done | advice.spec, smart | |
| Never more than the data supports, and say what is missing | Done | shot, plan.spec, advice.spec | |

## 7. Playing a round

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Nearby courses first, then search and favourites | Done | start.spec, courses.spec | |
| Tees, 18, front, back or nine twice, any starting hole, format, handicap, partners | Done | start.spec, setup, full-round.spec | |
| A check before the round: course, download, GPS, weather, battery | Done. **The battery line has no test**, and iPhones don't tell a web page their level | start.spec | |
| Hole overview: number, par, index, length, strokes, shape, climb, hazards, history, notes, plan | Done | plan.spec, play.spec, stats.spec | |
| Live map, green at the top, photo or drawn, with me, the aim, the landing ring and hazards | Done | play.spec, smart.spec, map.spec | |
| Front, middle and back, always in view | Done | play.spec, clear-view.spec | |
| Tap the map for how far to there and on to the green, both adjusted for height | Partly. It gives both distances and how far up or down each one is, not a plays-like distance | map.spec, play.spec | |
| Drag the target, drag the flag, or front, middle, back | Done | play.spec, plan.spec | |
| To reach and to carry each bunker and water | Done, on the sheet behind the club, and on the tee in the plan | hazards, advice.spec | |
| Side view: ground, flight, highest point, landing angle, trees | Done | side, side-view.spec | |
| One big Mark shot button | Done | play.spec, in-the-hand.spec | Pressing it with a glove on |
| Score by itself off the green, filled in from the marks, then the next hole | Done | full-round.spec, score.spec | Whether it asks at the right moments |
| Knows the hole, doesn't flip, prefers the next, can be changed by hand | Done on simulated walks over 16 real courses | detect, which-hole.spec | **Whether it follows you on your own course** |
| The way to the next tee | Done | play.spec | |
| Undo for everything | Done | replay, recovery.spec | |
| Pause, edit past holes, skip a hole | Done | play.spec, score.spec | |
| Provisional and dropped balls, three-minute clock | Done | play.spec, in-the-hand.spec | |
| Pace, and the finish against sunset | Done. The usual time for a round is an estimate | pace, sun | |
| Summary, card, shot map, best and worst holes, backup | Done | score.spec | |
| Practice round from a chair | Done | practice.spec, simulate | |

## 8. Competition mode

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| One switch at the start turns off plays-like, heights, clubs, strategy, lies | Done | competition.spec | |
| Shown nowhere, on past holes and by voice too, locked until the round ends, and stamped | Done. There are no widgets. The voice says only how far, and its test is part of the work going on now | competition.spec, voice.spec | |
| Tell me to check the local rules | Done | start.spec | |
| Read the current rule first | Done, on the R&A's own page on 28 December 2026. **It is our reading. No rules official has looked at it** | | Ask your committee before you use it in a competition |

## 9. Scoring and stats

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Stroke play, Stableford, match play, skins and Ambrose, gross and net, up to four | Done | scoring, score.spec, full-round.spec | |
| Course handicap by the formula, marked unofficial | Done | handicap | |
| Fairways, greens, putts, penalties, up and downs, sand saves, by par and by hole | Done. Fairways only where the map has them | facts, summary, stats.spec | |
| Each club: median, scatter, left and right, usual miss, by lie | Done | learn, learn.spec | |
| Learned distances, outliers out, wind and slope taken off, never without asking | Done on made-up seasons only | learn, learn.spec | **Whether the first suggestions are right.** They take about five rounds |
| Where I lose shots, against my average and a handicap, with two or three things to practise | Done on made-up golfers only | lost, lost.spec | Whether it is true of you. It takes 54 holes |
| Trends, records for each course | Done | summary, records, stats.spec | |
| The caddie's club against my own | Done | lost.spec | |
| Range session | Done | range, range.spec | |
| JSON and CSV | Done. **Never opened in Excel, Google Sheets or Numbers** | csv, share.spec | |
| Picture of the scorecard | Done | cardPicture, share.spec | Sending it from a real phone |

## 10. Course editor

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Place tees, hole line and green, and outline greens, fairways, bunkers, water, out of bounds | Done | editor.spec, tools, draw | |
| Mark a point by standing on it | Done | editor.spec, gps.spec | How close a real phone gets |
| A tee and a green are enough, and the rest switches itself off | Done | scene, plan.spec, play.spec | |
| Score out of 100 that says what is missing | Done | completeness | |
| My changes kept apart, and through an update | Done | edits, editor.spec, downloads.spec | |
| Share courses as GeoJSON | Done | share, editor.spec, editor-more.spec | |

## 11. Look, feel and field use

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Very large numbers, high contrast, big buttons at the bottom, nothing important behind a gesture | Done. The last checks on every screen are being built | layout.spec, clear-view.spec, access.spec | **Sun, glove, one hand** |
| My club within 3 seconds, with no taps | Done in a browser slowed down four times, see the figures below | speed.spec, play.spec | **Timing it from your pocket** |
| Light, dark and a full-sun theme. Never colour alone | Done, and being checked again | units-and-screen.spec, access.spec | Which one you can read at noon |
| Voice | Being built | voice.spec | Whether you can hear it, and the voices on your phone |
| Vibration when a shot is marked | Being built. iPhones don't let a web page vibrate | voice.spec | |
| Fully offline after the download | Done | offline.spec, map.spec, full-round.spec | A course with no signal |
| Battery: slower GPS while walking, full near the ball, the map still when nothing changes | Being built. The map already stands still | battery.spec, map.spec | |
| Five hours on one charge, and a way to measure it | Being built. **Nobody knows yet what a round costs.** Take a power bank | battery.spec | **How much one round uses** |
| GPS: averaged while still, accuracy circle, jumps turned down | Done | fix, gps.spec | |
| Height from the survey, never from GPS | Done | fix, shot | |
| Its own look | Done. The green answer board | | |

## 13. Definition of done

| The brief asks for | State | Where |
|---|---|---|
| Flight tests, and unit tests for coordinates, bearings, wind direction, point in polygon, hole detection, Stableford and handicaps | Done | flight, caddie, geo, weather, detect, scoring, handicap |
| A whole course with fake GPS: tee to green, scoring, moving on, a reload, airplane mode | Done. 18 holes at Wānaka | full-round.spec |
| Recommendation in under a second on a mid-range phone | Partly. In a browser slowed four times, the first club on a hole takes about UNDER_PLAIN and the smart one about UNDER_SMART after it is asked. **Never timed on a phone** | speed.spec, advice.spec, smart.spec |
| No lost round data if the app closes, reloads or the phone dies | Done as far as a browser can be killed. A real flat battery is untested | recovery.spec, full-phone.spec, update.spec, rescue.spec |
| A test proving that competition mode shows nothing restricted | Done. It walks every address in the app | competition.spec |
| Works in Chrome on Android and Safari on iPhone | **Not shown.** The tests use Chromium on Linux, with an iPhone's size and name. No Safari at all | Your phones |
| Attributions visible | Done | downloads.spec, map.spec |
| README: setup, deploying, adding a course, the LINZ key, restoring a backup | Done | README.md |

## What you asked for later

| You asked for | State |
|---|---|
| iOS look | Done. layout.spec, access.spec |
| Works open and folded on an iPhone Duo | Done at its sizes. unfolded.spec, play.spec, layout.spec. Never on a real one |
| Slope map for greens | Done. slopes.spec |
| All South Island courses | Done. 164 of them |
| A bigger map in a round, on ordinary phones and the Duo | Being built now by another part of Phase 6 |
| A ? button that explains the round screen when you tap things | Being built now by another part of Phase 6 |
| Averages that say they are averages, so that "0.1 over par" makes sense | Being built now. The words "on average" are in, and are still to be looked at on every screen |

## Speed, measured

TABLE

## Not done, in one place

1. The North Island.
2. Any real phone, Safari, Windows or golf course.
3. Bug fixing from your real rounds. That needs you to play some.
4. Humidity and rain aren't shown. The board says how old a forecast is only after three hours.
5. A tap on the map gives distance and climb, not plays-like.
6. Battery use over a round: unknown.
