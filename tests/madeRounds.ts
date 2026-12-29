/**
 * Whole seasons of rounds, played by a made-up golfer with the practice engine on real courses, and saved as the app saves them.
 *
 * What the golfer is really like is known, so a test can check that it is found: `really` says how far a club goes and how far off
 * line it leaks whatever My bag says, and `skill` how good they are at each part of the game. The same seed gives the same season.
 *
 *   const me = madePlayer(18, { really: { '7i': { carryM: 127, rightM: 8 } }, skill: { short: 40 } });
 *   const facts = madeRounds(me, 20, 'a').map((r) => r.facts);
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import type { SwingSize } from '../src/caddie/calibrate.ts';
import { canHit, effectOf, guessLie } from '../src/caddie/lies.ts';
import { buildScene, type Scene } from '../src/caddie/scene.ts';
import { isShort } from '../src/caddie/short.ts';
import { bell } from '../src/caddie/spread.ts';
import { relativeWind, windParts } from '../src/caddie/wind.ts';
import { buildCourse } from '../src/course/edits.ts';
import { climb } from '../src/course/measure.ts';
import type { Course } from '../src/course/mine.ts';
import { cardShapes, newCard } from '../src/course/scorecard.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import type { Hole } from '../src/course/types.ts';
import { defaultRoll } from '../src/flight/roll.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { aimAt, flagAt, reach } from '../src/round/aim.ts';
import { holeSets } from '../src/round/holes.ts';
import { onEdge } from '../src/round/marks.ts';
import { onGreen } from '../src/round/practice.ts';
import { replay } from '../src/round/replay.ts';
import { chance, finish, keepScene, putts, troubleAt, type PracticeSetup } from '../src/round/simulate.ts';
import type { EventBody, Lie, PinPlace, Round, RoundEvent, RoundHole, RoundState, Shot, Wind } from '../src/round/types.ts';
import { factsOf } from '../src/stats/facts.ts';
import type { Part, RoundFacts } from '../src/stats/types.ts';
import { readPack } from './packs.ts';

export interface MadePlayer {
  /** What My bag and the round say. Clubs have the ids of the catalogue: "driver", "7i", "pw". */
  bag: Bag;
  clubs: Club[];
  /** Where a club really isn't what the bag says. `rightM` is how far right (+) of the target its shots finish on average, `handicap` how much it scatters. */
  really: Record<string, { carryM?: number; rightM?: number; handicap?: number }>;
  /** The handicap they play each part to. Their own where it isn't here. */
  skill: Partial<Record<Part, number>>;
}
export interface MadeOptions {
  /** Taken in turn. One hole costs about 30 ms the first time, so two courses take a second. */
  courses?: string[];
  /** Which putts they stop to mark. All of them if left out. Most people mark none. */
  marks?: 'all' | 'first' | 'none';
  /** Share of shots they forget to mark. None if left out. */
  forgets?: number;
  /** How far out the GPS says it is, metres. 4 if left out, and 0 is never out. */
  gpsM?: number;
  /** Share of full shots where they hit the club the caddie said. The rest are a club or two out, or leave out wind and climb. */
  follows?: number;
  /** Share of rounds played in a competition, where nothing is advised. */
  competitions?: number;
  /** Which holes, by number. All of them if left out. */
  holes?: number[];
  /** Whether they tell the app where the flag is. */
  flags?: boolean;
  /** No wind, and as warm as when the bag was measured. */
  calm?: boolean;
}
/** What really happened, to hold against what is worked out. */
export interface RealHole {
  key: string;
  strokes: number | null;
  putts: number;
  penalties: number;
  /** Where each stroke was really played from, lost ones and putts too. */
  from: LngLat[];
  /** And from what. */
  lies: Lie[];
}
export interface MadeRound {
  round: Round;
  events: RoundEvent[];
  state: RoundState;
  course: Course;
  terrain: Terrain | null;
  real: RealHole[];
  readonly facts: RoundFacts;
}

const LENGTHS: Record<string, number> = { driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 135, '8i': 122, '9i': 110, pw: 98, gw: 86, sw: 71 };
export function madePlayer(handicap: number, more: { carries?: Record<string, number>; really?: MadePlayer['really']; skill?: MadePlayer['skill'] } = {}): MadePlayer {
  const bag: Bag = { id: 'b', name: 'Made up', handicap, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
  // A lower handicap hits it further.
  const longer = 1 + (18 - handicap) * 0.01;
  const carries = { ...Object.fromEntries(Object.entries(LENGTHS).map(([k, m]) => [k, Math.round(m * longer)])), ...more.carries };
  const clubs = CATALOGUE.filter((c) => carries[c.key] || c.key === 'putter').map((c, i): Club => {
    const metres = carries[c.key];
    const part = (share: number) => (c.kind === 'wedge' && metres ? { metres: Math.round(metres * share), estimate: false } : null);
    return { ...newClub('b', c, i, c.key, 0), carry: metres ? { metres, estimate: false } : null, threeQuarter: part(0.86), half: part(0.68) };
  });
  return { bag, clubs, really: more.really ?? {}, skill: more.skill ?? {} };
}

interface Place {
  course: Course;
  terrain: Terrain | null;
  scenes: Map<string, Scene | null>;
}
const places = new Map<string, Place>();
/** A real course with its heights, read once. */
export function madeOn(id: string): Place {
  let p = places.get(id);
  if (!p) {
    const course = buildCourse(readPack(id), [], []);
    const meta = course.pack.terrain;
    const terrain = meta && decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${meta.file}`, import.meta.url))), meta);
    places.set(id, (p = { course, terrain, scenes: new Map() }));
  }
  return p;
}

const DAY = 24 * 3_600_000;
const FIRST = Date.UTC(2026, 0, 9, 21);

/** Rounds a week apart, oldest first. About 50 ms each. */
export function madeRounds(player: MadePlayer, count: number, seed: string | number, options: MadeOptions = {}): MadeRound[] {
  const { courses = ['wanaka-golf-club'] } = options;
  const real = realBags(player);
  return Array.from({ length: count }, (_, i) => playRound(player, real, madeOn(courses[i % courses.length]!), `${seed}-${i}`, FIRST + i * 7 * DAY, options));
}
/** Many seasons drawn from one pile of rounds, for a test that needs hundreds. `count` seasons of `size` rounds each, in order of date. */
export function seasonsOf<T>(pile: T[], size: number, count: number, seed: string | number): T[][] {
  const next = chance(`seasons/${seed}`);
  return Array.from({ length: count }, () => {
    const left = pile.map((_, i) => i);
    const took = Array.from({ length: Math.min(size, pile.length) }, () => left.splice(Math.floor(next() * left.length), 1)[0]!);
    return took.sort((a, b) => a - b).map((i) => pile[i]!);
  });
}

/** How the golfer really hits it, for each part of the game, and for clubs that are their own. */
type RealBag = (part: Part, club: Club | null) => { bag: Bag; clubs: Club[] };
function realBags({ bag, clubs, really, skill }: MadePlayer): RealBag {
  const own = clubs.map((c): Club => {
    const metres = really[c.id]?.carryM;
    if (!metres || !c.carry) return c;
    const share = metres / c.carry.metres;
    const by = (d: Club['carry']) => d && { ...d, metres: d.metres * share };
    return { ...c, carry: { metres, estimate: false }, threeQuarter: by(c.threeQuarter), half: by(c.half), total: c.total && c.total + metres - c.carry.metres };
  });
  const made = new Map<number, { bag: Bag; clubs: Club[] }>();
  return (part, club) => {
    const h = really[club?.id ?? '']?.handicap ?? skill[part] ?? bag.handicap ?? 20;
    let b = made.get(h);
    // Each keeps its own clubs, because the engine remembers how one was tuned.
    if (!b) made.set(h, (b = { bag: { ...bag, handicap: h }, clubs: own.map((c) => ({ ...c })) }));
    return b;
  };
}

function playRound(player: MadePlayer, real: RealBag, place: Place, id: string, start: number, o: MadeOptions): MadeRound {
  const { course, terrain } = place;
  const next = chance(`${id}/round`);
  const shape = cardShapes(course)[0]!;
  const card = { ...newCard(course, { id: 'white', shape, tee: 'White', colour: 'white', gender: 'men', unit: 'metres', now: 0 }), rating: 70.1, slope: 121 };
  const holes = holeSets(course)[0]!.holes.filter((h) => !o.holes || o.holes.includes(h.number));
  const competition = next() < (o.competitions ?? 0);
  const handicap = player.bag.handicap ?? null;
  const round: Round = {
    id, courseId: course.id, courseName: course.pack.name, holes, cards: [card],
    players: [{ id: 'me', name: 'Me', me: true, gender: 'men', cardId: 'white', handicapIndex: handicap, courseHandicap: handicap }],
    format: 'stroke', net: true, bagId: player.bag.id, competition, practice: false, startedAt: start, finishedAt: null, updatedAt: start,
  };
  const wind: Wind = { kmh: o.calm ? 0 : Math.round(next() * next() * 40), fromDeg: Math.round(next() * 360), source: 'forecast' };
  const tempC = o.calm ? player.bag.measuredTempC : Math.round(6 + next() * 18);
  const events: RoundEvent[] = [];
  let now = start;
  const add = (body: EventBody): void => {
    now += 60_000;
    const n = events.length + 1;
    events.push({ ...body, ...(body.kind === 'penalty' && { place: body.at }), id: `${id}-e${n}`, roundId: id, n, at: now } as RoundEvent);
  };
  const played = holes.map((h) => playHole({ player, real, place, h, id: `${id}-${h.key}`, next, add, wind, tempC, competition, o, now: () => now }));
  add({ kind: 'finish' });
  round.updatedAt = now;
  const state = replay(round, events);
  round.finishedAt = state.round.finishedAt;
  let facts: RoundFacts | null = null;
  return {
    round, events, state, course, terrain, real: played,
    get facts() {
      return (facts ??= factsOf(state, course, terrain)!);
    },
  };
}

interface Playing {
  player: MadePlayer;
  real: RealBag;
  place: Place;
  h: RoundHole;
  id: string;
  next: () => number;
  add: (body: EventBody) => void;
  wind: Wind;
  tempC: number;
  competition: boolean;
  o: MadeOptions;
  now: () => number;
}
/** After this many, they pick up. */
const ENOUGH = 11;

function playHole(p: Playing): RealHole {
  const { player, place, h, id, next, add, wind, tempC, o } = p;
  const { course, terrain, scenes } = place;
  const hole = course.pack.holes.find((x) => x.id === h.holeId)!;
  const pin: PinPlace = { where: (['front', 'middle', 'back'] as const)[Math.floor(next() * 3)]! };
  const flag = flagAt(course, hole, pin);
  if (o.flags) add({ kind: 'pin', hole: h.key, pin });
  if (!scenes.has(hole.id)) scenes.set(hole.id, buildScene(course, terrain, hole.id));
  keepScene(course, terrain, hole.id, scenes.get(hole.id)!);

  const gpsM = o.gpsM ?? 4;
  const seen = (at: LngLat): { from: LngLat; accuracyM: number } => {
    const accuracyM = gpsM * (0.7 + 0.8 * next());
    const f = localFrame(at);
    // The ring holds two in three, so each way it is out by less than the ring.
    return { from: gpsM ? f.toLngLat([(bell(next()) * accuracyM) / 1.5, (bell(next()) * accuracyM) / 1.5]) : at, accuracyM: Math.max(1, accuracyM) };
  };
  const out: RealHole = { key: h.key, strokes: 0, putts: 0, penalties: 0, from: [], lies: [] };
  const mark = (at: LngLat, lie: Lie, more: Partial<Shot>): void => {
    out.from.push(at);
    out.lies.push(lie);
    if (next() < (o.forgets ?? 0) && lie !== 'green') return;
    const { from, accuracyM } = seen(at);
    // The app only knows where the phone is.
    const saved = guessLie(course, hole.id, from, terrain, out.from.length === 1).lie;
    add({
      kind: 'shot',
      shot: {
        id: `${id}-${out.from.length}`, hole: h.key, from, accuracyM, lie: saved === 'green' || lie === 'green' ? lie : saved,
        ...(lie === 'green' && onEdge(course, h, from, accuracyM) && { edge: true }),
        clubId: null, clubName: null, size: null, target: null, advised: null, wind, tempC, end: null, provisional: false, dead: false, at: p.now(), ...more,
      },
    });
  };

  let at = hole.line[0]!;
  for (;;) {
    const strokes = out.from.length + out.penalties;
    const guess = guessLie(course, hole.id, at, terrain, out.from.length === 0 || at === hole.line[0]).lie;
    const green = onGreen(course, hole, at);
    // On another hole's green they drop beside it, as the rules have it.
    const lie = guess === 'green' && !green ? 'fairway' : guess;
    if (!green && strokes >= ENOUGH) {
      add({ kind: 'score', hole: h.key, player: 'me', score: { strokes: null, putts: null, penalties: out.penalties, pickedUp: true } });
      return { ...out, strokes: null };
    }
    if (green) {
      const n = putts(distanceM(at, flag), p.real('putting', null).bag.handicap, id);
      for (let i = 0; i < n; i++) {
        if (o.marks !== 'none' && (i === 0 || o.marks !== 'first')) mark(at, 'green', { clubId: 'putter', clubName: 'Putter', size: 'full', target: flag });
        else (out.from.push(at), out.lies.push('green'));
        // Each one leaves about a tenth of the last.
        const f = localFrame(flag);
        const [x, y] = f.toXY(at);
        const turn = next() * 2 * Math.PI;
        const left = Math.max(0.3, Math.hypot(x, y) * 0.1 * (0.5 + next()));
        at = f.toLngLat([left * Math.cos(turn), left * Math.sin(turn)]);
      }
      out.putts = n;
      break;
    }
    const { shot, part } = choose(p, hole, at, lie, flag);
    const club = player.clubs.find((c) => c.id === shot.clubId) ?? null;
    mark(at, lie, shot);
    const from = at;
    const setup: PracticeSetup = { course, terrain, ...p.real(part, club), firmness: 'normal', windGrowsWithHeight: false };
    const end = finish({ id: `${id}/${out.from.length}`, hole: h.key, from, target: shot.target!, clubId: shot.clubId!, size: shot.size!, lie, wind, tempC }, setup);
    const leak = (part !== 'short' && player.really[shot.clubId!]?.rightM) || 0;
    const landed = leak ? aside(from, shot.target!, end.at, leak) : end.at;
    const trouble = end.trouble ?? troubleAt(course)(landed);
    if (trouble) {
      const water = trouble === 'water';
      add({ kind: 'penalty', hole: h.key, why: water ? 'water' : 'outOfBounds', strokes: 1, at: null });
      out.penalties++;
      at = (water && end.drop) || from;
    } else at = landed;
  }
  out.strokes = out.from.length + out.penalties;
  add({ kind: 'score', hole: h.key, player: 'me', score: { strokes: out.strokes, putts: out.putts, penalties: out.penalties, pickedUp: false } });
  return out;
}
/** The same place, `m` metres further to the right of the way to the target. */
function aside(from: LngLat, target: LngLat, at: LngLat, m: number): LngLat {
  const f = localFrame(from);
  const [x, y] = f.toXY(target);
  const [px, py] = f.toXY(at);
  const far = Math.hypot(x, y);
  return f.toLngLat([px + (y / far) * m, py - (x / far) * m]);
}

/** The club by the numbers in My bag, as the caddie would have it, and as a player does who trusts themselves more. */
function choose({ player, next, wind, competition, o, place }: Playing, hole: Hole, at: LngLat, lie: Lie, flag: LngLat): { shot: Pick<Shot, 'clubId' | 'clubName' | 'size' | 'target' | 'advised'>; part: Part } {
  const { clubs } = player;
  const name = (id: string): string => clubs.find((c) => c.id === id)!.name;
  const toFlag = distanceM(at, flag);
  if (isShort(toFlag, lie) || toFlag < 30) {
    const clubId = lie === 'greensideBunker' || toFlag > 25 ? 'sw' : 'pw';
    return { shot: { clubId, clubName: name(clubId), size: null, target: flag, advised: competition ? null : { clubId, size: 'full', playsLikeM: null } }, part: 'short' };
  }
  const { at: target } = aimAt(hole, at, flag, reach(clubs, lie));
  const wanted = distanceM(at, target);
  const line = Math.atan2(...localFrame(at).toXY(target)) * (180 / Math.PI);
  const help = windParts(wind.kmh, relativeWind(wind.fromDeg, line)).along * 3.6;
  const plays = wanted + 0.9 * (climb(place.terrain, at, target) ?? 0) - wanted * help * (help > 0 ? 0.0035 : 0.007);
  const swings = clubs
    .filter((c) => c.carry && canHit(c, lie))
    .flatMap((c): { club: Club; size: SwingSize; m: number }[] =>
      ([['full', c.carry], ['threeQuarter', c.threeQuarter], ['half', c.half]] as const).flatMap(([size, d]) =>
        d ? [{ club: c, size, m: d.metres * effectOf(lie).carry + (c.kind === 'putter' ? 0 : defaultRoll(c.kind, c.loft, d.metres)) }] : []));
  const best = (m: number) => swings.reduce((a, b) => (Math.abs(b.m - m) < Math.abs(a.m - m) ? b : a));
  const says = best(plays);
  // Those who go their own way forget the wind and the hill, and think of their best one.
  const takes = next() < (o.follows ?? 0.7) ? says : best(wanted * (0.9 + 0.12 * next()));
  const part: Part = lie === 'tee' && (hole.par.value ?? (hole.lineLengthM > 230 ? 4 : 3)) > 3 ? 'driving' : 'approach';
  return {
    shot: { clubId: takes.club.id, clubName: takes.club.name, size: takes.size, target, advised: competition ? null : { clubId: says.club.id, size: says.size, playsLikeM: Math.round(plays) } },
    part,
  };
}
