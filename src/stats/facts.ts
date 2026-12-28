/** One finished round, worked out into facts about shots and holes. Pure. */
import type { Course } from '../course/mine.ts';
import type { Terrain } from '../course/terrain.ts';
import type { RoundState } from '../round/types.ts';
import type { RoundFacts } from './types.ts';

/** `course` is null when it isn't on the phone. Scores still count then, and distances are missing. Null for a practice round, or one not finished. */
export function factsOf(_state: RoundState, _course: Course | null, _terrain: Terrain | null): RoundFacts | null {
  return null;
}
