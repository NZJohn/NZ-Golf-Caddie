/** How much of a course is known, and exactly what isn't. */
import type { Course, Scorecard } from './mine.ts';
import type { CourseSummary } from './provider.ts';
import { holeInfo, type Fact } from './scorecard.ts';
import type { Hole } from './types.ts';

/** The screen that puts it right: `#courses/<id>/<screen>/<sub>`. */
export interface Fix {
  screen: 'edit' | 'cards';
  sub: string | null;
}
export interface Gap {
  id: string;
  label: string;
  /** Which holes, or what it means. */
  detail: string;
  /**
   * 'missing' costs points and can be fixed on the phone. 'check' may be right as it is.
   * 'fact' can't be fixed here, such as no laser survey.
   */
  kind: 'missing' | 'check' | 'fact';
  fix: Fix | null;
}
export interface Part {
  label: string;
  points: number;
  of: number;
}
export interface Completeness {
  /** Out of 100. Never rounded up to 100. */
  score: number;
  /** There are nine or more, and each has a tee, a green centre and a number. The rest is a bonus. */
  playable: boolean;
  /** How many holes the course seems to have, and how many of them are on the map. */
  holes: number;
  mapped: number;
  parts: Part[];
  gaps: Gap[];
}

/** One hole the course should have. `hole` is null when its number is known but it isn't on the map. */
interface Slot {
  number: number | null;
  hole: Hole | null;
}

/** "1 to 4, 7 and 12" */
export function sayHoles(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (sorted[j + 1] === sorted[j]! + 1) j++;
    if (j - i >= 2) parts.push(`${sorted[i]} to ${sorted[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    i = j + 1;
  }
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');
}
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** Works out which holes the course should have. Hole 19 and up are spares unless there are nine of them. */
function plan(course: Course) {
  const { holes, loops } = course.pack;
  const nine = holes.filter((h) => (h.number ?? 0) > 18).length >= 9;
  // Where a number is used twice, the one in the course's main loop is the real one.
  const main = new Set([...loops].sort((a, b) => b.holeIds.length - a.holeIds.length)[0]?.holeIds);
  const numbered = holes
    .filter((h): h is Hole & { number: number } => h.number !== null && (nine || h.number <= 18))
    .sort((a, b) => a.number - b.number || Number(main.has(b.id)) - Number(main.has(a.id)));
  const unnumbered = holes.filter((h) => h.number === null);
  const first = new Map<number, Hole>();
  const twice: Hole[] = [];
  for (const h of numbered) {
    if (first.has(h.number)) twice.push(h);
    else first.set(h.number, h);
  }
  // Nine or more repeats is a club with several courses, each starting at 1.
  const clubs = twice.length >= 9;
  const slots: Slot[] = (clubs ? numbered : [...first.values()]).map((h) => ({ number: h.number, hole: h }));
  const last = Math.max(0, ...first.keys());
  // A hole on the player's own card is there, whether or not it is on the map. Past nine, the card may be for going round twice.
  const onCards = new Set(course.cards.flatMap((c) => c.holes.map((h) => h.number)).filter((n) => n <= (last > 9 ? 18 : 9)));
  const gaps = clubs || !first.size ? [] : Array.from({ length: Math.max(last, ...onCards) }, (_, i) => i + 1).filter((n) => !first.has(n) && (n < last || onCards.has(n)));
  if (!holes.length) {
    // Nothing on the map, but the player may have the card.
    const lines = Math.max(0, ...course.cards.map((c) => c.holes.length));
    for (let n = 1; n <= lines; n++) slots.push({ number: n, hole: null });
  }
  // Holes with no number, or a number used twice, are most likely the ones that seem to be missing.
  const whole = first.size > 0 && (first.size + gaps.length) % 9 === 0;
  const spareLines = [...unnumbered, ...(clubs ? [] : twice)];
  const filling = whole ? spareLines.slice(0, gaps.length) : unnumbered;
  for (const h of filling) slots.push({ number: null, hole: h });
  for (const number of gaps.slice(filling.length)) slots.push({ number, hole: null });
  return { slots, gaps, twice: clubs ? [] : twice, unnumbered, extra: unnumbered.filter((h) => !filling.includes(h)) };
}

const known = (f: Fact): boolean => f.value !== null || !!f.varies;
/** The holes that count: no spares and no second copies. In order of play. */
export const mainHoles = (course: Course): Hole[] => plan(course).slots.flatMap((s) => s.hole ?? []);

const lengths = (c: Scorecard): number => c.holes.filter((h) => h.lengthM !== null).length / Math.max(1, c.holes.length);
const cardPoints = (c: Scorecard): number => 6 * lengths(c) + (c.rating === null ? 0 : 2) + (c.slope === null ? 0 : 2);

export function completeness(course: Course): Completeness {
  const { pack, cards } = course;
  const { slots, gaps: gone, twice, unnumbered, extra } = plan(course);
  // One hole drawn on an empty outline is not a whole course.
  const total = Math.max(9, slots.length);
  const here = slots.filter((s) => s.hole);
  const gaps: Gap[] = [];
  const parts: Part[] = [];
  const card = [...cards].sort((a, b) => cardPoints(b) - cardPoints(a))[0];

  const part = (label: string, of: number, share: number) => parts.push({ label, of, points: of * Math.min(1, share || 0) });
  /** Scores something each hole should have, and lists the mapped holes without it. */
  const each = (id: string, label: string, missing: string, of: number, has: (s: Slot) => boolean, fix: (first: Hole) => Fix) => {
    part(label, of, slots.filter(has).length / total);
    const without = here.filter((s) => !has(s));
    if (!without.length) return;
    const numbers = without.flatMap((s) => s.number ?? []);
    const others = without.length - numbers.length;
    const list = [numbers.length ? `${numbers.length === 1 ? 'Hole' : 'Holes'} ${sayHoles(numbers)}` : '', others ? count(others, 'hole') + ' with no number' : ''];
    const all = without.length === here.length && here.length > 1;
    gaps.push({ id, label: missing, detail: all ? `All ${here.length} holes` : list.filter(Boolean).join(', and '), kind: 'missing', fix: fix(without[0]!.hole!) });
  };
  const edit = (h: Hole | null | undefined): Fix => ({ screen: 'edit', sub: h?.id ?? null });

  /** A card with a gap in it, or a new one. When the card is full, a hole still without its par only needs its number. */
  const cardFix = (lacking: (c: Scorecard) => boolean) => (h: Hole): Fix => {
    const c = cards.find(lacking);
    return !c && cards.length && h.number === null ? edit(h) : { screen: 'cards', sub: c?.id ?? 'new' };
  };

  // Holes
  const playable = (s: Slot) => !!s.hole && s.hole.line.length > 1 && !!s.hole.green.centre;
  part('Tee and green for every hole', 30, slots.filter(playable).length / total);
  if (!here.length) {
    gaps.push({ id: 'holes', label: 'No holes mapped', detail: 'Only the outline of the course is known. Each hole needs a tee and a green.', kind: 'missing', fix: edit(null) });
  } else {
    const lost = slots.flatMap((s) => (s.hole ? [] : (s.number ?? [])));
    if (lost.length) gaps.push({ id: 'holes', label: `${lost.length === 1 ? 'Hole' : 'Holes'} not mapped`, detail: sayHoles(lost), kind: 'missing', fix: edit(null) });
  }
  part('A number for every hole', 10, slots.filter((s) => s.hole && s.number !== null).length / total);
  if (here.length && slots.length < 9) {
    gaps.push({ id: 'few', label: `Only ${count(here.length, 'hole')} mapped`, detail: 'Most courses have 9 or 18. If there are more, you can add them.', kind: 'check', fix: edit(null) });
  }
  const filling = unnumbered.filter((h) => !extra.includes(h));
  if (filling.length) {
    const may = gone.length ? `, and there is no ${sayHoles(gone).replace(/ and (?=\d+$)/, ' or ')}` : '';
    const all = filling.length === here.length;
    gaps.push({
      id: 'numbers',
      label: 'Holes with no number',
      detail: all ? `All ${filling.length} holes` : `${count(filling.length, 'hole')}${may}`,
      kind: 'missing',
      fix: edit(filling[0]),
    });
  }
  if (twice.length) {
    const lost = !filling.length && gone.length ? `. There is no ${sayHoles(gone)}` : '';
    gaps.push({ id: 'twice', label: 'Two holes with the same number', detail: sayHoles(twice.map((h) => h.number!)) + lost, kind: lost ? 'missing' : 'check', fix: edit(twice[0]) });
  }

  // What the map or a card says about each one
  const info = new Map(here.map((s) => [s.hole!.id, holeInfo(course, s.hole!.id)]));
  const says = (field: 'par' | 'strokeIndex') => (s: Slot) =>
    s.hole ? known(info.get(s.hole.id)![field]) : cards.some((c) => c.holes.some((h) => h.number === s.number && h[field] !== null));
  const lacks = (field: 'par' | 'strokeIndex') => (c: Scorecard) => c.holes.some((h) => h[field] === null);
  each('par', 'Par', 'Par', 12, says('par'), cardFix(lacks('par')));
  each('greens', 'Green outlines', 'Green outlines', 12, (s) => !!s.hole?.green.featureId, edit);
  each('strokeIndex', 'Stroke index', 'Stroke index', 8, says('strokeIndex'), cardFix(lacks('strokeIndex')));
  each('tees', 'Tees marked', 'Tees not marked', 8, (s) => !!s.hole && (s.hole.teeIds.length > 0 || !!course.teeSpots[s.hole.id]?.length), edit);

  // The club's card
  part('A scorecard with lengths, rating and slope', 10, (card ? cardPoints(card) : 0) / 10);
  if (!card) gaps.push({ id: 'card', label: 'No scorecard yet', detail: 'Lengths from each tee, course rating and slope', kind: 'missing', fix: { screen: 'cards', sub: 'new' } });
  else if (cardPoints(card) < 10) {
    const no = card.holes.filter((h) => h.lengthM === null).map((h) => h.number);
    const lacking = [
      no.length === card.holes.length ? 'all lengths' : no.length ? `${no.length === 1 ? 'length' : 'lengths'} for ${sayHoles(no)}` : '',
      card.rating === null ? 'course rating' : '',
      card.slope === null ? 'slope' : '',
    ].filter(Boolean);
    gaps.push({ id: 'card', label: `Not on your ${card.tee} card`, detail: sentence(lacking), kind: 'missing', fix: { screen: 'cards', sub: card.id } });
  }

  const bunkers = pack.features.some((f) => f.kind === 'bunker');
  part('Bunkers mapped', 5, bunkers ? 1 : 0);
  if (!bunkers) gaps.push({ id: 'bunkers', label: 'Bunkers not mapped', detail: 'There may be some. You can add them.', kind: 'check', fix: edit(here[0]?.hole) });
  if (extra.length) {
    gaps.push({ id: 'extra', label: extra.length === 1 ? 'An extra hole with no number' : `${extra.length} extra holes with no number`, detail: `${extra.length === 1 ? 'It may be a spare' : 'They may be spares'} or for practice.`, kind: 'check', fix: edit(extra[0]) });
  }

  const { ground, canopy } = course.heightsHidden ?? { ground: pack.terrain?.ground.source, canopy: !!pack.terrain?.canopy };
  part('Heights from a laser survey', 5, ground === 'lidar-1m' ? 1 : 0);
  if (ground === 'contour-8m') gaps.push({ id: 'heights', label: 'Heights are rough', detail: 'No laser survey covers this course yet, so a climb can be several metres out.', kind: 'fact', fix: null });
  else if (!ground) gaps.push({ id: 'heights', label: 'No heights', detail: 'Climbs can’t be worked out here.', kind: 'fact', fix: null });
  else if (!canopy) gaps.push({ id: 'trees', label: 'Tree heights aren’t known', detail: 'The survey here covers the ground only.', kind: 'fact', fix: null });

  const sum = parts.reduce((s, p) => s + p.points, 0);
  return {
    score: sum > 99.99 ? 100 : Math.min(99, Math.round(sum)),
    playable: slots.length >= 9 && slots.every((s) => playable(s) && s.number !== null),
    holes: slots.length,
    mapped: here.length,
    parts,
    gaps,
  };
}
const sentence = (list: string[]): string => {
  const text = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Par for the whole course, with men and women apart where they differ. Empty unless every hole has one. */
export function coursePar(course: Course): { label: string; par: number }[] {
  const { slots } = plan(course);
  const facts = slots.flatMap((s) => (s.hole ? holeInfo(course, s.hole.id).par : []));
  if (!facts.length || facts.length < slots.length || !facts.every(known)) return [];
  const sum = (pick: (f: Fact) => number | null | undefined): number | null =>
    facts.reduce<number | null>((s, f) => {
      const v = f.value ?? pick(f);
      return s === null || v === null || v === undefined ? null : s + v;
    }, 0);
  if (facts.every((f) => f.value !== null)) return [{ label: 'Par', par: sum(() => null)! }];
  return (['men', 'women'] as const).flatMap((g) => {
    // Only where one number holds for all of them, whatever the tee.
    const par = sum((f) => {
      const mine = new Set(f.varies?.filter((v) => v.gender === g).map((v) => v.value));
      return mine.size === 1 ? [...mine][0] : null;
    });
    return par === null ? [] : [{ label: `Par, ${g}`, par }];
  });
}

/** The big things missing, a few words each, from the course list alone. */
export function bigGaps(c: CourseSummary): string[] {
  if (c.holes === 0) return ['Outline only'];
  const out: string[] = [];
  if (c.numbered !== undefined && c.numbered < c.holes / 2) out.push('Holes not numbered');
  if (c.withGreen < c.holes / 2) out.push('No green outlines');
  if (c.ground === 'contour-8m') out.push('Rough heights only');
  else if (!c.ground) out.push('No heights');
  return out;
}
