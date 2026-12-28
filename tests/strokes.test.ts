import { describe, expect, it } from 'vitest';
import { PLACES, strokesAt, strokesFor, usualStrokes } from '../src/caddie/strokes.ts';

describe('strokes to finish from each place', () => {
  it.each([null, -5, 0, 10, 18, 36, 54])('makes sense for a handicap of %s', (handicap) => {
    const table = usualStrokes(handicap);
    const s = strokesFor(table);
    for (const p of PLACES) {
      for (let i = 1; i < table[p].length; i++) expect(table[p][i]![1], `${p} ${table[p][i]![0]} m`).toBeGreaterThan(table[p][i - 1]![1]);
      for (let m = 1; m <= 700; m++) expect(strokesAt(s, p, m)).toBeGreaterThan(strokesAt(s, p, m - 1));
    }
    for (let m = 1; m <= 700; m++) {
      const [green, fairway, rough, sand, recovery] = (['green', 'fairway', 'rough', 'sand', 'recovery'] as const).map((p) => strokesAt(s, p, m)) as [number, number, number, number, number];
      expect(green).toBeLessThanOrEqual(fairway);
      expect(rough).toBeGreaterThan(fairway);
      expect(sand).toBeGreaterThanOrEqual(rough);
      expect(recovery).toBeGreaterThan(rough);
    }
  });
  it('is what such players usually score', () => {
    const from = (h: number, p: 'tee' | 'green', m: number) => strokesAt(strokesFor(usualStrokes(h)), p, m);
    // Holes of an ordinary length: about par for a scratch player, and about one more for a 20.
    expect(from(0, 'tee', 360)).toBeGreaterThan(3.9);
    expect(from(0, 'tee', 360)).toBeLessThan(4.2);
    expect(from(20, 'tee', 360)).toBeGreaterThan(5);
    expect(from(20, 'tee', 360)).toBeLessThan(5.4);
    expect(from(20, 'tee', 480) - from(0, 'tee', 480)).toBeGreaterThan(1.2);
    expect(from(20, 'green', 10)).toBeGreaterThan(2);
    expect(from(20, 'green', 10)).toBeLessThan(2.2);
    expect(from(36, 'tee', 360)).toBeGreaterThan(from(20, 'tee', 360) + 0.7);
  });
  it('a slip of the finger never makes further, or sand, look better', () => {
    const t = usualStrokes(18);
    t.sand = t.sand.map(([d]) => [d, 1]);
    t.fairway[3] = [100, 0.3];
    t.rough = [[50, 9], [10, 2], [200, Number.NaN]];
    t.recovery = [];
    const s = strokesFor(t);
    for (const p of PLACES) for (let m = 1; m <= 700; m++) expect(strokesAt(s, p, m)).toBeGreaterThan(strokesAt(s, p, m - 1));
    for (let m = 1; m <= 700; m++) expect(strokesAt(s, 'sand', m)).toBeGreaterThanOrEqual(strokesAt(s, 'fairway', m));
    expect(strokesAt(s, 'fairway', -3)).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(strokesAt(s, 'recovery', 5000))).toBe(true);
  });
});
