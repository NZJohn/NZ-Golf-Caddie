import { describe, expect, it } from 'vitest';
import { decodeTerrain, encodeTerrain, sampleTerrain } from '../src/course/terrain.ts';
import type { TerrainMeta } from '../src/course/types.ts';

describe('terrain file', () => {
  const w = 40;
  const h = 30;
  const ground = new Float32Array(w * h).map((_, i) => 280 + Math.sin(i / 9) * 60 + (i % w) * 0.3);
  const canopy = new Float32Array(w * h).map((_, i) => (i % 11 === 0 ? 12.5 : 0));
  ground[0] = NaN;
  ground[77] = NaN;
  canopy[5] = NaN;
  const meta: TerrainMeta = {
    file: 'x',
    originE: 1000,
    originN: 5000,
    resolutionM: 1,
    width: w,
    height: h,
    ground: { source: 'lidar-1m', coverage: 1, surveys: [], baseM: 280, unitM: 0.02 },
    canopy: { source: 'lidar-dsm-minus-dem', coverage: 1, surveys: [], unitM: 0.25 },
    bytes: 0,
  };
  const t = decodeTerrain(encodeTerrain(ground, canopy, w, 280, 0.02, 0.25), meta);

  it('round trips heights within 1 cm and keeps gaps as gaps', () => {
    for (let i = 0; i < ground.length; i++) {
      if (Number.isNaN(ground[i]!)) expect(t.ground[i]).toBeNaN();
      else expect(Math.abs(t.ground[i]! - ground[i]!)).toBeLessThan(0.0101);
    }
    expect(t.canopy![5]).toBeNaN();
    expect(t.canopy![11]).toBe(12.5);
  });
  it('samples between cells and refuses to guess outside', () => {
    expect(sampleTerrain(t, 'ground', 1010.5, 4989.5)).toBeCloseTo(ground[10 * w + 10]!, 1);
    expect(sampleTerrain(t, 'ground', 999, 4989)).toBeNaN();
    expect(sampleTerrain(t, 'ground', 1001, 4999)).toBeNaN();
  });
  it('rejects a truncated file', () => {
    expect(() => decodeTerrain(new Uint8Array(10), meta)).toThrow(/expected/);
  });
});
