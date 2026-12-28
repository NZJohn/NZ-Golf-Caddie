import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { recommend, tuneBag, type Answer, type Conditions, type TunedBag } from '../src/caddie/calculator.ts';
import { guessLie } from '../src/caddie/lies.ts';
import { adviseShot, groundOf, lineOf, shotQuestion, type ShotAdvice, type ShotSetup } from '../src/caddie/shot.ts';
import { aimWords } from '../src/caddie/words.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import { aimAt, reach, stretchTo, type Stretch } from '../src/round/aim.ts';
import { walk } from '../src/round/simulate.ts';
import { LIES, type Lie } from '../src/round/types.ts';
import { parseWeather, weatherAt } from '../src/round/weather.ts';
import { UNITS } from '../src/ui/units.ts';
import { readPack } from './packs.ts';

const bag: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const CARRY: Record<string, number> = { driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71 };
const clubs: Club[] = CATALOGUE.filter((c) => CARRY[c.key]).map((c, i) => ({ ...newClub('b', c, i, c.key, 0), carry: { metres: CARRY[c.key]!, estimate: false } }));
const tuned = tuneBag(bag, clubs);
/** Runs no further than it carries, so that this is the brief's sum, which counts where the ball lands. */
const seven = tuneBag(bag, [{ ...clubs.find((c) => c.id === '7i')!, carry: { metres: 130, estimate: false }, total: 130 }]);

// ---- Made-up ground ----

const BALL: LngLat = [169.14, -44.69];
const [E0, N0] = toNZTM(BALL);
const SIZE = 900;
/** Ground whose height is given by metres north and east of the ball. The ball is 300 m up, as at Wānaka. */
function land(height: (north: number, east: number) => number, source: 'lidar-1m' | 'contour-8m' = 'lidar-1m'): Terrain {
  const ground = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) ground[row * SIZE + col] = 300 + height(SIZE / 2 - row - 0.5, col + 0.5 - SIZE / 2);
  return {
    meta: { file: '', originE: E0 - SIZE / 2, originN: N0 + SIZE / 2, resolutionM: 1, width: SIZE, height: SIZE, ground: { source, coverage: 1, surveys: [], baseM: 0, unitM: 0.01 }, canopy: null, bytes: 0 },
    ground,
    canopy: null,
  };
}
const level = land(() => 0);
/** Grid north, so that made-up ground lines up with it. */
const ahead = (m: number, right = 0): LngLat => {
  const f = localFrame(BALL);
  const turn = (2.721 * Math.PI) / 180; // how far grid north is from true north here
  return f.toLngLat([m * Math.sin(turn) + right * Math.cos(turn), m * Math.cos(turn) - right * Math.sin(turn)]);
};
const CALM: Omit<ShotSetup, 'from' | 'target'> = { lie: 'fairway', wind: null, tempC: 15, pressureHpa: 1013.25, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false };
const nowhere = { pack: { features: [] } } as unknown as Course;
/** Wind by the way it hits the player: 0 in the face. */
const blowing = (kmh: number, from: number, target: LngLat): ShotSetup['wind'] => ({ kmh, fromDeg: (lineOf(BALL, target) + from) % 360, source: 'forecast' });
interface Ask extends Partial<ShotSetup> {
  on?: Terrain | null;
  with?: TunedBag;
  windKmh?: number;
  from?: never;
  windFrom?: number;
}
function ask(distance: number, { on = level, with: swings = tuned, windKmh = 0, windFrom = 0, ...more }: Ask = {}): ShotAdvice {
  const target = ahead(distance);
  return adviseShot(shotQuestion(nowhere, on, { ...CALM, target, wind: blowing(windKmh, windFrom, target), ...more, from: BALL }), bag, swings);
}
const answerOf = (a: ShotAdvice): Answer & { climbM: number | null; missing: string[] } => {
  if (a.kind !== 'advice') throw new Error(JSON.stringify(a));
  return { ...a.answer, climbM: a.climbM, missing: a.missing };
};

describe('on level ground it agrees with the calculator within a metre', () => {
  it.each([
    ['calm', 0, 0], ['into it', 25, 0], ['behind', 25, 180], ['across', 25, 90], ['a gale across', 45, 270],
  ])('%s', (_, windKmh, windFrom) => {
    for (let distance = 75; distance <= 205; distance += 13) {
      const real = answerOf(ask(distance, { windKmh, windFrom }));
      const typed: Conditions = { distance, height: 0, windKmh, windFromDeg: windFrom, tempC: 15, altitudeM: 0, firmness: 'normal', from: 'ground', aimFor: 'stop', windGrowsWithHeight: false };
      const sum = recommend(bag, tuned, typed);
      if (sum.problem) throw new Error(sum.problem);
      expect(real.best.clubId).toBe(sum.best.clubId);
      for (const k of ['carry', 'finish', 'drift'] as const) expect(Math.abs(real.best[k] - sum.best[k]), `${distance} ${k}`).toBeLessThan(1);
      expect(Math.abs(real.playsLike!.total - sum.playsLike!.total)).toBeLessThan(1);
    }
  });
});

describe('the brief’s plays-like table over real ground, for a 130 m 7-iron', () => {
  // A green that far up or down, with the ground sloping evenly to it from halfway, clear of the ball's flight.
  const hill = (up: number) => land((n) => (n > 118 ? up : n > 90 ? (up * (n - 90)) / 28 : 0));
  it.each([
    ['10 m up', 10, 0, 0, 141], ['10 m down', -10, 0, 0, 120], ['20 m up', 20, 0, 0, 155], ['20 m down', -20, 0, 0, 111],
    ['20 km/h headwind', 0, 20, 0, 148], ['20 km/h tailwind', 0, 20, 180, 123], ['10 m up into 20 km/h', 10, 20, 0, 156],
  ])('%s', (_, up, windKmh, windFrom, want) => {
    const q = shotQuestion(nowhere, hill(up), { ...CALM, from: BALL, target: ahead(130) });
    const sum = recommend(bag, seven, { distance: 130, height: up, windKmh, windFromDeg: windFrom, tempC: 15, altitudeM: 0, firmness: 'normal', from: 'tee', aimFor: 'stop', windGrowsWithHeight: false }, groundOf(q.ground!));
    const p = (sum as Answer).playsLike!;
    expect(Math.abs(p.total - want)).toBeLessThanOrEqual(1.5);
    expect(130 + p.lie + p.elevation + p.wind + p.air).toBeCloseTo(p.total, 6);
  });
});

describe('real ground', () => {
  it('gets the climb and the line right whichever way the shot goes', () => {
    const slope = land((n, e) => 0.05 * n - 0.02 * e);
    for (const [n, e] of [[150, 0], [0, 150], [-100, 80], [-60, -120]] as const) {
      const target = ((): LngLat => ahead(n, e))();
      const q = shotQuestion(nowhere, slope, { ...CALM, from: BALL, target });
      expect(q.climbM!).toBeCloseTo(0.05 * n - 0.02 * e, 1);
      expect(q.distanceM).toBeCloseTo(Math.hypot(n, e), 0);
      expect(q.altitudeM).toBeCloseTo(300, 0);
      // Halfway along and 10 m to the right.
      const d = Math.hypot(n, e);
      const [hn, he] = [n / 2 - (10 * e) / d, e / 2 + (10 * n) / d];
      expect(groundOf(q.ground!)(d / 2, 10)).toBeCloseTo(0.05 * hn - 0.02 * he, 1);
    }
  });
  it('a bank the ball meets while still rising stops it there', () => {
    // 12 m straight up, 40 m out. The woods aren't that high by then, and the irons are.
    const bank = land((n) => (n > 40 && n < 60 ? 12 : 0));
    const known = recommend(bag, tuned, { distance: 178, height: 0, windKmh: 0, windFromDeg: 0, tempC: 15, altitudeM: 0, firmness: 'normal', from: 'tee', aimFor: 'land', windGrowsWithHeight: false });
    expect((known as Answer).best.clubId).toBe('3w');
    const o = answerOf(ask(178, { on: bank, lie: 'tee' }));
    expect(['4h', '5i', '6i']).toContain(o.best.clubId);
    expect(o.verdict).toBe('too-far');
    expect(o.best.carry).toBeGreaterThan(130);
  });
  it('says so when the green is higher than any club gets the ball', () => {
    const cliff = land((n) => (n > 70 ? 40 : 0));
    expect(ask(100, { on: cliff })).toMatchObject({ kind: 'problem', problem: 'cannot-reach-height' });
    expect((ask(100, { on: cliff }) as { climbM: number }).climbM).toBeCloseTo(40, 0);
  });
  it('a long hole that climbs is out of reach, not too high', () => {
    const a = answerOf(ask(400, { on: land((n) => 0.1 * n), lie: 'tee' }));
    expect(a.verdict).toBe('too-far');
    expect(a.best.clubId).toBe('driver');
    expect(a.best.finish).toBeLessThan(205);
  });
  it('runs on down a slope and stops sooner up one', () => {
    const run = (slope: number) => {
      const b = answerOf(ask(200, { on: land((n) => (n > 150 ? slope * (n - 150) : 0)), lie: 'tee' }));
      const d = [b.best, b.longer, b.shorter].find((o) => o?.clubId === 'driver')!;
      return d.finish - d.carry;
    };
    expect(run(-0.08)).toBeGreaterThan(run(0) + 4);
    expect(run(0.08)).toBeLessThan(run(0) - 4);
  });
  it('a lip or a bank right in front of the ball is left to the player’s eye', () => {
    const lip = land((n) => (n > 3 && n < 8 ? 2 : 0));
    expect(answerOf(ask(130, { on: lip })).best.carry).toBeGreaterThan(115);
  });
  it('aims off so the ball comes down on the line, over the ground it really crosses', () => {
    // High ground down the left, where a ball aimed straight would never go but one drifting would.
    const a = answerOf(ask(130, { windKmh: 30, windFrom: 90, on: land((_, e) => (e < -12 ? 25 : 0)) }));
    expect(a.best.drift).toBeLessThan(-14);
    expect(a.best.carry).toBeGreaterThan(110);
  });
});

describe('where it lands', () => {
  const strip = (kind: string, from: number, to: number) => ({ id: `${kind}${from}`, kind, geometry: { type: 'Polygon', coordinates: [[ahead(from, -15), ahead(from, 15), ahead(to, 15), ahead(to, -15), ahead(from, -15)]] } });
  const course = (...features: object[]) => ({ pack: { features } }) as unknown as Course;
  const run = (c: Course) => {
    const { best } = answerOf(adviseShot(shotQuestion(c, level, { ...CALM, lie: 'tee', from: BALL, target: ahead(205) }), bag, tuned.filter((x) => x.club.id === '3w' || x.club.id === '5i')));
    expect(best.clubId).toBe('3w');
    return best.finish - best.carry;
  };
  const full = run(nowhere);
  it('long grass and sand take most of the run off it', () => {
    expect(full).toBeGreaterThan(8);
    expect(run(course(strip('fairway', 90, 230)))).toBeCloseTo(full, 1);
    expect(run(course(strip('fairway', 90, 160)))).toBeCloseTo(full / 4, 1);
    expect(run(course(strip('fairway', 90, 230), strip('bunker', 178, 200)))).toBeCloseTo(full / 4, 1);
    // It runs through 5 m of fairway first.
    expect(run(course(strip('fairway', 90, 185)))).toBeCloseTo(5 + (full - 5) / 4, 0);
  });
  it('is taken to be mown where no fairway is mapped, and between a fairway and its green', () => {
    expect(run(course(strip('green', 215, 240)))).toBeCloseTo(full, 1);
    expect(run(course(strip('bunker', 178, 200)))).toBeCloseTo(full / 4, 1);
    expect(run(course(strip('fairway', 90, 180), strip('green', 186, 230)))).toBeCloseTo(full, 1);
  });
});

describe('without good heights', () => {
  it('is for level ground and says so', () => {
    for (const on of [null, land((n) => n / 10, 'contour-8m')]) {
      const a = answerOf(ask(132, { on }));
      expect(a.climbM).toBeNull();
      expect(a.missing.join()).toContain('hills aren’t counted');
      expect(a.playsLike!.elevation).toBe(0);
    }
  });
  it('off the edge of the survey is the same as having none', () => {
    const half = land((n) => (n > 100 ? NaN : 0));
    expect(answerOf(ask(130, { on: half })).climbM).toBeNull();
    // Past the target it carries on level.
    expect(answerOf(ask(95, { on: half })).climbM).toBe(0);
    // And a hole in the middle, such as a pond, is bridged.
    expect(answerOf(ask(130, { on: land((n) => (n > 40 && n < 80 ? NaN : 0)) })).best.clubId).toBe(answerOf(ask(130)).best.clubId);
  });
  it('says when there is no forecast', () => {
    const a = answerOf(ask(130, { wind: null, tempC: null, pressureHpa: null }));
    expect(a.missing.join()).toContain('wind isn’t counted');
    // The place is 300 m up all the same.
    expect(a.playsLike!.air).toBeLessThan(-0.5);
  });
});

describe('a laser distance', () => {
  it('replaces the measured one and keeps the map’s climb', () => {
    const on = land((n) => (n > 100 ? 8 : 0));
    const a = answerOf(ask(130, { on, laserM: 142 }));
    expect(a.climbM).toBeCloseTo(8, 1);
    expect(ask(130, { on, laserM: 142 }).distanceM).toBe(142);
    expect(Math.abs(a.best.finish - 142)).toBeLessThan(8);
  });
});

describe('lies', () => {
  const from = (lie: Lie, distance: number) => answerOf(ask(distance, { lie }));
  it('deep grass takes more club, and the number says why', () => {
    const good = from('fairway', 135);
    const deep = from('heavyRough', 135);
    expect(good.best.clubId).toBe('7i');
    expect(['4h', '5i']).toContain(deep.best.clubId);
    // More than one club and no more than two: 15% in the deepest rough anyone has measured.
    expect(deep.playsLike!.lie).toBeGreaterThan(14);
    expect(deep.playsLike!.lie).toBeLessThan(26);
    expect(good.playsLike!.lie).toBe(0);
    expect(Math.abs(deep.playsLike!.total - CARRY[deep.best.clubId]!)).toBeLessThan(12);
    expect(deep.spread.side).toBeGreaterThan(good.spread.side * 1.4);
  });
  it('leaves out clubs that can’t be hit from there', () => {
    expect(from('tee', 230).best.clubId).toBe('driver');
    expect(from('fairway', 230).best.clubId).toBe('3w');
    expect(from('lightRough', 230).best.clubId).toBe('4h');
    expect(from('fairwayBunker', 230).best.clubId).toBe('5i');
    const woodsOnly = tuned.filter((x) => x.club.kind === 'driver' || x.club.kind === 'wood');
    expect(ask(150, { lie: 'heavyRough', with: woodsOnly })).toMatchObject({ kind: 'problem', problem: 'no-club-for-lie' });
  });
  it('on and around the green there is no full swing', () => {
    expect(ask(9, { lie: 'green' })).toMatchObject({ kind: 'short', where: 'green' });
    // How far, and never how much it climbs: that would be help with a putt.
    expect(ask(30, { lie: 'green' })).toMatchObject({ kind: 'short', where: 'green', climbM: null });
    expect(ask(22, { lie: 'lightRough' })).toMatchObject({ kind: 'short', where: 'near' });
    expect(ask(18, { lie: 'greensideBunker' })).toMatchObject({ kind: 'short', where: 'bunker' });
    expect(ask(0.3)).toMatchObject({ kind: 'short', where: 'near' });
  });
  it('uses the player’s own figures', () => {
    expect(answerOf(ask(135, { lie: 'heavyRough', effect: { carry: 1, spin: 1, spread: 1 } })).best.clubId).toBe('7i');
  });
  it('sand is never called a chip', () => expect(ask(45, { lie: 'fairwayBunker' })).toMatchObject({ kind: 'short', where: 'bunker' }));
  it('goes by a club as it is now, when something about it other than its carry has changed', () => {
    const only = (change: Partial<Club>) => tuneBag(bag, clubs.filter((c) => c.id === '7i').map((c) => ({ ...c, ...change })));
    const run = (swings: TunedBag) => {
      const { best } = answerOf(ask(125, { lie: 'lightRough', with: swings }));
      return best.finish - best.carry;
    };
    const before = run(only({ total: 134 }));
    expect(run(only({ total: 138 }))).toBeGreaterThan(before * 2);
    expect(answerOf(ask(125, { lie: 'lightRough', with: only({ total: 138, name: 'My seven' }) })).best.name).toBe('My seven');
  });
});

describe('the whole bag, one metre at a time over real ground', () => {
  it.each([['level', 0, 0], ['uphill into it', 0.08, 20], ['uphill with it', 0.1, -20], ['downhill', -0.1, 10]])('plays-like never jumps back or argues with the club: %s', (_, slope, wind) => {
    const on = land((n) => slope * n);
    let last = 0;
    for (let d = 80; d <= 205; d++) {
      const r = ask(d, { on, windKmh: Math.abs(wind), windFrom: wind < 0 ? 180 : 0, lie: 'tee' });
      if (r.kind !== 'advice' || r.answer.verdict !== 'ok' || !r.answer.playsLike) continue;
      const { total } = r.answer.playsLike;
      expect(total).toBeGreaterThan(last - 0.3);
      last = total;
      const usual = tuned.find((x) => x.club.id === r.answer.best.clubId)!.t;
      const nearest = tuned.map((x) => Math.abs(x.t.carry + x.t.roll - total)).sort((a, b) => a - b);
      expect(Math.abs(usual.carry + usual.roll - total), `${d} m, plays ${total}, ${r.answer.best.name}`).toBeLessThanOrEqual(nearest[1]! + 0.5);
    }
    expect(last).toBeGreaterThan(100);
  });
});

describe('in a competition', () => {
  it('the question and the answer hold the distance and nothing the Rules don’t allow', () => {
    const on = land((n) => n / 10);
    const setup: ShotSetup = { ...CALM, from: BALL, target: ahead(140), wind: blowing(20, 0, ahead(140)), competition: true };
    const q = shotQuestion(nowhere, on, setup);
    expect([q.ground, q.climbM, q.altitudeM, q.rough]).toEqual([null, null, null, []]);
    const a = adviseShot(q, bag, tuned);
    expect(Object.keys(a).sort()).toEqual(['distanceM', 'kind']);
    expect(a).toEqual({ kind: 'distance', distanceM: distanceM(BALL, ahead(140)) });
    // Even a question that was put together wrongly.
    const wrong = { ...shotQuestion(nowhere, on, { ...setup, competition: false }), setup };
    expect(Object.keys(adviseShot(wrong, bag, tuned)).sort()).toEqual(['distanceM', 'kind']);
  });
});

describe('real courses', () => {
  const load = (id: string) => {
    const pack = readPack(id);
    const meta = pack.terrain!;
    const terrain = decodeTerrain(new Uint8Array(gunzipSync(readFileSync(new URL(`../data/courses/${meta.file}`, import.meta.url)))), meta);
    return { course: buildCourse(pack, [], []), terrain };
  };
  it.each(['wanaka-golf-club', 'belleknowes-golf-course', 'jacks-point-golf-course'])('%s: a club for every tee shot', (id) => {
    const { course, terrain } = load(id);
    for (const h of course.pack.holes) {
      const a = adviseShot(shotQuestion(course, terrain, { ...CALM, from: h.line[0]!, target: h.green.centre, lie: 'tee', wind: { kmh: 20, fromDeg: 250, source: 'forecast' } }), bag, tuned);
      expect(['advice', 'short'], `${h.number}`).toContain(a.kind);
      if (a.kind !== 'advice') continue;
      expect(a.climbM).not.toBeNull();
      expect(a.answer.verdict === 'ok' ? Math.abs(a.answer.best.past) : 0).toBeLessThan(12);
    }
  });
  it('anywhere to anywhere, in any weather, from any lie: real numbers or a plain no', () => {
    const { course, terrain } = load('queenstown-golf-club');
    let a = 7;
    const n = (lo: number, hi: number) => {
      a = (a * 1103515245 + 12345) & 0x7fffffff;
      return lo + ((hi - lo) * a) / 0x7fffffff;
    };
    const f = localFrame(course.pack.centre);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      // Some are off the course, off the edge of the heights, or on top of each other.
      const from: [number, number] = [n(-900, 900), n(-900, 900)];
      const [far, way] = [n(0, 1) < 0.1 ? 0 : n(0, 330), n(0, 7)];
      const some = <T,>(v: T): T | null => (n(0, 1) < 0.2 ? null : v);
      const setup: ShotSetup = {
        from: f.toLngLat(from), target: f.toLngLat([from[0] + far * Math.sin(way), from[1] + far * Math.cos(way)]), lie: LIES[Math.floor(n(0, 8.99))]!,
        wind: some({ kmh: n(0, 80), fromDeg: n(0, 360), source: 'forecast' as const }), tempC: some(n(-5, 35)), pressureHpa: some(n(900, 1030)), firmness: (['soft', 'normal', 'firm'] as const)[Math.floor(n(0, 2.99))]!,
        windGrowsWithHeight: n(0, 1) < 0.5, laserM: n(0, 1) < 0.2 ? n(5, 300) : null, competition: false, accuracyM: some(n(3, 60)),
      };
      const got = adviseShot(shotQuestion(course, n(0, 1) < 0.1 ? null : terrain, setup), bag, tuned);
      seen.add(got.kind === 'advice' ? got.answer.verdict : got.kind === 'problem' ? got.problem : got.kind);
      const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []);
      expect(numbers(got).every(Number.isFinite), JSON.stringify(setup)).toBe(true);
      if (got.kind !== 'advice') continue;
      const { best, longer, shorter, playsLike: p, verdict } = got.answer;
      expect(best.finish).toBeGreaterThanOrEqual(best.carry);
      expect(best.finish).toBeLessThan(420);
      if (longer) expect(longer.past).toBeGreaterThan(best.past);
      if (shorter) expect(shorter.past).toBeLessThan(best.past);
      if (verdict === 'ok') expect(p, JSON.stringify(setup)).not.toBeNull();
      if (p) expect(got.distanceM + p.lie + p.elevation + p.wind + p.air).toBeCloseTo(p.total, 5);
    }
    for (const kind of ['ok', 'too-far', 'short']) expect(seen).toContain(kind);
  });
  it.each(['queenstown-golf-club', 'otago-golf-club'])('%s: from a forecast’s compass degrees to which way to aim, whichever way the hole faces', (id) => {
    const { course, terrain } = load(id);
    const facing = new Set<number>();
    for (const h of course.pack.holes) {
      const [from, target] = [h.line.at(-2)!, h.green.centre];
      // North, east and right of the line worked out here from latitude and longitude, not with the app's own helpers.
      const [north, east] = [target[1] - from[1], (target[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180)];
      const long = Math.hypot(north, east);
      facing.add((north > 0 ? 2 : 0) + (east > 0 ? 1 : 0));
      for (let deg = 0; deg < 360; deg += 45) {
        const hourly = { time: [0, 3600], wind_speed_10m: [25, 25], wind_direction_10m: [deg, deg], temperature_2m: [15, 15], surface_pressure: [980, 980] };
        const { windKmh, windFromDeg, tempC, pressureHpa } = weatherAt(parseWeather(id, { hourly }, 0), 1_000_000)!;
        const a = adviseShot(shotQuestion(course, terrain, { ...CALM, from, target, lie: 'tee', wind: { kmh: windKmh, fromDeg: windFromDeg, source: 'forecast' }, tempC, pressureHpa }), bag, tuned);
        if (a.kind !== 'advice') continue;
        // The air goes the other way from where a forecast says it comes from.
        const [blowsN, blowsE] = [-Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
        const helps = (blowsN * north + blowsE * east) / long;
        const right = (blowsE * north - blowsN * east) / long;
        const words = aimWords(a.answer.best.drift, UNITS.metres);
        if (Math.abs(right) > 0.3) expect(words, `hole ${h.number}, wind from ${deg}`).toMatch(right > 0 ? /left$/ : /right$/);
        // Up a steep bank a wind from behind flattens the ball into it, and can cost more than it gives.
        if (Math.abs(helps) > 0.5 && Math.abs(a.climbM!) < 8 && a.answer.verdict === 'ok') expect(Math.sign(a.answer.playsLike!.wind), `hole ${h.number}, wind from ${deg}`).toBe(-Math.sign(helps));
      }
    }
    expect(facing.size).toBe(4);
  });
  it.each([['jacks-point-golf-course', 8], ['otago-golf-club', 1]])('%s, hole %i: walking up a hole out of reach, the target stays where the longest club can get', (id, number) => {
    const { course, terrain } = load(id);
    const h = course.pack.holes.find((x) => x.number === number)!;
    let stretch: Stretch | null = null;
    let seen = 0;
    for (const at of walk(h.line, 3)) {
      const lie = guessLie(course, h.id, at, terrain, false).lie;
      const usual = reach(clubs, lie)!;
      // As the round screen does it: ask, move the target, and ask again until it settles.
      for (;;) {
        const far = stretch?.on === lie ? stretch.m : usual;
        const aim = aimAt(h, at, h.green.centre, far);
        const a = adviseShot(shotQuestion(course, terrain, { ...CALM, from: at, target: aim.at, lie, wind: { kmh: 25, fromDeg: 250, source: 'forecast' }, tempC: 12, pressureHpa: 980 }), bag, tuned);
        if (!aim.far || a.kind !== 'advice') break;
        const further = stretchTo(stretch, lie, at, a.distanceM + (a.answer.longer ?? a.answer.best).past, far);
        if (further) {
          stretch = further;
          continue;
        }
        seen++;
        expect(a.answer.verdict, `${Math.round(distanceM(at, h.green.centre))} m out, ${a.answer.best.name} to a target ${Math.round(a.distanceM)} m away`).toBe('ok');
        break;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
  /**
   * Worked out apart from the app: its own map projection and reading of the height files, and its own flight in 2 ms
   * steps by fourth-order Runge-Kutta over the 1 m grid. Carries in metres.
   */
  it.each([
    ['belleknowes-golf-course', 9, [0, 0, 15, 1013.25], { driver: 170.8, '3w': 146.7 }],
    ['belleknowes-golf-course', 3, [25, 225, 8, 990], { driver: 185.2, '3w': 147.6, '4h': 145.8 }],
    ['dipton-golf-club', 9, [15, 180, 12, 1005], { '3w': 145.7, '4h': 139.6, '5i': 129.3 }],
    ['akaroa-golf-club', 3, [30, 45, 20, 1010], { '6i': 121.9, '7i': 115.5, '8i': 107.8 }],
    ['queenstown-golf-club', 14, [10, 300, 5, 975], { driver: 174, '3w': 152.6, '4h': 145.2 }],
    ['te-anau-golf-club', 3, [20, 270, 10, 985], { '7i': 118.3, '8i': 108.3, '9i': 98.7 }],
    ['jacks-point-golf-course', 3, [35, 200, 3, 970], { '3w': 155.4, '4h': 151.5, '5i': 142.3 }],
    ['jacks-point-golf-course', 7, [35, 330, 25, 968], { '6i': 141.3, '7i': 130.3, '8i': 118.4 }],
    ['balclutha-golf-club', 15, [40, 240, 11, 1000], { '4h': 155.5, '5i': 144.1, '6i': 130.8 }],
    ['terrace-downs-golf-resort', 10, [20, 315, 28, 955], { '4h': 191.3, '5i': 177.3, '6i': 165.9 }],
    ['queenstown-golf-club', 17, [12, 90, 0, 980], { driver: 201.8, '3w': 187.4, '4h': 167.1 }],
    ['balclutha-golf-club', 1, [18, 135, 16, 1008], { '4h': 144.9, '5i': 132.9, '6i': 124.3 }],
  ] as [string, number, [number, number, number, number], Record<string, number>][])('%s, hole %i lands where a separate calculation says', (id, number, [kmh, fromDeg, tempC, pressureHpa], carries) => {
    const { course, terrain } = load(id);
    const h = course.pack.holes.find((x) => x.number === number)!;
    const a = answerOf(adviseShot(shotQuestion(course, terrain, { ...CALM, from: h.line[0]!, target: h.green.centre, lie: 'tee', wind: { kmh, fromDeg, source: 'forecast' }, tempC, pressureHpa }), bag, tuned));
    const seen = [a.best, a.longer, a.shorter].filter((o) => o !== null);
    expect(seen.some((o) => o.clubId in carries)).toBe(true);
    for (const o of seen) if (carries[o.clubId]) expect(Math.abs(o.carry - carries[o.clubId]!), o.name).toBeLessThan(0.5);
  });
});
