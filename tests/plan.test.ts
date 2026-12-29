import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { chooseShot } from '../src/caddie/caddie.ts';
import { tuneBag } from '../src/caddie/calculator.ts';
import { firstOf, planHolds, planHole, planLine, type HolePlan, type PlanQuestion } from '../src/caddie/plan.ts';
import { buildScene, surfaceAt } from '../src/caddie/scene.ts';
import type { ShotSetup } from '../src/caddie/shot.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import type { CourseFeature, CoursePack, FeatureKind, Hole } from '../src/course/types.ts';
import { distanceM, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { readPack } from './packs.ts';

function player(handicap: number, carries: Record<string, number>): { bag: Bag; clubs: Club[]; tuned: ReturnType<typeof tuneBag> } {
  const bag: Bag = { id: 'b', name: 'Test', handicap, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
  const clubs = CATALOGUE.filter((c) => carries[c.key]).map((c, i) => ({ ...newClub('b', c, i, c.key, 0), carry: { metres: carries[c.key]!, estimate: false } }));
  return { bag, clubs, tuned: tuneBag(bag, clubs) };
}
const LONG = player(6, { driver: 240, '3w': 220, '5w': 206, '4h': 192, '5i': 178, '6i': 167, '7i': 156, '8i': 145, '9i': 133, pw: 121, gw: 106, sw: 90, lw: 72 });
const USUAL = player(18, { driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71 });
const SHORT = player(30, { driver: 150, '3w': 135, '5h': 120, '6i': 108, '7i': 100, '8i': 91, '9i': 82, pw: 73, sw: 55 });
const SETUP: Omit<ShotSetup, 'from' | 'target'> = { lie: 'tee', wind: null, tempC: 15, pressureHpa: 1013.25, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false };

type More = Partial<Omit<PlanQuestion, 'setup'>> & { setup?: Partial<ShotSetup> };
function ask(course: Course, terrain: Terrain | null, hole: Hole, who: typeof USUAL, { setup, ...more }: More = {}) {
  const scene = buildScene(course, terrain, hole.id)!;
  const flag = hole.green.centre;
  const q: PlanQuestion = {
    setup: { ...SETUP, from: hole.line[0]!, target: flag, ...setup },
    distanceM: hole.lineLengthM, ground: null, climbM: null, altitudeM: null, rough: [], scene: scene.key, flag, strategy: 'normal', strokes: null, favouriteM: null, ...more,
  };
  return { q, scene, plan: planHole(q, scene, who.bag, who.tuned) };
}

// ---- A made-up hole, due north ----

const TEE: LngLat = [169.14, -44.69];
const f = localFrame(TEE);
const at = ([up, right]: XY): LngLat => f.toLngLat([right, up]);
const box = (a: number, b: number, left: number, right: number): XY[] => [[a, left], [b, left], [b, right], [a, right], [a, left]];
const area = (id: string, kind: FeatureKind, ring: XY[]): CourseFeature => ({ id, kind, geometry: { type: 'Polygon', coordinates: [ring.map(at)] } });
function made(length: number, features: CourseFeature[] = []) {
  const hole = {
    id: 'h', number: 1, par: { value: null, source: 'none' }, line: [TEE, at([length, 0])], lineLengthM: length, teeIds: [], fairwayIds: ['fw'], bunkerIds: [], waterIds: [],
    green: { featureId: 'g', centre: at([length, 0]), front: null, back: null, depthM: null },
  } as unknown as Hole;
  const all = [area('fw', 'fairway', box(100, length - 14, -18, 18)), area('g', 'green', box(length - 13, length + 13, -13, 13)), ...features];
  const pack = { id: 'made', builtAt: '', features: all, holes: [hole], loops: [], boundary: [], centre: TEE } as unknown as CoursePack;
  return { course: { id: 'made', pack, edits: [], cards: [], teeSpots: {} } as unknown as Course, hole };
}
const onMade = (length: number, features: CourseFeature[], who = USUAL, more?: More) => {
  const { course, hole } = made(length, features);
  return ask(course, null, hole, who, more);
};
const upTo = (plan: HolePlan | null, shot: number) => f.toXY(plan!.shots[shot]!.to)[1];

describe('a plan on a made-up hole', () => {
  it('open and straight: the longest club, and then whatever is left', () => {
    const { plan } = onMade(340, []);
    expect(plan!.shots.map((s) => s.clubName)[0]).toBe('Driver');
    expect(plan!.shots).toHaveLength(2);
    expect(plan!.warnings).toEqual([]);
    expect(plan!.shots[0]!.note).toBe(`Leaves ${Math.round(plan!.shots[1]!.distanceM)}\u00a0m`);
    expect(plan!.shots[1]!.to).toEqual(at([340, 0]));
    expect(plan!.strokes).toBeGreaterThan(3.5);
    expect(plan!.strokes).toBeLessThan(6);
  });
  it('doesn’t say the last one gets there when it stops short', () => {
    // The driver leaves 200, and the 3-wood stops before the green starts.
    const { plan } = onMade(410, []);
    const last = plan!.shots.at(-1)!;
    expect(last.clubName).toBe('3-wood');
    expect(last.distanceM).toBeGreaterThan(195);
    expect(last.note).toMatch(/^To the flag, usually about 1\d\u00a0m short$/);
    expect(onMade(340, []).plan!.shots.at(-1)!.note).toBeNull();
  });
  it('water where the driver finishes: less club, short of it, and it says why', () => {
    const { plan } = onMade(400, [area('w', 'water', box(192, 260, -70, 70))]);
    expect(plan!.shots[0]!.clubName).not.toBe('Driver');
    expect(upTo(plan, 0)).toBeLessThan(180);
    expect(plan!.shots[0]!.note).toMatch(/^Short of the water, leaves \d+\u00a0m$/);
    expect(plan!.warnings).toEqual([expect.stringMatching(/^Driver brings water (in front|further on) into play$/)]);
  });
  it('water in front of the green on a long hole: the second stops short of it, and not in it', () => {
    const { plan } = onMade(490, [area('w', 'water', box(400, 450, -70, 70))]);
    expect(plan!.shots).toHaveLength(3);
    expect(upTo(plan, 1)).toBeLessThan(390);
    // And the third is a club that carries it.
    expect(plan!.shots[2]!.distanceM).toBeGreaterThan(95);
  });
  it('a favourite distance pulls the lay-up to it', () => {
    const left = (favouriteM: number | null) => onMade(480, [], USUAL, { favouriteM }).plan!;
    for (const m of [75, 100]) {
      const plan = left(m);
      const last = plan.shots.at(-1)!;
      expect(Math.abs(last.distanceM - m), planLine(plan)).toBeLessThan(13);
    }
    expect(left(100).shots.at(-2)!.note).toMatch(/your favourite$/);
    expect(left(100).shots.at(-1)!.distanceM).toBeGreaterThan(left(75).shots.at(-1)!.distanceM + 10);
  });
  it('goes on from the shot on the board, whatever that is', () => {
    const to = at([140, 6]);
    const { plan } = onMade(340, [], USUAL, { first: { clubId: '7i', clubName: '7-iron', size: 'full', to, strokes: 4.9, why: null } });
    expect(plan!.shots[0]).toMatchObject({ clubId: '7i', to: [expect.closeTo(to[0], 7), expect.closeTo(to[1], 7)] });
    expect(plan!.strokes).toBe(4.9);
    expect(plan!.shots[1]!.from).toEqual(plan!.shots[0]!.to);
  });
  it('a target the player picked is where the first one goes', () => {
    const { plan } = onMade(340, [], USUAL, { picked: true, setup: { target: at([155, -10]) } });
    expect(distanceM(plan!.shots[0]!.to, at([155, -10]))).toBeLessThan(12);
    expect(plan!.shots.at(-1)!.to).toEqual(at([340, 0]));
  });
  it('notes are in the player’s units', () => {
    const metres = onMade(340, []).plan!.shots;
    const yards = onMade(340, [], USUAL, { units: 'yards' }).plan!.shots;
    expect(yards[0]!.note).toBe(`Leaves ${Math.round(metres[1]!.distanceM / 0.9144)}\u00a0yd`);
  });
  it('gives nothing in a competition, on the green, or without a club for it', () => {
    expect(onMade(340, [], USUAL, { setup: { competition: true } }).plan).toBeNull();
    expect(onMade(340, [], USUAL, { setup: { lie: 'green' } }).plan).toBeNull();
    expect(onMade(340, [], { ...USUAL, tuned: [] }).plan).toBeNull();
  });
  it('says what it couldn’t know', () => {
    const { plan } = onMade(340, []);
    expect(plan!.missing.join('. ')).toMatch(/Not mapped here: bunkers, water and trees.*No laser heights.*No forecast/);
  });
  it('a wind in the face takes more shots, or longer ones', () => {
    const wind = (fromDeg: number) => onMade(420, [], USUAL, { setup: { wind: { kmh: 30, fromDeg, source: 'forecast' } } }).plan!;
    expect(wind(0).strokes).toBeGreaterThan(wind(180).strokes + 0.2);
    expect(upTo(wind(0), 0)).toBeLessThan(upTo(wind(180), 0) - 20);
  });
});

describe('when a plan still does', () => {
  const { q } = onMade(340, []);
  const first = { clubId: 'driver', clubName: 'Driver', size: 'full' as const, to: at([215, 0]), strokes: 4.5, why: null };
  const was = { ...q, first };
  it('a few steps on the tee', () => {
    expect(planHolds(was, { ...was, setup: { ...q.setup, from: at([4, 2]) }, first: { ...first, to: at([218, 1]), strokes: 4.6 } })).toBe(true);
    expect(planHolds(was, { ...was, setup: { ...q.setup, from: at([30, 0]) } })).toBe(false);
  });
  it('another club, place, wind or unit is another plan', () => {
    expect(planHolds(was, { ...was, first: { ...first, clubId: '3w' } })).toBe(false);
    expect(planHolds(was, { ...was, first: { ...first, to: at([190, 0]) } })).toBe(false);
    expect(planHolds(was, { ...was, units: 'yards' })).toBe(false);
    expect(planHolds(was, { ...was, setup: { ...q.setup, wind: { kmh: 20, fromDeg: 0, source: 'player' } } })).toBe(false);
  });
});

it('reads as one line', () => {
  const s = (clubName: string, size: 'full' | 'half' | 'threeQuarter' = 'full', clubId: string | null = 'x') => ({ clubName, size, clubId }) as HolePlan['shots'][number];
  const say = (...shots: HolePlan['shots']) => planLine({ shots, strokes: 0, warnings: [], missing: [] });
  expect(say(s('Driver'), s('8-iron'))).toBe('Driver, then 8-iron');
  expect(say(s('Driver'), s('3-wood'), s('Sand wedge', 'threeQuarter'))).toBe('Driver, 3-wood, ¾ sand wedge');
  expect(say(s('5-hybrid'), s('Chip or pitch', 'half', null))).toBe('5-hybrid, then chip or pitch');
  expect(say(s('Gap wedge', 'half'))).toBe('Half gap wedge');
});

function open(id: string): { course: Course; terrain: Terrain | null } {
  const pack = readPack(id);
  const file = pack.terrain && readFileSync(new URL(`../data/courses/${pack.terrain.file}`, import.meta.url));
  return { course: buildCourse(pack, [], []), terrain: file && decodeTerrain(new Uint8Array(gunzipSync(file)), pack.terrain!) };
}
describe('on real holes', () => {
  // Water, trees, bunkers, doglegs, hills, no laser, and hardly anything mapped.
  const IDS = ['wanaka-golf-club', 'otago-golf-club', 'clearwater-golf-club', 'jacks-point-golf-course', 'arrowtown-golf-club', 'nelson-golf-club', 'cromwell-golf-club', 'kaituna-golf-club', 'naseby-golf-club'];
  it.each(IDS)('%s: every plan joins up, gets there and stays out of trouble', (id) => {
    const { course, terrain } = open(id);
    course.pack.holes.filter((_, i) => i % 3 === 0).forEach((hole, i) => {
      const who = [LONG, SHORT, USUAL][i % 3]!;
      const { q, scene, plan } = ask(course, terrain, hole, who);
      const say = `${id} ${hole.number}, ${who.bag.handicap}: ${plan && planLine(plan)}`;
      expect(plan, say).not.toBeNull();
      const { shots, strokes } = plan!;
      const longest = Math.max(...who.clubs.map((c) => c.carry!.metres));
      expect(shots[0]!.from, say).toEqual([expect.closeTo(hole.line[0]![0], 7), expect.closeTo(hole.line[0]![1], 7)]);
      expect(shots.at(-1)!.to, say).toEqual(q.flag);
      shots.forEach((s, k) => {
        if (k) expect(s.from, say).toEqual(shots[k - 1]!.to);
        expect(Math.abs(distanceM(s.from, s.to) - s.distanceM), say).toBeLessThan(1);
        expect(who.clubs.some((c) => c.id === s.clubId && c.name === s.clubName) || s.clubId === null, say).toBe(true);
        if (k && k < shots.length - 1) expect(['water', 'out', 'building'], say).not.toContain(surfaceAt(scene, s.to));
      });
      expect(shots.length, say).toBeLessThanOrEqual(Math.ceil(hole.lineLengthM / longest) + 2);
      expect(strokes, say).toBeGreaterThan(shots.length + 0.8);
      const answer = chooseShot(q, scene, who.bag, who.tuned)!;
      expect(shots[0]!.clubId, say).toBe(answer.best.option.clubId);
      // The same plan every time, and the same one when it is told the first shot.
      expect(planHole({ ...q, first: firstOf(answer, q.setup.from) }, scene, who.bag, who.tuned)).toEqual(plan);
    });
  }, 60_000);
  it('trees the survey saw right in front of a tee don’t have anyone hitting a wedge off a long hole', () => {
    const { course, terrain } = open('otago-golf-club');
    for (const number of [13, 14]) {
      const hole = course.pack.holes.find((h) => h.number === number)!;
      for (const who of [LONG, SHORT]) expect(ask(course, terrain, hole, who).plan!.shots[0]!.clubId).toMatch(/^(driver|3w|5w)$/);
    }
  });
});
