/** The pieces a hole's map and board are made of, without the map itself: that is a megabyte, and the figures shouldn't wait for it. */
import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { toGreen, type Space } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import { sayFact, type Fact } from '../../course/scorecard.ts';
import type { Hole } from '../../course/types.ts';
import type { LngLat } from '../../geo/geo.ts';
import { Icon, type IconName } from '../controls.tsx';
import '../map/map.css';
import type { Units } from '../units.ts';

type Edges = Pick<Space, 'top' | 'right' | 'bottom' | 'left'>;

/** Map on one half and details on the other: an unfolded phone, a tablet, or any phone on its side. */
export const SIDE = '(min-width: 700px), (min-width: 520px) and (orientation: landscape)';

export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (f) => {
      const m = matchMedia(query);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    },
    () => matchMedia(query).matches,
  );

export const useOnline = (): boolean =>
  useSyncExternalStore(
    (f) => {
      window.addEventListener('online', f);
      window.addEventListener('offline', f);
      return () => {
        window.removeEventListener('online', f);
        window.removeEventListener('offline', f);
      };
    },
    () => navigator.onLine,
  );

export const Tool = ({ icon, text, label, on, open, off, onClick }: { icon: IconName; text: string; label?: string; on?: boolean; open?: boolean; off?: boolean; onClick: () => void }) => (
  <button className="tool" aria-label={label} aria-pressed={on} aria-expanded={open} aria-disabled={off || undefined} onClick={onClick}>
    <Icon name={icon} />
    <span>{text}</span>
  </button>
);

/** "4 or 5", but not a string of numbers when every set of tees has its own. */
export const sayShort = (f: Fact): string => (new Set(f.varies?.map((v) => v.value)).size > 2 ? 'by tee' : sayFact(f));

/** Large figures in a row, with a line above saying what they are measured from. `aside` goes at the other end of that line, where there is room. */
export function Reading({ title, aside, figures, unit, action }: { title?: string; aside?: string | undefined; figures: [label: string, value: number | null, more: string][]; unit: string; action?: ReactNode }) {
  return (
    <div className="reading">
      {title && (
        <h2>
          {title}
          {aside && <span className="aside">{aside}</span>}
        </h2>
      )}
      <dl>
        {figures.map(([label, value, more]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value === null ? (
                '–'
              ) : (
                <>
                  {value}
                  <small> {unit}</small>
                </>
              )}
              {!title && <span>{more}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {action}
    </div>
  );
}

export function Greens({ course, hole, from, units, title, aside }: { course: Course; hole: Hole; from: LngLat; units: Units; title: string; aside?: string | undefined }) {
  const g = useMemo(() => toGreen(course, hole, from), [course, hole, from[0], from[1]]);
  const middle: [string, number, string] = [g.front === null ? 'Middle of the green' : 'Middle', units.show(g.centre), ''];
  return (
    <Reading
      title={g.onGreen ? 'You’re on the green' : title}
      aside={aside}
      unit={units.short}
      figures={g.front === null || g.back === null ? [middle] : [['Front', units.show(g.front), ''], middle, ['Back', units.show(g.back), '']]}
    />
  );
}

/**
 * How much of the map is under the buttons and the panel, so the hole can be fitted into what's left. While `hold` is on, the
 * panel is on its way to another size, and a new `turns` says it is there.
 */
export function useEdges(area: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, side: boolean, letters: number, hold?: RefObject<boolean>, turns = 0): Edges & { panel: number; board: number; clear: number } {
  const [edges, setEdges] = useState({ top: 72, right: 80, bottom: 280, left: 16, panel: 240, board: 240, clear: 200 });
  useLayoutEffect(() => {
    const look = () => {
      if (hold?.current) return;
      const a = area.current!.getBoundingClientRect();
      const top = Math.ceil(area.current!.querySelector('.map-top')!.getBoundingClientRect().bottom - a.top) + 12;
      const p = panel.current!.getBoundingClientRect();
      const under = side ? 0 : Math.round(a.bottom - p.top);
      // Up to where the figures start. What comes and goes above them doesn't move the map.
      const board = side ? 0 : Math.round(a.bottom - (panel.current!.querySelector('.hole-scroll')?.getBoundingClientRect().top ?? p.top));
      // Room for the longest credit there will be, so changing look doesn't move the map.
      const bottom = under + 14 + 14 * Math.ceil(letters / ((a.width - 110) / 5.6));
      // Tools are down the right-hand side of a phone, and down the left of a wide screen, away from the fold.
      const tools = area.current!.querySelector('.map-tools')!.getBoundingClientRect();
      // Side by side the panel is beside the map, unless it is a card in the corner of it.
      const next = { top, bottom, panel: under, board, clear: Math.round(a.height - under - top), ...(side ? { right: Math.max(0, Math.round(a.right - p.left)) + 28, left: Math.round(tools.right - a.left) + 16 } : { right: Math.round(a.right - tools.left) + 14, left: 20 }) };
      setEdges((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    look();
    const o = new ResizeObserver(look);
    o.observe(area.current!);
    o.observe(panel.current!);
    o.observe(area.current!.querySelector('.map-top')!);
    return () => o.disconnect();
  }, [side, letters, turns]);
  return edges;
}
