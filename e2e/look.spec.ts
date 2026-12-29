/** TEMPORARY: pictures to look at. */
import type { Page } from '@playwright/test';
import { textSize } from './access.ts';
import { goTo, HOLE_5, tap } from './everywhere.ts';
import { forecast } from './forecast.ts';
import { test } from './golfer.ts';
import { COURSE } from './play-steps.ts';
import { keep } from './shots.ts';
import { wellUsed } from './well-used.ts';

test.use({ board: 'full' });
const H = encodeURIComponent(HOLE_5);
const SCREENS: [string, string, ...string[]][] = [
  ['play', 'play'], ['new', `play/new/${COURSE}`], ['round', 'play/now'], ['shot-sheet', 'play/now', 'Club, wind: change this shot, or see the working'], ['card', 'play/old/card'], ['score', 'play/now', 'Score'],
  ['summary', 'play/old/summary'], ['courses', 'courses'], ['course', `courses/${COURSE}`], ['hole', `courses/${COURSE}/map/${H}`], ['edit', `courses/${COURSE}/edit/${H}`], ['shot', 'shot'], ['bag', 'bag'], ['range', 'bag/range/now'],
  ['stats', 'play/stats'], ['trends', 'play/stats/trends/score'], ['settings', 'settings'], ['help', 'settings/help'],
];
async function side(page: Page, name: string, pictures: Buffer[]): Promise<void> {
  const v = page.viewportSize()!;
  const p = await page.context().newPage();
  await p.setViewportSize({ width: (v.width + 8) * pictures.length, height: v.height });
  await p.setContent(`<body style="margin:0;display:flex;gap:8px;background:#f0f">${pictures.map((b) => `<img width=${v.width} src="data:image/png;base64,${b.toString('base64')}">`).join('')}`);
  await p.waitForTimeout(300);
  keep(await p.screenshot({ type: 'jpeg', quality: 60 }), name);
  await p.close();
}
const snap = (page: Page) => page.screenshot({ scale: 'css' });
const open = async (page: Page, [, place, ...taps]: [string, string, ...string[]]) => {
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close()));
  await goTo(page, 'settings/about');
  await goTo(page, place);
  await page.waitForTimeout(place.includes('now') || place.includes('map') || place.includes('edit') ? 1500 : 300);
  for (const t of taps) await tap(page, t);
  await page.waitForTimeout(300);
};
test.use({ contextOptions: { reducedMotion: 'reduce' } });
test('pictures', async ({ page, context, watch }) => {
  test.setTimeout(900_000);
  test.skip(test.info().project.name !== 'pixel');
  watch.expected.push(/./);
  await forecast(context, watch, { kmh: 25, from: 200 });
  await page.setViewportSize({ width: 393, height: 750 });
  await wellUsed(page);
  const theme = (t: string) => page.evaluate((t) => void (document.documentElement.dataset.theme = t), t);
  for (const s of SCREENS) {
    const out: Buffer[] = [];
    for (const t of ['light', 'dark', 'outdoor']) {
      await open(page, s);
      await theme(t);
      await page.waitForTimeout(500);
      out.push(await snap(page));
    }
    await theme('light');
    await textSize(page, 2);
    await open(page, s);
    out.push(await snap(page));
    await textSize(page, 1);
    await side(page, `look-${s[0]}`, out);
  }
  const cdp = await context.newCDPSession(page);
  for (const s of SCREENS.filter(([n]) => ['round', 'card', 'hole', 'bag', 'range', 'stats', 'trends'].includes(n))) {
    const out: Buffer[] = [];
    await open(page, s);
    for (const type of ['none', 'protanopia', 'deuteranopia', 'tritanopia'] as const) {
      await cdp.send('Emulation.setEmulatedVisionDeficiency', { type });
      out.push(await snap(page));
    }
    await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
    await side(page, `eyes-${s[0]}`, out);
  }
  const more: Buffer[] = [];
  for (const [n, media] of [['score', { forcedColors: 'active' }], ['settings', { forcedColors: 'active' }], ['play', { contrast: 'more' }], ['card', { contrast: 'more' }]] as const) {
    await page.emulateMedia(media);
    await open(page, SCREENS.find((s) => s[0] === n)!);
    more.push(await snap(page));
    await page.emulateMedia({ forcedColors: 'none', contrast: 'no-preference' });
  }
  await side(page, 'look-contrast', more);
});
