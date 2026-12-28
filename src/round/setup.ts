/** Turning a few choices into a round. Pure. */
import type { Course, Gender, Scorecard, TeeColour } from '../course/mine.ts';
import { cardName, cardShapes, mapTees, newCard, type CardShape } from '../course/scorecard.ts';
import { holeSets, isMapped, startingAt, type HoleSet } from './holes.ts';
import type { Format, Player, Round, RoundHole } from './types.ts';

/** Something that can be played here, and the shape of card that goes with it. */
export interface Run extends HoleSet {
  /** A front nine is played off an 18-hole card, so its stroke indexes keep their meaning. */
  card: CardShape;
  /** For a button. */
  short: string;
}
/** What can be played here, likeliest first. */
export function runs(course: Course): Run[] {
  const shapes = cardShapes(course);
  // With no holes on the map it may well be a course of nine, which has no front or back.
  const outline = !course.pack.holes.length;
  return holeSets(course).flatMap((set): Run[] => {
    const part = set.id.endsWith('/front') ? 'Front 9' : set.id.endsWith('/back') ? 'Back 9' : null;
    if (outline && part === 'Back 9') return [];
    if (outline && part) return [{ ...set, name: '9 holes', card: shapes.find((s) => s.numbers.length === 9)!, short: '9' }];
    const card = shapes.find((s) => s.id === set.id.replace(/\/(front|back)$/, ''));
    return card ? [{ ...set, card, short: part ?? card.short }] : [];
  });
}
/** "Hole 10". A nine numbered 1 to 9 both times needs more. */
export const sayHole = (h: RoundHole): string => `Hole ${h.number}${h.lap === 2 && h.number <= 9 ? ', second time' : ''}`;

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
    return same && run.holes.every((h) => has.has(h.number) || (h.lap === 2 && c.holes.length === 9 && has.has(h.number - 9)));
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
    // Most men play off the white ones. It is only where the choice starts.
    list.find((t) => t.from === 'card') ||
    list.find((t) => t.colour === 'white' && t.gender === 'men') ||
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
      const courseHandicap = r.format === 'ambrose' ? null : p.courseHandicap; // the team's, not their own
      const old = out.find((k) => (p.me && k.me) || (!p.me && !k.me && sameName(k.name, p.name)));
      if (!old) out.push({ name: p.name, me: p.me, gender: p.gender, handicapIndex: p.handicapIndex, courseHandicap, cardId: r.courseId === courseId ? p.cardId : null, tee, at: r.startedAt });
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
  /** The key of the first hole. */
  start: string;
  format: Format;
  net: boolean;
  /** `cardId` is the id of one of `tees`. */
  players: Player[];
  bagId: string | null;
  competition: boolean;
  practice: boolean;
}
/** The players as a round keeps them, with the cards they play from. */
export function dealt(list: Tee[], players: Player[]): Pick<Round, 'players' | 'cards'> {
  const picked = new Map(players.map((x) => [x.id, list.find((t) => t.id === x.cardId)?.card ?? null]));
  return {
    players: players.map((x) => ({ ...x, name: x.name.trim(), cardId: picked.get(x.id)?.id ?? null })),
    cards: [...new Set(picked.values())].filter((c) => c !== null),
  };
}
export function makeRound(p: Plan, id: string, now: number): Round {
  return {
    id,
    courseId: p.course.id,
    courseName: p.course.pack.name,
    // There is nowhere to hit a practice ball on a hole that isn't on the map.
    holes: startingAt(p.practice ? p.run.holes.filter(isMapped) : p.run.holes, p.start),
    ...dealt(tees(p.course, p.run), p.players),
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
