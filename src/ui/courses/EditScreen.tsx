import { provider, useCourse, usePhoto } from '../../store/courses.ts';
import { BackButton, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import { Editor } from './edit/Editor.tsx';
import './edit.css';
import type { CourseProps } from './props.ts';

/** `sub` is a hole's id, or nothing to pick one. */
export default function EditScreen({ courseId, sub, units, settings }: CourseProps) {
  const course = useCourse(courseId);
  const photo = usePhoto(courseId);
  if (course === null) {
    const about = provider.list().find((c) => c.id === courseId);
    return (
      <Screen title="Fix the map" pushed left={<BackButton to={coursePath(courseId)} />}>
        <p className="lead">{about ? 'Download this course first. Then you can fix its map anywhere, with or without signal.' : 'That course isn’t in the app.'}</p>
        <a className="btn" href={`#${about ? coursePath(courseId) : 'courses'}`}>
          {about ? `Go to ${about.name}` : 'See all courses'}
        </a>
      </Screen>
    );
  }
  if (!course || photo === undefined) return null;
  return <Editor key={courseId} course={course} photo={photo} holeId={sub ?? null} units={units} look={settings.courseLook} />;
}
