import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fromSlope, LEVEL, onSlope, slopeSpread, stanceAt, STANCE_PCT, stanceReason, stanceWords, type Stance } from '../src/caddie/stance.ts';
import { buildScene } from '../src/caddie/scene.ts';
import { buildCourse } from '../src/course/edits.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import { simulate, type Launch } from '../src/flight/physics.ts';
import { distToPolygon, localFrame } from '../src/geo/geo.ts';
import { BALL, made } from './made-scene.ts';
import { readPack } from './packs.ts';

const up = (pct: number, right = 0) => made({ ground: (x, on) => (on * pct + x * right) / 100 });
/** The brief's 7-iron. */
const seven: Launch = { ballSpeedMph: 104, launchDeg: 19, spinRpm: 6699 };
const lands = (s: Stance, l = seven) => simulate(onSlope(l, s)).landing!;
const near = (a: number, b: number, by: number) => expect(Math.abs(a - b)).toBeLessThan(by);

describe('the slope under the ball', () => {
  it('reads a plain slope whichever way the shot goes', () => {
    const s = up(8, 5);
    const north = stanceAt(s, BALL, 0)!;
    near(north.upPct, 8, 0.05);
    near(north.rightPct, 5, 0.05);
    const south = stanceAt(s, BALL, 180)!;
    near(south.upPct, -8, 0.05);
    near(south.rightPct, -5, 0.05);
    const east = stanceAt(s, BALL, 90)!;
    near(east.upPct, 5, 0.05);
    near(east.rightPct, -8, 0.05);
  });
  it('leaves out a slope too small to feel or to trust', () => {
    expect(stanceAt(up(STANCE_PCT - 0.5), BALL, 0)).toEqual(LEVEL);
    expect(stanceAt(up(STANCE_PCT + 0.5), BALL, 0)!.upPct).toBeGreaterThan(STANCE_PCT);
  });
  it('isn’t fooled by bumps in the survey', () => {
    // 6 cm either way, which is far worse than a mown fairway comes out at.
    const bumpy = made({ ground: (x, on) => 0.06 * Math.sin(12.9898 * x + 78.233 * on) });
    expect(stanceAt(bumpy, BALL, 0)).toEqual(LEVEL);
  });
  it('a bank that is only under part of where the ball could be isn’t counted', () => {
    const bank = made({ ground: (_, on) => (on > 1 ? Math.min(1.5, (on - 1) * 0.5) : 0) });
    expect(stanceAt(bank, BALL, 0, { accuracyM: 6 })!.upPct).toBe(0);
  });
  it('tees and greens are level, and sand and a course with no laser aren’t known', () => {
    expect(stanceAt(up(10), BALL, 0, { lie: 'tee' })).toEqual(LEVEL);
    expect(stanceAt(up(10), BALL, 0, { lie: 'greensideBunker' })).toBeNull();
    expect(stanceAt(made({ ground: null }), BALL, 0)).toBeNull();
  });
});

describe('what it does to the shot', () => {
  it('nothing on the level', () => {
    expect(onSlope(seven, LEVEL)).toEqual(seven);
    expect(slopeSpread(LEVEL)).toBe(1);
  });
  it('uphill is higher and a little shorter, downhill lower and runs on', () => {
    const [flat, uphill, downhill] = [lands(LEVEL), lands({ upPct: 10, rightPct: 0 }), lands({ upPct: -10, rightPct: 0 })];
    expect(uphill.landingDeg).toBeGreaterThan(flat.landingDeg + 3);
    expect(downhill.landingDeg).toBeLessThan(flat.landingDeg - 5);
    for (const l of [uphill, downhill]) {
      expect(l.carry).toBeLessThan(flat.carry);
      expect(l.carry).toBeGreaterThan(flat.carry * 0.9);
      near(l.side, 0, 0.01);
    }
  });
  it('a side slope sends it to the low side, more for more slope, and the same each way', () => {
    const [five, ten] = [lands({ upPct: 0, rightPct: 5 }), lands({ upPct: 0, rightPct: 10 })];
    expect(five.side).toBeLessThan(-2.5);
    expect(ten.side).toBeLessThan(five.side * 1.7);
    expect(ten.side).toBeGreaterThan(-12);
    near(lands({ upPct: 0, rightPct: -10 }).side, -ten.side, 0.01);
  });
  it('sideways, it matters more with a lofted club', () => {
    const wedge: Launch = { ballSpeedMph: 86, launchDeg: 25.7, spinRpm: 8403 };
    const driver: Launch = { ballSpeedMph: 140, launchDeg: 13.2, spinRpm: 2611 };
    const deg = (l: Launch): number => Math.abs(lands({ upPct: 0, rightPct: 10 }, l).side / lands(LEVEL, l).carry);
    expect(deg(wedge)).toBeGreaterThan(deg(seven));
    expect(deg(seven)).toBeGreaterThan(deg(driver));
  });
  it('adds to the player’s own shape', () => {
    expect(onSlope({ ...seven, axisDeg: 4 }, { upPct: 0, rightPct: -10 }).axisDeg).toBeGreaterThan(6);
  });
  it('keeps the usual carry of a tuned swing, and changes it at every speed', () => {
    const t = { clubId: '7i', size: 'full' as const, launch: seven, swing: (v: number) => ({ ...seven, ballSpeedMph: v }), carry: 129, landingDeg: 44, roll: 5, rollIsEstimate: true, carryIsEstimate: false };
    const s = fromSlope(t, { upPct: 10, rightPct: 0 });
    expect(s.carry).toBe(129);
    expect(s.launch).toEqual(s.swing(104));
    expect(fromSlope(t, LEVEL)).toBe(t);
  });
});

describe('in words', () => {
  it.each<[Stance, string[]]>([
    [LEVEL, []],
    [{ upPct: 5, rightPct: 0 }, ['Slight uphill lie, about 5%. The ball comes out higher and stops sooner.']],
    [{ upPct: -9, rightPct: 0 }, ['Downhill lie, about 9%. The ball comes out lower and runs on.']],
    [{ upPct: 0, rightPct: 15 }, ['Steep side slope, about 15%. The ball is above your feet if you’re right-handed, and tends to go left.']],
    [{ upPct: 0, rightPct: -7 }, ['Side slope, about 7%. The ball is below your feet if you’re right-handed, and tends to go right.']],
  ])('%o', (s, words) => expect(stanceWords(s)).toEqual(words));
  it('as a reason', () => {
    expect(stanceReason(LEVEL)).toBeNull();
    expect(stanceReason({ upPct: 8, rightPct: -5 })).toBe('off an uphill lie');
    expect(stanceReason({ upPct: -4, rightPct: -9 })).toBe('off a side slope');
  });
});

it('on real courses, fairways on the flat are level and a hilly course has slopes', () => {
  const share = (id: string): number => {
    const pack = readPack(id);
    const t = decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url))), pack.terrain!);
    const course = buildCourse(pack, [], []);
    let [all, sloped] = [0, 0];
    for (const h of pack.holes) {
      const s = buildScene(course, t, h.id);
      const f = localFrame(h.line[0]!);
      const g = pack.features.find((x) => x.id === h.fairwayIds[0])?.geometry;
      if (!s || g?.type !== 'Polygon') continue;
      const poly = g.coordinates.map((r) => r.map(f.toXY));
      const [, to] = [h.line[0]!, f.toXY(h.line[1]!)];
      for (let k = 0.3; k < 1; k += 0.1) {
        const p: [number, number] = [to[0] * k, to[1] * k];
        if (distToPolygon(p, poly) > 0) continue;
        all++;
        const st = stanceAt(s, f.toLngLat(p), (Math.atan2(to[0], to[1]) * 180) / Math.PI, { accuracyM: 4 })!;
        if (st.upPct || st.rightPct) sloped++;
      }
    }
    expect(all).toBeGreaterThan(10);
    return sloped / all;
  };
  const [flat, hilly] = [share('clearwater-golf-club'), share('wanaka-golf-club')];
  expect(flat).toBeLessThan(0.45);
  expect(hilly).toBeGreaterThan(flat + 0.2);
});
