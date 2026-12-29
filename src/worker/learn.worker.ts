import { learnFrom } from '../store/learnFrom.ts';

/** What it is asked, in its own order. */
export type LearnAsk = Parameters<typeof learnFrom>;

self.onmessage = async ({ data }: MessageEvent<LearnAsk>) => {
  try {
    self.postMessage(await learnFrom(...data));
  } catch (why) {
    // Thrown again outside the promise, or the page would hear nothing and wait.
    setTimeout(() => {
      throw why;
    });
  }
};
