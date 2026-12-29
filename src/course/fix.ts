/** Turns the phone's raw GPS readings into a position worth showing. Pure. */
import { dist, distToPolygon, localFrame, nearestOnLine, type LngLat, type LocalFrame, type XY } from '../geo/geo.ts';
import type { CoursePack } from './types.ts';

/** One reading as the phone gives it. Altitude is left out on purpose: heights come from the course's terrain. */
export interface Reading {
  at: LngLat;
  accuracyM: number;
  time: number;
  /** Metres a second. Missing on many phones, and when standing still on an iPhone. */
  speed?: number | null;
}
export interface Fix {
  at: LngLat;
  /** The player is within this far about two times in three. */
  accuracyM: number;
  /** When the newest reading behind it was taken. */
  time: number;
}
export interface Position extends Fix {
  /** Standing still, so `at` is an average and gets steadier. */
  still: boolean;
}

/** Worse than this and a tee or a green marked by standing on it lands in the wrong place. */
export const ROUGH_M = 8;
export const isRough = (f: Pick<Fix, 'accuracyM'>): boolean => f.accuracyM > ROUGH_M;

/** A reading taken longer ago than this is where the phone was, not where it is. */
const STALE_MS = 10_000;
/** A golf cart flat out is about 25 km/h. A little over that, in metres a second. */
const FASTEST = 8;
const PICK_UP = 2.5;
/** How long a surprising place has to last before it is believed. */
const PROOF_MS = 8000;
/** How long an average can run. Older readings don't help if the player has shuffled about. */
const KEEP_MS = 90_000;
/** After hearing nothing for this long, the readings from before only count if the new one bears them out. */
const SILENCE_S = 10;
/** Phones claim better than this, but there is no trusting it under open sky, let alone trees. */
const BEST_M = 3;

interface Point {
  p: XY;
  acc: number;
  time: number;
  speed: number | null;
}
const sound = (r: Reading): boolean => [...r.at, r.accuracyM, r.time].every(Number.isFinite) && r.accuracyM >= 0;
const toPoint = (r: Reading, f: LocalFrame): Point => ({
  p: f.toXY(r.at),
  acc: Math.max(1, r.accuracyM),
  time: r.time,
  speed: r.speed != null && r.speed >= 0 ? r.speed : null,
});
const seconds = (a: { time: number }, b: { time: number }): number => (b.time - a.time) / 1000;
const weight = (x: Point): number => 1 / Math.max(BEST_M, x.acc) ** 2;

function mean(points: Point[]): XY {
  const w = points.reduce((s, x) => s + weight(x), 0);
  return [points.reduce((s, x) => s + weight(x) * x.p[0], 0) / w, points.reduce((s, x) => s + weight(x) * x.p[1], 0) / w];
}
/** The straight line that best fits these over time: where it is at the newest one, and metres a second. */
function track(points: Point[]): { p: XY; v: XY } {
  const last = points.at(-1)!;
  const w = points.reduce((s, x) => s + weight(x), 0);
  const t0 = points.reduce((s, x) => s + weight(x) * seconds(last, x), 0) / w;
  const [x0, y0] = mean(points);
  let tt = 0;
  let xt = 0;
  let yt = 0;
  for (const x of points) {
    const t = seconds(last, x) - t0;
    tt += weight(x) * t * t;
    xt += weight(x) * t * (x.p[0] - x0);
    yt += weight(x) * t * (x.p[1] - y0);
  }
  const v: XY = tt > 0 ? [xt / tt, yt / tt] : [0, 0];
  return { p: [x0 - v[0] * t0, y0 - v[1] * t0], v };
}
const since = (points: Point[], ms: number): Point[] => points.filter((x) => x.time > points.at(-1)!.time - ms);
const middle = (n: number[]): number => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)] ?? 0;

/**
 * How far off an average of these is likely to be. GPS errors last: the satellites and the trees
 * that put one reading 4 m east put the next one there too. So ten readings in ten seconds are
 * nowhere near ten opinions. This takes 85% of the error to fade over about a minute and only 15%
 * to be fresh each time, which makes ten seconds about a tenth better than one reading and a minute
 * about a fifth better. If the readings disagree by more than the phone admits to, that wins.
 */
function averagedAccuracy(points: Point[]): number {
  const claimed = middle(points.map((x) => x.acc));
  const t = seconds(points[0]!, points.at(-1)!) / 60;
  const lasting = t > 0.01 ? (2 / (t * t)) * (t - 1 + Math.exp(-t)) : 1;
  const m = mean(points);
  const spread = points.length > 2 ? middle(points.map((x) => dist(x.p, m))) * 1.3 : 0;
  return Math.max(BEST_M, spread, claimed * Math.sqrt(0.15 / points.length + 0.85 * lasting));
}

/**
 * Says whether a reading is fresh. A phone waking up often hands over an old one first. `now` is
 * the phone's own clock when the reading came.
 */
export function freshness(): (r: Pick<Reading, 'time'>, now: number) => boolean {
  /** How far the phone's clock is from the satellites', where someone has set it by hand. */
  let clock = 0;
  let late: { time: number; now: number } | null = null;
  return ({ time }, now) => {
    if (Math.abs(now - time - clock) <= STALE_MS) {
      late = null;
      return true;
    }
    if (late && now - late.now < 2000) return false;
    // Late again by the same amount, and later than last time: it's the clock that is wrong, not the reading.
    if (late && Math.abs(now - late.now - (time - late.time)) < 1000) {
      clock = now - time;
      late = null;
      return true;
    }
    late = { time, now };
    return false;
  };
}

export interface PositionFilter {
  /** The same object as last time if this reading was no use. */
  add(r: Reading): Position | null;
  /** They were seen where they stood, after the GPS had a rest. The average carries on as if there had been no gap. */
  stay(time: number): Position | null;
  reset(): void;
}

export function positionFilter(): PositionFilter {
  let frame: LocalFrame | null = null;
  /** The readings behind the position: since the player stopped, or while on the move. */
  let run: Point[] = [];
  /** Readings that don't fit, in case the phone turns out to be right. */
  let odd: Point[] = [];
  let still = true;
  let v = 0;
  let shown: Position | null = null;

  const reset = () => {
    frame = null;
    run = [];
    odd = [];
    still = true;
    v = 0;
    shown = null;
  };

  /** Whether someone could have got from `a` to `b` in the time, allowing for both being a bit off. */
  const possible = (a: Pick<Point, 'p' | 'acc' | 'time'>, b: Point, speed: number, fastest: number): boolean => {
    const s = Math.max(0, seconds(a, b));
    return dist(a.p, b.p) <= s * Math.min(speed + PICK_UP * s, Math.max(fastest, speed * 1.3)) + 1.5 * Math.hypot(a.acc, b.acc);
  };

  const moving = (): boolean => {
    const last = run.at(-1)!;
    const told = run.slice(-2).map((x) => x.speed);
    if (still) {
      if (told.length === 2 && told.every((s) => s !== null && s > 0.8)) return true;
      const patient = told.every((s) => s !== null && s < 0.4) ? 2 : 1;
      const spot = mean(run);
      return [5, 10, 20].some((w) => {
        const part = since(run, w * 1000 + 500);
        const s = seconds(part[0]!, last);
        if (part.length < 3 || s < w * 0.7) return false;
        const { p, v: [x, y] } = track(part);
        const far = Math.max(4, last.acc, middle(part.map((q) => q.acc))) * patient;
        return Math.hypot(x, y) * s > far * (1 + 0.04 * w) && dist(p, spot) > far * 0.75;
      });
    }
    if (told.length === 2 && told.every((s) => s !== null)) return Math.max(...(told as number[])) > 0.5;
    const part = since(run, 5500);
    const s = seconds(part[0]!, last);
    if (part.length < 3 || s < 3) return true;
    const { v: [x, y] } = track(part);
    return Math.hypot(x, y) * s > Math.max(2.5, 0.5 * middle(part.map((q) => q.acc))) * (s / 5);
  };

  const add = (r: Reading): Position | null => {
    if (!sound(r)) return shown;
    const newest = Math.max(run.at(-1)?.time ?? -Infinity, odd.at(-1)?.time ?? -Infinity);
    if (r.time <= newest) return shown;
    frame ??= localFrame(r.at);
    const point = toPoint(r, frame);
    let last = run.at(-1);
    if (last && (r.time - newest) / 1000 > SILENCE_S && dist(last.p, point.p) > Math.max(BEST_M, point.acc)) {
      last = undefined;
      run = [];
      odd = [];
      still = true;
      v = 0;
      shown = null;
    }

    // Nobody gets anywhere without passing through what's between, so a reading beside one that didn't fit doesn't either.
    const here = shown && frame.toXY(shown.at);
    const beside = here && odd.length > 0 && dist(odd.at(-1)!.p, point.p) < dist(here, point.p);
    if (shown && here && last && (beside || !(possible({ p: here, acc: shown.accuracyM, time: shown.time }, point, v, FASTEST) || possible(last, point, v, FASTEST)))) {
      // Two that don't fit the position can still fit each other. In a car they are far apart, so allow for that.
      odd = odd.length && possible(odd.at(-1)!, point, 40, 40) ? [...odd, point] : [point];
      const { p, v: [x, y] } = track(odd);
      const s = seconds(shown, point);
      const lasted = seconds(odd[0]!, point) * 1000 >= PROOF_MS;
      const better = odd.length > 1 && odd.every((o) => o.acc < shown!.accuracyM / 2);
      // Followed back in time, a cart that has just set off leads here. A jump leads nowhere.
      const setOff = odd.length > 2 && Math.hypot(x, y) > 1.5 && dist(last.p, [p[0] - x * s, p[1] - y * s]) < Math.hypot(last.acc, point.acc);
      if (!lasted && !better && !setOff) return shown;
      const from = frame;
      const to = (frame = localFrame(r.at));
      run = odd.map((x) => ({ ...x, p: to.toXY(from.toLngLat(x.p)) }));
      still = true;
    } else run.push(point);
    odd = [];

    const was = still;
    still = !moving();
    // Starting off, or just stopped: what came before says nothing about here.
    if (still !== was) run = since(run, was ? 4500 : 3500);
    run = since(run, still ? KEEP_MS : 8000);

    const line = since(run, still ? 5500 : 4500);
    const t = track(line);
    v = line.length > 2 ? Math.hypot(...t.v) : v;
    const at = still ? mean(run) : line.length > 2 ? t.p : point.p;
    shown = {
      at: frame.toLngLat(at),
      accuracyM: still ? averagedAccuracy(run) : Math.max(BEST_M, middle(line.map((x) => x.acc))),
      time: r.time,
      still,
    };
    return shown;
  };

  const stay = (time: number): Position | null => {
    const gap = time - (run.at(-1)?.time ?? time);
    if (!shown?.still || gap <= 0) return shown;
    run = run.map((x) => ({ ...x, time: x.time + gap }));
    odd = [];
    return (shown = { ...shown, time });
  };

  return { add, stay, reset };
}

/** The one spot someone stood on while these were taken. Null if there is nothing to go on. */
export function averageSpot(readings: Reading[]): { fix: Fix; moved: boolean } | null {
  const good = readings.filter(sound);
  const last = good.at(-1);
  if (!last) return null;
  const frame = localFrame(last.at);
  // The first readings after the GPS comes on are often far worse than the rest.
  const best = Math.max(BEST_M, Math.min(...good.map((r) => r.accuracyM)));
  const points = good.filter((r) => r.accuracyM <= best * 2).map((r) => toPoint(r, frame));
  const spot = (part: Point[]): XY => [middle(part.map((x) => x.p[0])), middle(part.map((x) => x.p[1]))];
  const centre = spot(points);
  const off = middle(points.map((x) => dist(x.p, centre)));
  const kept = points.filter((x) => dist(x.p, centre) <= Math.max(3 * off, x.acc));
  // The first third against the last third, by the middle reading of each, so one wild reading can't look like walking.
  const third = Math.ceil(points.length / 3);
  const walked = points.length >= 6 && dist(spot(points.slice(0, third)), spot(points.slice(-third))) > Math.max(6, 1.1 * middle(points.map((x) => x.acc)));
  const told = points.flatMap((x) => x.speed ?? []);
  return {
    fix: { at: frame.toLngLat(mean(kept)), accuracyM: averagedAccuracy(kept), time: last.time },
    moved: walked || (told.length > 3 && middle(told) > 0.8),
  };
}

/** Within this of a course, the player is probably there to play it. */
export const NEAR_M = 1000;
export interface WhereOnCourse {
  /** To the edge of the course. 0 inside it. */
  distanceM: number;
  near: boolean;
  /** The hole they are most likely on. A hint for which one to show first, not hole detection. */
  hole: string | null;
}
/** Closer together than this, the phone can't tell two holes apart. */
const SAME_M = 15;
/** `showing` is the hole on the screen. It wins when it is about as near as any other: on a nine played twice the 3rd is also the 12th. */
export function whereOnCourse(at: LngLat, pack: Pick<CoursePack, 'boundary' | 'holes' | 'centre'>, showing: string | null = null): WhereOnCourse {
  const f = localFrame(at);
  const me: XY = [0, 0];
  const edge = Math.min(...pack.boundary.map((p) => distToPolygon(me, p.map((r) => r.map(f.toXY)))));
  const holes = pack.holes
    .filter((h) => h.line.length > 0)
    .map((h) => {
      const line = h.line.map(f.toXY);
      return { id: h.id, off: nearestOnLine(me, line).distance, tee: dist(me, line[0]!), green: dist(me, f.toXY(h.green.centre)) };
    })
    .sort((a, b) => a.off - b.off);
  const nearest = holes[0];
  const distanceM = Math.min(Number.isFinite(edge) ? edge : dist(me, f.toXY(pack.centre)), nearest?.off ?? Infinity);
  // One hole's green is often beside the next one's tee, so whichever is closer wins there.
  const teeing = holes.filter((h) => h.tee < 30 && h.tee < nearest!.green).sort((a, b) => a.tee - b.tee)[0];
  // Not when they have holed out and are at the next tee, though.
  const same = holes.find((h) => h.id === showing && h.off <= nearest!.off + SAME_M && !(teeing && h.green < 40 && h.tee > teeing.tee + SAME_M));
  return { distanceM, near: distanceM <= NEAR_M, hole: nearest && nearest.off <= 80 ? (same ?? teeing ?? nearest).id : null };
}
