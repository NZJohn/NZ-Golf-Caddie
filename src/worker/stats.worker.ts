import { makeFacts, type ToMake } from '../store/makeFacts.ts';

self.onmessage = async ({ data }: MessageEvent<ToMake[]>) => {
  await makeFacts(data, (id) => self.postMessage({ id })).catch((why: unknown) => console.error(why));
  self.postMessage({ done: true });
};
