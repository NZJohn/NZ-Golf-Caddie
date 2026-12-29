/**
 * The app's real GPS code (`src/ui/gps.ts`) on a pretend phone, a second at a time, while somebody walks a round: what they
 * would see and mark, and how long the GPS was on. The same walk can be done with and without rests, with the same errors.
 */
import { vi } from 'vitest';
import type { Position } from '../src/course/fix.ts';
import type { Course } from '../src/course/mine.ts';
import { distanceM, localFrame } from '../src/geo/geo.ts';
import { roomToRest, type ShotAhead } from '../src/round/rest.ts';
import type { RoundHole } from '../src/round/types.ts';
import { dice, START } from './round.ts';
import { gpsError, noise } from './sky.ts';
import type { Moment } from './walk.ts';

export interface Phone {
  accuracyM: number;
  /** Seconds until the first reading after it is turned on: from, to. */
  wakes: [number, number];
  /** How much further out the first two readings are, in parts of the accuracy, and whether the phone owns up to it. */
  first: { worse: number; owns: boolean };
  /** The first reading after a rest comes from the phone masts. */
  masts?: boolean;
  /** Tells how fast they are going. Many don't. */
  speed?: boolean;
}
export const PHONES = {
  usual: { accuracyM: 5, wakes: [1, 2], first: { worse: 0.5, owns: true } },
  speedy: { accuracyM: 5, wakes: [1, 2], first: { worse: 0.5, owns: true }, speed: true },
  masts: { accuracyM: 5, wakes: [1, 3], first: { worse: 0.5, owns: true }, masts: true },
  wild: { accuracyM: 5, wakes: [1, 3], first: { worse: 1.5, owns: false } },
  slow: { accuracyM: 5, wakes: [4, 9], first: { worse: 0.5, owns: true } },
  rough: { accuracyM: 12, wakes: [1, 3], first: { worse: 0.5, owns: true } },
} satisfies Record<string, Phone>;

export interface Walked {
  seconds: number;
  /** Seconds with the GPS on. */
  on: number;
  readings: number;
  /** As `onPosition` told them, by the second. */
  seen: (Position | null)[];
  /** How far each marked shot is from where it was hit, and how many seconds they waited for it. */
  marks: { off: number; waited: number }[];
  /** How far out the place on the screen is three seconds after stopping at a ball, with nobody having touched the phone. */
  arrived: number[];
  /** The same while walking, all the time. */
  walking: number[];
  /** Seconds from a touch until the place on the screen is from after it. */
  caught: number[];
  /** Times it said that the place was old. */
  old: number;
}

type Ear = () => void;
/** `cold`: the first they touch the phone is to mark the shot. Otherwise they took it out ten seconds or so before. */
export async function phoneRound(course: Course, holes: RoundHole[], moments: Moment[], seed: number, phone: Phone, rests: boolean, cold: boolean): Promise<Walked> {
  vi.useFakeTimers({ now: START });
  vi.resetModules();
  const ears = new Map<string, Set<Ear>>();
  const hears = { addEventListener: (k: string, f: Ear) => void (ears.get(k) ?? ears.set(k, new Set()).get(k)!).add(f), removeEventListener: (k: string, f: Ear) => void ears.get(k)?.delete(f) };
  const watches = new Map<number, { ok: PositionCallback; ready: number; n: number }>();
  const roll = dice(seed + 3);
  let id = 0;
  let now = START;
  vi.stubGlobal('window', { ...hears, setInterval, clearInterval, setTimeout, clearTimeout });
  vi.stubGlobal('document', { ...hears, hidden: false });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('navigator', {
    userAgent: 'Android',
    permissions: { query: async () => ({ state: 'granted', addEventListener: () => undefined }) },
    geolocation: {
      watchPosition: (ok: PositionCallback) => (watches.set(++id, { ok, ready: id === 1 ? 0 : now + Math.round(phone.wakes[0] + roll() * (phone.wakes[1] - phone.wakes[0])) * 1000, n: id === 1 ? 9 : 0 }), id),
      clearWatch: (n: number) => watches.delete(n),
    },
  });
  const gps = await import('../src/ui/gps.ts');
  const frame = localFrame(course.pack.centre);
  const error = gpsError(noise(seed + 1), phone.accuracyM);
  const [more, pace] = [noise(seed + 99), noise(seed + 5)];
  const room = roomToRest(course, holes);
  const out: Walked = { seconds: moments.length, on: 0, readings: 0, seen: [], marks: [], arrived: [], walking: [], caught: [], old: 0 };

  let heard: Position | null = null;
  let shot: ShotAhead | null = null;
  let hole = 0;
  let done: string[] = [];
  const stops = [gps.watchGps(() => undefined), gps.onPosition((p) => void (heard = p))];
  await vi.advanceTimersByTimeAsync(0);
  if (rests) stops.push(gps.restGps((p) => room(p.at, { hole: holes[hole]!.key, done, shot })));

  const touch = () => ears.get('pointerdown')?.forEach((f) => f());
  let touchedAt: number | null = null;
  let owed: { at: number; hit: boolean } | null = null;
  let stoppedAt = -1;
  let was = moments[0]!;
  moments.forEach((m, t) => {
    if (t) vi.advanceTimersByTime(1000);
    now = Date.now();
    const v = Math.hypot(m.p[0] - was.p[0], m.p[1] - was.p[1]);
    const e = error();
    const truth = frame.toLngLat(m.p);
    if (watches.size) out.on++;
    heard = null;
    for (const w of [...watches.values()]) {
      if (now < w.ready) continue;
      const fresh = w.n++ < 2 ? 1 : 0;
      const mast = phone.masts && w.n === 1 ? 1 : 0;
      const by = phone.accuracyM * (fresh * phone.first.worse + mast * 6);
      const at = frame.toLngLat([m.p[0] + e[0] + more() * by, m.p[1] + e[1] + more() * by]);
      out.readings++;
      const accuracy = mast ? 45 : phone.accuracyM * (1 + (phone.first.owns ? fresh * phone.first.worse * 0.6 : 0));
      w.ok({ timestamp: now, coords: { longitude: at[0], latitude: at[1], accuracy, speed: phone.speed ? Math.max(0, v + pace() * 0.15) : null } } as GeolocationPosition);
    }
    out.seen.push(heard);
    const { fix, old } = gps.gpsNow();
    if (old) out.old++;
    const off = fix ? distanceM(fix.at, truth) : 99;
    if (t > 20 && v > 0.7) out.walking.push(off);
    if (v > 0.7) stoppedAt = t;
    if (t > 20 && m.doing === 'play' && t - stoppedAt === 3) out.arrived.push(off);

    hole = m.hole;
    done = m.doing === 'walk' ? [holes[m.hole]!.key] : [];
    if (!cold && m.out && !was.out) {
      touch();
      touchedAt = t;
    }
    if (m.shot) {
      touchedAt ??= t;
      touch();
      owed = { at: t, hit: !!m.hit };
    }
    if (touchedAt !== null && !gps.gpsNow().catching) {
      out.caught.push(t - touchedAt);
      touchedAt = null;
    }
    if (owed && !gps.gpsNow().catching) {
      out.marks.push({ off: distanceM(gps.gpsNow().fix!.at, frame.toLngLat(moments[owed.at]!.p)), waited: t - owed.at });
      shot = { from: gps.gpsNow().fix!.at, goesM: owed.hit ? 170 : 130 };
      owed = null;
    }
    was = m;
  });
  for (const f of stops) f();
  vi.advanceTimersByTime(3000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  return out;
}
