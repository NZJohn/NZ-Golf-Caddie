/**
 * When the GPS can rest between readings, and for how long. Pure.
 *
 * It rests only while nobody could notice: walking a steady line between two shots, or standing where the place has
 * settled. A walker is never left more than a few steps behind where they are, and anything out of the ordinary turns it
 * back on until things have settled again: a touch, a stop, setting off, a rough signal, a phone slow to answer.
 */
import type { LngLat } from '../geo/geo.ts';
import { distanceM } from '../geo/geo.ts';
import type { Course } from '../course/mine.ts';
import type { Position, Reading } from '../course/fix.ts';
import { mapHoleOf } from './holes.ts';
import type { RoundHole } from './types.ts';

/** How far someone may get from the last place known. */
const BEHIND_M = 8;
/** The hole follower looks about this often anyway, and after ten seconds of silence `positionFilter` starts afresh. */
const LONGEST_MS = 6000;
/** Standing this long, the average is about as good as it gets. Longer beside a tee, a green or a ball. */
const SETTLED_MS = 30_000;
const SETTLED_NEAR_MS = 90_000;
/** After a touch, when the player has the phone in their hand. */
const TOUCHED_MS = 12_000;
/** Turning it off for less than this saves nothing: it takes a second or two to find itself again. */
const SHORTEST_MS = 3000;
/** After this many slow or wild answers, resting doesn't suit this phone, or this course. A good one makes up for half of one. */
const POOR = 3;
/** Two readings a second apart don't differ by more than this, apart from what they walked. */
const WILD_M = 10;
/** Something has just changed. */
const ODD_MS = 10_000;
/** Rougher than this, it needs every reading it can get. */
const GOOD_M = 10;
/** The first reading after a rest can come from the phone masts. This long is allowed for a better one. */
const WAKE_MS = 4000;

export interface Rester {
  /**
   * Hears each reading and the position made of it. Gives how long to rest in milliseconds, 0 to stay on. `roomM` is how far
   * they can go before it has to be on.
   */
  heard(r: Reading, p: Position, now: number, roomM: number): number;
  /** The screen was touched, or the app came back. */
  wake(now: number): void;
  /**
   * What to do with a reading. After a rest one can be too `rough` to go by, and then a better one is on its way. `same` is
   * where they stood before: it says that they are still there, and the average already up is better than it is.
   */
  use(r: Reading, now: number): 'rough' | 'same' | 'add';
}

/** Further than this from where they stood, they may be off. */
const leaves = ({ accuracyM }: { accuracyM: number }): number => Math.max(3, accuracyM);

export function rester(): Rester {
  let touched = -Infinity;
  let onUntil = -Infinity;
  /** Standing in one place since. */
  let since: number | null = null;
  /** Where they were when it went to rest, and how fast they were going. */
  let slept: { at: LngLat; accuracyM: number; time: number; still: boolean; speed: number; until: number; read: number } | null = null;
  /** The last few places, for how fast they walk. */
  let way: { at: LngLat; time: number }[] = [];
  let poor = 0;
  /** For the rest of the round. */
  let off = false;
  /** The first reading after a rest, until the next one says whether it was any good. */
  let first: Reading | null = null;

  const speed = (): number | null => {
    const [first, last] = [way[0], way.at(-1)];
    const s = first && last ? (last.time - first.time) / 1000 : 0;
    return s >= 4 ? distanceM(first!.at, last!.at) / s : null;
  };

  return {
    wake(now) {
      touched = now;
    },
    use(r, now) {
      if (!slept) return 'add';
      // Phones like to begin with the last one they had.
      if (r.time <= slept.read || (now - slept.until < WAKE_MS && r.accuracyM > Math.max(GOOD_M, slept.accuracyM * 1.6))) return 'rough';
      return slept.still && distanceM(slept.at, r.at) <= leaves(slept) ? 'same' : 'add';
    },
    heard(r, p, now, roomM) {
      if (!p.still) since = null;
      else since ??= now;
      way = p.still ? [] : [...way.filter((x) => x.time > now - 16_000), { at: p.at, time: now }];
      const was = slept;
      slept = null;
      if (first && !was) {
        const wild = distanceM(first.at, r.at) > WILD_M + (Math.max(1.5, p.still ? 0 : (speed() ?? 0)) * (r.time - first.time)) / 1000;
        poor = Math.max(0, poor + (wild ? 1 : -0.5));
        first = null;
      }
      if (was) {
        if (now - was.until > WAKE_MS) poor++;
        else first = r;
        const went = distanceM(was.at, r.at);
        const should = (was.speed * (now - was.time)) / 1000;
        const odd = was.still ? went > leaves(was) : went < should * 0.6 || went > should * 1.6 + 3;
        if (odd) onUntil = Math.max(onUntil, now + ODD_MS);
      }
      off ||= poor >= POOR;
      if (off || now < onUntil || now - touched < TOUCHED_MS || p.accuracyM > GOOD_M || r.accuracyM > GOOD_M) return 0;
      let ms: number;
      const v = p.still ? 0 : speed();
      if (v === null) return 0;
      if (p.still) ms = now - since! >= (roomM > 0 ? SETTLED_MS : SETTLED_NEAR_MS) ? LONGEST_MS : 0;
      else ms = v < 0.5 ? 0 : Math.min(LONGEST_MS, (Math.min(BEHIND_M, roomM) / v) * 1000);
      if (ms < SHORTEST_MS) return 0;
      slept = { at: p.at, accuracyM: p.accuracyM, time: now, still: p.still, speed: v, until: now + ms, read: r.time };
      return ms;
    },
  };
}

/** This near a tee or a green, it stays on for anyone on the move. */
const TEE_M = 30;
const GREEN_M = 50;
/** Few shots finish in the first 70% of the way there. */
const SHORT_OF = 0.7;
/** For a shot nobody knows the club of. */
const UNKNOWN_M = 100;

export interface ShotAhead {
  from: LngLat;
  /** How far it should have gone. Null when nobody knows. */
  goesM: number | null;
}
/** How far they can walk before they are near a tee, a green or where the last shot should be. 0 when they are. */
export function roomToRest(course: Course, holes: RoundHole[]): (at: LngLat, now: { hole: string; done: string[]; shot: ShotAhead | null }) => number {
  const ground = holes.map((r) => {
    const h = mapHoleOf(course, r);
    return h && h.line.length ? { tees: [h.line[0]!, ...(course.teeSpots[h.id] ?? []).map((t) => t.point)], green: h.green.centre } : null;
  });
  return (at, { hole, done, shot }) => {
    const here = holes.findIndex((h) => h.key === hole);
    const next = holes.findIndex((h, i) => i > here && !done.includes(h.key));
    const finished = done.includes(hole);
    let room = Infinity;
    for (const i of [here, next]) {
      const g = ground[i];
      if (!g) continue;
      room = Math.min(room, distanceM(at, g.green) - GREEN_M, ...g.tees.map((t) => distanceM(at, t) - TEE_M));
    }
    if (!ground[here]) return 0;
    if (shot && !finished) room = Math.min(room, (shot.goesM ?? UNKNOWN_M) * SHORT_OF - distanceM(at, shot.from));
    return Math.max(0, room);
  };
}
