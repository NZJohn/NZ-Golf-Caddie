import { useLayoutEffect, useRef, type RefObject } from 'react';
import { cameFrom } from '../route.ts';

/** The first row in view, and how far down the screen it was. Rows survive folding better than a scroll position does. */
const places = new Map<string, { row: string; top: number }>();
/** Below the bar and the search box. */
const TOP = 125;

/**
 * Keeps a long screen's place while the player is somewhere else, for rows marked `data-row`.
 * `address` is the screen's own. It goes back to its place when coming from `returning`, and
 * otherwise starts at the top. The result goes on anything inside the screen.
 */
export function usePlace<T extends HTMLElement>(address: string, ready: boolean, wide: boolean, returning: (from: string) => boolean): RefObject<T | null> {
  const inside = useRef<T>(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const main = inside.current!.closest('main')!;
    const scroller = (wide && main.closest('.panes > div')) || document.scrollingElement!;
    const rows = () => [...main.querySelectorAll<HTMLElement>('[data-row]')];
    const was = returning(cameFrom()) ? places.get(address) : undefined;
    const row = was && rows().find((r) => r.dataset.row === was.row);
    if (row) scroller.scrollBy(0, row.getBoundingClientRect().top - was.top);
    else scroller.scrollTo(0, 0);
    return () => {
      const first = rows().find((r) => r.getBoundingClientRect().top >= TOP);
      if (first) places.set(address, { row: first.dataset.row!, top: first.getBoundingClientRect().top });
      else places.delete(address);
    };
    // Folding moves the scrolling from the page to one half of it, so the place is found again.
  }, [address, ready, wide]);
  return inside;
}
