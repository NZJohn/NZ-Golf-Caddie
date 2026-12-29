import { makeFacts, type Source } from '../store/makeFacts.ts';
import type { KeptFacts } from '../store/db.ts';

/** `noRoom` are finished facts that the phone couldn't keep, for this visit only. */
export type Word = { kept: string[]; noRoom: KeptFacts[] } | { done: true };
const say = (w: Word): void => self.postMessage(w);

self.onmessage = async ({ data }: MessageEvent<Source[]>) => {
  await makeFacts(data, (kept, noRoom) => say({ kept, noRoom })).catch((why: unknown) => console.error(why));
  say({ done: true });
};
