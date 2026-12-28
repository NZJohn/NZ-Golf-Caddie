/** The forecast for a course, kept so that the last one still works with no signal. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LngLat } from '../geo/geo.ts';
import { parseWeather, weatherAt, weatherUrl, type Weather, type WeatherHour } from '../round/weather.ts';
import { provider } from './courses.ts';
import { db } from './db.ts';

/** Older than this, it is fetched again as soon as there is a signal. */
export const STALE_MS = 30 * 60_000;
/** After a try that failed. */
const RETRY_MS = 2 * 60_000;
const GIVE_UP_MS = 15_000;

type Getting = 'idle' | 'loading' | 'failed';
interface Job {
  state: Getting;
  triedAt: number;
  running: Promise<boolean> | null;
}
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
const set = (id: string, job: Job): void => {
  jobs.set(id, job);
  for (const f of listeners) f();
};

const placeOf = async (id: string): Promise<LngLat | null> => provider.list().find((c) => c.id === id)?.centre ?? (await db.packs.get(id))?.pack.centre ?? null;

/** Fetches a new forecast and keeps it. Says whether one came. Only the course's place is sent. */
export function fetchWeather(courseId: string): Promise<boolean> {
  const now = jobs.get(courseId);
  if (now?.running) return now.running;
  const get = async (): Promise<boolean> => {
    const place = await placeOf(courseId);
    if (!place) return false;
    const reply = await fetch(weatherUrl(place), { signal: AbortSignal.timeout(GIVE_UP_MS), credentials: 'omit', referrerPolicy: 'no-referrer' });
    const weather = reply.ok ? parseWeather(courseId, await reply.json(), Date.now()) : null;
    if (!weather) return false;
    await db.weather.put(weather);
    return true;
  };
  const running = get()
    .catch(() => false)
    .then((ok) => {
      set(courseId, { state: ok ? 'idle' : 'failed', triedAt: Date.now(), running: null });
      return ok;
    });
  set(courseId, { state: 'loading', triedAt: Date.now(), running });
  return running;
}

async function freshen(courseId: string): Promise<void> {
  const job = jobs.get(courseId);
  if (job?.running || document.hidden || !navigator.onLine) return;
  const now = Date.now();
  if (job?.state === 'failed' && now - job.triedAt < RETRY_MS) return;
  const have = await db.weather.get(courseId);
  const age = have ? now - have.fetchedAt : Infinity;
  // A clock that has been put back would otherwise keep an old forecast for good.
  if (age > STALE_MS || age < 0) await fetchWeather(courseId);
}

export interface Forecast {
  /** Undefined while looking, null when the phone has none. */
  weather: Weather | null | undefined;
  /** The forecast for this minute. Null when there is none, or it is too old to reach now. */
  now: WeatherHour | null;
  /** Since it was fetched. Always show it: see `sayAge`. */
  ageMs: number | null;
  state: Getting;
  refresh(): void;
}

/**
 * The newest forecast there is, kept fresh while a screen uses it: when it opens, when the phone wakes or finds a
 * signal, and every minute it looks whether half an hour has gone by. Null asks for nothing.
 */
export function useWeather(courseId: string | null): Forecast {
  const weather = useLiveQuery(async () => (courseId ? ((await db.weather.get(courseId)) ?? null) : null), [courseId]);
  const state = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => (courseId && jobs.get(courseId)?.state) || 'idle',
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!courseId) return;
    const look = () => {
      if (document.hidden) return;
      setNow(Date.now());
      void freshen(courseId);
    };
    look();
    const timer = window.setInterval(look, 60_000);
    window.addEventListener('online', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [courseId]);
  // One that has just come is newer than the last time anyone looked at the clock.
  const time = Math.max(now, weather?.fetchedAt ?? 0);
  return {
    weather,
    now: weatherAt(weather, time),
    ageMs: weather ? time - weather.fetchedAt : null,
    state,
    refresh: () => void (courseId && fetchWeather(courseId)),
  };
}
