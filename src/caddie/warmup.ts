/**
 * Gets the smart caddie up to speed before the first real question. A browser makes a worker's code fast only once it has run it,
 * so the first answer of the day took four times as long as the next. There is a moment to spare while the course is being opened,
 * and it goes on a made-up hole. Nothing that comes out of this is ever used.
 */
import type { Bag } from '../bag/model.ts';
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { CourseFeature, CoursePack, Hole } from '../course/types.ts';
import { localFrame, type LngLat, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { TunedBag } from './calculator.ts';
import { chooseShot, type CaddieQuestion } from './caddie.ts';
import { buildScene } from './scene.ts';

const TEE: LngLat = [169.14, -44.69];
const [LONG, WIDE] = [330, 80];

/** Rolling ground with trees both sides, a bunker, a pond and a green: something of everything a real hole can have. */
function madeUp(): { course: Course; terrain: Terrain; hole: Hole } {
  const f = localFrame(TEE);
  const at = (right: number, on: number): LngLat => f.toLngLat([right, on]);
  const round = (x: number, y: number, r: number): LngLat[] => Array.from({ length: 13 }, (_, i) => at(x + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)));
  const shape = (id: string, kind: CourseFeature['kind'], ring: LngLat[]): CourseFeature => ({ id, kind, geometry: { type: 'Polygon', coordinates: [ring] } });
  const box = (x: number, y: number, right: number, on: number): LngLat[] => [at(x, y), at(right, y), at(right, on), at(x, on), at(x, y)];
  const none = { value: null, source: 'none' as const };
  const hole: Hole = {
    id: 'made', number: 1, courseName: null, name: null, par: { value: 4, source: 'osm' }, strokeIndex: none, byTee: {}, line: [at(0, 0), at(8, 200), at(0, LONG)], lineLengthM: LONG,
    green: { featureId: 'green', centre: at(0, LONG), front: null, back: null, depthM: null }, teeIds: [], fairwayIds: ['fairway'], bunkerIds: [], waterIds: [], teeElevationM: null, greenElevationM: null, issues: [],
  };
  const features = [
    shape('fairway', 'fairway', box(-15, 60, 15, LONG - 25)), shape('green', 'green', round(0, LONG, 13)), shape('bunker', 'bunker', round(-20, LONG - 12, 6)), shape('pond', 'water', round(28, 210, 12)),
    shape('wood', 'wood', box(-WIDE, 100, -40, 260)),
  ];
  const pack = { id: 'made', builtAt: '', holes: [hole], features, boundary: [[box(-150, -100, 150, LONG + 100)]] } as unknown as CoursePack;
  // North-west corner of the survey, with room for the margin round a hole.
  const [e, n] = toNZTM(at(-220, LONG + 160));
  const [width, height] = [460, 720];
  const ground = new Float32Array(width * height);
  const canopy = new Float32Array(width * height);
  for (let i = 0; i < ground.length; i++) {
    const [x, y] = [(i % width) - 220, LONG + 160 - Math.floor(i / width)];
    ground[i] = 300 + y * 0.02 + 2 * Math.sin(x / 40) * Math.cos(y / 55);
    if (y > 90 && Math.abs(x) > 35 && (x * 7 + y * 3) % 11 < 5) canopy[i] = 12;
  }
  const meta = { file: '', originE: e, originN: n, resolutionM: 1, width, height, ground: { source: 'lidar-1m', coverage: 1, surveys: [], baseM: 0, unitM: 0.02 }, canopy: { source: 'lidar-dsm-minus-dem', coverage: 1, surveys: [], unitM: 0.25 }, bytes: 0 };
  return {
    hole, terrain: { meta: meta as unknown as Terrain['meta'], ground, canopy },
    course: { id: 'made', pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] },
  };
}

/** In steps, so that a real question can come in between. */
export function* warmUp(bag: Bag, tuned: TunedBag): Generator<undefined, void, undefined> {
  if (!tuned.length) return;
  const { course, terrain, hole } = madeUp();
  const scene = buildScene(course, terrain, hole.id);
  if (!scene) return;
  yield;
  const f = localFrame(TEE);
  const ask = (from: XY, lie: 'tee' | 'fairway'): CaddieQuestion => ({
    setup: { from: f.toLngLat(from), target: hole.green.centre, lie, wind: { kmh: 15, fromDeg: 60, source: 'forecast' }, tempC: 14, pressureHpa: 1000, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false, accuracyM: 5 },
    distanceM: LONG, ground: null, climbM: null, altitudeM: 300, rough: [], scene: scene.key, flag: hole.green.centre, strategy: 'normal', strokes: null, favouriteM: null,
  });
  // A few clubs first: most of the good is done by then, and it is over sooner.
  const full = tuned.filter((x) => x.t.size === 'full');
  chooseShot(ask([4, 190], 'fairway'), scene, bag, full.filter((_, i) => i % 3 === 0));
  yield;
  chooseShot(ask([0, 0], 'tee'), scene, bag, full.slice(0, 5));
}
