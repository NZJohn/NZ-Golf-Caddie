import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  addDigit, COLUMNS, finished, firstEmpty, getCell, paste, readTyped, sameCell, setCell, showCell, showTyped, step, type Cell, type CellField, type FillOrder,
} from '../../course/cardTyping.ts';
import { TEE_COLOURS, type Course, type Scorecard, type TeeColour } from '../../course/mine.ts';
import { cardIssues, cardName, confirmMap, GENDER_NAMES, remap, setUnit, totals, unconfirmed, type CardIssue, type HoleField, type Sum } from '../../course/scorecard.ts';
import { saveCard } from '../../store/courses.ts';
import { announce } from '../announce.tsx';
import { Choice, Icon, Select } from '../controls.tsx';
import { Group, Sheet } from '../layout.tsx';
import { back, coursePath, swap } from '../route.ts';
import { toast } from '../toast.tsx';
import { removeCard } from './cardActions.ts';
import { TeeDot } from './TeeDot.tsx';
import './cards.css';

const NAMES: Record<CellField, string> = { par: 'par', strokeIndex: 'stroke index', lengthM: 'length', rating: 'Rating', slope: 'Slope' };
/** "Hole 4 par" */
const place = (c: Cell): string => (c.number === null ? NAMES[c.field] : `Hole ${c.number} ${NAMES[c.field]}`);

const ORDER = 'card-order';
const readOrder = (): FillOrder => {
  try {
    return localStorage.getItem(ORDER) === 'across' ? 'across' : 'down';
  } catch {
    return 'down';
  }
};

type Asked = 'par' | 'strokeIndex';
interface Here {
  card: Scorecard;
  /** The box being typed in. Null while looking the card over. */
  at: Cell | null;
  /** Typed so far, before the number is finished. */
  digits: string;
  /** A column the map filled in, which the player is being asked to compare. */
  ask: Asked | null;
  /** The app moved on by itself, so the delete key takes back the last number. */
  moved: boolean;
}
type Step = Pick<Here, 'card' | 'at' | 'ask'>;

/**
 * What is on the screen right now, half-typed number and all. The database takes a moment to write,
 * and a reload in that moment would lose the last number. This is written at once.
 */
const NOW = 'card-now';
function keep(here: Here): void {
  try {
    localStorage.setItem(NOW, JSON.stringify({ ...here, time: Date.now() }));
  } catch {
    // Without it, only the last moment before a reload is at risk.
  }
}
function recall(saved: Scorecard): Here | null {
  try {
    const { time, ...here } = JSON.parse(localStorage.getItem(NOW) ?? 'null') as Here & { time: number };
    return here.card.id === saved.id && here.card.holes.length === saved.holes.length && time > saved.updatedAt ? here : null;
  } catch {
    return null;
  }
}
const forget = (): void => {
  try {
    localStorage.removeItem(NOW);
  } catch {
    // Nothing was kept.
  }
};

export function CardEditor({ course, card: saved }: { course: Course; card: Scorecard }) {
  const [order, setOrder] = useState(readOrder);
  // The card here is the one being typed. It is saved after every number, and a live update from
  // the store never replaces it, since that could be a number behind.
  const [here, show] = useState<Here>(() => {
    const cut = recall(saved);
    if (cut) return cut;
    const ask = unconfirmed(saved)[0] ?? null;
    return { card: saved, at: ask ? null : firstEmpty(saved, order), digits: '', ask, moved: false };
  });
  const now = useRef(here);
  const put = (change: Partial<Here>) => {
    now.current = { ...now.current, ...change };
    show(now.current);
    keep(now.current);
  };
  const past = useRef<Step[]>([]);
  const [details, setDetails] = useState(false);
  const { card, at, digits, ask } = here;

  const saving = useRef<Promise<void>>(Promise.resolve());
  const save = (next: Scorecard) => {
    saving.current = saveCard(next).catch(() => toast('That didn’t save. The phone may be out of room.'));
  };
  const store = (next: Scorecard) => {
    put({ card: next });
    save(next);
  };
  const change = (next: Scorecard) => {
    past.current = [...past.current.slice(-199), { card: now.current.card, at: now.current.at, ask: now.current.ask }];
    store(next);
  };

  const issues = useMemo(() => cardIssues(card, course), [card, course]);
  const marked = useMemo(() => new Set(issues.filter((i) => !i.missing).flatMap((i) => (i.holes ?? [i.number]).map((n) => `${i.field}/${n}`))), [issues]);

  // ---- Typing ----

  /** Keeps a number that could stand as it is, when moving on before the app would have. */
  const leave = () => {
    const { card: c, at: cell, digits: d } = now.current;
    if (!cell || !d) return;
    const v = readTyped(cell.field, d);
    if (v !== null) change(setCell(c, cell, v));
    put({ digits: '' });
  };
  const moveTo = (cell: Cell | null) => {
    leave();
    // Putting right a number in the column being compared comes back to the question afterwards.
    put({ at: cell, moved: false, ...(cell && cell.field !== now.current.ask ? { ask: null } : {}) });
  };
  /** An empty box leads to the next empty one. A number being corrected leads to the one after it. */
  const after = (c: Scorecard, cell: Cell, filling: boolean): Cell | null => {
    let next = step(c, order, cell, 1);
    while (filling && next && getCell(c, next) !== null) next = step(c, order, next, 1);
    return next;
  };
  const say = (c: Scorecard, cell: Cell, next: Cell | null) => {
    const value = showCell(c, cell);
    const odd = cardIssues(c, course).find((i) => !i.missing && i.field === cell.field && (i.holes ?? [i.number]).includes(cell.number));
    const { out } = totals(c);
    const nine = out && cell.number === c.holes[8]!.number && (cell.field === 'par' ? `Out, par ${out.par}.` : cell.field === 'lengthM' ? `Out, ${out.length}.` : '');
    announce([value && `${place(cell)} ${value}.`, odd?.text, nine, next ? `Now ${place(next)}.` : 'That’s the end of the card.'].filter(Boolean).join(' '));
  };
  const finish = (value: number) => {
    const { card: c, at: cell, ask: asked } = now.current;
    if (!cell) return;
    const filling = getCell(c, cell) === null;
    const next = setCell(c, cell, value);
    change(next);
    const to = asked ? null : after(next, cell, filling);
    put({ digits: '', at: to, moved: true });
    say(next, cell, to);
    if (!to && !asked) atEnd();
  };
  const digit = (d: string) => {
    const { card: c, at: cell, digits: old } = now.current;
    if (!cell) return;
    const text = addDigit(cell.field, old, d);
    if (text === old) return;
    const v = readTyped(cell.field, text);
    if (finished(c, cell, text) && v !== null) finish(v);
    else put({ digits: text });
  };
  const next = () => {
    const { card: c, at: cell, digits: d, ask: asked } = now.current;
    if (!cell) return;
    const v = readTyped(cell.field, d);
    if (v !== null) return finish(v);
    const to = asked ? null : after(c, cell, getCell(c, cell) === null);
    put({ digits: '', at: to, moved: false });
    say(c, cell, to);
    if (!to && !asked) atEnd();
  };
  const undo = () => {
    if (now.current.digits) return put({ digits: '' });
    const last = past.current.pop();
    if (!last) return;
    // The card's name and who it is for aren't part of the typing, so they stay. What came from the map goes with them.
    const { tee, colour, gender } = now.current.card;
    const was = { ...last.card, tee, colour, gender };
    const next = colour === last.card.colour && gender === last.card.gender ? was : remap(course, was);
    store(next);
    put({ at: last.at, ask: last.ask && unconfirmed(next).includes(last.ask) ? last.ask : null, moved: true });
    if (last.at) announce(`Undone. ${place(last.at)} ${showCell(next, last.at) || 'is empty'}.`);
  };
  const rub = () => {
    const { card: c, at: cell, digits: d, moved } = now.current;
    if (!cell) return;
    if (d) return put({ digits: d.slice(0, -1) });
    if (moved && past.current.length) return undo();
    if (getCell(c, cell) !== null) {
      change(setCell(c, cell, null));
      return announce(`${place(cell)} cleared.`);
    }
    const to = step(c, order, cell, -1);
    if (to) moveTo(to);
  };
  /** From the arrow keys. */
  const nudge = (down: number, across: number): boolean => {
    const { card: c, at: cell } = now.current;
    if (!cell) return false;
    const last = c.holes.length - 1;
    if (cell.number === null) {
      if (across || down > 0) moveTo({ field: cell.field === 'rating' ? 'slope' : 'rating', number: null });
      else moveTo({ field: cell.field === 'rating' ? 'par' : 'lengthM', number: c.holes[last]!.number });
      return true;
    }
    const row = c.holes.findIndex((h) => h.number === cell.number) + down;
    const col = COLUMNS.indexOf(cell.field as HoleField) + across;
    if (row > last) moveTo({ field: 'rating', number: null });
    else if (c.holes[row] && COLUMNS[col]) moveTo({ field: COLUMNS[col], number: c.holes[row].number });
    return true;
  };
  const answer = (yes: boolean) => {
    const { card: c, ask: asked } = now.current;
    if (!asked) return;
    if (yes) change(confirmMap(c, asked));
    const left = now.current.card;
    const more = yes ? (unconfirmed(left)[0] ?? null) : asked === 'par' && unconfirmed(left).includes('strokeIndex') ? 'strokeIndex' : null;
    const to = more ? null : firstEmpty(left, order);
    put({ ask: more, at: to, moved: false });
    announce(more ? question(left, more) : to ? `Now ${place(to)}.` : 'The card is full.');
  };

  // ---- Keyboard ----

  const box = useRef<HTMLDivElement>(null);
  const find = (cell: Cell | null) => (cell ? box.current?.querySelector<HTMLElement>(`[data-cell="${cell.field}/${cell.number}"]`) : null);
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    const target = e.target as HTMLElement;
    if (document.querySelector('dialog[open]') || target.matches('input, select, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      return undo();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onCell = target === document.body || target.dataset.cell !== undefined || target.tagName === 'H1';
    if (!now.current.at) return;
    let used = true;
    if (/^\d$/.test(e.key)) digit(e.key);
    else if (e.key === 'Backspace' || e.key === 'Delete') rub();
    else if (e.key === 'Escape') moveTo(null);
    else if (e.key === 'ArrowDown') nudge(1, 0);
    else if (e.key === 'ArrowUp') nudge(-1, 0);
    else if (e.key === 'ArrowLeft') nudge(0, -1);
    else if (e.key === 'ArrowRight') nudge(0, 1);
    else if (e.key === 'Enter' && onCell) next();
    else if (e.key === 'Tab' && onCell) {
      // Off either end, Tab goes on to the rest of the page as usual.
      const to = step(now.current.card, order, now.current.at, e.shiftKey ? -1 : 1);
      if (to) moveTo(to);
      else used = false;
    } else used = false;
    if (!used) return;
    e.preventDefault();
    // Only for the keyboard. Moving the focus after a tap would throw a screen reader off the number pad.
    requestAnimationFrame(() => find(now.current.at)?.focus({ preventScroll: true }));
  };
  const pasted = useRef<(e: ClipboardEvent) => void>(() => undefined);
  pasted.current = (e) => {
    const { card: c, at: cell } = now.current;
    if (!cell || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches?.('input, textarea')) return;
    const r = paste(c, cell, e.clipboardData?.getData('text') ?? '');
    if (!r) return;
    e.preventDefault();
    change(r.card);
    put({ digits: '', at: firstEmpty(r.card, order), moved: false });
    announce(`${r.filled} numbers pasted.`);
  };
  // Before the first paint, so a key pressed the moment the card shows is not lost.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    const onPaste = (e: ClipboardEvent) => pasted.current(e);
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    const { card: c, at: cell, ask: asked } = now.current;
    if (asked) announce(question(c, asked));
    else if (cell) announce(`Now ${place(cell)}.`);
    // Picked up from before a reload: the database may not have it yet.
    if (JSON.stringify({ ...now.current.card, updatedAt: 0 }) !== JSON.stringify({ ...saved, updatedAt: 0 })) save(now.current.card);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      // Leaving with a number half typed keeps it if it could stand.
      const last = now.current;
      const v = last.at && readTyped(last.at.field, last.digits);
      if (last.at && v) save(setCell(last.card, last.at, v));
      void saving.current.then(forget);
    };
  }, []);

  // ---- Keeping the box in view ----

  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  useEffect(() => {
    find(at)?.scrollIntoView({ block: 'nearest', behavior: smooth() });
  }, [at]);
  useEffect(() => {
    // Folding, unfolding or turning the phone moves everything.
    const o = new ResizeObserver(() => find(now.current.at)?.scrollIntoView({ block: 'nearest' }));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const atEnd = () => requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: smooth() }));

  const list = coursePath(course.id, 'cards');
  const sums = totals(card);
  const nines = sums.out ? [card.holes.slice(0, 9), card.holes.slice(9)] : [card.holes];
  const unit = card.unit === 'yards' ? 'Yards' : 'Metres';
  const cell = (c: Cell) => {
    const on = sameCell(c, at);
    const value = on && digits ? showTyped(c.field, digits) : showCell(card, c);
    const map = card.holes.find((h) => h.number === c.number)?.fromMap?.includes(c.field as Asked);
    const odd = marked.has(`${c.field}/${c.number}`);
    return (
      <button
        type="button"
        data-cell={`${c.field}/${c.number}`}
        className={`cell${value ? '' : ' empty'}${on ? ' on' : ''}${map ? ' map' : ''}${odd ? ' odd' : ''}`}
        aria-current={on || undefined}
        aria-label={[`${place(c)}${value ? ` ${value}` : ', empty'}`, map && 'from the map', odd && 'check this one'].filter(Boolean).join(', ')}
        onClick={() => moveTo(c)}
      >
        {value}
        {on && (digits || !value) && <i aria-hidden />}
        {odd && !on && <b aria-hidden>!</b>}
      </button>
    );
  };
  const tee = <TeeDot colour={card.colour} />;

  return (
    <div className="card-editor">
      <header>
        <button className="nav-btn strong" onClick={() => (leave(), back(list))}>
          Done
        </button>
        <h1 tabIndex={-1}>
          {tee}
          <span>{cardName(card)}</span>
        </h1>
        <div>
          <button className="nav-btn round" aria-label="Undo" disabled={!past.current.length && !digits} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button className="nav-btn round" aria-label="Card details" onClick={() => (leave(), setDetails(true))}>
            <Icon name="edit" />
          </button>
        </div>
      </header>

      <main className="card-page" ref={box}>
        <div className="nines">
          {nines.map((holes, i) => (
            <table key={i} aria-label={nines.length > 1 ? ['Front nine', 'Back nine'][i] : cardName(card)}>
              <thead>
                <tr>
                  <th scope="col">Hole</th>
                  {COLUMNS.map((f) => (
                    <th key={f} scope="col" className={(at?.field ?? ask) === f ? 'on' : undefined}>
                      {f === 'par' ? 'Par' : f === 'lengthM' ? unit : (
                        <>
                          <span className="sr">Stroke index</span>
                          <span aria-hidden>Index</span>
                        </>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {holes.map((h) => (
                  <tr key={h.number} className={at?.number === h.number ? 'on' : undefined}>
                    <th scope="row">{h.number}</th>
                    {COLUMNS.map((field) => (
                      <td key={field}>{cell({ field, number: h.number })}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {sums.out && <Row name={i ? 'In' : 'Out'} sum={i ? sums.in! : sums.out} />}
                {i === nines.length - 1 && <Row name="Total" sum={sums.total} />}
              </tfoot>
            </table>
          ))}
        </div>
        <div className="extras">
          <div>
            <span aria-hidden>Rating</span>
            {cell({ field: 'rating', number: null })}
          </div>
          <div>
            <span aria-hidden>Slope</span>
            {cell({ field: 'slope', number: null })}
          </div>
        </div>
        <Checks
          card={card}
          issues={at || ask ? issues.filter((i) => !i.missing) : issues}
          asking={!!ask}
          go={(i) => (i.number !== null ? moveTo({ field: i.field as CellField, number: i.number }) : i.field === 'unit' ? change(setUnit(now.current.card, 'yards')) : i.field === 'strokeIndex' ? undefined : moveTo({ field: i.field, number: null }))}
          askAgain={(f) => put({ ask: f, at: null })}
        />
        {!at && !ask && (
          <button className="btn" onClick={() => back(list)}>
            Done
          </button>
        )}
      </main>

      {at && <Pad card={card} at={at} digits={digits} last={!ask && !after(card, at, getCell(card, at) === null)} onDigit={digit} onPick={finish} onRub={rub} onNext={next} />}
      {!at && ask && (
        <section className="ask" aria-label="From the map">
          <p>{question(card, ask)}</p>
          <button className="btn" onClick={() => answer(true)}>
            Yes, all the same
          </button>
          <button className="btn grey" onClick={() => answer(false)}>
            Check later
          </button>
        </section>
      )}

      <Sheet open={details} onClose={() => setDetails(false)} title="Card details">
        <Details
          card={card}
          order={order}
          onOrder={(o) => {
            setOrder(o);
            try {
              localStorage.setItem(ORDER, o);
            } catch {
              // Only a comfort: it is asked for again next time.
            }
          }}
          onChange={(next) => store(next)}
          onWho={(next) => store(remap(course, next))}
          onUnit={(u) => change(setUnit(now.current.card, u))}
          onCopy={() => swap(coursePath(course.id, 'cards', `new~${card.id}`))}
          onDelete={() => {
            back(list);
            removeCard(now.current.card);
          }}
        />
      </Sheet>
    </div>
  );
}

const question = (card: Scorecard, f: Asked): string => {
  const n = card.holes.filter((h) => h.fromMap?.includes(f)).length;
  const all = n === card.holes.length;
  const what = f === 'par' ? 'Par' : 'Stroke index';
  return `${what} ${all ? 'came' : `for ${n} hole${n === 1 ? '' : 's'} came`} from the map. Is it the same as on your card? Tap any that differ.`;
};

const Row = ({ name, sum }: { name: string; sum: Sum }) => (
  <tr>
    <th scope="row">{name}</th>
    <td className={sum.parDone ? 'done' : undefined}>
      {sum.par}
      {sum.par !== null && !sum.parDone && <span className="sr"> so far</span>}
    </td>
    <td />
    <td className={sum.lengthDone ? 'done' : undefined}>
      {sum.length}
      {sum.length !== null && !sum.lengthDone && <span className="sr"> so far</span>}
    </td>
  </tr>
);

function Checks({ card, issues, asking, go, askAgain }: { card: Scorecard; issues: CardIssue[]; asking: boolean; go: (i: CardIssue) => void; askAgain: (f: Asked) => void }) {
  const unsure = asking ? [] : unconfirmed(card);
  if (!issues.length && !unsure.length) {
    const full = card.holes.every((h) => h.par !== null && h.strokeIndex !== null && h.lengthM !== null);
    return full ? <p className="note">The card is full. Check the totals against the printed ones. Tap any number to change it.</p> : null;
  }
  return (
    <Group title="Worth checking" note="The card may be right. Nothing here has to be changed.">
      {unsure.map((f) => (
        <button key={f} className="row" onClick={() => askAgain(f)}>
          <span className="row-text">{f === 'par' ? 'Par' : 'Stroke index'} came from the map. Check it against your card.</span>
          <Icon name="next" />
        </button>
      ))}
      {issues.map((i) =>
        i.number === null && i.field === 'strokeIndex' ? (
          <p key={i.text} className="row">{i.text}</p>
        ) : (
          <button key={i.text} className="row" onClick={() => go(i)}>
            <span className="row-text">{i.text}</span>
            {i.field === 'unit' ? <span className="use">Use yards</span> : <Icon name="next" />}
          </button>
        ),
      )}
    </Group>
  );
}

interface PadProps {
  card: Scorecard;
  at: Cell;
  digits: string;
  /** Nothing comes after this one. */
  last: boolean;
  onDigit: (d: string) => void;
  onPick: (v: number) => void;
  onRub: () => void;
  onNext: () => void;
}
/** Where a key goes: on a pad six columns wide, and on the flat one with a gap down the middle. */
const spot = (pad: [row: number, col: number, wide: number, high?: number], flat: [row: number, col: number, wide: number]): React.CSSProperties =>
  ({ '--pad': `${pad[0]} / ${pad[1]} / span ${pad[3] ?? 1} / span ${pad[2]}`, '--flat': `${flat[0]} / ${flat[1]} / span 1 / span ${flat[2]}` }) as React.CSSProperties;

/** The app's own keys, because the phone's keyboard would cover half the card. */
function Pad({ card, at, digits, last, onDigit, onPick, onRub, onNext }: PadProps) {
  const value = getCell(card, at);
  const { field } = at;
  const index = field === 'strokeIndex';
  // Every stroke index is used once, so they are all there to pick from: one tap, and no waiting to see if a 1 is a 12.
  const used = new Set(index ? card.holes.flatMap((h) => (h.number !== at.number && h.strokeIndex !== null ? [h.strokeIndex] : [])) : []);
  const key = (text: string, style: React.CSSProperties, run: () => void, more: { label?: string; className?: string; pressed?: boolean } = {}) => (
    <button key={text} type="button" className={more.className} style={style} aria-label={more.label} aria-pressed={more.pressed} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {text}
    </button>
  );
  const optional = (field === 'rating' || field === 'slope') && value === null && !digits;
  return (
    <section className={`pad ${field}`} aria-label={place(at)}>
      {field === 'par' && [3, 4, 5, 6].map((p) => key(String(p), p < 6 ? spot([1, (p - 3) * 2 + 1, 2, 3], [1, [1, 3, 7][p - 3]!, [2, 3, 3][p - 3]!]) : spot([4, 3, 2], [1, 10, 2]), () => onPick(p), { label: `Par ${p}`, className: p < 6 ? 'large' : undefined, pressed: value === p }))}
      {index &&
        Array.from({ length: 18 }, (_, i) => i + 1).map((v) => {
          const w = v > 9 ? v - 9 : v;
          const taken = used.has(v);
          return key(String(v), spot([Math.ceil(v / 6), ((v - 1) % 6) + 1, 1], [w > 5 ? 2 : 1, (v > 9 ? 6 : 0) + (w > 5 ? w - 5 : w), 1]), () => onPick(v), { className: taken ? 'used' : undefined, label: `${v}${taken ? ', used' : ''}`, pressed: value === v });
        })}
      {(field === 'lengthM' || field === 'rating' || field === 'slope') &&
        Array.from({ length: 10 }, (_, i) => (i + 1) % 10).map((d) => {
          const i = d === 0 ? 10 : d;
          return key(String(d), d === 0 ? spot([4, 3, 2], [1, 11, 1]) : spot([Math.ceil(d / 3), ((d - 1) % 3) * 2 + 1, 2], [1, i > 5 ? i + 1 : i, 1]), () => onDigit(String(d)));
        })}
      <button type="button" className="tool" style={spot([4, 1, 2], index ? [2, 5, 1] : [2, 1, 5])} aria-label="Delete" onMouseDown={(e) => e.preventDefault()} onClick={onRub}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden>
          <path d="M9 6h11v12H9l-5.500-6zM12.500 9.800l4.400 4.400M16.900 9.800l-4.400 4.400" />
        </svg>
      </button>
      {key(last ? 'Finish' : optional ? 'Skip' : 'Next', spot(index ? [4, 3, 4] : [4, 5, 2], index ? [2, 11, 1] : [2, 7, 5]), onNext, { className: 'tool' })}
    </section>
  );
}

interface DetailsProps {
  card: Scorecard;
  order: FillOrder;
  onOrder: (o: FillOrder) => void;
  onChange: (c: Scorecard) => void;
  /** A different tee or gender, which the map may have other numbers for. */
  onWho: (c: Scorecard) => void;
  onUnit: (u: 'metres' | 'yards') => void;
  onCopy: () => void;
  onDelete: () => void;
}
function Details({ card, order, onOrder, onChange, onWho, onUnit, onCopy, onDelete }: DetailsProps) {
  const [name, setName] = useState(card.tee);
  return (
    <>
      <Group>
        <label className="row">
          <span className="row-text">Tees</span>
          <input
            className="text"
            value={name}
            maxLength={24}
            autoComplete="off"
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onChange={(e) => {
              setName(e.target.value);
              if (e.target.value.trim()) onChange({ ...card, tee: e.target.value.trim() });
            }}
          />
        </label>
        <div className="row">
          <span className="row-text">Colour</span>
          <Select<TeeColour | ''>
            label="Colour"
            value={card.colour ?? ''}
            options={[['', 'None'], ...TEE_COLOURS.map((c) => [c, c.charAt(0).toUpperCase() + c.slice(1)] as const)]}
            onChange={(c) => onWho({ ...card, colour: c || null })}
          />
        </div>
        <div className="row stack">
          <Choice label="For" value={card.gender} options={[['men', GENDER_NAMES.men], ['women', GENDER_NAMES.women]]} onChange={(gender) => onWho({ ...card, gender })} />
        </div>
      </Group>
      <Group note="Changing this keeps the numbers you typed.">
        <div className="row stack">
          <Choice label="Lengths on the card are in" value={card.unit === 'yards' ? 'yards' : 'metres'} options={[['metres', 'Metres'], ['yards', 'Yards']]} onChange={onUnit} />
        </div>
      </Group>
      <Group>
        <div className="row stack">
          <Choice label="Type it in" value={order} options={[['down', 'Down each column'], ['across', 'Across each hole']]} onChange={onOrder} />
        </div>
      </Group>
      <Group>
        <button className="row action" onClick={onCopy}>
          Copy for another tee
        </button>
        <button className="row action danger" onClick={onDelete}>
          Delete this card
        </button>
      </Group>
    </>
  );
}
