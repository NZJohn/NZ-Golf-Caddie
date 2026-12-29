/**
 * Over the round screen while someone is asking what things mean. It takes every tap itself, so nothing under it can be pressed, and
 * the round carries on: what is underneath goes on changing, and the words change with it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useCompetition } from '../../../store/competition.ts';
import { bounced } from '../../bounce.ts';
import { Icon } from '../../controls.tsx';
import { Group, Sheet } from '../../layout.tsx';
import { go } from '../../route.ts';
import { around, find, holds, mapBox, nowOf, under, type Box, type Found } from './find.ts';
import { nothing, sayDrawn, type Drawn } from './ground.ts';
import { drawnAt, drawnIn } from './probe.ts';
import type { Now, Said } from './things.ts';

/** How often to look at the screen again. */
const LOOK_MS = 300;
/** How tall the bar is, as in explain.css. */
const BAR = 56;
const TITLE = 'Tap anything to see what it means';

interface Seen {
  things: Found[];
  now: Now;
  map: Box | null;
  /** The ? itself, which ends this as well as Done. */
  button: Box | null;
  /** Two halves, the map and the board. */
  side: boolean;
}
/** Something on the screen, or a spot on the map and what is drawn there. `also` is what else is under the finger. */
type Picked = { x: number; y: number; also: Drawn[] } & ({ key: string } | { drawn: Drawn | null });

/** What each is called. Two with the same name say what is written on them as well, and two that still match get a number. */
function namesOf(things: Found[], now: Now): string[] {
  const names = things.map((f) => f.thing.say(f.text, now).name);
  const twice = (all: string[], n: string, more: string) => (all.indexOf(n) !== all.lastIndexOf(n) ? `${n}${more}` : n);
  const longer = names.map((n, i) => twice(names, n, `: ${things[i]!.text}`));
  return longer.map((n, i) => twice(longer, n, ` ${i + 1}`));
}
const screen = (): HTMLElement | null => document.querySelector<HTMLElement>('main.round');
const holeNow = (): string | null => screen()?.dataset.hole?.replace(/@\d+$/, '') ?? null;
const place = (b: Box): CSSProperties => ({ left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top });

export default function Layer({ onClose }: { onClose: () => void }) {
  const strict = useCompetition();
  const dialog = useRef<HTMLDialogElement>(null);
  const opened = useRef(performance.now());
  const [seen, setSeen] = useState<Seen | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [list, setList] = useState(false);
  const [read, setRead] = useState('');

  const last = useRef('');
  const look = useCallback((): Seen | null => {
    const root = screen();
    if (!root) return null;
    const ask = root.querySelector('.explain-btn')?.getBoundingClientRect();
    const next: Seen = { things: find(root), now: nowOf(root, strict), map: mapBox(root), button: ask ? { left: ask.left, top: ask.top, right: ask.right, bottom: ask.bottom } : null, side: root.dataset.side !== undefined };
    const said = JSON.stringify([next.things.map((t) => [t.key, t.text, t.boxes]), next.now, next.map, next.button, next.side]);
    if (said !== last.current) {
      last.current = said;
      setSeen(next);
    }
    return next;
  }, [strict]);
  useLayoutEffect(() => {
    const d = dialog.current!;
    const { style } = document.documentElement;
    style.setProperty('--explain-board', `${(screen()?.querySelector<HTMLElement>('.hole-panel')?.offsetHeight ?? 0) - BAR}px`);
    if (!d.open) d.showModal();
    // Turned on its side or folded, the board has another height.
    const turned = () => d.removeAttribute('data-board');
    window.addEventListener('resize', turned);
    return () => {
      window.removeEventListener('resize', turned);
      style.removeProperty('--explain-board');
      d.close();
    };
  }, []);
  useEffect(() => {
    look();
    const t = window.setInterval(look, LOOK_MS);
    window.addEventListener('resize', look);
    window.addEventListener('scroll', look, true);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('resize', look);
      window.removeEventListener('scroll', look, true);
    };
  }, [look]);
  // Taken out of a pocket at the next shot, the phone has to be ready to mark it.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const away = () => document.hidden && close.current();
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);

  // What was picked can go, such as a message. Its words stay up until something else is tapped.
  const kept = useRef<Said | null>(null);
  const thing = picked && 'key' in picked ? seen?.things.find((t) => t.key === picked.key) : undefined;
  const said: Said | null = !picked || !seen ? null : 'key' in picked ? (thing ? thing.thing.say(thing.text, seen.now) : kept.current) : picked.drawn ? sayDrawn(picked.drawn, seen.now) : nothing(seen.now);
  kept.current = said;
  const boxes: Box[] = !picked ? [] : 'key' in picked ? (thing?.boxes ?? []) : [{ left: picked.x - 22, top: picked.y - 22, right: picked.x + 22, bottom: picked.y + 22 }];

  const tell = (s: Said) => setRead(`${s.name}. ${s.says.join(' ')}`);
  const andAlso = (s: Said, also: Drawn[], now: Now, near = false): Said => (also.length ? { ...s, says: [...s.says, `${near ? 'Close by' : 'Also here'}: ${also.map((d) => sayDrawn(d, now).name).join(', ')}.`] } : s);
  const pick = (f: Found, now: Now, x = 0, y = 0, also: Drawn[] = []) => {
    setPicked({ key: f.key, x, y, also });
    tell(andAlso(f.thing.say(f.text, now), also, now));
  };
  const pickDrawn = (x: number, y: number, drawn: Drawn | null, also: Drawn[], now: Now) => {
    setPicked({ x, y, drawn, also });
    tell(andAlso(drawn ? sayDrawn(drawn, now) : nothing(now), also, now, !drawn));
  };
  const tapped = (x: number, y: number) => {
    const at = look();
    if (!at) return;
    if (at.button && holds(at.button, x, y, 2)) return onClose();
    const onMap = !!at.map && holds(at.map, x, y);
    // On the map, a little way off something is likely to be the ground. On the board it's a near miss.
    const hit = under(at.things, x, y, onMap ? 10 : 90);
    const { here, near } = onMap ? drawnAt(x, y, holeNow()) : { here: [], near: [] };
    // What stands on the map hides what is under it, such as the flag on its green.
    if (hit) return pick(hit, at.now, x, y, hit.el.closest('.maplibregl-marker') ? here.filter((d) => d.sort !== 'edge' && d.sort !== 'centre').slice(0, 3) : []);
    if (!onMap) return setPicked(null);
    // Ground nobody has drawn on is nothing, whatever is round it.
    if (!here.length || here[0]!.sort === 'edge') return pickDrawn(x, y, null, near, at.now);
    pickDrawn(x, y, here[0]!, here.slice(1, 4).filter((d) => d.sort !== 'edge'), at.now);
  };

  // The board can be longer than its place on the screen, so a drag on it scrolls it, as it does when playing.
  const drag = useRef<{ y: number; from: number; el: Element } | null>(null);
  const dragged = useRef(false);
  const down = (e: PointerEvent) => {
    dragged.current = false;
    const el = screen()?.querySelector('.hole-scroll');
    const r = el?.getBoundingClientRect();
    drag.current = el && r && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom ? { y: e.clientY, from: el.scrollTop, el } : null;
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !e.buttons) return;
    if (!dragged.current && Math.abs(e.clientY - d.y) < 8) return;
    dragged.current = true;
    d.el.scrollTop = d.from + d.y - e.clientY;
    look();
  };
  /** For what is off the end of the board, reached with the keyboard or a screen reader. */
  const bring = (f: Found) => {
    if (f.boxes.length) return;
    f.el.scrollIntoView({ block: 'center' });
    look();
  };
  const now = seen?.now;
  const names = seen ? namesOf(seen.things, seen.now) : [];

  return (
    <>
      <dialog ref={dialog} className="explain" data-board aria-label="What’s this?" onClose={(e) => !e.currentTarget.open && onClose()} onWheel={(e) => ((screen()?.querySelector('.hole-scroll') ?? e.currentTarget).scrollTop += e.deltaY)}>
        <div className="explain-bar">
          <h1 tabIndex={-1} autoFocus>
            {TITLE}
          </h1>
          <button className="nav-btn" aria-label="Everything on this screen, as a list" onClick={() => setList(true)}>
            List
          </button>
          <button className="nav-btn strong" onClick={onClose}>
            Done
          </button>
        </div>
        <div
          className="explain-things"
          onPointerDown={down}
          onPointerMove={move}
          onClick={(e) => {
            // The tap that opened this, bouncing, and the end of a drag.
            if (dragged.current || bounced(e, undefined, opened.current)) return;
            // From the keyboard or a screen reader it comes without a place.
            const key = (e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key;
            const f = e.detail === 0 && key ? seen?.things.find((t) => t.key === key) : undefined;
            if (f) (bring(f), pick(f, seen!.now));
            else tapped(e.clientX, e.clientY);
          }}
        >
          {seen?.things.map((f, n) => {
            const all = f.boxes.length ? around(f.boxes) : null;
            return (
              <button key={f.key} data-key={f.key} data-away={!all || undefined} aria-pressed={thing === f} style={all ? place(all) : undefined} onFocus={() => bring(f)}>
                <span className="sr">{names[n]}</span>
                {all && f.boxes.map((b, i) => <i key={i} style={{ ...place(b), left: b.left - all.left, top: b.top - all.top }} />)}
              </button>
            );
          })}
          {picked && 'drawn' in picked && <i className="explain-spot" style={place(boxes[0]!)} />}
        </div>
        {seen?.button && (
          <button className="nav-btn explain-off" aria-label="Stop explaining" style={{ left: seen.button.left, top: seen.button.top }} onClick={onClose}>
            <Icon name="help" />
          </button>
        )}
        {said && now && (
          <Card
            said={said}
            boxes={boxes}
            side={seen.side}
            also={picked!.also.map((d) => [sayDrawn(d, now).name, () => pickDrawn(picked!.x, picked!.y, d, [picked && 'drawn' in picked ? picked.drawn : null, ...picked!.also].filter((x) => x !== null && x !== d) as Drawn[], now)])}
            near={!!picked && 'drawn' in picked && !picked.drawn}
            onHide={() => setPicked(null)}
            onMore={() => (onClose(), go(`settings/help/${said.more}`))}
          />
        )}
        <div className="sr" role="status">
          {read}
        </div>
      </dialog>
      <Sheet open={list} onClose={() => setList(false)} title="Everything on this screen">
        {seen && <Everything seen={seen} />}
      </Sheet>
    </>
  );
}

const GAP = 12;
interface CardProps {
  said: Said;
  /** What it explains, which it mustn't cover. */
  boxes: Box[];
  side: boolean;
  /** Other things drawn at the same spot. */
  also: [name: string, pick: () => void][];
  /** They are only close by. */
  near: boolean;
  onHide: () => void;
  onMore: () => void;
}
function Card({ said, boxes, side, also, near, onHide, onMore }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' });
  const all = boxes.length ? around(boxes) : null;
  useLayoutEffect(() => {
    const el = ref.current!;
    const bar = document.querySelector('.explain-bar')!.getBoundingClientRect().bottom + 8;
    const end = innerHeight - 10;
    // Side by side it goes in the other half, clear of the fold between them.
    const from = side && (!all || (all.left + all.right) / 2 < innerWidth / 2) ? innerWidth / 2 : 0;
    const room = (side ? innerWidth / 2 : innerWidth) - 20;
    const width = Math.min(400, room);
    const middle = all && !side ? (all.left + all.right) / 2 : from + 10 + room / 2;
    const left = Math.min(Math.max(middle - width / 2, from + 10), from + 10 + room - width);
    el.style.width = `${width}px`;
    el.style.maxHeight = '';
    const height = el.scrollHeight + 2;
    let space = end - bar;
    let top = all ? all.top - GAP : end - height;
    if (!side && all) {
      const over = all.top - GAP - bar;
      const below = end - all.bottom - GAP;
      // Under it if there is room, and over it if not.
      const up = below < height && (over >= height || over > below);
      space = Math.max(up ? over : below, 90);
      top = up ? all.top - GAP - Math.min(height, space) : all.bottom + GAP;
    }
    const next = { left, top: Math.max(bar, Math.min(top, end - Math.min(height, space))), width, maxHeight: Math.min(height, space) };
    setAt((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  });
  return (
    <section ref={ref} className="explain-card" style={at} aria-label={said.name}>
      <header>
        <h2>{said.name}</h2>
        <button className="nav-btn" aria-label="Close this" onClick={onHide}>
          <Icon name="close" />
        </button>
      </header>
      {said.says.map((s) => (
        <p key={s}>{s}</p>
      ))}
      {(also.length > 0 || said.more) && (
        <div className="explain-also">
          {also.length > 0 && <span>{near ? 'Close by' : 'Also here'}</span>}
          {also.map(([name, pick]) => (
            <button key={name} className="btn small grey" onClick={pick}>
              {name}
            </button>
          ))}
          {said.more && (
            <button className="btn small grey" onClick={onMore}>
              More in Help
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** For anyone who can't aim a tap, or would sooner read it all. */
function Everything({ seen }: { seen: Seen }) {
  const { things, now, map } = seen;
  const drawn = map ? drawnIn(map, holeNow()) : [];
  const parts: [string, Said[]][] = [
    ['The board', things.filter((t) => t.el.closest('.hole-scroll')).map((t) => t.thing.say(t.text, now))],
    ['Buttons and messages', things.filter((t) => !t.el.closest('.hole-scroll, .map')).map((t) => t.thing.say(t.text, now))],
    ['On the map', [...things.filter((t) => t.el.closest('.map')).map((t) => t.thing.say(t.text, now)), ...drawn.map((d) => sayDrawn(d, now))]],
  ];
  return parts.map(([title, all]) => {
    // Three clubs or two shots are the same thing to someone reading down a list.
    const each = all.filter((s, i) => all.findIndex((x) => x.name === s.name) === i);
    return (
      each.length > 0 && (
        <Group key={title} title={title}>
          {each.map((s) => (
            <div key={s.name} className="row">
              <span className="row-text">
                {s.name}
                <small>{s.says.join(' ')}</small>
              </span>
            </div>
          ))}
        </Group>
      )
    );
  });
}
