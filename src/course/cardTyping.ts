/** Moving round a scorecard while typing it in, and knowing when a number is finished. */
import type { Scorecard } from './mine.ts';
import { fromPrinted, printed, setHole, type HoleField } from './scorecard.ts';

export type CellField = HoleField | 'rating' | 'slope';
export interface Cell {
  field: CellField;
  /** Null for the rating and slope, which belong to the whole card. */
  number: number | null;
}
export type FillOrder = 'down' | 'across';
export const COLUMNS: readonly HoleField[] = ['par', 'strokeIndex', 'lengthM'];
export const sameCell = (a: Cell | null, b: Cell | null): boolean => a?.field === b?.field && a?.number === b?.number;

/** Down one column at a time, as most cards are printed, or hole by hole. Rating and slope come last. */
export function cells(card: Scorecard, order: FillOrder): Cell[] {
  const holes = card.holes.map((h) => h.number);
  const grid = order === 'down' ? COLUMNS.flatMap((field) => holes.map((number) => ({ field, number }))) : holes.flatMap((number) => COLUMNS.map((field) => ({ field, number })));
  return [...grid, { field: 'rating', number: null }, { field: 'slope', number: null }];
}
export function step(card: Scorecard, order: FillOrder, from: Cell, by: 1 | -1): Cell | null {
  const all = cells(card, order);
  return all[all.findIndex((c) => sameCell(c, from)) + by] ?? null;
}
export const firstEmpty = (card: Scorecard, order: FillOrder): Cell | null => cells(card, order).find((c) => getCell(card, c) === null) ?? null;

/** As printed on the card. */
export function getCell(card: Scorecard, { field, number }: Cell): number | null {
  if (field === 'rating' || field === 'slope') return card[field];
  const v = card.holes.find((h) => h.number === number)?.[field] ?? null;
  return v !== null && field === 'lengthM' ? printed(card, v) : v;
}
export function setCell(card: Scorecard, { field, number }: Cell, value: number | null): Scorecard {
  if (field === 'rating' || field === 'slope') return { ...card, [field]: value };
  if (number === null) return card;
  return setHole(card, number, field, value !== null && field === 'lengthM' ? fromPrinted(card, value) : value);
}

/** What shows in the box: a rating's decimal point puts itself in. */
export const showCell = (card: Scorecard, cell: Cell): string => {
  const v = getCell(card, cell);
  return v === null ? '' : cell.field === 'rating' ? v.toFixed(1) : String(v);
};
export const showTyped = (field: CellField, digits: string): string => (field === 'rating' && digits.length > 1 ? `${digits.slice(0, 2)}.${digits.slice(2)}` : digits);

const least: Record<CellField, number> = { par: 1, strokeIndex: 1, lengthM: 20, rating: 20, slope: 10 };
/** The number so far, if it could stand as it is. Used when the player moves on without finishing. */
export function readTyped(field: CellField, digits: string): number | null {
  if (!digits) return null;
  const n = field === 'rating' && digits.length === 3 ? Number(digits) / 10 : Number(digits);
  return n >= least[field] ? n : null;
}

/**
 * Whether the next digit would have to belong to the next box, so the app can move on by itself.
 * It must never move on early: the last digit would land in the wrong hole.
 */
export function finished(card: Scorecard, { field, number }: Cell, digits: string): boolean {
  const n = Number(digits);
  switch (field) {
    case 'par':
      return digits.length === 1;
    case 'strokeIndex': {
      // Only 1 can go on, to 10 to 18. If those are all taken it can't.
      if (digits.length === 2 || n > 1) return true;
      return Array.from({ length: 9 }, (_, i) => i + 10).every((v) => card.holes.some((h) => h.number !== number && h.strokeIndex === v));
    }
    case 'lengthM':
      return digits.length === 3 || (digits.length === 2 && n >= 70); // no hole is 700 long
    case 'rating':
      return digits.length === 3;
    case 'slope':
      // 55 to 155: only a 1 leads to three digits.
      return digits.length === 3 || (digits.length === 2 && n >= 16);
  }
}
/** The digits after one more, or the same if that can't be part of this number. */
export function addDigit(field: CellField, digits: string, digit: string): string {
  if (!/^\d$/.test(digit)) return digits;
  const next = digits + digit;
  if (next.startsWith('0')) return digits;
  if (field === 'strokeIndex' && Number(next) > 18) return digits;
  return next.length > (field === 'par' ? 1 : field === 'strokeIndex' ? 2 : 3) ? digits : next;
}

/** Rows of a spreadsheet, or one long row or column of numbers, from this box on. Null when nothing fits. */
export function paste(card: Scorecard, from: Cell, text: string): { card: Scorecard; filled: number } | null {
  const lines = text.trim().split(/\r?\n/).map((l) => l.trim().split(/[\t,; ]+/).filter(Boolean));
  if (from.number === null) {
    const n = Number(lines[0]?.[0]);
    // Anything longer than could be typed isn't a rating, and would make a backup with it in unreadable.
    return n >= least[from.field] && n < (from.field === 'slope' ? 1000 : 100) ? { card: setCell(card, from, from.field === 'slope' ? Math.round(n) : Math.round(n * 10) / 10), filled: 1 } : null;
  }
  const left = COLUMNS.indexOf(from.field as HoleField);
  const most = (c: number): number => ({ par: 9, strokeIndex: 18, lengthM: 999 })[COLUMNS[left + c]!] ?? 0;
  const fits = (x: string, c: number): boolean => Number.isInteger(Number(x)) && Number(x) >= 1 && Number(x) <= most(c);
  // One row of more numbers than there are columns is a row off a card printed sideways.
  const all = lines.length === 1 && lines[0]!.length > COLUMNS.length - left ? lines[0]!.map((x) => [x]) : lines;
  // The out, in and total aren't holes, and nor is a heading. Anything else that doesn't fit is a hole left empty.
  const first = all.findIndex((row) => row.some(fits));
  const total = (x: string, c: number): boolean => ['par', 'lengthM'].includes(COLUMNS[left + c]!) && Number(x) > most(c);
  const rows = all.filter((row, r) => row.some(fits) || !(row.some(total) || (r < first && row.some((x) => /\p{L}/u.test(x)))));
  const top = card.holes.findIndex((h) => h.number === from.number);
  let next = card;
  let filled = 0;
  rows.forEach((row, r) =>
    row.forEach((x, c) => {
      const hole = card.holes[top + r];
      const field = COLUMNS[left + c];
      if (!hole || !field || !fits(x, c)) return;
      next = setCell(next, { field, number: hole.number }, Number(x));
      filled++;
    }),
  );
  return filled ? { card: next, filled } : null;
}
