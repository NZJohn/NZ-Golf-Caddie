/** A golfer walking a real course with a phone in their pocket, to try hole detection on. */
import { positionFilter, type Position } from '../src/course/fix.ts';
import type { Course } from '../src/course/mine.ts';
import { boxOf, dist, lineLength, localFrame, nearestOnLine, pointInPolygon, type Polygon, type XY } from '../src/geo/geo.ts';
import { mapHoleOf } from '../src/round/holes.ts';
import { holeWatcher } from '../src/round/detect.ts';
import type { RoundHole } from '../src/round/types.ts';
import { dice, START } from './round.ts';
import { gpsError, noise } from './sky.ts';

export type Doing = 'tee' | 'play' | 'green' | 'walk';
export interface Moment {
  p: XY;
  /** Which of the round's holes they are really on. Walking to a tee counts as the hole they came from. */
  hole: number;
  doing: Doing;
  /** The tee shot has just been hit. */
  hit?: boolean;
  /** Any shot has just been hit, that one too. Putts aren't marked. */
  shot?: boolean;
  /** The phone is out of the pocket: for 20 seconds before each shot, and on one green in three. Locked in a pocket, a phone gets no GPS. */
  out: boolean;
}
export type Trouble =
  /** Looks for a ball on the next fairway for three minutes. */
  | 'search'
  /** Leaves the green the wrong way, stands on another tee for half a minute, then turns round. */
  | 'wrongWay'
  /** Comes back down the hole from the green, for a club left behind, before going on. */
  | 'club'
  /** Misses out the next two holes. */
  | 'cut';

const along = (line: XY[], m: number): { p: XY; dir: XY } => {
  let left = m;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (left <= d || i === line.length - 1) {
      const t = d ? Math.min(1, left / d) : 0;
      return { p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], dir: d ? [(b[0] - a[0]) / d, (b[1] - a[1]) / d] : [0, 1] };
    }
    left -= d;
  }
  return { p: line[0]!, dir: [0, 1] };
};

/** One moment for each second of a round. `trouble` says what goes wrong, by hole. */
export function walk(course: Course, holes: RoundHole[], seed: number, trouble: Record<number, Trouble> = {}): Moment[] {
  const { toXY } = localFrame(course.pack.centre);
  const n = noise(seed);
  const roll = dice(seed + 7);
  const between = (a: number, b: number): number => a + roll() * (b - a);
  const polygon = (id: string | null): Polygon<XY> | null => {
    const g = id === null ? null : course.pack.features.find((f) => f.id === id)?.geometry;
    return g?.type === 'Polygon' ? g.coordinates.map((r) => r.map(toXY)) : null;
  };
  const middle = (ring: XY[]): XY => {
    const b = boxOf(ring);
    return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  };
  const out: Moment[] = [];
  let me: XY = [0, 0];
  let hole = 0;
  let doing: Doing = 'walk';
  const stand = (seconds: number): void => {
    const looks = doing === 'tee' || doing === 'play' || (doing === 'green' && roll() < 0.1);
    for (let i = 0; i < seconds; i++) out.push({ p: [me[0] + n() * 0.3, me[1] + n() * 0.3], hole, doing, out: looks && i >= seconds - 20 });
  };
  const go = (to: XY, speed = between(1.15, 1.5)): void => {
    const from = me;
    const seconds = Math.ceil(dist(from, to) / speed);
    // Nobody walks in a straight line.
    const bow = n() * Math.min(6, dist(from, to) * 0.05);
    const d = dist(from, to) || 1;
    for (let i = 1; i <= seconds; i++) {
      const t = i / seconds;
      const side = Math.sin(t * Math.PI) * bow;
      me = [from[0] + (to[0] - from[0]) * t - ((to[1] - from[1]) / d) * side, from[1] + (to[1] - from[1]) * t + ((to[0] - from[0]) / d) * side];
      out.push({ p: me, hole, doing, out: false });
    }
    me = to;
  };
  const maps = holes.map((h) => mapHoleOf(course, h));
  const teeOf = (i: number): XY | null => {
    const h = maps[i];
    if (!h) return null;
    const tees = h.teeIds.flatMap((id) => polygon(id)?.[0] ?? []).length ? h.teeIds.flatMap((id) => (polygon(id) ? [middle(polygon(id)![0]!)] : [])) : [];
    // The tees people really play from are near the start of the line.
    const start = toXY(h.line[0]!);
    const usable = tees.filter((t) => nearestOnLine(t, h.line.map(toXY)).distance < 30 && dist(t, start) < 90);
    return usable.length && roll() < 0.8 ? usable[Math.floor(roll() * usable.length)]! : start;
  };

  for (let i = 0; i < holes.length; i++) {
    const h = maps[i];
    // A hole that isn't on the map is played somewhere, but nobody here knows where: they turn up at the next one later.
    if (!h) continue;
    const tee = teeOf(i)!;
    if (!out.length) [me, hole] = [[tee[0] + 15, tee[1] - 10], i];
    go(tee);
    hole = i;
    doing = 'tee';
    stand(between(35, 150));
    out.at(-1)!.hit = out.at(-1)!.shot = true;
    doing = 'play';
    const line = h.line.map(toXY);
    const length = lineLength(line);
    const green = polygon(h.green.featureId);
    const centre = toXY(h.green.centre);
    let done = Math.max(0, nearestOnLine(tee, line).along);
    for (let shot = 0; length - done > 35 && shot < 8; shot++) {
      done = Math.min(length - between(5, 30), done + Math.max(40, (shot ? 130 : 170) + n() * 40));
      const { p, dir } = along(line, done);
      const side = n() * (roll() < 0.12 ? 32 : 13);
      go([p[0] + dir[1] * side, p[1] - dir[0] * side]);
      stand(between(15, 60));
      out.at(-1)!.shot = true;
      if (trouble[i] === 'search' && shot === 0) {
        out.at(-1)!.shot = false; // it isn't there
        // The nearest bit of another fairway, 30 to 90 m away.
        const others = maps.flatMap((o) => (o && o.line !== h.line ? [nearestOnLine(me, o.line.map(toXY))] : [])).filter((o) => o.distance > 30 && o.distance < 90);
        const there = others.sort((a, b) => a.distance - b.distance)[0]?.point ?? [me[0] + 45, me[1]];
        go(there);
        for (let k = 0; k < 8; k++) {
          go([there[0] + n() * 10, there[1] + n() * 10], 0.8);
          stand(between(3, 18));
        }
      }
    }
    // A chip from beside the green, for some.
    if (roll() < 0.6) {
      const a = roll() * 2 * Math.PI;
      const r = between(12, 24);
      go([centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r]);
      stand(between(20, 60));
      out.at(-1)!.shot = true;
    }
    doing = 'green';
    const box = boxOf(green?.[0] ?? [[centre[0] - 8, centre[1] - 8], [centre[0] + 8, centre[1] + 8]]);
    const spot = (): XY => {
      for (let k = 0; k < 30; k++) {
        const s: XY = [between(box.minX, box.maxX), between(box.minY, box.maxY)];
        if (!green || pointInPolygon(s, green)) return s;
      }
      return centre;
    };
    for (let k = 0; k < 4; k++) {
      go(spot(), 1);
      stand(between(15, 45));
    }
    doing = 'walk';
    if (trouble[i] === 'club') {
      const { p } = along(line, length * 0.45);
      go([p[0] + 10, p[1]]);
      stand(20);
      go(centre);
    }
    if (trouble[i] === 'wrongWay') {
      const wrong = maps.flatMap((o, j) => (o && j !== i && j !== i + 1 && o.line !== h.line && o.line !== maps[i + 1]?.line ? [toXY(o.line[0]!)] : [])).sort((a, b) => dist(a, me) - dist(b, me))[0];
      if (wrong) {
        go(wrong);
        stand(30);
      }
    }
    if (trouble[i] === 'cut') i += 2;
  }
  // Off to the clubhouse.
  go([me[0] + 60, me[1] + 40]);
  stand(60);
  return out;
}

/** What the phone makes of the walk, one position a second. Null while it is in a pocket, if it spends its time there. */
export function phone(course: Course, moments: Moment[], seed: number, { accuracyM = 5, pocket = false } = {}): (Position | null)[] {
  const frame = localFrame(course.pack.centre);
  const error = gpsError(noise(seed + 1), accuracyM);
  const filter = positionFilter();
  return moments.map(({ p, out }, t) => {
    const e = error();
    if (pocket && !out) return null;
    return filter.add({ at: frame.toLngLat([p[0] + e[0], p[1] + e[1]]), accuracyM, time: START + t * 1000, speed: null });
  });
}

export interface Followed {
  tees: number;
  /** The app was on the right hole by the time the tee shot was hit. */
  right: number;
  /** Seconds after the tee shot, when it wasn't. */
  late: number[];
  /** Still not there when they left the hole. */
  never: number;
  /** Offers to go to a hole they weren't on or walking to. */
  wrong: { second: number; really: number; offered: number }[];
  /** Asked for the score with the hole still being played. */
  early: number;
  /** Moved to a wrong hole without asking. */
  strayed: number;
}
/**
 * Does what the app does with the offers. The score goes in 20 seconds after it is asked for on two holes in three, and
 * otherwise only at the next tee. Someone asked too soon, or offered the wrong hole, says "Not yet".
 */
export function follow(course: Course, holes: RoundHole[], moments: Moment[], seen: (Position | null)[], trouble: Record<number, Trouble> = {}, start = 0): Followed {
  const watcher = holeWatcher(course, holes);
  const out: Followed = { tees: 0, right: 0, late: [], never: 0, wrong: [], early: 0, strayed: 0 };
  const done = new Set<number>();
  const told = new Set<string>();
  const once = (what: string): boolean => !told.has(what) && !!told.add(what);
  let now = start;
  let saveAt = Infinity;
  let touched = 0;
  let owed: { hole: number; since: number } | null = null;
  moments.forEach((m, t) => {
    const p = seen[t];
    const offer = p ? watcher.see(p, { hole: holes[now]!.key, done: [...done].map((i) => holes[i]!.key), touched }).offer : null;
    if (offer?.kind === 'score') {
      if (m.hole === now && m.doing !== 'walk') {
        if (once(`early ${now}`)) out.early++;
        touched = t;
      } else if (now % 3 && saveAt === Infinity) saveAt = t + 20;
    } else if (offer) {
      const to = holes.findIndex((h) => h.key === offer.hole);
      const going = m.doing === 'walk' && holes.findIndex((h, i) => i > m.hole + (trouble[m.hole] === 'cut' ? 2 : 0) && mapHoleOf(course, h) !== null) === to;
      if (m.hole === to || going) {
        if (offer.kind === 'next' || m.hole === to) {
          done.add(now);
          now = to;
          saveAt = Infinity;
        }
      } else {
        if (once(`${now} ${offer.hole}`)) out.wrong.push({ second: t, really: m.hole, offered: to });
        if (offer.kind === 'next' && offer.sure && done.has(now)) {
          out.strayed++;
          now = to;
        } else touched = t;
      }
    }
    if (t >= saveAt) {
      done.add(now);
      saveAt = Infinity;
    }
    if (owed && now === owed.hole) {
      out.late.push(t - owed.since);
      owed = null;
    } else if (owed && m.hole !== owed.hole) {
      out.never++;
      owed = null;
    }
    if (m.hit) {
      out.tees++;
      if (now === m.hole) out.right++;
      else owed = { hole: m.hole, since: t };
    }
  });
  if (owed) out.never++;
  return out;
}

export interface Marked {
  shots: number;
  /** Saved on another hole than it was hit on. */
  wrong: number;
  /** Asked which hole it was on, and it was on the one showing. */
  needless: number;
  asked: number;
  /** Changed to a wrong hole without asking. */
  strayed: number;
}
/**
 * The round screen with someone who marks every shot and doesn't always finish with the score: three times in five they
 * save it, once in four they tap the score and close the sheet with the cross, and otherwise they close it for later. They
 * answer what they are asked, and never look at the hole's number by themselves.
 */
export function markAll(course: Course, holes: RoundHole[], moments: Moment[], seen: (Position | null)[], seed: number): Marked {
  const watcher = holeWatcher(course, holes);
  const roll = dice(seed);
  const sum: Marked = { shots: 0, wrong: 0, needless: 0, asked: 0, strayed: 0 };
  const index = (key: string): number => holes.findIndex((h) => h.key === key);
  const done = new Set<number>();
  const later = new Set<string>();
  const marked: number[] = [];
  const finished = new Set<number>();
  let now = 0;
  let touched = 0;
  let sheet: { at: number; kind: string } | null = null;
  let last: Position | null = null;
  let said: ReturnType<typeof watcher.see> | null = null;
  const look = (): void => void (said = last && watcher.see(last, { hole: holes[now]!.key, done: [...done].map((i) => holes[i]!.key), touched, marked: marked[now] ?? 0 }));
  const after = (): number => holes.findIndex((_, i) => i > now && !done.has(i));
  const go = (to: number, t: number, byHand: boolean): void => {
    now = to;
    if (byHand) touched = t;
    look();
  };
  /** The hole of the next tee shot, once they have left a green. */
  const heading = moments.map(() => -1);
  for (let t = moments.length - 1, next = -1; t >= 0; t--) heading[t] = moments[t]!.doing === 'walk' ? next : (next = moments[t]!.hole);

  moments.forEach((m, t) => {
    if (m.doing === 'walk') finished.add(m.hole);
    const p = seen[t];
    if (p) {
      last = p;
      look();
    }
    const offer = said?.offer;
    if (p && !sheet && offer && offer.kind !== 'other') {
      if (!done.has(now) && !later.has(`${now}/${offer.kind}`)) sheet = { at: t + 8 + roll() * 25, kind: offer.kind };
      else if (done.has(now) && offer.kind === 'next' && offer.sure) {
        const to = index(offer.hole);
        if (to !== m.hole && to !== heading[t]) sum.strayed++;
        go(to, t, false);
      }
    }
    // It covers the button, so nothing can be marked until it is answered.
    if (sheet && (m.shot || (t >= sheet.at && p))) {
      const choice = finished.has(now) ? roll() : 1; // too soon, so not now
      if (choice < 0.85) done.add(now);
      if (choice < 0.6 && after() >= 0) go(after(), t, false);
      else {
        later.add(`${now}/score`).add(`${now}/${sheet.kind}`);
        look();
      }
      sheet = null;
    }
    if (!m.shot) return;
    sum.shots++;
    const o = said?.offer;
    const looks = said?.hole && said.hole !== holes[now]!.key ? index(said.hole) : said?.tee ? index(said.tee) : now;
    const elsewhere = o && o.kind !== 'score' ? index(o.hole) : looks !== now ? looks : done.has(now) ? after() : -1;
    if (o?.kind === 'next' && o.sure && done.has(now)) go(index(o.hole), t, false);
    else if (elsewhere >= 0) {
      sum.asked++;
      if (m.hole === now) sum.needless++;
      go(m.hole, t, true);
    }
    if (now !== m.hole) sum.wrong++;
    marked[now] = t;
    look();
  });
  return sum;
}
