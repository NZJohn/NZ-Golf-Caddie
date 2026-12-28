import { useLayoutEffect, useRef, useState } from 'react';
import type { Units } from './units.ts';

export function useWidth<T extends Element>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setWidth(Math.floor(el.getBoundingClientRect().width));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface FlightLine {
  id: string;
  label: string;
  path: [number, number][];
}
interface Props {
  lines: FlightLine[];
  selected: string;
  onSelect?: (id: string) => void;
  target?: { distance: number; height: number };
  units: Units;
  title: string;
}

const STRETCH = 2;
const PAD = { left: 10, right: 14, top: 26, bottom: 24 };

/** Side-on flights, one picked out and the rest in grey. */
export function FlightChart({ lines, selected, onSelect, target, units, title }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const all = lines.flatMap((l) => l.path);
  const maxX = Math.max(target?.distance ?? 0, ...all.map((p) => p[0])) * 1.03 || 1;
  const maxZ = Math.max(target?.height ?? 0, ...all.map((p) => p[1]));
  const minZ = Math.min(0, target?.height ?? 0, ...all.map((p) => p[1]));
  const k = Math.max(0, width - PAD.left - PAD.right) / maxX;
  const x = (m: number) => PAD.left + m * k;
  const y = (m: number) => PAD.top + (maxZ - m) * k * STRETCH;
  const floor = y(minZ);
  const height = Math.max(floor + PAD.bottom, 80);
  const pick = lines.find((l) => l.id === selected);
  const d = (l: FlightLine) => l.path.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join('');
  const top = pick?.path.reduce((a, b) => (b[1] > a[1] ? b : a));
  const end = pick?.path.at(-1);
  const shownMax = units.show(maxX);
  const step = shownMax > 130 ? 50 : 25;
  const ticks = Array.from({ length: Math.floor(shownMax / step) + 1 }, (_, i) => i * step);
  // Keep the label inside the picture.
  const labelAt = top && Math.min(Math.max(x(top[0]), PAD.left + 40), width - PAD.right - 40);

  const nearest = (e: React.PointerEvent) => {
    if (!onSelect) return;
    const r = ref.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    let best = Infinity;
    let id = '';
    for (const l of lines) {
      for (const [a, b] of l.path) {
        const gap = (x(a) - px) ** 2 + (y(b) - py) ** 2;
        if (gap < best) {
          best = gap;
          id = l.id;
        }
      }
    }
    if (id && id !== selected) onSelect(id);
  };

  return (
    <figure className="chart">
      <div ref={ref} style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={title}
            className={onSelect ? 'pickable' : ''}
            onPointerDown={nearest}
            onPointerMove={(e) => e.pointerType === 'mouse' && nearest(e)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line className="grid" x1={x(units.metres(t))} x2={x(units.metres(t))} y1={PAD.top - 8} y2={floor} />
                <text className="tick" x={x(units.metres(t))} y={floor + 17} textAnchor={t ? 'middle' : 'start'}>
                  {t ? t : `0 ${units.short}`}
                </text>
              </g>
            ))}
            {target ? (
              <line className="aim-line" x1={x(0)} y1={y(0)} x2={x(target.distance)} y2={y(target.height)} />
            ) : (
              <line className="base" x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} />
            )}
            {lines.filter((l) => l.id !== selected).map((l) => (
              <path key={l.id} className="flight" d={d(l)} />
            ))}
            {pick && <path className="flight on" d={d(pick)} />}
            {target && (
              <path className="flag" d={`M${x(target.distance)} ${y(target.height)}v-22l11 5-11 5`} />
            )}
            {pick && end && top && (
              <>
                <circle className="land" cx={x(end[0])} cy={y(end[1])} r="5" />
                <text className="name" x={labelAt} y={y(top[1]) - 9} textAnchor="middle">
                  {pick.label}
                </text>
              </>
            )}
          </svg>
        )}
      </div>
    </figure>
  );
}
