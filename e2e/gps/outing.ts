import type { Page } from '@playwright/test';
import { distanceM, localFrame, type LngLat } from '../../src/geo/geo.ts';

declare global {
  interface Window {
    outing: { walk: (path: [lng: number, lat: number, mps: number][], everyS: number) => Promise<void>; hide: (hidden: boolean, seconds: number, at: [lng: number, lat: number]) => void; watching: () => number };
  }
}
/**
 * A phone in someone's pocket for a whole round. It has one GPS reading a second with the kind of error real ones have
 * (it wanders, so averaging doesn't get rid of it), and its clock runs fast while they walk: an hour on the course takes
 * seconds here, and every reading, time and gap in the app is what it would be out there. Between walks it stands where it
 * is and the readings keep coming. All of it carries on over a reload.
 */
export interface Sky {
  /** The phone is within this of the truth about two times in three. */
  accuracyM?: number;
  /** Some phones give a speed with each reading. */
  speed?: boolean;
  seed?: number;
  /** Seconds between readings while walking. Phones differ, and more of them takes the test longer. */
  every?: number;
}
export class Outing {
  at: LngLat;
  /** Seconds that have gone by on the course, not counting real ones. */
  seconds = 0;
  readonly #page: Page;
  readonly #every: number;
  private constructor(page: Page, at: LngLat, every: number) {
    this.#page = page;
    this.at = at;
    this.#every = every;
  }

  /** Call it before the app is opened. `startsAt` is when the round begins, by the phone's clock. */
  static async begin(page: Page, at: LngLat, startsAt: number, { accuracyM = 5, speed = true, seed = 1, every = 1 }: Sky = {}): Promise<Outing> {
    await page.context().grantPermissions(['geolocation']);
    await page.addInitScript(
      ([first, clock, sigma, hasSpeed, s]) => {
        interface Kept {
          ahead: number;
          at: [number, number];
          error: [number, number];
          random: number;
        }
        const RealDate = Date;
        const key = 'outing';
        const kept: Kept = JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? { ahead: clock - RealDate.now(), at: first, error: [0, 0], random: s };
        const keep = () => sessionStorage.setItem(key, JSON.stringify(kept));
        const now = () => Math.round(RealDate.now() + kept.ahead);
        class FastDate extends RealDate {
          constructor(...a: unknown[]) {
            super(...((a.length ? a : [now()]) as [number]));
          }
        }
        FastDate.now = now;
        window.Date = FastDate as DateConstructor;

        const next = () => {
          kept.random = (kept.random + 0x6d2b79f5) | 0;
          let t = Math.imul(kept.random ^ (kept.random >>> 15), 1 | kept.random);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
        };
        const bell = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
        // The same mix as tests/fix.test.ts: 85% lasts about 40 seconds, 15% is new each time.
        const lasting = sigma * Math.sqrt(0.85);
        const fresh = sigma * Math.sqrt(0.15);
        const hold = Math.exp(-1 / 40);
        const wander = () => {
          kept.error = kept.error.map((e) => e * hold + bell() * lasting * Math.sqrt(1 - hold ** 2)) as [number, number];
        };

        const watches = new Map<number, PositionCallback>();
        let id = 0;
        const say = (at: [number, number], speed: number) => {
          wander();
          const lat = at[1] + (kept.error[1] + bell() * fresh) / 111_200;
          const lng = at[0] + (kept.error[0] + bell() * fresh) / (111_320 * Math.cos((at[1] * Math.PI) / 180));
          const coords = { latitude: lat, longitude: lng, accuracy: sigma * 1.515, speed: hasSpeed ? Math.max(0, speed + bell() * 0.15) : null, altitude: 9999, altitudeAccuracy: 1, heading: null };
          for (const f of [...watches.values()]) f({ coords, timestamp: now() } as unknown as GeolocationPosition);
        };
        Object.defineProperty(navigator, 'geolocation', {
          value: {
            watchPosition: (ok: PositionCallback) => (watches.set(++id, ok), id),
            clearWatch: (n: number) => void watches.delete(n),
            getCurrentPosition: (ok: PositionCallback) => (watches.set(-1, (p) => (watches.delete(-1), ok(p))), undefined),
          },
        });
        let hidden = false;
        Object.defineProperty(document, 'hidden', { get: () => hidden });
        Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });

        let walking = false;
        setInterval(() => walking || hidden || say(kept.at, 0), 1000);
        window.outing = {
          walk: async (path, everyS) => {
            walking = true;
            for (const [lng, lat, mps] of path) {
              kept.ahead += everyS * 1000;
              kept.at = [lng, lat];
              for (let i = 1; i < everyS; i++) wander();
              if (!hidden) say(kept.at, mps);
              await new Promise((done) => setTimeout(done));
            }
            walking = false;
            keep();
          },
          hide: (h, seconds, where) => {
            hidden = h;
            kept.at = where;
            kept.ahead += seconds * 1000;
            keep();
            document.dispatchEvent(new Event('visibilitychange'));
            if (h) window.dispatchEvent(new Event('blur'));
            else window.dispatchEvent(new Event('focus'));
          },
          watching: () => watches.size,
        };
        addEventListener('pagehide', keep);
      },
      [at, startsAt, accuracyM / 1.515, speed, seed] as const,
    );
    return new Outing(page, at, every);
  }

  async #go(path: [number, number, number][]): Promise<void> {
    this.seconds += path.length;
    const last = path.length - 1;
    const steps = path.filter((_, i) => (last - i) % this.#every === 0);
    // In pieces, so a long walk can't run into the limit on one step of a test.
    for (let i = 0; i < steps.length; i += 300) await this.#page.evaluate(([p, s]) => window.outing.walk(p, s), [steps.slice(i, i + 300), this.#every] as const);
  }
  /** At an ordinary walking pace unless told otherwise, straight there. */
  async walkTo(to: LngLat, mps = 1.35): Promise<void> {
    const f = localFrame(this.at);
    const [x, y] = f.toXY(to);
    const n = Math.max(1, Math.ceil(distanceM(this.at, to) / mps));
    await this.#go(Array.from({ length: n }, (_, i) => [...f.toLngLat([(x * (i + 1)) / n, (y * (i + 1)) / n]), Math.hypot(x, y) / n] as [number, number, number]));
    this.at = to;
  }
  async stand(seconds: number): Promise<void> {
    await this.#go(Array.from({ length: seconds }, () => [...this.at, 0] as [number, number, number]));
  }
  /** Someone rings, or the screen locks: the app is out of sight and gets no readings. */
  async away(seconds: number, movedTo: LngLat = this.at): Promise<void> {
    await this.#page.evaluate((at) => window.outing.hide(true, 0, at), this.at);
    await this.#page.waitForTimeout(150);
    this.at = movedTo;
    this.seconds += seconds;
    await this.#page.evaluate(([s, at]) => window.outing.hide(false, s, at), [seconds, movedTo] as const);
    await this.stand(3);
  }
}
