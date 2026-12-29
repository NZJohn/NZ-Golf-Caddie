import { describe, expect, it } from 'vitest';
import { holesCsv, shotsCsv } from '../src/stats/csv.ts';
import type { HoleFact, RoundFacts, ShotFact } from '../src/stats/types.ts';
import { madePlayer, madeRounds } from './madeRounds.ts';

/** Reads a file as a spreadsheet does (RFC 4180), and gives each row by its headings. */
function read(file: string): { headings: string[]; rows: Record<string, string>[] } {
  expect(file.charCodeAt(0), 'the mark for UTF-8, once').toBe(0xfeff);
  expect(file.lastIndexOf('\uFEFF')).toBe(0);
  expect(file.endsWith('\r\n')).toBe(true);
  const lines: string[][] = [[]];
  let text = '';
  let quoted = false;
  for (let i = 1; i < file.length; i++) {
    const c = file[i]!;
    if (quoted) {
      if (c !== '"') text += c;
      else if (file[i + 1] === '"') (text += '"'), i++;
      else quoted = false;
    } else if (c === '"') {
      expect(text, 'a quote only opens a cell').toBe('');
      quoted = true;
    } else if (c === ',') lines.at(-1)!.push(text), (text = '');
    else if (c === '\r') {
      expect(file[++i], 'CR is always with LF').toBe('\n');
      lines.at(-1)!.push(text);
      text = '';
      lines.push([]);
    } else {
      expect(c).not.toBe('\n');
      text += c;
    }
  }
  expect(quoted).toBe(false);
  expect(lines.pop()).toEqual([]);
  const [headings, ...rows] = lines as [string[], ...string[][]];
  for (const r of rows) expect(r).toHaveLength(headings.length);
  return { headings, rows: rows.map((r) => Object.fromEntries(headings.map((h, i) => [h, r[i]!]))) };
}

const shot = (more: Partial<ShotFact> = {}): ShotFact => ({
  id: 's', at: new Date(2026, 11, 5, 9, 7).getTime(), clubId: 'a', clubName: '7-iron', size: 'threeQuarter', lie: 'lightRough', after: 'greensideBunker', leftM: 131.4, nextM: 20, lengthM: 118.2, unsureM: 3.1,
  target: { distanceM: 130, longM: -11.8, rightM: -4.5 }, climbM: -2.5, wind: { helpKmh: -14, acrossKmh: 3.2, source: 'player' }, tempC: 0, altitudeM: 310, part: 'approach', advised: { clubId: 'b', size: 'full' }, penalties: 0, ...more,
});
const hole = (more: Partial<HoleFact> = {}): HoleFact => ({
  key: 'h1', holeId: 'h1', number: 1, par: 4, strokeIndex: 7, lengthM: 352.5, strokes: 5, pickedUp: false, putts: 2, penalties: 0, gets: 1, gir: false, fairway: 'left', upAndDown: null, sandSave: false, whole: true, toGreen: true, unmarked: 0, flag: 'guess', shots: [shot()], ...more,
});
const round = (more: Partial<RoundFacts> = {}): RoundFacts => ({
  id: 'r', version: 1, madeFrom: '', courseId: 'c', courseName: 'Paper Links', startedAt: new Date(2026, 11, 5, 9, 5).getTime(), competition: true, format: 'stableford',
  tees: { cardId: 'w', name: 'White', gender: 'men', rating: null, slope: null }, handicapIndex: null, courseHandicap: null, bagId: null, layout: 'front', holes: [hole()], strokes: 5, par: 4, putts: 2, missing: [], ...more,
});

describe('a table of holes', () => {
  it('has a row to a hole, in plain words', () => {
    const { rows } = read(holesCsv([round()]));
    expect(rows).toEqual([{
      Date: '2026-12-05', Started: '09:05', Course: 'Paper Links', Tees: 'White', Competition: 'Yes', Format: 'Stableford', 'Round of': 'Front nine', 'Order played': '1', Hole: '1', Par: '4', 'Stroke index': '7',
      'Hole length (m)': '352.5', Score: '5', 'Over par': '1', 'Picked up': 'No', 'Handicap strokes received': '1', Putts: '2', 'Penalty strokes': '0', Fairway: 'Missed left', 'Green in regulation': 'No', 'Up and down': '', 'Sand save': 'No',
      'Shots marked': '1', 'Every stroke marked': 'Yes',
    }]);
  });
  it('leaves a cell empty where nothing is known, and never says 0', () => {
    const [r] = read(holesCsv([round({ holes: [hole({ strokes: null, par: null, putts: null, gir: null, fairway: null, sandSave: null, strokeIndex: null, lengthM: null, shots: [] })], tees: { cardId: null, name: null, gender: 'men', rating: null, slope: null } })])).rows;
    for (const h of ['Tees', 'Par', 'Stroke index', 'Hole length (m)', 'Score', 'Over par', 'Putts', 'Penalty strokes', 'Fairway', 'Green in regulation', 'Up and down', 'Sand save']) expect(r![h], h).toBe('');
  });
  it('goes from the oldest round to the newest, each from its first hole', () => {
    const at = (month: number) => new Date(2026, month, 5, 9).getTime();
    const holes = [hole({ number: 10 }), hole({ number: 1 })];
    const { rows } = read(holesCsv([round({ startedAt: at(5), holes }), round({ startedAt: at(1), holes: [hole({ number: 3 })], layout: '3,7' })]));
    expect(rows.map((r) => [r.Date, r['Order played'], r.Hole])).toEqual([['2026-02-05', '1', '3'], ['2026-06-05', '1', '10'], ['2026-06-05', '2', '1']]);
    expect(rows[0]!['Round of']).toBe('Holes 3, 7');
  });
});

describe('a table of shots', () => {
  it('has a row to a shot, with the units in the headings', () => {
    const { rows } = read(shotsCsv([round()], [{ id: 'b', name: '6-iron' }]));
    expect(rows).toEqual([{
      Date: '2026-12-05', Started: '09:05', Course: 'Paper Links', Tees: 'White', Competition: 'Yes', Hole: '1', Par: '4', Shot: '1', 'Marked at': '09:07', Club: '7-iron', Swing: '¾', 'Part of the game': 'Approach',
      'Played from': 'Light rough', 'Finished on': 'Greenside bunker', 'Penalty strokes': '0', 'To the flag before (m)': '131.4', 'To the flag after (m)': '20', 'Length (m)': '118.2', 'Length could be out by (m)': '3.1',
      'To the target (m)': '130', 'Past the target, minus is short (m)': '-11.8', 'Right of the target, minus is left (m)': '-4.5', 'Climb, minus is downhill (m)': '-2.5', 'Wind helping, minus is against (km/h)': '-14',
      'Wind from the left, minus is from the right (km/h)': '3.2', 'Wind from': 'You', 'Temperature (°C)': '0', 'Height above sea level (m)': '310', 'Caddie’s club': '6-iron', 'Caddie’s swing': 'Full', 'Strokes on the hole not marked, putts apart': '0',
    }]);
  });
  it('names the caddie’s club by the player’s own shots, by the bag, or not at all', () => {
    const says = (holes: HoleFact[], clubs?: { id: string; name: string }[]) => read(shotsCsv([round({ holes })], clubs)).rows.map((r) => r['Caddie’s club']);
    expect(says([hole({ shots: [shot(), shot({ clubId: 'b', clubName: 'Old 6-iron', advised: null })] })])).toEqual(['Old 6-iron', '']);
    expect(says([hole()], [{ id: 'z', name: 'Driver' }])).toEqual(['No longer known']);
  });
});

describe('text that came from people', () => {
  const course = (courseName: string) => holesCsv([round({ courseName })]);
  it('comes through whole', () => {
    for (const name of ['Ōtaki, Links; 9 holes', 'The "Old" Course', '"', 'Wānaka ⛳']) expect(read(course(name)).rows[0]!.Course).toBe(name);
    expect(read(course(' Two\r\nlines\tand\u0000 more ')).rows[0]!.Course).toBe('Two lines and more');
  });
  it('is never a formula', () => {
    for (const name of ['=1+1', '+64 3 443', '-2', '@SUM(A1)', '\t=1+1', '\r\n=1+1', '  =HYPERLINK("http://a.b","x")', '＝1+1']) {
      const { Course } = read(course(name)).rows[0]!;
      expect(Course, name).toMatch(/^'[^\s]/);
    }
    expect(read(shotsCsv([round({ holes: [hole({ shots: [shot({ clubName: '=cmd|a' })] })] })])).rows[0]!.Club).toBe('\'=cmd|a');
    // Only text. A minus in front of a number is a number.
    expect(read(shotsCsv([round()])).rows[0]!['Climb, minus is downhill (m)']).toBe('-2.5');
  });
});

it('a whole season reads back as it was, with only headings for no rounds', () => {
  const facts = madeRounds(madePlayer(18), 4, 'csv', { forgets: 0.1, competitions: 0.5 }).map((r) => r.facts);
  const holes = read(holesCsv(facts));
  const shots = read(shotsCsv(facts));
  expect(holes.rows).toHaveLength(72);
  expect(shots.rows).toHaveLength(facts.flatMap((f) => f.holes.flatMap((h) => h.shots)).length);
  expect(new Set(shots.rows.map((r) => r.Shot))).toContain('5');
  const total = (rows: Record<string, string>[], what: string) => rows.reduce((n, r) => n + Number(r[what]), 0);
  expect(total(holes.rows, 'Putts')).toBe(facts.flatMap((f) => f.holes).reduce((n, h) => n + (h.putts ?? 0), 0));
  expect(shots.rows.some((r) => r['Caddie’s club'] === 'No longer known')).toBe(false);
  expect(shots.headings.every((h) => !/^[a-z]|_|[A-Z][a-z]+[A-Z]/.test(h))).toBe(true);
  expect(read(holesCsv([]))).toEqual({ headings: holes.headings, rows: [] });
  expect(read(shotsCsv([])).rows).toEqual([]);
});
