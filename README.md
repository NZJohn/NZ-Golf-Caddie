# NZ golf caddie

A golf caddie that runs in your phone's browser. Tell it how far you hit two or three clubs, and it estimates the rest. Then give it the distance, height and wind, and it tells you which club to hit, where to aim and why. It works this out by simulating the flight of the ball with each club.

**Where it's up to:** the club calculator and your bag are built (Phase 1). Course maps, GPS and scoring come later. It has not been tried on a real iPhone, a real Android phone or a Windows PC yet.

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

Open it once with a signal and it should then work without one. To check, go to Settings, Phone check. That page also tests location, keeping the screen on and whether your phone will keep your clubs.

When there's a new version, the app shows an Update button.

## Back up your clubs

Your clubs are stored only on your phone. Go to Settings, Backup, and tap **Save a backup**. Keep the file somewhere other than the phone.

To put a backup on a new phone, install the app, tap **Load a backup** at the bottom of the first screen and pick the file. Your clubs, units and screen colours all come back.

On a phone that already has clubs, go to Settings, Backup, **Load a backup**. That adds what's missing and keeps the newer copy of anything you already have. It never replaces a distance you've confirmed with a guess, and it doesn't change your units or screen colours.

## Run it on a Windows PC

1. Install the LTS version of Node.js from https://nodejs.org. It needs to be version 22 or newer.
2. Open PowerShell in this folder and run:

```powershell
npm install
npm run dev
```

3. Open http://localhost:5173 in Chrome or Edge on the same PC. Press Ctrl+C in PowerShell to stop.

This is for the PC only. Your phone needs the https address above, because browsers block location, installing and offline use on a plain http address.

If PowerShell says that running scripts is disabled, run this once and try again:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app on your PC and updates it as files change |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm test` | Tests the ball flight, club choice, bag, backup and course code |
| `npm run e2e` | Builds the app and tests it in Chromium at phone screen sizes. It isn't a test of Safari |
| `npm run build` | Builds the finished app into `dist` |
| `npm run preview` | Shows that build at http://localhost:4173 |

Before the first `npm run e2e`, download the test browser:

```powershell
npx playwright install chromium
```

## Publish a new version

Push to the `main` branch:

```powershell
git add .
git commit -m "Say what changed"
git push
```

GitHub then runs all the checks and tests. If they pass, it publishes the app. If any fail, the version already online stays up. Watch it under the **Actions** tab on GitHub. To publish again without a change, choose **Publish the app** there, then **Run workflow**.

Two settings on GitHub have to be right, once only:

1. The repository is public. Settings, General, Danger Zone, Change repository visibility.
2. Settings, Pages, Build and deployment, Source is set to **GitHub Actions**.

## Course data

Course files are built for 164 South Island courses. The app doesn't use them yet.

| Command | What it does |
|---|---|
| `npm run audit` | Lists every NZ course in OpenStreetMap with what is mapped and whether LiDAR covers it. Writes `reports/nz-courses.csv` and `reports/SUMMARY.md` |
| `npm run build-course -- wanaka-golf-club` | Builds one course pack in `data/courses`, with a gap report and map in `reports/courses` |
| `npm run build-region -- south-island` | Builds every South Island course and an index, `reports/south-island.md`. Safe to stop and run again. `north-island` works too |
| `npm run check-packs` | Opens every built pack and reports anything broken |

Add `--refresh` to the first three to download OpenStreetMap again instead of using `data/cache`. For the audit that is `npm run audit -- --refresh`.

The course id is the last column of `reports/nz-courses.csv`. Part of a name works if only one course matches, for example `npm run build-course -- "north otago"`.

**To check a course,** open `reports/courses/<course id>.html` in a browser. It draws everything mapped over the ground shape. The `.md` file beside it lists what is missing. `reports/south-island.md` links to all of them.

**If a download fails,** wait ten minutes and run it again. Overpass servers are free, shared and often busy. The script tries four in turn and retries. To use one server only:

```powershell
$env:OVERPASS_URL = "https://overpass-api.de/api/interpreter"
npm run audit
```

## Credits

- Course maps © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [ODbL](https://opendatacommons.org/licenses/odbl/). The files in `data/courses` are made from this data, so the same licence covers reusing it.
- Ground and tree heights from Toitū Te Whenua Land Information New Zealand (LINZ) and survey partners, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped and repacked for this app.
- Inter typeface by The Inter Project Authors, under the SIL Open Font Licence 1.1.

How to update a LINZ key and add a course in the app will be written up in the phases that build them.
