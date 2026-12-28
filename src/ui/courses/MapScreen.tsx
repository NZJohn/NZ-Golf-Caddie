import { useEffect, useState } from 'react';
import type { PhotoPack } from '../../course/photo.ts';
import { loadPhoto, useCourse } from '../../store/courses.ts';
import { BackButton } from '../layout.tsx';
import CourseMap from '../map/CourseMap.tsx';
import '../map/map.css';
import { coursePath } from '../route.ts';
import type { CourseProps } from './props.ts';

export default function MapScreen({ courseId, sub, settings }: CourseProps) {
  const course = useCourse(courseId);
  const [photo, setPhoto] = useState<PhotoPack | null | undefined>();
  useEffect(() => void loadPhoto(courseId).then(setPhoto), [courseId]);
  if (!course || photo === undefined) return null;
  return (
    <div className="map-screen">
      <BackButton to={coursePath(courseId)} />
      <CourseMap course={course} photo={photo} look={photo ? settings.courseLook : 'drawn'} hole={sub ?? null} />
    </div>
  );
}
