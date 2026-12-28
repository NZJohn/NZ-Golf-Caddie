# NZ golf caddie

A golf caddie that runs in a phone browser. Phase 0 (data audit) is done, and packs are built for 164 South Island courses. There is no app yet, only the course data tools.

## Set up on Windows

1. Install Node.js 22 or newer from https://nodejs.org (the LTS installer).
2. Open PowerShell in this folder and run:

```powershell
npm install
npm test
```

## Commands

| Command | What it does |
|---|---|
| `npm run audit` | Lists every NZ course in OpenStreetMap with what is mapped and whether LiDAR covers it. Writes `reports/nz-courses.csv` and `reports/SUMMARY.md` |
| `npm run build-course -- wanaka-golf-club` | Builds one course pack in `data/courses`, with a gap report and map in `reports/courses` |
| `npm run build-region -- south-island` | Builds every South Island course and an index, `reports/south-island.md`. Safe to stop and run again. `north-island` works too |
| `npm run check-packs` | Opens every built pack and reports anything broken |
| `npm test` | Unit tests |
| `npm run typecheck` | TypeScript check |

Add `--refresh` to the first three to download OpenStreetMap again instead of using `data/cache`.

The course id is the last column of `reports/nz-courses.csv`. Part of a name works if only one course matches, for example `npm run build-course -- "north otago"`.

## Check a course

Open `reports/courses/<course id>.html` in a browser. It draws everything mapped over the ground shape. The `.md` file beside it lists what is missing. `reports/south-island.md` links to all of them.

## If a download fails

Overpass servers are free, shared and often busy. The script tries four in turn and retries. If all fail, wait ten minutes and run it again. To use one server only:

```powershell
$env:OVERPASS_URL = "https://overpass-api.de/api/interpreter"
npm run audit
```

## Attribution

Course maps © OpenStreetMap contributors, ODbL. Elevation from Toitū Te Whenua LINZ and survey partners, CC BY 4.0.

Deploying, LINZ key updates and restoring a backup will be added in the phases that build them.
