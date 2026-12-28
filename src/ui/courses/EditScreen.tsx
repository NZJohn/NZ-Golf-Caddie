import { downloadCourse, provider, useCourse, usePhoto } from '../../store/courses.ts';
import { BackButton, Group, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import { Editor } from './edit/Editor.tsx';
import './edit.css';
import type { CourseProps } from './props.ts';

/** `sub` is a hole's id, or nothing to pick one. */
export default function EditScreen({ courseId, sub, units }: CourseProps) {
  const course = useCourse(courseId);
  const photo = usePhoto(courseId);
  if (course === null) {
    const about = provider.list().find((c) => c.id === courseId);
    return (
      <Screen title="Fix the map" pushed left={<BackButton to={coursePath(courseId)} />}>
        <Group>
          <p className="row prose">{about ? `${about.name} isn’t on this phone yet. Download it first, then you can fix its map.` : 'That course isn’t in the app.'}</p>
        </Group>
        {about && (
          <button className="btn" onClick={() => void downloadCourse(courseId)}>
            Download
          </button>
        )}
      </Screen>
    );
  }
  if (!course || photo === undefined) return null;
  return <Editor key={courseId} course={course} photo={photo} holeId={sub ?? null} units={units} />;
}
