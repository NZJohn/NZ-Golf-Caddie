import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Course } from '../src/course/mine.ts';
import {
  approach, arrows, bandOf, greenSlope, groundCheck, hasSlopes, slopeOfHole, slopeWords, steeperThan, summary, surveyWords, type GreenSlope,
} from '../src/course/slope.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import type { CoursePack, Hole } from '../src/course/types.ts';
import { pointInRing, type LngLat, type Polygon, type XY } from '../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../src/geo/nztm.ts';

// A made-up 100 m square near Wānaka, with a round green 24 m across in the middle.
const E0 = 1294000;
const N0 = 5043000;
const SIZE = 100;
const C: XY = [E0 + 50.3, N0 - 49.6];
/** `z` takes metres east and north of the middle of the green. */
function land(z: (e: number, n: number) => number, canopy?: (e: number, n: number) => number): Terrain {
  const grid = (f: (e: number, n: number) => number) =>
    // Rows run from the north down.
    new Float32Array(SIZE * SIZE).map((_, i) => f(E0 + (i % SIZE) + 0.5 - C[0], N0 - Math.floor(i / SIZE) - 0.5 - C[1]));
  return {
    meta: {
      file: '', originE: E0, originN: N0, resolutionM: 1, width: SIZE, height: SIZE, bytes: 0,
      ground: { source: 'lidar-1m', coverage: 1, surveys: ['Otago - Wanaka (2022–2023)'], baseM: 0, unitM: 0.02 },
      canopy: canopy ? { source: 'lidar-dsm-minus-dem', coverage: 1, surveys: [], unitM: 0.25 } : null,
    },
    ground: grid((e, n) => 300 + z(e, n)),
    canopy: canopy ? grid(canopy) : null,
  };
}
const oval = (across: number, on: number, [e, n]: XY = C): Polygon<LngLat> => [
  Array.from({ length: 41 }, (_, i): LngLat => fromNZTM([e + (across / 2) * Math.sin((i / 20) * Math.PI), n + (on / 2) * Math.cos((i / 20) * Math.PI)])),
];
const GREEN = oval(24, 24);
const RAD = Math.PI / 180;
/** Ground that drops `pct` towards a bearing. */
const ramp = (pct: number, toward: number) => (e: number, n: number) => (-pct / 100) * (e * Math.sin(toward * RAD) + n * Math.cos(toward * RAD));
const of = (t: Terrain, outline = GREEN): GreenSlope => greenSlope(outline, t)!;
const cells = (g: GreenSlope): number[] => [...g.inside.keys()].filter((i) => g.inside[i]);
const downhill = (g: GreenSlope, i: number): number => (Math.atan2(-g.east[i]!, -g.north[i]!) / RAD + 360) % 360;
const turn = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
const m = (x: number): string => `${x.toFixed(1)} m`;

describe('slope of one green', () => {
  it.each([0, 45, 90, 135, 180, 225, 270, 315])('reads a 4%% ramp that falls towards %i° exactly, right to the edge', (toward) => {
    const g = of(land(ramp(4, toward)));
    expect(cells(g).length).toBeGreaterThan(1000);
    for (const i of cells(g)) {
      expect(Math.abs(g.slope[i]! - 4)).toBeLessThan(0.02);
      expect(turn(downhill(g, i), toward)).toBeLessThan(0.5);
    }
    for (const a of arrows(g, 3, 20)) expect(turn(a.downhill, toward)).toBeLessThan(0.5);
  });
  it('puts north at the top: the low side of a green that falls north is its northern side', () => {
    const g = of(land(ramp(5, 0)));
    const s = summary(g, 0);
    expect(toNZTM(s.low.at)[1] - toNZTM(s.high.at)[1]).toBeGreaterThan(20);
    expect(g.level[g.width * 8 + g.width / 2]!).toBeLessThan(g.level[g.width * (g.height - 8) + g.width / 2]!);
  });
  it('reads a dome and a bowl: arrows run out from one and in to the other', () => {
    for (const sign of [1, -1]) {
      // 4 mm × distance²: the slope is 0.8% for each metre from the middle.
      const g = of(land((e, n) => -sign * 0.004 * (e * e + n * n)));
      for (const a of arrows(g, 3, 0)) {
        const [e, n] = [a.at[0] - C[0], a.at[1] - C[1]];
        const r = Math.hypot(e, n);
        if (r < 2.5) continue;
        // At the very edge there is only ground on one side to go by, so it reads slightly further in.
        expect(Math.abs(a.pct - 0.8 * r)).toBeLessThan(r < 8 ? 0.2 : 0.5);
        expect(turn(a.downhill, Math.atan2(sign * e, sign * n) / RAD)).toBeLessThan(4);
      }
      const s = summary(g, 0);
      expect(s.fall).toBeNull();
      expect(s.shape).toBe(sign === 1 ? 'dome' : 'bowl');
      expect((sign === 1 ? s.high : s.low).place).toBe('middle');
      expect(s.dropM).toBeGreaterThan(0.45);
      expect(s.dropM).toBeLessThan(0.6);
    }
  });
  it('finds the step on a two-tier green, and calls the tiers flat', () => {
    // 0.6 m higher at the north end, over a step 4 m long across the middle: 15% before smoothing.
    const g = of(land((_, n) => 0.6 * Math.max(0, Math.min(1, n / 4 + 0.5))), oval(20, 34));
    const s = summary(g, 0);
    expect(s.steepAt).toBe('middle');
    expect(s.steepPct).toBeGreaterThan(9);
    expect(s.steepPct).toBeLessThan(15);
    expect(s.flatShare).toBeGreaterThan(0.4);
    expect(s.fall).toMatchObject({ from: 'back', to: 'front' });
    expect(arrows(g, 3, 0).filter((a) => a.band === 0).length).toBeGreaterThan(20);
  });
  it('is not fooled by a bunker beside the green', () => {
    const bank = (e: number): number => (e > 15 ? -1.5 : e > 13.5 ? (13.5 - e) * 1 : 0);
    const g = of(land((e, n) => ramp(2, 180)(e, n) + bank(e)));
    const s = summary(g, 0);
    expect(Math.max(...cells(g).map((i) => g.slope[i]!))).toBeLessThan(5);
    expect(s.averagePct).toBeCloseTo(2, 0);
    expect(s.fall).toMatchObject({ from: 'back', to: 'front' });
  });
  it('says so when the bank itself is inside the outline', () => {
    const g = of(land((e, n) => ramp(2, 180)(e, n) + (e > 11 ? 11 - e : 0) * 0.5));
    const s = summary(g, 0);
    expect(s.steepEdge).toBe(true);
    expect(s.averagePct).toBeLessThan(3.5);
    expect(slopeWords(s, m).join(' ')).toMatch(/bank beside the green/);
  });
});

describe('outlines of the bands', () => {
  /** Even-odd area of a set of rings, by how deep each is nested. */
  const inRings = (rings: XY[][], p: XY): boolean => rings.reduce((n, r) => n + (pointInRing(p, r) ? 1 : 0), 0) % 2 === 1;
  it('match the grid everywhere on a real-looking green', () => {
    const g = of(land((e, n) => 0.3 * Math.sin(e / 2.5) * Math.cos(n / 3) + ramp(2, 30)(e, n)));
    for (const t of [1.5, 3, 5, 7]) {
      const rings = steeperThan(g, t);
      let wrong = 0;
      for (const i of cells(g)) {
        if (Math.abs(g.slope[i]! - t) < 0.05) continue;
        const p: XY = [g.originE + ((i % g.width) + 0.5) * g.stepM, g.originN - (Math.floor(i / g.width) + 0.5) * g.stepM];
        if (inRings(rings, p) !== g.slope[i]! >= t) wrong++;
      }
      expect(wrong).toBe(0);
      expect(rings.length).toBeGreaterThan(0);
    }
  });
  it('draw a circle on a dome, where the slope passes 4%', () => {
    const rings = steeperThan(of(land((e, n) => -0.004 * (e * e + n * n))), 4);
    const circle = rings.find((r) => r.every((p) => Math.abs(Math.hypot(p[0] - C[0], p[1] - C[1]) - 5) < 0.15));
    expect(circle!.length).toBeGreaterThan(20);
  });
  it('mark the part with no heights', () => {
    const g = of(land((e, n) => (e > 4 ? NaN : ramp(4, 90)(e, n))));
    const none = steeperThan(g, null);
    expect(inRings(none, [C[0] + 9, C[1]])).toBe(true);
    expect(inRings(none, [C[0] - 5, C[1]])).toBe(false);
    expect(inRings(steeperThan(g, 3), [C[0] + 9, C[1]])).toBe(false);
    expect(steeperThan(of(land(ramp(4, 90))), null)).toEqual([]);
  });
});

describe('missing heights', () => {
  it('stays right beside a gap, and shows nothing inside a big one', () => {
    const t = land((e, n) => (Math.hypot(e, n) < 5 ? NaN : ramp(4, 90)(e, n)));
    const g = of(t);
    const known = cells(g).filter((i) => !Number.isNaN(g.slope[i]!));
    expect(known.length).toBeLessThan(cells(g).length);
    expect(g.covered).toBeLessThan(1);
    for (const i of known) expect(Math.abs(g.slope[i]! - 4)).toBeLessThan(0.02);
    expect(summary(g, 0).fall).toMatchObject({ from: 'left', to: 'right' });
  });
  it('shows nothing where most of the green has none, off the grid, or on the 8 m model', () => {
    expect(greenSlope(GREEN, land((e) => (e > -8 ? NaN : 0)))).toBeNull();
    expect(greenSlope(oval(24, 24, [E0 - 500, N0]), land(ramp(3, 0)))).toBeNull();
    const t = land(ramp(3, 0));
    expect(greenSlope(GREEN, { ...t, meta: { ...t.meta, ground: { ...t.meta.ground, source: 'contour-8m' } } })).toBeNull();
    expect(greenSlope([[fromNZTM(C)]], t)).toBeNull();
    expect(greenSlope(oval(900, 900), t)).toBeNull();
  });
});

describe('the words', () => {
  const hole = (deg: number): Hole => {
    const p = (d: number): LngLat => fromNZTM([C[0] + d * Math.sin(deg * RAD), C[1] + d * Math.cos(deg * RAD)]);
    return {
      id: 'h', number: 1, line: [p(-200), p(0)],
      green: { featureId: 'g', centre: p(0), front: p(-12), back: p(12), depthM: 24 },
    } as Hole;
  };
  it('describes the tilt as the player walking up sees it', () => {
    const g = of(land(ramp(3, 0))); // falls to the north
    for (const [facing, words] of [
      [0, 'Falls 0.7 m from front to back.'],
      [180, 'Falls 0.7 m from back to front.'],
      [90, 'Falls 0.7 m from right to left.'],
      [270, 'Falls 0.7 m from left to right.'],
      [135, 'Falls 0.7 m from back right to front left.'],
    ] as const) {
      expect(turn(approach(hole(facing)), facing)).toBeLessThan(0.5);
      expect(slopeWords(summary(g, approach(hole(facing))), m)[0]).toBe(words);
    }
  });
  it('uses the hole line when the front and back are not known', () => {
    const h = hole(70);
    expect(approach({ ...h, green: { ...h.green, front: null, back: null } })).toBeCloseTo(70, 0);
  });
  it('makes no claims about a level green', () => {
    const s = summary(of(land(ramp(0.4, 90))), 0);
    expect(slopeWords(s, m)).toEqual([
      'Close to level, with less than 0.2 m between its highest and lowest points.',
      'Flat, or too close to flat to tell, all over.',
    ]);
  });
  it('names the high and low points of a green that does not tip one way', () => {
    const say = (z: (e: number, n: number) => number) => slopeWords(summary(of(land(z)), 0), m)[0];
    expect(say((e, n) => -0.004 * (e * e + n * n))).toBe('Highest in the middle and falls away on every side, by up to 0.6 m.');
    expect(say((e, n) => 0.004 * (e * e + n * n))).toBe('Lowest in the middle and rises on every side, by up to 0.6 m.');
    // A ridge running front to back, a little higher at the back and lower on the right.
    expect(say((e, n) => -0.006 * e * e + 0.012 * n - 0.01 * e)).toBe('Doesn’t tip one way. Highest at the back, lowest on the right, with 1.1 m between them.');
  });
  it('puts every slope in one band', () => {
    expect([0, 1.4, 1.5, 2.9, 3, 4.9, 5, 6.9, 7, 40].map(bandOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe('a course', () => {
  const course = (holes: { outline: Polygon<LngLat>; centre: XY }[], t: Terrain, surveys = t.meta.ground.surveys): Course => ({
    pack: {
      terrain: { ...t.meta, ground: { ...t.meta.ground, surveys } },
      features: holes.map((h, i) => ({ id: `g${i}`, kind: 'green', geometry: { type: 'Polygon', coordinates: h.outline } })),
      holes: holes.map((h, i) => ({ id: `h${i}`, line: [], green: { featureId: `g${i}`, centre: fromNZTM(h.centre), front: null, back: null, depthM: null } })),
    } as unknown as CoursePack,
  }) as Course;
  const at = (e: number, n: number) => ({ outline: oval(16, 16, [C[0] + e, C[1] + n]), centre: [C[0] + e, C[1] + n] as XY });

  it('gives no slopes for a green that was under trees, and none at all when the survey is older than the course', () => {
    const three = [at(-25, 0), at(0, 0), at(25, 0)];
    const one = land(ramp(3, 0), (e) => (e < -15 ? 6 : 0));
    const two = land(ramp(3, 0), (e) => (e < 10 ? 6 : 0));
    const show = (t: Terrain) => three.map((_, i) => course(three, t)).map((c, i) => slopeOfHole(c, t, c.pack.holes[i]!)).map((x) => (typeof x === 'string' ? x : 'shown'));
    expect(show(one)).toEqual(['older', 'shown', 'shown']);
    expect(show(two)).toEqual(['older', 'older', 'older']);
  });
  it('tells rough ground from a mown green', () => {
    // Humps 0.3 m high every 6 m, against a survey wobble of 2 cm.
    expect(groundCheck(GREEN, land((e, n) => 0.15 * Math.sin(e) * Math.sin(n))).roughM).toBeGreaterThan(0.05);
    expect(groundCheck(GREEN, land((e, n) => 0.01 * Math.sin(e * 77) + ramp(8, 40)(e, n))).roughM).toBeLessThan(0.02);
  });
  it('needs an outline, and one that is still where the green is', () => {
    const t = land(ramp(3, 0));
    const c = course([at(0, 0)], t);
    const h = c.pack.holes[0]!;
    expect(slopeOfHole(c, t, { ...h, green: { ...h.green, featureId: null } })).toBe('no-outline');
    expect(slopeOfHole(c, t, { ...h, green: { ...h.green, centre: fromNZTM([C[0] + 40, C[1]]) } })).toBe('no-outline');
    expect(slopeOfHole(c, t, h)).toHaveProperty('slope');
    // The same green is only worked out once.
    expect(slopeOfHole(c, t, h)).toBe(slopeOfHole(c, t, h));
  });
  it('says when the survey was', () => {
    const say = (...surveys: string[]) => surveyWords(course([], land(() => 0), surveys));
    expect(say('Otago - Queenstown (2021)')).toBe('From a laser survey in 2021.');
    expect(say('Canterbury - Christchurch (2024–2025)')).toBe('From a laser survey in 2024–2025.');
    expect(say('Canterbury (2018–2019)', 'Canterbury (2010)')).toBe('From laser surveys between 2010 and 2019.');
  });
});

describe.each(['queenstown-golf-club', 'christchurch-golf-club'])('real greens at %s', (id) => {
  const pack = JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;
  const t = decodeTerrain(new Uint8Array(gunzipSync(readFileSync(`data/courses/${id}.terrain.bin.gz`))), pack.terrain!);
  const course = { pack } as Course;
  it('come out like real greens, on all 18 holes', () => {
    expect(hasSlopes(course)).toBe(true);
    expect(pack.holes).toHaveLength(18);
    for (const h of pack.holes) {
      const g = slopeOfHole(course, t, h) as GreenSlope;
      const s = summary(g, approach(h));
      expect(g.covered).toBe(1);
      // A second program, written apart from this one, puts these 36 between 2.7% and 7.1%.
      expect(s.averagePct).toBeGreaterThan(2);
      expect(s.averagePct).toBeLessThan(8);
      expect(s.dropM).toBeLessThan(3);
      expect(arrows(g, 3, approach(h)).length).toBeGreaterThan(12);
    }
  });
});
