/** What a scorecard says about each hole, what the map says where the card is silent, and what looks wrong. */
import { TEE_COLOURS, type Course, type Gender, type Scorecard, type ScorecardHole, type TeeColour } from './mine.ts';
import type { CoursePack, Hole, Loop, Source } from './types.ts';

/** A par or stroke index for each group of players, where they differ. */
export interface Variant {
  gender: Gender | null;
  tee: string | null;
  /** "Men", "White" or "White, men". */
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
  return first === 'men' || first === 'women' ? { gender: first, tee: rest.join(':') } : { gender: null, tee: key.toLowerCase() };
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
    return [{ gender, tee: k.tee, label: !gender ? capital(k.tee) : k.tee ? cardName({ tee: capital(k.tee), gender }) : GENDER_NAMES[gender], value }];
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
  const plain: Fact = hole[field].value === null ? NONE : { value: hole[field].value, source: hole[field].source };
  let list = tagged(hole, field);
  // A round of nine has its own index on some courses. It means nothing in a round of 18.
  if (field === 'strokeIndex' && nine) {
    const short = tagged(hole, 'strokeIndex9');
    if (short.length) list = short;
  }
  if (!who) {
    if (plain.value === null) return settle(list, 'osm');
    return list.every((v) => v.value === plain.value) ? plain : settle([{ gender: null, tee: null, label: 'Other tees', value: plain.value }, ...list], 'osm');
  }
  const names = [who.tee.trim().toLowerCase(), who.colour, ''];
  const mine = list.filter((v) => v.gender === who.gender || v.gender === null);
  const tee = mine.filter((v) => names.includes(v.tee));
  if (tee.length) return settle(tee.some((v) => v.gender) ? tee.filter((v) => v.gender) : tee, 'osm');
  // Par is nearly always the same from every tee, so it holds if all of them agree. A stroke index isn't.
  const same = settle(mine, 'osm');
  return field === 'par' && same.value !== null ? same : plain;
}

interface Runs {
  whole: Loop[];
  /** Part of an 18 is there, but not all of it. */
  broken: boolean;
}
const runs = new WeakMap<CoursePack, Runs>();
/**
 * The loops a card can be for. One hole missing, or without its number, splits an 18 into pieces that
 * mean nothing on a card, and can leave the front nine looking like a course of nine.
 */
function wholeLoops(pack: CoursePack): Runs {
  let out = runs.get(pack);
  if (!out) {
    const number = new Map(pack.holes.map((h) => [h.id, h.number ?? 0]));
    const upTo18 = (l: Loop) => l.holeIds.map((id) => number.get(id)!).filter((n) => n <= 18);
    const whole = pack.loops.filter((l) => l.holeIds.length === 9 || l.holeIds.length === 18);
    const have = new Set(whole.flatMap(upTo18));
    const broken = !whole.some((l) => l.holeIds.length === 18) && pack.loops.some((l) => !whole.includes(l) && upTo18(l).some((n) => !have.has(n)));
    out = { whole: broken ? whole.filter((l) => !upTo18(l).length) : whole, broken };
    runs.set(pack, out);
  }
  return out;
}
const isNine = (course: Course, hole: Hole): boolean => {
  const loop = wholeLoops(course.pack).whole.find((l) => l.holeIds.includes(hole.id));
  return loop?.holeIds.length === 9 || course.pack.holes.length <= 9;
};

/** The holes a card's numbers can mean. By number alone if its loop has come apart since. */
function cardLoop(course: Course, card: Pick<Scorecard, 'loopId'>): Hole[] {
  const loop = wholeLoops(course.pack).whole.find((l) => l.id === card.loopId);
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

/** A run of holes a card can be for. */
export interface CardShape {
  /** Unique within a course. */
  id: string;
  loopId: string;
  name: string;
  /** For a button. */
  short: string;
  numbers: number[];
}
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
/** Likeliest first. A nine can have an 18-hole card, for going round twice. */
export function cardShapes(course: Course): CardShape[] {
  const twice = '18 holes, going round twice';
  const make = (loopId: string, name: string, numbers: number[]): CardShape => ({
    id: `${loopId}/${numbers.length}`, loopId, name, numbers, short: name === twice ? '18, twice round' : String(numbers.length),
  });
  const { holes } = course.pack;
  const { whole, broken } = wholeLoops(course.pack);
  const from = whole.flatMap((l) => {
    const numbers = l.holeIds.map((id, i) => holes.find((h) => h.id === id)?.number ?? i + 1);
    const one = make(l.id, l.name, numbers);
    return numbers.length === 9 && numbers.every((n) => n <= 9) ? [one, make(l.id, whole.length > 1 ? `${l.name}, going round twice` : twice, upTo(18))] : [one];
  });
  if (from.length && !broken) return from;
  // Holes missing from the map are still on the card, so it goes by number alone.
  const nine = make('all', '9 holes', upTo(9));
  const small = holes.length > 0 && holes.length <= 9;
  return small ? [nine, make('all', twice, upTo(18))] : [make('all', '18 holes', upTo(18)), nine, ...from];
}

/** The run of holes a card already typed is for. The map may have been mended, or come apart, since then. */
export function shapeOf(card: Pick<Scorecard, 'loopId' | 'holes'>, shapes: CardShape[]): CardShape | undefined {
  const same = shapes.filter((s) => s.numbers.length === card.holes.length && s.numbers.every((n, i) => n === card.holes[i]!.number));
  return same.find((s) => s.loopId === card.loopId) ?? (same.length === 1 ? same[0] : undefined);
}

/** The tees the map names on this course's holes, each with who it gives a par or stroke index for. */
export function mapTees(course: Course): { tee: string; colour: TeeColour | null; genders: Gender[] }[] {
  const found = new Map<string, Set<Gender>>();
  for (const h of course.pack.holes) {
    for (const { gender, tee } of Object.keys(h.byTee).map(splitKey)) {
      if (!tee) continue;
      const set = found.get(tee) ?? new Set<Gender>();
      if (gender) set.add(gender);
      found.set(tee, set);
    }
  }
  return [...found].map(([tee, genders]) => ({ tee: capital(tee), colour: TEE_COLOURS.find((c) => c === tee) ?? null, genders: [...genders] }));
}

export interface CardStart extends Player {
  id: string;
  shape: Pick<CardShape, 'loopId' | 'numbers'>;
  unit: NonNullable<Scorecard['unit']>;
  now: number;
  /** Take par and stroke index from this card instead of the map. */
  like?: Scorecard | null;
}
/** A card to fill in. What the map knows is put in and marked, for the player to check. */
export function newCard(course: Course, { id, shape, tee, colour, gender, unit, now, like }: CardStart): Scorecard {
  const blank = shape.numbers.map((number): ScorecardHole => ({ number, par: null, strokeIndex: null, lengthM: null }));
  const card: Scorecard = { id, courseId: course.id, loopId: shape.loopId, tee: tee.trim(), colour, gender, unit, holes: blank, rating: null, slope: null, updatedAt: now };
  // What that card only had from the map was for its own tees. These have their own.
  if (like) return remap(course, { ...card, holes: blank.map((h) => ({ ...h, ...like.holes.find((x) => x.number === h.number), lengthM: null })) });
  const holes = blank.map((h): ScorecardHole => {
    const hole = mapHole(course, card, h.number);
    if (!hole) return h;
    const again = hole.number !== h.number;
    const par = mapValue(hole, 'par', card, false).value;
    // The second time round a nine has its own stroke indexes, which the map doesn't have.
    const strokeIndex = again ? null : mapValue(hole, 'strokeIndex', card, blank.length === 9).value;
    const fromMap = (['par', 'strokeIndex'] as const).filter((f) => (f === 'par' ? par : strokeIndex) !== null);
    return { ...h, par, strokeIndex, ...(fromMap.length ? { fromMap } : {}) };
  });
  return { ...card, holes };
}
/** After the tees or men's and women's change: what the player hasn't typed or checked comes from the map again. */
export function remap(course: Course, card: Scorecard): Scorecard {
  const fresh = newCard(course, { ...card, shape: { loopId: card.loopId, numbers: card.holes.map((h) => h.number) }, unit: card.unit ?? 'metres', now: card.updatedAt });
  const holes = card.holes.map((h, i): ScorecardHole => {
    const f = fresh.holes[i]!;
    const take = (['par', 'strokeIndex'] as const).filter((x) => h[x] === null || h.fromMap?.includes(x));
    const fromMap = take.filter((x) => f[x] !== null);
    const { fromMap: _, ...own } = h;
    return { ...own, ...Object.fromEntries(take.map((x) => [x, f[x]])), ...(fromMap.length ? { fromMap } : {}) };
  });
  return { ...card, holes };
}
/** Whether the map has a stroke index for this very tee, which beats copying another tee's. */
export const mapHasIndex = (course: Course, start: CardStart): boolean => newCard(course, { ...start, like: null }).holes.some((h) => h.strokeIndex !== null);

export type HoleField = 'par' | 'strokeIndex' | 'lengthM';

export function setHole(card: Scorecard, number: number, field: HoleField, value: number | null): Scorecard {
  return {
    ...card,
    holes: card.holes.map((h) => {
      if (h.number !== number) return h;
      const { fromMap, ...rest } = { ...h, [field]: value };
      const left = fromMap?.filter((f) => f !== field) ?? [];
      return left.length ? { ...rest, fromMap: left } : rest;
    }),
  };
}
/** The player has compared these with the card. */
export const confirmMap = (card: Scorecard, field: MapField): Scorecard =>
  card.holes.reduce((c, h) => (h.fromMap?.includes(field) ? setHole(c, h.number, field, h[field]) : c), card);
export const unconfirmed = (card: Scorecard): MapField[] => (['par', 'strokeIndex'] as const).filter((f) => card.holes.some((h) => h.fromMap?.includes(f)));

const PER_METRE = { metres: 1, yards: 1 / 0.9144 } as const;
const unitOf = (card: Pick<Scorecard, 'unit'>): keyof typeof PER_METRE => (card.unit === 'yards' ? 'yards' : 'metres');
/** The number as printed on the card. */
export const printed = (card: Pick<Scorecard, 'unit'>, metres: number): number => Math.round(metres * PER_METRE[unitOf(card)]);
export const fromPrinted = (card: Pick<Scorecard, 'unit'>, n: number): number => n / PER_METRE[unitOf(card)];
/** The typed numbers stay as they are and mean the other unit, because the card hasn't changed. */
export function setUnit(card: Scorecard, unit: NonNullable<Scorecard['unit']>): Scorecard {
  return { ...card, unit, holes: card.holes.map((h) => (h.lengthM === null ? h : { ...h, lengthM: fromPrinted({ unit }, printed(card, h.lengthM)) })) };
}

export interface Sum {
  /** Null until something is filled in. */
  par: number | null;
  /** As printed on the card, in its own unit. */
  length: number | null;
  lengthM: number | null;
  /** Every hole has one. */
  parDone: boolean;
  lengthDone: boolean;
}
const sum = (card: Scorecard, holes: ScorecardHole[]): Sum => {
  const add = (values: (number | null)[]): number | null => (values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null);
  return {
    par: add(holes.map((h) => h.par)),
    length: add(holes.map((h) => (h.lengthM === null ? null : printed(card, h.lengthM)))),
    lengthM: add(holes.map((h) => h.lengthM)),
    parDone: holes.every((h) => h.par !== null),
    lengthDone: holes.every((h) => h.lengthM !== null),
  };
};
/** Out and in only where there are 18 holes, as on a printed card. */
export function totals(card: Scorecard): { out: Sum | null; in: Sum | null; total: Sum } {
  const both = card.holes.length === 18;
  return { out: both ? sum(card, card.holes.slice(0, 9)) : null, in: both ? sum(card, card.holes.slice(9)) : null, total: sum(card, card.holes) };
}

export interface CardIssue {
  field: HoleField | 'rating' | 'slope' | 'unit';
  /** Where to look. Null when it is about the whole card. */
  number: number | null;
  /** Every hole it involves, when that is more than one. */
  holes?: number[];
  missing?: true;
  text: string;
}
/** Metres. A little wider than the lengths the Rules of Handicapping suggest for each par. */
const LENGTHS: Record<Gender, Record<number, [number, number]>> = {
  men: { 3: [40, 250], 4: [180, 480], 5: [350, 660], 6: [570, 800] },
  women: { 3: [40, 215], 4: [150, 410], 5: [310, 560], 6: [480, 750] },
};
const list = (n: number[]): string => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`);
const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;

/** Things to look at again. The player may well be right, so nothing here stops them. */
export function cardIssues(card: Scorecard, course?: Course | null): CardIssue[] {
  const out: CardIssue[] = [];
  const { holes } = card;
  const n = holes.length;
  const short = card.unit === 'yards' ? 'yd' : 'm';
  const say = (metres: number): string => `${printed(card, metres)}\u00a0${short}`;

  for (const [field, name] of [['par', 'par'], ['strokeIndex', 'stroke index'], ['lengthM', 'length']] as const) {
    const gone = holes.filter((h) => h[field] === null).map((h) => h.number);
    if (!gone.length) continue;
    const text = gone.length === n ? `No ${name === 'length' ? 'lengths' : name} yet.` : `Hole${gone.length > 1 ? 's' : ''} ${list(gone)} ${gone.length > 1 ? 'have' : 'has'} no ${name}.`;
    out.push({ field, number: gone[0]!, missing: true, text });
  }

  for (const h of holes) {
    if (h.par !== null && (h.par < 3 || h.par > 6)) out.push({ field: 'par', number: h.number, text: `Hole ${h.number} is down as par ${h.par}, which is unusual.` });
  }
  out.push(...indexIssues(holes));

  const map = new Map(holes.map((h) => [h.number, course ? mapHole(course, card, h.number) : null]));
  const ratio = (h: ScorecardHole): number | null => {
    const line = map.get(h.number)?.lineLengthM ?? 0;
    return h.lengthM !== null && line > 0 ? h.lengthM / line : null;
  };
  const ratios = holes.flatMap((h) => ratio(h) ?? []);
  // Forward tees are shorter all the way round, so a hole only stands out against the rest of the card.
  const usual = ratios.length >= 6 ? median(ratios) : 1;
  // A yard card read as metres is 9% long on every hole. A back tee is long by a different amount on each.
  const yards = unitOf(card) === 'metres' && ratios.length >= 9 && ratios.filter((r) => r > 1.05 && r < 1.14).length >= ratios.length * 0.75;
  if (yards) out.push({ field: 'unit', number: null, text: `These lengths come out about ${Math.round((usual - 1) * 100)}% longer than the map. Is the card in yards?` });
  const far: CardIssue[] = [];
  for (const h of holes) {
    if (h.lengthM === null) continue;
    const [lo, hi] = (h.par !== null && LENGTHS[card.gender][h.par]) || [40, 800];
    const r = ratio(h);
    if (h.lengthM < lo || h.lengthM > hi) {
      const how = h.lengthM < lo ? 'short' : 'long';
      out.push({ field: 'lengthM', number: h.number, text: `Hole ${h.number}: ${say(h.lengthM)} is ${how} for a ${h.par === null ? 'golf hole' : `par ${h.par}`}.` });
    } else if (r !== null && Math.abs(r - 1) > 0.15 && Math.abs(r / usual - 1) > 0.15) {
      far.push({ field: 'lengthM', number: h.number, text: `Hole ${h.number}: the map measures about ${say(map.get(h.number)!.lineLengthM)}, not ${say(h.lengthM)}. It may be a different tee.` });
    }
  }

  // One or two may be slips. A lot of them means something is wrong with the whole card, so say that once.
  if (far.length <= 3) out.push(...far);
  else out.push({ field: 'lengthM', number: far[0]!.number, holes: far.map((i) => i.number!), text: `${far.length} lengths are a long way from what the map measures. Is it the right course, and the right column on the card?` });

  const [low, high] = n === 18 ? [55, 82] : [26, 42];
  if (card.rating !== null && (card.rating < low || card.rating > high)) out.push({ field: 'rating', number: null, text: `A rating of ${card.rating.toFixed(1)} is unusual for ${n} holes.` });
  if (card.slope !== null && (card.slope < 55 || card.slope > 155)) out.push({ field: 'slope', number: null, text: `Slope is always from 55 to 155, not ${card.slope}.` });
  return out;
}

function indexIssues(holes: ScorecardHole[]): CardIssue[] {
  const out: CardIssue[] = [];
  const known = holes.filter((h) => h.strokeIndex !== null);
  const values = known.map((h) => h.strokeIndex!);
  for (const h of known) {
    if (h.strokeIndex! < 1 || h.strokeIndex! > 18) out.push({ field: 'strokeIndex', number: h.number, text: `Hole ${h.number} has stroke index ${h.strokeIndex}. They only go from 1 to 18.` });
  }
  // A few cards for a nine played twice print 1 to 9 each time round.
  const halves = holes.length === 18 && values.length === 18 && [holes.slice(0, 9), holes.slice(9)].every((half) => new Set(half.map((h) => h.strokeIndex)).size === 9 && half.every((h) => h.strokeIndex! <= 9));
  if (halves) return out;
  const twice = [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
  const unused = holes.length === 18 && values.length === 18 ? upTo(18).filter((v) => !values.includes(v)) : [];
  for (const v of twice) {
    const on = known.filter((h) => h.strokeIndex === v).map((h) => h.number);
    const spare = twice.length === 1 && unused.length === 1 ? ` No hole has ${unused[0]}.` : '';
    out.push({ field: 'strokeIndex', number: on.at(-1)!, holes: on, text: `Stroke index ${v} is on holes ${list(on)}.${spare}` });
  }
  if (twice.length > 1 && unused.length) out.push({ field: 'strokeIndex', number: null, text: `No hole has stroke index ${list(unused)}.` });

  // Nine-hole cards use 1 to 9, or the odd or even numbers of 18, or any mix. One that breaks a clear pattern is worth a look.
  if (holes.length === 9 && values.length >= 7 && !twice.length) {
    const patterns: [string, (v: number) => boolean][] = [['1 to 9', (v) => v <= 9], ['odd', (v) => v % 2 === 1], ['even', (v) => v % 2 === 0]];
    const off = patterns.map(([name, fits]) => ({ name, odd: known.filter((h) => !fits(h.strokeIndex!)) }));
    const one = off.find((x) => x.odd.length === 1);
    if (one && off.every((x) => x.odd.length > 0)) out.push({ field: 'strokeIndex', number: one.odd[0]!.number, text: `Hole ${one.odd[0]!.number} has stroke index ${one.odd[0]!.strokeIndex}, but the others are ${one.name === '1 to 9' ? 'all from 1 to 9' : `all ${one.name}`}.` });
  }
  return out;
}
