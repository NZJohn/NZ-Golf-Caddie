import type { Page } from '@playwright/test';
import {
  bestClub, button, choose, closeSheet, distanceBox, editClub, editorCarry, expect, fact, more, openSettings, openTab, openWorking, optionRow, plays,
  playsLine, press, readBag, readout, save, setUp, showView, test, typeDistance, workingFigure, yards,
} from './golfer.ts';

test.beforeEach(async ({ page }) => setUp(page));

/** Every distance on a screen, whatever its unit. */
const unitsOnScreen = async (page: Page) =>
  [...(await page.getByRole('main').innerText()).matchAll(/(?:\d|^|\n)\s*(m|yd)(?=\s|[.,]|$)/gm)].map((m) => m[1]);

test('yards change every distance, and metres bring back exactly the same numbers', async ({ page }) => {
  await openTab(page, 'Shot');
  await typeDistance(page, 128);
  await press(more(page, 'height'), 6);
  await press(more(page, 'wind'), 3);
  await expect(playsLine(page)).toContainText('Uphill 6 m and into the wind.');
  await expect.poll(() => plays(page)).toBeGreaterThan(140);

  const look = async () => {
    await openTab(page, 'Shot');
    const club = await bestClub(page).innerText();
    const past = Number(/(\d+)\s(?:m|yd) (?:past|short)$/.exec(await optionRow(page, '4-hybrid').or(optionRow(page, '5-iron')).first().innerText())?.[1] ?? 0);
    const shot = { distance: Number(await distanceBox(page).inputValue()), plays: await plays(page), height: Number((await readout(page, 'Height').innerText()).match(/\d+/)![0]), past };
    await openWorking(page);
    const working: Record<string, number> = {};
    for (const label of ['Lands', 'Stops', 'Highest point', 'Scatter, long or short', 'Scatter, sideways']) working[label] = await workingFigure(page, label);
    const total = await workingFigure(page, 'Plays like');
    await closeSheet(page);
    await openTab(page, 'My bag');
    const bag = Object.fromEntries((await readBag(page)).map((c) => [c.name, c.carry]));
    await showView(page, 'Gaps');
    const facts: Record<string, number> = {};
    for (const term of ['Carry', 'Total', 'High point']) facts[term] = Number((await fact(page, term).innerText()).match(/\d+/)![0]);
    return { club, numbers: { ...shot, ...working, ...bag, ...facts }, total };
  };

  const metric = await look();
  await openSettings(page);
  await choose(page, 'Distances in', 'Yards');
  const imperial = await look();
  // The club never depends on the units.
  expect(imperial.club).toBe(metric.club);
  expect(imperial.total).toBe(imperial.numbers.plays);
  for (const [name, metres] of Object.entries(metric.numbers)) {
    const shown = imperial.numbers[name as keyof typeof imperial.numbers];
    if (metres === null) expect(shown, name).toBeNull();
    // Metres on screen are already rounded, so allow for half a metre.
    else expect(Math.abs(Number(shown) - metres / 0.9144), `${name}: ${metres} m, ${shown} yd`).toBeLessThanOrEqual(1.05);
  }
  // The distances typed by the golfer are exact.
  expect(imperial.numbers).toMatchObject({ distance: yards(128), Driver: yards(200), '7-iron': yards(130), 'Pitching wedge': yards(95) });

  // No metres left on any screen.
  await openTab(page, 'Shot');
  await expect(playsLine(page)).toContainText(/^140\syd, plays \d+\s*Uphill 7\syd and into the wind\.$/);
  expect(new Set(await unitsOnScreen(page))).toEqual(new Set(['yd']));
  await openTab(page, 'My bag');
  expect(new Set(await unitsOnScreen(page))).toEqual(new Set(['yd']));
  await showView(page, 'Gaps');
  expect(new Set(await unitsOnScreen(page))).toEqual(new Set(['yd']));
  await showView(page, 'Clubs');
  await editClub(page, 'Pitching wedge');
  expect(new Set(await unitsOnScreen(page))).toEqual(new Set(['yd']));
  await page.goBack();

  await openSettings(page);
  await choose(page, 'Distances in', 'Metres');
  expect(await look()).toEqual(metric);
});

test('a carry typed in yards stays what was typed', async ({ page }) => {
  await openSettings(page);
  await choose(page, 'Distances in', 'Yards');
  await openTab(page, 'My bag');
  await editClub(page, '7-iron');
  await editorCarry(page).fill('155');
  await save(page);
  await page.reload();
  await expect.poll(async () => (await readBag(page)).find((c) => c.name === '7-iron')).toMatchObject({ carry: 155, unit: 'yd', estimate: false });
});

test('one tap from a long distance is one yard', async ({ page }) => {
  await openTab(page, 'Shot');
  await typeDistance(page, 380);
  await openSettings(page);
  await choose(page, 'Distances in', 'Yards');
  await openTab(page, 'Shot');
  await expect(distanceBox(page)).toHaveValue('416');
  await button(page, 'Less distance').tap();
  await expect(distanceBox(page)).toHaveValue('415');
});

const pageColour = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const brightness = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = rgb.match(/[\d.]+/g)!.map(Number);
  return (r + g + b) / 3;
};

test('each screen setting looks different, is kept, and Auto follows the phone', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openSettings(page);
  await expect(page.getByRole('radio', { name: 'Auto' })).toBeChecked();
  expect(brightness(await pageColour(page))).toBeGreaterThan(200);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(brightness(await pageColour(page))).toBeLessThan(40);

  await choose(page, 'Screen', 'Light');
  await expect.poll(async () => brightness(await pageColour(page))).toBeGreaterThan(200);
  await page.emulateMedia({ colorScheme: 'light' });
  await choose(page, 'Screen', 'Dark');
  await expect.poll(async () => brightness(await pageColour(page))).toBeLessThan(40);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(brightness(await pageColour(page))).toBeLessThan(40);

  await choose(page, 'Screen', 'Bright sun');
  await expect.poll(() => pageColour(page)).toBe('rgb(255, 255, 255)');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Bright sun' })).toBeChecked();
  expect(await pageColour(page)).toBe('rgb(255, 255, 255)');
});

/** The lowest contrast of any words on screen, by the web accessibility formula. */
const worstContrast = (page: Page) =>
  page.evaluate(() => {
    type Colour = [number, number, number, number];
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const read = (css: string): Colour => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: Colour, under: Colour): Colour => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as Colour;
    const light = (c: Colour) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    let worst = { ratio: 99, text: '' };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent!.trim();
      const el = walker.currentNode.parentElement!;
      if (!text || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || el.closest('[aria-hidden="true"], :disabled, option, script, style')) continue;
      const chain: Element[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) chain.push(e);
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      let back: Colour = [255, 255, 255, 1];
      for (const [i, e] of chain.reverse().entries()) {
        back = over(read(getComputedStyle(e).backgroundColor), back);
        // A pill or bar drawn behind the words by an earlier neighbour.
        for (const n of e.children) {
          if (n === chain[i + 1]) break;
          const r = n.getBoundingClientRect();
          if (getComputedStyle(n).position === 'absolute' && r.left <= x && x <= r.right && r.top <= y && y <= r.bottom) {
            back = over(read(getComputedStyle(n).backgroundColor), back);
          }
        }
      }
      const style = getComputedStyle(el);
      const ink = over(read(el instanceof SVGElement ? style.fill : style.color), back);
      const [a, b] = [light(ink), light(back)].sort((x, y) => y - x);
      const ratio = (a! + 0.05) / (b! + 0.05);
      if (ratio < worst.ratio) worst = { ratio: Math.round(ratio * 100) / 100, text };
    }
    return worst;
  });

for (const [screen, needed] of [['Light', 4.5], ['Dark', 4.5], ['Bright sun', 7]] as const) {
  test(`${screen}: all words stand out from what is behind them`, async ({ page }) => {
    await openSettings(page);
    await choose(page, 'Screen', screen);
    const check = async (where: string) => {
      await page.waitForTimeout(400);
      const { ratio, text } = await worstContrast(page);
      expect.soft(ratio, `${where}: "${text}"`).toBeGreaterThanOrEqual(needed);
    };
    await check('Settings');
    await openTab(page, 'Shot');
    await expect(bestClub(page)).toBeVisible();
    await check('Shot');
    await openTab(page, 'My bag');
    await check('My bag');
    await showView(page, 'Gaps');
    await expect(fact(page, 'Carry')).toBeVisible();
    await check('Gaps');
    await showView(page, 'Flights');
    await check('Flights');
    await showView(page, 'Clubs');
    await editClub(page, 'Gap wedge');
    await check('Editor');
  });
}
