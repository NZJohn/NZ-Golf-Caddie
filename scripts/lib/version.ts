import { createHash } from 'node:crypto';
import type { CoursePack } from '../../src/course/types.ts';

/** Changes only when the course does, so rebuilding the same data doesn't ask every phone to download it again. */
export const packVersion = (p: CoursePack, terrain: Uint8Array | null): string =>
  createHash('sha256').update(JSON.stringify({ ...p, builtAt: '', osmTimestamp: '' })).update(terrain ?? '').digest('hex').slice(0, 10);
