/** Finding a course from roughly what it is called or where it is. Uses only what the course list holds. */
import { bearing, distanceM, localFrame, type LngLat } from '../geo/geo.ts';
import type { CourseSummary } from './provider.ts';

/** Nearly every course has these in its name, so they say nothing about which one is meant. */
const COMMON = new Set(['golf', 'club', 'course', 'links', 'the', 'and', 'of']);
const SAME: Record<string, string> = { saint: 'st', mt: 'mount' };

/** Lower case, no macrons or punctuation. Double vowels become one, so "Waahi" and "Wāhi" are the same word. */
export const words = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/\p{M}|['’‘`]/gu, '')
    .toLowerCase()
    .replace(/([aeiou])\1+/g, '$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => SAME[w] ?? w);

/** Letters added, missed, wrong or swapped to get from `typed` to the start of `word`. */
export function slips(typed: string, word: string): number {
  let before: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1];
      let d = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
    }
    before = last;
    last = row;
  }
  return Math.min(...last);
}
const allowed = (typed: string): number => (typed.length < 4 ? 0 : typed.length < 8 ? 1 : 2);

const NO = Infinity;
/** 0 is a perfect match. */
function wordCost(typed: string, word: string, loose: boolean): number {
  if (word === typed) return 0;
  if (word.startsWith(typed)) return 1;
  if (typed.length > 2 && word.includes(typed)) return 2;
  if (!loose) return NO;
  const n = slips(typed, word);
  return n <= allowed(typed) ? 2 + n : NO;
}
/** Every word typed has to be found, in any order, with or without the spaces. */
function cost(typed: string[], name: string[], loose: boolean): number {
  const run = typed.join('');
  const joined = name.join('');
  let whole = NO;
  if (joined === run) whole = 0;
  else if (joined.startsWith(run)) whole = 1;
  else if (run.length > 3 && joined.includes(run)) whole = 2;
  else if (loose && slips(run, joined) <= allowed(run)) whole = 3;
  let sum = 0;
  typed.forEach((t, i) => {
    let best = Math.min(...name.map((w) => wordCost(t, w, loose)), NO);
    // Halfway through typing "golf club", or a slip in it, after a word that does say something.
    if (typed.length > 1 && best === NO) {
      for (const c of COMMON) if ((i === typed.length - 1 && c.startsWith(t)) || (loose && t.length > 2 && slips(t, c) <= 1)) best = 3;
    }
    sum += best;
  });
  // Of two that have the word, the one called just that comes first.
  return Math.min(whole, sum + 0.1 * Math.max(0, name.length - typed.length));
}
const telling = (text: string): string[] => words(text).filter((w) => !COMMON.has(w));

interface Entry {
  course: CourseSummary;
  name: string[];
  regions: string[];
  district: string[];
}
const indexes = new WeakMap<CourseSummary[], Entry[]>();
function entries(list: CourseSummary[]): Entry[] {
  let out = indexes.get(list);
  if (!out) {
    const known = list.filter((c) => c.area);
    out = list.map((course) => {
      const [region, district = ''] = course.area?.split(' - ') ?? [];
      return { course, name: telling(course.name), regions: region ? [region] : regionsAround(course, known), district: telling(district) };
    });
    indexes.set(list, out);
  }
  return out;
}
/** A course without a survey has no region on record, so it counts as near every region its neighbours are in. For searching only. */
const regionsAround = (course: CourseSummary, known: CourseSummary[]): string[] => [
  ...new Set(nearest(known, course.centre).slice(0, 5).map((x) => x.course.area!.split(' - ')[0]!)),
];

export interface Found {
  /** Best match first. */
  matches: CourseSummary[];
  /** When a region was typed, the other courses in or near it. */
  region: { name: string; courses: CourseSummary[] } | null;
  /** When it is clear which course is meant, the ones close to it: people often type the town. */
  near: { name: string; courses: CourseSummary[] } | null;
}
const NEAR_M = 30_000;
const regionNames = (all: Entry[]): string[] => [...new Set(all.flatMap((e) => e.regions))];

/** Ties keep the order of `ordered`. Nothing worth searching for finds everything. */
export function search(list: CourseSummary[], text: string, ordered: CourseSummary[] = list): Found {
  const typed = telling(text);
  if (!typed.length) return { matches: ordered, region: null, near: null };
  const place = new Map(ordered.map((c, i) => [c.id, i]));
  const all = [...entries(list)].sort((a, b) => place.get(a.course.id)! - place.get(b.course.id)!);

  const look = (loose: boolean): Found | null => {
    const rank = (part: (e: Entry) => string[]) =>
      all
        .map((e) => ({ e, cost: part(e).length ? cost(typed, part(e), loose) : NO }))
        .filter((x) => x.cost < NO)
        .sort((a, b) => a.cost - b.cost);
    const named = rank((e) => e.name);
    const found = named.length ? named : rank((e) => e.district);
    const has = new Set(found.map((x) => x.e.course));
    // Two or three letters are the start of too many things to be a region.
    const region = typed.join('').length > 3 && regionNames(all).find((r) => cost(typed, telling(r), loose) < NO);
    const inRegion = region ? all.filter((e) => e.regions.includes(region) && !has.has(e.course)).map((e) => e.course) : [];
    if (!found.length && !inRegion.length) return null;
    const first = found[0];
    const clear = first && inRegion.length < 6 && (found.length === 1 || (first.cost === 0 && found[1]!.cost > 0));
    const near = clear ? nearest(list, first.e.course.centre).filter((x) => x.m < NEAR_M && !has.has(x.course) && !inRegion.includes(x.course)) : [];
    return {
      matches: found.map((x) => x.e.course),
      region: region && inRegion.length ? { name: region, courses: inRegion } : null,
      near: near.length ? { name: first!.e.course.name, courses: near.slice(0, 10).map((x) => x.course) } : null,
    };
  };
  return look(false) ?? look(true) ?? { matches: [], region: null, near: null };
}

export function nearest(list: CourseSummary[], at: LngLat): { course: CourseSummary; m: number }[] {
  return list.map((course) => ({ course, m: distanceM(at, course.centre) })).sort((a, b) => a.m - b.m);
}
const byName = new Intl.Collator('en-NZ', { sensitivity: 'base', numeric: true });
/** By name, macrons or not, with the ones that have no name at the end. */
export const aToZ = (list: CourseSummary[]): CourseSummary[] =>
  [...list].sort((a, b) => Number(isUnnamed(a)) - Number(isUnnamed(b)) || byName.compare(a.name, b.name));

export const isUnnamed = (c: CourseSummary): boolean => c.id.startsWith('unnamed-');
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** "6 km north of Clearwater Golf Club", to tell courses with no name apart. */
export function whereabouts(course: CourseSummary, list: CourseSummary[]): string {
  const near = nearest(list.filter((c) => !isUnnamed(c)), course.centre)[0];
  if (!near) return '';
  const way = bearing([0, 0], localFrame(near.course.centre).toXY(course.centre));
  return `${sayKm(near.m)} ${COMPASS[Math.round(way / 45) % 8]} of ${near.course.name}`;
}
/** Road distances are always in kilometres here, whatever the golf units. */
export const sayKm = (m: number): string => (m < 950 ? 'Under 1\u00a0km' : m < 9950 ? `${(m / 1000).toFixed(1).replace('.0', '')}\u00a0km` : `${Math.round(m / 1000)}\u00a0km`);
