/** The tools under the map, or beside it on a wide screen. One panel for each level: hole, part, shape. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cornersOf, isDrawn, join, middleOf, removeHole, removeShape, save, type Plan } from '../../../course/draw.ts';
import { mapLine, TEE_COLOURS, type Course, type CourseEdit } from '../../../course/mine.ts';
import type { CourseFeature, FeatureKind, Hole } from '../../../course/types.ts';
import { Icon, type IconName } from '../../controls.tsx';
import { Alert } from '../../layout.tsx';
import { coursePath } from '../../route.ts';
import type { Units } from '../../units.ts';
import {
  aboutHole, capital, greenEdit, holeName, inOrder, isMine, nameOf, NAMES, nextNumber, ownEdits, partOf, partOfEdit, onHole, placeWords, shapesOf, shapeWords, teesOf, type About,
  type Part, type ShapePart, type State, type Tee,
} from './about.ts';
import type { Tool } from './tools.ts';
import type { More } from './visit.ts';

/** What a panel can ask the editor to do. */
export interface Acts {
  course: Course;
  units: Units;
  start: (tool: Tool) => void;
  /** False when it couldn't be saved. */
  commit: (plan: Plan, label: string, more?: More) => Promise<boolean>;
  /** Shows a line over the map and reads it out. */
  say: (text: string) => void;
  open: (part: Part | null) => void;
  select: (id: string | null) => void;
  goHole: (id: string | null) => void;
}

export function Panel({ title, left, right, children, foot }: { title: ReactNode; left?: ReactNode; right?: ReactNode; children?: ReactNode; foot?: ReactNode }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  // What was tapped has gone with the last panel, so a keyboard or a screen reader starts again from this title.
  useEffect(() => {
    if (document.activeElement === document.body) h1.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <header className="ed-head">
        {left}
        <h1 ref={h1} tabIndex={-1}>
          {title}
        </h1>
        {right}
      </header>
      <div className="ed-body">{children}</div>
      {foot && <div className="ed-foot">{foot}</div>}
    </>
  );
}
export const Up = ({ to, onClick }: { to: string; onClick: () => void }) => (
  <button className="ed-round" aria-label={`Back to ${to}`} onClick={onClick}>
    <Icon name="back" />
  </button>
);
export const Yours = ({ mine }: { mine: boolean }) => <span className={mine ? 'ed-chip yours' : 'ed-chip'}>{mine ? 'Yours' : 'From the map'}</span>;
const MARKS: Record<State, [icon: IconName, className: string]> = { ok: ['check', 'ok'], missing: ['warn', 'no'], unknown: ['minus', ''] };
const Mark = ({ state }: { state: State }) => (
  <span className={`badge ${MARKS[state][1]}`} aria-hidden>
    <Icon name={MARKS[state][0]} />
  </span>
);

// ---- One hole ----

export function HolePanel({ hole, holes, added, acts }: { hole: Hole; holes: Hole[]; added: boolean; acts: Acts }) {
  const { course, units } = acts;
  const at = holes.findIndex((h) => h.id === hole.id);
  const about = aboutHole(course, hole, units);
  const mine = ownEdits(course, hole);
  const next = nextNumber(course.pack.holes);
  const tap = (a: About) => (a.part === 'line' ? acts.start({ do: 'line' }) : acts.open(a.part));
  const step = (by: number) => acts.goHole(holes[(at + by + holes.length) % holes.length]!.id);
  return (
    <Panel
      title={
        <button className="ed-pick" onClick={() => acts.goHole(null)} aria-label={`${holeName(hole)}. Show all holes`}>
          {holeName(hole)}
          <Icon name="updown" />
        </button>
      }
      left={
        <button className="ed-round" aria-label="Previous hole" disabled={holes.length < 2} onClick={() => step(-1)}>
          <Icon name="back" />
        </button>
      }
      right={
        <button className="ed-round" aria-label="Next hole" disabled={holes.length < 2} onClick={() => step(1)}>
          <Icon name="next" />
        </button>
      }
    >
      {added && (
        <button className="btn" onClick={() => acts.start({ do: 'hole', number: next })}>
          <Icon name="plus" />
          Add hole {next}
        </button>
      )}
      <ul className="ed-tiles" aria-label={`What is on ${holeName(hole).toLowerCase()}`}>
        {about.map((a) => (
          <li key={a.part}>
            <button onClick={() => tap(a)}>
              <Mark state={a.state} />
              <span>
                <b>{NAMES[a.part]}</b>
                <small>{a.text}</small>
                {a.mine && <small className="ed-changed">You changed this</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="group">
        <a className="row" href={`#${coursePath(course.id, 'cards')}`}>
          <span className="row-text">
            Par, stroke index and lengths<small>They go on your scorecard</small>
          </span>
          <Icon name="next" />
        </a>
        {mine.length > 0 && !isDrawn(hole.id) && (
          <button className="row action" onClick={() => void acts.commit({ changes: [], drops: [...new Set(mine.flatMap((e) => sameAs(course, e)))] }, `${holeName(hole)} put back`)}>
            Put this hole back how the map had it
          </button>
        )}
        <button
          className="row action danger"
          onClick={async () => {
            const shared = course.pack.holes.some((h) => h.id !== hole.id && mapLine(h.id) === mapLine(hole.id));
            const p = removeHole(course.id, course.edits, hole.id, shared);
            if (await acts.commit(p, `${holeName(hole)} deleted`)) acts.goHole(null);
          }}
        >
          Delete this hole
        </button>
      </div>
    </Panel>
  );
}

// ---- Parts of a hole ----

export function PartPanel({ part, hole, acts }: { part: Exclude<Part, 'line'>; hole: Hole; acts: Acts }) {
  const up = <Up to={holeName(hole).toLowerCase()} onClick={() => acts.open(null)} />;
  if (part === 'tee') return <TeePanel hole={hole} acts={acts} up={up} />;
  if (part === 'green') return <GreenPanel hole={hole} acts={acts} up={up} />;
  if (part === 'number') return <NumberPanel hole={hole} acts={acts} up={up} />;
  return <ShapesPanel key={part} part={part} hole={hole} acts={acts} up={up} />;
}
interface PartProps {
  hole: Hole;
  acts: Acts;
  up: ReactNode;
}

const editFor = (course: Course, field: CourseEdit['field'], target: string): CourseEdit | undefined => course.edits.find((e) => e.field === field && onHole(course, e, target));

const Swatch = ({ colour }: { colour: string | null }) => <span className={`ed-swatch tee-${colour ?? 'none'}`} aria-hidden />;

function TeePanel({ hole, acts, up }: PartProps) {
  const { course, units } = acts;
  const tees = teesOf(course, hole);
  const have = new Set(tees.map((t) => t.colour));
  // Names already used on this course come first: they are the ones on its card.
  const used = new Set([...Object.values(course.teeSpots).flat().map((t) => t.colour), ...course.cards.map((c) => c.colour), ...course.pack.holes.flatMap((h) => teesOf(course, h).map((t) => t.colour))]);
  const others = TEE_COLOURS.filter((c) => !have.has(c)).sort((a, b) => Number(used.has(b)) - Number(used.has(a)));
  const line = editFor(course, 'line', hole.id);
  const about = (t: Tee): string =>
    t.spot ? (t.spot.accuracyM === null ? 'Placed on the map' : `Marked by standing on it, to within ${units.say(Math.max(1, t.spot.accuracyM))}`) : t.colour ? 'From the map' : 'From the map, colour not known';
  return (
    <Panel title="Tees" left={up}>
      <div className="group">
        {tees.map((t) => (
          <div key={t.key} className="row ed-item">
            <Swatch colour={t.colour} />
            <span className="row-text">
              {t.name}
              <small>{about(t)}</small>
            </span>
            {(t.colour || t.spot) && (
              <button className="btn grey small" aria-label={`Move the ${t.name.toLowerCase()} tee`} onClick={() => acts.start({ do: 'tee', name: t.name, colour: t.colour })}>
                Move
              </button>
            )}
            {t.spot && (
              <button
                className="ed-round"
                aria-label={`Remove your ${t.name.toLowerCase()} tee`}
                onClick={() => void acts.commit({ changes: [], drops: course.edits.flatMap((e) => (e.field === 'tee' && e.key === t.key && onHole(course, e, hole.id) ? [e.id] : [])) }, `${t.name} tee removed`)}
              >
                <Icon name="bin" />
              </button>
            )}
          </div>
        ))}
        {!tees.length && <p className="row">No tees on the map for this hole yet.</p>}
      </div>
      <section className="ed-block">
        <h2>Mark a tee by its colour</h2>
        <div className="ed-colours">
          {others.map((c) => (
            <button key={c} onClick={() => acts.start({ do: 'tee', name: capital(c), colour: c })}>
              <Swatch colour={c} />
              {capital(c)}
            </button>
          ))}
        </div>
      </section>
      <div className="group">
        <button className="row action" onClick={() => acts.start({ do: 'start' })}>
          <Icon name="move" />
          Move the start of the hole line
        </button>
        {line && !isDrawn(hole.id) && <PutBack acts={acts} edit={line} what="Hole line" />}
      </div>
    </Panel>
  );
}

/** The change itself and, on a nine played twice, the same one to the other hole along that line. */
const sameAs = (course: Course, edit: CourseEdit): string[] =>
  course.edits.flatMap((e) =>
    e.id === edit.id || (edit.field === 'line' && e.field === 'line' && mapLine(e.target) === mapLine(edit.target) && JSON.stringify(e.value) === JSON.stringify(edit.value)) ? [e.id] : [],
  );
const PutBack = ({ acts, edit, what }: { acts: Acts; edit: CourseEdit; what: string }) => (
  <button className="row action" onClick={() => void acts.commit({ changes: [], drops: sameAs(acts.course, edit) }, `${what} put back`)}>
    <Icon name="undo" />
    Put back how the map had it
  </button>
);

function GreenPanel({ hole, acts, up }: PartProps) {
  const { course } = acts;
  const own = greenEdit(course, hole.id);
  const mine = own?.value ?? null;
  const shape = hole.green.featureId ? course.pack.features.find((x) => x.id === hole.green.featureId) : undefined;
  const spots: [Tool['do'] & ('middle' | 'front' | 'back'), string, boolean, string][] = [
    ['middle', 'Middle', true, mine ? 'Placed by you' : shape ? 'From the outline' : 'End of the hole line'],
    ['front', 'Front', !!hole.green.front, mine?.front ? 'Placed by you' : hole.green.front ? 'From the outline' : 'Not known'],
    ['back', 'Back', !!hole.green.back, mine?.back ? 'Placed by you' : hole.green.back ? 'From the outline' : 'Not known'],
  ];
  return (
    <Panel title="Green" left={up}>
      <div className="group">
        {spots.map(([what, name, known, how]) => (
          <div key={what} className="row ed-item">
            <Mark state={known ? 'ok' : 'unknown'} />
            <span className="row-text">
              {name}
              <small>{how}</small>
            </span>
            <button className="btn grey small" aria-label={`${known ? 'Move' : 'Set'} the ${what} of the green`} onClick={() => acts.start({ do: what })}>
              {known ? 'Move' : 'Set'}
            </button>
          </div>
        ))}
        <div className="row ed-item">
          <Mark state={shape ? 'ok' : 'missing'} />
          <span className="row-text">
            Outline
            <small>{!shape ? 'Not mapped' : isMine(course, shape.id) ? 'Drawn by you' : 'From the map'}</small>
          </span>
          {shape && (
            <button className="btn grey small" aria-label="Change the green’s outline" onClick={() => acts.start({ do: 'reshape', kind: 'green', id: shape.id })}>
              Change
            </button>
          )}
        </div>
        {shape && (
          <button className="row action danger" onClick={() => void acts.commit(removeShape(course.edits, shape.id), 'Green outline removed')}>
            <Icon name="bin" />
            Remove the outline
          </button>
        )}
        {own && <PutBack acts={acts} edit={own} what="Green" />}
      </div>
      {!shape && <AddShape kind="green" acts={acts} />}
      <Removed hole={hole} part="green" acts={acts} />
    </Panel>
  );
}

const ROUND: FeatureKind[] = ['bunker', 'green', 'water'];
function AddShape({ kind, acts }: { kind: FeatureKind; acts: Acts }) {
  const name = nameOf(kind);
  return (
    <section className="ed-block">
      <h2>{kind === 'out_of_bounds' ? 'Add out of bounds' : kind === 'water' ? 'Add water' : `Add a ${name}`}</h2>
      <div className="ed-pair">
        {ROUND.includes(kind) && (
          <button className="btn grey" onClick={() => acts.start({ do: 'round', kind })}>
            Round, 2 taps
          </button>
        )}
        <button className="btn grey" onClick={() => acts.start({ do: 'outline', kind })}>
          Draw its outline
        </button>
      </div>
    </section>
  );
}

function ShapesPanel({ part, hole, acts, up }: PartProps & { part: ShapePart }) {
  const { course, units } = acts;
  const shapes = inOrder(hole, shapesOf(course, hole, part));
  const none: Record<ShapePart, string> = {
    bunker: 'No bunkers are mapped here. There may still be some.',
    water: 'No water is mapped here. There may still be some.',
    fairway: 'The fairway isn’t mapped.',
    out_of_bounds: 'Out of bounds isn’t mapped here. Check the card or the white stakes.',
  };
  return (
    <Panel title={NAMES[part]} left={up}>
      <div className="group">
        {shapes.map((x) => (
          <button key={x.id} className="row" onClick={() => acts.select(x.id)}>
            <span className="row-text">
              {capital(nameOf(x.kind))}
              {x.name ? `, ${x.name}` : ''}
              <small>{shapeWords(hole, x, units)}</small>
            </span>
            <Yours mine={isMine(course, x.id)} />
            <Icon name="next" />
          </button>
        ))}
        {!shapes.length && <p className="row prose">{none[part]}</p>}
      </div>
      <AddShape kind={part} acts={acts} />
      <Removed hole={hole} part={part} acts={acts} />
    </Panel>
  );
}

/** Things of the map's that the player took away, so they can come back. */
function Removed({ hole, part, acts }: { hole: Hole; part: Part; acts: Acts }) {
  const { course, units } = acts;
  const gone = ownEdits(course, hole).filter((e) => e.field === 'shape' && e.value === null && partOfEdit(course, e) === part);
  if (!gone.length) return null;
  return (
    <section className="ed-block">
      <h2>Removed by you</h2>
      <div className="group">
        {gone.map((e) => {
          const x = course.original.features.find((f) => f.id === e.target)!;
          return (
            <div key={e.id} className="row ed-item">
              <span className="row-text">
                {capital(nameOf(x.kind))}
                <small>{shapeWords(hole, x, units)}</small>
              </span>
              <button className="btn grey small" onClick={() => void acts.commit({ changes: [], drops: [e.id] }, `${capital(nameOf(x.kind))} put back`)}>
                Put back
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ShapePanel({ shape, hole, acts, onUp }: { shape: CourseFeature; hole: Hole | null; acts: Acts; onUp: () => void }) {
  const { course, units } = acts;
  const name = nameOf(shape.kind);
  const edit = editFor(course, 'shape', shape.id);
  const part = partOf(shape.kind);
  return (
    <Panel title={capital(name)} left={<Up to={hole && part ? NAMES[part].toLowerCase() : 'the map'} onClick={onUp} />} right={<Yours mine={isMine(course, shape.id)} />}>
      {hole && <p className="ed-where">{placeWords(hole, middleOf(cornersOf(shape.geometry)), units)}</p>}
      <div className="group">
        {shape.geometry.type !== 'Point' && (
          <button className="row action" onClick={() => acts.start({ do: 'reshape', kind: shape.kind, id: shape.id })}>
            <Icon name="edit" />
            Change its shape
          </button>
        )}
        <button
          className="row action danger"
          onClick={async () => {
            if (await acts.commit(removeShape(course.edits, shape.id), `${capital(name)} deleted`)) onUp();
          }}
        >
          <Icon name="bin" />
          Delete it
        </button>
        {edit && !isDrawn(shape.id) && <PutBack acts={acts} edit={edit} what={capital(name)} />}
      </div>
    </Panel>
  );
}

function NumberPanel({ hole, acts, up }: PartProps) {
  const { course } = acts;
  const [ask, setAsk] = useState<{ number: number; other: Hole } | null>(null);
  const most = Math.max(18, ...course.pack.holes.map((h) => h.number ?? 0));
  const taken = new Map(course.pack.holes.filter((h) => h.id !== hole.id && h.number !== null).map((h) => [h.number!, h]));
  const edit = editFor(course, 'number', hole.id);
  const pick = (n: number) => {
    const other = taken.get(n);
    if (n === hole.number) return;
    if (other) setAsk({ number: n, other });
    else void acts.commit(save({ field: 'number', target: hole.id, value: n }), `Now hole ${n}`);
  };
  return (
    <Panel title={hole.number === null ? 'Which hole is this?' : 'Hole number'} left={up}>
      <div className="ed-numbers" role="group" aria-label="Hole number">
        {Array.from({ length: most }, (_, i) => i + 1).map((n) => (
          <button key={n} aria-pressed={n === hole.number} aria-label={taken.has(n) && n !== hole.number ? `${n}, used by another hole` : String(n)} data-used={taken.has(n) || undefined} onClick={() => pick(n)}>
            {n}
          </button>
        ))}
      </div>
      <p className="note">A dot means another hole has that number. Pick it to swap the two.</p>
      {edit && !isDrawn(hole.id) && (
        <div className="group">
          <PutBack acts={acts} edit={edit} what="Number" />
        </div>
      )}
      <Alert
        open={!!ask}
        onClose={() => setAsk(null)}
        title={hole.number === null ? `Hole ${ask?.number} is taken` : `Swap ${hole.number} and ${ask?.number}?`}
        text={
          hole.number === null
            ? `If this one is hole ${ask?.number}, the other one will have no number until you give it one.`
            : `Another hole is already number ${ask?.number}. It will become hole ${hole.number}.`
        }
        action={hole.number === null ? `Make this ${ask?.number}` : 'Swap'}
        onAction={() => {
          if (!ask) return;
          const plan = join(save({ field: 'number', target: hole.id, value: ask.number }), save({ field: 'number', target: ask.other.id, value: hole.number }));
          void acts.commit(plan, hole.number === null ? `Now hole ${ask.number}` : `Holes ${hole.number} and ${ask.number} swapped`);
          setAsk(null);
        }}
      />
    </Panel>
  );
}
