import { describe, expect, it } from 'vitest';
import { stamp } from '../src/round/competition.ts';
import type { Format, Player, Round, RoundEvent, RoundState } from '../src/round/types.ts';
import { inWords, ownName, pictureOf, type Names } from '../src/ui/share/card.ts';
import { fileName } from '../src/ui/share/fileName.ts';
import { layOut, WIDTH, type Measure, type Op } from '../src/ui/share/layout.ts';
import { card, holes, PARS, INDEX, played, player, round, twice } from './roundHelp.ts';

const NAMES: Names = { me: '', others: true };
/** A little wider than the real letters. The browser tests measure those. */
const measure: Measure = (text, size, weight) => [...text].reduce((w, c) => w + (/[\d]/.test(c) ? 0.65 : /[ilj.,’'() ]/.test(c) ? 0.35 : /[mwMW—]/.test(c) ? 0.95 : 0.6) * size, 0) * (weight === 400 ? 0.95 : 1);

type Box = { what: string; x0: number; x1: number; y0: number; y1: number };
const boxOf = (o: Extract<Op, { op: 'text' }>): Box => {
  const x0 = o.align === 'left' ? o.x : o.align === 'right' ? o.x - o.w : o.x - o.w / 2;
  return { what: o.text, x0, x1: x0 + o.w, y0: o.y - o.size * 0.4, y1: o.y + o.size * 0.4 };
};
/** Everything wrong with where things are. */
function faults(state: RoundState, names = NAMES, mark = null as ReturnType<typeof stamp>): string[] {
  const d = layOut(pictureOf(state, mark, names), measure);
  const texts = d.ops.filter((o) => o.op === 'text');
  const boxes = texts.map(boxOf);
  const out = boxes.filter((b) => b.x0 < 40 || b.x1 > WIDTH - 40 || b.y0 < 36 || b.y1 > d.height - 10).map((b) => `off the edge: ${b.what}`);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5) out.push(`${a.what} over ${b.what}`);
  }));
  for (const o of texts) if (o.size < 24) out.push(`too small: ${o.text}`);
  for (const o of d.ops) if (o.op === 'box' && (o.x < 0 || o.x + o.w > WIDTH || o.y + o.h > d.height)) out.push(`box off the edge at ${o.x},${o.y}`);
  return out;
}

const MINE = [5, 6, 3, 6, 5, 4, 4, 5, 6, 5, 4, 5, 6, 5, 6, 3, 4, 6];
const FOUR: Player[] = [player('Ana', 16, { name: 'Me' }), player('Hinemoa', 28), player('Bartholomew Featherstone', 9), player('Wwwwwwwwwwwwwwwwwwwwwwww', null)];
const scores = (r: Round) => Object.fromEntries(r.players.map((p, n) => [p.id, r.holes.map((_, i) => Math.max(1, MINE[i % 18]! + ((i * 7 + n * 5) % 5) - 2))]));
const all = (over: Partial<Round>): RoundState => {
  const r = round(over);
  return played(r, scores(r), [{ kind: 'finish' }]);
};

describe('the picture of a scorecard', () => {
  it('nothing overlaps or runs off, for every format, number of players and number of holes', () => {
    const cards = [card(), card({ id: 'red', tee: 'Red', pars: PARS.map((p) => p + (p === 4 ? 1 : 0)), index: [...INDEX].reverse() })];
    for (const format of ['stroke', 'stableford', 'match', 'skins', 'ambrose'] as Format[])
      for (let n = 1; n <= 4; n++)
        for (const list of [holes(), holes(9), holes(9, 10), twice(1), twice(10), holes(18).slice(0, 14), holes(6)])
          for (const net of [true, false])
            for (const names of [NAMES, { me: 'Alexandrina Wigglesworth', others: false }]) {
              const players = FOUR.slice(0, n).map((p, i) => ({ ...p, cardId: i === 1 ? 'red' : 'white' }));
              const state = all({ format, net, players, holes: list, cards, courseName: 'Castle Hill Golf Course (9-hole rustic) and Function Centre', practice: n === 3 });
              expect(faults(state, names), `${format}, ${n} players, ${list.length} holes`).toEqual([]);
            }
  });
  it('copes with no scorecard, no scores, high scores and picking up', () => {
    const bare = round({ players: FOUR.map((p) => ({ ...p, cardId: null })), cards: [], net: false });
    expect(faults(played(bare, {}))).toEqual([]);
    const p = pictureOf(played(bare, { Ana: [14, 'x', 12] }), null, NAMES);
    expect(p.blocks[0]).toMatchObject({ par: null, index: null });
    expect(p.foot.join(' ')).toMatch(/There was no scorecard, so par isn’t shown/);
    expect(p.blocks[0]!.lines[0]!.cells.slice(0, 4).map((c) => c.main)).toEqual(['14', 'Up', '12', '–']);
    expect(p.foot.join(' ')).toMatch(/“Up” is a hole picked up/);
    expect(faults(played(bare, { Ana: [14, 'x', 12] }))).toEqual([]);
  });
  it('has the same numbers as the card on the screen', () => {
    const r = round({ format: 'stableford', players: [player('Ana', 16)] });
    const p = pictureOf(played(r, { Ana: MINE }, [{ kind: 'finish' }]), null, { me: 'Ana', others: true });
    expect(p.board).toEqual([{ name: 'Ana', main: '35 points', sub: '88 strokes, +17' }]);
    expect(p.about).toBe('18 holes, Stableford, White tees');
    expect(p.blocks.map((b) => [b.sum, b.par!.sum, b.lines[0]!.sum.main, b.lines[0]!.sum.under])).toEqual([['Out', '36', '44', '18'], ['In', '35', '44', '17']]);
    const one = p.blocks[0]!.lines[0]!.cells[1]!;
    expect(one).toEqual({ main: '6', mark: 'over two', gets: 1, under: '1', won: false });
    expect(p.blocks.flatMap((b) => b.lines[0]!.cells).reduce((a, c) => a + Number(c.under), 0)).toBe(35);
    expect(p.blocks[0]!.lines[0]).toMatchObject({ handicap: '(16)', small: 'points' });
  });
  it('a nine has one row and a total, and nine twice says which is which by its rows', () => {
    const nine = pictureOf(all({ holes: holes(9, 10) }), null, NAMES);
    expect(nine.blocks.map((b) => [b.sum, b.holes[0], b.holes.length])).toEqual([['Total', 10, 9]]);
    const again = pictureOf(all({ holes: twice(1) }), null, NAMES);
    expect(again.blocks.map((b) => [b.sum, b.holes[0]])).toEqual([['Out', 1], ['In', 1]]);
  });
});

describe('whose names are on it', () => {
  const r = round({ format: 'match', net: false, players: [player('Ana', null, { name: 'Me' }), player('Ben')] });
  const state = played(r, { Ana: MINE, Ben: MINE.map((v) => v + 1) }, [{ kind: 'finish' }]);
  const text = (names: Names) => JSON.stringify(pictureOf(state, null, names));

  it('never says "You", because someone else reads it', () => {
    expect(pictureOf(state, null, NAMES).head).toBe('I won 10 and 8');
    expect(text(NAMES)).not.toMatch(/\byou\b/i);
    expect(pictureOf(state, null, { me: 'Ana', others: true }).head).toBe('Ana won 10 and 8');
    const stopped = pictureOf(played(r, { Ana: [4, 4], Ben: [5, 5] }, [{ kind: 'finish' }]), null, NAMES);
    expect(stopped.head).toBe('I was 2 up when play stopped, 16 to play');
  });
  it('leaves the others off when asked, everywhere on it', () => {
    const off = { me: 'Ana', others: false };
    expect(text(off)).not.toMatch(/Ben/);
    expect(pictureOf(state, null, off).board.map((b) => b.name)).toEqual(['Ana', 'Player 2']);
    expect(inWords(pictureOf(state, null, off))).toMatch(/^Scorecard, Tarn Links, .*Ana won 10 and 8\. Ana: 88, \+17\. Player 2: 106/);
    const team = all({ format: 'ambrose', players: FOUR });
    expect(JSON.stringify(pictureOf(team, null, off))).not.toMatch(/Hinemoa|Bartholomew|Www/);
    expect(pictureOf(team, null, off).board[0]!.name).toBe('Ana and 3 others');
    expect(pictureOf(team, null, off).blocks[0]!.lines[0]!.name).toBe('Team');
  });
  it('starts with the name they gave themselves', () => {
    expect(ownName(state)).toBe('');
    expect(ownName(all({ players: [player('Ana', null, { name: ' Aroha ' })] }))).toBe('Aroha');
  });
});

describe('what it admits to', () => {
  it('is stamped after a competition, with any time the advice was back on', () => {
    const r = round({ competition: true, net: false });
    const kinds = ['finish', 'resume', 'finish'] as const;
    const events = kinds.map((kind, i) => ({ kind, id: `f${i}`, roundId: 'r', n: i + 1, at: Date.UTC(2026, 11, 28, 1, i * 10) }) as RoundEvent);
    const p = pictureOf(played(r, { Ana: MINE }, [{ kind: 'finish' }]), stamp(r, events), NAMES);
    expect(p.stamp).toBe('Played in competition mode');
    expect(p.foot.join(' ')).toMatch(/The round was finished at .* and carried on with at .*In between, the app’s advice was on\./);
    expect(faults(played(r, { Ana: MINE }), NAMES, stamp(r, events))).toEqual([]);
    expect(inWords(p)).toContain('Played in competition mode');
  });
  it('says when it was practice, and that handicaps are unofficial', () => {
    expect(pictureOf(all({ practice: true }), null, NAMES).stamp).toBe('Practice round, not played on the course');
    expect(pictureOf(all({}), null, NAMES).foot.join(' ')).toContain('Handicaps, net scores and points here are unofficial.');
    expect(pictureOf(all({ net: false }), null, NAMES).foot.join(' ')).not.toContain('unofficial');
  });
});

describe('what the files are called', () => {
  const at = new Date(2026, 11, 28, 9).getTime();
  it('has the course and the day it was played, in letters any computer takes', () => {
    expect(fileName('golf-card', 'png', { courseId: 'wanaka-golf-club', startedAt: at })).toBe('golf-card-2026-12-28-wanaka-golf-club.png');
    expect(fileName('golf-rounds', 'json', undefined, new Date(2027, 0, 3, 23, 59))).toBe('golf-rounds-2027-01-03.json');
  });
  it('drops what Windows won’t have, and never runs too long', () => {
    for (const courseId of ['Wānaka: “Back” 9/18?', '..\\..\\CON', 'a|b<c>*"', 'x'.repeat(300), 'пример', ''])
      expect(fileName('golf-holes', 'csv', { courseId, startedAt: at })).toMatch(/^golf-holes-2026-12-28(-[a-z0-9]+)*\.csv$/);
    expect(fileName('golf-holes', 'csv', { courseId: 'Wānaka: “Back” 9/18?', startedAt: at })).toBe('golf-holes-2026-12-28-wanaka-back-9-18.csv');
    expect(fileName('golf-holes', 'csv', { courseId: 'x'.repeat(300), startedAt: at }).length).toBeLessThan(100);
  });
});
