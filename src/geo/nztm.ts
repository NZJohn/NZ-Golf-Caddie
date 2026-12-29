import type { LngLat, XY } from './geo.ts';

/**
 * New Zealand Transverse Mercator 2000 (EPSG:2193), the projection of all LINZ rasters, by Krüger's series as LINZ and the EPSG
 * give it, on the GRS80 ellipsoid. It is good to far less than a millimetre anywhere in New Zealand. Written out here because the
 * library that did it before was a tenth of everything the phone had to read at each start. `tests/geo.test.ts` holds the two together.
 *
 * NZGD2000 is treated as equal to WGS84. The real difference is plate motion since the
 * year 2000, now roughly a metre. See DECISIONS.md, "Datum".
 */
const RAD = Math.PI / 180;
const F = 1 / 298.257222101;
const E = Math.sqrt(F * (2 - F));
const N = F / (2 - F);
/** Metres to one unit of the sums below. */
const SCALE = ((0.9996 * 6378137) / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const [EAST, NORTH, MERIDIAN] = [1_600_000, 10_000_000, 173 * RAD];
const TO = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16 + (41 * N ** 4) / 180, (13 * N ** 2) / 48 - (3 * N ** 3) / 5 + (557 * N ** 4) / 1440, (61 * N ** 3) / 240 - (103 * N ** 4) / 140, (49561 * N ** 4) / 161280];
const BACK = [-N / 2 + (2 * N ** 2) / 3 - (37 * N ** 3) / 96 + N ** 4 / 360, -(N ** 2) / 48 - N ** 3 / 15 + (437 * N ** 4) / 1440, (-17 * N ** 3) / 480 + (37 * N ** 4) / 840, (-4397 * N ** 4) / 161280];

/** Adds the terms of one of the two series. */
function bend(terms: number[], up: number, across: number): XY {
  let [y, x] = [up, across];
  terms.forEach((t, i) => {
    const k = 2 * (i + 1);
    y += t * Math.sin(k * up) * Math.cosh(k * across);
    x += t * Math.cos(k * up) * Math.sinh(k * across);
  });
  return [x, y];
}
/** The slope of the latitude as the map sees it, from the real one. */
function conformal(slope: number): number {
  const s = Math.sinh(E * Math.atanh((E * slope) / Math.hypot(1, slope)));
  return slope * Math.hypot(1, s) - s * Math.hypot(1, slope);
}

export function toNZTM([lng, lat]: LngLat): XY {
  const slope = conformal(Math.tan(lat * RAD));
  const turn = lng * RAD - MERIDIAN;
  const [x, y] = bend(TO, Math.atan2(slope, Math.cos(turn)), Math.asinh(Math.sin(turn) / Math.hypot(slope, Math.cos(turn))));
  return [EAST + SCALE * x, NORTH + SCALE * y];
}
export function fromNZTM([e, n]: XY): LngLat {
  const [x, y] = bend(BACK, (n - NORTH) / SCALE, (e - EAST) / SCALE);
  const want = Math.sin(y) / Math.hypot(Math.sinh(x), Math.cos(y));
  // Newton's way back. Two rounds are enough, and a third costs nothing.
  let slope = want;
  for (let i = 0; i < 3; i++) {
    const got = conformal(slope);
    slope += ((want - got) / Math.hypot(1, got)) * ((1 + (1 - E * E) * slope * slope) / ((1 - E * E) * Math.hypot(1, slope)));
  }
  return [(MERIDIAN + Math.atan2(Math.sinh(x), Math.cos(y))) / RAD, Math.atan(slope) / RAD];
}
