/** What the board says, in the fewest words that can't be heard wrong, and when it is worth saying unasked. Pure. */
import type { Option } from '../../caddie/calculator.ts';
import type { ShortShot } from '../../caddie/short.ts';
import type { Course } from '../../course/mine.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, localFrame, type LngLat } from '../../geo/geo.ts';
import type { Units } from '../units.ts';

const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const capital = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** "Seven iron". A voice can read the 7 in "7-iron" in its own language, and the line as "minus" or "to". */
export const clubWords = (name: string): string =>
  capital(name.replace(/^(\d+)-(iron|wood|hybrid)$/i, (all, n: string, kind: string) => (NUMBERS[+n] ? `${NUMBERS[+n]} ${kind}` : all)).replace(/\s*°/g, ' degree'));

/** "141 metres". The whole word: "m" can come out as "miles" or as the letter. */
export const farWords = (metres: number, u: Units): string => {
  const n = u.show(metres);
  return `${n} ${n === 1 ? u.long.replace(/s$/, '') : u.long}`;
};
const SWINGS = { full: null, threeQuarter: 'Three-quarter swing', half: 'Half swing' } as const;

/** Nearer than this to the edge of the green, that is what to aim at: a player can see it, and can't see 8 metres. */
const EDGE = { m: 2, share: 0.012 };
/** A green narrower than this to that side has its edge beside the flag. */
const ROOM_M = 4;
/** How far left (−) and right (+) of the flag the green goes, as the player sees it. Null when its outline isn't on the map. */
export function greenSides(course: Course, hole: Hole | null | undefined, from: LngLat, flag: LngLat): [left: number, right: number] | null {
  const g = hole && course.pack.features.find((f) => f.id === hole.green.featureId)?.geometry;
  if (g?.type !== 'Polygon' || !g.coordinates[0]) return null;
  const f = localFrame(from);
  const [x, y] = f.toXY(flag);
  const far = Math.hypot(x, y);
  const off = g.coordinates[0].map(f.toXY).map(([px, py]) => {
    const along = (px * x + py * y) / far;
    return along > far / 2 ? (far * ((px * y - py * x) / far)) / along : null;
  });
  // Standing among it, or with a flag somewhere else, the edges say nothing.
  if (!(far > 0) || off.some((o) => o === null)) return null;
  const all = off as number[];
  const sides: [number, number] = [Math.min(...all), Math.max(...all)];
  return sides[0] < 0 && sides[1] > 0 ? sides : null;
}

export interface ClubSaid {
  best: Pick<Option, 'name' | 'size' | 'drift'>;
  /** How far away the target is, and what that plays like. */
  distanceM: number;
  playsLikeM: number | null;
  /** What it leaves, when it isn't at the flag. */
  leavesM: number | null;
  /** The club or the lie is a guess, so the number is as well. */
  guessed: boolean;
  notSure: boolean;
  /** Only with the shot at the flag. */
  sides: [left: number, right: number] | null;
  atFlag: boolean;
}
function aimSaid({ best: { drift }, sides, atFlag, distanceM }: ClubSaid, u: Units): string {
  if (u.show(Math.abs(drift)) < 1) return atFlag ? 'Aim at the flag' : 'Aim straight';
  const side = drift > 0 ? 'left' : 'right';
  const edge = atFlag && sides ? Math.abs(sides[drift > 0 ? 0 : 1]) : null;
  if (edge !== null && edge >= ROOM_M && Math.abs(edge - Math.abs(drift)) <= Math.max(EDGE.m, EDGE.share * distanceM)) return `Aim ${side} edge of the green`;
  return `Aim ${farWords(Math.abs(drift), u)} ${side}`;
}
/** "Seven iron. Plays 141. Aim left edge of the green." */
export function clubSaid(s: ClubSaid, u: Units): string {
  const about = s.guessed ? 'about ' : '';
  return `${[
    clubWords(s.best.name),
    SWINGS[s.best.size],
    s.leavesM !== null ? `Leaves about ${farWords(s.leavesM, u)}` : s.playsLikeM !== null ? `Plays ${about}${u.show(s.playsLikeM)}` : capital(`${about}${farWords(s.distanceM, u)}`),
    aimSaid(s, u),
    s.notSure && 'Not sure',
  ].filter(Boolean).join('. ')}.`;
}

const KINDS = { chip: 'Chip', pitch: 'Pitch', bump: 'Bump and run', sand: 'Bunker shot', putt: 'Putt from here' } as const;
/** "Sand wedge. Chip. Land it about 3 metres onto the green." All of it is estimated, so it says "about". */
export function shortSaid(s: Pick<ShortShot, 'clubName' | 'kind' | 'carryM' | 'ontoM' | 'sideM'>, u: Units): string {
  const say = (m: number) => farWords(Math.abs(m), u);
  const on = s.ontoM === null ? null : u.show(s.ontoM);
  const land = on === null ? `about ${say(s.carryM)} away` : on === 0 ? 'on the edge of the green' : `about ${say(s.ontoM!)} ${on > 0 ? 'onto' : 'short of'} the green`;
  const side = u.show(Math.abs(s.sideM)) >= 1 ? `, ${say(s.sideM)} ${s.sideM < 0 ? 'left' : 'right'}` : '';
  return `${[clubWords(s.clubName), KINDS[s.kind], s.kind !== 'putt' && `Land it ${land}${side}`].filter(Boolean).join('. ')}.`;
}

/** What could be said now. */
export interface Spoken {
  words: string;
  /** Changes when the answer does, and not with every step or a new forecast. */
  answer: string;
  distanceM: number;
  /** The last word on it: nothing is still being worked out. */
  settled: boolean;
}
/** The last thing said, and for which shot. */
export interface Told extends Pick<Spoken, 'answer' | 'distanceM'> {
  shot: string;
}
/** A distance that differs by less than this is the same answer. A GPS wanders by this much. */
const SAME_M = 10;
export const isNews = (was: Told | null, now: Told, accuracyM = 0): boolean =>
  !was || was.shot !== now.shot || was.answer !== now.answer || Math.abs(was.distanceM - now.distanceM) > Math.max(SAME_M, accuracyM);

/** Where they were at each reading. */
export interface Step {
  at: LngLat;
  time: number;
  still: boolean;
}
const [REST_MS, LOOK_MS, STEP_M] = [4000, 6000, 1.2];
/**
 * Whether they have stopped. The GPS says "still" of someone who has just taken the phone out until it has seen them move, so it
 * takes a few seconds in one place as well.
 */
export function hasStopped(steps: Step[]): boolean {
  const last = steps.at(-1);
  if (!last?.still) return false;
  const rest = steps.slice(steps.findLastIndex((s) => !s.still) + 1);
  if (last.time - rest[0]!.time < REST_MS) return false;
  // The first of these is the last one from before the time looked at, or a slow GPS would have nothing to compare.
  const near = rest.slice(Math.max(0, rest.findLastIndex((s) => s.time <= last.time - LOOK_MS)));
  return near.every((s) => distanceM(s.at, last.at) < STEP_M);
}
