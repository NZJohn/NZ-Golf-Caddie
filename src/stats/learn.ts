/**
 * What the player's own shots say about each club: how far it really goes, how much it scatters, which way it misses.
 * Pure. Nothing here changes the bag: the player is asked first.
 */
import { estimateSpread } from '../bag/estimate.ts';
import type { Bag, Club } from '../bag/model.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import { effectOf, type LieChanges } from '../caddie/lies.ts';
import { goodShare, MISS_SHIFT, patternOf } from '../caddie/spread.ts';
import type { RangeSession } from '../range/types.ts';
import type { Lie } from '../round/types.ts';
import { level, levelRange, swung, WIND_SHARE, type Levelled, type Swung } from './level.ts';
import { middleOf, type Middle, type Seen } from './middle.ts';
import type { RoundFacts, ShotFact } from './types.ts';

/** One full story of a club, for one lie or for all of them. Distances are as if on level ground on a still day, in the air the bag was measured in. */
export interface ClubRecord {
  clubId: string;
  size: SwingSize;
  /** Null for every lie together, as if each had been hit from a good one. For one lie, it is what the club does from there. */
  lie: Lie | null;
  /** Shots that could be used, and those left out as mishits, part swings or too unsure. */
  shots: number;
  leftOut: number;
  /** How many of `shots` were hit at a range. */
  range: number;
  /** Middle one of the good shots. Total is where the ball stopped, carry is worked back from it. */
  totalM: number;
  carryM: number;
  /** How far out `carryM` could still be, two times in three. */
  unsureM: number;
  /** About two in three finish within this of the middle, long or short, and side to side. */
  depthM: number;
  sideM: number;
  /** Middle of where they finish against the target, right is +. */
  rightM: number;
  /** In words: "Usually short and right". Null when there is no pattern. */
  miss: string | null;
  /** How they finished against the target. A shot within 2 m of the line is neither side, and only targets the club can reach count for short and long. */
  tally: { left: number; right: number; sides: number; short: number; long: number; reachable: number };
  /** The good ones, to draw: metres past the middle of them and to the right of the line. Only for every lie together. */
  points: [longM: number, rightM: number][];
  /** Good shots still needed before a change could be suggested, when it looks as if there might be one. Null when it doesn't. */
  more: number | null;
}

/** "Your 7-iron is averaging 127, not 135." */
export interface Suggestion {
  clubId: string;
  size: SwingSize;
  fromM: number;
  toM: number;
  shots: number;
  /** How far out `toM` could still be. */
  unsureM: number;
}

/** The player's own scatter, for the caddie to use in place of the guess from a handicap. Shares of the carry. */
export interface LearnedSpread {
  clubId: string;
  /** Two in three within this, as a share of the carry. */
  depth: number;
  side: number;
  /** Middle of the shots to the right (+) or left of the target, as a share of the carry. */
  right: number;
  /** Share of them caught badly, which come up well short. */
  bad: number;
  shots: number;
}

export interface Learned {
  bagId: string;
  records: ClubRecord[];
  suggestions: Suggestion[];
  spreads: LearnedSpread[];
}

export interface LearnMore {
  lies?: LieChanges | undefined;
  windGrowsWithHeight?: boolean;
  /** When the player said no to a change, by `swingKey`. It isn't suggested again until shots from after that say so by themselves. */
  no?: Record<string, number> | undefined;
}
export const swingKey = (clubId: string, size: SwingSize): string => `${clubId} ${size}`;

/** The newest shots with a club are enough to know it by, and a swing changes over the years. */
const NEWEST = 80;
/** Lies that a club's usual distance can be told from, with what they cost allowed for. The others are too rough a guess. */
const FAIR = new Set<Lie | null>(['tee', 'fairway', 'lightRough', 'bare', null]);
/** Hit at something this much nearer than the club goes, it wasn't a full swing. */
const SOFT = 0.85;
/** A position further out than this says too little. */
const TOO_UNSURE_M = 15;
/** Needed for a suggestion: a change worth making, */
const [MATTERS_M, MATTERS] = [4, 0.03];
/** good shots, from different days, since a day's wind is wrong for all of its shots, */
const [ENOUGH, DAYS] = [12, 4];
/** and a change this many times bigger than how far out the middle could be. */
export const CERTAIN = 4;
/** What no number of shots gets rid of, as a share of the carry: how soft or firm the ground was, and the flight worked back. */
const NEVER_SURE = 0.01;
/** Shots across the whole bag that what the handicap says counts for, against how this player scatters in general. */
const KNOWN_OVERALL = 10;
/** And for how far a club's own sideways scatter and middle are from the player's usual. */
const [KNOWN_SIDE, KNOWN_WAY] = [6, 8];
/** Fewer than this and there is no scatter of its own to show. */
export const FEW = 6;

interface One extends Levelled {
  at: number;
  day: string;
  lie: Lie | null;
  range: boolean;
  /** Of the target, as a share of the distance, and how unsure that is. Null with no target. Infinity for a ball that was lost. */
  wide: { share: number; unsure: number; m: number } | null;
  /** The target, as if on level ground, and how far past it the ball finished. */
  target: { carryM: number; longM: number } | null;
  /** Can be used for how far the club goes. */
  counts: boolean;
}
interface Group {
  club: Club;
  size: SwingSize;
  swing: Swung;
  all: One[];
  leftOut: number;
}

export function learn(bag: Bag, clubs: Club[], rounds: RoundFacts[], range: RangeSession[], more: LearnMore = {}): Learned {
  const groups = gather(bag, clubs, rounds, range, more);
  const usual = (g: Group) => usualFor(g, bag);
  // How this player scatters over the whole bag, against what the handicap says, helps with the clubs that have few shots.
  const own = { depth: 1, side: 1 };
  const first = groups.filter((g) => g.size === 'full').map((g) => ({ g, middle: fit(g.all, usual(g)), sides: sidesOf(g.all, usual(g).side) }));
  own.depth = overall(first.map(({ g, middle }) => (middle ? [middle.good.filter((x, i) => x && !g.all[i]!.range).length, middle.scatterM / usual(g).scatterM] : [0, 1])));
  own.side = overall(first.map(({ g, sides }) => [sides.shots, sides.side / usual(g).side]));

  const out: Learned = { bagId: bag.id, records: [], suggestions: [], spreads: [] };
  for (const g of groups) {
    const u = usual(g);
    const guess = { ...u, scatterM: u.scatterM * own.depth, side: u.side * own.side };
    const known = keep(g, guess);
    const middle = fit(known, guess);
    if (!middle) continue;
    const sides = sidesOf(g.all.filter((x) => !x.range), guess.side);
    const from = g.club.miss === 'short' || g.club.miss === 'long' ? (g.club.miss === 'long' ? 1 : -1) * MISS_SHIFT * middle.scatterM : 0;
    const change = suggest(g, known, middle, from);
    const said = more.no?.[swingKey(g.club.id, g.size)];
    const again = said === undefined ? change : change && suggest(g, known.filter((x) => x.at > said), null, from, guess);
    if (change && again && !('more' in change) && !('more' in again)) out.suggestions.push(change);
    out.records.push(recordOf(g, known, middle, sides, null, change && 'more' in change ? change.more : null));
    for (const lie of new Set(g.all.map((x) => x.lie))) {
      const from = g.all.filter((x) => x.lie === lie && !x.range);
      if (lie === null || !from.length) continue;
      const wild = effectOf(lie, more.lies).spread;
      const here = fit(from.map((x) => ({ ...x, carryM: x.fromLieM })), { ...guess, scatterM: middle.scatterM * wild }, 1);
      if (here) out.records.push(recordOf({ ...g, leftOut: 0 }, from, here, sidesOf(from, sides.side * wild), lie, null));
    }
    if (g.size === 'full') out.spreads.push(spreadOf(g, known, middle, sides));
  }
  return out;
}

// ---- Which shots, and what they come to ----

function gather(bag: Bag, clubs: Club[], rounds: RoundFacts[], range: RangeSession[], more: LearnMore): Group[] {
  const groups = new Map<string, Group>();
  const have = new Map(clubs.filter((c) => c.kind !== 'putter').map((c) => [c.id, c]));
  const of = (clubId: string, size: SwingSize, usualM: number): Group | null => {
    const key = swingKey(clubId, size);
    let g = groups.get(key);
    const club = have.get(clubId);
    if (!g && club) {
      const swing = swung(club, size, bag, usualM);
      if (swing) groups.set(key, (g = { club, size, swing, all: [], leftOut: 0 }));
    }
    return g ?? null;
  };
  const full = (g: Group) => g.all.length >= NEWEST;
  for (const r of [...rounds].sort((a, b) => b.startedAt - a.startedAt))
    for (const { s, two } of r.holes.flatMap((h) => h.shots.map((s) => ({ s, two: (h.unmarked ?? 0) > 0 && (s.after === 'green' || s.after === 'holed') }))).reverse()) {
      // A chip isn't a swing of any size, and a bunker shot by the green or one from under trees isn't a usual one. With a
      // stroke nobody marked, the one that ended on the green is most likely two.
      if (!s.clubId || !s.size || two || s.part === 'putting' || (s.part === 'short' && s.size === 'full') || s.lie === 'green' || s.lie === 'greensideBunker' || s.lie === 'trees') continue;
      const g = of(s.clubId, s.size, s.lengthM ?? s.target?.distanceM ?? 0);
      if (!g || full(g)) continue;
      const one = shotOf(s, r, g, more);
      if (one) g.all.push(one);
      else g.leftOut++;
    }
  for (const session of [...range].sort((a, b) => b.startedAt - a.startedAt))
    for (const [clubId, size] of new Set(session.shots.map((s) => `${s.clubId} ${s.size}`)).values().map((k) => k.split(' ') as [string, SwingSize])) {
      const hits = session.shots.filter((s) => s.clubId === clubId && s.size === size);
      const g = of(clubId, size, hits[0]!.carryM);
      if (!g) continue;
      for (const s of hits.reverse()) {
        if (g.all.filter((x) => x.range).length >= NEWEST) break;
        const got = s.mishit ? null : levelRange(s, session, g.swing, hits.length);
        if (got) g.all.push({ ...got, at: s.at, day: session.id, lie: null, range: true, wide: null, target: null, counts: true });
        else g.leftOut++;
      }
    }
  return [...groups.values()];
}

function shotOf(s: ShotFact, r: RoundFacts, g: Group, more: LearnMore): One | null {
  const base = { at: s.at, day: r.id, lie: s.lie, range: false };
  // Nobody knows where it went, only that it went a long way from where it was meant to.
  if (s.after === 'lost' || s.after === 'outOfBounds') return { ...base, carryM: 0, fromLieM: 0, unsureM: 0, wide: { share: Infinity, unsure: 0, m: 0 }, target: null, counts: false };
  if (s.penalties || s.after === 'water' || (s.unsureM ?? 0) > TOO_UNSURE_M) return null;
  const got = level(s, g.swing, more);
  if (!got) return null;
  const { target } = s;
  const along = target && target.distanceM + target.longM;
  const wide = target && along! > 0.5 * g.swing.carryM && target.distanceM > 1
    ? { share: target.rightM / along!, unsure: Math.hypot((s.unsureM ?? 5) / along!, 0.35 * WIND_SHARE * Math.abs(s.wind?.acrossKmh ?? 0)), m: target.rightM }
    : null;
  return { ...base, ...got, wide, target: target && { carryM: (target.distanceM * got.carryM) / s.lengthM!, longM: target.longM },
    // Trees stop a ball short, so it says which way it went and not how far it would have gone.
    counts: FAIR.has(s.lie) && s.after !== 'trees' && !(s.byTrees && s.after !== 'green'),
  };
}

/** The ones a club's distance can be told from: not hit at something near, once it is known about how far the club goes. */
function keep(g: Group, usual: Usual): One[] {
  let known = g.all.filter((x) => x.counts);
  for (let i = 0; i < 2; i++) {
    const m = fit(known, usual)?.m;
    if (!m) break;
    known = g.all.filter((x) => x.counts && (!x.target || x.target.carryM > SOFT * m));
  }
  return known;
}

// ---- Adding them up ----

interface Usual {
  /** Metres that two good shots in three are within, and the share caught badly. */
  scatterM: number;
  bad: number;
  /** Two in three to the side, as a share of the distance. */
  side: number;
}
function usualFor({ club, size, swing }: Group, bag: Bag): Usual {
  const p = patternOf({ club: { ...club, scatter: undefined }, size, carryM: swing.carryM, handicap: bag.handicap, lieSpread: 1, accuracyM: null });
  return { scatterM: p.depthM * goodShare(p.bad), bad: p.bad, side: p.sideM / swing.carryM };
}
function fit(shots: One[], u: Usual, wild = 0): Middle | null {
  return middleOf(shots.filter((x) => x.counts || wild).map((x): Seen => ({ m: x.carryM, wild: wild || (x.lie ? effectOf(x.lie).spread : 1), unsureM: x.unsureM })), u);
}
/** One figure for how this player does against what is usual, over every club. Each comes with some of what is usual in it, which is taken out first. */
function overall(clubs: [shots: number, times: number][]): number {
  const [sum, n] = clubs.reduce(([s, m], [shots, times]) => [s + shots * times * times, m + shots], [0, 0]);
  return Math.sqrt((sum + KNOWN_OVERALL) / (n + KNOWN_OVERALL));
}

interface Sides {
  shots: number;
  /** Shares of the distance: the middle, how unsure that is, and two in three of them within. */
  right: number;
  unsure: number;
  side: number;
}
/** How far wide a ball that was lost is taken to have gone, squared, against two in three. What is usual of the ones past 1.2 times that. */
const LOST2 = 3;
const CLIP = 2.5;
function sidesOf(all: One[], usual: number): Sides {
  const seen = all.flatMap((x) => (x.wide && !x.range ? [{ ...x.wide, wild: x.lie ? effectOf(x.lie).spread : 1 }] : []));
  const found = seen.filter((x) => x.share !== Infinity);
  let [right, side] = [0, usual];
  let known = 0;
  for (let i = 0; i < 25; i++) {
    let [top, under, gap] = [0, 0, KNOWN_SIDE * usual * usual];
    for (const s of found) {
      const own = (side * s.wild) ** 2;
      const v = own + s.unsure ** 2;
      const z = (s.share - right) / Math.sqrt(v);
      const w = Math.min(1, CLIP / Math.abs(z || 1)) / v;
      top += w * s.share;
      under += w;
      gap += ((own / v) ** 2 * Math.min(z * z, CLIP * CLIP) * v + own * (1 - own / v)) / s.wild ** 2;
    }
    gap += (seen.length - found.length) * LOST2 * side * side;
    if (under) right = top / under;
    known = under;
    side = Math.sqrt(gap / (seen.length + KNOWN_SIDE));
  }
  return { shots: seen.length, right, unsure: known ? 1 / Math.sqrt(known) : Infinity, side };
}

function spreadOf({ club }: Group, known: One[], m: Middle, s: Sides): LearnedSpread {
  const usual = patternOf({ club: { ...club, scatter: undefined }, size: 'full', carryM: 1, handicap: null, lieSpread: 1, accuracyM: null });
  const shots = m.good.filter((x, i) => x && !known[i]!.range).length;
  // The usual miss they told us about counts until their shots say otherwise.
  const told = usual.pull[1] * MISS_SHIFT * s.side;
  return { clubId: club.id, depth: m.scatterM / m.m / goodShare(m.bad), side: s.side, bad: m.bad, right: (s.shots * s.right + KNOWN_WAY * told) / (s.shots + KNOWN_WAY), shots };
}

/** The change to suggest, or how many more good shots it would take, when it looks as if there might be one. */
function suggest(g: Group, known: One[], done: Middle | null, shift: number, usual?: Usual): Suggestion | { more: number } | null {
  const m = done ?? (usual ? fit(known, usual) : null);
  if (!m) return null;
  const shots = m.good.filter(Boolean).length;
  const [fromM, toM] = [g.swing.carryM, m.m - shift];
  const change = Math.abs(toM - fromM);
  const unsureM = Math.hypot(m.unsureM, NEVER_SURE * toM);
  if (change < Math.max(MATTERS_M, MATTERS * fromM)) return null;
  const days = new Set(known.filter((_, i) => m.good[i]).map((x) => x.day)).size;
  if (shots >= ENOUGH && days >= DAYS && change > CERTAIN * unsureM) return { clubId: g.club.id, size: g.size, fromM, toM, shots, unsureM };
  const left = (change / CERTAIN) ** 2 - (NEVER_SURE * toM) ** 2;
  const needed = left > 0 ? (shots * m.unsureM ** 2) / left : Infinity;
  return { more: Math.max(1, Math.ceil(Math.max(ENOUGH, needed) - shots)) };
}

// ---- In words ----

/** Within this of the line, metres, is straight, and of the target, neither short nor long. */
const [STRAIGHT_M, THERE_M] = [2, 2];
/** A target the club can reach is within this share of what it does. */
const REACH = 0.12;
function recordOf(g: Group, known: One[], m: Middle, s: Sides, lie: Lie | null, more: number | null): ClubRecord {
  const good = known.filter((_, i) => m.good[i]);
  const from = lie === null ? g.all.filter((x) => !x.range) : known;
  const wides = from.flatMap((x) => (x.wide && x.wide.share !== Infinity ? [x.wide.m] : []));
  const ends = from.flatMap((x) => (x.target && Math.abs(x.target.carryM / m.m - 1) < REACH ? [x.target.longM] : []));
  const count = (v: number[], ok: (x: number) => boolean) => v.filter(ok).length;
  const tally = { left: count(wides, (x) => x < -STRAIGHT_M), right: count(wides, (x) => x > STRAIGHT_M), sides: wides.length, short: count(ends, (x) => x < -THERE_M), long: count(ends, (x) => x > THERE_M), reachable: ends.length };
  return {
    clubId: g.club.id, size: g.size, lie, shots: good.length, leftOut: g.leftOut + from.length + (lie === null ? g.all.filter((x) => x.range).length : 0) - good.length, range: good.filter((x) => x.range).length,
    totalM: m.m * (1 + g.swing.run), carryM: m.m, unsureM: Math.hypot(m.unsureM, NEVER_SURE * m.m),
    depthM: m.scatterM / goodShare(m.bad), sideM: s.side * m.m, rightM: s.shots ? s.right * m.m : 0,
    miss: missWords(tally, s), tally, points: lie === null ? good.flatMap((x) => (x.wide ? [[x.carryM - m.m, x.wide.share * m.m] as [number, number]] : [])) : [], more,
  };
}
/** More than chance would do about one time in a hundred. */
const PATTERN = 2.6;
/** And enough to be worth aiming off for, against the scatter. */
const LEANS = 0.3;
/** Everyone comes up short a little more often than long, because bad strikes only ever lose distance. */
const SHORT = { usual: 0.56, long: 0.42, least: 0.65 };
function missWords(t: ClubRecord['tally'], s: Sides): string | null {
  const often = (k: number, n: number, usual: number) => n >= 8 && k >= SHORT.least * n && k > n * usual + PATTERN * Math.sqrt(n * usual * (1 - usual));
  const long = often(t.short, t.reachable, SHORT.usual) ? 'short' : often(t.long, t.reachable, SHORT.long) ? 'long' : null;
  const wide = s.shots >= 8 && Math.abs(s.right) > PATTERN * s.unsure && Math.abs(s.right) > LEANS * s.side ? (s.right > 0 ? 'right' : 'left') : null;
  const words = [long, wide].filter((x) => x !== null).join(' and ');
  return words ? `Usually ${words}` : null;
}
