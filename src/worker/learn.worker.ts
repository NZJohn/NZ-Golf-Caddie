import { learn } from '../stats/learn.ts';

/** What `learn` is asked, in its own order. */
export type LearnAsk = Parameters<typeof learn>;

self.onmessage = ({ data }: MessageEvent<LearnAsk>) => self.postMessage(learn(...data));
