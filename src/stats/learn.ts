/**
 * What the player's own shots say about each club: how far it really goes, how much it scatters, which way it misses.
 * Pure. Nothing here changes the bag: the player is asked first.
 */
import { estimateSpread } from '../bag/estimate.ts';
import type { Bag, Club } from '../bag/model.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import { effectOf, type LieChanges } from '../caddie/lies.ts';
import { goodShare, MISS_SHIFT, patternOf } from '../caddie/spread.ts';
import { FIRMNESS, type Firmness } from '../flight/roll.ts';
import type { RangeSession, RangeShot } from '../range/types.ts';
import type { Lie } from '../round/types.ts';
import { level, levelRange, swung, WIND_SHARE, type Levelled, type Swung } from './level.ts';
import { against, between, middleOf, type Middle, type Seen } from './middle.ts';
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
  /** Of those left out, ones that may well have reached the green. With no putts on the card and no mark after them, nobody can tell. */
  unknown: number;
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
  /**
   * How they finished against the target. `left` and `right` are out of `sides`, and one within 2 m of the line is neither. `green` finished on the green, nobody marked where.
   * `short` and `long` are out of `reachable`, targets about as far off as the club goes.
   */
  tally: { left: number; right: number; sides: number; green: number; short: number; long: number; reachable: number };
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
/*
 * Needed before a change is suggested. Tried on hundreds of made-up seasons, looked at after every other round: a bag that is right
 * is left alone, and what is suggested is mostly within 3 m of the truth. See tests/learn.test.ts.
 */
/** A change worth making, */
const [MATTERS_M, MATTERS] = [4, 0.03];
/** good shots, from different days, since a day's wind is wrong for all of its shots, */
const [ENOUGH, DAYS] = [15, 5];
/** a middle known this well, in metres, as a share of the carry or of the change, */
const [KNOWN_TO_M, KNOWN_TO, KNOWN_TO_CHANGE] = [2.2, 0.0135, 0.15];
/** and shots that speak this strongly against the number in the bag: see `against`. About one time in two thousand by chance. */
const CERTAIN = 3.5;
/** What no number of shots gets rid of, as a share of the carry: how soft or firm the ground was, and the flight worked back. */
const NEVER_SURE = 0.01;
/** Less than this against the bag's number and there is no saying whether there is a change at all. */
const HINT = 1.5;
/** More shots than this to go and it isn't worth a word. */
const TOO_MANY = 60;
/** Shots across the whole bag that what the handicap says counts for, against how this player scatters in general. */
const KNOWN_OVERALL = 10;
/** And for how far a club's own sideways scatter and middle are from the player's usual. */
const [KNOWN_SIDE, KNOWN_WAY] = [6, 8];
/** Fewer than this and there is no scatter of its own to show. */
export const FEW = 6;

/** A flag this much further than the carry can still be reached. */
const IN_REACH = 1.2;
/** With more than this share of them unknown, the ones that are known are mostly the ones that missed, and a club looks short that isn't. */
const TOO_FEW_KNOWN = 0.12;

interface One extends Levelled {
  at: number;
  day: string;
  lie: Lie | null;
  range: boolean;
  /**
   * Of the target, as a share of the distance, and how unsure that is. Null with no target. Infinity for a ball that was lost. With `to`,
   * it was somewhere from `share` to there, on the green.
   */
  wide: { share: number; to?: number; unsure: number; m: number | null } | null;
  /** The target, as if on level ground, and how far past it the ball finished. Null for somewhere on the green. */
  target: { carryM: number; longM: number | null } | null;
  /** Nothing but the ground stopped it, so it says how far this club goes from that lie. */
  clear: boolean;
  /** And the lie is one that the club's usual distance can be told from. */
  counts: boolean;
  /** What it was worked out from. Null for a ball at the range. */
  fact: ShotFact | null;
}
interface Group {
  club: Club;
  size: SwingSize;
  swing: Swung;
  all: One[];
  leftOut: number;
  unknown: number;
}

export function learn(bag: Bag, clubs: Club[], rounds: RoundFacts[], range: RangeSession[], more: LearnMore = {}): Learned {
  const groups = gather(bag, clubs, rounds, range, more);
  const usual = (g: Group) => usualFor(g, bag);
  // How this player scatters over the whole bag, against what the handicap says, helps with the clubs that have few shots.
  const own = { depth: 1, side: 1 };
  const first = groups.filter((g) => g.size === 'full').map((g) => ({ g, middle: fit(g.all.filter((x) => !x.range), usual(g)), sides: sidesOf(g.all, usual(g).side) }));
  own.depth = overall(first.map(({ g, middle }) => (middle ? [middle.good.filter(Boolean).length, middle.scatterM / usual(g).scatterM] : [0, 1])));
  own.side = overall(first.map(({ g, sides }) => [sides.shots, sides.side / usual(g).side]));

  const out: Learned = { bagId: bag.id, records: [], suggestions: [], spreads: [] };
  for (const g of groups) {
    const u = usual(g);
    const guess = { ...u, scatterM: u.scatterM * own.depth, side: u.side * own.side };
    const known = keep(g, guess);
    const middle = fit(known, guess);
    if (!middle) continue;
    const sides = sidesOf(g.all, guess.side);
    // On a mat with one ball after another they scatter less than on a course, so only the course says how they scatter there.
    const course = known.filter((x) => !x.range);
    const played = course.length < known.length ? fit(course, guess) : middle;
    const from = g.club.miss === 'short' || g.club.miss === 'long' ? (g.club.miss === 'long' ? 1 : -1) * MISS_SHIFT * middle.scatterM : 0;
    // After a no, or a distance they put in themselves, only the shots since count for a change, and they have to say it by themselves.
    const [no, set] = [more.no?.[swingKey(g.club.id, g.size)], g.club.setAt?.[g.size]];
    const changeFrom = (list: One[], m: Middle | null) => suggest(g, list, m, from, guess);
    const since = (at: number) => ((newer) => changeFrom(newer, fit(newer, guess)))(known.filter((x) => x.at > at));
    const change = no === undefined && set === undefined ? changeFrom(known, middle) : since(Math.max(no ?? 0, set ?? 0));
    const could = change !== null && typeof change === 'object' ? explained(g, known.filter((x) => x.at > Math.max(no ?? -1, set ?? -1)), change, from, guess, more) : null;
    if (change !== null && typeof change === 'object' && could === null) out.suggestions.push(change);
    const hint = no === undefined || set !== undefined ? change : changeFrom(known, middle);
    const record = recordOf(g, known, middle, sides, null, typeof hint === 'number' ? hint : null);
    out.records.push(could === null ? record : { ...record, unsureM: Math.max(record.unsureM, could) });
    for (const lie of new Set(g.all.map((x) => x.lie))) {
      const from = g.all.filter((x) => x.lie === lie && x.clear && !x.range);
      if (lie === null || !from.length) continue;
      const wild = effectOf(lie, more.lies).spread;
      const here = fit(from.map((x) => ({ ...x, carryM: x.fromLieM, ...(x.span && { span: [x.span[0] * (x.fromLieM / x.carryM), x.span[1] * (x.fromLieM / x.carryM)] as [number, number] }) })), { ...guess, scatterM: middle.scatterM * wild }, 1);
      if (here) out.records.push(recordOf({ ...g, leftOut: 0, unknown: 0 }, from, here, sidesOf(g.all.filter((x) => x.lie === lie), sides.side * wild), lie, null));
    }
    if (g.size === 'full' && played) out.spreads.push(spreadOf(g, played, sides));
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
      if (swing) groups.set(key, (g = { club, size, swing, all: [], leftOut: 0, unknown: 0 }));
    }
    return g ?? null;
  };
  const full = (g: Group) => g.all.length >= NEWEST;
  // In an Ambrose the next shot is from the best ball of the team, so nothing says how far one's own went.
  for (const r of rounds.filter((x) => x.format !== 'ambrose').sort((a, b) => b.startedAt - a.startedAt))
    for (const h of [...r.holes].reverse())
      h.shots.map((s, i) => [s, h.shots[i - 1]] as const).reverse().forEach(([s, before]) => {
        // A chip isn't a swing of any size, and a bunker shot by the green or one from under trees isn't a usual one. With a
        // stroke nobody marked, the one that ended on the green is most likely two.
        const two = (h.unmarked ?? 0) > 0 && (s.after === 'green' || s.after === 'holed');
        if (!s.clubId || !s.size || two || s.part === 'putting' || (s.part === 'short' && s.size === 'full') || s.lie === 'green' || s.lie === 'greensideBunker' || s.lie === 'trees') return;
        const g = of(s.clubId, s.size, s.lengthM ?? s.target?.distanceM ?? 0);
        if (!g || full(g)) return;
        // From beside trees it may have been held back, or have hit one.
        const one = shotOf(s, r, g, more, !!before?.byTrees);
        if (one) return void g.all.push(one);
        g.leftOut++;
        if (s.lengthM === null && s.after === null && s.leftM !== null && s.leftM < IN_REACH * g.swing.carryM) g.unknown++;
      });
  for (const session of [...range].sort((a, b) => b.startedAt - a.startedAt)) {
    const hits = new Map<string, RangeShot[]>();
    for (const x of session.shots) hits.set(swingKey(x.clubId, x.size), [...(hits.get(swingKey(x.clubId, x.size)) ?? []), x]);
    for (const some of hits.values()) {
      const g = of(some[0]!.clubId, some[0]!.size, some[0]!.carryM);
      if (!g) continue;
      const sound = some.filter((x) => !x.mishit);
      g.leftOut += some.length - sound.length;
      for (const x of sound.reverse()) {
        if (g.all.filter((y) => y.range).length >= NEWEST) break;
        const got = levelRange(x, session, g.swing, sound.length);
        if (got) g.all.push({ ...got, at: x.at, day: session.id, lie: null, range: true, wide: null, target: null, clear: true, counts: true, fact: null });
        else g.leftOut++;
      }
    }
  }
  return [...groups.values()];
}

function shotOf(s: ShotFact, r: RoundFacts, g: Group, more: LearnMore, fromTrees: boolean): One | null {
  const base = { at: s.at, day: r.id, lie: s.lie, range: false, fact: s };
  // Nobody knows where it went, only that it went a long way from where it was meant to.
  if (s.after === 'lost' || s.after === 'outOfBounds') return { ...base, carryM: 0, fromLieM: 0, unsureM: 0, wide: { share: Infinity, unsure: 0, m: 0 }, target: null, clear: false, counts: false };
  if (s.penalties || s.after === 'water' || (s.unsureM ?? 0) > TOO_UNSURE_M) return null;
  const got = level(s, g.swing, more);
  if (!got) return null;
  if (got.span) {
    const far = (s.green!.frontM + s.green!.backM) / 2;
    const wide = { share: s.green!.leftM / far, to: s.green!.rightM / far, unsure: acrossDoubt(s, 3 / far), m: null };
    return { ...base, ...got, wide, target: { carryM: got.carryM, longM: null }, clear: !fromTrees, counts: !fromTrees && FAIR.has(s.lie) };
  }
  // Trees stop a ball short. It still says which way it went.
  const clear = !fromTrees && s.after !== 'trees' && !(s.byTrees && s.after !== 'green');
  const { target } = s;
  const along = target && target.distanceM + target.longM;
  const wide = target && along! > 0.5 * g.swing.carryM && target.distanceM > 1
    ? { share: target.rightM / along!, unsure: acrossDoubt(s, (s.unsureM ?? 5) / along!), m: target.rightM }
    : null;
  return { ...base, ...got, wide, target: target && { carryM: (target.distanceM * got.carryM) / s.lengthM!, longM: target.longM },
    clear,
    counts: clear && FAIR.has(s.lie),
  };
}

/** How far out the side it finished could be, as a share of the length: the position, and what the wind did that they didn't aim off for. */
const acrossDoubt = (s: ShotFact, position: number): number => Math.hypot(position, 0.35 * WIND_SHARE * Math.abs(s.wind?.acrossKmh ?? 0));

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
const asSeen = (shots: One[], wild = 0): Seen[] =>
  shots.filter((x) => (wild ? x.clear : x.counts)).map((x) => ({ m: x.span?.[0] ?? x.carryM, ...(x.span && { to: x.span[1] }), wild: wild || (x.lie ? effectOf(x.lie).spread : 1), unsureM: x.unsureM }));
const fit = (shots: One[], u: Usual, wild = 0): Middle | null => middleOf(asSeen(shots, wild), u);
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
    let [top, under, sure, gap] = [0, 0, 0, KNOWN_SIDE * usual * usual];
    for (const s of found) {
      const own = (side * s.wild) ** 2;
      const v = own + s.unsure ** 2;
      const { mean, vary } = between(right, Math.sqrt(v), s.share, s.to);
      const z = (mean - right) / Math.sqrt(v);
      const w = Math.min(1, CLIP / Math.abs(z || 1)) / v;
      top += w * mean;
      under += w;
      sure += w * (1 - vary / v);
      gap += ((own / v) ** 2 * (Math.min(z * z, CLIP * CLIP) * v + vary) + own * (1 - own / v)) / s.wild ** 2;
    }
    gap += (seen.length - found.length) * LOST2 * side * side;
    if (under) right = top / under;
    known = sure;
    side = Math.sqrt(gap / (seen.length + KNOWN_SIDE));
  }
  return { shots: seen.length, right, unsure: known ? 1 / Math.sqrt(known) : Infinity, side };
}

function spreadOf({ club }: Group, m: Middle, s: Sides): LearnedSpread {
  const usual = patternOf({ club: { ...club, scatter: undefined }, size: 'full', carryM: 1, handicap: null, lieSpread: 1, accuracyM: null });
  const shots = m.good.filter(Boolean).length;
  // The usual miss they told us about counts until their shots say otherwise.
  const told = usual.pull[1] * MISS_SHIFT * s.side;
  return { clubId: club.id, depth: m.scatterM / m.m / goodShare(m.bad), side: s.side, bad: m.bad, right: (s.shots * s.right + KNOWN_WAY * told) / (s.shots + KNOWN_WAY), shots };
}

/** The change to suggest, or how many more good shots it would take, when it looks as if there might be one. */
function suggest(g: Group, known: One[], m: Middle | null, shift: number, usual: Usual): Suggestion | number | null {
  if (!m) return null;
  const [fromM, toM] = [g.swing.carryM, m.m - shift];
  const change = Math.abs(toM - fromM);
  if (change < Math.max(MATTERS_M, MATTERS * fromM)) return null;
  const good = known.filter((_, i) => m.good[i]);
  if (g.unknown > TOO_FEW_KNOWN * (good.length + g.unknown)) return null;
  const days = new Set(good.map((x) => x.day)).size;
  const least = NEVER_SURE * toM;
  const sure = against(asSeen(known), usual, m, m.m - Math.sign(toM - fromM) * (change - least));
  const knownTo = Math.max(KNOWN_TO_M, KNOWN_TO * toM, KNOWN_TO_CHANGE * change);
  if (good.length >= ENOUGH && days >= DAYS && m.unsureM <= knownTo && sure > CERTAIN)
    return { clubId: g.club.id, size: g.size, fromM, toM, shots: good.length, unsureM: Math.hypot(m.unsureM, least) };
  if (sure < HINT) return null;
  // Twice as sure takes four times the shots.
  const times = Math.max((CERTAIN / sure) ** 2, (m.unsureM / knownTo) ** 2, ENOUGH / good.length, DAYS / days);
  const more = Math.max(1, Math.ceil(good.length * (times - 1)));
  return more > TOO_MANY ? null : more;
}

/**
 * What could be wrong the same way for every one of someone's shots, so that no number of them would show it: a home course with half
 * the forecast's wind, or half as much again, one with no forecast or no survey, and ground that was soft or firm all season. Estimates.
 */
interface Doubt {
  wind?: number;
  /** Along the shot, km/h, where there was no forecast. */
  noWind?: number;
  /** Metres up to where it finished, where nobody knows the height. */
  noClimb?: number;
  ground?: Firmness;
}
const DOUBTS: Doubt[] = [{ wind: 0.5 }, { wind: 1.5 }, { noWind: 15 }, { noWind: -15 }, { noClimb: 6 }, { noClimb: -6 }, { ground: 'soft' }, { ground: 'firm' }];
function doubted(s: ShotFact, d: Doubt): ShotFact {
  const { wind: w, green } = s;
  if (d.wind && w) return { ...s, wind: { ...w, helpKmh: w.helpKmh * d.wind, acrossKmh: w.acrossKmh * d.wind } };
  if (d.noWind && !w) return { ...s, wind: { helpKmh: d.noWind, acrossKmh: 0, source: 'forecast' } };
  if (d.noClimb && s.climbM === null) return { ...s, climbM: d.noClimb, ...(green && { green: { ...green, climbM: green.climbM ?? d.noClimb } }) };
  return s;
}
/** How far one of those could move the middle, when it would leave no change worth making the same way. Null when the change stands whichever was so. */
function explained(g: Group, known: One[], { fromM, toM }: Suggestion, shift: number, usual: Usual, more: LearnMore): number | null {
  const way = Math.sign(toM - fromM);
  const by = DOUBTS.map((d) => {
    const swing = d.ground ? { ...g.swing, run: g.swing.run * FIRMNESS[d.ground] } : g.swing;
    const then = known.map((x): One => {
      const s = x.fact && doubted(x.fact, d);
      return s && (s !== x.fact || d.ground) ? { ...x, ...level(s, swing, more) } : x;
    });
    const m = then.every((x, i) => x === known[i]) ? null : fit(then, usual)?.m;
    return m ? way * (fromM + shift - m) + Math.abs(toM - fromM) : 0;
  });
  const most = Math.max(...by);
  return Math.abs(toM - fromM) - most >= Math.max(MATTERS_M, MATTERS * fromM) ? null : most;
}

// ---- In words ----

const tenth = (m: number): number => Math.round(m * 10) / 10;
/** Within this of the line, metres, is straight, and of the target, neither short nor long. */
const [STRAIGHT_M, THERE_M] = [2, 2];
/** A target the club can reach is within this share of what it does. */
const REACH = 0.05;
function recordOf(g: Group, known: One[], m: Middle, s: Sides, lie: Lie | null, more: number | null): ClubRecord {
  const good = known.filter((_, i) => m.good[i]);
  const from = lie === null ? g.all.filter((x) => !x.range) : known;
  const wides = from.flatMap((x) => (x.wide?.m != null && x.wide.share !== Infinity ? [x.wide.m] : []));
  const ends = from.flatMap((x) => (x.target && Math.abs(x.target.carryM / m.m - 1) < REACH ? [x.target.longM ?? 0] : []));
  const count = (v: number[], ok: (x: number) => boolean) => v.filter(ok).length;
  const tally = { left: count(wides, (x) => x < -STRAIGHT_M), right: count(wides, (x) => x > STRAIGHT_M), sides: wides.length, green: from.filter((x) => x.span).length, short: count(ends, (x) => x < -THERE_M), long: count(ends, (x) => x > THERE_M), reachable: ends.length };
  return {
    clubId: g.club.id, size: g.size, lie, shots: good.length, leftOut: g.leftOut + from.length + (lie === null ? g.all.filter((x) => x.range).length : 0) - good.length, unknown: g.unknown, range: good.filter((x) => x.range).length,
    totalM: m.m * (1 + g.swing.run), carryM: m.m, unsureM: Math.hypot(m.unsureM, NEVER_SURE * m.m),
    depthM: m.scatterM / goodShare(m.bad), sideM: s.side * m.m, rightM: s.shots ? s.right * m.m : 0,
    miss: missWords(tally, s), tally, points: lie === null ? good.flatMap((x) => (x.wide && !x.span ? [[tenth(x.carryM - m.m), tenth(x.wide.share * m.m)] as [number, number]] : [])) : [], more,
  };
}
/** More than chance would do about one time in a thousand, because it is asked of every club. */
const PATTERN = 3.2;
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
