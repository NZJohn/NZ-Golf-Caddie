import { lazy, Suspense } from 'react';
import { Panes, Screen } from '../layout.tsx';
import { CardsScreen } from './CardsScreen.tsx';
import { CourseScreen } from './CourseScreen.tsx';
import { CoursesScreen, useMyCourses } from './CoursesScreen.tsx';
import type { AreaProps } from './props.ts';

// The map library is a megabyte, so it loads only when a map is opened. It is still saved for offline use.
const MapScreen = lazy(() => import('./MapScreen.tsx'));
const EditScreen = lazy(() => import('./EditScreen.tsx'));

/** Screens that take the whole display and have their own way out, so the tabs hide. */
export const coversTabs = (route: string[]): boolean => route.length > 2;
/** The list and a course go back to where they were by themselves, so the app must not scroll them to the top. */
export const keepsPlace = (route: string[]): boolean => route[0] === 'courses' && route.length < 3;

/** Everything under #courses. The address is courses / course / screen / hole or card. */
export function CoursesArea({ route: [, courseId, screen, sub], ...area }: AreaProps & { route: string[] }) {
  const mine = useMyCourses();
  if (courseId && screen) {
    const props = { ...area, courseId, sub };
    return (
      <Suspense fallback={null}>
        {screen === 'map' ? <MapScreen {...props} /> : screen === 'edit' ? <EditScreen {...props} /> : <CardsScreen {...props} />}
      </Suspense>
    );
  }
  // With room for two halves and no course picked, show the last one opened: it is the likeliest to be wanted.
  const last = area.wide && !courseId ? mine?.filter((m) => m.openedAt).sort((a, b) => b.openedAt! - a.openedAt!)[0]?.id : undefined;
  const shown = courseId ?? last;
  return (
    <Panes
      wide={area.wide}
      left={area.wide || !courseId ? <CoursesScreen {...area} current={shown} /> : null}
      right={shown ? <CourseScreen key={shown} {...area} courseId={shown} resting={!courseId} /> : area.wide && mine ? <PickACourse /> : null}
    />
  );
}

const PickACourse = () => (
  <Screen title="Pick a course">
    <p className="lead">Tap a course in the list to see its holes and what is known about it.</p>
    <section className="section">
      <div className="group">
        <p className="row prose">
          <b>Before you go</b>
          <br />
          Download the course while you have a signal. After that it works without one.
        </p>
        <p className="row prose">
          <b>Outline only</b>
          <br />
          Just the edge of the course is mapped. You can add the holes yourself.
        </p>
        <p className="row prose">
          <b>Rough heights only</b>
          <br />
          No laser survey covers it yet, so a climb can be several metres out.
        </p>
      </div>
    </section>
  </Screen>
);
