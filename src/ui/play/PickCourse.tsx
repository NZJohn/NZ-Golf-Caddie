import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { bigGaps } from '../../course/completeness.ts';
import type { CourseSummary } from '../../course/provider.ts';
import { aToZ, isUnnamed, nearest, sayKm, search, whereabouts } from '../../course/search.ts';
import { distanceM } from '../../geo/geo.ts';
import type { Round } from '../../round/types.ts';
import { provider, useSavedCourses } from '../../store/courses.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { useMyCourses, useWhere, WhyWhere } from '../courses/CoursesScreen.tsx';
import '../courses/list.css';
import { Group } from '../layout.tsx';

const ALL = provider.list();
const SORTED = aToZ(ALL);
const NEAR = 4;

/** Which course to play. Nearest first when the phone may say where it is, then the ones played or opened lately. */
export function PickCourse({ rounds, href }: { rounds: Round[]; href: (id: string) => string }) {
  const [text, setText] = useState('');
  const saved = useSavedCourses();
  const mine = useMyCourses();
  const { at, finding, problem, ask, first } = useWhere();
  const near = useMemo(() => (at ? nearest(ALL, at) : []), [at]);
  const found = useMemo(() => (text.trim() ? search(ALL, text, at ? near.map((x) => x.course) : SORTED) : null), [text, near]);
  const count = found && found.matches.length + (found.region?.courses.length ?? 0);
  useEffect(() => {
    if (count !== null) announce(count === 1 ? '1 course' : count ? `${count} courses` : 'No courses found');
  }, [text, count]);
  if (!saved || !mine) return null;

  const phone = new Set(saved.map((s) => s.id));
  const close = near.slice(0, NEAR).map((x) => x.course);
  const byId = new Map(ALL.map((c) => [c.id, c]));
  const list = (ids: string[], not: CourseSummary[]): CourseSummary[] => [...new Set(ids)].flatMap((id) => byId.get(id) ?? []).filter((c) => !not.includes(c));
  const played = list([...rounds.map((r) => r.courseId), ...mine.filter((m) => m.openedAt).sort((a, b) => b.openedAt! - a.openedAt!).map((m) => m.id)], close).slice(0, 5);
  const stars = list(mine.filter((m) => m.favourite).map((m) => m.id), [...close, ...played]);
  const here = list([...phone], [...close, ...played, ...stars]);
  const rows = (courses: CourseSummary[]): ReactNode =>
    courses.map((c) => {
      const km = at && sayKm(distanceM(at, c.centre));
      const about = [isUnnamed(c) && whereabouts(c, ALL), km, phone.has(c.id) ? 'On this phone' : 'Not downloaded', ...bigGaps(c).filter((g) => g === 'Outline only' || g === 'Holes not numbered')];
      return (
        <a key={c.id} className="row" href={href(c.id)}>
          <span className="row-text">
            <b>{c.name}</b>
            <small>{about.filter(Boolean).join(' · ')}</small>
          </span>
          <Icon name="next" />
        </a>
      );
    });

  const many = `There are ${ALL.length} in the South Island.`;
  return (
    <>
      <div className="find">
        <label>
          <Icon name="search" />
          <input
            type="search"
            aria-label="Search courses"
            placeholder="Name, town or region"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        {text && (
          <button aria-label="Clear the search" onClick={() => setText('')}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {found ? (
        <>
          {count === 0 && <p className="lead">No course found for “{text.trim()}”. Only South Island courses are in the app so far.</p>}
          {found.matches.length > 0 && <Group title={found.matches.length === 1 ? '1 course' : `${found.matches.length} courses`}>{rows(found.matches)}</Group>}
          {found.near && <Group title={`Near ${found.near.name}`}>{rows(found.near.courses)}</Group>}
          {found.region && <Group title={`In or near ${found.region.name}`}>{rows(found.region.courses)}</Group>}
        </>
      ) : close.length > 0 ? (
        <Group title="Closest to you">{rows(close)}</Group>
      ) : problem ? (
        <p className="warn" role="alert">
          {problem}
        </p>
      ) : (
        <section className="section">
          <button className="btn grey" disabled={finding} onClick={ask}>
            <Icon name="here" />
            {finding ? 'Finding where you are' : 'Find courses near me'}
          </button>
          {first && <WhyWhere />}
        </section>
      )}
      {!found &&
        (played.length + stars.length + here.length ? (
          <div className="far">
            {played.length > 0 && <Group title="Recent">{rows(played)}</Group>}
            {stars.length > 0 && <Group title="Favourites">{rows(stars)}</Group>}
            {here.length > 0 && <Group title={close.length + played.length + stars.length ? 'Also on this phone' : 'On this phone'}>{rows(here)}</Group>}
            <p className="note">Search for any other course. {many}</p>
          </div>
        ) : (
          <p className="note">
            {close.length ? 'Search for any other course.' : 'Or search for it.'} {many}
          </p>
        ))}
    </>
  );
}
