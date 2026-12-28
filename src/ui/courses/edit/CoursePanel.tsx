/** Every hole at a glance, and the things that are about the whole course. */
import { useState } from 'react';
import type { Course } from '../../../course/mine.ts';
import type { Hole } from '../../../course/types.ts';
import { Icon } from '../../controls.tsx';
import { Alert, BackButton } from '../../layout.tsx';
import { coursePath } from '../../route.ts';
import { holeName, nextNumber, toFix } from './about.ts';
import { Panel, type Acts } from './Panels.tsx';

export function CoursePanel({ holes, acts, onShare, onQuestions }: { holes: Hole[]; acts: Acts; onShare: () => void; onQuestions: () => void }) {
  const { course, units } = acts;
  const [asking, setAsking] = useState(false);
  const next = nextNumber(course.pack.holes);
  const fixes = new Map(holes.map((h) => [h.id, toFix(course, h, units)]));
  const poor = holes.filter((h) => fixes.get(h.id)!.length);
  const add = (
    <button className={holes.length ? 'btn grey' : 'btn'} onClick={() => acts.start({ do: 'hole', number: next })}>
      <Icon name="plus" />
      Add hole {next}
    </button>
  );
  return (
    <Panel title={holes.length ? 'Pick a hole to fix' : 'No holes yet'}>
      {course.orphans.length > 0 && (
        <button className="warn ed-ask" onClick={onQuestions}>
          <span>
            <b>The map has changed.</b> {course.orphans.length === 1 ? 'One of your changes needs' : `${course.orphans.length} of your changes need`} a look.
          </span>
          <Icon name="next" />
        </button>
      )}
      {holes.length > 0 ? (
        <>
          <p className="ed-where">{summary(poor)}</p>
          <ul className="ed-holes" aria-label="Holes">
            {holes.map((h) => {
              const fix = fixes.get(h.id)!;
              return (
                <li key={h.id}>
                  <button aria-label={`${holeName(h)}. ${fix.length ? `Worth a look: ${fix.join(', ')}` : 'Nothing stands out'}`} onClick={() => acts.goHole(h.id)}>
                    <b>{h.number ?? '?'}</b>
                    <Icon name={fix.length ? 'warn' : 'check'} />
                  </button>
                </li>
              );
            })}
          </ul>
          {add}
        </>
      ) : (
        <>
          <p className="ed-hint">{course.original.holes.length ? 'You’ve deleted every hole.' : 'Nobody has mapped the holes here.'} Add them one at a time: the tee, then the green. That’s enough to play with.</p>
          {add}
        </>
      )}
      <div className="group">
        <button className="row action" onClick={onShare}>
          <Icon name="share" />
          Share this course, or load one
        </button>
        {course.edits.length > 0 && (
          <button className="row action danger" onClick={() => setAsking(true)}>
            <Icon name="undo" />
            Put the whole course back
          </button>
        )}
      </div>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title="Put the whole course back?"
        text={`This drops ${course.edits.length === 1 ? 'your one change' : `all ${course.edits.length} of your changes`} and shows the course as the map has it. Undo brings them back.`}
        action="Put back"
        onAction={() => {
          setAsking(false);
          void acts.commit({ changes: [], drops: course.edits.map((e) => e.id) }, 'Whole course put back');
        }}
      />
    </Panel>
  );
}

function summary(poor: Hole[]): string {
  if (!poor.length) return 'Every hole has a tee, a green and a number.';
  const names = poor.map((h) => h.number ?? '?');
  if (poor.length > 8) return `${poor.length} holes are worth a look. They have an exclamation mark.`;
  return `Worth a look: ${names.join(', ')}.`;
}

export const backTo = (course: Pick<Course, 'id'>) => <BackButton to={coursePath(course.id)} />;
