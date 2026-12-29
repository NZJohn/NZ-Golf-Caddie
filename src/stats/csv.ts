/**
 * Rounds and shots as tables for a spreadsheet, oldest first. Pure. Lengths are in metres, as the headings say. An empty cell is something
 * nobody knows. The text starts with the mark that tells Excel it is UTF-8, so save it as it is.
 */
import type { SwingSize } from '../caddie/calibrate.ts';
import { LIE_NAMES } from '../caddie/lies.ts';
import type { Format } from '../round/types.ts';
import type { After, HoleFact, Part, RoundFacts, ShotFact } from './types.ts';

type Cell = string | number | boolean | null | undefined;

/** Read as a formula by a spreadsheet, which could then do something. The names of clubs, tees and courses can be anything. */
const FORMULA = /^[=+\-@＝＋－＠]/;
function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = value.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const safe = FORMULA.test(text) ? `'${text}` : text;
  return /[",;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

type Column<T> = [heading: string, value: (row: T) => Cell];
const table = <T>(columns: Column<T>[], rows: T[]): string =>
  '\uFEFF' + [columns.map(([heading]) => cell(heading)), ...rows.map((r) => columns.map(([, value]) => cell(value(r))))].map((line) => `${line.join(',')}\r\n`).join('');

const two = (n: number): string => String(n).padStart(2, '0');
/** By the phone's clock. Written this way round it is a date to a spreadsheet anywhere, and it sorts. */
const day = (at: number): string => ((d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`)(new Date(at));
const clock = (at: number): string => ((d) => `${two(d.getHours())}:${two(d.getMinutes())}`)(new Date(at));

const FORMATS: Record<Format, string> = { stroke: 'Stroke play', stableford: 'Stableford', match: 'Match play', skins: 'Skins', ambrose: 'Ambrose' };
const LAYOUTS: Record<string, string> = { 18: '18 holes', front: 'Front nine', back: 'Back nine', nine: '9 holes', 'nine twice': '9 holes twice' };
const FAIRWAYS = { hit: 'Hit', left: 'Missed left', right: 'Missed right', missed: 'Missed' };
const SIZES: Record<SwingSize, string> = { full: 'Full', threeQuarter: '¾', half: 'Half' };
const PARTS: Record<Part, string> = { driving: 'Driving', approach: 'Approach', short: 'Short game', putting: 'Putting' };
const AFTER: Record<After, string> = { ...LIE_NAMES, holed: 'In the hole', water: 'Water', outOfBounds: 'Out of bounds', lost: 'Lost' };

interface HoleRow {
  r: RoundFacts;
  h: HoleFact;
  /** 1 for the first one played. */
  order: number;
}
interface ShotRow extends HoleRow {
  s: ShotFact;
  /** 1 for the first one marked there. */
  n: number;
}
const ROUND: Column<HoleRow>[] = [
  ['Date', ({ r }) => day(r.startedAt)],
  ['Started', ({ r }) => clock(r.startedAt)],
  ['Course', ({ r }) => r.courseName],
  ['Tees', ({ r }) => r.tees.name],
  ['Competition', ({ r }) => r.competition],
];
const holesOf = (rounds: RoundFacts[]): HoleRow[] =>
  [...rounds].sort((a, b) => a.startedAt - b.startedAt).flatMap((r) => r.holes.map((h, i) => ({ r, h, order: i + 1 })));

const HOLES: Column<HoleRow>[] = [
  ...ROUND,
  ['Format', ({ r }) => FORMATS[r.format]],
  ['Round of', ({ r }) => LAYOUTS[r.layout] ?? `Holes ${r.layout.replaceAll(',', ', ')}`],
  ['Order played', ({ order }) => order],
  ['Hole', ({ h }) => h.number],
  ['Par', ({ h }) => h.par],
  ['Stroke index', ({ h }) => h.strokeIndex],
  ['Hole length (m)', ({ h }) => h.lengthM],
  ['Score', ({ h }) => h.strokes],
  ['Over par', ({ h }) => (h.strokes === null || h.par === null ? null : h.strokes - h.par)],
  ['Picked up', ({ h }) => h.pickedUp],
  ['Handicap strokes received', ({ h }) => h.gets],
  ['Putts', ({ h }) => h.putts],
  ['Penalty strokes', ({ h }) => (h.strokes === null && !h.pickedUp && !h.shots.length ? null : h.penalties)],
  ['Fairway', ({ h }) => h.fairway && FAIRWAYS[h.fairway]],
  ['Green in regulation', ({ h }) => h.gir],
  ['Up and down', ({ h }) => h.upAndDown],
  ['Sand save', ({ h }) => h.sandSave],
  ['Shots marked', ({ h }) => h.shots.length],
  ['Every stroke marked', ({ h }) => h.whole],
];
/** One row to a hole. */
export const holesCsv = (rounds: RoundFacts[]): string => table(HOLES, holesOf(rounds));

/** One row to a shot. The caddie's clubs are known by their ids, so `clubs` names those the player didn't hit in any of these rounds. */
export function shotsCsv(rounds: RoundFacts[], clubs: { id: string; name: string }[] = []): string {
  const rows = holesOf(rounds).flatMap((row) => row.h.shots.map((s, i): ShotRow => ({ ...row, s, n: i + 1 })));
  const names = new Map(clubs.map((c) => [c.id, c.name]));
  for (const { s } of rows) if (s.clubId && s.clubName) names.set(s.clubId, s.clubName);
  const columns: Column<ShotRow>[] = [
    ...ROUND,
    ['Hole', ({ h }) => h.number],
    ['Par', ({ h }) => h.par],
    ['Shot', ({ n }) => n],
    ['Marked at', ({ s }) => clock(s.at)],
    ['Club', ({ s }) => s.clubName],
    ['Swing', ({ s }) => s.size && SIZES[s.size]],
    ['Part of the game', ({ s }) => PARTS[s.part]],
    ['Played from', ({ s }) => s.lie && LIE_NAMES[s.lie]],
    ['Finished on', ({ s }) => s.after && AFTER[s.after]],
    ['Penalty strokes', ({ s }) => s.penalties],
    ['To the flag before (m)', ({ s }) => s.leftM],
    ['To the flag after (m)', ({ s }) => s.nextM],
    ['Length (m)', ({ s }) => s.lengthM],
    ['Length could be out by (m)', ({ s }) => s.unsureM],
    ['To the target (m)', ({ s }) => s.target?.distanceM],
    ['Past the target, minus is short (m)', ({ s }) => s.target?.longM],
    ['Right of the target, minus is left (m)', ({ s }) => s.target?.rightM],
    ['Climb, minus is downhill (m)', ({ s }) => s.climbM],
    ['Wind helping, minus is against (km/h)', ({ s }) => s.wind?.helpKmh],
    ['Wind from the left, minus is from the right (km/h)', ({ s }) => s.wind?.acrossKmh],
    ['Wind from', ({ s }) => s.wind && (s.wind.source === 'forecast' ? 'Forecast' : 'You')],
    ['Temperature (°C)', ({ s }) => s.tempC],
    ['Height above sea level (m)', ({ s }) => s.altitudeM],
    ['Caddie’s club', ({ s }) => s.advised && (names.get(s.advised.clubId) ?? 'No longer known')],
    ['Caddie’s swing', ({ s }) => s.advised && SIZES[s.advised.size]],
    // Over 0, one of the lengths on this hole is really two shots.
    ['Strokes on the hole not marked, putts apart', ({ h }) => h.unmarked],
  ];
  return table(columns, rows);
}
