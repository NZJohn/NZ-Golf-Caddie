/** Finds everything on the round screen that has an explanation, and where it is. */
import { THINGS, type Now, type Thing } from './things.ts';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Found {
  key: string;
  thing: Thing;
  el: Element;
  text: string;
  /** One for each line of words. None when it has to be scrolled to. */
  boxes: Box[];
}

export const across = (a: Box, b: Box): Box | null => {
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return r.right - r.left > 3 && r.bottom - r.top > 3 ? r : null;
};
export const around = (all: Box[]): Box => ({ left: Math.min(...all.map((b) => b.left)), top: Math.min(...all.map((b) => b.top)), right: Math.max(...all.map((b) => b.right)), bottom: Math.max(...all.map((b) => b.bottom)) });
export const holds = (b: Box, x: number, y: number, by = 0): boolean => x >= b.left - by && x <= b.right + by && y >= b.top - by && y <= b.bottom + by;
const middleOf = (b: Box): [number, number] => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};
/** The bar on the board is a good deal smaller than what catches a thumb there. */
const barOf = (el: Element): Box => {
  const b = boxOf(el);
  const [x, y] = [(b.left + b.right) / 2, b.top + parseFloat(getComputedStyle(el, '::before').top)];
  return { left: x - 30, right: x + 30, top: y - 6, bottom: y + 11 };
};
/** What the panel, the buttons and the bars leave of the map. */
const OVER_MAP = '.hole-panel, .map-top > *, .map-tools > *, .map-size, .explain-btn';

/** The words that can be seen in it, apart from those in another thing inside it. */
function wordsIn(el: Element, inner: Element[]): { text: string; at: { node: Text; from: number }[] } {
  const at: { node: Text; from: number }[] = [];
  let text = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const parent = n.parentElement!;
    if (!n.data || parent.closest('.sr') || !parent.checkVisibility({ visibilityProperty: true }) || inner.some((x) => x.contains(n))) continue;
    if (text && parent !== el && !/\s$/.test(text)) text += ' ';
    at.push({ node: n, from: text.length });
    text += n.data;
  }
  return { text, at };
}
/** Where the words from one letter to another are, a box for each line. */
function linesOf(at: { node: Text; from: number }[], start: number, end: number): Box[] {
  const lines: Box[] = [];
  for (const { node, from } of at) {
    const [a, b] = [Math.max(0, start - from), Math.min(node.length, end - from)];
    if (a >= b) continue;
    const range = document.createRange();
    range.setStart(node, a);
    range.setEnd(node, b);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      const same = lines.find((l) => Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > r.height / 2);
      if (same) Object.assign(same, around([same, r]));
      else lines.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
  }
  return lines;
}
const SENTENCE = /(?:[^.]|\.(?=\S))+\.?/g;

export function find(root: HTMLElement): Found[] {
  const all = THINGS.flatMap((thing) => [...root.querySelectorAll(thing.at)].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el, i) => ({ thing, el, i })));
  const scroller = root.querySelector('.hole-scroll');
  const seen = scroller && boxOf(scroller);
  const lies = root.querySelector('.advice-lies');
  /** What lies over the board: the lies, which stay put on a short screen, and the covers where a line doesn't fit. */
  const covers = [...root.querySelectorAll('.line-cover:not([hidden])'), ...(lies ? [lies] : [])].map((c) => ({ el: c, box: boxOf(c) }));
  const clips = new Map<Element, Box | null>();
  /** What the boxes round it leave of it, the one that scrolls left out. */
  const clip = (el: Element, box: Box): Box | null => {
    let b: Box | null = box;
    for (let p: Element | null = el; p && p !== root && b; p = p.parentElement) {
      if (p === scroller) continue;
      if (!clips.has(p)) clips.set(p, /visible/.test(getComputedStyle(p).overflowY) ? null : boxOf(p));
      const c = clips.get(p);
      if (c) b = across(b, c);
    }
    return b && across(b, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  };
  const over = [...root.querySelectorAll(OVER_MAP)].map(boxOf);
  const out: (Found & { rank: number; j: number })[] = [];
  for (const { thing, el, i } of all) {
    const pin = !!el.closest('.maplibregl-marker');
    const inner = all.filter((x) => x.el !== el && el.contains(x.el)).map((x) => x.el);
    const { text, at } = wordsIn(el, inner);
    const label = thing.label ? (el.getAttribute('aria-label') ?? text) : text;
    const parts = thing.sentences
      ? [...text.matchAll(SENTENCE)].filter((m) => /[^\s.,]/.test(m[0])).map((m) => ({ text: m[0].trim(), boxes: linesOf(at, m.index, m.index + m[0].length) }))
      : [{ text: label.replace(/[ \n]+/g, ' ').trim(), boxes: el.matches('.grab') ? [barOf(el)] : pin || el.matches('button, div, svg') ? [boxOf(el)] : linesOf(at, 0, text.length) }];
    parts.forEach((part, j) => {
      let boxes = part.boxes.map((b) => clip(el, b)).filter((b) => b !== null);
      // On the small board only the sign of it is left, with its words still there to be heard.
      const sign = !boxes.length && !j && el.querySelector('svg');
      if (sign) boxes = [clip(sign, boxOf(sign))].filter((b) => b !== null);
      if (!boxes.length) return;
      // Under the board, or under a button, it isn't there to be seen.
      if (pin && over.some((o) => holds(o, ...middleOf(boxes[0]!)))) return;
      if (seen && scroller!.contains(el)) {
        boxes = boxes.map((b) => across(b, seen)).filter((b) => b !== null);
        for (const c of covers) if (!c.el.contains(el)) boxes = boxes.map((b) => (across(b, c.box) ? across(b, b.top < c.box.top ? { ...b, bottom: c.box.top } : { ...b, top: c.box.bottom }) : b)).filter((b) => b !== null);
      }
      out.push({ key: `${thing.id}/${i}/${j}`, thing, el, text: part.text, boxes, j, rank: el.closest('.map-top') ? 0 : el.closest('.map-tools, .map-size') ? 1 : el.closest('.hole-panel') ? 3 : 2 });
    });
  }
  return out.sort((a, b) => a.rank - b.rank || (a.el === b.el ? a.j - b.j : a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}
/** The smallest thing under a finger, or the nearest one within `reach` of it. */
export function under(all: Found[], x: number, y: number, reach: number): Found | null {
  const area = (b: Box) => (b.right - b.left) * (b.bottom - b.top);
  const size = (f: Found) => f.boxes.reduce((s, b) => s + area(b), 0);
  const hit = all.filter((f) => f.boxes.some((b) => holds(b, x, y)));
  if (hit.length) return hit.reduce((a, b) => (size(b) < size(a) ? b : a));
  // Beside the words, in the block they are in.
  const block = all.filter((f) => f.boxes.length && !f.el.closest('.map') && holds(boxOf(f.el), x, y));
  if (block.length) return block.reduce((a, b) => (area(boxOf(b.el)) < area(boxOf(a.el)) ? b : a));
  const off = (b: Box) => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
  const near = all.map((f) => ({ f, d: Math.min(...f.boxes.map(off)) })).filter((n) => n.d <= reach);
  return near.length ? near.reduce((a, b) => (b.d < a.d ? b : a)).f : null;
}
/** The part of the map that can be seen between the bars and the board. */
export function mapBox(root: HTMLElement): Box | null {
  const map = root.querySelector('.map');
  const panel = root.querySelector('.hole-panel');
  if (!map || !panel) return null;
  const [m, p] = [boxOf(map), boxOf(panel)];
  // Beside the map on a wide screen, and over the bottom of it on a phone.
  return across(m, p.left > m.left + 40 ? { ...m, right: Math.min(m.right, p.left) } : { ...m, bottom: Math.min(m.bottom, p.top) });
}
/** What the words need to know about the rest of the screen. */
export const nowOf = (root: HTMLElement, strict: boolean): Now => ({
  strict,
  practice: root.dataset.practice !== undefined,
  measuring: !!root.querySelector('.round-strip.spread'),
  photo: root.querySelector<HTMLElement>('.map')?.dataset.look !== 'drawn',
  board: (root.querySelector('.sign.advice')?.textContent ?? '').replace(/\s+/g, ' '),
});
