/** Forecast from Open-Meteo: free, no key, and only the course's place is sent. */
import type { LngLat } from '../geo/geo.ts';

export interface WeatherHour {
  /** Start of the hour. */
  time: number;
  windKmh: number;
  /** The strongest during the hour. */
  gustKmh: number | null;
  /** Where it comes from, by the compass. */
  windFromDeg: number;
  tempC: number;
  /** At the ground there, not adjusted to sea level. */
  pressureHpa: number | null;
  humidity: number | null;
  /** Falling during the hour. */
  rainMm: number | null;
}
export interface Weather {
  courseId: string;
  fetchedAt: number;
  hours: WeatherHour[];
}

const HOUR = 3_600_000;
const FIELDS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'temperature_2m', 'surface_pressure', 'relative_humidity_2m', 'precipitation'] as const;
type Field = (typeof FIELDS)[number];

/** Two decimals is about a kilometre: close enough for a forecast, and nothing about the player. */
export function weatherUrl([lng, lat]: LngLat): string {
  const ask = { latitude: lat.toFixed(2), longitude: lng.toFixed(2), hourly: FIELDS.join(), wind_speed_unit: 'kmh', temperature_unit: 'celsius', precipitation_unit: 'mm', timeformat: 'unixtime', forecast_days: '3' };
  // Their addresses have plain commas in them.
  return `https://api.open-meteo.com/v1/forecast?${Object.entries(ask).map(([k, v]) => `${k}=${v}`).join('&')}`;
}

/** Null when the reply isn't one we understand. Hours with no wind or temperature are left out, not filled in. */
export function parseWeather(courseId: string, reply: unknown, fetchedAt: number): Weather | null {
  const hourly = (reply as { hourly?: Partial<Record<Field | 'time', unknown>> } | null)?.hourly;
  const units = (reply as { hourly_units?: Partial<Record<Field, string>> } | null)?.hourly_units;
  if (!hourly || !Array.isArray(hourly.time) || (units && (units.wind_speed_10m !== 'km/h' || !units.temperature_2m?.endsWith('C')))) return null;
  const get = (f: Field, i: number, min: number, max: number): number | null => {
    const v = Array.isArray(hourly[f]) ? (hourly[f][i] as unknown) : null;
    return typeof v === 'number' && v >= min && v <= max ? v : null;
  };
  const hours = hourly.time.flatMap((t: unknown, i): WeatherHour[] => {
    const windKmh = get('wind_speed_10m', i, 0, 400);
    const from = get('wind_direction_10m', i, 0, 360);
    const tempC = get('temperature_2m', i, -60, 60);
    if (typeof t !== 'number' || windKmh === null || from === null || tempC === null) return [];
    // Theirs are for the hour just gone, so the hour that starts now is in the next one.
    const next = (hourly.time as unknown[])[i + 1] === t + 3600 ? i + 1 : -1;
    return [
      {
        time: t * 1000,
        windKmh,
        gustKmh: get('wind_gusts_10m', next, 0, 500),
        windFromDeg: from % 360,
        tempC,
        pressureHpa: get('surface_pressure', i, 500, 1100),
        humidity: get('relative_humidity_2m', i, 0, 100),
        rainMm: get('precipitation', next, 0, 500),
      },
    ];
  });
  hours.sort((a, b) => a.time - b.time);
  return hours.length ? { courseId, fetchedAt, hours } : null;
}

const mix = (a: number, b: number, part: number): number => a + (b - a) * part;
const mixKnown = (a: number | null, b: number | null, part: number): number | null => (a === null || b === null ? (part < 0.5 ? a : b) : mix(a, b, part));
const RAD = Math.PI / 180;

/** Wind is mixed as an arrow, so it goes from 350 to 10 by way of north, and a breath of air has little say in the direction. */
function mixFrom(a: WeatherHour, b: WeatherHour, part: number): number {
  const x = mix(a.windKmh * Math.sin(a.windFromDeg * RAD), b.windKmh * Math.sin(b.windFromDeg * RAD), part);
  const y = mix(a.windKmh * Math.cos(a.windFromDeg * RAD), b.windKmh * Math.cos(b.windFromDeg * RAD), part);
  if (Math.hypot(x, y) < 0.5) return (part < 0.5 ? a : b).windFromDeg;
  return (Math.atan2(x, y) / RAD + 360) % 360;
}

/** The forecast for a moment, between the two hours around it. Null when it doesn't reach that far. */
export function weatherAt(w: Weather | null | undefined, time: number): WeatherHour | null {
  if (!w) return null;
  const i = w.hours.findLastIndex((h) => h.time <= time);
  const a = w.hours[i];
  if (!a) return null;
  if (a.time === time) return a;
  const b = w.hours[i + 1];
  if (!b || b.time - a.time > HOUR) return null;
  const part = (time - a.time) / HOUR;
  return {
    time,
    windKmh: mix(a.windKmh, b.windKmh, part),
    gustKmh: a.gustKmh,
    windFromDeg: mixFrom(a, b, part),
    tempC: mix(a.tempC, b.tempC, part),
    pressureHpa: mixKnown(a.pressureHpa, b.pressureHpa, part),
    humidity: mixKnown(a.humidity, b.humidity, part),
    rainMm: a.rainMm,
  };
}

/** "just now", "12 min old", "3 h old" */
export function sayAge(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 2) return 'just now';
  if (min < 60) return `${min}\u00a0min old`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}\u00a0h old` : `${Math.round(h / 24)} days old`;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
/** The compass point it comes from, as a forecaster says it. */
export const compassPoint = (deg: number): string => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
