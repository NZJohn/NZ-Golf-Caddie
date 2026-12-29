import type { ReactNode } from 'react';
import { goodHeights, shapeOf, trouble, type Trouble } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import type { PhotoPack } from '../../course/photo.ts';
import { sayFact, type Fact, type HoleInfo } from '../../course/scorecard.ts';
import type { Hole } from '../../course/types.ts';
import { Estimate } from '../controls.tsx';
import { Group, LinkRow } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { Units } from '../units.ts';

const SHAPES = { straight: 'Straight', left: 'Bends left', right: 'Bends right', both: 'Bends both ways' } as const;

/** "6 m up", from where someone stands to where they are going. */
export const sayClimb = (m: number, units: Units): string => (units.show(Math.abs(m)) === 0 ? 'level' : `${units.say(Math.abs(m))} ${m > 0 ? 'up' : 'down'}`);

const SIDES = { left: 'Left', right: 'Right', both: 'Both sides', across: 'Across the hole' } as const;
const where = (t: Trouble, hole: Hole, units: Units): string => {
  const { from, to } = t.over ?? t;
  const [a, b] = [units.show(from), units.show(to)];
  // Water all down one side is more than "by the green".
  const spot = b === 0 ? 'By the tee' : t.atGreen && to - from < 60 ? 'By the green' : from > hole.lineLengthM - 1 ? 'Past the green' : null;
  if (spot) return t.side === 'left' || t.side === 'right' ? `${spot}, ${t.side}` : spot;
  return `${SIDES[t.side]}, ${b - a < 3 ? b : `${a} to ${b}`}\u00a0${units.short} from the tee`;
};

interface Props {
  course: Course;
  hole: Hole;
  info: HoleInfo;
  climbM: number | null;
  photo: PhotoPack | null;
  units: Units;
  /** The close-up of the green, where there is one. */
  children?: ReactNode;
}
/** Everything the map shows about a hole, in words. */
export function HoleDetails({ course, hole, info, climbM, photo, units, children }: Props) {
  const { pack } = course;
  const all = trouble(pack, hole);
  const row = (label: string, value: ReactNode) => (
    <div className="row fact">
      <span className="row-text">{label}</span>
      <b>{value}</b>
    </div>
  );
  const missing = <span className="missing">Not known</span>;
  // One line for each set of tees where they differ.
  const fact = (label: string, f: Fact) =>
    f.varies ? (
      <div className="row fact each">
        <span className="row-text">{label}</span>
        <ul>
          {f.varies.map((v) => (
            <li key={v.label}>
              {v.label} <b>{v.value}</b>
            </li>
          ))}
        </ul>
      </div>
    ) : (
      row(label, sayFact(f) || missing)
    );
  const list = (kind: Trouble['kind'], name: string, none: string) => {
    const some = all.filter((t) => t.kind === kind);
    if (!some.length) return <div className="row fact">{none}</div>;
    return (
      <div className="row fact each">
        <span className="row-text">
          {name}
          <small>
            {some.map((t) => (
              <span key={t.id}>{where(t, hole, units)}</span>
            ))}
          </small>
        </span>
        <b>{some.length}</b>
      </div>
    );
  };
  return (
    <>
      <Group>
        {fact('Par', info.par)}
        {fact('Stroke index', info.strokeIndex)}
        {row(
          'Length',
          info.lengthM.value === null ? missing : (
            <>
              {info.lengthM.source === 'derived' && <Estimate>From the map</Estimate>} {units.say(info.lengthM.value)}
            </>
          ),
        )}
        {row('Shape', SHAPES[shapeOf(hole)])}
        {!course.heightsHidden && row('Tee to green', climbM === null ? <span className="missing">{goodHeights(pack) ? 'Height not known' : 'Only rough heights'}</span> : sayClimb(climbM, units))}
        {row('Green', hole.green.depthM === null ? <span className="missing">Edge not mapped</span> : `${units.say(hole.green.depthM)} deep`)}
      </Group>
      <Group title="On the map" note="Only what someone has mapped. There may be more out there.">
        {list('bunker', 'Bunkers', 'Bunkers not mapped')}
        {list('water', 'Water', 'Water not mapped')}
      </Group>
      {children}
      <Group>
        <LinkRow href={`#${coursePath(course.id, 'edit', hole.id)}`} icon="edit" colour="#5a5a60" label="Fix this hole" />
        <LinkRow href={`#${coursePath(course.id, 'cards')}`} icon="card" colour="#b0561c" label="Scorecards" />
      </Group>
      <Sources course={course} photo={photo} />
    </>
  );
}

/** Where the map comes from, with the full credits. */
export const Sources = ({ course, photo }: { course: Course; photo: PhotoPack | null }) => (
  <p className="note">
    Course map © OpenStreetMap contributors, ODbL.{photo && ` ${photo.meta.attribution}.`}
    {course.heightsHidden
      ? ' Heights and slopes are hidden until your competition round is finished.'
      : goodHeights(course.pack)
        ? ' Heights from the LINZ laser survey, CC BY 4.0.'
        : ' There is no laser survey here, so heights are left out.'}
  </p>
);
