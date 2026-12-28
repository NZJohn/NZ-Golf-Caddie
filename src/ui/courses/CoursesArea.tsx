import { lazy, Suspense } from 'react';
import { Panes } from '../layout.tsx';
import { CardsScreen } from './CardsScreen.tsx';
import { CourseScreen } from './CourseScreen.tsx';
import { CoursesScreen } from './CoursesScreen.tsx';
import type { AreaProps } from './props.ts';

// The map library is a megabyte, so it loads only when a map is opened. It is still saved for offline use.
const MapScreen = lazy(() => import('./MapScreen.tsx'));
const EditScreen = lazy(() => import('./EditScreen.tsx'));

/** Screens that take the whole display and have their own way out, so the tabs hide. */
export const coversTabs = (route: string[]): boolean => route.length > 2;

/** Everything under #courses. The address is courses / course / screen / hole or card. */
export function CoursesArea({ route: [, courseId, screen, sub], ...area }: AreaProps & { route: string[] }) {
  if (courseId && screen) {
    const props = { ...area, courseId, sub };
    return (
      <Suspense fallback={null}>
        {screen === 'map' ? <MapScreen {...props} /> : screen === 'edit' ? <EditScreen {...props} /> : <CardsScreen {...props} />}
      </Suspense>
    );
  }
  return (
    <Panes
      wide={area.wide}
      left={area.wide || !courseId ? <CoursesScreen {...area} current={courseId} /> : null}
      right={courseId ? <CourseScreen key={courseId} {...area} courseId={courseId} /> : null}
    />
  );
}
