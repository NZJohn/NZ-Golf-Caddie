/** Turning a few choices into a round. Pure. */
import type { Course, Gender, Scorecard, TeeColour } from '../course/mine.ts';
import { cardName, cardShapes, mapHole, mapTees, newCard, type CardShape } from '../course/scorecard.ts';
import { keyOf } from './holes.ts';
import type { Format, Player, Round, RoundHole } from './types.ts';

/** A run of holes to play. */
export interface Run {
  /** Unique within a course. */
  id: string;
  /** What a card for it covers: a front nine is played off an 18-hole card. */
  card: CardShape;
  name: string;
  /** For a button. */
  short: string;
  /** As printed. A nine played twice is 1 to 18. */
  numbers: number[];
}

/** What can be played here, likeliest first. */
export function runs(course: Course): Run[] {
  const out = cardShapes(course).flatMap((card): Run[] => {
    const make = (part: string, name: string, short: string, numbers: number[]): Run => ({ id: `${card.loopId}/${part}`, card, name, short, numbers });
    const { numbers } = card;
    const all = make(String(numbers.length), card.name, card.short, numbers);
    if (numbers.length !== 18 || isTwice(course, card)) return [all];
    return [all, make('front', 'Front nine', 'Front 9', numbers.slice(0, 9)), make('back', 'Back nine', 'Back 9', numbers.slice(9))];
  });
  const seen = new Set<string>();
  return out.filter((r) => {
    const same = r.numbers.join();
    // Where holes are missing from the map, the first nine can turn up both as a front nine and as a card of nine.
    if (r.card.loopId === 'all' && seen.has(same)) return false;
    seen.add(same);
    return true;
  });
}
const blank = (numbers: number[]): Scorecard['holes'] => numbers.map((number) => ({ number, par: null, strokeIndex: null, lengthM: null }));
/** Hole 10 on this card is hole 1 again. */
const isTwice = (course: Course, card: CardShape): boolean => {
  const at = (n: number) => mapHole(course, { loopId: card.loopId, holes: blank(card.numbers) }, n);
  return card.numbers.length === 18 && at(10) !== null && at(10) === at(1);
};

/** In the order they are played. A hole that isn't on the map is left out, since there is nothing to follow there. */
export function holesOf(course: Course, run: Run, start: number): RoundHole[] {
  const from = Math.max(0, run.numbers.indexOf(start));
  const card = { loopId: run.card.loopId, holes: blank(run.card.numbers) };
  return [...run.numbers.slice(from), ...run.numbers.slice(0, from)].flatMap((number): RoundHole[] => {
    const hole = mapHole(course, card, number);
    const lap = hole && hole.number !== null && hole.number !== number ? 2 : 1;
    return hole ? [{ key: keyOf(hole.id, lap), holeId: hole.id, lap, number }] : [];
  });
}

/** Something to take par and stroke index from. */
export interface Tee {
  id: string;
  /** Null to play without. */
  card: Scorecard | null;
  label: string;
  colour: TeeColour | null;
  gender: Gender | null;
  from: 'card' | 'map' | 'none';
}
export const NO_CARD = 'none';
/** What the player calls any tees at all, where the map doesn't name them. */
const ANY = 'Map';

/** The player's own cards first, then what the map knows for each of its tees, then none. */
export function tees(course: Course, run: Run): Tee[] {
  const { loopId, numbers } = run.card;
  const covers = (c: Scorecard): boolean => {
    const has = new Set(c.holes.map((h) => h.number));
    const same = c.loopId === loopId || c.loopId === 'all' || loopId === 'all';
    return same && run.numbers.every((n) => has.has(n) || (c.holes.length === 9 && isTwice(course, run.card) && has.has(n - 9)));
  };
  const mine = course.cards
    .filter(covers)
    .sort((a, b) => a.gender.localeCompare(b.gender) || b.updatedAt - a.updatedAt)
    .map((card): Tee => ({ id: card.id, card, label: cardName(card), colour: card.colour, gender: card.gender, from: 'card' }));
  const named = mapTees(course).flatMap((t) => (t.genders.length ? t.genders : (['men', 'women'] as const)).map((gender) => ({ tee: t.tee, colour: t.colour, gender })));
  const map = (named.length ? named : [{ tee: ANY, colour: null, gender: 'men' as Gender }]).flatMap(({ tee, colour, gender }): Tee[] => {
    if (mine.some((m) => m.card!.tee.toLowerCase() === tee.toLowerCase() && m.gender === gender)) return [];
    const card = newCard(course, { id: `map:${gender}:${tee}`, shape: { loopId, numbers }, tee, colour, gender, unit: 'metres', now: 0 });
    if (!card.holes.some((h) => h.par !== null || h.strokeIndex !== null)) return [];
    return [{ id: card.id, card, label: tee === ANY ? 'Par from the map' : cardName(card), colour, gender: tee === ANY ? null : gender, from: 'map' }];
  });
  map.sort((a, b) => (a.gender ?? '').localeCompare(b.gender ?? ''));
  return [...mine, ...map, { id: NO_CARD, card: null, label: 'No scorecard', colour: null, gender: null, from: 'none' }];
}

/** Which of these a player most likely wants, going by the tees they played last. */
export function usualTee(list: Tee[], last?: { cardId: string | null; tee: string | null; gender: Gender } | null): Tee {
  const like = (t: Tee, tee: string | null) => t.gender === last?.gender && t.card?.tee.toLowerCase() === tee?.toLowerCase();
  return (
    (last?.cardId && list.find((t) => t.id === last.cardId)) ||
    (last?.tee && list.find((t) => like(t, last.tee))) ||
    (last && list.find((t) => t.gender === last.gender)) ||
    list[0]!
  );
}

/** Someone who has played before, as they were set up the last time. */
export interface Known {
  name: string;
  me: boolean;
  gender: Gender;
  handicapIndex: number | null;
  courseHandicap: number | null;
  /** The tees they played last, here if they have played here. */
  cardId: string | null;
  tee: string | null;
  at: number;
}
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Everyone who has played a round on this phone, latest first. */
export function known(rounds: Round[], courseId: string): Known[] {
  const out: Known[] = [];
  for (const r of [...rounds].sort((a, b) => b.startedAt - a.startedAt)) {
    for (const p of r.players) {
      const tee = r.cards.find((c) => c.id === p.cardId)?.tee ?? null;
      const old = out.find((k) => (p.me && k.me) || (!p.me && !k.me && sameName(k.name, p.name)));
      if (!old) out.push({ name: p.name, me: p.me, gender: p.gender, handicapIndex: p.handicapIndex, courseHandicap: p.courseHandicap, cardId: r.courseId === courseId ? p.cardId : null, tee, at: r.startedAt });
      else if (old.cardId === null && r.courseId === courseId && p.cardId) Object.assign(old, { cardId: p.cardId, tee });
    }
  }
  return out;
}

export const FORMAT_NAMES: Record<Format, string> = { stroke: 'Stroke play', stableford: 'Stableford', match: 'Match play', skins: 'Skins', ambrose: 'Ambrose' };
/** Why a format won't work out with these players, or null. A warning only: the group can still sort it out. */
export function formatNeeds(format: Format, players: number): string | null {
  if (format === 'match' && players !== 2) return 'Match play is between two players.';
  if (format === 'skins' && players < 2) return 'Skins needs two or more players.';
  return null;
}

export interface Plan {
  course: Course;
  run: Run;
  /** The number of the first hole. */
  start: number;
  format: Format;
  net: boolean;
  /** `cardId` is the id of one of `tees`. */
  players: Player[];
  bagId: string | null;
  competition: boolean;
  practice: boolean;
}
export function makeRound(p: Plan, id: string, now: number): Round {
  const list = tees(p.course, p.run);
  const picked = new Map(p.players.map((x) => [x.id, list.find((t) => t.id === x.cardId)?.card ?? null]));
  const cards = [...new Set(picked.values())].filter((c) => c !== null);
  return {
    id,
    courseId: p.course.id,
    courseName: p.course.pack.name,
    holes: holesOf(p.course, p.run, p.start),
    players: p.players.map((x) => ({ ...x, name: x.name.trim(), cardId: picked.get(x.id)?.id ?? null })),
    cards,
    format: p.format,
    net: p.net,
    bagId: p.bagId,
    competition: p.competition && !p.practice,
    practice: p.practice,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
  };
}
