/** Only for measuring: the live version and this one, turn about on one machine. Not kept. */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, CDPSession, Page } from '@playwright/test';
import { devices } from '@playwright/test';
import { forecast } from './forecast.ts';
import { expect, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { liveVersion } from './live.ts';
import { holeOf } from './on-course.ts';
import { COURSE, putRounds, roundOf } from './play-steps.ts';
import { openAt, putSeason, scoresOnly, season } from './season.ts';
import { BASE } from './site.ts';
import { slowPhone, timesOf } from './slow-phone.ts';

test.describe.configure({ mode: 'serial' });
test.beforeEach(() => test.skip(test.info().project.name !== 'pixel', 'One phone is enough'));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const PROJECT = fileURLToPath(new URL('..', import.meta.url));
async function serve(dist: string, source: string): Promise<string> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    const name = path.startsWith(BASE) ? path.slice(BASE.length) || 'index.html' : '';
    const file = (/^(courses|photos)\//.test(name) ? [join(source, 'data'), join(source, 'e2e')] : [dist]).map((f) => join(f, name)).find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready));
  return `http://localhost:${(server.address() as AddressInfo).port}${BASE}`;
}
const urls: Record<string, string> = {};
test.beforeAll(async () => {
  test.setTimeout(200_000);
  if (test.info().project.name !== 'pixel') return;
  const { source, dist } = await liveVersion();
  urls.before = await serve(dist, source);
  urls.after = await serve(fileURLToPath(new URL('./.dist', import.meta.url)), PROJECT);
});
const middle = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
const phone = async (browser: Browser, url: string) => browser.newContext({ ...devices['Pixel 7'], baseURL: url, locale: 'en-NZ', timezoneId: 'Pacific/Auckland' });
const chance = (page: Page) => page.locator('button.advice-chance');
const seen = (all: Record<string, number[]>) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, `${middle(v)} (${Math.min(...v)}-${Math.max(...v)})`]));

for (const rate of [4, 6]) {
  test(`compare opening, ${rate}`, async ({ browser, watch }) => {
    test.setTimeout(600_000);
    const out: Record<string, Record<string, number[]>> = {};
    const contexts = [];
    for (const which of ['before', 'after']) {
      const context = await phone(browser, urls[which]!);
      await forecast(context, watch);
      await standAt(context, holeOf(COURSE, 1).line[0]!, 4);
      const page = await context.newPage();
      await putRounds(page, [roundOf('now', { startedAt: Date.now() - 60_000, updatedAt: Date.now() })]);
      await page.waitForTimeout(3000);
      await page.close();
      contexts.push([which, context] as const);
    }
    for (let i = 0; i < 5; i++) {
      for (const [which, context] of contexts) {
        const p = await context.newPage();
        await slowPhone(p, rate);
        const note = (name: string, ms: number | undefined) => ((out[which] ??= {})[name] ??= []).push(ms ?? NaN);
        for (const how of ['cold', 'warm']) {
          await (how === 'cold' ? p.goto('./') : p.reload());
          await expect(chance(p)).toBeVisible({ timeout: 40_000 });
          await p.locator('.map[data-ready]').waitFor({ timeout: 40_000 });
          await p.waitForTimeout(300 * rate);
          const t = await timesOf(p);
          for (const k of ['title', 'distances', 'plain', 'smart', 'map'] as const) note(`${how} ${k}`, t.up[k]);
          note(`${how} changes`, t.clubs.length);
          note(`${how} stuck`, t.stuck.reduce((a, b) => a + b, 0));
          if (i === 3) console.log(`One of ${which}, ${rate}, ${how}: ${JSON.stringify({ up: t.up, clubs: t.clubs.map((c) => `${c.club}${c.smart ? '*' : ''} ${c.at}`).join(', '), asked: t.asked.map((a) => `${a.kind} ${a.at}+${a.ms}`).join(', ') })}`);
        }
        await p.close();
      }
    }
    for (const which of ['before', 'after']) console.log(`Compare opening, ${rate} times slower, ${which}: ${JSON.stringify(seen(out[which]!))}`);
    for (const [, c] of contexts) await c.close();
  });
}
const go = (page: Page, address: string, there: string): Promise<number> =>
  page.evaluate(async ([to, where]) => {
    const frame = () => new Promise((f) => requestAnimationFrame(f));
    const from = performance.now();
    location.hash = to;
    while (!document.querySelector(where)) await frame();
    await frame();
    return Math.round(performance.now() - from);
  }, [address, there] as const);

test('compare 200 rounds', async ({ browser }) => {
  test.setTimeout(600_000);
  const one = season(1, 'like').rounds[0]!;
  const contexts = [];
  for (const which of ['before', 'after']) {
    const context = await phone(browser, urls[which]!);
    const page = await context.newPage();
    await putSeason(page, scoresOnly(200, one));
    await openAt(page, 'play/stats');
    await expect(page.locator('.sign.first')).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(4000);
    await page.close();
    contexts.push([which, context] as const);
  }
  for (const rate of [4, 6]) {
    const out: Record<string, Record<string, number[]>> = {};
    for (let i = 0; i < 5; i++) {
      for (const [which, context] of contexts) {
        const p = await context.newPage();
        await slowPhone(p, rate);
        const note = (name: string, ms: number) => ((out[which] ??= {})[name] ??= []).push(ms);
        await p.goto('./#play');
        await expect(p.locator('a.row.past .row-value b').first()).toBeVisible({ timeout: 30_000 });
        note('cold list', (await timesOf(p)).up.list ?? NaN);
        await p.waitForTimeout(1500);
        note('settings', await go(p, 'settings', '.group'));
        note('list', await go(p, 'play', 'a.row.past .row-value b'));
        await p.waitForTimeout(800);
        note('game', await go(p, 'play/stats', '.sign.first'));
        await p.waitForTimeout(800);
        await go(p, 'settings', '.group');
        note('game again', await go(p, 'play/stats', '.sign.first'));
        await p.close();
      }
    }
    for (const which of ['before', 'after']) console.log(`Compare 200 rounds, ${rate} times slower, ${which}: ${JSON.stringify(seen(out[which]!))}`);
  }
  for (const [, c] of contexts) await c.close();
});

interface Profile { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number }; children?: number[] }[]; samples: number[]; timeDeltas: number[]; startTime: number }
/** Where the time of the page's own thread goes, by function and all it calls, in slices. */
function digest({ nodes, samples, timeDeltas }: Profile): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const up = new Map<number, number>();
  for (const n of nodes) for (const c of n.children ?? []) up.set(c, n.id);
  const name = (n: Profile['nodes'][number]) => `${n.callFrame.functionName || '?'}@${n.callFrame.url.split('/').pop()?.replace(/-[\w-]{8}\.js$/, '')}:${n.callFrame.lineNumber}`;
  let at = 0;
  const slices = new Map<number, Map<string, number>>();
  const total = new Map<string, number>();
  samples.forEach((s, i) => {
    const d = timeDeltas[i]! / 1000;
    at += d;
    const slice = slices.get(Math.floor(at / 500)) ?? new Map<string, number>();
    slices.set(Math.floor(at / 500), slice);
    const stack = new Set<string>();
    for (let id: number | undefined = s; id !== undefined; id = up.get(id)) stack.add(name(byId.get(id)!));
    for (const f of stack) {
      total.set(f, (total.get(f) ?? 0) + d);
      slice.set(f, (slice.get(f) ?? 0) + d);
    }
  });
  const top = (m: Map<string, number>, n: number) => [...m].filter(([f]) => !/^\(root\)/.test(f)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([f, ms]) => `${Math.round(ms)} ${f}`).join(' | ');
  return `ALL ${top(total, 60)}\n${[...slices].map(([k, m]) => `${k * 500}: ${top(m, 16)}`).join('\n')}`;
}
test('profile opening', async ({ browser, watch }) => {
  test.setTimeout(200_000);
  const made = spawnSync(process.execPath, [join(PROJECT, 'node_modules/vite/bin/vite.js'), 'build', '--minify', 'false', '--outDir', 'e2e/.plain', '--emptyOutDir'], { cwd: PROJECT, encoding: 'utf8', env: { ...process.env, SKIP_COURSES: '1' } });
  if (made.status) throw new Error(made.stdout + made.stderr);
  const context = await phone(browser, await serve(join(PROJECT, 'e2e/.plain'), PROJECT));
  await forecast(context, watch);
  await standAt(context, holeOf(COURSE, 1).line[0]!, 4);
  const first = await context.newPage();
  await putRounds(first, [roundOf('now', { startedAt: Date.now() - 60_000, updatedAt: Date.now() })]);
  await first.waitForTimeout(2000);
  await first.close();
  const p = await context.newPage();
  await p.addInitScript(() => {
    const out: string[] = ((window as unknown as { log: string[] }).log = []);
    let last = '';
    new MutationObserver(() => {
      const now = `map ${document.querySelector('.map') ? 1 : 0} ready ${document.querySelector('.map[data-ready]') ? 1 : 0} board "${document.querySelector('.sign.advice')?.textContent?.slice(0, 60) ?? document.querySelector('.map-panel, .hole-board')?.textContent?.slice(0, 80) ?? ''}" html ${document.querySelector('.map-area')?.children[0]?.className ?? ''}`;
      if (now !== last) out.push(`${Math.round(performance.now())} ${(last = now)}`);
    }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  });
  const cdp: CDPSession = await slowPhone(p, 4);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  await p.goto('./');
  await expect(chance(p)).toBeVisible({ timeout: 40_000 });
  await p.waitForTimeout(1000);
  const { profile } = await cdp.send('Profiler.stop');
  const t = await timesOf(p);
  console.log(`LOG ${(await p.evaluate(() => (window as unknown as { log: string[] }).log)).join('\nLOG ')}`);
  console.log(`PROFILE ${JSON.stringify({ up: t.up, asked: t.asked })}\n${digest(profile as unknown as Profile)}`);
  await context.close();
});
