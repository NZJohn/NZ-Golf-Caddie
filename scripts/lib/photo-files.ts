import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PhotoSummary } from '../../src/course/provider.ts';
import { COURSES, PHOTOS } from './paths.ts';

export const PHOTO_INDEX = path.join(COURSES, 'photos.json');
export const photoIndex = async (): Promise<Record<string, PhotoSummary>> => JSON.parse(await readFile(PHOTO_INDEX, 'utf8')) as Record<string, PhotoSummary>;
export const photoVersion = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

/** Photos the app will ask for that aren't in `data/photos`, or aren't the ones it expects. */
export async function photoFileProblems(): Promise<string[]> {
  const out: string[] = [];
  for (const [id, want] of Object.entries(await photoIndex())) {
    const bytes = await readFile(path.join(PHOTOS, `${id}.photo`)).catch(() => null);
    if (!bytes) out.push(`${id}: there is no photo file`);
    else if (bytes.length !== want.bytes) out.push(`${id}: the photo is ${bytes.length} bytes, photos.json says ${want.bytes}`);
    else if (photoVersion(bytes) !== want.version) out.push(`${id}: the photo isn’t the version in photos.json`);
  }
  return out;
}
