# NZ golf caddie

A golf caddie that runs in your phone's browser. Tell it how far you hit two or three clubs, and it estimates the rest. On the course it finds you by GPS and tells you which club to hit, where to aim and why. It works this out by simulating the flight of the ball with each club a few hundred times, over the real ground and in the forecast wind, and seeing what your misses would run into. It keeps the score, and learns from your shots how far you really hit each club.

**Where it's up to:** Phases 1 to 5 are built.

- **Phase 1:** your bag, and a calculator for any shot you type in.
- **Phase 2:** 164 South Island courses to download, with a map, aerial photos, green slopes, scorecards and a map editor.
- **Phase 3:** playing a round, practising one from a chair, and competition mode.
- **Phase 4:** a smarter caddie. It weighs up bunkers, water and trees, allows for the slope you stand on, helps with chips and pitches, and plans each hole.
- **Phase 5:** your statistics and records, where you lose shots, distances learned from your own shots, range mode, and sharing a round.

Phase 6 comes last: the voice, saving battery, and polish.

**What has been tested:** the calculations, and the app in Chromium at phone screen sizes, on GitHub's computers. That includes whole rounds with made-up GPS, one of them with no signal from the 6th hole on.

**What has not been tested:**

- a real iPhone or Android phone, or Safari
- a round on a real course, so the statistics and learned distances have only seen made-up golfers
- how long the battery lasts over a round
- a Windows PC, or a real LINZ key in the app

So take a paper card and a power bank to your first round.

## Put it on your phone

The address is **https://nzjohn.github.io/NZ-Golf-Caddie/**

**iPhone**

1. Open the address in Safari.
2. Tap Share, then Add to Home Screen. Share may be under the ••• button. Leave **Open as Web App** on if you see it.
3. Open it from the new icon, then enter your clubs. Do this in the installed app, not in Safari, because iPhones keep the two apart.

**Android**

1. Open the address in Chrome.
2. Open the menu and tap Install app. Some phones say Add to Home screen.
3. Open it from the new icon.

The app shows these steps too, for the browser it's open in. The first time, it also asks for your clubs and your home course, and offers a practice round. You can skip any of it, and none of it comes back. **Settings, Help** has short answers to the usual questions. In a round, it's under **•••**.

Open it once with a signal and it should then work without one. Courses need downloading first. To check, go to Settings, Phone check. That page also tests location, keeping the screen on and whether your phone will keep your clubs.

When there's a new version, the app shows an Update button. Save a backup before you tap it.

## Courses

1. Tap **Courses**, find one by its name, town or region, and open it.
2. Tap **Download** while you have a signal. A course is about 2 MB on average and 7 MB at most. After that it works with no signal.
3. **Map** shows each hole. Tap anywhere to measure to that spot. **Me** shows where you are, and **Slopes** shows how the green tilts.
4. **Scorecards** is where you type in par, stroke index and lengths off the paper card.
5. **Fix the map** lets you move, add or delete tees, greens, bunkers, water and holes. On a course with no holes, tap **Add hole 1** and place the tee, then the green.

**What's known** on a course's page lists what is missing from its map. "Bunkers not mapped" means that nobody has drawn any, not that there are none.

To give a course to a mate, open **Fix the map** and tap **Share this course, or load one**. They need the same course downloaded, and they see what would change before anything is saved.

## Play a round

Download the course at home, and type in the scorecard if you have one. Without it, the app uses any par and stroke index that the map has.

1. Tap **Play**, then **Start a round**, and pick the course.
2. Check the tees, holes and players. **Before you start** lists anything that needs a look. Then tap **Start round**.
3. If the app asks, tap **Turn on** and let it use your location.
4. Stand at your ball and look at the green board. It shows the club, where to aim, the distance, and how far that distance plays. A moment later it adds the chance of hitting the green, and may change the club for one that keeps you out of trouble.
5. Tap **Mark shot** before you hit. That saves the place, the club and the lie. If you hit a different club, tap **Change** straight after.
6. When you leave the green, the score slides up, filled in from the shots you marked. Put it right and tap **Save, next hole**.
7. After the last hole, tap **Finish the round**, then **Save a backup**.

Other things you may need:

- **Undo** takes back the last thing you did.
- **The lie is wrong:** tap the right one on the green board.
- **You want to aim somewhere else:** tap the spot on the map, then **Aim here**.
- **The GPS is wrong or missing:** tap **•••**, then **Put my ball on the map**.
- **You lost a ball:** tap **•••** for the 3-minute clock, a provisional ball, and penalties.
- **It's on the wrong hole:** tap the hole number and pick the right one.
- **Bunkers and water ahead:** tap the button with two sliders on the green board. It gives the distance to reach each one and to carry it, for those on the map.

### What the caddie tells you

- **On the tee,** a plan for the hole sits over the map: which clubs, and what to watch for. Tap it to see all of it, or tap the cross to put it away. It's always under **•••**.
- **Why this club:** tap the line that says how many hit the green or the fairway, such as "About 60% hit the green". It shows where your shots are likely to finish, the other clubs, and the shot from the side with any trees.
- **Safe, Normal or Aggressive** is at the bottom of that page, and in Settings, Caddie. You can also set the distance you like to leave when the green is out of reach.
- **Around the green,** it says which club, where to land the ball and how far it runs. It never reads a putt.
- **"Not mapped here"** means that the caddie can't see those things, so look before you hit.

The strokes and what a slope does are estimates. So is your scatter, until you've marked enough shots with a club. The trees come from a laser survey that can be a few years old.

A round can be stroke play, Stableford, match play, skins or Ambrose, for up to four players. Handicaps are worked out by the app and aren't official.

A downloaded course needs no signal. The app keeps the screen on during a round, if the phone lets it, because a locked phone gets no GPS. If you lock it, the app finds you again when you unlock it.

### Wind and weather

The wind is a forecast from Open-Meteo for the area, not a measurement at the course, and trees and hills can shelter a hole. To change it, tap the button with two sliders. You can type in a laser distance there too.

The app looks for a new forecast once the last one is half an hour old, if there's a signal. With no forecast, it leaves wind out and says so. It sends Open-Meteo only the course's place, to about a kilometre.

## Your game

Tap **Play**, then **Your game**. It appears once you've finished a round. The green board says the one thing worth knowing first. Under it are your score, fairways, greens, putts, up and downs, sand saves and penalties. Tap a number to see how it has gone over time and the rounds behind it. **Change** picks which rounds count: a time, a course, or competitions only.

- **Where you lose shots** compares your tee shots, shots to the green, shots round the green and putting with a handicap you pick, and gives you up to three things to practise. It needs 54 holes with every shot to the green marked, and your first putt.
- **The caddie's club or yours** shows how often each one worked out.
- **Records** has your best rounds, nines and holes on each course.

Practice rounds don't count. The app says when there's too little to go by, and a number marked "about" is approximate.

### Distances from your own shots

Mark your shots in a round, and the app works out how far each club really goes on a calm day and flat ground. After about 15 good shots over five rounds, it may say "Your 7-iron is averaging 127, not 135" in **My bag**. Tap **Use** or **Keep**. Nothing in your bag changes unless you say so. To see all your shots with a club, open the club in My bag and find **From your shots**.

### At the range

1. Tap **My bag**, **At the range**, then **Start a session**.
2. Pick the club, type how far the ball landed or tap a round number, then tap **Left**, **Straight** or **Right**. A bad one is a **Mishit**.
3. Tap **Finish**. After eight good balls with a club, you can put its distance in My bag.

Range balls fly shorter than good ones, so the app counts them as 5% short. That's an estimate. Change it under **Balls and weather**, or set it to 0 if you hit your own balls.

## Practise from a chair

Tap **Play**, then **Practise from a chair**, and pick a course. **Hit it** plays the club shown, and the ball goes where that club might send it, with some luck. It can hit a tree on the way. On the green, tap **Putt out**. **Show hole** walks you along the hole first.

It works anywhere, so you can try a course before you play it. Practice rounds are marked as practice, and nothing in them counts in your real rounds.

## Competition mode

**Check the local rules first. A committee can ban distance devices completely.**

Turn on **Competition round** when you set up the round. Until the round is finished, it hides these in the whole app:

- plays-like distances, heights, climbs and slopes
- which club to hit, where to aim, the plan for the hole and help around the green
- the shot calculator, practice rounds, and what was suggested in earlier rounds
- Your game, how you've played a hole before, what your shots say about your clubs, and the range

You still get distances, the forecast wind and the score, and you can note the club you hit.

You can't switch it off part way. If you finish the round by mistake, tap **Finished by mistake? Carry on playing**. The card then says when everything was back on.

It follows our reading of Rule 4.3a on the R&A's website in December 2026. No rules official has checked it, and it covers only this app, not the rest of your phone.

## Back up and restore

Everything you put in is stored only on your phone. Go to Settings, Backup, and tap **Save a backup**. Keep the file somewhere other than the phone.

A backup holds your rounds, your range sessions, your bags, clubs and settings, your scorecards, your changes to courses and your favourite courses. It leaves out two things: downloaded courses, because you can download them again, and your LINZ key. Your statistics aren't in it either, because the app works them out again from your rounds.

To put a backup on a new phone, install the app, tap **Load a backup** at the bottom of the first screen and pick the file. Then download your courses again.

On a phone that already has clubs, go to Settings, Backup, **Load a backup**. That adds what's missing and keeps the newer copy of anything you already have. It never replaces a distance you've confirmed with a guess, and it doesn't change your units or screen colours. A club, scorecard, round or change that you deleted after making the backup comes back. Older backups still load, but an older app can't read a newer one.

After each round the app asks you to save a backup.

## Share or save a round

Open a finished round under **Play** and tap **Share or save**. You can get:

- **A picture of the scorecard.** Send it with your phone's own share sheet, or save it. You can put your name on it and leave the other players' names off. It never shows a map or a photo.
- **Holes or shots, for a spreadsheet.** These are CSV files for Excel, Google Sheets or Numbers. Practice rounds aren't in them.
- **The round, for this app.** It loads the same way as a backup, on this phone or another, and has every player's name in it.

For every round at once, tap **Share or save every round** in **Your game**, under **Play**. The app never sends anything by itself.

## Closer photos with a LINZ key

You don't need a key. Each course comes with its own aerial photo, which works with no signal. With a free key from LINZ (Land Information New Zealand), the map can also fetch closer photos while you have a signal.

A LINZ key stops working after 90 days. To put one in, or replace one that has run out:

1. On your phone, open https://basemaps.linz.govt.nz
2. Open the menu, find **API key** and copy it.
3. In the app, go to Settings, Aerial photos. Paste the key and tap **Check and save**.

From about day 80 the app says that the key runs out soon. To take a key off the phone, tap **Remove key** on the same page. None of this has been tried with a real key yet.

The key stays on your phone and is only ever sent to LINZ. Never put it in a file in this folder: the repository is public, and LINZ gives that kind of key for one person's use.

## Run it on a Windows PC

None of this has been run on Windows yet. The commands are written for PowerShell.

1. Install the LTS version of Node.js from https://nodejs.org. It needs to be version 22 or newer. To publish, you also need Git from https://git-scm.com.
2. Open PowerShell in this folder and run:

```powershell
npm install
npm run dev
```

3. Open http://localhost:5173 in Chrome or Edge on the same PC. Press Ctrl+C in PowerShell to stop.

This copy has no aerial photos until you fetch them, see "Aerial photos" below. It is for the PC only. Your phone needs the https address above, because browsers block location, installing and offline use on a plain http address.

If PowerShell says that running scripts is disabled, run this once and try again:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app on your PC and updates it as files change |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm test` | Tests the ball flight, club choice, scoring, rounds, statistics, backup and course code |
| `npm run e2e` | Builds the app and tests it in Chromium at phone screen sizes. It isn't a test of Safari |
| `npm run build` | Checks for type mistakes, then builds the finished app into `dist`, with the courses and any photos you have |
| `npm run preview` | Shows that build at http://localhost:4173. Run `npm run build` first |

Before the first `npm run e2e`, download the test browser:

```powershell
npx playwright install chromium
```

## Publish a new version

If any aerial photo is new or remade, publish the photos first (see "Aerial photos" below). Then push to the `main` branch:

```powershell
git add .
git commit -m "Say what changed"
git push
```

GitHub then runs all the checks and tests. If they pass, it publishes the app to the phones that use it. If any fail, the version already online stays up. Watch it under the **Actions** tab on GitHub. To publish again without a change, choose **Publish the app** there, then **Run workflow**.

To test something without publishing it, push it to a branch whose name starts with `phase-`. GitHub runs only the browser tests there, so run `npm run typecheck`, `npm test` and `npm run check-packs` yourself.

Two settings on GitHub have to be right, once only:

1. The repository is public. Settings, General, Danger Zone, Change repository visibility.
2. Settings, Pages, Build and deployment, Source is set to **GitHub Actions**.

## Course data

Course files are built for 164 South Island courses. The app comes with a list of them and downloads one when you ask for it.

| Command | What it does |
|---|---|
| `npm run audit` | Lists every NZ course in OpenStreetMap with what is mapped and whether LiDAR covers it. Writes `reports/nz-courses.csv` and `reports/SUMMARY.md` |
| `npm run build-course -- wanaka-golf-club` | Builds one course pack in `data/courses`, with a gap report and map in `reports/courses` |
| `npm run build-region -- south-island` | Builds every South Island course, the app's list of them and `reports/south-island.md`. Safe to stop and run again |
| `npm run check-packs` | Opens every built course and reports anything broken. Takes a minute or so if the photos are there too |

Add `--refresh` to the first three to download OpenStreetMap again instead of using `data/cache`. For the audit that is `npm run audit -- --refresh`. PowerShell can swallow the bare `--`. The scripts allow for that, so the commands work either way.

`build-region` also takes `north-island`, but nothing has been built with it yet, and photos for North Island courses need their regions added in `scripts/lib/photo-sets.ts` first.

The course id is the last column of `reports/nz-courses.csv`. Part of a name works if only one course matches, for example `npm run build-course -- "north otago"`.

### Add or rebuild courses

The app's courses come from OpenStreetMap. If a course isn't there, or is only a dot, it has to be drawn there first, at least as an outline. Then:

```powershell
npm run build-region -- south-island --refresh
npm run build-photos
npm run check-packs
```

1. The first line downloads the newest maps, rebuilds every course, adds any new one and updates the app's list.
2. The second makes a photo for each course that has none. Do it on a PC that has the other photos, see "Aerial photos" below. If a course has grown, make its photo again by name.
3. The third checks all of it.

Then publish the photos, and push to `main`. Phones that have a changed course offer to update it. Your own scorecards and changes live on your phone, not in these files, so rebuilding doesn't touch them. If the map has changed something you had changed, the app asks which to keep.

`build-course` is for looking at one course. It doesn't update the app's list, so phones won't be offered the change.

**To check a course,** open `reports/courses/<course id>.html` in a browser. It draws everything mapped over the ground shape. The `.md` file beside it lists what is missing. `reports/south-island.md` links to all of them.

**If a download fails,** wait ten minutes and run it again. Overpass servers are free, shared and often busy. The script tries four in turn and retries. To use one server only:

```powershell
$env:OVERPASS_URL = "https://overpass-api.de/api/interpreter"
npm run audit
```

## Aerial photos

Each course has one photo file. They come from LINZ's open photo storage, which needs no key. All 164 come to about 260 MB, so they aren't kept with the code. They sit in `data/photos` on your PC, and on a branch of their own on GitHub, `course-photos`.

| Command | What it does |
|---|---|
| `npm run build-photos` | Makes a photo for every course that has none in `data/photos`. Safe to stop and run again |
| `npm run build-photos -- wanaka-golf-club` | Makes just this one again |
| `npm run build-photos -- --refresh` | Makes all of them again from the newest photos LINZ has. Downloads about 3 GB |
| `npm run check-packs` | Checks the photos too, if they are in `data/photos` |
| `npm run publish-photos -- --dry-run` | Checks that they are ready to publish, and uploads nothing |
| `npm run publish-photos` | Puts all of them on the `course-photos` branch, replacing what was there |

**On a PC with no `data/photos` folder,** fetch the published photos first. Don't make them all again: that takes a 3 GB download, and any that come out even slightly different would be offered to every phone as an update.

```powershell
git clone --depth 1 --branch course-photos (git remote get-url origin) data/photos
Remove-Item -Recurse -Force data/photos/.git
npm run check-packs -- --photo-files
```

The last line should say that all the photos are here.

**After making photos:**

1. Run `npm run publish-photos`. It needs every course's photo, not only the new one.
2. Then push to `main` as usual, with the changed `data/courses/photos.json` and `scripts/photo-sets.json`.

Do them in that order. Publishing the app stops with an error if a photo it lists is missing or is an older one.

## Credits

- Course maps © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [ODbL](https://opendatacommons.org/licenses/odbl/). The files in `data/courses` are made from this data, so the same licence covers reusing it.
- Ground and tree heights from Toitū Te Whenua Land Information New Zealand (LINZ) and survey partners, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped and repacked for this app.
- Weather by [Open-Meteo.com](https://open-meteo.com/), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Aerial photos from LINZ and the councils named with each photo, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped, scaled, evened out in brightness and repacked for this app.
- The app shows these in Settings, About the numbers, and on every map.
- Inter typeface by The Inter Project Authors, under the SIL Open Font Licence 1.1.
