import type { Course, CourseEdit, Scorecard } from './mine.ts';
import type { CoursePack } from './types.ts';

/** Puts the player's changes and scorecards on top of a pack. */
export function buildCourse(original: CoursePack, edits: CourseEdit[], cards: Scorecard[]): Course {
  return { id: original.id, pack: original, original, teeSpots: {}, cards, edits, orphans: [] };
}
