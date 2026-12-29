import { describe, expect, it } from 'vitest';
import { hazardsAhead } from '../src/caddie/hazards.ts';
import { hazardWords } from '../src/caddie/words.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course } from '../src/course/mine.ts';
import type { CourseFeature, CoursePack, FeatureKind } from '../src/course/types.ts';
import { distToPolygon, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { UNITS } from '../src/ui/units.ts';
import { packIds, readPack } from './packs.ts';

const BALL: LngLat = [169.14, -44.69];
const f = localFrame(BALL);
/** The line of play goes at 40° east of north. Points are metres along it and to its right. */
const A = (40 * Math.PI) / 180;
const at = ([x, y]: XY): LngLat => f.toLngLat([x * Math.sin(A) + y * Math.cos(A), x * Math.cos(A) - y * Math.sin(A)]);
const box = (x0: number, x1: number, y0: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
let n = 0;
const area = (kind: FeatureKind, ring: XY[]): CourseFeature => ({ id: `f${n++}`, kind, geometry: { type: 'Polygon', coordinates: [ring.map(at)] } });
const creek = (line: XY[]): CourseFeature => ({ id: `f${n++}`, kind: 'stream', geometry: { type: 'LineString', coordinates: line.map(at) } });
const look = (features: CourseFeature[], distance = 150) => hazardsAhead({ pack: { features } as CoursePack } as Course, BALL, at([distance, 0]));
const rounded = (features: CourseFeature[], distance = 150) => look(features, distance).list.map((h) => [h.kind, h.side, Math.round(h.reachM), Math.round(h.carryM), Math.round(h.offM), h.count]);

describe('bunkers and water on the line of a shot', () => {
  it('says left, right or across, how far to reach and how far to carry', () => {
    expect(rounded([area('bunker', box(100, 112, -5, 6)), area('bunker', box(120, 130, 10, 20)), area('water_hazard', box(60, 90, -29, -12))])).toEqual([
      ['water', 'left', 61, 95, 12, 1],
      ['bunker', 'across', 100, 112, 0, 1],
      ['bunker', 'right', 120, 132, 10, 1],
    ]);
  });
  it('leaves out what is behind, past the target, or well off the line', () => {
    expect(rounded([area('bunker', box(-20, -5, -5, 5)), area('bunker', box(195, 210, -5, 5)), area('bunker', box(100, 110, 33, 50))])).toEqual([]);
    expect(rounded([area('bunker', box(180, 186, -5, 5))])).toHaveLength(1); // just over the back
  });
  it('takes the worst of a slanting edge near the line', () => {
    // The near bank runs 1 m closer for each metre right.
    expect(rounded([area('water', [[100, -20], [80, 0], [60, 20], [100, 20], [120, 0], [140, -20], [100, -20]])])).toEqual([['water', 'across', 76, 124, 0, 1]]);
  });
  it('a creek that crosses twice is two things to carry, and one drawn in pieces is one', () => {
    expect(rounded([creek([[50, -40], [50, 10], [110, 10], [110, -40]])])).toEqual([['water', 'across', 50, 50, 0, 1], ['water', 'across', 110, 110, 0, 1]]);
    expect(rounded([creek([[40, 15], [80, 15]]), creek([[80, 15], [130, 18]])])).toEqual([['water', 'right', 43, 131, 15, 2]]);
  });
  it('a lake that runs beside the line and then crosses it is both', () => {
    const where = (features: CourseFeature[]) => rounded(features).map((r) => r.slice(1, 4));
    expect(where([area('water', [[40, -60], [40, -5], [140, -5], [140, 40], [180, 40], [180, -60], [40, -60]])])).toEqual([['left', 40, 140], ['across', 140, 180]]);
    // And one that carries on down the far side of it.
    expect(where([creek([[60, -40], [60, 12], [190, 12]])])).toEqual([['across', 60, 60], ['right', 60, 190]]);
  });
  it('counts bunkers that run together', () => {
    expect(rounded([area('bunker', box(100, 108, 8, 14)), area('bunker', box(111, 120, 9, 15)), area('bunker', box(100, 108, -14, -8))]).map((r) => `${r[1]} ${r[5]}`).sort()).toEqual(['left 1', 'right 2']);
  });
  it('the bunker the ball is in isn’t ahead of it', () => expect(rounded([area('bunker', box(-4, 5, -4, 4))])).toEqual([]));
  it('knows none mapped from none there', () => {
    expect(look([])).toEqual({ list: [], bunkersMapped: false, waterMapped: false });
    expect(look([area('bunker', box(500, 510, 0, 5))])).toMatchObject({ list: [], bunkersMapped: true, waterMapped: false });
  });
  it('is quiet when the target is the ball', () => expect(look([area('bunker', box(10, 20, 0, 5))], 0).list).toEqual([]));
});

describe('in words', () => {
  const say = (features: CourseFeature[]) => hazardWords(look(features), UNITS.metres);
  it('reads plainly', () => {
    expect(say([area('bunker', box(100, 112, -5, 6)), area('water', box(60, 90, -29, -12)), creek([[130, -40], [130, 40]])]).rows).toEqual([
      ['Water left', '61 to 95\u00a0m'],
      ['Bunker across', '100 to 112\u00a0m'],
      ['Water across', '130\u00a0m'],
    ]);
  });
  it('never says there are none', () => {
    expect(say([]).none).toBe('Bunkers and water aren’t mapped here.');
    expect(say([area('bunker', box(500, 510, 0, 5))]).none).toBe('No bunkers on the map near this line. Water isn’t mapped here.');
    expect(say([area('bunker', box(100, 110, 0, 5)), area('water', box(500, 510, 0, 5))]).none).toBe('No water on the map near this line.');
  });
});

describe('on every course', () => {
  it('agrees with measuring straight to the outlines', () => {
    let seen = 0;
    for (const id of packIds) {
      const course = buildCourse(readPack(id), [], []);
      for (const h of course.pack.holes) {
        const from = h.line[0]!;
        const { list } = hazardsAhead(course, from, h.green.centre);
        const g = localFrame(from);
        for (const z of list) {
          expect(z.carryM).toBeGreaterThanOrEqual(z.reachM);
          expect(z.reachM).toBeGreaterThanOrEqual(0);
          const shape = course.pack.features.find((x) => x.id === z.id)!.geometry;
          // Nothing said to start at so many metres can be nearer than its outline.
          if (shape.type === 'Polygon' && z.count === 1) expect(distToPolygon([0, 0], shape.coordinates.map((r) => r.map(g.toXY)))).toBeLessThan(z.reachM + 1);
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(2000);
  });
});
