import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CACHE } from './paths.ts';

/** Identifies the tool without any personal details. */
export const USER_AGENT = 'nz-golf-caddie-course-pipeline/0.1';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Fetch text once and keep it on disk. Delete the file, or pass refresh, to fetch again. */
export async function cachedText(
  cacheFile: string,
  fetcher: () => Promise<string>,
  refresh = false,
): Promise<{ text: string; fromCache: boolean }> {
  const file = path.join(CACHE, cacheFile);
  if (!refresh) {
    try {
      return { text: await readFile(file, 'utf8'), fromCache: true };
    } catch {
      // not cached yet
    }
  }
  const text = await fetcher();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text, 'utf8');
  return { text, fromCache: false };
}

export async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.text();
}
