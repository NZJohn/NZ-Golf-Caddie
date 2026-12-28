import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon, type IconName } from './controls.tsx';
import { back } from './route.ts';

/** Room for two screens side by side: an unfolded phone, a tablet or a phone on its side. */
export const WIDE = '(min-width: 700px)';
export const useWide = (): boolean =>
  useSyncExternalStore(
    (f) => {
      const m = matchMedia(WIDE);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    },
    () => matchMedia(WIDE).matches,
  );

/**
 * Equal halves with the gap down the middle, so nothing you tap sits on a fold. On a narrow
 * screen only one side is given, but it keeps its place, so unfolding the phone halfway
 * through an edit loses nothing.
 */
export const Panes = ({ wide, left, right }: { wide: boolean; left: ReactNode; right: ReactNode }) => (
  <div className={wide ? 'panes' : undefined}>
    <div>{left}</div>
    <div>{right}</div>
  </div>
);

interface ScreenProps {
  title: string;
  left?: ReactNode;
  right?: ReactNode;
  /** Slides in, for screens reached from another one. */
  pushed?: boolean;
  children: ReactNode;
}
/** A large title that shrinks into the bar at the top as the page scrolls. */
export function Screen({ title, left, right, pushed, children }: ScreenProps) {
  const h1 = useRef<HTMLHeadingElement>(null);
  const [bar, setBar] = useState('nav');
  useEffect(() => {
    // The bar turns solid as the title starts to slide under it, and takes the title once it has gone.
    const o = new IntersectionObserver(([e]) => setBar(e!.intersectionRatio >= 0.98 ? 'nav' : e!.isIntersecting ? 'nav solid' : 'nav solid titled'), {
      rootMargin: '-60px 0px 0px',
      threshold: [0, 0.98],
    });
    o.observe(h1.current!);
    return () => o.disconnect();
  }, []);
  return (
    <>
      <header className={bar}>
        <div>
          <div>{left}</div>
          <span aria-hidden>{title}</span>
          <div>{right}</div>
        </div>
      </header>
      <main className={pushed ? 'page pushed' : 'page'}>
        <h1 ref={h1}>{title}</h1>
        {children}
      </main>
    </>
  );
}

export const BackButton = ({ to, children }: { to: string; children?: ReactNode }) => (
  <button className="nav-btn back" aria-label={children ? undefined : 'Back'} onClick={() => back(to)}>
    <Icon name="back" />
    {children}
  </button>
);

/** Rows in one rounded block, with an optional heading above and note below. */
export function Group({ title, note, children, className = '' }: { title?: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`section ${className}`}>
      {title && <h2>{title}</h2>}
      <div className="group">{children}</div>
      {note && <p className="note">{note}</p>}
    </section>
  );
}

export const LinkRow = ({ href, icon, colour, label, value, current }: { href: string; icon: IconName; colour: string; label: string; value?: string; current?: boolean }) => (
  <a className="row" href={href} aria-current={current || undefined}>
    <span className="tile" style={{ background: colour }}>
      <Icon name={icon} />
    </span>
    <span className="row-text">{label}</span>
    {value && <span className="row-value">{value}</span>}
    <Icon name="next" />
  </a>
);

/** Uses the browser's own dialog, so focus, Escape and Android's Back all behave. */
function useDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useDialog(open);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-body">
        <header>
          <h2>{title}</h2>
          <button className="nav-btn strong" onClick={onClose}>
            Done
          </button>
        </header>
        {open && children}
      </div>
    </dialog>
  );
}

export function Alert({ open, onClose, title, text, action, onAction }: { open: boolean; onClose: () => void; title: string; text: string; action: string; onAction: () => void }) {
  const ref = useDialog(open);
  return (
    <dialog ref={ref} className="alert" role="alertdialog" aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      <p>{text}</p>
      <div>
        <button className="btn grey" onClick={onClose}>
          Cancel
        </button>
        <button className="btn grey danger" onClick={onAction}>
          {action}
        </button>
      </div>
    </dialog>
  );
}
