/** Real holes and made-up ones to ask the smart caddie about. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { tuneBag, type TunedBag } from '../src/caddie/calculator.ts';
import type { CaddieQuestion } from '../src/caddie/caddie.ts';
import { buildScene, type Scene } from '../src/caddie/scene.ts';
import { shotQuestion, type ShotSetup } from '../src/caddie/shot.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import type { CoursePack, Hole } from '../src/course/types.ts';
import { dist, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { aimAt, reach } from '../src/round/aim.ts';
import { readPack } from './packs.ts';

export interface Golfer {
  bag: Bag;
  clubs: Club[];
  tuned: TunedBag;
}
export function golfer(handicap: number, carry: Record<string, number>, more: Partial<Club> = {}): Golfer {
  const bag: Bag = { id: 'b', name: 'Test', handicap, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
  const clubs = CATALOGUE.filter((c) => carry[c.key]).map((c, i): Club => {
    const metres = carry[c.key]!;
    const part = (share: number) => (c.kind === 'wedge' ? { metres: Math.round(metres * share), estimate: true } : null);
    return { ...newClub('b', c, i, c.key, 0), carry: { metres, estimate: false }, threeQuarter: part(0.86), half: part(0.68), ...more };
  });
  return { bag, clubs, tuned: tuneBag(bag, clubs) };
}
export const mid = golfer(18, { driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71 });
export const low = golfer(6, { driver: 228, '3w': 207, '3h': 192, '4i': 180, '5i': 170, '6i': 160, '7i': 149, '8i': 137, '9i': 125, pw: 113, gw: 100, sw: 84 });

const courses = new Map<string, { course: Course; terrain: Terrain | null }>();
export function onCourse(id: string): { course: Course; terrain: Terrain | null } {
  let got = courses.get(id);
  if (!got) {
    const course = buildCourse(readPack(id), [], []);
    const meta = course.pack.terrain;
    const terrain = meta && decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${meta.file}`, import.meta.url))), meta);
    courses.set(id, (got = { course, terrain }));
  }
  return got;
}

/** `m` metres along the hole and `right` to the right of it. */
export function spot(hole: Hole, m: number, right = 0): LngLat {
  const f = localFrame(hole.line[0]!);
  const line = hole.line.map(f.toXY);
  for (let i = 1; ; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (m > d && i < line.length - 1) {
      m -= d;
      continue;
    }
    const u: XY = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    return f.toLngLat([a[0] + u[0] * m + u[1] * right, a[1] + u[1] * m - u[0] * right]);
  }
}

export type Asked = Partial<ShotSetup> & Partial<Pick<CaddieQuestion, 'strategy' | 'favouriteM' | 'picked' | 'was' | 'flag' | 'strokes'>> & { who?: Golfer };
/** What the round screen would ask from there. */
export function question(course: Course, terrain: Terrain | null, hole: Hole, scene: Scene, from: LngLat, { who = mid, strategy = 'normal', favouriteM = null, picked, was, flag = hole.green.centre, strokes = null, ...setup }: Asked = {}): CaddieQuestion {
  const lie = setup.lie ?? 'fairway';
  const target = setup.target ?? aimAt(hole, from, flag, reach(who.clubs, lie)).at;
  const q = shotQuestion(course, terrain, {
    wind: { kmh: 0, fromDeg: 0, source: 'forecast' }, tempC: 15, pressureHpa: 1013.25, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false, accuracyM: null, ...setup, from, target, lie,
  });
  return { ...q, scene: scene.key, flag, strategy, strokes, favouriteM, ...(picked && { picked }), ...(was && { was }) };
}
const scenes = new Map<string, Scene>();
export function realHole(id: string, number: number): { course: Course; terrain: Terrain | null; hole: Hole; scene: Scene } {
  const { course, terrain } = onCourse(id);
  const hole = course.pack.holes.find((h) => h.number === number)!;
  const key = `${id} ${number}`;
  if (!scenes.has(key)) scenes.set(key, buildScene(course, terrain, hole.id)!);
  return { course, terrain, hole, scene: scenes.get(key)! };
}

// ---- A made-up hole: due north from the tee, flat, 40 m of fairway either side of nothing much ----

export const TEE: LngLat = [170.2, -45.1];
const frame = localFrame(TEE);
/** Metres up the hole and to the right of it. */
export const up = (m: number, right = 0): LngLat => frame.toLngLat([right, m]);
export const box = (kind: string, from: number, to: number, left: number, right: number, id = `${kind}${from}${left}`) => ({
  id, kind, geometry: { type: 'Polygon' as const, coordinates: [[up(from, left), up(from, right), up(to, right), up(to, left), up(from, left)]] },
});
/** A hole `length` metres long with a round-ish green, and a fairway from 60 m unless told otherwise. */
export function madeUp(length: number, more: object[] = [], { fairway = true } = {}): { course: Course; hole: Hole; scene: Scene } {
  const features = [box('tee', -5, 5, -5, 5, 'tee'), box('green', length - 14, length + 14, -13, 13, 'green'), ...(fairway ? [box('fairway', 60, length - 20, -18, 18, 'fairway')] : []), ...more];
  const hole = {
    id: 'h', number: 1, par: { value: null, source: 'none' }, line: [up(0), up(length)], lineLengthM: length,
    green: { featureId: 'green', centre: up(length), front: null, back: null, depthM: 28 }, teeIds: ['tee'], fairwayIds: fairway ? ['fairway'] : [], bunkerIds: [], waterIds: [],
  } as unknown as Hole;
  const pack = { id: 'made-up', builtAt: '2026', boundary: [], holes: [hole], features, terrain: null } as unknown as CoursePack;
  const course: Course = { id: 'made-up', pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
  return { course, hole, scene: buildScene(course, null, 'h')! };
}
