/**
 * Works out from where the player walks which hole they are on, and offers to move on. Pure.
 *
 * It keeps a running opinion: how likely each place in the round is (this tee, that fairway, a green, the walk to the
 * next tee). Each position makes nearby places likelier, and time moves the opinion along the order of play. Getting to
 * a hole any other way than from the one before is held to be very unlikely, so a ball in the next fairway changes
 * nothing, while standing on another tee for a while does. It only ever offers. The screen decides what to do.
 */
import type { Position } from '../course/fix.ts';
import { mapLine, type Course } from '../course/mine.ts';
import { dist, distToPolygon, localFrame, nearestOnLine, type Polygon, type XY } from '../geo/geo.ts';
import { isDone, mapHoleOf } from './holes.ts';
import type { RoundHole, RoundState } from './types.ts';

export type Place = 'tee' | 'hole' | 'green' | 'leaving';
export type Offer =
  /** They have left the green, so it's time for the score. */
  | { kind: 'score'; hole: string }
  /**
   * They are at the next hole. Go there by itself only if this one has its score, and only if it is `sure`: they have
   * finished this one and stood on that tee, with no other beside it. Someone walking up its fairway may be missing it out.
   */
  | { kind: 'next'; hole: string; sure: boolean }
  /** They are on a hole that isn't next. Always ask. */
  | { kind: 'other'; hole: string };
export interface Whereabouts {
  /** Null when it can't tell, or they are away from the course. */
  hole: string | null;
  place: Place | null;
  offer: Offer | null;
  /**
   * A hole still to play whose tee they are on, nowhere near the one the round is on. Too little to go by for an offer, as
   * a ball can finish there, but enough to ask before a shot is saved.
   */
  tee: string | null;
}
export interface Told {
  /** The hole the round is on. */
  hole: string;
  /** Holes with a score, or skipped. */
  done: string[];
  /** Changes when the player says which hole they are on: "No" to an offer, or one picked by hand. */
  touched: number;
  /** Changes when they mark a shot on it. Only a hint: people mark the next tee shot without looking at the hole's number. */
  marked?: number;
}
/** `chosen` is when they last said which hole they are on. */
export function told(s: RoundState, chosen = 0): Told {
  const shots = s.shots.filter((x) => x.hole === s.hole);
  return { hole: s.hole, done: s.round.holes.filter((h) => isDone(s, h.key)).map((h) => h.key), touched: chosen, marked: Math.max(0, ...shots.map((x) => x.at)) };
}
export interface HoleWatcher {
  see(p: Pick<Position, 'at' | 'accuracyM' | 'time' | 'still'>, told: Told): Whereabouts;
}

const NOWHERE: Whereabouts = { hole: null, place: null, offer: null, tee: null };
const PLACES: Place[] = ['tee', 'hole', 'green', 'leaving'];
const [TEE, HOLE, GREEN, LEAVING] = [0, 1, 2, 3];
/** Positions a few seconds apart share the same error, so this many seconds of them count as one. */
const ONE_LOOK_S = 12;
const STEP_S = 5;
/** Further than this from every hole they aren't playing: gone for lunch, or not there yet. */
const AWAY_M = 250;
const TOO_ROUGH_M = 50;
/** How far off line people look for a ball, and how long they could be over there. The Rules give three minutes. */
const SEARCH_M = 110;
const SEARCH_S = 360;
const SILENCE_S = 60;
/** Off the last green and this far from it, they are done, even back beside the hole they have just played. */
const DONE_M = 40;
/** Standing this near the next tee, for this long, is being on it. Two looks, because the first can be a rough one. */
const TEED_M = 20;
const TEED_S = 10;
/** On a tee, and nowhere near another hole. */
const ON_TEE_M = 5;
const ELSEWHERE_M = 30;
/** What a marked shot says against being anywhere but on the hole showing. */
const HINT = 0.5;
/** However far off a place is, one look only says so much against it. */
const FLOOR = -4;

/** Chances a second of going from one place to another. */
const RATE = {
  teeOff: 1 / 60, backToTee: 1 / 2000, ontoGreen: 1 / 120, offGreen: 1 / 300, leave: 1 / 60, comeBack: 1 / 300, pickUp: 1e-5,
  arrive: 1 / 40, turnBack: 1 / 400, missedTee: 1e-4,
  /** To any other tee: hardly ever in the middle of a hole, now and then between two. Being asked costs little, and a shot on the wrong hole a lot. */
  jump: 1e-8, jumpBetween: 1e-4, jumpIn: 1e-10,
  /** Back to the hole the round is on, after a wrong turn. */
  goBack: 1e-4,
};

interface Shape {
  poly: Polygon<XY>;
  centre: XY;
  radius: number;
}
interface Ground {
  line: XY[];
  tees: Shape[];
  spots: XY[];
  green: Shape | null;
  centre: XY;
}
/** Exact close by, and no more than the truth from further off, where it makes no difference. Spares the battery. */
const distTo = (me: XY, s: Shape): number => {
  const rough = dist(me, s.centre) - s.radius;
  return rough > 60 ? rough : distToPolygon(me, s.poly);
};

export function holeWatcher(course: Course, holes: RoundHole[]): HoleWatcher {
  const { toXY } = localFrame(course.pack.centre);
  const shape = (id: string | null): Shape[] => {
    const g = id === null ? null : course.pack.features.find((f) => f.id === id)?.geometry;
    if (g?.type !== 'Polygon' || !g.coordinates[0]?.length) return [];
    const poly = g.coordinates.map((r) => r.map(toXY));
    const centre = poly[0]![0]!;
    return [{ poly, centre, radius: Math.max(...poly[0]!.map((p) => dist(p, centre))) }];
  };
  const known = new Map<string, Ground>();
  const ground = holes.map((r): Ground | null => {
    const h = mapHoleOf(course, r);
    if (!h || !h.line.length) return null;
    const g = known.get(h.id) ?? {
      line: h.line.map(toXY),
      tees: h.teeIds.flatMap(shape),
      spots: [h.line[0]!, ...(course.teeSpots[h.id] ?? []).map((t) => t.point)].map(toXY),
      green: shape(h.green.featureId)[0] ?? null,
      centre: toXY(h.green.centre),
    };
    known.set(h.id, g);
    return g;
  });
  const n = holes.length;
  const lines = holes.map((h) => mapLine(h.holeId));
  const at = (hole: number, place: number): number => hole * 4 + place;
  let p = new Float64Array(n * 4);
  let time: number | null = null;
  let last: Omit<Told, 'done'> | null = null;
  let offer: Offer | null = null;
  /** They have been on the green of the hole the round is on, so its ball isn't lost. */
  let holed = false;
  /** Seconds since they were last on the line of that hole. Nobody looks for a ball for ever. */
  let astray = 0;
  /** The phone has been in a pocket, or the app shut, since they were last seen out on that hole, so they may have finished it. */
  let quiet = true;
  let away = false;
  /** The next hole still to play, after the one the round is on. -1 on the last. */
  let ahead = -1;
  /** Holes still to play after that. */
  let others: number[] = [];
  /** Seconds they have stood on the tee of the next one and no other. */
  let teed = 0;
  /** The holes whose tee they are on, when they are nowhere near the one the round is on. */
  let onTees: number[] = [];

  /** All on one hole. Where on it, the next few positions will show. */
  const settle = (i: number): void => {
    p.fill(0);
    if (!ground[i]) p[at(i, HOLE)] = 1;
    else [0.35, 0.5, 0.15].forEach((v, place) => (p[at(i, place)] = v));
    offer = null;
    holed = false;
    astray = 0;
    teed = 0;
  };
  /** They marked a shot on it, so likely enough they are on it. */
  const lean = (i: number): void => {
    let sum = 0;
    for (let k = 0; k < p.length; k++) sum += p[k] = p[k]! * (k >= at(i, TEE) && k < at(i, LEAVING) ? 1 : HINT);
    for (let k = 0; k < p.length; k++) p[k]! /= sum;
    offer = null;
    astray = 0;
  };

  /**
   * Where someone could turn up out of order, and how likely each is: sooner in the order of play before later, and
   * hardly ever a hole that is finished. On a nine played twice only one lap counts, because they look the same.
   */
  const jumps = (here: number, done: Set<number>): [hole: number, weight: number][] => {
    const wait = (j: number): number => ((j - here + n) % n) + (done.has(j) ? n : 0);
    return holes.flatMap((_, j) => (ground[j] && !holes.some((_, k) => lines[k] === lines[j] && wait(k) < wait(j)) ? [[j, wait(j) >= n ? 0.02 : 2 / (1 + Math.max(1, wait(j)))]] : []));
  };

  const pass = (seconds: number, here: number, done: string[]): void => {
    const to = jumps(here, new Set(done.map((key) => holes.findIndex((h) => h.key === key))));
    for (let s = seconds; s > 0; s -= STEP_S) {
      const dt = Math.min(STEP_S, s);
      const q = Float64Array.from(p);
      const move = (from: number, to: number, rate: number): void => {
        const m = p[from]! * rate * dt;
        q[from]! -= m;
        q[to]! += m;
      };
      let between = 0;
      for (let i = 0; i < n; i++) {
        const j = i === here ? ahead : i + 1 < n ? i + 1 : -1;
        const next = at(j, ground[j] ? TEE : HOLE);
        if (!ground[i]) {
          if (j >= 0) move(at(i, HOLE), next, 1 / 900);
        } else {
          move(at(i, TEE), at(i, HOLE), RATE.teeOff);
          move(at(i, HOLE), at(i, TEE), RATE.backToTee);
          move(at(i, HOLE), at(i, GREEN), RATE.ontoGreen);
          move(at(i, HOLE), at(i, LEAVING), RATE.pickUp);
          move(at(i, GREEN), at(i, HOLE), RATE.offGreen);
          move(at(i, GREEN), at(i, LEAVING), RATE.leave);
          move(at(i, LEAVING), at(i, GREEN), RATE.comeBack);
          if (j >= 0) {
            move(at(i, LEAVING), next, RATE.arrive);
            if (ground[j]) {
              move(at(i, LEAVING), at(j, HOLE), RATE.missedTee);
              move(next, at(i, LEAVING), RATE.turnBack);
            }
          }
        }
        if (i !== here && i !== ahead) for (let k = 0; k < 4; k++) move(at(i, k), at(here, holed ? LEAVING : HOLE), RATE.goBack);
        between += p[at(i, LEAVING)]!;
      }
      // Too small to be missed from where they came from.
      for (const [j, weight] of to) {
        q[at(j, TEE)]! += weight * dt * ((1 - between) * RATE.jump + between * RATE.jumpBetween);
        q[at(j, HOLE)]! += weight * dt * RATE.jumpIn;
      }
      p = q;
    }
  };

  /** How well a position fits each place, as a logarithm. A tee and a green are small, so being on one says more. */
  const fits = (me: XY, accuracyM: number, still: boolean, here: number, playing: boolean, seconds: number): { fit: Float64Array; nearest: number } => {
    const fit = new Float64Array(n * 4).fill(FLOOR);
    const blur = Math.max(7, accuracyM * 1.3);
    const off = (d: number, spare: number, wide: number): number => -0.5 * (Math.max(0, d - spare) / wide) ** 2;
    const toTee: number[] = [];
    let offGreen = Infinity;
    let offHole = Infinity;
    let nearest = Infinity;
    let stray = false;
    for (let i = 0; i < n; i++) {
      const g = ground[i];
      if (!g) {
        fit[at(i, HOLE)] = -1.5;
        continue;
      }
      const line = nearestOnLine(me, g.line).distance;
      const tee = Math.min(...g.tees.map((t) => distTo(me, t)), ...g.spots.map((s) => Math.max(0, dist(me, s) - 5)));
      const green = g.green ? distTo(me, g.green) : Math.max(0, dist(me, g.centre) - 12);
      nearest = Math.min(nearest, line, tee, green);
      const to = ground[i === here ? ahead : i + 1]?.spots[0];
      const walk = to ? nearestOnLine(me, [g.centre, to]).distance : green / 2;
      const put = (place: number, v: number): void => void (fit[at(i, place)] = Math.max(FLOOR, v));
      // People walk past other tees, but they stop at their own.
      put(TEE, 1.6 - (still ? 0 : i === ahead ? 0.7 : 1.6) + off(tee, 0, blur));
      put(HOLE, off(line, 25, 25) - (i === here ? 0 : 0.4));
      if (i === here) {
        astray = line < 30 ? 0 : astray + seconds;
        if (seconds > SILENCE_S) quiet = true;
        else if (line < 30 && Math.min(tee, green) > 40) quiet = false;
        stray = line < SEARCH_M && astray < SEARCH_S;
      }
      toTee[i] = tee;
      if (i === here) [offGreen, offHole] = [green, Math.min(line, tee)];
      put(GREEN, 1 + off(green, 0, blur));
      // Straight to the next tee, or by way of the clubhouse.
      fit[at(i, LEAVING)] = i === here && holed && ahead < 0 && green > DONE_M ? 0.4 : Math.max(-1.5, 0.2 - (still ? 0.7 : 0) + off(walk, 15, 25));
    }
    // Where two tees are side by side, standing there doesn't say which hole is next. Nor does putting out beside one.
    const reached = toTee[ahead] ?? Infinity;
    if (still && reached < Math.min(TEED_M, offGreen) && !others.some((i) => toTee[i]! < TEED_M)) teed += Math.min(seconds, 5);
    onTees = offHole < ELSEWHERE_M ? [] : [ahead, ...others].filter((i) => toTee[i]! < ON_TEE_M);
    if (playing && stray) {
      // Nobody has to be on the fairway of the hole they are playing. Their ball can be on another one, or on its tee.
      let least = -0.6;
      if (!quiet) for (let i = 0; i < n; i++) if (i !== here) for (const place of [TEE, GREEN]) least = Math.max(least, fit[at(i, place)]! - (i === ahead ? 0.7 : 0.5));
      fit[at(here, HOLE)] = Math.max(fit[at(here, HOLE)]!, least);
    }
    return { fit, nearest };
  };

  const learn = (fit: Float64Array, seconds: number, here: number, done: string[]): void => {
    pass(seconds, here, done);
    const looks = Math.min(seconds, ONE_LOOK_S) / ONE_LOOK_S;
    let sum = 0;
    for (let k = 0; k < p.length; k++) sum += p[k] = p[k]! * Math.exp(fit[k]! * looks);
    for (let k = 0; k < p.length; k++) p[k]! /= sum;
    if (p[at(here, GREEN)]! > 0.6) holed = true;
  };

  const chance = (i: number): number => p[at(i, 0)]! + p[at(i, 1)]! + p[at(i, 2)]! + p[at(i, 3)]!;

  return {
    see({ at: where, accuracyM, time: now, still }, { hole, done, touched, marked = 0 }) {
      const here = holes.findIndex((h) => h.key === hole);
      if (here < 0) return NOWHERE;
      const finished = done.includes(hole);
      ahead = holes.findIndex((h, i) => i > here && !done.includes(h.key));
      others = holes.flatMap((h, i) => (i !== here && lines[i] !== lines[here] && lines[i] !== lines[ahead] && !done.includes(h.key) ? [i] : []));
      if (last?.hole !== hole) {
        // Moved on by the app, or changed by hand. With the score put in on the way over they are still between two holes,
        // and it isn't settled which tee they are walking to.
        const from = last?.touched === touched ? holes.findIndex((h) => h.key === last!.hole) : -1;
        if (chance(here) + (from < 0 ? 0 : p[at(from, LEAVING)]!) < 0.5) settle(here);
        offer = null;
        holed = false;
        astray = 0;
        teed = 0;
        onTees = [];
        quiet = true; // not seen out on this one yet
      } else if (touched !== last.touched) settle(here);
      else if (marked !== last.marked) lean(here);
      last = { hole, touched, marked };

      const me = toXY(where);
      if (accuracyM <= TOO_ROUGH_M && (time === null || Math.abs(now - time) >= 2000)) {
        const seconds = time === null ? 2 : Math.min(1800, Math.max(2, (now - time) / 1000));
        const { fit, nearest } = fits(me, accuracyM, still, here, !finished && !holed, seconds);
        time = now;
        away = nearest > AWAY_M;
        if (!away) learn(fit, seconds, here, done);
      }
      if (away) return NOWHERE;

      let best = here;
      for (let i = 0; i < n; i++) if (chance(i) > chance(best)) best = i;
      // An offer already made stays until it looks doubtful, so it doesn't come and go.
      const sure = (kind: Offer['kind'], key: string, needed: number): number => (offer?.kind === kind && offer.hole === key ? 0.6 : needed);
      // Seen all the way and never on the green: more likely a ball a long way off line than a hole given up.
      const needed = holed || quiet || finished ? 0.9 : 0.98;
      const beyond = p[at(here, LEAVING)]! + (ahead < 0 ? 0 : chance(ahead));
      const bestKey = holes[best]!.key;
      const kind = best === ahead ? 'next' : 'other';
      // Not a hole they are only walking away from, or one that is finished.
      if (best !== here && !done.includes(bestKey) && chance(best) - p[at(best, LEAVING)]! > sure(kind, bestKey, kind === 'next' ? needed : 0.95)) offer = kind === 'next' ? { kind, hole: bestKey, sure: teed >= TEED_S && (holed || quiet) } : { kind, hole: bestKey };
      else if (!finished && beyond > sure('score', hole, needed)) offer = { kind: 'score', hole };
      else offer = null;

      const place = [TEE, HOLE, GREEN, LEAVING].reduce((a, b) => (p[at(best, b)]! > p[at(best, a)]! ? b : a));
      const clear = chance(best) > 0.7;
      const tee = onTees.reduce((a, b) => (a < 0 || chance(b) > chance(a) ? b : a), -1);
      return { hole: clear ? bestKey : null, place: clear && ground[best] ? PLACES[place]! : null, offer, tee: holes[tee]?.key ?? null };
    },
  };
}
