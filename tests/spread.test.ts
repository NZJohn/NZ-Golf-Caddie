import { describe, expect, it } from 'vitest';
import type { Club } from '../src/bag/model.ts';
import { estimateSpread } from '../src/bag/estimate.ts';
import { curveAt, oneShot, ovalOf, patternOf, scatter, type PatternQuestion } from '../src/caddie/spread.ts';
import { mid } from './caddieHelp.ts';
import { dice } from './round.ts';

const seven = mid.clubs.find((c) => c.id === '7i')!;
const ask = (more: Partial<PatternQuestion> = {}, club: Partial<Club> = {}) =>
  patternOf({ club: { ...seven, ...club }, size: 'full', carryM: 132, handicap: 18, lieSpread: 1, accuracyM: null, ...more });
const parts = (s: Float32Array) => ({ long: [...s].filter((_, i) => i % 2 === 0), right: [...s].filter((_, i) => i % 2) });
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const share = (v: number[], ok: (x: number) => boolean) => v.filter(ok).length / v.length;

describe('where shots scatter', () => {
  it.each([0, 9, 18, 28, 40, 54])('two in three are inside what is shown, for a handicap of %i', (handicap) => {
    const p = ask({ handicap });
    const usual = estimateSpread('iron', 132, handicap);
    expect(p.depthM).toBeCloseTo(usual.depth, 5);
    const s = scatter(p, 400);
    const { long, right } = parts(s);
    expect(share(long, (x) => Math.abs(x) <= usual.depth)).toBeCloseTo(0.67, 1);
    expect(share(right, (x) => Math.abs(x) <= usual.side)).toBeCloseTo(0.67, 1);
    const o = ovalOf(s);
    expect(share(long.map((x, i) => Math.hypot((x - o.along) / o.alongM, (right[i]! - o.right) / o.acrossM)), (d) => d <= 1)).toBeCloseTo(0.667, 2);
  });
  it('poor strikes come up short, and more of them the higher the handicap', () => {
    const far = (handicap: number) => parts(scatter(ask({ handicap }), 400)).long;
    for (const h of [5, 18, 36]) {
      const long = far(h);
      expect(mean(long)).toBeLessThan(0);
      expect(share(long, (x) => x < -20)).toBeGreaterThan(3 * share(long, (x) => x > 20));
    }
    expect(share(far(36), (x) => x < -20)).toBeGreaterThan(2 * share(far(5), (x) => x < -20));
    expect(Math.min(...far(54))).toBeGreaterThan(-132);
  });
  it('is the same every time, and the first of them are a fair sample', () => {
    const p = ask();
    expect(scatter(p, 400)).toEqual(scatter(p, 400));
    expect(scatter(p, 64)).toEqual(scatter(p, 400).slice(0, 128));
    const [few, all] = [ovalOf(scatter(p, 64)), ovalOf(scatter(p, 400))];
    expect(Math.abs(few.along - all.along)).toBeLessThan(2);
    expect(Math.abs(few.alongM / all.alongM - 1)).toBeLessThan(0.15);
  });
  it('one at a time comes out like the rest', () => {
    const p = ask();
    const next = dice(4);
    const many = Float32Array.from(Array.from({ length: 4000 }, () => oneShot(p, next)).flat());
    const [a, b] = [ovalOf(many), ovalOf(scatter(p, 400))];
    expect(Math.abs(a.alongM / b.alongM - 1)).toBeLessThan(0.08);
    expect(Math.abs(a.acrossM / b.acrossM - 1)).toBeLessThan(0.08);
  });
  it('goes the way the player usually misses', () => {
    const way = (miss: Club['miss']) => {
      const { long, right } = parts(scatter(ask({}, { miss }), 400));
      return [mean(long), mean(right)] as const;
    };
    const [long, right] = way('none');
    expect(Math.abs(right)).toBeLessThan(0.5);
    expect(way('left')[1]).toBeLessThan(-2.5);
    expect(way('right')[1]).toBeGreaterThan(2.5);
    expect(way('short')[0]).toBeLessThan(long - 2);
    expect(way('long')[0]).toBeGreaterThan(long + 2);
  });
  it('is wider from a poor lie, with a part swing and when the position is poor', () => {
    const wide = (more: Partial<PatternQuestion>) => ovalOf(scatter(ask(more), 400));
    const good = wide({});
    expect(wide({ lieSpread: 1.6 }).acrossM).toBeGreaterThan(good.acrossM * 1.4);
    expect(wide({ size: 'half' }).alongM).toBeGreaterThan(good.alongM * 1.1);
    expect(wide({ accuracyM: 30 }).acrossM).toBeGreaterThan(good.acrossM * 1.5);
    expect(wide({ accuracyM: 3 }).acrossM / good.acrossM).toBeLessThan(1.05);
  });
  it('a draw starts right and a fade left, and both come back', () => {
    expect(curveAt('draw', 150, 0.5)).toBeGreaterThan(1);
    expect(curveAt('fade', 150, 0.5)).toBe(-curveAt('draw', 150, 0.5));
    expect([curveAt('draw', 150, 0), curveAt('draw', 150, 1), curveAt('straight', 150, 0.5)].map(Math.abs)).toEqual([0, 0, 0]);
  });
});
