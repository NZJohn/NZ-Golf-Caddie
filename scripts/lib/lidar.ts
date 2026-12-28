import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff';
import type { Box, LngLat, Polygon, XY } from '../../src/geo/geo.ts';
import { boxOf, pointInRing } from '../../src/geo/geo.ts';
import { cachedText, getText, sleep } from './http.ts';

/**
 * LINZ elevation on the public nz-elevation S3 bucket. No key needed.
 * Verified December 2026: all three datasets share the Topo50 sheet grid.
 */
const BASE = 'https://nz-elevation.s3-ap-southeast-2.amazonaws.com/new-zealand';
export const DATASETS = {
  dem: { url: `${BASE}/new-zealand/dem_1m/2193`, res: 1 },
  dsm: { url: `${BASE}/new-zealand/dsm_1m/2193`, res: 1 },
  contour: { url: `${BASE}/new-zealand-contour/dem_8m/2193`, res: 8 },
} as const;
export type Dataset = keyof typeof DATASETS;

const SHEET_W = 24000;
const SHEET_H = 36000;
/** Topo50 row letters from AS southwards. I and O are never used. */
const ROWS = (() => {
  const letters = [...'ABCDEFGHJKLMNPQRSTUVWXYZ'];
  const all = ['A', 'B', 'C'].flatMap((a) => letters.map((b) => a + b));
  return all.slice(all.indexOf('AS'), all.indexOf('CK') + 1);
})();

export interface Sheet {
  name: string;
  /** Top-left corner. */
  e: number;
  n: number;
}

/** Topo50 sheet containing an EPSG:2193 point, or null when it is off the grid. */
export function sheetAt(e: number, n: number): Sheet | null {
  const col = Math.floor((e - 1084000) / SHEET_W) + 4;
  const row = Math.floor((6234000 - n) / SHEET_H);
  const letters = ROWS[row];
  if (!letters || col < 4 || col > 50) return null;
  return {
    name: letters + String(col).padStart(2, '0'),
    e: 1084000 + (col - 4) * SHEET_W,
    n: 6234000 - row * SHEET_H,
  };
}

const open = new Map<string, Promise<GeoTIFF | null>>();
async function openSheet(ds: Dataset, sheet: Sheet): Promise<GeoTIFF | null> {
  const url = `${DATASETS[ds].url}/${sheet.name}.tiff`;
  let p = open.get(url);
  if (!p) {
    p = (async () => {
      const head = await fetch(url, { method: 'HEAD' });
      // S3 answers 404 or 403 for sheets with no data, such as open sea.
      if (head.status === 404 || head.status === 403) return null;
      if (!head.ok) throw new Error(`HTTP ${head.status} from ${url}`);
      const tiff = await fromUrl(url);
      const [e, n] = (await tiff.getImage()).getOrigin();
      if (e !== sheet.e || n !== sheet.n) {
        throw new Error(`Sheet ${sheet.name} starts at ${e},${n}, expected ${sheet.e},${sheet.n}`);
      }
      return tiff;
    })();
    open.set(url, p);
  }
  return p;
}

export interface Grid {
  /** Top-left corner, EPSG:2193. */
  e: number;
  n: number;
  res: number;
  width: number;
  height: number;
  /** Row by row from the north. NaN means no data. */
  data: Float32Array;
}

/**
 * Read a window at the coarsest stored resolution that is still at least as fine as `maxRes`.
 * A window is dozens of small downloads, so a dropped connection is retried, not fatal.
 */
export async function readGrid(ds: Dataset, box: Box, maxRes: number): Promise<Grid> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await readOnce(ds, box, maxRes);
    } catch (e) {
      if (attempt === 4) throw e;
      open.clear();
      await sleep(2000 * attempt);
    }
  }
}

async function readOnce(ds: Dataset, box: Box, maxRes: number): Promise<Grid> {
  let res: number = DATASETS[ds].res;
  while (res * 2 <= maxRes) res *= 2;
  const e0 = Math.floor(box.minX / res) * res;
  const n0 = Math.ceil(box.maxY / res) * res;
  const width = Math.ceil((box.maxX - e0) / res);
  const height = Math.ceil((n0 - box.minY) / res);
  const out: Grid = { e: e0, n: n0, res, width, height, data: new Float32Array(width * height).fill(NaN) };

  const sheets = new Map<string, Sheet>();
  const e1 = e0 + width * res;
  const n1 = n0 - height * res;
  const xs = [e0, e1 - 1e-6];
  for (let x = Math.ceil(e0 / 12000) * 12000; x < e1; x += 12000) xs.push(x);
  const ys = [n0 - 1e-6, n1];
  for (let y = Math.ceil(n1 / 12000) * 12000; y < n0; y += 12000) ys.push(y);
  for (const x of xs)
    for (const y of ys) {
      const s = sheetAt(x, y);
      if (s) sheets.set(s.name, s);
    }

  for (const sheet of sheets.values()) {
    const tiff = await openSheet(ds, sheet);
    if (!tiff) continue;
    let image: GeoTIFFImage | null = null;
    const count = await tiff.getImageCount();
    for (let i = 0; i < count; i++) {
      const im = await tiff.getImage(i);
      if (Math.abs(SHEET_W / im.getWidth() - res) < res * 0.01) {
        image = im;
        break;
      }
    }
    if (!image) throw new Error(`Sheet ${sheet.name} has no ${res} m level`);
    const nodata = image.getGDALNoData();
    const left = Math.max(0, Math.round((e0 - sheet.e) / res));
    const top = Math.max(0, Math.round((sheet.n - n0) / res));
    const right = Math.min(image.getWidth(), Math.round((e0 - sheet.e) / res) + width);
    const bottom = Math.min(image.getHeight(), Math.round((sheet.n - n0) / res) + height);
    if (right <= left || bottom <= top) continue;
    const rasters = await image.readRasters({ window: [left, top, right, bottom] });
    const band = rasters[0] as Float32Array;
    const w = right - left;
    const offX = Math.round((sheet.e - e0) / res) + left;
    const offY = Math.round((n0 - sheet.n) / res) + top;
    for (let y = 0; y < bottom - top; y++) {
      for (let x = 0; x < w; x++) {
        const v = band[y * w + x]!;
        if (v !== nodata && v > -1000 && v < 5000) out.data[(y + offY) * width + x + offX] = v;
      }
    }
  }
  return out;
}

/** Bilinear height at an EPSG:2193 point. NaN when any neighbour is missing. */
export function sampleGrid(g: Grid, [e, n]: XY): number {
  const x = (e - g.e) / g.res - 0.5;
  const y = (g.n - n) / g.res - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= g.width || y0 + 1 >= g.height) return NaN;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * g.width + x0;
  return (
    (g.data[i]! * (1 - fx) + g.data[i + 1]! * fx) * (1 - fy) +
    (g.data[i + g.width]! * (1 - fx) + g.data[i + g.width + 1]! * fx) * fy
  );
}

export interface Survey {
  region: string;
  title: string;
  from: string;
  to: string;
  polygons: { box: Box; poly: Polygon<LngLat> }[];
}

/** Which LiDAR survey each area came from, and when it was flown. */
export async function loadSurveys(ds: 'dem' | 'dsm', refresh = false): Promise<Survey[]> {
  const url = `${DATASETS[ds].url}/capture-dates.geojson`;
  const { text } = await cachedText(`linz/${ds}-capture-dates.geojson`, () => getText(url), refresh);
  const json = JSON.parse(text) as {
    features: {
      properties: Record<string, string | null>;
      geometry: { type: string; coordinates: unknown } | null;
    }[];
  };
  return json.features
    .filter((f) => f.geometry)
    .map((f) => {
      const polys = (
        f.geometry!.type === 'MultiPolygon' ? f.geometry!.coordinates : [f.geometry!.coordinates]
      ) as Polygon<LngLat>[];
      return {
        region: f.properties["linz:region"] ?? "",
        title: f.properties.title ?? 'Unnamed survey',
        from: f.properties.flown_from ?? '',
        to: f.properties.flown_to ?? '',
        polygons: polys.map((poly) => ({ poly, box: boxOf(poly[0] ?? []) })),
      };
    });
}

export function surveysAt(surveys: Survey[], [lng, lat]: LngLat): Survey[] {
  return surveys.filter((s) =>
    s.polygons.some(
      ({ box, poly }) =>
        lng >= box.minX &&
        lng <= box.maxX &&
        lat >= box.minY &&
        lat <= box.maxY &&
        pointInRing([lng, lat], poly[0]!) &&
        !poly.slice(1).some((hole) => pointInRing([lng, lat], hole)),
    ),
  );
}

export function surveyLabel(s: Survey): string {
  const y0 = s.from.slice(0, 4);
  const y1 = s.to.slice(0, 4);
  const years = y0 && y1 ? (y0 === y1 ? y0 : `${y0}–${y1}`) : 'date unknown';
  return `${s.title.replace(/ LiDAR 1m D[ES]M.*$/, '')} (${years})`;
}
