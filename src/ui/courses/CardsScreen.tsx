import { useCourse } from '../../store/courses.ts';
import { BackButton, Group, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { CourseProps } from './props.ts';

/** `sub` is a scorecard's id, "new", or nothing for the list. */
export function CardsScreen({ courseId }: CourseProps) {
  const course = useCourse(courseId);
  return (
    <Screen title="Scorecards" pushed left={<BackButton to={coursePath(courseId)} />}>
      <Group>{course?.cards.map((c) => <div key={c.id} className="row">{c.tee}</div>)}</Group>
    </Screen>
  );
}
