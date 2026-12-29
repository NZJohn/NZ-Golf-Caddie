import { describe, expect, it } from 'vitest';
import { compassPoint, parseWeather, sayAge, weatherAt, weatherUrl, type Weather, type WeatherHour } from '../src/round/weather.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 28, 20) / 1000;
/** As Open-Meteo sends it. */
const reply = (change: object = {}) => ({
  latitude: -44.75,
  longitude: 169.125,
  utc_offset_seconds: 0,
  timezone: 'GMT',
  elevation: 320,
  hourly_units: { time: 'unixtime', wind_speed_10m: 'km/h', wind_direction_10m: '°', wind_gusts_10m: 'km/h', temperature_2m: '°C', surface_pressure: 'hPa', relative_humidity_2m: '%', precipitation: 'mm' },
  hourly: {
    time: [T0, T0 + 3600, T0 + 7200],
    wind_speed_10m: [10, 20, 30],
    wind_direction_10m: [350, 10, 90],
    wind_gusts_10m: [15, 32, 45],
    temperature_2m: [12, 14, 18],
    surface_pressure: [975, 976, 977],
    relative_humidity_2m: [70, 60, 50],
    precipitation: [0, 0.4, 0],
    ...change,
  },
});
const read = (change: object = {}): Weather => parseWeather('wanaka', reply(change), 1000)!;
const hour = (time: number, windKmh: number, windFromDeg: number): WeatherHour => ({ time, windKmh, gustKmh: null, windFromDeg, tempC: 10, pressureHpa: null, humidity: null, rainMm: null });
const two = (a: WeatherHour, b: WeatherHour): Weather => ({ courseId: 'x', fetchedAt: 0, hours: [a, b] });

describe('reading a forecast', () => {
  it('keeps each hour, and where the wind comes from', () => {
    const w = read();
    expect(w).toMatchObject({ courseId: 'wanaka', fetchedAt: 1000 });
    expect(w.hours.map((h) => [h.time, h.windKmh, h.windFromDeg])).toEqual([[T0 * 1000, 10, 350], [(T0 + 3600) * 1000, 20, 10], [(T0 + 7200) * 1000, 30, 90]]);
    // Open-Meteo gives the direction it comes from, as forecasters do, and so do we. 90 is an easterly.
    expect(compassPoint(w.hours[2]!.windFromDeg)).toBe('east');
  });
  it('puts gusts and rain in the hour they fall in, not the one after', () => {
    expect(read().hours.map((h) => [h.gustKmh, h.rainMm])).toEqual([[32, 0.4], [45, 0], [null, null]]);
  });
  it('leaves out an hour it knows no wind for, and never fills it in', () => {
    expect(read({ wind_speed_10m: [10, null, 30] }).hours.map((h) => h.windKmh)).toEqual([10, 30]);
    expect(read({ surface_pressure: undefined }).hours[0]).toMatchObject({ pressureHpa: null, windKmh: 10 });
    expect(read({ temperature_2m: [12, 999, 18] }).hours).toHaveLength(2);
  });
  it('turns down what it does not understand', () => {
    expect(parseWeather('x', null, 0)).toBeNull();
    expect(parseWeather('x', { error: true, reason: 'busy' }, 0)).toBeNull();
    expect(parseWeather('x', reply({ wind_speed_10m: [] }), 0)).toBeNull();
    expect(parseWeather('x', { ...reply(), hourly_units: { wind_speed_10m: 'm/s', temperature_2m: '°C' } }, 0)).toBeNull();
    expect(parseWeather('x', '<html>', 0)).toBeNull();
  });
  it('sends the place to two decimals and nothing else', () => {
    const url = new URL(weatherUrl([169.12345678, -44.698765]));
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect([url.searchParams.get('latitude'), url.searchParams.get('longitude')]).toEqual(['-44.70', '169.12']);
    expect([...url.searchParams.keys()].sort()).toEqual(['forecast_days', 'hourly', 'latitude', 'longitude', 'precipitation_unit', 'temperature_unit', 'timeformat', 'wind_speed_unit']);
  });
});

describe('the forecast for a moment', () => {
  it('reads between the hours', () => {
    const at = weatherAt(read(), (T0 + 1800) * 1000)!;
    expect(at.windKmh).toBeCloseTo(15);
    expect(at.tempC).toBeCloseTo(13);
    expect(at.pressureHpa).toBeCloseTo(975.5);
    expect(at.humidity).toBeCloseTo(65);
    expect([at.gustKmh, at.rainMm]).toEqual([32, 0.4]);
  });
  it('turns the wind through north, not all the way round', () => {
    const w = two(hour(0, 20, 350), hour(H, 20, 10));
    expect(weatherAt(w, H / 2)!.windFromDeg % 360).toBeCloseTo(0, 6);
    expect(weatherAt(w, H / 4)!.windFromDeg).toBeGreaterThan(350);
    expect(weatherAt(w, (3 * H) / 4)!.windFromDeg).toBeLessThan(10);
    expect(weatherAt(two(hour(0, 20, 10), hour(H, 20, 350)), H / 4)!.windFromDeg).toBeGreaterThan(0);
  });
  it('gives a real wind more say than a breath of air', () => {
    expect(weatherAt(two(hour(0, 0, 180), hour(H, 20, 270)), H / 4)!.windFromDeg).toBeCloseTo(270);
  });
  it('picks a side when the wind swings right round', () => {
    const w = two(hour(0, 10, 0), hour(H, 10, 180));
    expect([0.25, 0.5, 0.75].map((p) => Math.round(weatherAt(w, p * H)!.windFromDeg))).toEqual([0, 180, 180]);
  });
  it('is exact on the hour, the last one included', () => {
    const w = read();
    for (const h of w.hours) expect(weatherAt(w, h.time)).toEqual(h);
  });
  it('says nothing outside the hours it holds, or across a gap', () => {
    const w = read();
    expect(weatherAt(w, T0 * 1000 - 1)).toBeNull();
    expect(weatherAt(w, (T0 + 7200) * 1000 + 1)).toBeNull();
    expect(weatherAt(read({ wind_speed_10m: [10, null, 30] }), (T0 + 3600) * 1000)).toBeNull();
    expect(weatherAt(null, 0)).toBeNull();
    expect(weatherAt({ courseId: 'x', fetchedAt: 0, hours: [] }, 0)).toBeNull();
  });
});

describe('words', () => {
  it('says how old it is', () => {
    expect([0, 119_000, 12 * 60_000, 59 * 60_000, 3 * H, 50 * H].map(sayAge)).toEqual(['just now', 'just now', '12\u00a0min old', '59\u00a0min old', '3\u00a0h old', '2 days old']);
  });
  it('names the point it comes from', () => {
    expect([0, 22, 23, 200, 315, 359, -10, 360].map(compassPoint)).toEqual(['north', 'north', 'north-east', 'south', 'north-west', 'north', 'north', 'north']);
  });
});
