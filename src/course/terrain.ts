import type { TerrainMeta } from './types.ts';

/**
 * Compact terrain layout: a ground layer (signed steps from `baseM`, 2 bytes) followed by an
 * optional canopy layer (height of trees and buildings above ground, 1 byte), gzipped.
 *
 * Each ground value is stored as the difference from a prediction made from its left, upper
 * and upper-left neighbours, with low and high bytes split. Smooth ground becomes mostly
 * zeros, which is what lets gzip shrink it.
 */
export const GROUND_NODATA = -32768;
export const CANOPY_NODATA = 255;

export interface Terrain {
  meta: TerrainMeta;
  /** Metres NZVD2016, NaN where unknown. Row by row from the north-west corner. */
  ground: Float32Array;
  /** Metres above ground, NaN where unknown. Null when there is no surface model. */
  canopy: Float32Array | null;
}

export function encodeTerrain(
  ground: Float32Array,
  canopy: Float32Array | null,
  width: number,
  baseM: number,
  groundUnit: number,
  canopyUnit: number,
): Uint8Array {
  const n = ground.length;
  const out = new Uint8Array(n * 2 + (canopy ? n : 0));
  const q = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const v = ground[i]!;
    q[i] = Number.isNaN(v) ? GROUND_NODATA : Math.max(-32767, Math.min(32767, Math.round((v - baseM) / groundUnit)));
  }
  for (let i = 0; i < n; i++) {
    const d = (q[i]! - predict(q, i, width)) & 0xffff;
    // Zigzag, so small negative steps are small numbers too.
    const s = d > 0x7fff ? d - 0x10000 : d;
    const z = ((s << 1) ^ (s >> 31)) & 0xffff;
    out[i] = z & 0xff;
    out[n + i] = z >> 8;
  }
  if (canopy) {
    for (let i = 0; i < n; i++) {
      const v = canopy[i]!;
      out[2 * n + i] = Number.isNaN(v) ? CANOPY_NODATA : Math.min(254, Math.max(0, Math.round(v / canopyUnit)));
    }
  }
  return out;
}

export function decodeTerrain(bytes: Uint8Array, meta: TerrainMeta): Terrain {
  const n = meta.width * meta.height;
  const expected = n * (meta.canopy ? 3 : 2);
  if (bytes.length !== expected) throw new Error(`Terrain file is ${bytes.length} bytes, expected ${expected}`);
  const q = new Int16Array(n);
  const ground = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const z = bytes[i]! | (bytes[n + i]! << 8);
    const s = (z >>> 1) ^ -(z & 1);
    q[i] = predict(q, i, meta.width) + s;
    ground[i] = q[i] === GROUND_NODATA ? NaN : meta.ground.baseM + q[i]! * meta.ground.unitM;
  }
  let canopy: Float32Array | null = null;
  if (meta.canopy) {
    canopy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = bytes[2 * n + i]!;
      canopy[i] = v === CANOPY_NODATA ? NaN : v * meta.canopy.unitM;
    }
  }
  return { meta, ground, canopy };
}

function predict(q: Int16Array, i: number, width: number): number {
  const x = i % width;
  const left = x > 0 ? q[i - 1]! : null;
  const up = i >= width ? q[i - width]! : null;
  if (left === null) return up ?? 0;
  if (up === null) return left;
  const upLeft = q[i - width - 1]!;
  if (left === GROUND_NODATA || up === GROUND_NODATA || upLeft === GROUND_NODATA) return left;
  return left + up - upLeft;
}

/** Bilinear lookup at an EPSG:2193 point. NaN outside the grid or next to missing data. */
export function sampleTerrain(t: Terrain, layer: 'ground' | 'canopy', e: number, n: number): number {
  const g = layer === 'ground' ? t.ground : t.canopy;
  if (!g) return NaN;
  const { originE, originN, resolutionM: r, width: w, height: h } = t.meta;
  const x = (e - originE) / r - 0.5;
  const y = (originN - n) / r - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) return NaN;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  return (g[i]! * (1 - fx) + g[i + 1]! * fx) * (1 - fy) + (g[i + w]! * (1 - fx) + g[i + w + 1]! * fx) * fy;
}
