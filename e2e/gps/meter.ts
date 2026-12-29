import type { Page } from '@playwright/test';
import type { LngLat } from '../../src/geo/geo.ts';

export interface Used {
  /** Seconds since the counting began. */
  seconds: number;
  /** Of those, with the GPS on. */
  gpsOn: number;
  readings: number;
  /** Times the map was drawn, and questions put to the background workers. */
  frames: number;
  asked: number;
  caddie: number;
}
declare global {
  interface Window {
    meter: { go: (to: [lng: number, lat: number], mps: number) => void; used: () => Used; clear: () => void; on: () => boolean };
  }
}
/**
 * A phone in real time that counts what costs battery: how long the GPS is on, how often the map is drawn and how much the
 * background workers are asked. Its GPS gives a reading a second, with the lasting kind of error, starting `wakesMs` after it is
 * turned on. With `noise` 0 a player who stands still gives the same reading every time. Unlike `Outing` nothing is sped up, so the app does just the work that it would do on the course.
 */
export async function meter(page: Page, at: LngLat, { accuracyM = 5, wakesMs = 1200, speed = true, noise = 1 } = {}): Promise<void> {
  await page.context().grantPermissions(['geolocation']);
  await page.addInitScript(
    ([first, accuracy, wakes, hasSpeed, noise]) => {
      const sigma = (accuracy / 1.515) * noise;
      let seed = 11;
      const next = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
      };
      const bell = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
      const now = () => performance.now();
      const hold = Math.exp(-1 / 40);
      let error = [bell() * sigma * 0.92, bell() * sigma * 0.92];
      let [from, to, began, takes, mps] = [first, first, 0, 0, 0];
      const metres = (a: number[], b: number[]) => Math.hypot((b[0]! - a[0]!) * 111_320 * Math.cos((a[1]! * Math.PI) / 180), (b[1]! - a[1]!) * 111_200);
      const where = (): [number, number, number] => {
        const part = takes ? Math.min(1, (now() - began) / takes) : 1;
        return [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part, part < 1 ? mps : 0];
      };
      const watches = new Map<number, { ok: PositionCallback; ready: number }>();
      let id = 0;
      let onFor = 0;
      let since = 0;
      const count = { readings: 0, frames: 0, asked: 0, caddie: 0 };
      let start = 0;
      const clear = () => {
        start = now();
        onFor = 0;
        since = now();
        for (const k of Object.keys(count) as (keyof typeof count)[]) count[k] = 0;
      };
      Object.defineProperty(navigator, 'geolocation', {
        value: {
          watchPosition: (ok: PositionCallback) => {
            if (!watches.size) since = now();
            watches.set(++id, { ok, ready: now() + wakes });
            return id;
          },
          clearWatch: (n: number) => {
            if (watches.delete(n) && !watches.size) onFor += now() - since;
          },
          getCurrentPosition: () => undefined,
        },
      });
      setInterval(() => {
        error = error.map((e) => e * hold + bell() * sigma * 0.92 * Math.sqrt(1 - hold ** 2));
        const [lng, lat, v] = where();
        const say = { longitude: lng + (error[0]! + bell() * sigma * 0.39) / (111_320 * Math.cos((lat * Math.PI) / 180)), latitude: lat + (error[1]! + bell() * sigma * 0.39) / 111_200, accuracy, speed: hasSpeed ? Math.max(0, v + bell() * 0.15) : null };
        for (const w of [...watches.values()]) if (now() >= w.ready) (count.readings++, w.ok({ coords: say, timestamp: Date.now() } as unknown as GeolocationPosition));
      }, 1000);

      // One drawn frame is any number of draw calls between two turns of the screen.
      let drawn = false;
      for (const f of ['drawElements', 'drawArrays'] as const) {
        const real = WebGL2RenderingContext.prototype[f] as (...a: unknown[]) => void;
        (WebGL2RenderingContext.prototype as unknown as Record<string, unknown>)[f] = function (this: unknown, ...a: unknown[]) {
          if (!drawn) (count.frames++, (drawn = true), setTimeout(() => (drawn = false)));
          return real.apply(this, a);
        };
      }
      const post = Worker.prototype.postMessage as (...a: unknown[]) => void;
      Worker.prototype.postMessage = function (this: unknown, ...a: unknown[]) {
        const kind = (a[0] as { ask?: { kind?: string } } | undefined)?.ask?.kind;
        if (kind) count.asked++;
        if (kind === 'caddie') count.caddie++;
        return post.apply(this, a);
      } as Worker['postMessage'];

      window.meter = {
        go: (there, speed) => {
          const [lng, lat] = where();
          [from, to, began, mps] = [[lng, lat], there, now(), speed];
          takes = speed ? (metres(from, to) / speed) * 1000 : 0;
        },
        used: () => ({ seconds: Math.round((now() - start) / 1000), gpsOn: Math.round((onFor + (watches.size ? now() - since : 0)) / 1000), ...count }),
        clear,
        on: () => watches.size > 0,
      };
      clear();
    },
    [at, accuracyM, wakesMs, speed, noise] as const,
  );
}
