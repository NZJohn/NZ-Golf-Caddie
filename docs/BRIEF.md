# Build brief: NZ golf caddie web app

You are building me a golf caddie that runs in my phone's browser. I pick a New Zealand course, it follows me hole by hole using GPS, and before each shot it tells me which club to hit, where to aim and why. It works this out by simulating the real flight of each of my clubs over the real terrain, in the current wind, to the target.

Read this whole brief before writing code. Then start with Phase 0 and stop at the end of every phase so I can test it on my phone.

## 1. How I want you to work

- Build in the phases in section 12. Each phase must end in something I can run. Do not start the next phase until I say so.
- At the end of each phase, give me: what works, what doesn't, what to test, and the exact commands or URL to test it.
- If something is ambiguous, pick the sensible option, record it in `DECISIONS.md` and keep going. Only stop to ask if the choice is expensive to undo or costs money.
- Never invent course data. If a par, stroke index, hazard or green position isn't in a source, show it as missing and let me fill it in. A wrong bunker is worse than no bunker.
- Mark every estimated number in the UI as an estimate (default dispersion, lie adjustments, guessed club distances).
- API details below were checked in December 2026. Verify each one with a real request before relying on it, and tell me if anything has changed.
- I'm on Windows. Commands and scripts must work there.
- Keep a `CLAUDE.md` up to date with the architecture, commands and conventions.

## 2. Platform

An installable web app (PWA). One codebase, works on Android and iPhone, no app store.

- React, TypeScript (strict), Vite
- MapLibre GL JS for the map
- Dexie (IndexedDB) for local storage
- vite-plugin-pwa (Workbox) for install and offline
- Vitest for unit tests, Playwright for end-to-end
- Flight simulation in a Web Worker so the UI never stutters
- Node/TypeScript scripts for the course data pipeline
- No backend and no login. All my data stays on my phone, with export and import. Structure storage so sync could be added later.
- Deploy as a static site on a free host with HTTPS (Cloudflare Pages or GitHub Pages). Set this up in Phase 1, because browser GPS only works over HTTPS and I need to test on a real phone early.

Web app limits to design around:

- GPS stops when the screen locks or the tab is in the background. Use the Screen Wake Lock API during a round, re-acquire it on `visibilitychange`, and recover the round exactly where it was if the page reloads.
- The browser can evict storage. Call `navigator.storage.persist()`, and prompt me to export a backup after each round.
- iPhone needs a tap before it allows compass access (`DeviceOrientationEvent.requestPermission`). The app must be fully usable without a compass.

## 3. Data sources

### Course geometry: OpenStreetMap through the Overpass API
- Facility: `leisure=golf_course`. Features: `golf=hole|tee|green|fairway|bunker|rough|pin|water_hazard|lateral_water_hazard`. Also pull water, trees, woods, buildings, paths and cart tracks inside the boundary.
- `golf=hole` is a line from tee to green. `ref` is the hole number. `par`, `handicap` (stroke index) and `dist` are optional, and may have per-tee versions such as `par:red`.
- Greens, tees and bunkers usually aren't linked to a hole number. Assign them by proximity to the hole line and flag anything ambiguous.
- Handle 9-hole courses, 27 and 36-hole clubs, loops played twice from different tees, and shared greens or fairways.
- Fetch at build time with a script, save one versioned file per course, and ship those with the app. Don't call Overpass from the phone. Be polite with rate limits and cache raw responses.
- Attribution required: © OpenStreetMap contributors, ODbL.

**Coverage of NZ courses is unverified and is the biggest risk in this project.** Phase 0 measures it before anything else is built.

### Terrain: LINZ LiDAR elevation
- 1 m bare-earth elevation model (DEM), and a matching surface model (DSM) that includes trees and buildings. DSM minus DEM gives tree height, which I want for "will this clear the trees".
- No-key option: public S3 bucket `s3://nz-elevation/`, national DEM at `new-zealand/new-zealand/dem_1m/2193/`. Cloud Optimised GeoTIFF, LERC compressed, projection EPSG:2193, heights in NZVD2016. `geotiff` on npm can decode LERC. Find the matching DSM path in the bucket's STAC metadata.
- Alternative: LINZ Basemaps Terrain-RGB tiles, `https://basemaps.linz.govt.nz/v1/tiles/elevation/WebMercatorQuad/{z}/{x}/{y}.png?api={KEY}&pipeline=terrain-rgb`, and `elevation-dsm` for the surface model. Height = -10000 + (R x 65536 + G x 256 + B) x 0.1.
- LiDAR covers most of NZ but not all. If a course has none, say so clearly and fall back to a coarser elevation model with a warning.
- The pipeline crops DEM and tree height to each course plus a margin and packs them into a small file for offline use.
- Stated vertical accuracy is ±0.2 m. That is good for shot elevation and general green tilt. It is **not** good enough to read putts, so don't build a putt-break feature that implies it is.
- Attribution: LINZ, CC BY 4.0.

### Aerial photos: LINZ Basemaps
- `https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp?api={KEY}`
- Standard keys are free but expire after 90 days. Developer keys don't expire and are requested by email from LINZ. Put the key in config, detect an expired key and tell me how to fix it.
- Let me download a course's tiles for offline play, within LINZ's rate limits.

### Weather: Open-Meteo
- Free for non-commercial use, no key. Get wind speed, direction and gusts at 10 m, temperature, surface pressure, humidity and rain for the course.
- Refresh during the round when there's signal, use the forecast hour otherwise, and always show how old the reading is.
- Wind direction means where the wind comes **from**. Write a test for this, it's an easy bug.

### Scorecards
- Par, stroke index, tee lengths, course rating and slope usually won't be in OSM. Give me a fast scorecard entry screen per course (hole by hole grid, 2 minutes for 18 holes).
- Do not scrape Golf NZ, DotGolf, club websites or other golf apps.

### Optional paid source
- Put course data behind a `CourseProvider` interface so a commercial source such as Golf Intelligence can be added later. Don't sign up for or integrate anything paid.

## 4. Ball flight engine

This is the core of the app. Build it as a pure, fully tested TypeScript module with no UI dependencies.

### Model
3D point-mass simulation with drag, lift from spin, gravity, wind and air density.

- Mass 0.04593 kg, radius 0.02135 m, g 9.81
- `u` = ball velocity minus wind velocity. `S = min(radius x spin / |u|, 0.6)`, spin in rad/s
- `Cd = 0.225 + 0.292 x S`
- `Cl = 0.443 x S / (0.153 + S)`
- Spin decay `exp(-t / 60)`
- Force coefficient `0.5 x airDensity x area x |u| / mass`. Drag acts against `u`. Lift acts perpendicular to `u` and to the spin axis. Tilt the spin axis for draw and fade.
- Midpoint integration, 0.01 s step. Air density from surface pressure and temperature, 1.225 kg/m³ as the default.
- Optional: increase wind with height using a log profile. Keep it switchable, because the tests below use uniform wind.

I fitted these coefficients to the published Trackman tour averages. Average carry error is 1.4% across 23 clubs (worst 5%, PGA driver). Known bias: landing angles come out about 4 degrees too shallow. You may refit to improve it, but only if every test still passes or you explain the change.

### Natural trajectory for each club
Trackman averages: ball speed (mph), launch (degrees), spin (rpm), carry (m).

| Club | LPGA | PGA Tour |
|---|---|---|
| Driver | 140 / 13.2 / 2611 / 199 | 167 / 10.9 / 2686 / 251 |
| 3-wood | 132 / 11.2 / 2704 / 178 | 158 / 9.2 / 3655 / 222 |
| 5-wood | 128 / 12.1 / 4501 / 169 | 152 / 9.4 / 4350 / 210 |
| 7-wood | 123 / 12.7 / 4693 / 159 | - |
| Hybrid | - | 146 / 10.2 / 4437 / 206 |
| 3-iron | - | 142 / 10.4 / 4630 / 194 |
| 4-iron | 116 / 14.3 / 4801 / 155 | 137 / 11.0 / 4836 / 186 |
| 5-iron | 112 / 14.8 / 5081 / 147 | 132 / 12.1 / 5361 / 177 |
| 6-iron | 109 / 17.1 / 5943 / 139 | 127 / 14.1 / 6231 / 167 |
| 7-iron | 104 / 19.0 / 6699 / 129 | 120 / 16.3 / 7097 / 157 |
| 8-iron | 100 / 20.8 / 7494 / 119 | 115 / 18.1 / 7998 / 146 |
| 9-iron | 93 / 23.9 / 7589 / 109 | 109 / 20.4 / 8647 / 135 |
| PW | 86 / 25.7 / 8403 / 98 | 102 / 24.2 / 9304 / 124 |

### Calibrating to me
For each club I enter a carry distance. Interpolate launch and spin between the two columns by ball speed, then solve for the ball speed that reproduces my carry on flat ground with no wind. That gives every club its own realistic trajectory from one number. Then:

- Gap, sand and lob wedges, and the missing table cells, need estimated launch and spin based on loft. Mark them as estimates.
- Per-club trajectory setting: low, normal or high. Advanced users can type launch, spin and ball speed from a launch monitor instead.
- Let me say what conditions my distances were measured in (default 15°C, sea level), so a cold morning or an inland course at altitude adjusts from the right baseline.

### Landing and roll
- Fly the ball over the real DEM and stop where it meets the ground. Do not just apply a "1 m up equals 1 m longer" rule. Steep landings and shallow landings react differently to slope, and that's the point of simulating it.
- Handle the ball hitting a rising slope before its apex, and the target being higher than the apex. Return "can't reach", never a made-up number.
- Roll: use my own total minus carry if I entered both, otherwise a per-club default. Scale by ground firmness (soft, normal, firm), landing angle and the slope of the ground where it lands.
- "Plays like" distance = the flat, no-wind carry that would produce the same result. Break it down into elevation, wind and air so I can see each part.

### Required tests
Uniform wind, tolerance ±1 m.

| Shot | Flat carry | Apex | Target 10 m up | 10 m down | 20 km/h headwind | 20 km/h tailwind | 20 km/h crosswind drift | Air density 1.15 |
|---|---|---|---|---|---|---|---|---|
| Driver 140 mph, 13.2°, 2611 | 196.7 | 24.3 | -15.6 | +12.4 | -16.0 | +10.9 | 14.2 | +3.7 |
| 7-iron 104 mph, 19.0°, 6699 | 129.3 | 22.5 | -12.1 | +9.8 | -13.9 | +7.7 | 12.0 | +3.2 |
| PW 86 mph, 25.7°, 8403 | 98.0 | 20.0 | -11.7 | +9.2 | -11.4 | +6.9 | 9.3 | +2.1 |

Plays-like for a 130 m target with a 7-iron, ±1.5 m: 10 m up = 141, 10 m down = 120, 20 m up = 155, 20 m down = 111, 20 km/h headwind = 148, 20 km/h tailwind = 123, 10 m up into a 20 km/h headwind = 156.

Also test: carry increases with ball speed, zero wind is symmetrical left and right, a draw and a fade mirror each other, and calibrating then simulating returns my entered carry within 0.5 m.

## 5. My Bag

- Add, edit, reorder and disable clubs. Warn at more than 14.
- Per club: name, loft, carry, total (optional), trajectory, usual shape (straight, draw, fade), usual miss, and whether I'm willing to hit it off the ground (driver) or from rough.
- Partial swings: full, three-quarter and half distances for wedges and short irons.
- Quick setup: enter two or three clubs and the rest are estimated, clearly marked until I confirm them.
- Gapping chart showing gaps and overlaps, and a trajectory chart with all clubs overlaid.
- Metres by default, yards as an option.
- Spread per club, seeded from my handicap as an estimate and replaced by my real shots over time.
- Multiple bags or player profiles, for lending the app to a mate.

## 6. Club recommendation

For the current shot:

1. Take my position, lie, target, terrain, wind and air.
2. Simulate every usable club and swing over the DEM.
3. Apply my spread around the result (Monte Carlo, about 300 to 500 shots per option) and see where shots finish: green, fairway, rough, bunker, water, trees or out of bounds.
4. Score each option by expected strokes to finish the hole, using a simple editable table by distance and lie, labelled as approximate.
5. Recommend the best option, with aim point.

What I see:

- **Big and first:** club, swing and aim. For example "7-iron, full. Aim 4 m left of the flag."
- **Then:** actual distance, plays-like distance, and a one-line reason such as "128 m, plays 141. Uphill 6 m and into the wind."
- **Then:** the next club up and down with what each would do ("8-iron finishes 9 m short, front bunker in play"), chance of hitting the green, and confidence.
- **On tap:** full breakdown and the side-on trajectory view.

Rules for the recommendation:

- Use my typical shot, not my best one.
- Lie options: tee, fairway, light rough, heavy rough, fairway bunker, greenside bunker, bare ground, under trees. Each has editable distance, spin and spread adjustments, seeded as estimates. Guess the lie from the map polygons and let me change it in one tap.
- Uphill, downhill and sidehill lies: read the slope from the DEM where I'm standing, and adjust launch and curve.
- Strategy setting: safe, normal, aggressive.
- Lay-ups: for shots I can't reach, plan to my favourite wedge distance and avoid hazards.
- Tee shots: show the carry over each hazard and the distance until I run out of fairway. Say when driver isn't the smart club.
- Trees: check the flight against tree heights and warn when the ball won't clear, with the punch or go-around option.
- Around the green: suggest chip, pitch or bump-and-run with a landing spot and roll.
- If GPS accuracy is poor, say so and widen the uncertainty.
- Let me type a laser rangefinder distance to override GPS.
- Let me override the wind, since trees and valleys shelter a hole.
- Never recommend something the data can't support. Say what's missing.

## 7. Playing a round

**Start:** nearby courses first, then search and favourites. Pick tees, holes (18, front 9, back 9, or a 9-hole course twice), starting hole for shotgun starts, format, handicap and playing partners. Run a pre-round check: course data complete, offline pack downloaded, GPS OK, weather loaded, battery level if available.

**On each hole:**

- Overview when I arrive: number, par, stroke index, length, shots I receive, shape, elevation change, main hazards, my history on this hole, my own notes, and a suggested plan from tee to green with a club for each shot.
- Live map, rotated so the green is at the top, on aerial or a clean drawn style. Shows me, the aim line, landing area, spread ellipse and hazards.
- Front, centre and back of the green, always visible and updating as I walk.
- Tap anywhere on the map for the distance to it and from it to the green, both adjusted for elevation. Drag the target to replan.
- Drag the flag to today's pin position, or pick front, middle or back.
- Distances to reach and to carry each bunker and water hazard.
- Side view: terrain profile, ball flight, apex, landing angle and tree clearance.
- One large "Mark shot" button. It saves position, club (prefilled with the recommendation), lie and conditions, and measures the shot when I mark the next one.

**Moving on:** when I leave the green or reach the next tee, show score entry (score, putts, penalties, prefilled from marked shots), then go to the next hole. Detect holes automatically but don't flip between neighbouring fairways: require sustained evidence, prefer the next hole in order, and always let me change hole manually. Show the direction to the next tee.

**Also during the round:** undo for everything, pause and resume, edit past holes, skip a hole, provisional and dropped balls, a 3-minute lost ball timer, pace of play, and an estimated finish time against sunset.

**Finish:** summary, scorecard, shot map, best and worst holes, and a backup prompt.

### Practice round simulator
A mode where I play any course from my desk with a fake GPS position. I can step through every hole, tap to move, use the recommended club, and have shots land with my spread. It needs to work for planning before a round and it is also your main testing tool.

## 8. Competition mode

Rule 4.3a allows distance and direction in play, but not measuring elevation change or getting a recommended line or club. This app does exactly those things, so:

- One switch at round start turns off plays-like distances, elevation, club recommendations, strategy, and lie and shot suggestions. Only straight-line distances, scoring and shot recording stay.
- While it's on, these can't be shown anywhere, including widgets, voice and past-hole screens. Lock it until the round ends and stamp the round as played in competition mode.
- Tell me to check the local rules, since a committee can ban distance devices completely.
- Check the current wording on randa.org before building, including what it says about wind information and club distances recorded during the round.

## 9. Scoring and stats

- Stroke play, Stableford, match play, skins and Ambrose, gross and net, up to 4 players.
- Course handicap = index x (slope / 113) + (course rating - par). Label any handicap figure as unofficial.
- Track fairways, greens in regulation, putts, penalties, up and downs, sand saves, and scoring by par and by hole.
- Club performance: median carry, spread, left/right bias and typical miss, by club and by lie.
- Learned distances: after enough good shots, suggest an update to my bag ("your 7-iron is averaging 127, not 135"). Remove outliers, correct for wind and slope using the flight engine, and never change my numbers without asking.
- Where I lose shots: driving, approach, short game or putting, compared with my own average and a target handicap. Turn it into two or three things to practise.
- Trends over time, records per course, and how often the recommended club worked out compared with my own choice.
- Range session mode for logging club distances.
- Export to JSON and CSV. Shareable scorecard image.

## 10. Course editor

Many NZ courses will be missing holes or details, so this has to be good.

- On the aerial photo: place tees, draw the hole line, tap front, centre and back of the green, and outline greens, fairways, bunkers, water and out of bounds.
- Walk-and-mark: record a point by standing on it.
- Minimum playable hole is a tee and a green centre. Everything else is a bonus, and features that need missing data switch themselves off.
- Completeness score per course, showing exactly what's missing.
- My edits are kept separately and survive course data updates.
- Import and export as GeoJSON so I can share courses.

## 11. Look, feel and field use

- Built for sunlight, one hand and a glove: very large numbers, high contrast, big buttons at the bottom, nothing important behind a gesture.
- I should get my club within 3 seconds of taking out the phone, with no taps.
- Light, dark and a maximum contrast outdoor theme. Don't rely on colour alone.
- Optional voice readout ("7-iron, plays 141, aim left edge") and vibration when a shot is marked.
- Fully offline after the course pack is downloaded. Many courses have poor signal.
- Battery: lower GPS frequency when I'm standing still or walking between shots, high accuracy near the ball, and pause map rendering when nothing changes. Target a 5-hour round on one charge and give me a way to measure it.
- GPS: average readings while I'm still, show the accuracy circle, reject jumps. Get my height from the DEM at my position, **never** from GPS altitude, which is far too noisy.
- Give it its own visual identity. Avoid a generic dashboard look.

## 12. Phases

**Phase 0: data audit and plan.** Write a script that lists every NZ golf course in OSM and reports, for each, how many holes are mapped, how many have par, how many have greens, tees and bunkers, and whether LiDAR covers it. Output a CSV and a summary. Build complete packs for Wānaka Golf Club and Otago Golf Club (Balmacewen, Dunedin) as far as the data allows, and tell me exactly what's missing. Then propose the architecture, data model and any changes to this plan. Stop.

**Phase 1: engine and bag.** Flight engine with all tests passing, My Bag, charts, and a simple calculator screen (distance, elevation, wind in, club out). Deployed to HTTPS and installable on my phone. Stop.

**Phase 2: courses.** Data pipeline, course list and search, map, course editor, scorecard entry, offline packs. Stop.

**Phase 3: playable round.** GPS, hole-by-hole flow, green distances, basic recommendation with plays-like, shot marking, scoring, simulator and competition mode. This is the first version I'll take to a course, so reliability matters more than features. Stop.

**Phase 4: smart caddie.** Spread and hazard simulation, strategy, lay-ups, tree clearance, side view, sloping lies, short game, hole plans. Stop.

**Phase 5: stats and learning.** Section 9 in full, range mode, exports. Stop.

**Phase 6: polish.** Voice, themes, battery, accessibility, onboarding, performance and bug fixing from my real rounds. Stop.

**Ideas for later, don't build:** smartwatch, live sharing with playing partners, Bluetooth rangefinders, shot detection, cloud sync.

## 13. Definition of done

- All flight engine tests pass, plus unit tests for coordinate conversion, bearings, wind direction, point-in-polygon, hole detection, Stableford and handicap maths.
- A Playwright test plays all holes of a seeded course with fake GPS, including tee to green, scoring, auto-advance, a mid-round reload and airplane mode.
- Recommendation appears in under 1 second on a mid-range phone.
- No lost round data if the app is closed, reloaded or the phone dies mid-round.
- Competition mode has a test proving that no restricted information is rendered.
- Works in current Chrome on Android and Safari on iPhone.
- Data attributions are visible in the app.
- README covers setup, deploying, adding a course, updating the LINZ key and restoring a backup.

Start with Phase 0 now.
