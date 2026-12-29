/** TEMPORARY: pictures to look at. */
import type { Page } from '@playwright/test';
import { goTo, HOLE_5, tap } from './everywhere.ts';
import { forecast } from './forecast.ts';
import { button, choose, openGroundAndAir, openWorking, pastFirst, settled, showView, test } from './golfer.ts';
import { COURSE } from './play-steps.ts';
import { keep } from './shots.ts';
import { wellUsed } from './well-used.ts';

const H = encodeURIComponent(HOLE_5);
type Screen = [name: string, place: string, then?: (page: Page) => Promise<unknown>];
const NEW: Screen[] = [
  ['first', '', async (p) => p.waitForTimeout(500)],
  ['clubs', '', pastFirst],
  ['distances', '', async (p) => (await pastFirst(p), await button(p, 'Next').tap())],
  ['course', '', async (p) => (await pastFirst(p), await p.getByRole('link', { name: 'Skip', exact: true }).tap())],
  ['ready', '', async (p) => (await pastFirst(p), await p.getByRole('link', { name: 'Skip', exact: true }).tap(), await p.getByRole('link', { name: 'Skip', exact: true }).tap())],
  ['none-play', 'play'], ['none-game', 'play/stats'], ['none-settings', 'settings'],
];
const USED: Screen[] = [
  ['play', 'play'], ['new', 'play/new'], ['new-course', `play/new/${COURSE}`], ['practice', `play/practice/${COURSE}`],
  ['card', 'play/old/card'], ['summary', 'play/old/summary'], ['share', 'play/old/summary', (p) => p.getByRole('button', { name: /^Share/ }).first().tap()], ['game', 'play/stats'],
  ['trends', 'play/stats/trends/score'], ['records', 'play/stats/records'], ['records-course', `play/stats/records/${COURSE}`], ['lost', 'play/stats/lost'],
  ['caddie-check', 'play/stats/caddie'], ['courses', 'courses'], ['one-course', `courses/${COURSE}`], ['map', `courses/${COURSE}/map`],
  ['map-hole', `courses/${COURSE}/map/${H}`], ['cards', `courses/${COURSE}/cards`], ['card-typing', `courses/${COURSE}/cards/white`], ['card-new', `courses/${COURSE}/cards/new`],
  ['edit', `courses/${COURSE}/edit`], ['edit-hole', `courses/${COURSE}/edit/${H}`], ['shot', 'shot'], ['air', 'shot', openGroundAndAir],
  ['working', 'shot', openWorking], ['bag', 'bag'], ['gaps', 'bag', (p) => (p.viewportSize()!.width < 700 ? showView(p, 'Gaps') : null) as Promise<void>], ['flights', 'bag', (p) => showView(p, 'Flights')],
  ['club', 'bag/club/7i'], ['club-new', 'bag/new'], ['range', 'bag/range'], ['ranging', 'bag/range/now'],
  ['which-club', 'bag/range/now', (p) => tap(p, 'Driver. Change club')], ['settings', 'settings'], ['s-bag', 'settings/bag'], ['s-caddie', 'settings/caddie'],
  ['s-wind', 'settings/wind'], ['s-lies', 'settings/lies'], ['s-voice', 'settings/voice'], ['s-battery', 'settings/battery'],
  ['s-courses', 'settings/courses'], ['s-photos', 'settings/photos'], ['s-backup', 'settings/backup'], ['s-phone', 'settings/phone'],
  ['s-about', 'settings/about'], ['s-help', 'settings/help'], ['s-answer', 'settings/help/leaves'],
];
/** Rows of pictures with their names, as one. */
async function sheet(page: Page, name: string, pictures: [string, Buffer][], across: number): Promise<void> {
  const v = page.viewportSize()!;
  const rows = Math.ceil(pictures.length / across);
  const tall = Math.max(...pictures.map(([, b]) => b.readUInt32BE(20)));
  const p = await page.context().newPage();
  await p.setViewportSize({ width: (v.width + 8) * across, height: (tall + 24) * rows });
  await p.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;align-content:flex-start;gap:0 8px;background:#f0f;font:16px/24px sans-serif">${pictures.map(([n, b]) => `<div style="width:${v.width}px;height:${tall + 24}px">${n}<br><img width=${v.width} src="data:image/png;base64,${b.toString('base64')}"></div>`).join('')}`);
  await p.waitForTimeout(300);
  keep(await p.screenshot({ type: 'jpeg', quality: 62, scale: 'css' }), name);
  await p.close();
}
test.use({ contextOptions: { reducedMotion: 'reduce' }, deviceScaleFactor: 1 });
for (const [width, height, theme, across, per, long] of [
  [393, 700, 'dark', 4, 8, 700],
  [320, 568, 'light', 5, 10, 568],
  [951, 620, 'outdoor', 2, 4, 620],
] as const) {
  const some = width === 951 ? /^(first|course|play|new-course|card|summary|game|lost|courses|one-course|map|card-new|shot|gaps|ranging|settings|s-voice)$/ : width === 320 ? /^(first|clubs|distances|course|ready|play|new-course|records|courses|map|cards|range|ranging|s-voice|s-battery|s-phone|s-about|s-backup|s-help|share)$/ : /./;
  test(`pictures ${width}`, async ({ page, context, watch }) => {
    test.setTimeout(900_000);
    test.skip(test.info().project.name !== 'pixel');
    watch.expected.push(/./);
    await forecast(context, watch, { kmh: 25, from: 200 });
    await page.setViewportSize({ width, height });
    const done: [string, Buffer][] = [];
    const see = async ([name, , then]: Screen) => {
      try {
        await page.waitForTimeout(400);
        await then?.(page);
      } catch (e) {
        console.log(`LOOK|${name}|${String(e).split('\n')[0]}`);
      }
      await settled(page).catch(() => undefined);
      await page.waitForTimeout(/map|edit|practice/.test(name) ? 1800 : 500);
      const fixed = /map|edit|card-typing|share|air|working|which/.test(name);
      const all = fixed ? height : Math.min(long, await page.evaluate(() => document.documentElement.scrollHeight));
      done.push([name, await page.screenshot({ scale: 'css', ...(all > height && { fullPage: true, clip: { x: 0, y: 0, width, height: all } }) })]);
    };
    if (theme !== 'light') {
      await page.goto('./#settings');
      await choose(page, 'Screen', theme === 'dark' ? 'Dark' : 'Bright sun');
    }
    for (const s of NEW.filter(([n]) => some.test(n))) {
      await page.evaluate(() => localStorage.removeItem('golf-caddie-welcome')).catch(() => undefined);
      await page.goto('about:blank');
      await page.goto(`./#${s[1]}`);
      await see(s);
    }
    await wellUsed(page, { theme });
    for (const s of USED.filter(([n]) => some.test(n))) {
      await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close()));
      await goTo(page, 'settings/about');
      await goTo(page, s[1]);
      await see(s);
    }
    for (let i = 0; i < done.length; i += per) await sheet(page, `all-${width}-${String(i / per + 1).padStart(2, '0')}`, done.slice(i, i + per), across);
  });
}
