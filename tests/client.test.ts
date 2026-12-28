import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Ask } from '../src/worker/caddie.worker.ts';

const question = { kind: 'flights', bag: {}, clubs: [] } as unknown as Extract<Ask, { kind: 'flights' }>;
/** Answers after `ms`, or never. */
class Phone {
  static made: Phone[] = [];
  static ms: number | null = 10;
  onmessage: ((e: { data: object }) => void) | null = null;
  onerror: unknown = null;
  stopped = false;
  constructor() {
    Phone.made.push(this);
  }
  postMessage({ id }: { id: number }) {
    if (Phone.ms !== null) setTimeout(() => this.stopped || this.onmessage?.({ data: { id, reply: 'yes' } }), Phone.ms);
  }
  terminate() {
    this.stopped = true;
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal('Worker', Phone);
  Phone.made = [];
  Phone.ms = 10;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('a background worker the phone shut down without a word is replaced by a new one', async () => {
  const { ask } = await import('../src/worker/client.ts');
  const first = ask(question);
  await vi.advanceTimersByTimeAsync(20);
  expect(await first).toBe('yes');
  Phone.ms = null;
  const lost = ask(question).then(() => 'yes', () => 'no answer');
  await vi.advanceTimersByTimeAsync(7000);
  expect(await Promise.race([lost, Promise.resolve('still waiting')])).toBe('no answer');
  expect(Phone.made[0]!.stopped).toBe(true);
  Phone.ms = 10;
  const next = ask(question);
  await vi.advanceTimersByTimeAsync(20);
  expect(await next).toBe('yes');
  expect(Phone.made).toHaveLength(2);
});

it('gives a slow phone longer each time, so that it gets there in the end', async () => {
  const { ask } = await import('../src/worker/client.ts');
  Phone.ms = 15_000;
  const tries: string[] = [];
  for (let i = 0; i < 4 && tries.at(-1) !== 'yes'; i++) {
    const one = ask(question).then(String, () => 'no answer');
    await vi.advanceTimersByTimeAsync(60_000);
    tries.push(await one);
  }
  expect(tries.at(-1)).toBe('yes');
});
