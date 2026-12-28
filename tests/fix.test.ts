import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { averageSpot, freshness, isRough, positionFilter, whereOnCourse, type Position, type Reading } from '../src/course/fix.ts';
import { distanceM, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import type { CoursePack } from '../src/course/types.ts';

const TEE: LngLat = [169.14, -44.69];
const ground = localFrame(TEE);
const START = 1_800_000_000_000;

/** Repeatable normally distributed numbers. */
function noise(seed: number): () => number {
  let a = seed;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

interface Sky {
  accuracyM?: number;
  /** Phones differ: some give a speed with each reading. */
  speed?: boolean;
}
interface Step {
  reading: Reading;
  truth: LngLat;
}
/**
 * One reading a second along a path in metres. The error is mostly the lasting kind real GPS has
 * (it wanders over about 40 seconds), with a little that is fresh each time.
 */
function simulate(seed: number, length: number, path: (t: number) => XY, { accuracyM = 5, speed = false }: Sky = {}): Step[] {
  const n = noise(seed);
  const sigma = accuracyM / 1.515; // the size that puts two readings in three inside accuracyM
  const lasting = sigma * Math.sqrt(0.85);
  const fresh = sigma * Math.sqrt(0.15);
  const keep = Math.exp(-1 / 40);
  let e: XY = [n() * lasting, n() * lasting];
  return Array.from({ length: length + 1 }, (_, t) => {
    const p = path(t);
    const [a, b] = [path(t - 0.5), path(t + 0.5)];
    const at = ground.toLngLat([p[0] + e[0] + n() * fresh, p[1] + e[1] + n() * fresh]);
    e = [e[0] * keep + n() * lasting * Math.sqrt(1 - keep ** 2), e[1] * keep + n() * lasting * Math.sqrt(1 - keep ** 2)];
    return {
      truth: ground.toLngLat(p),
      reading: { at, accuracyM, time: START + t * 1000, speed: speed ? Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) + n() * 0.15) : null },
    };
  });
}

const at = (sorted: number[], part: number): number => sorted[Math.floor(sorted.length * part)]!;
interface Result {
  before: { typical: number; bad: number; jitter: number };
  after: { typical: number; bad: number; jitter: number };
  still: number;
  /** How often the player really was inside the circle. */
  inside: number;
}
/** Two hundred goes at the same path. Counts from ten seconds in. */
function measure(length: number, path: (t: number) => XY, sky?: Sky): Result {
  const before: number[] = [];
  const after: number[] = [];
  const hopBefore: number[] = [];
  const hopAfter: number[] = [];
  let still = 0;
  let inside = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const filter = positionFilter();
    let last: { raw: XY; out: XY } | null = null;
    simulate(seed, length, path, sky).forEach(({ reading, truth }, t) => {
      const p = filter.add(reading)!;
      if (t < 10) return;
      const here = localFrame(truth);
      const raw = here.toXY(reading.at);
      const out = here.toXY(p.at);
      before.push(Math.hypot(...raw));
      after.push(Math.hypot(...out));
      if (last) {
        hopBefore.push(Math.hypot(raw[0] - last.raw[0], raw[1] - last.raw[1]));
        hopAfter.push(Math.hypot(out[0] - last.out[0], out[1] - last.out[1]));
      }
      last = { raw, out };
      if (p.still) still++;
      if (Math.hypot(...out) <= p.accuracyM) inside++;
    });
  }
  const sum = (e: number[], hops: number[]) => {
    e.sort((a, b) => a - b);
    hops.sort((a, b) => a - b);
    return { typical: at(e, 0.5), bad: at(e, 0.95), jitter: at(hops, 0.5) };
  };
  const count = after.length;
  return { before: sum(before, hopBefore), after: sum(after, hopAfter), still: still / count, inside: inside / count };
}
const report = (name: string, r: Result) =>
  console.log(
    `${name}: typical error ${r.before.typical.toFixed(1)} -> ${r.after.typical.toFixed(1)} m, worst in 20 ${r.before.bad.toFixed(1)} -> ${r.after.bad.toFixed(1)} m, ` +
      `twitch ${r.before.jitter.toFixed(2)} -> ${r.after.jitter.toFixed(2)} m, still ${Math.round(r.still * 100)}%, inside the circle ${Math.round(r.inside * 100)}%`,
  );

describe('standing on a tee', () => {
  it.each([false, true])('settles down and never gets worse (speed given: %s)', (speed) => {
    const r = measure(60, () => [0, 0], { speed });
    report(`standing, speed ${speed}`, r);
    expect(r.after.typical).toBeLessThan(r.before.typical);
    expect(r.after.bad).toBeLessThan(r.before.bad);
    expect(r.after.jitter).toBeLessThan(r.before.jitter / 8);
    expect(r.still).toBeGreaterThan(0.93);
  });
  it('is honest about how far out it could be', () => {
    for (const accuracyM of [5, 12]) {
      const r = measure(60, () => [0, 0], { accuracyM });
      expect(r.inside, 'about two times in three').toBeGreaterThan(0.62);
    }
  });
  it('does not claim that averaging works wonders', () => {
    const filter = positionFilter();
    let p: Position | null = null;
    for (let t = 0; t <= 60; t++) p = filter.add({ at: TEE, accuracyM: 5, time: START + t * 1000 });
    expect(p!.accuracyM).toBeGreaterThan(3.5);
    expect(p!.accuracyM).toBeLessThan(5);
    const brag = positionFilter().add({ at: TEE, accuracyM: 0.4, time: START });
    expect(brag!.accuracyM, 'no phone is that good').toBe(3);
  });
});

describe('on the move', () => {
  it.each([
    ['walking at 5 km/h', 5, false],
    ['walking at 5 km/h', 5, true],
    ['in a cart at 20 km/h', 20, false],
    ['in a cart at 20 km/h', 20, true],
  ])('keeps up when %s (%i, speed given: %s)', (name, kmh, speed) => {
    const r = measure(60, (t) => [0, (kmh / 3.6) * t], { speed });
    report(`${name}, speed ${speed}`, r);
    expect(r.after.typical).toBeLessThanOrEqual(r.before.typical + 0.1);
    expect(r.after.bad).toBeLessThanOrEqual(r.before.bad + 0.3);
    expect(r.after.jitter).toBeLessThan(r.before.jitter);
    expect(r.still).toBeLessThan(0.05);
  });

  it.each([
    [5, false, 8, 10],
    [5, true, 3, 3],
    [20, false, 4, 11],
    [20, true, 2, 3],
  ])('sets off and stops within seconds at %i km/h (speed given: %s)', (kmh, speed, start, stop) => {
    const off: number[] = [];
    const on: number[] = [];
    const worst: number[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const filter = positionFilter();
      let a = 99;
      let b = 99;
      let far = 0;
      simulate(seed, 120, (t) => [0, (kmh / 3.6) * Math.max(0, Math.min(40, t - 40))], { speed }).forEach(({ reading, truth }, t) => {
        const p = filter.add(reading)!;
        if (t > 40 && t <= 80 && !p.still) a = Math.min(a, t - 40);
        if (t > 80 && p.still) b = Math.min(b, t - 80);
        if (t > 40) far = Math.max(far, distanceM(p.at, truth));
      });
      off.push(a);
      on.push(b);
      worst.push(far);
    }
    for (const l of [off, on, worst]) l.sort((x, y) => x - y);
    console.log(`${kmh} km/h, speed ${speed}: noticed after ${at(off, 0.5)} s (${at(off, 0.95)} at worst), stopped after ${at(on, 0.5)} s (${at(on, 0.95)}), furthest behind ${at(worst, 0.5).toFixed(1)} m (${at(worst, 0.95).toFixed(1)})`);
    expect(at(off, 0.95)).toBeLessThanOrEqual(start);
    expect(at(on, 0.95)).toBeLessThanOrEqual(stop);
    expect(at(worst, 0.95)).toBeLessThan(13);
  });

  it('catches up in a car, where every reading is far from the last', () => {
    const r = measure(60, (t) => [0, 25 * t]);
    expect(r.after.typical).toBeLessThan(6);
  });
});

describe('jumps and old readings', () => {
  it.each([1, 3, 8])('ignores 40 m sideways under trees for %i s', (long) => {
    const worst: number[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const filter = positionFilter();
      let far = 0;
      simulate(seed, 60, () => [0, 0]).forEach(({ reading }, t) => {
        const [x, y] = ground.toXY(reading.at);
        const jump = t >= 30 && t < 30 + long;
        const p = filter.add(jump ? { ...reading, at: ground.toLngLat([x + 40, y]), accuracyM: 12 } : reading)!;
        if (t >= 30) far = Math.max(far, distanceM(TEE, p.at));
      });
      worst.push(far);
    }
    worst.sort((a, b) => a - b);
    console.log(`40 m jump for ${long} s: worst error 40 -> ${at(worst, 0.5).toFixed(1)} m (${at(worst, 0.95).toFixed(1)} worst in 20)`);
    expect(at(worst, 0.95)).toBeLessThan(12);
  });
  it('believes a new place that lasts', () => {
    const filter = positionFilter();
    for (let t = 0; t < 20; t++) filter.add({ at: TEE, accuracyM: 5, time: START + t * 1000 });
    const there = ground.toLngLat([300, 0]);
    let p: Position | null = null;
    for (let t = 20; t < 32; t++) p = filter.add({ at: there, accuracyM: 5, time: START + t * 1000 });
    expect(distanceM(p!.at, there)).toBeLessThan(1);
  });
  it('starts afresh when the phone comes back somewhere else', () => {
    const filter = positionFilter();
    for (let t = 0; t < 20; t++) filter.add({ at: TEE, accuracyM: 5, time: START + t * 1000 });
    const there = ground.toLngLat([80, 0]);
    expect(distanceM(filter.add({ at: there, accuracyM: 5, time: START + 80_000 })!.at, there)).toBeLessThan(0.1);
    // Back on the same spot, the average carries on.
    for (let t = 0; t < 20; t++) filter.add({ at: there, accuracyM: 5, time: START + 81_000 + t * 1000 });
    const near = filter.add({ at: ground.toLngLat([83, 0]), accuracyM: 5, time: START + 130_000 })!;
    expect(distanceM(near.at, there)).toBeLessThan(0.5);
    // Even somewhere nobody could have got to: it was the old place that was wrong, or they drove.
    const town = ground.toLngLat([5000, 0]);
    expect(distanceM(filter.add({ at: town, accuracyM: 5, time: START + 150_000 })!.at, town)).toBeLessThan(0.1);
  });
  it('moves straight away from a rough first guess to a good one', () => {
    const filter = positionFilter();
    filter.add({ at: ground.toLngLat([400, 0]), accuracyM: 60, time: START });
    filter.add({ at: TEE, accuracyM: 6, time: START + 1000 });
    const p = filter.add({ at: TEE, accuracyM: 6, time: START + 2000 })!;
    expect(distanceM(p.at, TEE)).toBeLessThan(1);
  });
  it('ignores readings that are broken, repeated or out of order', () => {
    const filter = positionFilter();
    const first = filter.add({ at: TEE, accuracyM: 5, time: START });
    expect(filter.add({ at: [NaN, 0], accuracyM: 5, time: START + 1000 })).toBe(first);
    expect(filter.add({ at: TEE, accuracyM: 5, time: START })).toBe(first);
    expect(filter.add({ at: ground.toLngLat([5, 0]), accuracyM: 5, time: START - 5000 })).toBe(first);
  });
  it('drops the old place a phone gives when it wakes up', () => {
    const fresh = freshness();
    expect(fresh({ time: START - 40 * 60_000 }, START)).toBe(false);
    // Several old ones can come at once.
    expect(fresh({ time: START - 40 * 60_000 + 1000 }, START + 10)).toBe(false);
    expect(fresh({ time: START - 40 * 60_000 + 2000 }, START + 20)).toBe(false);
    expect(fresh({ time: START + 900 }, START + 1000)).toBe(true);
  });
  it('still works on a phone whose clock is wrong', () => {
    const fresh = freshness();
    const slow = 7 * 60_000;
    const said = Array.from({ length: 6 }, (_, i) => fresh({ time: START + slow + i * 1000 }, START + i * 1000 + 40));
    expect(said).toEqual([false, false, true, true, true, true]);
  });
});

describe('marking a spot by standing on it', () => {
  it('is no worse than one reading, and shrugs off a bad start and a jump', () => {
    const one: number[] = [];
    const averaged: number[] = [];
    let inside = 0;
    let accused = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const steps = simulate(seed, 9, () => [0, 0]);
      one.push(distanceM(steps[0]!.reading.at, TEE));
      const readings = steps.map((s) => s.reading);
      readings[0] = { ...readings[0]!, at: ground.toLngLat([35, 10]), accuracyM: 40 };
      readings[6] = { ...readings[6]!, at: ground.toLngLat([-60, 0]) };
      const { fix, moved } = averageSpot(readings)!;
      if (moved) accused++;
      averaged.push(distanceM(fix.at, TEE));
      if (distanceM(fix.at, TEE) <= fix.accuracyM) inside++;
    }
    for (const l of [one, averaged]) l.sort((a, b) => a - b);
    console.log(`marking: typical ${at(one, 0.5).toFixed(1)} -> ${at(averaged, 0.5).toFixed(1)} m, worst in 20 ${at(one, 0.95).toFixed(1)} -> ${at(averaged, 0.95).toFixed(1)} m, inside ${Math.round((inside / 400) * 100)}%`);
    expect(at(averaged, 0.5)).toBeLessThan(at(one, 0.5));
    expect(inside / 400).toBeGreaterThan(0.62);
    expect(accused / 400, 'told to stand still when they were').toBeLessThan(0.02);
  });
  it.each([
    [false, 0.8],
    [true, 1],
  ])('notices someone walking (speed given: %s)', (speed, often) => {
    const caught = Array.from({ length: 200 }, (_, i) => averageSpot(simulate(i + 1, 9, (t) => [1.4 * t, 0], { speed }).map((s) => s.reading))!.moved);
    expect(caught.filter(Boolean).length / 200).toBeGreaterThanOrEqual(often);
  });
  it('has nothing to say without a reading, and copes with one', () => {
    expect(averageSpot([])).toBeNull();
    const { fix } = averageSpot([{ at: TEE, accuracyM: 11, time: START }])!;
    expect(fix).toMatchObject({ accuracyM: 11, time: START });
    expect(distanceM(fix.at, TEE)).toBeLessThan(0.01);
    expect(isRough(fix)).toBe(true);
    expect(isRough({ accuracyM: 8 })).toBe(false);
  });
});

describe('which course and which hole', () => {
  const pack = JSON.parse(readFileSync(new URL('../data/courses/wanaka-golf-club.json', import.meta.url), 'utf8')) as CoursePack;
  const beside = (p: LngLat): LngLat => localFrame(p).toLngLat([4, 3]);
  it('knows someone is there, nearby or nowhere near', () => {
    expect(whereOnCourse(pack.holes[4]!.line[0]!, pack)).toMatchObject({ distanceM: 0, near: true, hole: pack.holes[4]!.id });
    const [lng, lat] = pack.centre;
    expect(whereOnCourse([lng, lat + 0.015], pack)).toMatchObject({ near: true, hole: null });
    expect(whereOnCourse([170.5, -45.87], pack)).toMatchObject({ near: false, hole: null });
  });
  it('guesses the hole from a tee or a green on nearly every hole there is', () => {
    let holes = 0;
    let tees = 0;
    let greens = 0;
    const folder = new URL('../data/courses/', import.meta.url);
    for (const file of readdirSync(folder)) {
      if (!file.endsWith('.json') || ['index.json', 'photos.json'].includes(file)) continue;
      const p = JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as CoursePack;
      const line = (id: string | null) => JSON.stringify(p.holes.find((h) => h.id === id)?.line); // one line can be two holes
      for (const h of p.holes) {
        holes++;
        if (line(whereOnCourse(beside(h.line[0]!), p).hole) === line(h.id)) tees++;
        if (line(whereOnCourse(beside(h.green.centre), p).hole) === line(h.id)) greens++;
      }
    }
    console.log(`hole guessed right on ${tees} of ${holes} tees and ${greens} greens`);
    expect(tees / holes).toBeGreaterThan(0.98);
    expect(greens / holes).toBeGreaterThan(0.88);
  });
  it('stays with the hole on the screen when that is just as likely, and moves on once it is finished', () => {
    // Tokarahi is nine holes played twice, so the 10th is the 1st again.
    const twice = JSON.parse(readFileSync(new URL('../data/courses/tokarahi-golf-club.json', import.meta.url), 'utf8')) as CoursePack;
    const hole = (p: CoursePack, n: number) => p.holes.find((h) => h.number === n)!;
    const tenth = hole(twice, 10);
    for (const p of [tenth.line[0]!, tenth.green.centre]) {
      expect(whereOnCourse(p, twice, tenth.id).hole).toBe(tenth.id);
      expect(whereOnCourse(p, twice, hole(twice, 1).id).hole).toBe(hole(twice, 1).id);
    }
    // Two holes away is still another hole, and so is the next tee.
    expect(whereOnCourse(hole(twice, 3).line[0]!, twice, tenth.id).hole).toBe(hole(twice, 3).id);
    expect(whereOnCourse(hole(pack, 8).line[0]!, pack, hole(pack, 7).id).hole).toBe(hole(pack, 8).id);
    // On its own line, no hole on any course is called another one.
    for (const file of readdirSync(new URL('../data/courses/', import.meta.url))) {
      if (!file.endsWith('.json') || ['index.json', 'photos.json'].includes(file)) continue;
      const p = JSON.parse(readFileSync(new URL(`../data/courses/${file}`, import.meta.url), 'utf8')) as CoursePack;
      for (const h of p.holes) expect(whereOnCourse(h.line[0]!, p, h.id).hole, `${p.id} ${h.number}`).toBe(h.id);
    }
  });
  it('copes with a course that has no holes', () => {
    const bare = { ...pack, holes: [] };
    expect(whereOnCourse(pack.centre, bare)).toMatchObject({ near: true, hole: null });
  });
});
