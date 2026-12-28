import { useRef } from 'react';
import { windWords } from '../caddie/wind.ts';

const SNAP = 15;
const norm = (d: number): number => ((d % 360) + 360) % 360;

/** The target is at the top. Tap the side the wind is coming from. */
export function WindDial({ speed, from, onChange }: { speed: number; from: number; onChange: (deg: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const start = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - r.left - r.width / 2;
    const dy = e.clientY - r.top - r.height / 2;
    if (Math.hypot(dx, dy) < r.width * 0.08) return;
    onChange(norm(Math.round((Math.atan2(dx, -dy) * 180) / Math.PI / SNAP) * SNAP));
  };
  return (
    <svg
      ref={ref}
      className="dial"
      viewBox="-70 -70 140 140"
      role="slider"
      tabIndex={0}
      aria-label="Where the wind comes from"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={from}
      aria-valuetext={speed ? windWords(speed, from) : 'No wind'}
      // A tap or a sideways drag turns the wind. An up or down swipe scrolls the page and leaves it alone.
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, dragging: e.pointerType === 'mouse' };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const dx = Math.abs(e.clientX - s.x);
        if (dx > 10 && dx > Math.abs(e.clientY - s.y)) s.dragging = true;
        if (s.dragging) point(e);
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (s && (s.dragging || Math.hypot(e.clientX - s.x, e.clientY - s.y) < 10)) point(e);
      }}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e) => {
        const step = { ArrowRight: SNAP, ArrowUp: SNAP, ArrowLeft: -SNAP, ArrowDown: -SNAP }[e.key];
        if (!step) return;
        e.preventDefault();
        onChange(norm(from + step));
      }}
    >
      <circle className="dial-face" r="66" />
      {[...Array(24)].map((_, i) => (
        <line key={i} className="dial-tick" y1={-64} y2={i % 6 ? -59 : -54} transform={`rotate(${i * 15})`} />
      ))}
      <path className="dial-target" d="M0-30V-52l13 5.500L0-41" />
      <circle className="dial-ball" cy="30" r="4.500" />
      <g className={speed ? 'dial-wind' : 'dial-wind calm'} transform={`rotate(${from})`}>
        <path d="M0-62V-2" />
        <path d="M-12-15 0 0 12-15" />
      </g>
    </svg>
  );
}
