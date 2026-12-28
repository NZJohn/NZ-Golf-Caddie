/** A pretend GPS. Its error is mostly the lasting kind real GPS has: it wanders over about 40 seconds, with a little that is fresh each time. */
import type { XY } from '../src/geo/geo.ts';

/** Repeatable normally distributed numbers. */
export function noise(seed: number): () => number {
  let a = seed;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
/** How far out each reading is, one a second. `n` is from `noise`. */
export function gpsError(n: () => number, accuracyM: number): () => XY {
  const sigma = accuracyM / 1.515; // the size that puts two readings in three inside accuracyM
  const lasting = sigma * Math.sqrt(0.85);
  const fresh = sigma * Math.sqrt(0.15);
  const keep = Math.exp(-1 / 40);
  let e: XY = [n() * lasting, n() * lasting];
  return () => {
    const out: XY = [e[0] + n() * fresh, e[1] + n() * fresh];
    e = [e[0] * keep + n() * lasting * Math.sqrt(1 - keep ** 2), e[1] * keep + n() * lasting * Math.sqrt(1 - keep ** 2)];
    return out;
  };
}
