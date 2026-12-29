/** One finished round, worked out into facts about shots and holes. Pure. */
import { guessLie } from '../caddie/lies.ts';
import { RING } from '../caddie/spread.ts';
import { stanceFrom } from '../caddie/stance.ts';
import { relativeWind, windParts } from '../caddie/wind.ts';
import { climb, goodHeights } from '../course/measure.ts';
import type { Course } from '../course/mine.ts';
import { holeInfo } from '../course/scorecard.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import type { Hole } from '../course/types.ts';
import { bearing, chordThrough, distanceM, localFrame, nearestOnLine, pointInPolygon, type LngLat, type XY } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import { flagAt } from '../round/aim.ts';
import { finishOf, mapHoleOf, myId, shotsOn, tally } from '../round/holes.ts';
import { onEdge } from '../round/marks.ts';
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
/** And the flag, going by how it was said. Estimates too. */
const FLAG_M = { placed: 4, part: 8, guess: 14 };
/** As the round screen has it for a second ball. */
const SAME_TEE_M = 15;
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
  /** Marks on the edge of the green that the score says were on the other side of it. */
  really: Map<string, 'green' | 'fairway'>;
  /** See `HoleFact.unmarked`. */
  unmarked: number | null;
  /** Putts on the card that nobody marked. */
  puttsLeft: number | null;
  /** There is a score, and every penalty on it belongs to a shot that was marked. */
  agrees: boolean;
}
function marksOn(state: RoundState, h: RoundHole, score: HoleScore | null, course: Course | null): Marks {
  const all = shotsOn(state, h.key);
  const shots = all.filter((x) => !x.provisional);
  const really: Marks['really'] = new Map();
  if (score?.strokes == null) return { shots, really, unmarked: null, puttsLeft: null, agrees: false };
  const ids = new Set(shots.map((x) => x.id));
  const known = state.penalties.filter((p) => p.hole === h.key && p.after && ids.has(p.after)).reduce((n, p) => n + p.strokes, 0);
  const agrees = !tally(state, h.key).undecided && score.penalties === known;
  if (score.putts === null) {
    const left = score.strokes - score.penalties - shots.length;
    return { shots, really, unmarked: left === 0 ? 0 : null, puttsLeft: left === 0 ? 0 : null, agrees };
  }
  const green = shots.filter((x) => x.lie === 'green');
  const swings = shots.filter((x) => x.lie !== 'green');
  const played = score.strokes - score.putts - score.penalties;
  // The phone can't tell a putt from a chip on the very edge. The score can.
  const chips = green.filter((x) => x.edge).slice(0, Math.max(0, played - swings.length, green.length - score.putts));
  for (const x of chips) really.set(x.id, 'fairway');
  for (let i = swings.length - 1; i >= 0 && swings.length - really.size > played && green.length + really.size < score.putts; i--) {
    const x = swings[i]!;
    if (!course || x.accuracyM === null || !mapHoleOf(course, h)?.green.featureId || !onEdge(course, h, x.from, x.accuracyM)) break;
    really.set(x.id, 'green');
  }
  const extra = chips.length ? chips.length : -really.size;
  return { shots, really, unmarked: played - swings.length - extra, puttsLeft: score.putts - green.length + extra, agrees };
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
  const strokes = pickedUp ? null : (score?.strokes ?? null);
  const putts = pickedUp ? null : (score?.putts ?? null);
  const marks = marksOn(state, h, pickedUp ? null : score, course);
  const toGreen = marks.agrees && marks.unmarked === 0 && marks.puttsLeft !== null && marks.puttsLeft >= 0 && marks.shots.length > 0;
  const whole = toGreen && marks.puttsLeft === 0;
  const pin = state.pins[h.key];
  const flag = !hole || !pin ? 'guess' : pin.where === 'placed' ? 'placed' : 'part';
  const shots = shotFacts(state, h, { course, hole, terrain, par, lengthM, marks, whole, toGreen, flag });
  const gir = greenHit(par, strokes, putts, pickedUp, shots, whole);
  /** Whether the ball was in the hole within two of this shot. */
  const inTwo = (i: number): boolean | null => {
    if (i < 0) return null;
    if (toGreen && strokes !== null) return strokes - count(shots.slice(0, i)) <= 2;
    return pickedUp && count(shots.slice(i)) >= 2 ? false : null;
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
    fairway: fairwayHit(par, shots, marks.shots[1], toGreen, course, hole, terrain),
    upAndDown: gir === true ? null : inTwo(shots.findIndex((s) => s.part === 'short')),
    sandSave: inTwo(shots.findIndex((s) => s.lie === 'greensideBunker')),
    whole,
    toGreen,
    unmarked: marks.unmarked,
    flag,
    shots,
  };
}
/** Strokes these took, penalties and all. */
const count = (shots: ShotFact[]): number => shots.reduce((n, s) => n + 1 + s.penalties, 0);

function greenHit(par: number | null, strokes: number | null, putts: number | null, pickedUp: boolean, shots: ShotFact[], whole: boolean): boolean | null {
  if (par === null) return null;
  if (strokes !== null && putts !== null) return strokes - putts <= par - 2;
  // Without the putts, the marks say when the ball was first on the green.
  const first = shots.findIndex((s) => s.lie === 'green');
  const before = count(first < 0 ? shots : shots.slice(0, first));
  if (whole) return before <= par - 2;
  // Picking up says how it ended. That many shots on the way there is a miss, marked in full or not.
  return pickedUp && before > par - 2 ? false : null;
}

const outlines = (course: Course, ids: string[]): LngLat[][][] =>
  ids.flatMap((id) => {
    const g = course.pack.features.find((f) => f.id === id)?.geometry;
    return g?.type === 'Polygon' ? [g.coordinates] : [];
  });

/**
 * The tee shot's own fairway, by the map. Off it, the app takes any place near the middle of a hole for fairway, so on a hole
 * with none drawn nobody knows, and the few times the player put it right would make a lopsided count.
 */
function fairwayHit(par: number | null, shots: ShotFact[], next: Shot | undefined, all: boolean, course: Course | null, hole: Hole | null, terrain: Terrain | null): HoleFact['fairway'] {
  const tee = shots[0];
  // Balls that are gone would be the only drives counted where nobody can say what hit it: "0 of 5" on a course with no fairways drawn.
  if (par === null || par < 4 || !tee || (tee.lie !== 'tee' && !all) || !course || !hole || !outlines(course, hole.fairwayIds).length) return null;
  if (tee.after === 'holed' || tee.after === 'green') return 'hit';
  if (tee.after === 'lost' || tee.after === 'outOfBounds' || tee.after === 'water') return 'missed';
  if (!next || tee.after === null) return null;
  const f = localFrame(next.from);
  const own = outlines(course, hole.fairwayIds).map((p) => p.map((r) => r.map(f.toXY)));
  // The lie saved with a shot is the app's guess unless the player changed it. The guess depends on whether the heights had opened yet.
  const guesses = [terrain, null].map((t) => guessLie(course, hole.id, next.from, t, false).lie);
  const theirs = next.lie !== null && next.accuracyM !== null && !guesses.includes(next.lie);
  if (theirs ? next.lie === 'fairway' : guesses[1] === 'fairway' && own.some((p) => pointInPolygon([0, 0], p))) return 'hit';
  const line = hole.line.map(f.toXY);
  return nearestOnLine([0, 0], line).distance < SIDE_M ? 'missed' : sideOf(line);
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
  flag: NonNullable<HoleFact['flag']>;
}

function shotFacts(state: RoundState, h: RoundHole, on: On): ShotFact[] {
  const { course, hole, terrain, marks } = on;
  const { shots } = marks;
  const flag = course && hole ? flagAt(course, hole, state.pins[h.key]) : null;
  const left = shots.map((s) => flag && distanceM(s.from, flag));
  const lies: (Lie | null)[] = [];
  shots.forEach((s, i) => {
    const before = shots[i - 1];
    // Another ball off the tee after one that is gone. By the map, a tee is just a place on the hole.
    const again = before && lies[i - 1] === 'tee' && (s.lie === null || s.accuracyM === null) && distanceM(before.from, s.from) < SAME_TEE_M;
    const lie = again ? 'tee' : (marks.really.get(s.id) ?? s.lie); // the fringe counts as fairway
    if (lie || !course || !hole) return void lies.push(lie);
    // In a competition the app doesn't guess at one.
    const guess = guessLie(course, hole.id, s.from, terrain, i === 0);
    lies.push(guess.sure || hole.fairwayIds.length ? guess.lie : null);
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
      unsureM: end && unsure(s.accuracyM, s.end || holed ? null : (next?.accuracyM ?? null), holed ? FLAG_M[on.flag] : BY_HAND_M),
      green: after === 'green' && !end && s.target && course && hole ? greenFrom(course, hole, terrain, s.from, s.target) : null,
      target: s.target && end && against(f.toXY(s.target), f.toXY(end)),
      climbM: rise === null ? null : tenth(rise),
      landPct: rise === null ? null : landing(terrain, s.from, end!),
      byTrees: end && underTrees(terrain, end),
      stance: line === null ? null : stanceOf(terrain, s.from, line, lies[i]!, s.accuracyM),
      wind: w && { helpKmh: tenth(w.along * 3.6), acrossKmh: tenth(w.across * 3.6), source: s.wind!.source },
      tempC: s.tempC,
      altitudeM: Number.isNaN(high) ? null : Math.round(high),
      part: partOf(s, lies[i]!, left[i] ?? null, on),
      advised: s.advised && { clubId: s.advised.clubId, size: s.advised.size },
      penalties: mine.reduce((n, p) => n + p.strokes, 0),
    };
  });
}

/** The green as it looks from the ball. Null when it has no outline. */
function greenFrom(course: Course, hole: Hole, terrain: Terrain | null, from: LngLat, target: LngLat): ShotFact['green'] {
  const f = localFrame(from);
  const ring = hole.green.featureId === null ? undefined : outlines(course, [hole.green.featureId])[0]?.[0]?.map(f.toXY);
  const middle = f.toXY(hole.green.centre);
  const along = ring && chordThrough(ring, middle, middle);
  const across = ring && chordThrough(ring, middle, [middle[1], -middle[0]]);
  const [tx, ty] = f.toXY(target);
  const far = Math.hypot(tx, ty);
  if (!along || !across || far < 1) return null;
  const right = ([x, y]: XY): number => (x * ty - y * tx) / far;
  const sides = [right(across.enter), right(across.exit)].sort((a, b) => a - b);
  const rise = goodHeights(course.pack) ? climb(terrain, from, hole.green.centre) : null;
  return { frontM: tenth(Math.hypot(...along.enter)), backM: tenth(Math.hypot(...along.exit)), leftM: tenth(sides[0]!), rightM: tenth(sides[1]!), climbM: rise === null ? null : tenth(rise) };
}
/** The ground this far short of where the ball stopped, and past it, says what it came down on. */
const [BEFORE_M, PAST_M] = [12, 4];
function landing(terrain: Terrain | null, from: LngLat, end: LngLat): number | null {
  const f = localFrame(end);
  const [x, y] = f.toXY(from);
  const far = Math.hypot(x, y);
  if (far < BEFORE_M) return null;
  const at = (m: number) => f.toLngLat([(x / far) * m, (y / far) * m]);
  const up = climb(terrain, at(BEFORE_M), at(-PAST_M));
  return up === null ? null : tenth((100 * up) / (BEFORE_M + PAST_M));
}
/** A ball that a tree stopped lies under it or beside it, and the phone is a few metres out. */
const [TALL_M, BESIDE_M] = [3, 6];
function underTrees(terrain: Terrain | null, end: LngLat): boolean | null {
  if (!terrain?.canopy) return null;
  const f = localFrame(end);
  for (const m of [0, BESIDE_M / 2, BESIDE_M])
    for (let a = 0; a < (m ? 360 : 1); a += 45) {
      const p = f.toLngLat([m * Math.sin((a * Math.PI) / 180), m * Math.cos((a * Math.PI) / 180)]);
      if (sampleTerrain(terrain, 'canopy', ...toNZTM(p)) >= TALL_M) return true;
    }
  return false;
}
function stanceOf(terrain: Terrain | null, from: LngLat, line: number, lie: Lie | null, accuracyM: number | null): ShotFact['stance'] {
  const s = lie && stanceFrom(terrain, from, line, { lie, accuracyM });
  return s && { upPct: tenth(s.upPct), rightPct: tenth(s.rightPct) };
}
/** Two times in three the length is no further out than this. A phone's accuracy is a ring, and only the way along the shot counts. */
function unsure(a: number | null, b: number | null, byHand: number): number | null {
  return a === null && b === null ? null : tenth(Math.hypot(a ?? BY_HAND_M, b ?? byHand) / RING);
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

const holesOf = (n: number, all: number): string => (n === all ? 'any hole' : n === 1 ? '1 hole' : `${n} holes`);
function whatIsMissing(holes: HoleFact[], course: Course | null, terrain: Terrain | null): string[] {
  const out: string[] = [];
  const say = (test: (h: HoleFact) => boolean, words: (where: string, n: number) => string): void => {
    const n = holes.filter(test).length;
    if (n) out.push(words(holesOf(n, holes.length), n));
  };
  if (!course) out.push('The course isn’t on this phone, so distances to the flag, fairways and climbs are missing.');
  else if (!goodHeights(course.pack)) out.push('There is no laser survey of this course, so climbs are missing.');
  else if (!terrain) out.push('The heights of this course couldn’t be read, so climbs are missing.');
  const open = (h: HoleFact) => h.strokes === null && !h.pickedUp;
  say(open, (w) => `There is no score on ${w}, so there is no total.`);
  say((h) => h.pickedUp, (_, n) => `You picked up on ${n === 1 ? '1 hole' : `${n} holes`}, so there is no total.`);
  say((h) => h.par === null, (w) => `There is no par for ${w}.`);
  say((h) => h.strokes !== null && h.putts === null, (w) => `Putts weren’t noted on ${w}.`);
  say((h) => !h.shots.length && !open(h), (w) => `No shots were marked on ${w}.`);
  const drawn = (h: HoleFact) => !!course?.pack.holes.find((x) => x.id === h.holeId)?.fairwayIds.length;
  if (course) say((h) => (h.par ?? 0) > 3 && !drawn(h), (_, n) => `The map has no fairway on ${n === 1 ? '1 hole' : `${n} holes`}, so fairways hit aren’t counted there. You can draw it under Courses.`);
  return out;
}
