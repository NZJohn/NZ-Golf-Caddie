/**
 * A phone some times slower than the machine the tests run on. The browser can slow down a page but not its background workers, so
 * those are held back here: whatever one takes over an answer, it then waits that many times again. And it notes when each thing came up.
 */
import type { CDPSession, Page } from '@playwright/test';

export interface Times {
  /** Milliseconds from opening the page to the first of each. */
  up: Partial<Record<'title' | 'distances' | 'plain' | 'smart' | 'map' | 'list', number>>;
  /** Every club the board has shown, in order. The same one twice if there was nothing up in between. */
  clubs: { club: string; smart: boolean; at: number }[];
  /** What the workers were asked, and how long each answer took. */
  asked: { kind: string; at: number; ms: number }[];
  /** How long over 50 ms the screen stood still, each time it did. */
  stuck: number[];
}

/** Call it before the page is opened. */
export async function slowPhone(page: Page, rate: number): Promise<CDPSession> {
  await page.addInitScript((times) => {
    const t: Times = ((window as unknown as { times: Times }).times = { up: {}, clubs: [], asked: [], stuck: [] });
    const now = () => Math.round(performance.now());
    const SEEN: Record<string, string> = { title: 'h1', distances: '.hole-board dl', smart: 'button.advice-chance', map: '.map[data-ready]', list: 'a.row.past .row-value b' };
    let blank = false;
    const look = () => {
      for (const [name, where] of Object.entries(SEEN)) if (t.up[name as 'title'] === undefined && document.querySelector(where)) t.up[name as 'title'] = now();
      const club = document.querySelector('.sign.advice .sign-club')?.textContent ?? '';
      if (!/[a-z]{3}/i.test(club) || /Finding/.test(club)) return void (blank = true);
      t.up.plain ??= now();
      const smart = !!document.querySelector('button.advice-chance');
      const last = t.clubs.at(-1);
      if (blank || last?.club !== club || last.smart !== smart) t.clubs.push({ club, smart, at: now() });
      blank = false;
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-ready'] });
    new PerformanceObserver((list) => t.stuck.push(...list.getEntries().map((e) => Math.round(e.duration - 50)))).observe({ type: 'longtask', buffered: true });

    const Real = Worker;
    /** Runs in the worker, before the worker's own code. */
    const holdBack = `
      const real = self.postMessage.bind(self);
      const wait = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
      let from = performance.now();
      self.addEventListener('message', () => { from = performance.now(); });
      self.postMessage = (...a) => { wait((performance.now() - from) * ${times - 1}); real(...a); from = performance.now(); };`;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        const own = /(caddie|stats|learn|terrain)\.worker/.test(String(url));
        const part = (code: string) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        super(own && times > 1 ? part(`import '${part(holdBack)}'; import '${String(url)}';`) : url, options);
        if (!own) return;
        const sent = new Map<number, { kind: string; at: number; ms: number }>();
        const post = this.postMessage.bind(this);
        this.postMessage = ((m: { id: number; ask?: { kind: string } }, ...more: []) => {
          if (m.ask) sent.set(m.id, { kind: m.ask.kind, at: now(), ms: 0 });
          post(m, ...more);
        }) as Worker['postMessage'];
        this.addEventListener('message', ({ data }: MessageEvent<{ id: number }>) => {
          const s = sent.get(data?.id);
          if (s) t.asked.push({ ...s, ms: now() - s.at });
        });
      }
    };
  }, rate);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}
export const timesOf = (page: Page): Promise<Times> => page.evaluate(() => (window as unknown as { times: Times }).times);

/** What the page holds on to, once everything that can go has gone. */
export async function memoryOf(cdp: CDPSession): Promise<{ mb: number; nodes: number; listeners: number }> {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const of = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0;
  return { mb: Math.round(of('JSHeapUsedSize') / 1e5) / 10, nodes: of('Nodes'), listeners: of('JSEventListeners') };
}
