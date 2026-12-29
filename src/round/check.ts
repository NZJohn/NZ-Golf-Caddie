/** Strict checks on rounds that come from a file, like those in ../course/check.ts. */
import { isLngLat, isNumber, isObject, isScorecard, isText, isWhole, list, MAX_ID, MAX_NAME, orNull } from '../course/check.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import { FORMATS, LIES, type PenaltyKind, type Player, type Round, type RoundEvent } from './types.ts';

type Loose = Record<string, unknown>;
const yes = (v: unknown): v is boolean => typeof v === 'boolean';
const oneOf = (v: unknown, all: readonly string[]): boolean => typeof v === 'string' && all.includes(v);
const isId = (v: unknown): v is string => isText(v, MAX_ID);
/** Handicaps are written as "+2" for the best players, which is kept as -2. Wide, because a slope typed as 713 and not 113 makes one of 300, and the backup must still load. */
const isHandicap = (v: unknown): boolean => orNull(v, (n) => isNumber(n, -1000, 1000));
/** Everything named here, each with its own check, and nothing missing. */
const has = (v: unknown, checks: Record<string, (x: unknown) => boolean>): v is Loose => isObject(v) && Object.entries(checks).every(([k, ok]) => ok(v[k]));

const isHole = (v: unknown): boolean => has(v, { key: isId, holeId: isId, lap: (n) => n === 1 || n === 2, number: (n) => isWhole(n, 0, 99) });
const isPlayer = (v: unknown): v is Player =>
  has(v, {
    id: isId,
    name: (n) => isText(n, MAX_NAME, 0),
    me: yes,
    gender: (g) => g === 'men' || g === 'women',
    cardId: (c) => orNull(c, isId),
    handicapIndex: isHandicap,
    courseHandicap: isHandicap,
  });
const SETUP: Record<string, (x: unknown) => boolean> = {
  players: (p) => list(p, 1, 8, isPlayer),
  cards: (c) => list(c, 0, 20, isScorecard),
  format: (f) => oneOf(f, FORMATS),
  net: yes,
};

export const isRound = (v: unknown): v is Round =>
  has(v, {
    ...SETUP,
    id: isId,
    courseId: isId,
    courseName: (n) => isText(n, MAX_NAME, 0),
    holes: (h) => list(h, 1, 72, isHole) && new Set((h as { key: string }[]).map((x) => x.key)).size === (h as []).length,
    bagId: (b) => orNull(b, isId),
    competition: yes,
    hidden: (h) => h === undefined || list(h, 0, 50, (x) => isText(x, MAX_NAME)),
    practice: yes,
    startedAt: isNumber,
    finishedAt: (t) => orNull(t, isNumber),
    updatedAt: isNumber,
  });

const SIZES: Record<SwingSize, true> = { full: true, threeQuarter: true, half: true };
const isSize = (v: unknown): boolean => typeof v === 'string' && Object.hasOwn(SIZES, v);
const isWind = (v: unknown): boolean => has(v, { kmh: (n) => isNumber(n, 0, 500), fromDeg: (n) => isNumber(n, -360, 720), source: (s) => s === 'forecast' || s === 'player' });
const isAdvised = (v: unknown): boolean => has(v, { clubId: isId, size: isSize, playsLikeM: (m) => orNull(m, (n) => isNumber(n, -1000, 5000)) });
const SHOT: Record<string, (x: unknown) => boolean> = {
  hole: isId,
  from: isLngLat,
  accuracyM: (n) => orNull(n, (m) => isNumber(m, 0, 1e6)),
  lie: (l) => orNull(l, (x) => oneOf(x, LIES)),
  edge: (e) => e === undefined || yes(e),
  clubId: (c) => orNull(c, isId),
  clubName: (n) => orNull(n, (x) => isText(x, MAX_NAME, 0)),
  size: (s) => orNull(s, isSize),
  target: (t) => orNull(t, isLngLat),
  advised: (a) => orNull(a, isAdvised),
  wind: (w) => orNull(w, isWind),
  tempC: (t) => orNull(t, (n) => isNumber(n, -60, 70)),
  end: (e) => orNull(e, isLngLat),
  provisional: yes,
  dead: yes,
  at: isNumber,
};
const isShot = (v: unknown): boolean => has(v, { ...SHOT, id: isId });
/** Only things a change can be about, each of them right. */
const isPart = (checks: Record<string, (x: unknown) => boolean>) => (v: unknown): boolean =>
  isObject(v) && Object.entries(v).every(([k, x]) => Object.hasOwn(checks, k) && checks[k]!(x));

const WHYS: Record<PenaltyKind, true> = { lost: true, outOfBounds: true, water: true, unplayable: true, other: true };
const isScore = (v: unknown): boolean =>
  has(v, { strokes: (n) => orNull(n, (x) => isWhole(x, 0, 999)), putts: (n) => orNull(n, (x) => isWhole(x, 0, 999)), penalties: (n) => isWhole(n, 0, 999), pickedUp: yes });
const isPin = (v: unknown): boolean => isObject(v) && (oneOf(v.where, ['front', 'middle', 'back']) || (v.where === 'placed' && isLngLat(v.at)));

const BODIES: Record<RoundEvent['kind'], (e: Loose) => boolean> = {
  shot: (e) => isShot(e.shot) && (e.after === undefined || orNull(e.after, isId)),
  shotChange: (e) => isId(e.shot) && isPart(SHOT)(e.change),
  shotDelete: (e) => isId(e.shot),
  penalty: (e) => isId(e.hole) && typeof e.why === 'string' && Object.hasOwn(WHYS, e.why) && isWhole(e.strokes, 0, 99) && (e.place === undefined || orNull(e.place, isLngLat)) && (e.shot === undefined || isId(e.shot)),
  provisional: (e) => isId(e.hole) && (e.use === 'keep' || e.use === 'leave'),
  score: (e) => isId(e.hole) && isId(e.player) && orNull(e.score, isScore),
  goto: (e) => isId(e.hole) && oneOf(e.why, ['auto', 'player', 'skip']),
  pin: (e) => isId(e.hole) && isPin(e.pin),
  wind: (e) => orNull(e.wind, isWind),
  note: (e) => isId(e.hole) && isText(e.text, 100_000, 0),
  setup: (e) => isPart(SETUP)(e.change),
  pause: () => true,
  resume: () => true,
  finish: () => true,
  battery: (e) => isWhole(e.percent, 0, 100) && oneOf(e.by, ['phone', 'player']) && (e.charging === undefined || yes(e.charging)),
  undo: (e) => isId(e.event),
};
export const isRoundEvent = (v: unknown): v is RoundEvent =>
  isObject(v) && isId(v.id) && isId(v.roundId) && isWhole(v.n, 1, 1e6) && isNumber(v.at) && typeof v.kind === 'string' && Object.hasOwn(BODIES, v.kind) && BODIES[v.kind as RoundEvent['kind']](v);
