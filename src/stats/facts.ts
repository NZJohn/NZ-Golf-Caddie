/** One finished round, worked out into facts about shots and holes. Pure. */
import { guessLie, type LieGuess } from '../caddie/lies.ts';
import { RING } from '../caddie/spread.ts';
import { relativeWind, windParts } from '../caddie/wind.ts';
import { climb, goodHeights } from '../course/measure.ts';
import type { Course } from '../course/mine.ts';
import { holeInfo } from '../course/scorecard.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { Hole } from '../course/types.ts';
import { bearing, distanceM, localFrame, nearestOnLine, pointInPolygon, type LngLat, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import { flagAt } from '../round/aim.ts';
import { finishOf, mapHoleOf, myId, shotsOn, tally } from '../round/holes.ts';
import { cardOf, playerHole, strokesOn } from '../round/scoring.ts';
import type { HoleScore, Lie, Round, RoundHole, RoundState, Shot } from '../round/types.ts';
import { FACTS_VERSION, type After, type HoleFact, type Part, type RoundFacts, type ShotFact } from './types.ts';

/** Within this of the flag it is a short shot, as `SHORT_M` has it. Sand beside a big green can be further off. */
const SHORT_M = 50;
const SAND_M = 60;
/** With no par on the card, a tee shot on a hole this long is a drive. Longer than nearly every par 3. */
const DRIVE_M = 230;
/** A place put on the map by hand is about this good. An estimate. */
const BY_HAND_M = 4;
/** Off the middle of the hole by less than this, a miss is short or long of the fairway and not to one side. */
const SIDE_M = 8;

const tenth = (n: number): number => Math.round(n * 10) / 10 || 0;
const sum = (values: (number | null)[]): number | null => (values.length && values.every((v) => v !== null) ? values.reduce<number>((a, v) => a + v!, 0) : null);

/** `course` is null when it isn't on the phone. Scores still count then, and distances are missing. Null for a practice round, or one not finished. */
export function factsOf(state: RoundState, course: Course | null, terrain: Terrain | null): RoundFacts | null {
  const { round } = state;
  const me = myId(state);
  if (round.practice || !state.finished || me === undefined) return null;
  const player = round.players.find((p) => p.id === me)!;
  const card = cardOf(round, me);
  const holes = round.holes.map((h) => holeFact(state, me, h, course, terrain));
  return {
    id: round.id,
    version: FACTS_VERSION,
    madeFrom: String(round.updatedAt),
    courseId: round.courseId,
    courseName: round.courseName,
    startedAt: round.startedAt,
    competition: round.competition,
    format: round.format,
    tees: { cardId: player.cardId, name: card?.tee ?? null, gender: player.gender, rating: card?.rating ?? null, slope: card?.slope ?? null },
    handicapIndex: player.handicapIndex,
    courseHandicap: player.courseHandicap,
    bagId: round.bagId,
    layout: layoutOf(round, card?.holes.length ?? null, course),
    holes,
    strokes: sum(holes.map((h) => h.strokes)),
    par: sum(holes.map((h) => h.par)),
    putts: sum(holes.map((h) => h.putts)),
    missing: whatIsMissing(holes, course, terrain),
  };
}

function layoutOf(round: Round, onCard: number | null, course: Course | null): string {
  const numbers = round.holes.map((h) => h.number).sort((a, b) => a - b);
  const run = (from: number, to: number) => numbers.length === to - from + 1 && numbers.every((n, i) => n === from + i);
  if (round.holes.some((h) => h.lap === 2)) return numbers.length === 18 ? 'nine twice' : numbers.join(',');
  if (run(1, 18)) return '18';
  if (run(10, 18)) return 'back';
  if (run(1, 9)) return (onCard ?? course?.pack.holes.length ?? 9) > 9 ? 'front' : 'nine';
  return numbers.join(',');
}

// ---- A hole ----

/** What the marks come to against what the card says. */
interface Marks {
  /** Balls that count, in order. */
  shots: Shot[];
  /** Marks on the edge of the green that the score says were chips. */
  chips: Set<string>;
  /** Strokes on the card that nobody marked, leaving out putts. Under 0 with more marks than strokes. Null when it can't be told. */
  unmarked: number | null;
  /** Putts on the card that nobody marked. */
  puttsLeft: number | null;
  /** A score, and each penalty on it is one that was marked. */
  agrees: boolean;
}
function marksOn(state: RoundState, key: string, score: HoleScore | null): Marks {
  const all = shotsOn(state, key);
  const shots = all.filter((x) => !x.provisional);
  const { penalties, undecided } = tally(state, key);
  const green = shots.filter((x) => x.lie === 'green');
  const edge = green.filter((x) => x.edge);
  const swings = shots.length - green.length;
  if (score?.strokes == null) return { shots, chips: new Set(), unmarked: null, puttsLeft: null, agrees: false };
  const agrees = !undecided && score.penalties === penalties;
  if (score.putts === null) {
    const left = score.strokes - score.penalties - shots.length;
    return { shots, chips: new Set(), unmarked: left === 0 ? 0 : null, puttsLeft: left === 0 ? 0 : null, agrees };
  }
  const played = score.strokes - score.putts - score.penalties;
  // The phone can't tell a putt from a chip on the very edge. The score can.
  const n = Math.max(0, Math.min(edge.length, Math.max(played - swings, green.length - score.putts)));
  return { shots, chips: new Set(edge.slice(0, n).map((x) => x.id)), unmarked: played - swings - n, puttsLeft: score.putts - (green.length - n), agrees };
}

function holeFact(state: RoundState, me: string, h: RoundHole, course: Course | null, terrain: Terrain | null): HoleFact {
  const { round } = state;
  const hole = course && mapHoleOf(course, h);
  const said = playerHole(state, me, h);
  const map = course && hole ? holeInfo(course, hole.id, cardOf(round, me), h.lap) : null;
  const par = said.par ?? map?.par.value ?? null;
  const lengthM = said.lengthM ?? map?.lengthM.value ?? null;
  const score = state.scores[me]?.[h.key] ?? null;
  const pickedUp = score?.pickedUp ?? false;
  const marks = marksOn(state, h.key, pickedUp ? null : score);
  const strokes = pickedUp ? null : (score?.strokes ?? null);
  const putts = pickedUp ? null : (score?.putts ?? null);
  const toGreen = marks.agrees && marks.unmarked === 0 && marks.puttsLeft !== null && marks.puttsLeft >= 0;
  const whole = toGreen && marks.puttsLeft === 0;
  const shots = shotFacts(state, h, { course, hole, terrain, par, lengthM, marks, whole, toGreen });
  /** Strokes from this shot to the bottom of the hole, that one included. */
  const from = (i: number): number | null =>
    i < 0 || !toGreen || strokes === null ? null : strokes - shots.slice(0, i).reduce((n, s) => n + 1 + s.penalties, 0);
  const gir = greenHit(par, strokes, putts, pickedUp, shots, whole);
  const saved = (i: number): boolean | null => {
    const n = from(i);
    return n === null ? null : n <= 2;
  };
  return {
    key: h.key,
    holeId: h.holeId,
    number: h.number,
    par,
    strokeIndex: said.strokeIndex ?? map?.strokeIndex.value ?? null,
    lengthM: lengthM === null ? null : tenth(lengthM),
    strokes,
    pickedUp,
    putts,
    penalties: score?.penalties ?? tally(state, h.key).penalties,
    gets: strokesOn(state, me, h),
    gir,
    fairway: fairwayHit(par, shots, marks, whole || toGreen, course, hole, terrain),
    upAndDown: gir === true ? null : saved(shots.findIndex((s) => s.part === 'short')),
    sandSave: saved(shots.findIndex((s) => s.lie === 'greensideBunker')),
    whole,
    toGreen,
    unmarked: marks.unmarked,
    flag: !hole ? 'guess' : state.pins[h.key]?.where === 'placed' ? 'placed' : state.pins[h.key] ? 'part' : 'guess',
    shots,
  };
}

function greenHit(par: number | null, strokes: number | null, putts: number | null, pickedUp: boolean, shots: ShotFact[], whole: boolean): boolean | null {
  if (par === null) return null;
  if (strokes !== null && putts !== null) return strokes - putts <= par - 2;
  // Without the putts, the marks say when the ball was first on the green.
  let hit = 0;
  for (const s of shots) {
    if (s.lie === 'green') return whole ? hit <= par - 2 : null;
    hit += 1 + s.penalties;
    if (pickedUp && hit > par - 2 && s.after !== 'green') return false;
  }
  return whole ? hit <= par - 2 : null;
}

const outlines = (course: Course, ids: string[]): LngLat[][][] =>
  ids.flatMap((id) => {
    const g = course.pack.features.find((f) => f.id === id)?.geometry;
    return g?.type === 'Polygon' ? [g.coordinates] : [];
  });

function fairwayHit(par: number | null, shots: ShotFact[], marks: Marks, all: boolean, course: Course | null, hole: Hole | null, terrain: Terrain | null): HoleFact['fairway'] {
  const tee = shots[0];
  if (par === null || par < 4 || !tee || (tee.lie !== 'tee' && !all)) return null;
  if (tee.after === 'holed' || tee.after === 'green') return 'hit';
  if (tee.penalties > 0) return 'missed';
  const next = marks.shots[1];
  if (!next || !course || !hole) return null;
  const f = localFrame(next.from);
  const own = outlines(course, hole.fairwayIds).map((p) => p.map((r) => r.map(f.toXY)));
  const guess = guessLie(course, hole.id, next.from, terrain, false);
  // The lie saved with a shot is the app's guess unless the player changed it, and nothing says which. Different means they did.
  const theirs = next.lie !== null && next.lie !== guess.lie;
  if (!theirs && !own.length) return null;
  if (theirs ? next.lie === 'fairway' : own.some((p) => pointInPolygon([0, 0], p))) return 'hit';
  const line = hole.line.map(f.toXY);
  const near = nearestOnLine([0, 0], line);
  if (near.distance < SIDE_M) return 'missed';
  return sideOf(line) === 'left' ? 'left' : 'right';
}
/** Which side of the line the origin is, for someone walking along it. */
function sideOf(line: XY[]): 'left' | 'right' {
  let best = Infinity;
  let cross = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const { distance } = nearestOnLine([0, 0], [a, b]);
    if (distance >= best) continue;
    best = distance;
    cross = (b[0] - a[0]) * -a[1] - (b[1] - a[1]) * -a[0];
  }
  return cross > 0 ? 'left' : 'right';
}

// ---- Shots ----

interface On {
  course: Course | null;
  hole: Hole | null;
  terrain: Terrain | null;
  par: number | null;
  lengthM: number | null;
  marks: Marks;
  whole: boolean;
  toGreen: boolean;
}

function shotFacts(state: RoundState, h: RoundHole, on: On): ShotFact[] {
  const { course, hole, terrain, marks } = on;
  const { shots } = marks;
  const flag = course && hole ? flagAt(course, hole, state.pins[h.key]) : null;
  const left = shots.map((s) => flag && distanceM(s.from, flag));
  const lies = shots.map((s, i): Lie | null => {
    if (marks.chips.has(s.id)) return 'fairway'; // the fringe
    if (s.lie || !course || !hole) return s.lie;
    const guess: LieGuess = guessLie(course, hole.id, s.from, terrain, i === 0);
    return guess.sure ? guess.lie : null;
  });
  return shots.map((s, i): ShotFact => {
    const next = shots[i + 1];
    const mine = state.penalties.filter((p) => p.hole === h.key && p.after === s.id);
    const lost = mine.find((p) => p.why === 'lost' || p.why === 'outOfBounds');
    // Two strokes can be the local rule for a lost ball, dropped a long way from where this one went.
    const moved = mine.some((p) => p.why !== 'other' || p.strokes > 1);
    const last = !next;
    const holed = last && on.whole;
    const end = holed ? flag : moved ? null : finishOf(state, s);
    const after: After | null = lost
      ? (lost.why as 'lost' | 'outOfBounds')
      : mine.some((p) => p.why === 'water')
        ? 'water'
        : moved
          ? null
          : holed
            ? 'holed'
            : next
              ? (lies[i + 1] ?? null)
              : on.toGreen
                ? 'green'
                : null;
    const f = localFrame(s.from);
    const aim = s.target ?? end ?? flag;
    const line = aim && distanceM(s.from, aim) > 0.5 ? bearing([0, 0], f.toXY(aim)) : null;
    const w = s.wind && line !== null ? windParts(s.wind.kmh, relativeWind(s.wind.fromDeg, line)) : null;
    const high = terrain ? sampleTerrain(terrain, 'ground', ...toNZTM(s.from)) : NaN;
    const rise = end && course && goodHeights(course.pack) ? climb(terrain, s.from, end) : null;
    return {
      id: s.id,
      at: s.at,
      clubId: s.clubId,
      clubName: s.clubName,
      size: s.size,
      lie: lies[i]!,
      after,
      leftM: left[i] == null ? null : tenth(left[i]!),
      nextM: holed ? 0 : left[i + 1] == null ? null : tenth(left[i + 1]!),
      lengthM: end && tenth(distanceM(s.from, end)),
      unsureM: end && unsure(s.accuracyM, holed ? null : s.end ? null : (next?.accuracyM ?? null)),
      target: s.target && end && against(f.toXY(s.target), f.toXY(end)),
      climbM: rise === null ? null : tenth(rise),
      wind: w && { helpKmh: tenth(w.along * 3.6), acrossKmh: tenth(w.across * 3.6), source: s.wind!.source },
      tempC: s.tempC,
      altitudeM: Number.isNaN(high) ? null : Math.round(high),
      part: partOf(s, lies[i]!, left[i] ?? null, on),
      advised: s.advised && { clubId: s.advised.clubId, size: s.advised.size },
      penalties: mine.reduce((n, p) => n + p.strokes, 0),
    };
  });
}

/** Two times in three the length is no further out than this. A phone's accuracy is a ring, and only the way along the shot counts. */
function unsure(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : tenth(Math.hypot(a ?? BY_HAND_M, b ?? BY_HAND_M) / RING);
}
/** Where a ball finished against the target, both from where it was hit. */
function against(target: XY, end: XY): ShotFact['target'] {
  const distance = Math.hypot(...target);
  if (distance < 1) return null;
  const [x, y] = [target[0] / distance, target[1] / distance];
  return { distanceM: tenth(distance), longM: tenth(end[0] * x + end[1] * y - distance), rightM: tenth(end[0] * y - end[1] * x) };
}
function partOf(s: Shot, lie: Lie | null, leftM: number | null, { par, lengthM }: On): Part {
  if (lie === 'green') return 'putting';
  if (lie === 'greensideBunker' && (leftM ?? 0) <= SAND_M) return 'short';
  if (leftM !== null && leftM <= SHORT_M) return 'short';
  if (lie === 'tee') return (par ?? ((lengthM ?? 0) > DRIVE_M ? 4 : 3)) > 3 ? 'driving' : 'approach';
  // With no green on the map, a shot saved with a club and no size of swing is a chip. See decision 140.
  return leftM === null && s.clubId !== null && s.size === null ? 'short' : 'approach';
}

// ---- What can't be told ----

const some = (n: number, all: number): string => (n === all ? 'any hole' : n === 1 ? '1 hole' : `${n} holes`);
function whatIsMissing(holes: HoleFact[], course: Course | null, terrain: Terrain | null): string[] {
  const out: string[] = [];
  const count = (test: (h: HoleFact) => boolean): number => holes.filter(test).length;
  const say = (n: number, words: (where: string) => string): void => void (n > 0 && out.push(words(some(n, holes.length))));
  if (!course) out.push('The course isn’t on this phone, so distances to the flag, fairways and heights are missing.');
  else if (!goodHeights(course.pack)) out.push('There is no laser survey of this course, so climbs are missing.');
  else if (!terrain) out.push('The heights of this course couldn’t be read, so climbs are missing.');
  say(count((h) => h.strokes === null && !h.pickedUp), (w) => (w === 'any hole' ? 'There is no score.' : `There is no score on ${w}, so there is no total.`));
  say(count((h) => h.pickedUp), (w) => `You picked up on ${w}, so there is no total.`);
  say(count((h) => h.par === null), (w) => `There is no par for ${w}.`);
  say(count((h) => h.strokes !== null && h.putts === null), (w) => `The putts weren’t noted on ${w}.`);
  say(count((h) => !h.shots.length), (w) => `No shots were marked on ${w}.`);
  if (course) say(count((h) => (h.par ?? 0) > 3 && h.fairway === null && h.shots.length > 1), (w) => `Whether you hit the fairway isn’t known on ${w}.`);
  return out;
}
