import { describe, expect, it } from 'vitest';
import { newClub, CATALOGUE, type Club } from '../src/bag/model.ts';
import { buildCourse } from '../src/course/edits.ts';
import { toGreen } from '../src/course/measure.ts';
import type { Hole } from '../src/course/types.ts';
import { distanceM, localFrame, nearestOnLine, type LngLat, type XY } from '../src/geo/geo.ts';
import { aimAt, flagAt, hasEdges, headingTo, reach, walking, whichWay } from '../src/round/aim.ts';
import { packIds, readPack } from './packs.ts';

const f = localFrame([169, -44.7]);
const at = (x: number, y: number): LngLat => f.toLngLat([x, y]);
const hole = (...line: XY[]): Hole => ({ line: line.map((p) => at(...p)), green: { centre: at(...line.at(-1)!), featureId: null, front: null, back: null, depthM: null } }) as unknown as Hole;
const xy = (p: LngLat) => f.toXY(p).map(Math.round);

describe('where to aim', () => {
  const long = hole([0, 0], [0, 380]);
  it('is the flag when it can be reached, from in front, beside or past it', () => {
    for (const from of [at(0, 200), at(60, 210), at(-40, 430)]) expect(aimAt(long, from, long.green.centre, 210)).toEqual({ at: long.green.centre, onTheWay: false });
  });
  it('is as far down the middle as the longest club goes when it can’t', () => {
    const aim = aimAt(long, at(0, 0), long.green.centre, 210);
    expect(aim).toMatchObject({ onTheWay: true, far: true });
    expect(distanceM(at(0, 0), aim.at)).toBeGreaterThan(207);
    expect(distanceM(at(0, 0), aim.at)).toBeLessThanOrEqual(210);
    // Out to the side, it comes back to the middle.
    const back = aimAt(long, at(50, 20), long.green.centre, 210);
    expect(Math.abs(xy(back.at)[0]!)).toBeLessThan(1);
    expect(distanceM(at(50, 20), back.at)).toBeLessThanOrEqual(210);
  });
  it('goes to the corner of a hole that bends, not over it', () => {
    const bend = hole([0, 0], [0, 200], [180, 200]);
    const aim = aimAt(bend, at(0, 0), bend.green.centre, 280);
    expect(aim).toMatchObject({ onTheWay: true, far: false });
    const [x, y] = xy(aim.at) as [number, number];
    expect(y).toBe(200);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(30);
    // Round the corner, the flag again.
    expect(aimAt(bend, at(5, 195), bend.green.centre, 280).onTheWay).toBe(false);
  });
  it('is always the flag without clubs', () => expect(aimAt(long, at(0, 0), long.green.centre, null).onTheWay).toBe(false));
  it('is never further than the longest club or behind the player, on every hole of every course', () => {
    let n = 0;
    for (const id of packIds) {
      for (const h of readPack(id).holes) {
        const g = localFrame(h.line[0]!);
        const line = h.line.map(g.toXY);
        for (const [dx, dy] of [[0, 0], [30, 10], [-25, 60]] as const) {
          const from = g.toLngLat([dx, dy]);
          const aim = aimAt(h, from, h.green.centre, 205);
          n++;
          if (!aim.onTheWay) continue;
          expect(distanceM(from, aim.at)).toBeLessThanOrEqual(205.01);
          expect(nearestOnLine(g.toXY(aim.at), line).along).toBeGreaterThan(nearestOnLine([dx, dy], line).along);
        }
      }
    }
    expect(n).toBeGreaterThan(1000);
  });
});

describe('the flag', () => {
  const pack = readPack('wanaka-golf-club');
  const course = buildCourse(pack, [], []);
  it('stands on the green at the front, middle and back, in that order', () => {
    for (const h of pack.holes) {
      expect(hasEdges(course, h)).toBe(true);
      const spots = (['front', 'middle', 'back'] as const).map((where) => flagAt(course, h, { where }));
      for (const s of spots) expect(toGreen(course, h, s).onGreen, `${h.number}`).toBe(true);
      const from = h.line.at(-2)!;
      const [a, b, c] = spots.map((s) => distanceM(from, s)) as [number, number, number];
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThan(c);
    }
  });
  it('goes where it is put, and is in the middle until then', () => {
    const h = pack.holes[0]!;
    expect(flagAt(course, h, undefined)).toEqual(h.green.centre);
    expect(flagAt(course, h, { where: 'placed', at: [1, 2] })).toEqual([1, 2]);
  });
  it('is in the middle of a green with no edge', () => {
    const h = hole([0, 0], [0, 300]);
    expect(hasEdges(course, h)).toBe(false);
    expect(flagAt(course, h, { where: 'front' })).toEqual(h.green.centre);
  });
});

it('knows the longest club for the lie', () => {
  const club = (key: string, metres: number): Club => ({ ...newClub('b', CATALOGUE.find((c) => c.key === key)!, 0, key, 0), carry: { metres, estimate: false } });
  const bag = [club('driver', 200), club('3w', 180), club('5i', 150), club('putter', 0)];
  expect(reach(bag, 'tee')).toBeCloseTo(210);
  expect(reach(bag, 'fairway')).toBeCloseTo(189);
  // 157.5 off the fairway, and deep grass takes 15% of it.
  expect(reach(bag, 'heavyRough')).toBeCloseTo(133.875);
  expect(reach([], 'tee')).toBeNull();
});

describe('which way to walk', () => {
  it('needs a few steps first', () => {
    expect(walking([])).toBeNull();
    expect(walking([at(0, 0), at(0, 4)])).toBeNull();
    expect(walking([at(0, 0), at(5, 5), at(10, 10)])).toBeCloseTo(45, 0);
  });
  it('is told from where they are going', () => {
    expect(headingTo(at(0, 0), at(10, 0))).toBeCloseTo(90, 0);
    expect([0, 45, 90, 140, 180, 350, 270].map((h) => whichWay(h, 0))).toEqual([
      'straight ahead', 'ahead to the right', 'to your right', 'behind you, to the right', 'behind you', 'straight ahead', 'to your left',
    ]);
    expect(whichWay(10, 350)).toBe('straight ahead');
  });
});
