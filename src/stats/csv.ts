/** Rounds and shots as tables for a spreadsheet. Pure. Text that starts like a formula is made harmless. */
import type { RoundFacts } from './types.ts';

/** One row to a hole. */
export const holesCsv = (_rounds: RoundFacts[]): string => '';
/** One row to a shot. */
export const shotsCsv = (_rounds: RoundFacts[]): string => '';
