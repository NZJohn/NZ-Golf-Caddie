/**
 * Which LINZ photo sets cover each course, best first. Read from the public `nz-imagery` storage, which needs no key.
 * The choice is kept in `scripts/photo-sets.json`, so building photos doesn't have to make it again.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CoursePack } from '../../src/course/types.ts';
import { boxOf, pointInPolygon, type LngLat, type Polygon, type XY } from '../../src/geo/geo.ts';
import { toNZTM } from '../../src/geo/nztm.ts';
import { cachedText } from './http.ts';
import { ROOT } from './paths.ts';
import { ask, photoArea, STORAGE } from './photos.ts';
import { pool } from './pool.ts';

const FILE = path.join(ROOT, 'scripts', 'photo-sets.json');
/** Regions with South Island courses in them. North Island ones can be added when those courses are. */
const REGIONS = ['canterbury', 'marlborough', 'nelson', 'otago', 'southland', 'tasman', 'west-coast'];
const OLDEST = 2015;

export interface PhotoSet {
  /** Folder in the storage, such as "otago/queenstown_2026_0.1m". */
  id: string;
  title: string;
  /** First and last day flown, as LINZ gives them. */
  from: string;
  to: string;
  /** Size of one pixel, in metres. */
  detailM: number;
  /** Map scale in the file names, which says how big each file is. */
  scale: number;
  /** Who owns the photos and lets everyone use them. */
  by: string[];
}
export interface PhotoSets {
  sets: Record<string, Omit<PhotoSet, 'id'>>;
  /** Sets to use for each course, best first. Later ones only fill gaps. */
  courses: Record<string, string[]>;
  /** Courses where looking at the photos beat the rule, and why. The choice above follows these. */
  chosenByEye: Record<string, { sets: string[]; why: string }>;
}

export const readSets = async (): Promise<PhotoSets> => JSON.parse(await readFile(FILE, 'utf8')) as PhotoSets;

interface Collection {
  title: string;
  gsd: number;
  'linz:geospatial_category': string;
  extent: { temporal: { interval: [string, string][] } };
  links: { rel: string; href: string }[];
  providers?: { name: string; roles: string[] }[];
  assets?: { capture_area?: { href: string } };
}
export interface Covering extends PhotoSet {
  area: Polygon<XY>[];
}

/** Every recent set of ordinary aerial photos, with the ground it covers. */
export async function allSets(refresh = false): Promise<Covering[]> {
  const text = async (key: string) => (await cachedText(`photos/${key.replace(/\//g, '__')}`, async () => new TextDecoder().decode((await ask(`${STORAGE}/${key}`))!), refresh)).text;
  const catalogue = JSON.parse(await text('catalog.json')) as { links: { rel: string; href: string }[] };
  const keys = catalogue.links
    .filter((l) => l.rel === 'child' && /\/rgb\/2193\/collection\.json$/.test(l.href))
    .map((l) => l.href.replace('./', ''))
    .filter((k) => REGIONS.includes(k.split('/')[0]!) && !/_snc?\d/.test(k));
  const sets = await pool(keys, 8, async (key) => {
    const c = JSON.parse(await text(key)) as Collection;
    const [from, to] = c.extent.temporal.interval[0]!.map((d) => nzDay(d)) as [string, string];
    const scale = Number(c.links.find((l) => l.rel === 'item')?.href.split('_')[1]);
    if (!/aerial-photos/.test(c['linz:geospatial_category']) || Number(to.slice(0, 4)) < OLDEST || !scale || c.gsd > 0.4) return null;
    const folder = key.replace('/rgb/2193/collection.json', '');
    const edge = JSON.parse(await text(`${folder}/rgb/2193/capture-area.geojson`)) as { geometry?: Shape; features?: { geometry: Shape }[] };
    const shapes = edge.features?.map((f) => f.geometry) ?? [edge.geometry!];
    const area = shapes.flatMap((g) => (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) as Polygon<LngLat>[]).map((p) => p.map((r) => r.map(toNZTM)));
    return { id: folder, title: c.title, from, to, detailM: c.gsd, scale, by: (c.providers ?? []).filter((x) => x.roles.includes('licensor')).map((x) => x.name), area };
  });
  return sets.filter((s) => s !== null);
}
type Shape = { type: string; coordinates: unknown };
/** Their times are midnight in New Zealand, written in UTC. */
const nzDay = (utc: string): string => new Date(Date.parse(utc) + 13 * 3600_000).toISOString().slice(0, 10);

/**
 * How recent a set is, less a few years when it is coarse. Lincoln has a bunker in its 2025 photo (0.2 m) that isn't in the
 * sharper 2023 one, so age matters most. The tiles have 0.2 m pixels, so detail finer than about 0.1 m adds nothing.
 */
export function worth(s: PhotoSet): number {
  const [from, to] = [Date.parse(s.from), Date.parse(s.to)];
  const middle = new Date((from + to) / 2).getUTCMonth() + 1;
  const coarse = s.detailM <= 0.1 ? 0 : s.detailM <= 0.15 ? 1 : s.detailM <= 0.2 ? 2 : s.detailM <= 0.25 ? 3 : 4;
  // Low winter sun hides greens in long shadows. A set flown over most of a year is judged by its age alone.
  const winter = middle >= 5 && middle <= 8 && to - from < 150 * 86400_000 ? 1.5 : 0;
  const disaster = /flood|earthquake/.test(s.id) ? 1 : 0;
  return to / (365.25 * 86400_000) + 1970 - coarse - winter - disaster;
}

/** Sets for one course, best first, stopping once they cover it. */
export function setsFor(p: CoursePack, sets: Covering[]): { set: Covering; covers: number }[] {
  const area = photoArea(p);
  const box = boxOf(area.points);
  const near = sets
    .map((set) => {
      const mine = set.area.filter((poly) => {
        const b = boxOf(poly[0]!);
        return b.minX <= box.maxX && b.maxX >= box.minX && b.minY <= box.maxY && b.maxY >= box.minY;
      });
      return { set, inside: area.points.map((q) => mine.some((poly) => pointInPolygon(q, poly))) };
    })
    .map((s) => ({ ...s, covers: s.inside.filter(Boolean).length / area.points.length }))
    .filter((s) => s.covers > 0);
  near.sort((a, b) => worth(b.set) - worth(a.set));
  // A set that covers all of it beats a patchwork, unless one that covers most of it is clearly better.
  const whole = near.find((s) => s.covers > 0.995);
  const most = near.find((s) => s.covers > 0.5);
  const order = whole && worth(most!.set) - worth(whole.set) < 1 ? [whole, ...near.filter((s) => s !== whole)] : near;
  const left = new Set(area.points.keys());
  const out: typeof near = [];
  for (const s of order) {
    const adds = [...left].filter((i) => s.inside[i]);
    if (!adds.length) continue;
    for (const i of adds) left.delete(i);
    out.push(s);
    if (!left.size) break;
  }
  return out;
}

/** Works out the choice for these courses and saves it, keeping the ones made by eye. */
export async function chooseSets(packs: CoursePack[], refresh = false): Promise<PhotoSets> {
  const all = await allSets(refresh);
  const old = await readSets().catch(() => null);
  const byEye = old?.chosenByEye ?? {};
  const courses = { ...old?.courses };
  for (const p of packs) courses[p.id] = byEye[p.id]?.sets ?? setsFor(p, all).map((s) => s.set.id);
  const used = new Set(Object.values(courses).flat());
  const sets = Object.fromEntries(all.filter((s) => used.has(s.id)).map(({ id, area: _, ...rest }) => [id, rest]));
  const lost = [...used].find((id) => !sets[id]);
  if (lost) throw new Error(`LINZ has no photo set called ${lost}`);
  const out = { sets, courses, chosenByEye: byEye };
  await writeSets(out);
  return out;
}

export async function writeSets(s: PhotoSets): Promise<void> {
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  const lines = (o: Record<string, unknown>) => Object.entries(sorted(o)).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  await writeFile(FILE, `{\n  "sets": {\n${lines(s.sets)}\n  },\n  "courses": {\n${lines(s.courses)}\n  },\n  "chosenByEye": {\n${lines(s.chosenByEye)}\n  }\n}\n`, 'utf8');
}
