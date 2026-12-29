/**
 * The green panel of the round screen. It has two sizes, and the map gets the rest: small, with the club, how far, what to do next
 * and the big button only, which is what everyone starts with, or all of it. On a wide screen the small one is a card in the corner of a map that covers both halves.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Tool, useEdges } from '../courses/board.tsx';

type Ref = RefObject<HTMLElement | null>;

const KEY = 'golf-caddie-big-map';
const isSmall = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
};
const remember = (small: boolean): void => {
  try {
    localStorage.setItem(KEY, small ? '1' : '0');
  } catch {
    // Storage is blocked or full. It still holds until the app is closed.
  }
};
const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A finger that has gone this far is dragging, and not tapping. A glove rocks a good few pixels in a tap. */
const DRAG_PX = 9;
/** Pixels a millisecond. Faster than this when it lets go, the way it was going counts and not how far it got. */
const FLICK = 0.35;
const SLIDE_MS = 240;
/** About how tall the small panel is, until it has been seen. */
const SMALL_PX = 235;

interface Drag {
  id: number;
  x: number;
  y: number;
  /** How tall the panel was, and which size, when the finger went down. */
  height: number;
  small: boolean;
  going: boolean;
  /** The last few places it was, for how fast it goes. */
  trail: { y: number; t: number }[];
}

export function usePanel(area: Ref, panel: Ref, side: boolean) {
  const [small, setSmall] = useState(isSmall);
  /** Goes up when the panel has its new size, and again when the slide to it is over. */
  const [turns, setTurns] = useState(0);
  /** While a finger or the slide has hold of the panel, the map mustn't go after every size on the way. */
  const moving = useRef(false);
  const edges = useEdges(area, panel, side, 1, moving, turns);
  const hold = (on: boolean) => {
    moving.current = on;
    panel.current?.toggleAttribute('data-moving', on);
  };

  const slideFrom = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = panel.current!;
    const from = slideFrom.current;
    slideFrom.current = null;
    const to = el.offsetHeight;
    if (from === null || Math.abs(from - to) < 2 || still()) return;
    hold(true);
    const slide = el.animate([{ height: `${from}px`, maxHeight: 'none' }, { height: `${to}px`, maxHeight: 'none' }], { duration: SLIDE_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    slide.onfinish = () => {
      hold(false);
      setTurns((n) => n + 1);
    };
    return () => {
      slide.onfinish = null;
      slide.cancel();
      hold(false);
    };
  }, [turns]);

  const settle = useCallback(
    (to: boolean, was: boolean) => {
      const el = panel.current!;
      slideFrom.current = side ? null : el.offsetHeight;
      el.style.height = el.style.maxHeight = '';
      hold(false);
      setSmall(to);
      setTurns((n) => n + 1);
      if (to === was) return;
      remember(to);
      announce(to ? 'Bigger map. The club and the distance are under it.' : 'The whole board.');
    },
    [side],
  );
  const toggle = () => settle(!small, small);

  // ---- Dragging ----

  const drag = useRef<Drag | null>(null);
  const dragged = useRef(-Infinity);
  const least = useRef(SMALL_PX);
  useEffect(() => {
    if (small && !drag.current) least.current = panel.current!.offsetHeight;
  }, [small, turns]);
  // Another way up, or the phone folded, in the middle of one.
  useEffect(() => {
    if (!drag.current?.going) return void (drag.current = null);
    const { small: was } = drag.current;
    drag.current = null;
    settle(was, was);
  }, [side]);

  const down = (e: PointerEvent) => {
    if (side || !e.isPrimary || e.button || drag.current) return;
    if (!(e.target as Element).closest(small ? '.grab, .hole-scroll' : '.grab, .hole-board > header')) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, height: panel.current!.offsetHeight, small, going: false, trail: [] };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    const el = panel.current!;
    const by = e.clientY - d.y;
    if (!d.going) {
      if (Math.abs(by) < DRAG_PX || Math.abs(by) < Math.abs(e.clientX - d.x)) return;
      d.going = true;
      hold(true);
      el.getAnimations().forEach((a) => a.cancel());
      el.setPointerCapture(e.pointerId);
      el.style.maxHeight = 'none';
    }
    d.trail = [...d.trail.filter((p) => e.timeStamp - p.t < 90), { y: e.clientY, t: e.timeStamp }];
    const [low, high] = [least.current, area.current!.offsetHeight * 0.72];
    const height = Math.max(low, Math.min(high, d.height - by));
    el.style.height = `${height}px`;
    // It turns into what it will be, so letting go holds no surprise.
    setSmall(height < (low + high) / 2);
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    if (!d.going) return;
    dragged.current = e.timeStamp;
    if (e.type === 'pointercancel') return settle(d.small, d.small);
    const [first, last] = [d.trail[0]!, d.trail.at(-1)!];
    // One that stopped before it let go wasn't a flick.
    const speed = e.timeStamp - last.t > 90 ? 0 : (last.y - first.y) / Math.max(1, last.t - first.t);
    settle(Math.abs(speed) > FLICK ? speed > 0 : small, d.small);
  };
  /** The end of a drag on a button in the header is no tap on it. */
  const click = (e: React.MouseEvent) => {
    if (e.timeStamp - dragged.current > 400) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return { small, edges, toggle, turns, moving, on: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onClickCapture: click } };
}

/** The tab at the top of the panel, to tap or to drag. */
export const Grab = ({ small, onTap }: { small: boolean; onTap: () => void }) => (
  <button className="grab" onClick={onTap}>
    <span>
      {small ? 'More' : 'Bigger map'}
      <Icon name={small ? 'up' : 'down'} />
    </span>
  </button>
);

export const SizeTool = ({ small, onTap }: { small: boolean; onTap: () => void }) => (
  <Tool icon={small ? 'smaller' : 'bigger'} text={small ? 'More' : 'Bigger'} label={small ? 'More: a smaller map and the whole board' : 'Bigger map'} onClick={onTap} />
);

/** Room for the word that says there is more. */
const SIGN_PX = 22;
/** What a golfer needs most. The word gives up its place for these, and then only the bar at the side says so. */
const NEEDED = '.sign-club, .sign-swing, .sign-plays b, .short-run b, .lie-now, .reading dd';

/**
 * No line of the board is ever cut across its letters. One that doesn't fit is left out whole. A word in its place says that
 * there is more, and so does a bar at the side, like the ones phones only show while something scrolls.
 */
export function WholeLines({ scroller, moving, turns }: { scroller: RefObject<HTMLElement | null>; moving: RefObject<boolean>; turns: number }) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scroller.current!;
    let scrolling = 0;
    const look = () => {
      if (moving.current || scrolling) return;
      top.current!.hidden = bottom.current!.hidden = bar.current!.hidden = true;
      if (el.scrollHeight <= el.clientHeight + 1) return;
      const box = el.getBoundingClientRect();
      const lies = el.querySelector('.lie-now');
      const at = lies?.getBoundingClientRect();
      // On a short phone the lies stay at the bottom, over the end of the words. Their own edge is a soft one, a few pixels deep.
      const held = !!at && getComputedStyle(lies!).position === 'sticky' && at.bottom > box.bottom - 2;
      const foot = held ? at.top + 4 : box.bottom;
      const lines = linesOf(el, held ? lies! : null);
      const more = lines.some((r) => r.bottom > foot + 1);
      let end = more ? whole(lines, foot, 'top') : foot;
      if (foot - end < SIGN_PX && more) {
        const room = whole(lines, foot - SIGN_PX, 'top');
        const lost = [...el.querySelectorAll(NEEDED)].some((x) => {
          const { bottom } = x.getClientRects()[0] ?? box;
          return x.getClientRects().length > 0 && bottom > room + 1 && bottom <= end + 1;
        });
        if (!lost) end = room;
      }
      const start = el.scrollTop > 1 ? whole(lines, box.top, 'bottom') : box.top;
      const { left, width } = el.firstElementChild!.getBoundingClientRect();
      const all = el.parentElement!;
      const panel = all.getBoundingClientRect();
      const put = (it: HTMLElement, from: number, to: number, x = left, wide = width) => {
        it.hidden = to - from < 1;
        Object.assign(it.style, { top: `${from - panel.top - all.clientTop}px`, height: `${to - from}px`, left: `${x - panel.left - all.clientLeft}px`, width: `${wide}px` });
      };
      put(bottom.current!, Math.max(box.top, end), foot);
      bottom.current!.toggleAttribute('data-word', foot - end >= SIGN_PX - 2);
      put(top.current!, box.top, start);
      if (!more && el.scrollTop <= 1) return;
      // Clear of the round corner at the top.
      const long = box.height - 30;
      const from = box.top + 24 + (long * el.scrollTop) / el.scrollHeight;
      put(bar.current!, from, from + (long * el.clientHeight) / el.scrollHeight, left + width + 2, 4);
    };
    const scrolled = () => {
      top.current!.hidden = bottom.current!.hidden = bar.current!.hidden = true;
      window.clearTimeout(scrolling);
      scrolling = window.setTimeout(() => ((scrolling = 0), look()), 140);
    };
    look();
    const size = new ResizeObserver(look);
    size.observe(el);
    size.observe(el.firstElementChild!);
    const words = new MutationObserver(look);
    words.observe(el, { subtree: true, childList: true, characterData: true });
    el.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      size.disconnect();
      words.disconnect();
      window.clearTimeout(scrolling);
      el.removeEventListener('scroll', scrolled);
    };
  }, [turns]);
  return (
    <>
      <div className="line-cover" ref={top} hidden aria-hidden />
      <div className="line-cover more-below" ref={bottom} hidden aria-hidden onClick={() => scroller.current!.scrollBy({ top: scroller.current!.clientHeight * 0.7, behavior: still() ? 'instant' : 'smooth' })}>
        <span>More</span>
      </div>
      <div className="more-bar" ref={bar} hidden aria-hidden />
    </>
  );
}

interface Line {
  top: number;
  bottom: number;
}
/** Where the letters of every line are, and every button, which is no good in half either. */
function linesOf(el: HTMLElement, not: Element | null): Line[] {
  const out: Line[] = [];
  const range = document.createRange();
  const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    if (!n.nodeValue!.trim() || n.parentElement!.closest('.sr') || not?.contains(n)) continue;
    range.selectNodeContents(n);
    // A line has air above its tallest letters, and hardly any under a g.
    for (const r of range.getClientRects()) if (r.width > 1) out.push({ top: r.top + r.height * 0.15, bottom: r.bottom - r.height * 0.02 });
  }
  for (const b of el.querySelectorAll('button, svg.short-side')) if (!not?.contains(b)) out.push(b.getBoundingClientRect());
  return out.filter((r) => r.bottom - r.top > 1);
}
/** Moves an edge until nothing lies across it: up to the top of what does, or down to its bottom. */
function whole(lines: Line[], edge: number, to: 'top' | 'bottom'): number {
  for (;;) {
    const across = lines.find((r) => r.top < edge - 0.5 && r.bottom > edge + 0.5);
    if (!across) return edge;
    edge = across[to];
  }
}
