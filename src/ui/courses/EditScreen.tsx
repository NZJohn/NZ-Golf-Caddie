import { useCourse } from '../../store/courses.ts';
import { BackButton, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { CourseProps } from './props.ts';

export default function EditScreen({ courseId }: CourseProps) {
  const course = useCourse(courseId);
  return (
    <Screen title="Fix the map" pushed left={<BackButton to={coursePath(courseId)} />}>
      <p>{course?.edits.length ?? 0} changes</p>
    </Screen>
  );
}
