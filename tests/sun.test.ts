import { describe, expect, it } from 'vitest';
import type { LngLat } from '../src/geo/geo.ts';
import { daylight, lightAt } from '../src/round/sun.ts';

const PLACES: Record<string, LngLat> = { Auckland: [174.767, -36.843], Bluff: [168.345, -46.6], Dunedin: [170.503, -45.879], Lyttelton: [172.72, -43.607] };
/** From LINZ's New Zealand Nautical Almanac 2026/27, sunrise and sunset tables. In standard time, an hour behind summer time. */
const PUBLISHED: [date: string, times: Record<string, [rise: string, set: string]>][] = [
  ['2026-09-19', { Auckland: ['06:16', '18:15'], Bluff: ['06:43', '18:39'], Dunedin: ['06:34', '18:31'], Lyttelton: ['06:25', '18:22'] }],
  ['2026-12-18', { Auckland: ['04:57', '19:38'], Bluff: ['04:48', '20:38'], Dunedin: ['04:42', '20:26'], Lyttelton: ['04:43', '20:08'] }],
  ['2027-01-07', { Auckland: ['05:10', '19:44'], Bluff: ['05:03', '20:42'], Dunedin: ['04:57', '20:30'], Lyttelton: ['04:57', '20:13'] }],
  ['2027-04-07', { Auckland: ['06:39', '18:07'], Bluff: ['07:12', '18:25'], Dunedin: ['07:03', '18:17'], Lyttelton: ['06:52', '18:10'] }],
  ['2027-04-17', { Auckland: ['06:48', '17:53'], Bluff: ['07:26', '18:06'], Dunedin: ['07:16', '17:59'], Lyttelton: ['07:04', '17:53'] }],
  ['2027-06-16', { Auckland: ['07:32', '17:11'], Bluff: ['08:30', '17:04'], Dunedin: ['08:18', '16:59'], Lyttelton: ['08:01', '16:58'] }],
  ['2027-06-26', { Auckland: ['07:35', '17:13'], Bluff: ['08:32', '17:06'], Dunedin: ['08:21', '17:01'], Lyttelton: ['08:04', '17:00'] }],
];

describe('sunset', () => {
  it('agrees with the 56 published times to within two minutes', () => {
    const off: number[] = [];
    for (const [date, times] of PUBLISHED) {
      for (const [name, [rise, set]] of Object.entries(times)) {
        const day = daylight(PLACES[name]!, Date.parse(`${date}T12:00+12:00`))!;
        off.push((day.sunrise - Date.parse(`${date}T${rise}+12:00`)) / 60_000, (day.sunset - Date.parse(`${date}T${set}+12:00`)) / 60_000);
      }
    }
    const size = off.map(Math.abs).sort((a, b) => a - b);
    console.log(`sun: typically ${size[28]!.toFixed(1)} min from LINZ's times, ${size.at(-1)!.toFixed(1)} at most`);
    expect(off).toHaveLength(56);
    expect(size.at(-1)).toBeLessThan(2);
  });
  it('gives the same evening whatever time of day it is asked, summer time or not', () => {
    const wanaka: LngLat = [169.13, -44.7];
    for (const clock of ['06:30', '12:00', '18:00', '21:45', '23:00']) {
      const day = daylight(wanaka, Date.parse(`2026-12-28T${clock}+13:00`))!;
      expect(new Date(day.sunset).toISOString().slice(0, 16), clock).toBe('2026-12-28T08:31');
      expect(day.dark - day.sunset).toBeGreaterThan(30 * 60_000);
    }
  });
  it('works across the 180° line, for the Chathams', () => {
    const chathams = daylight([-176.55, -43.95], Date.parse('2026-12-28T12:00+13:45'))!;
    const day = (chathams.sunset - Date.parse('2026-12-28T00:00+13:45')) / 3_600_000;
    expect(day).toBeGreaterThan(21);
    expect(day).toBeLessThan(22);
  });
  it('has nothing to say where the sun stays up', () => {
    expect(daylight([25, 78], Date.parse('2026-06-21T12:00Z'))).toBeNull();
  });
  it('warns by when a round will finish', () => {
    const day = daylight([169.13, -44.7], Date.parse('2026-06-21T12:00+12:00'))!;
    expect(lightAt(day, day.sunset - 60_000)).toBe('fine');
    expect(lightAt(day, day.sunset + 60_000)).toBe('tight');
    expect(lightAt(day, day.dark + 60_000)).toBe('dark');
  });
});
