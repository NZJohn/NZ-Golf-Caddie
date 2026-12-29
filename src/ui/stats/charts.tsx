/** The small drawings in "Your game", as SVG by hand. Each has its numbers in words beside it. */
import { useId, type ReactNode } from 'react';
import { Icon } from '../controls.tsx';
import { useWidth } from '../FlightChart.tsx';

export interface Dot {
  id: string;
  at: number;
  value: number;
}
interface TimeProps {
  /** Oldest first. */
  dots: Dot[];
  /** Goes through the dots. It can start later than they do. */
  line: { at: number; value: number }[];
  /** How a value reads on the side of the drawing. */
  say: (v: number) => string;
  /** The least and most it can be, such as 0 and 1 for a share. */
  limits?: { min?: number; max?: number };
  /** Values closer than this look the same, so the drawing never makes a mountain of them. */
  least: number;
  picked: string | null;
  onPick: (id: string) => void;
  title: string;
}
const HEIGHT = 190;
const PAD = { left: 10, top: 14, bottom: 26 };
/** About this wide for each letter of a number on the side. */
const LETTER = 8;

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50];
/** Three to five round numbers that take in all of the values. */
export function ticksFor(values: number[], least: number, { min = -Infinity, max = Infinity }: { min?: number; max?: number } = {}): number[] {
  let [lo, hi] = [Math.min(...values), Math.max(...values)];
  if (hi - lo < least) [lo, hi] = [(lo + hi - least) / 2, (lo + hi + least) / 2];
  [lo, hi] = [Math.max(min, lo), Math.min(max, hi)];
  const step = STEPS.find((s) => Math.ceil(hi / s - 1e-9) - Math.floor(lo / s + 1e-9) <= 4) ?? 100;
  const from = Math.floor(lo / step + 1e-9);
  return Array.from({ length: Math.ceil(hi / step - 1e-9) - from + 1 }, (_, i) => Number(((from + i) * step).toFixed(4)));
}
/** With all of the year, or "Dec 26" would be a day. */
const monthOf = (t: number): string => new Date(t).toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' });

/** Rounds or months from left to right, evenly apart, so a winter without golf leaves no hole. */
export function TimeChart({ dots, line, say, limits, least, picked, onPick, title }: TimeProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const ticks = ticksFor([...dots, ...line].map((d) => d.value), least, limits);
  const labels = ticks.map(say);
  const right = 14 + Math.max(...labels.map((l) => l.length)) * LETTER;
  const room = Math.max(0, width - PAD.left - right);
  const x = (i: number) => PAD.left + (dots.length > 1 ? (i / (dots.length - 1)) * (room - 12) + 6 : room / 2);
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const y = (v: number) => PAD.top + ((high - v) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const first = dots.length - line.length;
  const d = line.map((p, i) => `${i ? 'L' : 'M'}${x(first + i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const chosen = dots.findIndex((p) => p.id === picked);
  const r = dots.length > 80 ? 2.2 : dots.length > 35 ? 3 : 4.5;
  const nearest = (e: React.PointerEvent) => {
    const at = e.clientX - ref.current!.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(dots.length - 1, Math.round(dots.length > 1 ? ((at - PAD.left - 6) / (room - 12)) * (dots.length - 1) : 0)));
    if (dots[i]!.id !== picked) onPick(dots[i]!.id);
  };
  return (
    <figure className="chart">
      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={title} className="pickable" onPointerDown={nearest} onPointerMove={(e) => e.pointerType === 'mouse' && nearest(e)}>
            {ticks.map((t, i) => (
              <g key={t}>
                <line className="grid" x1={PAD.left} x2={PAD.left + room} y1={y(t)} y2={y(t)} />
                <text className="tick" x={PAD.left + room + 8} y={y(t) + 4.5}>
                  {labels[i]}
                </text>
              </g>
            ))}
            {chosen >= 0 && <line className="picked-line" x1={x(chosen)} x2={x(chosen)} y1={PAD.top - 6} y2={HEIGHT - PAD.bottom + 4} />}
            {dots.map((p, i) => (
              <circle key={p.id} className="time-dot" cx={x(i)} cy={y(p.value)} r={r} />
            ))}
            {line.length > 1 && <path className="time-line" d={d} />}
            {chosen >= 0 && <circle className="land" cx={x(chosen)} cy={y(dots[chosen]!.value)} r="7" />}
            <text className="tick" x={PAD.left} y={HEIGHT - 6}>
              {monthOf(dots[0]!.at)}
            </text>
            {dots.length > 1 && monthOf(dots.at(-1)!.at) !== monthOf(dots[0]!.at) && (
              <text className="tick" x={PAD.left + room} y={HEIGHT - 6} textAnchor="end">
                {monthOf(dots.at(-1)!.at)}
              </text>
            )}
          </svg>
        )}
      </div>
    </figure>
  );
}

/** Four fills that differ in darkness and pattern as well as colour. */
const FILLS = ['a', 'b', 'c', 'd'] as const;
const Hatch = ({ id }: { id: string }) => (
  <defs>
    <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect className="hatch-back" width="7" height="7" />
      <rect className="hatch-line" width="3" height="7" />
    </pattern>
  </defs>
);
const fill = (i: number, hatch: string) => (i === 1 ? { fill: `url(#${hatch})` } : undefined);

/** One bar cut into parts, with a row of words for each under it. Parts with nothing in them keep their row. */
export function Strip({ parts, title }: { parts: { name: string; n: number }[]; title: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const hatch = useId();
  const all = parts.reduce((a, p) => a + p.n, 0);
  if (!all) return null;
  const shown = parts.filter((p) => p.n > 0).length;
  const room = width - (shown - 1) * 3;
  let at = 0;
  return (
    <div className="strip" role="group" aria-label={title}>
      <div ref={ref} style={{ height: 34 }}>
        {width > 0 && (
          <svg width={width} height={34} aria-hidden>
            <Hatch id={hatch} />
            {parts.map((p, i) => {
              if (!p.n) return null;
              const w = Math.max(3, (p.n / all) * room);
              const from = at;
              at += w + 3;
              return <rect key={p.name} className={`part-${FILLS[i]}`} style={fill(i, hatch)} x={from} y="0" width={w} height="34" rx="5" />;
            })}
          </svg>
        )}
      </div>
      <ul>
        {parts.map((p, i) => (
          <li key={p.name}>
            <svg width="18" height="18" aria-hidden>
              <Hatch id={`${hatch}${i}`} />
              <rect className={`part-${FILLS[i]}`} style={fill(i, `${hatch}${i}`)} x="1" y="1" width="16" height="16" rx="4" />
            </svg>
            <span>{p.name}</span>
            <b>{p.n}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A thin bar under a row: how many of the chances were taken. The words are in the row. */
export const Share = ({ made, of }: { made: number; of: number }) => (
  <span className="share-bar" aria-hidden>
    <i style={{ width: `${of ? (made / of) * 100 : 0}%` }} />
  </span>
);

/** A row that opens something, with its number on the right. */
export const FigureRow = ({ href, label, hint, big, small, children }: { href: string; label: ReactNode; hint?: ReactNode; big: string; small?: string | null; children?: ReactNode }) => (
  <a className="row figure" href={href}>
    <span className="row-text">
      {label}
      {hint && <small>{hint}</small>}
      {children}
    </span>
    <span className="row-value">
      <b>{big}</b>
      {small && <small>{small}</small>}
    </span>
    <Icon name="next" />
  </a>
);
