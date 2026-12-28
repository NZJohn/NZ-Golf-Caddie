import { useRef } from 'react';
import { windWords } from '../caddie/wind.ts';

const SNAP = 15;
const norm = (d: number): number => ((d % 360) + 360) % 360;

/** The target is at the top. Tap the side the wind is coming from. */
export function WindDial({ speed, from, onChange }: { speed: number; from: number; onChange: (deg: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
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
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        point(e);
      }}
      onPointerMove={(e) => e.buttons > 0 && point(e)}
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
