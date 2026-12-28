import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';

/** Whether this course has heights good enough for a slope map. */
export const hasSlopes = (course: Course): boolean => course.pack.terrain?.ground.source === 'lidar-1m';

/** Heat map and downhill arrows on the greens. A child of CourseMap. A null hole shows every green. */
export function GreenSlopes(_props: { course: Course; terrain: Terrain; hole: string | null }) {
  return null;
}
/** What the colours mean, and that this isn't the break of a putt. Always shown with the slopes. */
export function SlopeKey() {
  return null;
}
