/** When the light goes, worked out from the place and the date alone. Good to about a minute. Pure. */
import type { LngLat } from '../geo/geo.ts';

const DAY = 86_400_000;
const RAD = Math.PI / 180;
const sin = (d: number): number => Math.sin(d * RAD);
const cos = (d: number): number => Math.cos(d * RAD);

/** Where the sun is: how far south or north of the equator, and minutes a sundial is ahead of the clock. NOAA's formulas. */
function sun(time: number): { decl: number; ahead: number } {
  const t = (time / DAY - 10957.5) / 36525; // centuries since 2000
  const long = 280.46646 + t * (36000.76983 + t * 0.0003032);
  const anomaly = 357.52911 + t * (35999.05029 - t * 0.0001537);
  const e = 0.016708634 - t * 0.000042037;
  const centre = sin(anomaly) * (1.914602 - t * 0.004817) + sin(2 * anomaly) * 0.019993 + sin(3 * anomaly) * 0.000289;
  const node = 125.04 - 1934.136 * t;
  const seen = long + centre - 0.00569 - 0.00478 * sin(node);
  const tilt = 23.439291 - t * 0.0130042 + 0.00256 * cos(node);
  const y = Math.tan((tilt / 2) * RAD) ** 2;
  const ahead = y * sin(2 * long) - 2 * e * sin(anomaly) + 4 * e * y * sin(anomaly) * cos(2 * long) - 0.5 * y * y * sin(4 * long) - 1.25 * e * e * sin(2 * anomaly);
  return { decl: Math.asin(sin(tilt) * sin(seen)) / RAD, ahead: (4 * ahead) / RAD };
}

/** When the sun's middle passes a height, going down after noon or coming up before it. Null when it doesn't that day. */
function passes([lng, lat]: LngLat, noon: number, height: number, side: 1 | -1): number | null {
  let time = noon;
  // The sun moves while the day goes on, so work it out again for the time that came out.
  for (let i = 0; i < 3; i++) {
    const { decl, ahead } = sun(time);
    const c = (sin(height) - sin(lat) * sin(decl)) / (cos(lat) * cos(decl));
    if (Math.abs(c) > 1) return null;
    time = noon + (-4 * lng - ahead + side * 4 * (Math.acos(c) / RAD)) * 60_000;
  }
  return time;
}

export interface Daylight {
  sunrise: number;
  sunset: number;
  /** End of civil twilight. After this a ball is hard to follow, and before it on a dull day. */
  dark: number;
}
/** For the day it is at that place at `time`. Null near the poles, where there may be no sunset. */
export function daylight(at: LngLat, time: number): Daylight | null {
  // Noon by the clock in Greenwich on the day it is here, which can be the day before there.
  const noon = Math.floor((time + at[0] * 240_000) / DAY) * DAY + DAY / 2;
  const sunrise = passes(at, noon, -0.833, -1);
  const sunset = passes(at, noon, -0.833, 1);
  const dark = passes(at, noon, -6, 1);
  return sunrise === null || sunset === null || dark === null ? null : { sunrise, sunset, dark };
}

/** Whether a round that finishes then has light to the end: 'tight' is after sunset, 'dark' after the last of the light. */
export const lightAt = (day: Daylight, finish: number): 'fine' | 'tight' | 'dark' => (finish <= day.sunset ? 'fine' : finish <= day.dark ? 'tight' : 'dark');
