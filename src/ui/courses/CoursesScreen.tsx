import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bigGaps } from '../../course/completeness.ts';
import type { MyCourse } from '../../course/mine.ts';
import type { CourseSummary } from '../../course/provider.ts';
import { aToZ, isUnnamed, nearest, sayKm, search, whereabouts } from '../../course/search.ts';
import { distanceM } from '../../geo/geo.ts';
import { downloadMany, provider, saveMyCourse, useRunning, useSavedCourses } from '../../store/courses.ts';
import { db, type SavedCourse } from '../../store/db.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { useGps, useLocationAllowed, type Fix } from '../gps.ts';
import { Group, Screen } from '../layout.tsx';
import { cameFrom, coursePath } from '../route.ts';
import { toast } from '../toast.tsx';
import './list.css';
import { usePlace } from './place.ts';
import type { AreaProps } from './props.ts';

const ALL = provider.list();
const SORTED = aToZ(ALL);
const WHERE = new Map(ALL.filter(isUnnamed).map((c) => [c.id, whereabouts(c, ALL)]));
/** The nearest few. More would push the favourites off the first screen. */
const NEAR = 5;
const FAR_M = 100_000;
const OLD_MS = 10 * 60_000;

/** Kept while the app is open, so coming back from a course finds the list as it was left, from the first frame. */
const kept: { text: string; at: Fix | null; saved?: SavedCourse[] | undefined; mine?: MyCourse[] | undefined } = { text: '', at: null };
export const lastPosition = (): Fix | null => kept.at;

export const useMyCourses = (): MyCourse[] | undefined => (kept.mine = useLiveQuery(() => db.myCourses.toArray(), []) ?? kept.mine);

/** Beside the button that brings up the phone's question, so that they know why before it asks. */
export const WhyWhere = () => <p className="note">Your phone will ask if this app may use your location. It puts the nearest courses first, and stays on your phone.</p>;

/** Where the player is, near enough to sort courses. Asks the phone's permission question only after a tap. `first` is when it hasn't yet. */
export function useWhere() {
  const allowed = useLocationAllowed();
  const [at, setAt] = useState(kept.at);
  const [asked, setAsked] = useState(false);
  const fresh = at !== null && Date.now() - at.time < OLD_MS;
  const gps = useGps((allowed === 'yes' || asked) && !fresh);
  useEffect(() => {
    if (gps.fix) setAt((kept.at = gps.fix));
  }, [gps.fix]);
  return { at: at?.at ?? null, finding: gps.finding && !gps.problem, problem: gps.problem, ask: () => setAsked(true), first: allowed === 'ask' && !asked };
}

export function CoursesScreen({ current, wide }: AreaProps & { current?: string | undefined }) {
  const [text, setText] = useState(kept.text);
  kept.text = text;
  const saved = (kept.saved = useSavedCourses() ?? kept.saved);
  const mine = useMyCourses();
  const running = useRunning();
  const { at, finding, problem, ask, first } = useWhere();
  const ready = !!saved && !!mine;
  const box = usePlace<HTMLInputElement>('courses', ready, wide, () => true);
  useLayoutEffect(() => {
    // Back from a course, a screen reader or keyboard carries on from that course and not from the title.
    const id = /^courses\/([^/]+)/.exec(cameFrom())?.[1];
    if (!ready || wide || !id || document.activeElement !== document.body) return;
    const same = box.current!.closest('main')!.querySelectorAll<HTMLElement>(`[data-row$="/${CSS.escape(decodeURIComponent(id))}"] > a`);
    [...same].find((a) => a.getBoundingClientRect().top > 0 && a.getBoundingClientRect().bottom < innerHeight)?.focus({ preventScroll: true });
  }, [ready]);

  const near = useMemo(() => (at ? nearest(ALL, at) : []), [at]);
  const found = useMemo(() => (text.trim() ? search(ALL, text, at ? near.map((x) => x.course) : SORTED) : null), [text, near]);
  const typed = useRef(text);
  useLayoutEffect(() => {
    // The best match is at the top, and the box can be typed in from anywhere down the list.
    if (typed.current !== text) ((wide && box.current!.closest('.panes > div')) || document.scrollingElement!).scrollTo(0, 0);
    typed.current = text;
  }, [text]);
  const count = found && found.matches.length + (found.region?.courses.length ?? 0);
  useEffect(() => {
    if (count !== null) announce(count === 1 ? '1 course' : count ? `${count} courses` : 'No courses found');
  }, [text, count]);

  // A new favourite makes the list above it longer. Keep the star under the thumb that tapped it.
  const tapped = useRef<{ star: Element; top: number } | null>(null);
  const toggle = useRef((c: CourseSummary, favourite: boolean, star: Element) => {
    tapped.current = { star, top: star.getBoundingClientRect().top };
    void saveMyCourse(c.id, { favourite });
    announce(favourite ? `${c.name} is a favourite` : `${c.name} is no longer a favourite`);
  }).current;
  useLayoutEffect(() => {
    const t = tapped.current;
    tapped.current = null;
    if (!t?.star.isConnected) return;
    const moved = t.star.getBoundingClientRect().top - t.top;
    if (moved) (t.star.closest(wide ? '.panes > div' : 'html') ?? document.scrollingElement!).scrollBy(0, moved);
  }, [mine]);

  const stars = new Set(mine?.filter((m) => m.favourite).map((m) => m.id));
  const phone = new Set(saved?.map((s) => s.id));
  const opened = new Map(mine?.map((m) => [m.id, m.openedAt ?? 0]));
  /** The same course can be in two groups, so a row's name has its group in it. */
  const rows = (group: string, list: CourseSummary[]): ReactNode =>
    list.map((c) => (
      <CourseRow
        key={c.id}
        row={`${group}/${c.id}`}
        course={c}
        km={at ? sayKm(distanceM(at, c.centre)) : null}
        state={running.includes(c.id) ? 'Downloading' : phone.has(c.id) ? 'On this phone' : null}
        star={stars.has(c.id)}
        current={c.id === current}
        toggle={toggle}
      />
    ));
  const inOrder = at ? near.map((x) => x.course) : SORTED;
  const favourites = inOrder.filter((c) => stars.has(c.id));
  const toGet = favourites.flatMap((c) => (phone.has(c.id) || running.includes(c.id) ? [] : c.id));
  const others = ALL.filter((c) => phone.has(c.id) && !stars.has(c.id)).sort((a, b) => (opened.get(b.id) ?? 0) - (opened.get(a.id) ?? 0));

  return (
    <Screen title="Courses">
      <div className="find">
        <label>
          <Icon name="search" />
          <input
            ref={box}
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
          <button
            aria-label="Clear the search"
            onClick={() => {
              setText('');
              box.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      {!ready ? null : found ? (
        <>
          {count === 0 && (
            <div className="empty">
              <p className="lead">
                No course found for “{text.trim()}”. Check the spelling, or try the next town. Only South Island courses are in the app so far.
              </p>
              <button className="btn grey" onClick={() => setText('')}>
                Show every course
              </button>
            </div>
          )}
          {found.matches.length > 0 && <Group title={found.matches.length === 1 ? '1 course' : `${found.matches.length} courses`}>{rows('found', found.matches)}</Group>}
          {found.near && <Group title={`Near ${found.near.name}`}>{rows('around', found.near.courses)}</Group>}
          {found.region && <Group title={`In or near ${found.region.name}`}>{rows('region', found.region.courses)}</Group>}
        </>
      ) : (
        <>
          {at ? (
            <Group title="Closest to you" note={near[0]!.m > FAR_M ? 'Only South Island courses are in the app so far.' : undefined}>
              {rows('near', near.slice(0, NEAR).map((x) => x.course))}
            </Group>
          ) : problem ? (
            <p className="warn" role="alert">
              {problem}
            </p>
          ) : finding ? (
            <p className="finding" role="status">
              Finding where you are…
            </p>
          ) : (
            <section className="section">
              <button className="btn grey" onClick={ask}>
                <Icon name="here" />
                Find courses near me
              </button>
              {first && <WhyWhere />}
            </section>
          )}
          {favourites.length > 0 && (
            <Group title="Favourites">
              {rows('star', favourites)}
              {toGet.length > 1 && (
                <button className="row action" onClick={() => void get(toGet)}>
                  Download {toGet.length} favourites
                </button>
              )}
            </Group>
          )}
          {others.length > 0 && <Group title={favourites.some((c) => phone.has(c.id)) ? 'Also on this phone' : 'On this phone'}>{rows('phone', others)}</Group>}
          <section className="section all">
            <h2>All courses, A to Z</h2>
            {LETTERS.map(([letter, list]) => (
              <div key={letter}>
                <h3>{letter}</h3>
                <div className="group">{rows('all', list)}</div>
              </div>
            ))}
            <p className="note">{ALL.length} South Island courses. The North Island isn’t in the app yet.</p>
          </section>
        </>
      )}
    </Screen>
  );
}

/** The reason is on each course's own screen, with a way to try again. */
async function get(ids: string[]): Promise<void> {
  const { failed } = await downloadMany(ids);
  if (failed.length) toast(failed.length === 1 ? '1 course didn’t fully download. Open it to see why.' : `${failed.length} courses didn’t fully download. Open one to see why.`);
}

const letterOf = (c: CourseSummary): string => {
  if (isUnnamed(c)) return 'No name on the map';
  const first = c.name.normalize('NFD').charAt(0).toUpperCase();
  return /\d/.test(first) ? '0 to 9' : first;
};
const LETTERS = SORTED.reduce<[string, CourseSummary[]][]>((out, c) => {
  const letter = letterOf(c);
  if (out.at(-1)?.[0] === letter) out.at(-1)![1].push(c);
  else out.push([letter, [c]]);
  return out;
}, []);

const holes = (n: number): string | null => (n === 0 ? null : n % 9 === 0 ? `${n} holes` : `${n} ${n === 1 ? 'hole' : 'holes'} mapped`);

interface RowProps {
  row: string;
  course: CourseSummary;
  km: string | null;
  state: string | null;
  star: boolean;
  current: boolean;
  toggle: (c: CourseSummary, on: boolean, star: Element) => void;
}
const CourseRow = memo(function CourseRow({ row, course: c, km, state, star, current, toggle }: RowProps) {
  const where = WHERE.get(c.id);
  const gaps = bigGaps(c);
  return (
    <div className="row course" data-row={row}>
      <a href={`#${coursePath(c.id)}`} aria-current={current || undefined}>
        <span>{c.name}</span>
        {where && <small>{where}</small>}
        <small>{[km, holes(c.holes), state].filter(Boolean).join(' · ')}</small>
        {gaps.length > 0 && (
          <small className="lacks">
            {gaps.map((g) => (
              <i key={g}>{g}</i>
            ))}
          </small>
        )}
      </a>
      <button aria-pressed={star} aria-label={`Favourite, ${c.name}${where ? `, ${where}` : ''}`} onClick={(e) => toggle(c, !star, e.currentTarget)}>
        <Icon name="star" />
      </button>
    </div>
  );
});
