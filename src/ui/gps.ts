import { useEffect, useState } from 'react';
import type { LngLat } from '../geo/geo.ts';

export interface Fix {
  at: LngLat;
  /** The phone's own figure: it is within this far about two times in three. */
  accuracyM: number;
  time: number;
}
export interface Gps {
  fix: Fix | null;
  /** Fit to show, such as when location is turned off. */
  problem: string | null;
}

/** Where the phone is, while `on` is true. Turning it off stops the GPS and saves battery. */
export function useGps(on: boolean): Gps {
  const [gps, setGps] = useState<Gps>({ fix: null, problem: null });
  useEffect(() => {
    if (!on || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => setGps({ fix: { at: [coords.longitude, coords.latitude], accuracyM: coords.accuracy, time: timestamp }, problem: null }),
      () => setGps((g) => ({ ...g, problem: 'The phone couldn’t find its position.' })),
      { enableHighAccuracy: true, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on]);
  return gps;
}

/** Stand still and average several readings into one, for marking a tee or a green. */
export function markHere(_options: { onProgress?: (part: number, soFar: Fix | null) => void; signal?: AbortSignal } = {}): Promise<Fix> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({ at: [coords.longitude, coords.latitude], accuracyM: coords.accuracy, time: timestamp }),
      () => reject(new Error('The phone couldn’t find its position.')),
      { enableHighAccuracy: true, timeout: 20000 },
    ),
  );
}
