/** What comes after the bag, once: the course they play most, and then the ways to go from here. Every step has a way past it. */
import { useEffect, useRef } from 'react';
import type { Bag, Club } from '../../bag/model.ts';
import { provider, sayBytes, saveMyCourse, useDownload } from '../../store/courses.ts';
import { Estimate, Icon } from '../controls.tsx';
import { BackButton, Group, Screen } from '../layout.tsx';
import { isInstalled } from '../phone.ts';
import { PickCourse } from '../play/PickCourse.tsx';
import { swap } from '../route.ts';
import { finish, useProgress } from './progress.ts';
import { browser, InstallSteps } from './Steps.tsx';
import './welcome.css';

interface Props {
  /** `course`, or `ready` with the course picked. */
  page: string | undefined;
  id: string | undefined;
  bag: Bag | null;
  clubs: Club[];
}
const leave = (to: string) => {
  finish();
  swap(to);
};

export default function WelcomeArea({ page, id, bag, clubs }: Props) {
  const progress = useProgress();
  const on = progress && !progress.over;
  // Going back to it later, or finding the address some other way.
  useEffect(() => {
    if (!on) swap('play');
  }, [on]);
  if (!on) return null;
  if (page === 'ready') return <Ready id={id} bag={bag} clubs={clubs} />;
  return (
    <Screen
      title="Where do you play most?"
      pushed
      split
      right={
        <a className="nav-btn" href="#welcome/ready">
          Skip
        </a>
      }
    >
      <p className="lead">Tap your course and it goes on your phone, so it works there with no signal.</p>
      <PickCourse rounds={[]} href={(c) => `#welcome/ready/${encodeURIComponent(c)}`} />
    </Screen>
  );
}

function Ready({ id, bag, clubs }: Pick<Props, 'id' | 'bag' | 'clubs'>) {
  const course = provider.list().find((c) => c.id === id);
  const guesses = clubs.filter((c) => c.enabled && c.kind !== 'putter' && c.carry?.estimate).length;
  const b = browser();
  return (
    <Screen
      title="You’re ready"
      pushed
      split
      left={<BackButton to="welcome/course">Course</BackButton>}
      right={
        <button className="nav-btn strong" onClick={() => leave('play')}>
          Done
        </button>
      }
    >
      {course && <Getting key={course.id} course={course} />}
      <section className="section">
        {bag ? (
          <button className="btn tall" onClick={() => leave(course ? `play/practice/${encodeURIComponent(course.id)}` : 'play/practice')}>
            <span>
              Try a practice round
              <small>From your chair, nothing counts</small>
            </span>
          </button>
        ) : (
          <button className="btn tall" onClick={() => leave('bag')}>
            <span>
              Set up my bag
              <small>So it can name a club</small>
            </span>
          </button>
        )}
      </section>
      <div className="far">
        <Group title="Good to know">
          <p className="row prose">
            <b>Your location.</b> On the course your phone asks if this app may use it. Say yes: that’s how it knows how far you have left. It stays on your phone.
          </p>
          {guesses > 0 && (
            <p className="row prose">
              <Estimate /> marks {guesses === 1 ? 'one distance' : `${guesses} distances`} we guessed. Put your own in under My bag when you know them.
            </p>
          )}
          <p className="row prose">
            <b>Stuck later?</b> Look under Settings, Help.
          </p>
        </Group>
        {/* On an iPhone that came first. */}
        {!isInstalled() && (b === 'chrome' || b === 'samsung' || b.startsWith('android')) && (
          <Group title="Put it on your home screen" note="It opens full screen from there, and your phone is less likely to clear it.">
            <InstallSteps />
          </Group>
        )}
      </div>
    </Screen>
  );
}

/** Picking a course is asking for it, so it comes without another tap. It is also a favourite from now on. */
function Getting({ course }: { course: ReturnType<typeof provider.list>[number] }) {
  const d = useDownload(course.id);
  const began = useRef(false);
  useEffect(() => {
    if (began.current || d.saved === undefined) return;
    began.current = true;
    void saveMyCourse(course.id, { favourite: true });
    if (!d.saved && navigator.onLine) d.start();
  }, [d.saved]);
  const percent = Math.round(d.part * 100);
  const size = sayBytes(course.bytes + (course.photo?.bytes ?? 0));
  const here = !!d.saved && d.state !== 'downloading';
  return (
    <div className="group">
      <div className="row check">
        <span className={here ? 'badge ok' : 'badge'}>
          <Icon name={here ? 'check' : 'download'} />
        </span>
        <span className="row-text" role={d.state === 'failed' ? 'alert' : undefined}>
          <b>{course.name}</b>
          <small>
            {d.state === 'downloading' ? (d.waiting ? 'Waiting its turn' : `Downloading, ${percent}% of ${size}`) : here ? 'On your phone, and one of your favourites' : (d.error ?? 'Not on your phone yet. It needs a signal.')}
          </small>
          {d.state === 'downloading' && <progress className="bar-part" aria-label={`Downloading ${course.name}`} value={d.part} max={1} />}
        </span>
        {!here && d.state !== 'downloading' && d.saved !== undefined && (
          <button className="btn grey small" onClick={d.start}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
