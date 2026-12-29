import { useEffect, useRef, useState } from 'react';
import { bigGaps, completeness, coursePar, mainHoles, type Completeness, type Gap } from '../../course/completeness.ts';
import type { Course } from '../../course/mine.ts';
import type { CourseSummary } from '../../course/provider.ts';
import { holeInfo, sayFact, type Fact } from '../../course/scorecard.ts';
import { isUnnamed, sayKm, whereabouts } from '../../course/search.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM } from '../../geo/geo.ts';
import { provider, removeDownload, saveMyCourse, sayBytes, useCourse, useDownload, type Download } from '../../store/courses.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Alert, BackButton, Group, LinkRow, Screen, Sheet } from '../layout.tsx';
import { coursePath } from '../route.ts';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import { lastPosition, useMyCourses } from './CoursesScreen.tsx';
import './list.css';
import { usePlace } from './place.ts';
import type { CourseProps } from './props.ts';

/** `resting` means nobody picked it: it is only filling the other half of a wide screen. */
export function CourseScreen({ courseId, wide, units, resting }: CourseProps & { resting?: boolean }) {
  const about = provider.list().find((c) => c.id === courseId);
  const course = useCourse(courseId);
  const download = useDownload(courseId);
  const mine = useMyCourses();
  const favourite = !!mine?.find((m) => m.id === courseId)?.favourite;
  // Once shown it stays: when a download ends, there is a moment with a course saved and not yet read.
  const shown = useRef(false);
  const ready = (shown.current ||= download.saved !== undefined && (!download.saved || !!course));
  const top = usePlace<HTMLDivElement>(`courses/${courseId}`, ready, wide, (from) => from.startsWith(`${coursePath(courseId)}/`));
  useEffect(() => {
    if (about && !resting) void saveMyCourse(courseId, { openedAt: Date.now() }).catch(() => undefined); // only a comfort
  }, [courseId, resting]);

  const back = !wide && <BackButton to="courses">Courses</BackButton>;
  if (!about) {
    return (
      <Screen title="Course" pushed={!wide} left={back}>
        <div className="empty" ref={top}>
          <p className="lead">That course isn’t in this version of the app.</p>
          <a className="btn grey" href="#courses">
            See every course
          </a>
        </div>
      </Screen>
    );
  }
  const link = (...rest: string[]): string => `#${coursePath(courseId, ...rest)}`;
  const c = course ? completeness(course) : null;
  return (
    <Screen
      title={about.name}
      pushed={!wide}
      left={back}
      right={
        <button
          className="nav-btn round star"
          aria-label="Favourite"
          aria-pressed={favourite}
          onClick={() => {
            void saveMyCourse(courseId, { favourite: !favourite });
            announce(favourite ? 'No longer a favourite' : 'Added to your favourites');
          }}
        >
          <Icon name="star" />
        </button>
      }
    >
      <Lead about={about} course={course} units={units} at={top} />
      {ready && (
        <>
          <DownloadPanel about={about} d={download} />
          {course && c && (
            <>
              <Group>
                <LinkRow href={link('map')} icon="map" colour="#2c7be5" label="Map" />
                <LinkRow href={link('cards')} icon="card" colour="#b0561c" label="Scorecards" value={course.cards.length ? String(course.cards.length) : 'None yet'} />
                <LinkRow href={link('edit')} icon="edit" colour="#5a5a60" label="Fix the map" value={changes(course)} />
              </Group>
              <Missing id={courseId} c={c} link={link} />
              <Holes course={course} units={units} link={link} />
            </>
          )}
          <About about={about} course={course} />
          {download.saved && <Remove name={about.name} id={courseId} bytes={download.saved.bytes + download.saved.photoBytes} />}
        </>
      )}
    </Screen>
  );
}

/** Changes to something that has since gone from the map need the player to decide. */
const changes = ({ edits, orphans }: Course): string =>
  orphans.length ? `${orphans.length} to check` : edits.length ? (edits.length === 1 ? '1 change' : `${edits.length} changes`) : '';
const holeCount = (n: number): string => (n === 1 ? '1 hole' : `${n} holes`);

function Lead({ about, course, units: u, at }: { about: CourseSummary; course: Course | null | undefined; units: Units; at: React.Ref<HTMLDivElement> }) {
  const holes = course ? mainHoles(course) : [];
  const n = course ? holes.length : about.holes;
  const position = lastPosition();
  const par = course ? coursePar(course) : [];
  const count = n ? (n % 9 === 0 ? holeCount(n) : `${holeCount(n)} mapped`) : 'No holes mapped';
  const say = par.length > 0 && `par ${par.map((p) => (p.label === 'Par' ? p.par : `${p.par} for ${p.label.replace('Par, ', '')}`)).join(' and ')}`;
  const length = holes.length > 0 && `About ${u.show(holes.reduce((s, h) => s + h.lineLengthM, 0)).toLocaleString('en-NZ')}\u00a0${u.short} on the map`;
  const km = position && sayKm(distanceM(position.at, about.centre));
  const away = km && `${length ? km.toLowerCase() : km} from you`;
  return (
    <div className="lead" ref={at}>
      {isUnnamed(about) && <p>{whereabouts(about, provider.list())}. The map has no name for it.</p>}
      <p>
        {count}
        {say && `, ${say}`}
      </p>
      {(length || away) && <p>{[length, away].filter(Boolean).join(', ')}</p>}
    </div>
  );
}

function DownloadPanel({ about, d }: { about: CourseSummary; d: Download }) {
  const was = useRef(d.state);
  useEffect(() => {
    if (was.current === 'downloading' && d.state === 'ready') {
      announce(`${about.name} is on this phone`);
      // The button that was in use has gone. Carry on from what came in its place.
      if (document.activeElement === document.body) [...document.querySelectorAll('main')].pop()?.querySelector<HTMLElement>('a.row')?.focus({ preventScroll: true });
    }
    if (was.current !== 'downloading' && d.state === 'downloading') announce('Downloading');
    was.current = d.state;
  }, [d.state]);

  const all = about.bytes + (about.photo?.bytes ?? 0);
  let inside;
  if (d.state === 'downloading') {
    const percent = Math.round(d.part * 100);
    inside = (
      <div className="group getting">
        <p>
          <b>{d.waiting ? 'Waiting its turn' : 'Downloading'}</b>
          <span>{d.waiting ? 'Another course is on its way' : `${percent}%`}</span>
        </p>
        <div className="progress" role="progressbar" aria-label={`Downloading ${about.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${percent}%` }} />
        </div>
        <p className="soft">It carries on if you go to another screen.</p>
        <button className="btn grey" onClick={d.cancel}>
          Cancel
        </button>
      </div>
    );
  } else if (d.state === 'failed') {
    inside = (
      <>
        <p className="warn" role="alert">
          {d.error}
        </p>
        <button className="btn" onClick={d.start}>
          Try again
        </button>
      </>
    );
  } else if (!d.saved) {
    inside = (
      <>
        {bigGaps(about).length > 0 && <p className="warn">{bigGaps(about).map((g) => WARNINGS[g] ?? `${g}.`).join(' ')}</p>}
        <button className="btn" onClick={d.start}>
          <Icon name="download" />
          Download, {sayBytes(all)}
        </button>
        <p className="note">Then the course works with no signal. {about.photo ? 'It comes with an aerial photo.' : ''}</p>
      </>
    );
  } else if (d.needsUpdate || d.photoMissing) {
    inside = (
      <>
        <button className="btn grey" onClick={d.start}>
          <Icon name="download" />
          {d.needsUpdate ? 'Update this course' : `Get the aerial photo, ${sayBytes(about.photo?.bytes ?? 0)}`}
        </button>
        <p className="note">{d.needsUpdate ? 'There is newer map data or a newer photo. Your scorecards and changes stay.' : 'The course is on this phone, but its photo isn’t.'}</p>
      </>
    );
  }
  return inside ? <section className="section">{inside}</section> : null;
}
const WARNINGS: Record<string, string> = {
  'Outline only': 'Only the outline of this course is mapped. You can add the holes yourself.',
  'Holes not numbered': 'The holes on this map have no numbers yet. You can add them.',
  'No green outlines': 'The greens have no outlines on this map.',
  'Rough heights only': 'No laser survey covers this course, so its heights are rough.',
  'No heights': 'There are no heights for this course.',
};

/** Kept while the app is open, so that it is as the player left it when they come back from putting something right. */
const opened = new Map<string, boolean>();

function Missing({ id, c, link }: { id: string; c: Completeness; link: (...rest: string[]) => string }) {
  const [how, setHow] = useState(false);
  const jobs = c.gaps.filter((g) => g.kind !== 'fact');
  // Open to begin with only when it stops a round.
  const [open] = useState(opened.get(id) ?? !c.playable);
  return (
    <Group className="missing">
      <details open={open} onToggle={(e) => opened.set(id, e.currentTarget.open)}>
        <summary className="row">
          <span className="row-text">
            What’s known
            <small>
              {jobs.length === 0 ? 'Nothing missing.' : jobs.length === 1 ? '1 thing missing.' : `${jobs.length} things missing.`}
              {jobs.length > 0 && (c.playable ? ' Enough for a round.' : ' Not ready for a round yet.')}
            </small>
          </span>
          <span className="row-value score">
            <b>{c.score}</b> of 100
          </span>
          <Icon name="next" />
        </summary>
        {c.gaps.map((g) => (
          <GapRow key={g.id} gap={g} link={link} />
        ))}
        <button className="row action" onClick={() => setHow(true)}>
          How the score works
        </button>
      </details>
      <Sheet open={how} onClose={() => setHow(false)} title="How the score works">
        <Group note="Your own scorecards and changes count. A tee, a green and a number for every hole are all a round needs. The rest makes the advice better.">
          {c.parts.map((p) => (
            <p key={p.label} className="row fact">
              <span className="row-text">{p.label}</span>
              <span className="row-value">
                <b>{p.points === p.of ? p.of : Math.min(p.of - 1, Math.round(p.points))}</b> of {p.of}
              </span>
            </p>
          ))}
        </Group>
      </Sheet>
    </Group>
  );
}
function GapRow({ gap: g, link }: { gap: Gap; link: (...rest: string[]) => string }) {
  const text = (
    <span className="row-text">
      {g.label}
      <small>{g.detail}</small>
    </span>
  );
  if (!g.fix) return <div className="row">{text}</div>;
  return (
    <a className="row" href={link(g.fix.screen, ...(g.fix.sub ? [g.fix.sub] : []))}>
      {text}
      <span className="row-value">{g.fix.screen === 'cards' ? 'Add' : g.kind === 'check' ? 'Look' : 'Fix'}</span>
      <Icon name="next" />
    </a>
  );
}

function Holes({ course, units, link }: { course: Course; units: Units; link: (...rest: string[]) => string }) {
  const { holes, loops } = course.pack;
  if (!holes.length) return null;
  const at = new Map(holes.map((h) => [h.id, h]));
  const groups = loops.map((l) => ({ name: l.name, list: l.holeIds.flatMap((id) => at.get(id) ?? []) }));
  const looped = new Set(loops.flatMap((l) => l.holeIds));
  const rest = holes.filter((h) => !looped.has(h.id));
  if (rest.length) groups.push({ name: 'Holes with no number', list: rest });
  const measured = holes.some((h) => holeInfo(course, h.id).lengthM.source === 'derived');
  return (
    <>
      {groups.map((g, i) => (
        <Group
          key={g.name + i}
          title={groups.length === 1 ? 'Holes' : g.name}
          note={measured && i === groups.length - 1 ? 'Lengths marked ~ are measured along each hole on the map, not taken from a scorecard.' : undefined}
        >
          <div className="hole head" aria-hidden>
            <span>Hole</span>
            <span>Par</span>
            <span>Index</span>
            <span>Length</span>
          </div>
          {g.list.map((h) => (
            <HoleRow key={h.id} hole={h} course={course} units={units} href={link('map', h.id)} />
          ))}
        </Group>
      ))}
    </>
  );
}
const inWords = (name: string, f: Fact): string =>
  f.varies ? `${name} ${f.varies.map((v) => `${v.value} for ${v.label.toLowerCase()}`).join(', ')}` : f.value === null ? `${name} not known` : `${name} ${f.value}`;

/** Up to two answers fit, such as men's and women's. With one for each tee, the map screen has the room. */
const Value = ({ f }: { f: Fact }) => {
  const many = new Set(f.varies?.map((v) => v.value)).size > 2;
  return <span className={many ? 'varies' : ''}>{many ? 'By tee' : sayFact(f) || '–'}</span>;
};

function HoleRow({ hole: h, course, units: u, href }: { hole: Hole; course: Course; units: Units; href: string }) {
  const { par, strokeIndex, lengthM } = holeInfo(course, h.id);
  const rough = lengthM.source === 'derived';
  const length = lengthM.value === null ? '' : u.say(lengthM.value);
  const words = [
    h.number === null ? 'Hole with no number' : `Hole ${h.number}`,
    inWords('par', par),
    inWords('stroke index', strokeIndex),
    length ? `${rough ? 'about ' : ''}${length}${rough ? ' on the map' : ''}` : 'length not known',
  ];
  return (
    <a className="row hole" data-row={h.id} href={href} aria-label={words.join(', ')}>
      <b>{h.number ?? '?'}</b>
      <Value f={par} />
      <Value f={strokeIndex} />
      <span className={rough ? 'rough' : ''}>{length ? `${rough ? '~' : ''}${length}` : '–'}</span>
      <Icon name="next" />
    </a>
  );
}

const day = (iso: string): string => new Date(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });

function About({ about: a, course }: { about: CourseSummary; course: Course | null | undefined }) {
  const site = course?.pack.website;
  // Only a plain web address, since it comes from a map anyone can edit.
  const host = site && /^https?:\/\//i.test(site) ? hostOf(site) : null;
  const surveys = course?.pack.terrain?.ground.source === 'lidar-1m' ? course.pack.terrain.ground.surveys.map((s) => /\(([^)]*)\)$/.exec(s)?.[1]).filter(Boolean) : [];
  const bunkers = course ? course.pack.features.filter((f) => f.kind === 'bunker').length : a.bunkers;
  const facts: [string, string][] = [
    ['Bunkers', bunkers ? `${bunkers} mapped` : 'Not mapped'],
    ['Heights', a.ground === 'lidar-1m' ? `Laser survey${surveys.length ? ` ${surveys.join(', ')}` : ''}` : a.ground ? 'Rough, no laser survey' : 'None'],
    ['Aerial photo', a.photo ? `Taken ${a.photo.year.replace('-', ' to ')}` : 'None yet'],
    ...(course ? ([['Map as of', day(course.pack.osmTimestamp)]] as [string, string][]) : []),
  ];
  return (
    <Group title="About" note="Map © OpenStreetMap contributors. Heights and photos from LINZ, CC BY 4.0.">
      {host && (
        <a className="row action" href={site!} target="_blank" rel="noreferrer">
          <span className="row-text">
            Course website
            <small>{host}</small>
          </span>
          <Icon name="out" />
        </a>
      )}
      {facts.map(([k, v]) => (
        <p key={k} className="row fact">
          <span className="row-text">{k}</span>
          <span className="row-value">{v}</span>
        </p>
      ))}
    </Group>
  );
}
const hostOf = (site: string): string | null => {
  try {
    return new URL(site).host.replace(/^www\./, '');
  } catch {
    return null;
  }
};

function Remove({ id, name, bytes }: { id: string; name: string; bytes: number }) {
  const [asking, setAsking] = useState(false);
  return (
    <Group>
      <button className="row action danger" onClick={() => setAsking(true)}>
        <span className="row-text">Remove from this phone</span>
        <span className="row-value">{sayBytes(bytes)}</span>
      </button>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title={`Remove ${name}?`}
        text="Your scorecards, changes and star stay. You’ll need a signal to download it again."
        action="Remove"
        onAction={() => {
          setAsking(false);
          void removeDownload(id).then(() => toast('Removed from this phone.'));
        }}
      />
    </Group>
  );
}
