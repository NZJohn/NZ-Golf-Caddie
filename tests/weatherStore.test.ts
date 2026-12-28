import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/store/db.ts';
import { fetchWeather } from '../src/store/weather.ts';

const T0 = 1_800_000_000 - (1_800_000_000 % 3600);
const reply = (kmh: number) => ({
  hourly_units: { wind_speed_10m: 'km/h', temperature_2m: '°C' },
  hourly: { time: [T0, T0 + 3600], wind_speed_10m: [kmh, kmh], wind_direction_10m: [270, 270], temperature_2m: [12, 12] },
});
const ok = (kmh: number) => new Response(JSON.stringify(reply(kmh)));
const ask = vi.fn<typeof fetch>();
const kept = () => db.weather.get('wanaka-golf-club');

beforeEach(async () => {
  await db.weather.clear();
  ask.mockReset();
  vi.stubGlobal('fetch', ask);
});
afterEach(() => void vi.unstubAllGlobals());

describe('fetching a forecast', () => {
  it('keeps it, and asks once however many screens want it', async () => {
    ask.mockImplementation(async () => ok(20));
    expect(await Promise.all([fetchWeather('wanaka-golf-club'), fetchWeather('wanaka-golf-club')])).toEqual([true, true]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(String(ask.mock.calls[0]![0])).toContain('latitude=-44.70&longitude=169.14&');
    expect((await kept())!.hours[0]!.windKmh).toBe(20);
  });
  it('sends nothing about the player or the app', async () => {
    ask.mockImplementation(async () => ok(20));
    await fetchWeather('wanaka-golf-club');
    expect(ask.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(ask.mock.calls[0]![1]!.headers).toBeUndefined();
  });
  it('leaves the last one alone when the next doesn’t come, or makes no sense', async () => {
    ask.mockImplementation(async () => ok(20));
    await fetchWeather('wanaka-golf-club');
    const last = await kept();
    ask.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await fetchWeather('wanaka-golf-club')).toBe(false);
    ask.mockResolvedValueOnce(new Response('{"error":true}', { status: 429 }));
    expect(await fetchWeather('wanaka-golf-club')).toBe(false);
    ask.mockResolvedValueOnce(new Response('<html>Sign in to the club wifi</html>'));
    expect(await fetchWeather('wanaka-golf-club')).toBe(false);
    expect(await kept()).toEqual(last);
    // And it works again afterwards.
    ask.mockResolvedValueOnce(ok(35));
    expect(await fetchWeather('wanaka-golf-club')).toBe(true);
    expect((await kept())!.hours[0]!.windKmh).toBe(35);
  });
  it('asks nobody about a course it can’t place', async () => {
    expect(await fetchWeather('no-such-course')).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});
