/** What a scorecard says about each hole, what the map says where the card is silent, and what looks wrong. */
import type { Course, Gender, Scorecard, ScorecardHole, TeeColour } from './mine.ts';
import type { Hole, Source } from './types.ts';

/** A par or stroke index for each group of players, where they differ. */
export interface Variant {
  gender: Gender | null;
  tee: string | null;
  /** "Men", "White" or "Men, white". */
  label: string;
  value: number;
}
export interface Fact {
  /** Null when nobody has said, and also when it depends on who is playing: see `varies`. */
  value: number | null;
  /** 'user' from a scorecard, 'osm' from the map, 'derived' for a length measured on the map. */
  source: Source;
  /** Two or more, when there is no one answer. Show these, or ask for a card, rather than pick one. */
  varies?: Variant[];
}
export interface HoleInfo {
  par: Fact;
  strokeIndex: Fact;
  /** The card's length, or else the hole's line on the map, which has the source 'derived'. */
  lengthM: Fact;
}

const NONE: Fact = { value: null, source: 'none' };
export const GENDER_NAMES: Record<Gender, string> = { men: 'Men', women: 'Women' };
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** "White, men" */
export const cardName = (c: Pick<Scorecard, 'tee' | 'gender'>): string => `${c.tee}, ${c.gender}`;

type MapField = 'par' | 'strokeIndex';
type AnyField = MapField | 'strokeIndex9';

const splitKey = (key: string): { gender: Gender | null; tee: string } => {
  const [first = '', ...rest] = key.toLowerCase().split(':');
  return (first === 'men' || first === 'women') && rest.length ? { gender: first, tee: rest.join(':') } : { gender: null, tee: key.toLowerCase() };
};

/** Everything the map says about one value of a hole, by tee. */
function tagged(hole: Hole, field: AnyField): Variant[] {
  const keys = Object.keys(hole.byTee).map(splitKey);
  return Object.entries(hole.byTee).flatMap(([key, v]) => {
    const value = v[field];
    if (value === undefined) return [];
    const k = splitKey(key);
    let { gender } = k;
    if (!gender) {
      // "blue" beside "men:blue" and no "women:blue" is the men's blue.
      const same = new Set(keys.flatMap((o) => (o.tee === k.tee && o.gender ? [o.gender] : [])));
      if (same.size === 1) gender = [...same][0]!;
    }
    return [{ gender, tee: k.tee, label: gender ? `${GENDER_NAMES[gender]}, ${k.tee}` : capital(k.tee), value }];
  });
}

/** One answer if they agree, one for each of men and women if that settles it, or else one for each tee. */
function settle(list: Variant[], source: Source): Fact {
  const values = new Set(list.map((v) => v.value));
  if (values.size === 0) return NONE;
  if (values.size === 1) return { value: list[0]!.value, source };
  const byGender = (['men', 'women'] as const).map((g) => ({ g, values: new Set(list.filter((v) => v.gender === g).map((v) => v.value)) }));
  if (list.every((v) => v.gender) && byGender.every((x) => x.values.size === 1)) {
    return { value: null, source, varies: byGender.map(({ g, values: v }) => ({ gender: g, tee: null, label: GENDER_NAMES[g], value: [...v][0]! })) };
  }
  return { value: null, source, varies: list };
}

interface Player {
  gender: Gender;
  tee: string;
  colour: TeeColour | null;
}
/** What the map says for one set of tees. Never another tee's stroke index, or the other gender's par. */
function mapValue(hole: Hole, field: MapField, who: Player | null, nine: boolean): Fact {
  const plain = hole[field];
  if (plain.value !== null) return { value: plain.value, source: plain.source };
  let list = tagged(hole, field);
  // A round of nine has its own index on some courses. It means nothing in a round of 18.
  if (field === 'strokeIndex' && nine) {
    const short = tagged(hole, 'strokeIndex9');
    if (short.length) list = short;
  }
  if (!who) return settle(list, 'osm');
  const names = [who.tee.trim().toLowerCase(), who.colour];
  const mine = list.filter((v) => v.gender === who.gender || v.gender === null);
  const tee = mine.filter((v) => names.includes(v.tee));
  if (tee.length) return settle(tee.some((v) => v.gender) ? tee.filter((v) => v.gender) : tee, 'osm');
  // Par is nearly always the same from every tee, so it holds if all of them agree. A stroke index isn't.
  const same = settle(mine, 'osm');
  return field === 'par' && same.value !== null ? same : NONE;
}

const isNine = (course: Course, hole: Hole): boolean => {
  const loop = course.pack.loops.find((l) => l.holeIds.includes(hole.id));
  return loop ? loop.holeIds.length <= 9 : course.pack.holes.length <= 9;
};

/** The holes a card's numbers can mean. */
function cardLoop(course: Course, card: Pick<Scorecard, 'loopId'>): Hole[] {
  const loop = course.pack.loops.find((l) => l.id === card.loopId);
  const all = course.pack.holes;
  return loop ? loop.holeIds.flatMap((id) => all.find((h) => h.id === id) ?? []) : all;
}

/** The hole on the map for a line of a card. Null when it isn't mapped, or when two holes have that number. */
export function mapHole(course: Course, card: Pick<Scorecard, 'loopId' | 'holes'>, number: number): Hole | null {
  const holes = cardLoop(course, card);
  const find = (n: number): Hole | null => {
    const found = holes.filter((h) => h.number === n);
    return found.length === 1 ? found[0]! : null;
  };
  // Nine holes played twice are 1 to 18 on the card.
  return find(number) ?? (card.holes.length === 18 && holes.length <= 9 && number > 9 ? find(number - 9) : null);
}

/** A hole's line on a card. A nine played twice has two, and `lap` 2 is the second. */
export function cardHole(course: Course, card: Scorecard, holeId: string, lap: 1 | 2 = 1): ScorecardHole | null {
  const lines = card.holes.filter((h) => mapHole(course, card, h.number)?.id === holeId);
  return lines[lap - 1] ?? null;
}

const fromCard = (h: ScorecardHole, field: MapField | 'lengthM'): Fact | null =>
  h[field] === null ? null : { value: h[field], source: field !== 'lengthM' && h.fromMap?.includes(field) ? 'osm' : 'user' };

/**
 * Par, stroke index and length to show for a hole, and where each came from. With no card chosen,
 * the player's own cards are asked first and then the map. If they don't agree, `value` is null
 * and `varies` says who gets what.
 */
export function holeInfo(course: Course, holeId: string, card?: Scorecard | null, lap: 1 | 2 = 1): HoleInfo {
  const hole = course.pack.holes.find((h) => h.id === holeId);
  if (!hole) return { par: NONE, strokeIndex: NONE, lengthM: NONE };
  const measured: Fact = hole.lineLengthM > 0 ? { value: hole.lineLengthM, source: 'derived' } : NONE;
  const nine = isNine(course, hole);
  if (card) {
    const line = cardHole(course, card, holeId, lap);
    const get = (f: MapField): Fact => (line && fromCard(line, f)) ?? mapValue(hole, f, card, card.holes.length <= 9);
    return { par: get('par'), strokeIndex: get('strokeIndex'), lengthM: (line && fromCard(line, 'lengthM')) ?? measured };
  }
  const lines = course.cards.flatMap((c) => {
    const line = cardHole(course, c, holeId, lap);
    return line ? [{ c, line }] : [];
  });
  const get = (f: MapField): Fact => {
    const said = lines.flatMap(({ c, line }) => {
      const v = fromCard(line, f);
      return v?.source === 'user' ? [{ gender: c.gender, tee: c.tee, label: cardName(c), value: v.value! }] : [];
    });
    return said.length ? settle(said, 'user') : mapValue(hole, f, null, nine);
  };
  const lengths = lines.length === 1 ? fromCard(lines[0]!.line, 'lengthM') : null;
  return { par: get('par'), strokeIndex: get('strokeIndex'), lengthM: lengths ?? measured };
}
/** "4", "4 or 5", or nothing. */
export const sayFact = (f: Fact): string => (f.varies ? [...new Set(f.varies.map((v) => v.value))].sort((a, b) => a - b).join(' or ') : f.value === null ? '' : String(f.value));
