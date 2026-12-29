/**
 * Where everything goes on the picture of a scorecard. Pure: it is given a way to measure words and gives back a list of
 * things to draw, so that tests can check that nothing overlaps or runs off the edge.
 *
 * It is 1080 wide because that is what phones and messaging apps keep. Filling a phone's screen it shows at just over a third
 * of that, so the smallest words, 28, come out at about 10 points.
 */
import type { Mark } from '../../round/onCard.ts';
import type { Cell, Picture } from './card.ts';

export const WIDTH = 1080;
export const LOOK = { page: '#f2f2f7', cell: '#ffffff', sum: '#ececf0', won: '#d8eedf', ink: '#000000', soft: '#5a5a60', line: '#d9d9de', board: '#0f4a2c', boardLine: 'rgba(255,255,255,0.24)', letter: '#ffd60a', onBoard: '#ffffff' } as const;

export type Weight = 400 | 600 | 700;
export type Measure = (text: string, size: number, weight: Weight) => number;
export type Op =
  /** `r` is one corner or all four, clockwise from the top left. */
  | { op: 'box'; x: number; y: number; w: number; h: number; r: number | [number, number, number, number]; fill?: string; stroke?: string; line?: number }
  /** `x` is the left, middle or right by `align`, and `y` the middle. `w` is how wide it comes out. */
  | { op: 'text'; text: string; x: number; y: number; size: number; weight: Weight; fill: string; align: 'left' | 'center' | 'right'; w: number }
  | { op: 'dot'; x: number; y: number; r: number; fill: string };
export interface Drawing {
  width: number;
  height: number;
  ops: Op[];
}

const SMALLEST = 24;
const M = 36;
const FULL = WIDTH - 2 * M;
const PAD = 40;
const CELL = 74;
const SUM = 110;
const NAME = FULL - 9 * CELL - SUM;

export function layOut(p: Picture, measure: Measure): Drawing {
  const ops: Op[] = [];
  /** Cuts a word off only when it won't fit at the smallest size. */
  const fit = (text: string, width: number, size: number, weight: Weight): { text: string; size: number; w: number } => {
    const wide = measure(text, size, weight);
    if (wide <= width) return { text, size, w: wide };
    let small = Math.max(SMALLEST, Math.floor((size * width) / wide));
    // Small letters are wider for their size than big ones.
    while (small > SMALLEST && measure(text, small, weight) > width) small--;
    let short = text;
    while (measure(short, small, weight) > width && short.length > 1) short = `${[...short.replace(/…$/, '')].slice(0, -1).join('').trimEnd()}…`;
    return { text: short, size: small, w: measure(short, small, weight) };
  };
  const put = (text: string, x: number, y: number, size: number, weight: Weight, fill: string, align: 'left' | 'center' | 'right', width: number): void => {
    if (text) ops.push({ op: 'text', x, y, weight, fill, align, ...fit(text, width, size, weight) });
  };
  /** Words over as many lines as they need, or as many as are allowed. A line too long for the last one is cut off. */
  const wrap = (text: string, width: number, size: number, weight: Weight, most = Infinity): string[] => {
    const lines: string[] = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && (lines.length === most || measure(longer, size, weight) <= width)) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines;
  };
  /** Gives back how far down it got. */
  const paragraph = (text: string, x: number, y: number, width: number, size: number, weight: Weight, fill: string, most?: number): number => {
    const step = Math.round(size * 1.22);
    const lines = wrap(text, width, size, weight, most);
    lines.forEach((line, i) => put(line, x, y + step * (i + 0.5), size, weight, fill, 'left', width));
    return y + step * lines.length;
  };

  let y = M;
  // ---- The board ----
  const board: Op = { op: 'box', x: M, y, w: FULL, h: 0, r: 52, fill: LOOK.board };
  ops.push(board);
  const left = M + PAD;
  const inside = FULL - 2 * PAD;
  y = paragraph(p.course, left, y + 34, inside, 52, 700, LOOK.onBoard, 2) + 4;
  y = paragraph(p.when, left, y, inside, 32, 400, LOOK.onBoard, 1);
  y = paragraph(p.about, left, y, inside, 32, 400, LOOK.onBoard, 2);
  if (p.stamp) {
    const words = fit(p.stamp, inside - 48, 30, 600);
    ops.push({ op: 'box', x: left, y: y + 16, w: words.w + 48, h: 54, r: 27, stroke: LOOK.letter, line: 3 });
    ops.push({ op: 'text', x: left + 24, y: y + 43, weight: 600, fill: LOOK.letter, align: 'left', ...words });
    y += 74;
  }
  if (p.head) y = paragraph(p.head, left, y + 18, inside, 46, 700, LOOK.letter, 2);
  y += 18;
  // One player has the board to themselves. With more, the card has to stay on one screen of a phone.
  const [big, least] = p.board.length < 3 ? [76, 116] : [58, 100];
  for (const s of p.board) {
    ops.push({ op: 'box', x: left, y, w: inside, h: 2, r: 0, fill: LOOK.boardLine });
    const main = fit(s.main, 430, big, 700);
    const width = inside - main.w - 28;
    const names = wrap(s.name, width, 42, 600, 2);
    const subs = s.sub ? wrap(s.sub, width, 31, 400, 2) : [];
    const tall = names.length * 50 + subs.length * 38;
    const h = Math.max(least, tall + 20);
    ops.push({ op: 'text', x: M + FULL - PAD, y: y + h / 2, weight: 700, fill: LOOK.letter, align: 'right', ...main });
    const top = y + (h - tall) / 2;
    names.forEach((n, i) => put(n, left, top + 50 * (i + 0.5), 42, 600, LOOK.onBoard, 'left', width));
    subs.forEach((n, i) => put(n, left, top + names.length * 50 + 38 * (i + 0.5), 31, 400, LOOK.onBoard, 'left', width));
    y += h;
  }
  y += 14;
  board.h = y - M;

  // ---- The card ----
  const col = (i: number): number => M + NAME + CELL * i;
  const sumX = col(9) + SUM / 2;
  for (const b of p.blocks) {
    y += 24;
    const top = y;
    const back: Op = { op: 'box', x: M, y: top, w: FULL, h: 0, r: 40, fill: LOOK.cell };
    const sums: Op = { op: 'box', x: col(9), y: top, w: SUM, h: 0, r: [0, 40, 40, 0], fill: LOOK.sum };
    ops.push(back);
    if (b.sum) ops.push(sums);
    ops.push({ op: 'box', x: M, y, w: FULL, h: 64, r: [40, 40, 0, 0], fill: LOOK.board });
    const row = (h: number, name: string, each: string[], sum: string, size: number, fill: string, weight: Weight): void => {
      put(name, M + 26, y + h / 2, 30, weight === 700 ? 700 : 400, fill, 'left', NAME - 34);
      each.forEach((v, i) => put(v, col(i) + CELL / 2, y + h / 2, size, weight, fill, 'center', CELL - 6));
      put(sum, sumX, y + h / 2, sum && /\d/.test(sum) ? size : 30, weight, fill, 'center', SUM - 12);
      y += h;
    };
    row(64, 'Hole', b.holes.map(String), b.sum, 34, LOOK.onBoard, 700);
    if (b.par) row(54, 'Par', b.par.each, b.sum && b.par.sum, 32, LOOK.ink, 400);
    if (b.index) row(46, 'Index', b.index, '', 28, LOOK.soft, 400);
    const dots = b.lines.some((l) => l.cells.some((c) => c.gets !== 0)) ? 16 : 0;
    const under = b.lines.some((l) => l.handicap || l.small || l.sum.under || l.cells.some((c) => c.under));
    b.lines.forEach((l, n) => {
      if (n || b.par || b.index) ops.push({ op: 'box', x: M, y, w: FULL, h: 2, r: 0, fill: LOOK.line });
      const names = wrap(l.name, NAME - 34, 34, 600, 2);
      const two = names.length > 1;
      // The scores stand in one line across with the name, and what is under them with the handicap.
      const middle = y + Math.max(46 + dots, two ? (under ? 72 : 52) : 0);
      const below = middle + 48;
      const h = (under ? below + 29 : middle + (two ? 52 : 46)) - y;
      names.forEach((x, i) => put(x, M + 26, middle + (two ? (under ? 40 * i - 36 : 40 * i - 20) : 0), 34, 600, LOOK.ink, 'left', NAME - 34));
      put(l.handicap, M + 26, below, 28, 400, LOOK.soft, 'left', 110);
      put(l.small, col(0) - 12, below, 28, 400, LOOK.soft, 'right', 96);
      l.cells.forEach((c, i) => cell(c, col(i), middle, below, y, h));
      put(l.sum.main, sumX, middle, 42, l.sum.whole ? 700 : 400, LOOK.ink, 'center', SUM - 14);
      put(l.sum.under, sumX, below, l.small ? 32 : 28, 400, LOOK.soft, 'center', SUM - 8);
      y += h;
    });
    back.h = y - top;
    sums.h = y - top;
  }
  function cell(c: Cell, x: number, middle: number, below: number, top: number, h: number): void {
    if (c.won) ops.push({ op: 'box', x: x + 3, y: top + 5, w: CELL - 6, h: h - 9, r: 16, fill: LOOK.won });
    const cx = x + CELL / 2;
    ring(c.mark, cx, middle);
    const number = /\d/.test(c.main);
    put(c.main, cx, middle, number ? 40 : 30, number ? 700 : 400, number ? LOOK.ink : LOOK.soft, 'center', c.mark ? 44 : 60);
    // Above the number. Beside it they could belong to the next hole.
    if (c.gets > 0 && c.gets < 5) for (let i = 0; i < c.gets; i++) ops.push({ op: 'dot', x: cx + (i - (c.gets - 1) / 2) * 13, y: middle - 42, r: 4, fill: LOOK.ink });
    else if (c.gets) put(c.gets > 0 ? String(c.gets) : `−${-c.gets}`, cx, middle - 45, SMALLEST, 600, LOOK.ink, 'center', 40);
    put(c.under, cx, below, c.won ? 28 : 32, 400, LOOK.soft, 'center', CELL - 4);
  }
  function ring(mark: Mark, x: number, at: number): void {
    if (!mark) return;
    const round = mark.startsWith('under');
    const draw = (half: number) => ops.push({ op: 'box', x: x - half, y: at - half, w: half * 2, h: half * 2, r: round ? half : 5, stroke: LOOK.ink, line: 2.5 });
    draw(24);
    if (mark.endsWith('two')) draw(30);
  }

  // ---- What the marks mean, and what is unofficial ----
  y += 18;
  for (const line of p.foot) y = paragraph(line, M + 14, y, FULL - 28, 28, 400, LOOK.soft) + 8;
  return { width: WIDTH, height: Math.ceil(y + 22), ops };
}
