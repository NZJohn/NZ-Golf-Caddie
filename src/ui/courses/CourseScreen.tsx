import { downloadCourse, provider, useCourse } from '../../store/courses.ts';
import { BackButton, Group, LinkRow, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { CourseProps } from './props.ts';

export function CourseScreen({ courseId, wide }: CourseProps) {
  const course = useCourse(courseId);
  const about = provider.list().find((c) => c.id === courseId);
  return (
    <Screen title={about?.name ?? 'Course'} pushed={!wide} left={!wide && <BackButton to="courses">Courses</BackButton>}>
      {course === null && (
        <button className="btn" onClick={() => void downloadCourse(courseId)}>
          Download
        </button>
      )}
      {course && (
        <Group>
          <LinkRow href={`#${coursePath(courseId, 'map')}`} icon="map" colour="#2c7be5" label="Map" />
          <LinkRow href={`#${coursePath(courseId, 'cards')}`} icon="card" colour="#b0561c" label="Scorecards" />
          <LinkRow href={`#${coursePath(courseId, 'edit')}`} icon="edit" colour="#5a5a60" label="Fix the map" />
        </Group>
      )}
    </Screen>
  );
}
