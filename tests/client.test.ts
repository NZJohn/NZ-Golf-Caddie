import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { encodeTerrain } from '../src/course/terrain.ts';
import type { TerrainMeta } from '../src/course/types.ts';
import type { Ask } from '../src/worker/caddie.worker.ts';

const question = { kind: 'flights', bag: {}, clubs: [] } as unknown as Extract<Ask, { kind: 'flights' }>;
/** Answers after `ms`, or never. */
class Phone {
  static made: Phone[] = [];
  static ms: number | null = 10;
  onmessage: ((e: { data: object }) => void) | null = null;
  onerror: unknown = null;
  stopped = false;
  /** What it has been asked, in order. */
  asked: string[] = [];
  /** Answers nothing, while the others do. */
  hushed = false;
  constructor() {
    Phone.made.push(this);
  }
  postMessage({ id, ask }: { id: number; ask?: { kind: string } }) {
    this.asked.push(ask?.kind ?? '');
    if (this.hushed) return;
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

const scene = { kind: 'scene', holeId: 'h' } as unknown as Extract<Ask, { kind: 'scene' }>;
const caddie = { kind: 'caddie' } as unknown as Extract<Ask, { kind: 'caddie' }>;

it('the plain club never waits behind the smart caddie', async () => {
  const { ask } = await import('../src/worker/client.ts');
  const plain = ask(question);
  const made = ask(scene);
  await vi.advanceTimersByTimeAsync(20);
  expect(await Promise.all([plain, made])).toEqual(['yes', 'yes']);
  const [quick, smart] = Phone.made as [Phone, Phone];
  expect([quick.asked, smart.asked]).toEqual([['flights'], ['scene']]);
  smart.hushed = true;
  const never = ask(caddie).then(() => 'yes', () => 'no answer');
  const next = ask(question);
  await vi.advanceTimersByTimeAsync(20);
  expect(await next).toBe('yes');
  await vi.advanceTimersByTimeAsync(7000);
  expect(await never).toBe('no answer');
  expect([quick.stopped, smart.stopped]).toEqual([false, true]);
});

it('both are started early, get to know the bag before anything is asked, and the smart one has a practice', async () => {
  const { ask, wake } = await import('../src/worker/client.ts');
  wake({} as never, []);
  await vi.advanceTimersByTimeAsync(20);
  void ask(question);
  void ask(scene);
  expect(Phone.made.map((p) => p.asked)).toEqual([['flights', 'flights'], ['flights', 'warm', 'scene']]);
});

it('a new smart worker is told about the hole before it is asked anything', async () => {
  const { ask } = await import('../src/worker/client.ts');
  void ask(scene);
  await vi.advanceTimersByTimeAsync(20);
  Phone.made[0]!.hushed = true;
  ask(caddie).catch(() => undefined);
  await vi.advanceTimersByTimeAsync(7000);
  const again = ask(caddie);
  await vi.advanceTimersByTimeAsync(20);
  expect(await again).toBe('yes');
  expect(Phone.made[1]!.asked).toEqual(['scene', 'caddie']);
  void ask(scene);
  expect(Phone.made[1]!.asked).toEqual(['scene', 'caddie', 'scene']);
});

it('a course’s heights still open when the worker that unpacks them never answers', async () => {
  const { unpackTerrain } = await import('../src/worker/terrain.ts');
  Phone.ms = null;
  const meta = { file: '', originE: 0, originN: 0, resolutionM: 1, width: 2, height: 2, ground: { source: 'lidar-1m', coverage: 1, surveys: [], baseM: 100, unitM: 0.02 }, canopy: null, bytes: 0 } satisfies TerrainMeta;
  const bytes = new Uint8Array(gzipSync(encodeTerrain(new Float32Array([101, 102, 103, 104]), null, 2, 100, 0.02, 0.25)));
  const heights = unpackTerrain(bytes, meta).then((t) => [...t.ground].map(Math.round));
  await vi.advanceTimersByTimeAsync(20_000);
  vi.useRealTimers();
  expect(await Promise.race([heights, new Promise((ok) => setTimeout(ok, 2000, 'still waiting'))])).toEqual([101, 102, 103, 104]);
  expect(Phone.made[0]!.stopped).toBe(true);
});
