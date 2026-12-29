import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { announce } from './announce.tsx';

/** Runs once on press, then repeats while held. */
function useHold(action: () => void) {
  const latest = useRef(action);
  latest.current = action;
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const from = useRef({ x: 0, y: 0 });
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => {
    // iPhones don't always say that a press has turned into a scroll or left the app, so a hold
    // also ends on any other sign of it. Otherwise the number would run on by itself. The page
    // moving isn't one: it can shift under a still finger when the answer changes size.
    const signs = ['touchmove', 'touchend', 'touchcancel', 'blur', 'pagehide', 'visibilitychange'];
    const end = (e: Event) => {
      if (e.type === 'blur' && e.target !== window) return; // a number box losing focus, not the app
      const finger = e.type === 'touchmove' && (e as TouchEvent).touches[0];
      if (finger && Math.hypot(finger.clientX - from.current.x, finger.clientY - from.current.y) < 10) return;
      stop();
    };
    for (const s of signs) window.addEventListener(s, end, { capture: true, passive: true });
    return () => {
      stop();
      for (const s of signs) window.removeEventListener(s, end, { capture: true });
    };
  }, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      held.current = false;
      from.current = { x: e.clientX, y: e.clientY };
      const again = (wait: number) => {
        timer.current = window.setTimeout(() => {
          held.current = true;
          latest.current();
          again(Math.max(45, wait * 0.85));
        }, wait);
      };
      stop();
      again(420);
    },
    onPointerUp: () => {
      stop();
      window.setTimeout(() => (held.current = false), 50); // after the click that ends a hold
    },
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // One press is a click, which never comes when the finger was only scrolling past.
    onClick: () => !held.current && latest.current(),
  };
}

interface StepperProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min: number;
  max: number;
  /** How the value reads, when it is not just a number and a unit. */
  show?: (v: number) => ReactNode;
  unit?: string;
  /** Let the number be typed. Leave off for values that can be negative: phone number pads have no minus. */
  typed?: boolean;
  size?: 'big' | 'normal';
}
export function Stepper({ label, value, onChange, step = 1, min, max, show, unit, typed, size = 'normal' }: StepperProps) {
  const id = useId();
  const current = useRef(value);
  current.current = value;
  const move = (dir: 1 | -1) => {
    // From an odd typed value, step to the next round one.
    const v = current.current;
    const next = dir > 0 ? Math.floor(v / step + 1e-9) * step + step : Math.ceil(v / step - 1e-9) * step - step;
    const clamped = Math.max(min, Math.min(max, next));
    current.current = clamped;
    if (clamped !== v) onChange(clamped);
  };
  const less = useHold(() => move(-1));
  const more = useHold(() => move(1));
  const name = label.toLowerCase();

  // Spoken once it settles, not at every step of a hold.
  const output = useRef<HTMLOutputElement>(null);
  const said = useRef(value);
  useEffect(() => {
    if (said.current === value) return;
    said.current = value;
    if (output.current) announce(`${label} ${[...output.current.childNodes].map((n) => n.textContent).join(' ')}`);
  }, [value, label]);
  return (
    <div className={`row stepper ${size}`} role="group" aria-labelledby={id}>
      <div className="step-value">
        <span id={id} className="label">
          {label}
        </span>
        {typed ? (
          <span className="num">
            <NumberInput label={label} value={value} onChange={(v) => v !== null && onChange(v)} min={min} max={max} />
            {unit && <small>{unit}</small>}
          </span>
        ) : (
          <output ref={output} aria-live="off" className="num">
            {show ? show(value) : value}
            {unit && <small>{unit}</small>}
          </output>
        )}
      </div>
      <div className="plus-minus">
        <button type="button" aria-label={`Less ${name}`} disabled={value <= min} {...less}>
          <Icon name="minus" />
        </button>
        <button type="button" aria-label={`More ${name}`} disabled={value >= max} {...more}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

interface NumberInputProps {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  placeholder?: string;
  decimals?: boolean;
  id?: string;
}
/** Keeps what is being typed as typed. Only numbers in range are passed on. */
export function NumberInput({ label, value, onChange, min, max, placeholder, decimals, id }: NumberInputProps) {
  const [text, setText] = useState<string | null>(null);
  // iPhones leave the box focused when a plus or minus is tapped. What was typed has to give way
  // to the new number, or the box would show one distance and the answer be for another.
  const [seen, setSeen] = useState(value);
  const sent = useRef(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== sent.current) setText(null);
    sent.current = value; // so that stepping back to an earlier number counts as a change too
  }
  const send = (v: number | null) => {
    sent.current = v;
    onChange(v);
  };
  const shown = text ?? (value === null ? '' : String(value));
  const typed = shown.trim() === '' ? null : Number(shown.replace(',', '.'));
  const bad = typed !== null && !(typed >= min && typed <= max);
  return (
    <input
      id={id}
      aria-label={id ? undefined : label}
      aria-invalid={bad || undefined}
      inputMode={decimals ? 'decimal' : 'numeric'}
      autoComplete="off"
      enterKeyHint="done"
      placeholder={placeholder}
      value={shown}
      style={{ '--chars': Math.max(3, shown.length) } as React.CSSProperties}
      onFocus={(e) => {
        setText(shown);
        const el = e.currentTarget;
        const before = el.value;
        el.select();
        // iPhones can ignore that, and typing would then add to the old number. Only try again if
        // nothing has been typed yet, or the first digit would be typed over.
        window.setTimeout(() => {
          if (el.value === before && el.selectionEnd! - el.selectionStart! < before.length) el.setSelectionRange(0, before.length);
        });
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onChange={(e) => {
        const next = e.target.value.replace(decimals ? /[^\d.,]/g : /\D/g, '').slice(0, 6);
        setText(next);
        if (next === '') return send(null);
        const n = Number(next.replace(',', '.'));
        // Too big counts as the most allowed. Ignoring it would leave the answer on the digits typed so far.
        if (n >= min) send(Math.min(n, max));
      }}
    />
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
}
export function Choice<T extends string>({ label, value, options, onChange, hideLabel }: ChoiceProps<T>) {
  const name = useId();
  const at = options.findIndex(([v]) => v === value);
  return (
    <fieldset className="choice">
      <legend className={hideLabel ? 'sr' : 'label'}>{label}</legend>
      <div className="segments" style={{ '--n': options.length, '--at': at, '--chars': Math.max(...options.flatMap(([, text]) => text.split(/[ -]/).map((w) => w.length))) } as React.CSSProperties}>
        <i aria-hidden />
        {options.map(([v, text]) => (
          <label key={v} className={v === value ? 'on' : ''}>
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Switch({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row switch">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}
export const Select = <T extends string>({ label, value, options, onChange }: SelectProps<T>) => (
  <span className="select">
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
    <Icon name="updown" />
  </span>
);

/** Short on the screen, and said in full by a screen reader. */
export const Said = ({ full, children }: { full: string; children: ReactNode }) => (
  <>
    <span className="sr">{full}</span>
    <span className="shown" aria-hidden>
      {children}
    </span>
  </>
);

export const Estimate = ({ children = 'Estimate' }: { children?: ReactNode }) => <span className="est">{children}</span>;

/** Drawn to sit with Apple's symbols: round ends, even weight. */
const PATHS = {
  minus: 'M6 12h12',
  plus: 'M12 6v12M6 12h12',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  back: 'M15 5l-7 7 7 7',
  next: 'M9.500 6l6 6-6 6',
  updown: 'M8 9.500l4-4 4 4M8 14.500l4 4 4-4',
  check: 'M5.500 12.500l4.200 4.200L18.500 8',
  shot: 'M7 21.500V3M7 3.500l11 4.300L7 12z',
  bag: 'M8 9.500h8.500V19a2.500 2.500 0 0 1-2.500 2.500h-3.500A2.500 2.500 0 0 1 8 19zM10 9.500V3.500M10 3.500H7.800M14.500 9.500V5M14.500 5h2.200M8 13H6.500v5H8',
  settings:
    'M10.16 5.35L10.43 2.83L13.57 2.83L13.84 5.35L15.40 6.00L17.37 4.41L19.59 6.63L18.00 8.60L18.65 10.16L21.17 10.43L21.17 13.57L18.65 13.84L18.00 15.40L19.59 17.37L17.37 19.59L15.40 18.00L13.84 18.65L13.57 21.17L10.43 21.17L10.16 18.65L8.60 18.00L6.63 19.59L4.41 17.37L6.00 15.40L5.35 13.84L2.83 13.57L2.83 10.43L5.35 10.16L6.00 8.60L4.41 6.63L6.63 4.41L8.60 6.00zM12 8.9a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z',
  wind: 'M3 9.500h11a2.800 2.800 0 1 0-2.700-3.500M3 14h15a2.700 2.700 0 1 1-2.600 3.400M3 18.500h7',
  backup: 'M12 15V4M8 7.700L12 3.700l4 4M6 11H5.500v9.500h13V11H18',
  phone: 'M8.500 2.800h7A1.700 1.700 0 0 1 17.200 4.500v15a1.700 1.700 0 0 1-1.700 1.700h-7a1.700 1.700 0 0 1-1.700-1.700v-15a1.700 1.700 0 0 1 1.700-1.700zM10.800 18.300h2.400',
  info: 'M12 11v6M12 7.200v.1',
  help: 'M9 9.300a3.100 3.100 0 1 1 4.700 2.600c-1.100.7-1.700 1.300-1.700 2.600M12 17.800v.1',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  pause: 'M9 6v12M15 6v12',
  warn: 'M12 6v7.500M12 17.400v.1',
  /** A ball on a tee. */
  play: 'M12 14.500a5.500 5.500 0 1 0 0-11 5.500 5.500 0 0 0 0 11zM8.500 17h7M12 17v4.500M10.500 7.500h.01M13.500 8.500h.01M11.500 10.500h.01',
  courses: 'M9 4.500L3.500 6.800v13L9 17.500l6 2.500 5.500-2.300v-13L15 7zM9 4.500v13M15 7v13',
  map: 'M9 4.500L3.500 6.800v13L9 17.500l6 2.500 5.500-2.300v-13L15 7zM9 4.500v13M15 7v13',
  card: 'M5 4.500h14v15H5zM5 9.500h14M5 14.500h14M12 4.500v15',
  edit: 'M4.500 19.500l1-4.500L16 4.500l3.500 3.500L9 18.500zM14 6.500l3.500 3.500',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.300 15.300L20 20',
  star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z',
  download: 'M12 4v11M8 11.300l4 4 4-4M5 19.500h14',
  here: 'M20 4L4 11l7 2 2 7z',
  undo: 'M8.500 5L4.500 9l4 4M5 9h9a5.500 5.500 0 0 1 0 11h-3',
  redo: 'M15.500 5l4 4-4 4M19 9h-9a5.500 5.500 0 0 0 0 11h3',
  bin: 'M5 7h14M9.500 7V4.500h5V7M7 7l.8 12.500h8.400L17 7M10.300 10.500v5.500M13.700 10.500v5.500',
  layers: 'M12 4l8.500 4.500L12 13 3.500 8.500zM4.500 12.500L12 16.500l7.500-4M4.500 16.300L12 20.300l7.500-4',
  slope: 'M3.500 18.500h17L20.500 7zM8 12l5-5M13 7H9.500M13 7v3.500',
  /** Sliders: the things that can be changed about a shot. */
  tune: 'M4 7h8M17 7h3M4 17h3M12 17h8M14.500 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM9.500 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  move: 'M12 3.500v17M3.500 12h17M9.500 6L12 3.500 14.500 6M9.500 18l2.500 2.500 2.500-2.500M6 9.500L3.500 12 6 14.500M18 9.500l2.500 2.500-2.500 2.500',
  share: 'M12 15V4M8 7.700L12 3.700l4 4M6 11H5.500v9.500h13V11H18',
  close: 'M7 7l10 10M17 7L7 17',
  rub: 'M9 6h11v12H9l-5.500-6zM12.500 9.800l4.400 4.400M16.900 9.800l-4.400 4.400',
  out: 'M8 5.500h10.500V16M18.500 5.500L6 18',
  voice: 'M4 9.500v5h3.500L12 18.500v-13l-4.500 4zM15.300 9a4.200 4.200 0 0 1 0 6M18 6.300a8 8 0 0 1 0 11.400',
  quiet: 'M4 9.500v5h3.500L12 18.500v-13l-4.500 4zM15.800 9.700l4.600 4.600M20.400 9.700l-4.600 4.600',
  stop: 'M7.500 7.500h9v9h-9z',
  battery: 'M5 7.500h12.500a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 15V9A1.500 1.500 0 0 1 5 7.500zM21 10.500v3M7 10.500v3M10.500 10.500v3',
  bigger: 'M14 4.500h5.500V10M19.500 4.500L13.500 10.500M10 19.500H4.500V14M4.500 19.500l6-6',
  smaller: 'M19 10.500h-5.500V5M13.500 10.500l6.500-6.500M5 13.500h5.500V19M10.500 13.500L4 20',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden>
    <path d={PATHS[name]} />
  </svg>
);
