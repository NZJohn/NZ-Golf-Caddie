import { DEFAULT_SETTINGS, type Bag, type Club, type Settings } from '../bag/model.ts';
import { isCourseEdit, isMyCourse, isObject, isNumber, isScorecard } from '../course/check.ts';
import type { CourseEdit, MyCourse, Scorecard } from '../course/mine.ts';
import { STRATEGIES, type StrokesTable } from '../caddie/caddie.ts';
import type { LieChanges } from '../caddie/lies.ts';
import { isRangeSession } from '../range/check.ts';
import { applyTap, type RangeTap } from '../range/session.ts';
import type { RangeSession } from '../range/types.ts';
import { isRound, isRoundEvent } from '../round/check.ts';
import { LIES, type Round, type RoundEvent } from '../round/types.ts';

export const BACKUP_APP = 'nz-golf-caddie';
/** 1: clubs and settings. 2: scorecards, course changes and stars as well. 3: rounds as well. 4: range sessions as well. 5: how full the battery was, among what happened in a round. */
export const BACKUP_VERSION = 5;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  bags: Bag[];
  clubs: Club[];
  settings: Settings;
  /** What the player has added to courses. Not in version 1 files. */
  scorecards?: Scorecard[];
  courseEdits?: CourseEdit[];
  myCourses?: MyCourse[];
  /** Not in versions 1 and 2. */
  rounds?: Round[];
  roundEvents?: RoundEvent[];
  /** Not in versions 1 to 3. */
  ranges?: RangeSession[];
  /** From the crash screen, which can't check what it saves: how many things in it couldn't be read. Not in the file. */
  lost?: number;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const oneOf = <T>(v: unknown, list: readonly T[]): v is T => list.includes(v as T);
/** Wide, because one mistyped ball speed can send the guesses for other clubs past 600 m, and the backup must still load. */
const isDistance = (v: unknown): boolean => v === null || (isObject(v) && isNumber(v.metres, 0, 5000) && typeof v.estimate === 'boolean');

const isBag = (v: unknown): v is Bag =>
  isObject(v) && isText(v.id) && isText(v.name) && (v.handicap === null || isNumber(v.handicap, -20, 60)) &&
  (v.leftHanded === undefined || typeof v.leftHanded === 'boolean') &&
  isNumber(v.measuredTempC, -40, 60) && isNumber(v.measuredAltitudeM, -500, 5000) && isNumber(v.updatedAt);

const isMonitor = (v: unknown): boolean =>
  v === null ||
  (isObject(v) &&
    ([['ballSpeedMph', 250], ['launchDeg', 90], ['spinRpm', 20000]] as const).every(([k, max]) => v[k] === null || v[k] === undefined || isNumber(v[k], 0, max)));

const isClub = (v: unknown): v is Club =>
  isObject(v) && isText(v.id) && isText(v.bagId) && isText(v.name) && isNumber(v.order) && isNumber(v.loft, 0, 90) &&
  oneOf(v.kind, ['driver', 'wood', 'hybrid', 'iron', 'wedge', 'putter']) &&
  oneOf(v.trajectory, ['low', 'normal', 'high']) && oneOf(v.shape, ['straight', 'draw', 'fade']) &&
  oneOf(v.miss, ['none', 'left', 'right', 'short', 'long']) &&
  isDistance(v.carry) && isDistance(v.threeQuarter) && isDistance(v.half) && (v.total === null || isNumber(v.total, 0, 600)) &&
  typeof v.offGround === 'boolean' && typeof v.fromRough === 'boolean' && typeof v.enabled === 'boolean' &&
  isMonitor(v.monitor) && isNumber(v.updatedAt) && (v.setAt === undefined || (isObject(v.setAt) && Object.values(v.setAt).every((x) => x === undefined || isNumber(x))));

/** Settings are only comforts, so an odd value falls back to the usual one and doesn't stop the clubs loading. */
function readSettings(v: unknown): Settings {
  const s = isObject(v) ? v : {};
  return {
    id: 'app',
    activeBagId: isText(s.activeBagId) ? s.activeBagId : null,
    units: oneOf(s.units, ['metres', 'yards'] as const) ? s.units : DEFAULT_SETTINGS.units,
    theme: oneOf(s.theme, ['auto', 'light', 'dark', 'outdoor'] as const) ? s.theme : DEFAULT_SETTINGS.theme,
    windGrowsWithHeight: s.windGrowsWithHeight === true,
    lastBackupAt: isNumber(s.lastBackupAt) ? s.lastBackupAt : null,
    courseLook: oneOf(s.courseLook, ['photo', 'drawn'] as const) ? s.courseLook : DEFAULT_SETTINGS.courseLook,
    // Never in a backup, so anything here was put there by someone else.
    linzKey: null,
    linzKeyAt: null,
    linzKeyState: null,
    ...(isObject(s.lies) && { lies: readLies(s.lies) }),
    ...(oneOf(s.firmness, ['soft', 'normal', 'firm'] as const) && { firmness: s.firmness }),
    ...(oneOf(s.strategy, STRATEGIES) && { strategy: s.strategy }),
    ...(isStrokes(s.strokes) && { strokes: s.strokes }),
    ...(isNumber(s.favouriteM, 1, 500) && { favouriteM: s.favouriteM }),
    ...(isNumber(s.targetHandicap, 0, 54) && { targetHandicap: s.targetHandicap }),
    ...(isObject(s.onPicture) && typeof s.onPicture.me === 'string' && typeof s.onPicture.others === 'boolean' && { onPicture: { me: s.onPicture.me.slice(0, 24), others: s.onPicture.others } }),
    // Not which voice: another phone has others, and one that sends words over the internet has to be picked there.
    ...(isObject(s.voice) && { voice: { on: s.voice.on === true, itself: s.voice.itself !== false, pick: null, speed: oneOf(s.voice.speed, ['slow', 'normal', 'fast'] as const) ? s.voice.speed : 'normal' } }),
    ...(typeof s.buzz === 'boolean' && { buzz: s.buzz }),
    ...(oneOf(s.saveBattery, ['auto', 'on', 'off'] as const) && { saveBattery: s.saveBattery }),
    ...(isObject(s.noChange) && { noChange: Object.fromEntries(Object.entries(s.noChange).filter((e): e is [string, number] => isNumber(e[1]))) }),
  };
}
/** All of it or none: a table with a place missing would leave the caddie nothing to go by. */
const isStrokes = (v: unknown): v is StrokesTable =>
  isObject(v) &&
  (['tee', 'fairway', 'rough', 'sand', 'recovery', 'green'] as const).every((place) => {
    const row = v[place];
    return Array.isArray(row) && row.length > 1 && row.length < 100 && row.every((x) => Array.isArray(x) && isNumber(x[0], 0, 1000) && isNumber(x[1], 0.5, 15));
  });
function readLies(v: Record<string, unknown>): LieChanges {
  const share = (x: unknown): x is number => isNumber(x) && x > 0.1 && x < 5;
  return Object.fromEntries(LIES.flatMap((lie) => {
    const e = v[lie];
    return isObject(e) && share(e.carry) && share(e.spin) && share(e.spread) ? [[lie, { carry: e.carry, spin: e.spin, spread: e.spread }]] : [];
  }));
}

/** Reads a backup file, or throws a message fit to show the player. Nothing is saved until all of it checks out. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a backup from this app.');
  }
  if (!isObject(data) || data.app !== BACKUP_APP) throw new Error('That file isn’t a backup from this app.');
  const damaged = new Error('That backup is damaged, so nothing was imported.');
  if (!isNumber(data.version, 1)) throw damaged;
  if (data.version > BACKUP_VERSION) {
    throw new Error('That backup is from a newer version of the app. Update the app, then try again.');
  }
  if (data.rescued === true) return onlySound(data);
  const { app, version, exportedAt, bags, clubs } = data;
  if (!Array.isArray(bags) || !Array.isArray(clubs) || !bags.every(isBag) || !clubs.every(isClub)) throw damaged;
  const ids = new Set(bags.map((b) => b.id));
  if (!clubs.every((c) => ids.has(c.bagId))) throw damaged;
  const backup = { app, version, exportedAt, bags, clubs, settings: readSettings(data.settings) } as Backup;
  if (version < 2) return backup;
  const { scorecards, courseEdits, myCourses } = data;
  if (!every(scorecards, isScorecard) || !every(courseEdits, isCourseEdit) || !every(myCourses, isMyCourse)) throw damaged;
  const work = { ...backup, scorecards, courseEdits, myCourses };
  if (version < 3) return work;
  const { rounds, roundEvents } = data;
  if (!every(rounds, isRound) || !every(roundEvents, isRoundEvent)) throw damaged;
  // An event from no round, or two with one name or number, would be lost or counted twice.
  const played = new Set(rounds.map((r) => r.id));
  const names = new Set(roundEvents.map((e) => e.id));
  const numbers = new Set(roundEvents.map((e) => `${e.n} ${e.roundId}`));
  if (played.size < rounds.length || Math.min(names.size, numbers.size) < roundEvents.length || !roundEvents.every((e) => played.has(e.roundId))) throw damaged;
  const withRounds = { ...work, rounds, roundEvents };
  if (version < 4) return withRounds;
  const { ranges } = data;
  if (!every(ranges, isRangeSession) || new Set(ranges.map((r) => r.id)).size < ranges.length) throw damaged;
  return { ...withRounds, ranges };
}
const every = <T>(v: unknown, ok: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(ok);

/** Whatever stopped the app may be one bad record, and it is in the file with the rest. So here that one is left out, and the others are kept. */
function onlySound(data: Record<string, unknown>): Backup {
  let lost = 0;
  const sound = <T>(v: unknown, ok: (x: unknown) => x is T, more: (x: T) => boolean = () => true): T[] => {
    const all: unknown[] = Array.isArray(v) ? v : [];
    const good = all.filter((x): x is T => ok(x) && more(x));
    lost += all.length - good.length;
    return good;
  };
  const once = <T>(by: (x: T) => string) => {
    const seen = new Set<string>();
    return (x: T): boolean => !seen.has(by(x)) && !!seen.add(by(x));
  };
  const bags = sound(data.bags, isBag);
  const clubs = sound(data.clubs, isClub, (c) => bags.some((b) => b.id === c.bagId));
  const rounds = sound(data.rounds, isRound, once((r) => r.id));
  const played = new Set(rounds.map((r) => r.id));
  // Tapped at the range as it stopped. Nothing but the app knows how to put them in.
  const ranges = sound(data.ranges, isRangeSession, once((r) => r.id)).map((s) =>
    (Array.isArray(data.rangeTaps) ? (data.rangeTaps as RangeTap[]) : []).reduce((now, t) => {
      try {
        const next = t.sessionId === s.id ? applyTap(now, t) : now;
        return isRangeSession(next) ? next : now;
      } catch {
        return now;
      }
    }, s),
  );
  const [names, numbers] = [once((e: RoundEvent) => e.id), once((e: RoundEvent) => `${e.n} ${e.roundId}`)];
  return {
    app: BACKUP_APP, version: data.version as number, exportedAt: String(data.exportedAt), bags, clubs, settings: readSettings(data.settings),
    scorecards: sound(data.scorecards, isScorecard), courseEdits: sound(data.courseEdits, isCourseEdit), myCourses: sound(data.myCourses, isMyCourse),
    rounds, roundEvents: sound(data.roundEvents, isRoundEvent, (e) => played.has(e.roundId) && names(e) && numbers(e)), ranges, lost,
  };
}

/** Records to write: anything new, and anything newer than what is already here. */
export function newerOnly<T extends { id: string; updatedAt: number }>(here: T[], incoming: T[]): T[] {
  const have = new Map(here.map((r) => [r.id, r.updatedAt]));
  return incoming.filter((r) => (have.get(r.id) ?? -Infinity) < r.updatedAt);
}

/**
 * Two copies of one round. Up to where they part they are the same, and after that both are kept, in the order they
 * happened. Each phone comes to the same answer, whichever loads the other's. Both lists are in order of `n`.
 */
export function mergeEvents(mine: RoundEvent[], theirs: RoundEvent[]): RoundEvent[] {
  const have = new Set(mine.map((e) => e.id));
  if (theirs.every((e) => have.has(e.id))) return mine;
  let same = 0;
  while (mine[same] && mine[same]!.id === theirs[same]?.id) same++;
  const a = mine.slice(same);
  const b = theirs.slice(same).filter((e) => !have.has(e.id));
  const out = mine.slice(0, same);
  while (a.length || b.length) {
    const [x, y] = [a[0], b[0]];
    const first = !y || (x && (x.at < y.at || (x.at === y.at && x.id < y.id))) ? a : b;
    out.push(first.shift()!);
  }
  return out.map((e, i) => (e.n === i + 1 ? e : { ...e, n: i + 1 }));
}

/** The newer star, and the last time it was opened on either phone. */
export function mergeMyCourse(a: MyCourse, b: MyCourse): MyCourse {
  const openedAt = a.openedAt === null || b.openedAt === null ? (a.openedAt ?? b.openedAt) : Math.max(a.openedAt, b.openedAt);
  return { ...(b.updatedAt > a.updatedAt ? b : a), openedAt };
}

/** The newer record wins, except that a guess never replaces a distance the player confirmed. */
export function mergeClub(a: Club, b: Club): Club {
  const [old, latest] = b.updatedAt > a.updatedAt ? [a, b] : [b, a];
  const keep = (k: 'carry' | 'threeQuarter' | 'half'): Club['carry'] =>
    latest[k]?.estimate && old[k] && !old[k].estimate ? old[k] : latest[k];
  return { ...latest, carry: keep('carry'), threeQuarter: keep('threeQuarter'), half: keep('half') };
}
