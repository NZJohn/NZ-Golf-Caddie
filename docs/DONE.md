# What is done, against the brief

Every line of `docs/BRIEF.md`, sections 2 to 11 and 13, as it stood on 30 December 2026 during Phase 6. Section 12 is the order of work, and is in `docs/PLAN.md`. What you asked for after the brief is at the end.

**How to read it**

- **Done**: it is built, and the tests named beside it check it.
- **Partly**: some of it is missing, or it works another way than you asked. The line says which.
- **Not done**: it isn't there.
- A name ending in `.spec` is a browser test in `e2e`. The others are in `tests`.

**Nothing here has run on a real phone, in Safari, or on a golf course.** The browser tests use Chromium at phone sizes with made-up GPS, so "Done" can only mean as far as that shows. The last column says what only you can find out.

**The round screen is being laid out afresh right now** (see the end). What it can do stays, but words and places on it will change, and its tests with them.

## 2. Platform

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| An installable web app from one codebase, no app store | Done | install.spec, offline.spec | Adding it to the Home Screen on a real iPhone and a real Android phone |
| React, strict TypeScript, Vite, MapLibre, Dexie, vite-plugin-pwa, Vitest, Playwright | Done | All tests run on them | |
| Flight simulation in a Web Worker, so the screen never stutters | Done. There are two, so the plain club never waits for the smart one | client, in-between.spec, speed.spec | |
| Node scripts for the course data | Done. Written to work in PowerShell, only ever run on Linux | linz, link, tools | Running them on your Windows PC |
| No backend, no login, everything on the phone, with export and import | Done | backup.spec, roundBackup, store | |
| Storage that sync could be added to later | Done. There is no sync | rounds, rangeStore | |
| A free host with HTTPS | Done. GitHub Pages | It is published only when every test passes | |
| GPS stops when the screen locks: keep the screen on in a round, and ask again on return | Done | play.spec, phone.spec | That your phone keeps it on, in its low power mode too |
| The round comes back exactly where it was after a reload | Done | recovery.spec, full-round.spec | A battery that really dies |
| Ask the phone to keep the app's storage | Done. It asks when you set up a bag, start a round, download a course or open the installed app. Settings, Backup says what the phone answered | rescue.spec | What your phone answers |
| Ask for a backup after each round | Done | score.spec, rescue.spec | Saving the file on a real iPhone |
| iPhone's tap before the compass, and usable without one | Done by leaving the compass out. The map turns with the hole, and the way to the next tee goes by how you walk | play.spec | |

## 3. Data sources

### Course maps

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Holes, tees, greens, fairways, bunkers, rough, water, trees, buildings and paths from OpenStreetMap | Partly. The 164 South Island courses are in the app. **The North Island isn't built** | link, holes, scene, courses.spec | Whether the map matches the course you stand on |
| Par, stroke index and length, per tee too | Done | scorecard, scorecards | |
| Greens, tees and bunkers linked to holes, and anything unclear flagged | Done | link, holes | |
| 9, 27 and 36 holes, loops played twice, shared greens | Done | round-holes, full-round.spec, map.spec | |
| Fetched by a script, one versioned file a course, no Overpass from the phone, polite and cached | Done | downloads, offline.spec | |
| Credit to OpenStreetMap | Done. On every map and in Settings | downloads.spec, map.spec | |
| Coverage of NZ courses measured first | Done. `reports/nz-courses.csv` has the whole country | | |

### Heights

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Ground and tree heights from the 1 m laser survey | Done | terrain, trees | Trees that have grown or gone since the survey |
| Where there is no survey, say so and fall back to a coarser model with a warning | Partly. It says so, and hills are then left out of the club. The coarse heights are 4 to 5 m out on a hole's climb, which is half a club, so nothing is worked out from them | advice.spec, slope | |
| A small file for offline use | Done. 0.2 to 0.8 MB a course | terrain | |
| No putt reading | Done. Greens show their general tilt, and say what that can't tell you | slopes.spec, short-game.spec | |
| Credit to LINZ | Done | downloads.spec, map.spec | |

### Aerial photos

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Photos from LINZ Basemaps with a key | Partly, and another way. Each course comes with a photo from LINZ's open storage, which needs no key. Your own key adds closer photos while there is a signal | downloads.spec, map.spec | |
| Notice a key that has run out, and say how to fix it | Partly. Tried against a stand-in, **never against LINZ itself** | linz, map.spec | What LINZ says to your key after 90 days |
| Download a course's photo for offline play | Done, for the photo that comes with it. The closer ones from your key aren't kept | downloads.spec, offline.spec | |

### Weather, scorecards and paid sources

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Wind, gusts, temperature, pressure, humidity and rain from Open-Meteo | Partly. Wind, temperature and pressure count towards the club. Gusts are shown. **Humidity and rain are fetched and shown nowhere** | weather, weatherStore | Whether the forecast is anything like the wind where you stand |
| Refresh with a signal, use the forecast hour without | Done. It asks again after half an hour | weatherStore, start.spec, full-round.spec | |
| Always show how old it is | Partly. The sheet behind the club always says. **The board says it only once the forecast is over three hours old** | start.spec, advice.spec | |
| Wind direction is where it comes from, with a test | Done | caddie, weather, calculator.spec | |
| Fast scorecard entry, 18 holes in 2 minutes | Partly. The screen is there and a card takes 100 taps. **Nobody has been timed doing it** | scorecard.spec, scorecard | How long it takes you |
| No scraping of Golf NZ, DotGolf, clubs or other apps | Done | | |
| A `CourseProvider` interface, nothing paid | Done | downloads | |

## 4. Ball flight

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| The point-mass model with the brief's own numbers | Done, not refitted. Landing angles still come out about 4° too shallow | flight, edge | |
| Wind that grows with height, switchable | Done. Off at first | flight, caddie | |
| Launch and spin between the two tour tables by ball speed | Done | flight, edge | |
| My carry gives each club its flight, within 0.5 m | Done | caddie, edge | |
| Gap, sand and lob wedges and the empty cells from loft, marked as estimates | Done | flight | |
| Low, normal or high flight, or launch monitor numbers | Done | caddie, bag.spec | |
| The conditions my distances were measured in | Done | caddie | |
| The ball flown over the real ground | Partly. In a round, yes, where there is a laser survey. On the Shot tab the ground is flat with one height | flight, shot | |
| A rising bank before the top of the flight, a target above it, and "can't reach" | Done | flight, caddie, calculator.spec | |
| Roll from my own total, firmness, landing angle and slope | Done. The amounts are estimates | flight, shot | How far balls run where you play |
| Plays-like, split into height, wind and air | Done. In a round it goes by where the ball stops, not where it lands | caddie, calculator.spec, shot | Whether that feels right up a steep hill |
| Every figure in the test tables | Done | flight, caddie, shot | |
| More carry with more speed, left and right the same, a draw the mirror of a fade | Done | flight | |

## 5. My bag

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Add, edit, reorder and turn off clubs. A warning over 14 | Done | bag.spec, first-run.spec | |
| Name, loft, carry, total, flight, shape, miss, off the ground, from rough | Done | bag.spec | |
| Full, three-quarter and half swings | Done | caddie, bag.spec | |
| Quick setup from two or three clubs, the rest marked until I confirm them | Done | first-run.spec, bag.spec | |
| A gap chart, and every flight in one drawing | Done | charts.spec | |
| Metres, or yards | Done | units-and-screen.spec | |
| Spread from my handicap, then from my own shots | Done | spread, learn, learn.spec | Whether it looks like your scatter |
| More than one bag or player | Done | second-bag.spec | |

## 6. Club recommendation

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Every usable club and swing, about 300 to 500 shots each | Partly. Every one is tried, and only the likeliest few get 400 shots. The rest get fewer, to be quick | smart, spread | |
| Where they finish: green, fairway, rough, bunker, water, trees, out of bounds | Done where it is mapped. The edge of the course counts as trouble too, and is called that | scene, smart | |
| Expected strokes from a table I can edit, marked approximate | Done | strokes, smart.spec | |
| The best club, with an aim point | Done | smart.spec, smart-check | **Whether the clubs make sense to you. This is the biggest open question** |
| Club, swing and aim big and first. Then how far, plays-like and why | Done | advice.spec, clear-view.spec | Reading it in full sun |
| The clubs either side and what they'd do, chance of the green, confidence | Done | smart.spec, advice.spec | |
| The full working and the side view behind a tap | Done | advice.spec, side-view.spec | |
| My typical shot, not my best | Done | spread, smart | |
| Eight lies, with distance, spin and scatter I can change | Done. All start as estimates | lies, advice.spec | Whether the estimates are near |
| The lie guessed from the map, changed in one tap | Done | lies, clear-view.spec | |
| Uphill, downhill and sidehill lies | Done where there is a laser survey. The amounts are estimates | stance | |
| Safe, normal, aggressive | Done | smart, smart.spec | |
| Lay-ups to my favourite distance, away from trouble | Done, once you've put that distance in. Until then the caddie picks | smart, plan | |
| Tee shots: the carry over trouble, where the fairway ends, when driver isn't the club | Done where they are mapped. 103 of the 164 courses have no fairways on the map | tee, plan, plan.spec | |
| Trees: a warning when it won't clear, with a punch or a way round | Done where there is a laser survey. Elsewhere only a warning | trees, side-view.spec | Gaps under branches, which the survey can't see |
| Chip, pitch or bump and run, with a landing spot and roll | Done. All estimates | short, short-game.spec | |
| Poor GPS: say so, and widen the scatter | Done | smart, gps.spec | How good the GPS is on your phone |
| Type in a laser distance. Type in the wind | Done | advice.spec, shot | |
| Never more than the data supports, and what is missing is said | Done | shot, plan.spec, advice.spec | |

## 7. Playing a round

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Nearby courses first, then search and favourites | Done | start.spec, courses.spec, search | |
| Tees, 18, front, back or nine twice, any starting hole, format, handicap, partners | Done | start.spec, setup, full-round.spec | |
| A check before the round: course, download, GPS, weather, battery | Done. iPhones, Firefox and Brave don't tell a web page how full the battery is, and there it says so | start.spec, battery.spec | |
| On arrival: number, par, index, length, strokes I get, shape, climb, hazards, history, notes, a plan | Done | plan.spec, play.spec, stats.spec | |
| A live map, green at the top, photo or drawn, with me, the aim, where it lands and hazards | Done | play.spec, smart.spec, map.spec | |
| Front, middle and back of the green always in view, changing as I walk | Done | play.spec, clear-view.spec | |
| Tap the map for how far to there and on to the green, both adjusted for height | Partly. Both distances, and how far up or down each one is. **Not a plays-like distance** | map.spec, play.spec | |
| Drag the target to plan again. Drag the flag, or pick front, middle, back | Done | play.spec, plan.spec | |
| To reach and to carry each bunker and water | Done, on the sheet behind the club, and in the plan on the tee | hazards, advice.spec | |
| Side view: ground, flight, highest point, landing angle, trees | Done | side, side-view.spec | |
| One big Mark shot button: place, club, lie, conditions, then measured by the next one | Done | play.spec, in-the-hand.spec | Pressing it with a glove on |
| Score on leaving the green or at the next tee, filled in from the marks, then the next hole | Partly. That works on the course. **Away from it the score never opens by itself**, which you found. Being mended with the round screen | full-round.spec, score.spec | Whether it asks at the right moments |
| Knows the hole, doesn't flip, prefers the next, can be changed by hand | Done on simulated walks over 16 real courses | detect, which-hole.spec | **Whether it follows you on your own course** |
| The way to the next tee | Done | play.spec, aim | |
| Undo for everything | Done | replay, recovery.spec | |
| Pause, past holes edited, a hole skipped | Done | play.spec, score.spec | |
| Provisional and dropped balls, a three-minute clock | Done | play.spec, in-the-hand.spec | |
| Pace, and the finish against sunset | Done. The usual time for a round is an estimate | pace, sun | |
| Summary, card, shot map, best and worst holes, backup | Done | score.spec | |
| A practice round from a chair: every hole, tap to move, the club used, shots with my spread | Done | practice.spec, simulate, practice | |

## 8. Competition mode

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| One switch at the start turns off plays-like, heights, clubs, strategy and lies | Done | competition.spec, shot | |
| Shown nowhere, on past holes and by voice too. Locked until the end, and the round stamped | Done. There are no widgets, and the voice says only how far | competition.spec, voice.spec | |
| Tell me to check the local rules | Done | start.spec | |
| Read the current rule before building | Done, on the R&A's own page on 28 December 2026. **It is our reading. No rules official has looked at it** | | Ask your committee before you use it in a competition |

## 9. Scoring and stats

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Stroke play, Stableford, match play, skins and Ambrose, gross and net, up to four | Done | scoring, score.spec, full-round.spec | |
| Course handicap by the formula, marked unofficial | Done | handicap | |
| Fairways, greens, putts, penalties, up and downs, sand saves, by par and by hole | Done. Fairways only where the map has them | facts, summary, stats.spec | |
| Each club: median, scatter, left and right, usual miss, by lie | Done | learn, learn.spec | |
| Learned distances, odd shots out, wind and slope taken off, never without asking | Done, on made-up seasons only | learn, learn.spec | **Whether the first suggestions are right.** They take about five rounds |
| Where I lose shots, against my average and a handicap, with two or three things to practise | Done, on made-up golfers only | lost, lost.spec | Whether it is true of you. It takes 54 holes |
| Trends, and records for each course | Done | summary, records, stats.spec | |
| The caddie's club against my own choice | Done. It takes 30 shots of each | lost.spec | |
| A range session | Done | range, range.spec | |
| JSON and CSV | Done. **Never opened in Excel, Google Sheets or Numbers** | csv, share.spec | |
| A picture of the scorecard to share | Done | cardPicture, share.spec | Sending it from a real phone |

## 10. Course editor

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Tees, hole line, front, middle and back of the green, and outlines of greens, fairways, bunkers, water and out of bounds | Done. Only on courses in the app's list: you can't start one it has never heard of | editor.spec, editor-more.spec, tools, draw | |
| A point marked by standing on it | Done | editor.spec, gps.spec | How close a real phone gets |
| A tee and a green are enough, and the rest switches itself off | Done | scene, plan.spec, play.spec | |
| A score for how complete a course is, with what is missing | Done | completeness | |
| My changes kept apart, and kept through an update | Done | edits, editor.spec, downloads.spec | |
| Courses in and out as GeoJSON | Done | share, editor.spec, editor-more.spec | |

## 11. Look, feel and field use

| The brief asks for | State | Tested in | Only a phone or a course can show |
|---|---|---|---|
| Very large numbers, high contrast, big buttons at the bottom, nothing important behind a gesture | Done, by measuring every screen: letters 4.5 to 1, buttons 44 px or more | layout.spec, clear-view.spec, access.spec | **Sun, a glove, one hand** |
| My club within 3 seconds, with no taps | Done in a browser slowed four times: see Speed | speed.spec, remember.spec | **Timing it from your pocket** |
| Light, dark and a full-sun theme. Never colour alone | Done | units-and-screen.spec, access.spec | Which one you can read at noon |
| A voice, if I want one | Done, off at first. Tried with made-up voices only | voice.spec, speaker, spoken | Whether you can hear it, and what your phone's voices are like |
| Vibration when a shot is marked | Done on Android. iPhones don't let a web page vibrate | voice.spec | Whether you feel it |
| Fully offline after the download | Done | offline.spec, map.spec, full-round.spec | A course with no signal |
| Slower GPS while I stand still or walk between shots | Partly. **Only while the app saves battery**, which you turn on in Settings, or which starts by itself at 30% where the browser gives the level. Brave and iPhones don't, so there it is up to you. It rests the GPS for about a tenth of a round: see Battery | rest, battery, battery.spec | What it saves on a real phone |
| Full accuracy near the ball | Done | rest, battery.spec | |
| The map still when nothing changes | Done. Standing still, it isn't drawn once in 15 seconds | battery.spec, map.spec | |
| Five hours on one charge | Not known. **No round has been played on a real phone.** Take a power bank | | **How much one round uses** |
| A way to measure that | Done. The summary says "Used 38% in 4 h 10 min". Where the browser won't say, you type the level in at the start and the end | battery, battery.spec | |
| GPS averaged while still, an accuracy circle, jumps turned down | Done | fix, gps.spec | |
| Height from the survey, never from GPS | Done | fix, shot | |
| Its own look | Done. The green answer board | | Whether you like it |

## 13. Definition of done

| The brief asks for | State | Where |
|---|---|---|
| Flight tests, and unit tests for coordinates, bearings, wind direction, point in polygon, hole detection, Stableford and handicaps | Done | flight, caddie, geo, weather, detect, scoring, handicap |
| A whole course with fake GPS: tee to green, scoring, moving on, a reload, airplane mode | Done. 18 holes at Wānaka, with no signal from the 6th | full-round.spec |
| The recommendation in under a second on a mid-range phone | UNDER_A_SECOND | speed.spec, advice.spec, smart.spec |
| No lost round data if the app closes, reloads or the phone dies | Done as far as a browser can be killed. **A battery that really dies is untested** | recovery.spec, full-phone.spec, two-tabs.spec, update.spec, rescue.spec |
| A test proving that competition mode shows nothing it shouldn't | Done. It opens every address in the app | competition.spec |
| Works in Chrome on Android and Safari on iPhone | **Not shown.** The tests use Chromium on Linux, with an iPhone's size and name. Safari has never run it | Your phones |
| Credits visible in the app | Done | downloads.spec, map.spec |
| README: setup, publishing, adding a course, the LINZ key, bringing back a backup | Done | README.md |

## Speed

SPEED_TABLE

## Battery

Six real courses were walked by a simulated golfer, with the same GPS errors each time: once with the GPS always on, and once resting as it does while the app saves battery. Times are for a round of 3 h 19 min.

| | GPS always on | Resting |
|---|---|---|
| GPS on | 199 min | 178 min |
| Positions asked for | 11,930 | 10,535 |
| Marked shots, usual error | 4.0 m | 4.1 m |
| 19 marks in 20 within | 7.1 m | 7.1 to 7.2 m |
| Place on the screen 3 seconds after stopping, usual error | 4.1 m | 4.2 m |
| Right hole showing at the tee shot | 104 of 104 | 104 of 104 |
| Shots saved on a wrong hole | 0 of 418 | 0 of 418 |
| The place is new within 2 seconds of a touch | always | 99 times in 100, and 3 seconds at worst |

Walks where the golfer looks for a ball on the next fairway, goes the wrong way, goes back for a club or misses out holes came out the same with and without: the right hole at 94 of 94 tee shots, and 0 of 368 shots on a wrong one. On a phone that is slow to find itself again, it gives up resting. With a poor signal it never rests.

In a browser, two minutes' walk from the tee to the ball:

BATTERY_TABLE

Most of what a round uses is likely the screen, and no test can measure that.

## Not done, in one place

1. The North Island.
2. Any real phone, Safari, Windows or golf course.
3. Bug fixing from your real rounds. That needs you to play some.
4. Humidity and rain aren't shown. The board says how old a forecast is only after three hours.
5. A tap on the map gives distance and climb, not plays-like.
6. The GPS rests only while the app saves battery.
7. How much of the battery a round uses: unknown.

## What you asked for after the brief

| You asked for | State |
|---|---|
| iOS look | Done. layout.spec, access.spec |
| Works open and folded on an iPhone Duo | Done at its sizes. unfolded.spec, play.spec, layout.spec. Never on a real one |
| A slope map for greens | Done. slopes.spec |
| All South Island courses | Done. 164 of them |
| A bigger map in a round, on ordinary phones and the Duo | Built and tested in a browser. Being worked into the new round screen now. big-map.spec |
| A ? button: tap anything on the round screen to see what it means | Built and tested in a browser. Being brought up to date with the new round screen now. explain.spec |
| Averages that say they are averages, so that "0.1 over par" makes sense | Done. statWords, stats.spec |
| A way to say that the ball is in the hole | In work, with the new round screen |
| A round screen that is easier for someone new | In work now: one clear next step, less on the screen, plainer words |
