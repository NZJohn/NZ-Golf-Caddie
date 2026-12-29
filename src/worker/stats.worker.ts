import { makeFacts, type Source } from '../store/makeFacts.ts';
import type { KeptFacts } from '../store/db.ts';

/** `noRoom` are finished facts that the phone couldn't keep, for this visit only. `done` is false when something stopped it before the end. */
export type Word = { kept: string[]; noRoom: KeptFacts[] } | { done: boolean };
const say = (w: Word): void => self.postMessage(w);

self.onmessage = async ({ data }: MessageEvent<Source[]>) => {
  // Only the database stops it: closed, because the phone was wiped or another version of the app is moving in.
  const done = await makeFacts(data, (kept, noRoom) => say({ kept, noRoom })).then(() => true, () => false);
  say({ done });
};
