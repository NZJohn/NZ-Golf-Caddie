/** Which rounds the numbers are about, and changing that. The same row is on every page that goes by it. */
import { useState } from 'react';
import { Choice, Icon, Select, Switch } from '../controls.tsx';
import { Group, Sheet } from '../layout.tsx';
import { EVERYTHING, PERIODS } from './filter.ts';
import type { StatsProps } from './props.ts';

const named = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Courses played, the most often first. */
function coursesIn(all: StatsProps['all']): [string, string][] {
  const seen = new Map<string, { name: string; n: number }>();
  for (const r of all) seen.set(r.courseId, { name: seen.get(r.courseId)?.name ?? r.courseName, n: (seen.get(r.courseId)?.n ?? 0) + 1 });
  return [...seen].sort((a, b) => b[1].n - a[1].n).map(([id, { name }]) => [id, name]);
}

export function Which({ all, rounds, working, filter, setFilter }: StatsProps) {
  const [open, setOpen] = useState(false);
  const courses = coursesIn(all);
  const period = PERIODS.find(([p]) => p === filter.period)![1];
  const course = courses.find(([id]) => id === filter.courseId)?.[1];
  const about = [course ?? (courses.length > 1 ? 'Every course' : null), filter.competition && 'competition only', named(rounds.length, 'round')].filter(Boolean).join(', ');
  return (
    <>
      <div className="group">
        <button className="row which" onClick={() => setOpen(true)}>
          <span className="row-text">
            {period}
            <small>{about}</small>
          </span>
          <span className="change">Change</span>
        </button>
        {working > 0 && (
          <p className="row prose" role="status">
            Working out {named(working, 'more round')}…
          </p>
        )}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Which rounds">
        <div className="group">
          <div className="row stack">
            <Choice label="When" value={filter.period} options={PERIODS} onChange={(v) => setFilter({ period: v })} />
          </div>
          {courses.length > 1 && (
            <div className="row">
              <span className="row-text">Course</span>
              <Select label="Course" value={filter.courseId ?? ''} options={[['', 'Every course'], ...courses]} onChange={(v) => setFilter({ courseId: v || null })} />
            </div>
          )}
          <Switch label="Competition rounds only" value={filter.competition} onChange={(v) => setFilter({ competition: v })} />
        </div>
        <p className="lead" role="status">
          {rounds.length ? `${named(rounds.length, 'round')} of ${all.length}.` : 'No rounds fit that.'}
        </p>
      </Sheet>
    </>
  );
}

/** In place of numbers, when no round fits what was picked. */
export const NoneFit = ({ all, setFilter }: StatsProps) => (
  <div className="empty">
    <p className="lead">No rounds fit that. You have {named(all.length, 'finished round')} in all.</p>
    <button className="btn grey" onClick={() => setFilter(EVERYTHING)}>
      <Icon name="undo" />
      Show every round
    </button>
  </div>
);
