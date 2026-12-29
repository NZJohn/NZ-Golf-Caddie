/** Every address in the app, and what there is to tap at each. For the checks that go everywhere. */
import type { Page } from '@playwright/test';
import { settled } from './golfer.ts';
import { holeOf } from './on-course.ts';
import { COURSE } from './play-steps.ts';

const enc = encodeURIComponent;
export const HOLE_5 = holeOf(COURSE, 5).id;
/** With the rounds `now`, `old` and `chair` on the phone, and the range sessions `now` and `old`. Add new addresses here. */
export const PLACES = {
  play: ['play', 'play/new', `play/new/${COURSE}`, 'play/practice', `play/practice/${COURSE}`, 'play/now', 'play/now/card', `play/now/card/${enc(holeOf(COURSE, 1).id)}`, 'play/now/summary'],
  before: ['play/old', 'play/old/card', `play/old/card/${enc(holeOf(COURSE, 1).id)}`, 'play/old/summary', 'play/chair'],
  courses: ['courses', `courses/${COURSE}`, `courses/${COURSE}/map`, `courses/${COURSE}/map/${enc(HOLE_5)}`, `courses/${COURSE}/cards`, `courses/${COURSE}/cards/new`, `courses/${COURSE}/edit`, `courses/${COURSE}/edit/${enc(HOLE_5)}`],
  rest: ['shot', '', 'bag', 'bag/club/7i', 'bag/new', 'bag/range', 'bag/range/now', 'settings', 'settings/bag', 'settings/caddie', 'settings/wind', 'settings/lies', 'settings/voice', 'settings/battery', 'settings/courses', 'settings/photos', 'settings/backup', 'settings/phone', 'settings/about', 'settings/help', 'settings/help/plays',
    // "Your game", which is one locked screen until a competition is over.
    'play/stats', 'play/stats/trends/score', 'play/stats/trends/fairways', 'play/stats/records', `play/stats/records/${COURSE}`, 'play/stats/lost', 'play/stats/caddie'],
};
/** These end the round, take something away, leave the app, or start something slow. What they lead to is on another address. */
const LEAVE = /^(finish|delete|remove|start|save|load|download|update|cancel download|end|undo|redo|put back|share|install|check this phone|get |course website|clear|abandon|yes|resume|back$)/i;

export async function goTo(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => void (location.hash = h), hash);
  await page.waitForTimeout(250);
  await settled(page).catch(() => undefined);
}
const TAPPABLE = 'button, summary, [role="switch"], input[type="radio"], label:has(input[type="radio"])';
/** One name for each sort of thing: a list of holes or courses is one thing to tap, not eighteen. */
export const sort = (name: string): string => name.replace(/\d+/g, '#').replace(/^(Favourite|(?:More|Less) (?:distance|backspin|scatter)), .*/i, '$1');
/** What can be tapped now, on whatever is on top. */
export async function taps(page: Page): Promise<{ name: string; at: number }[]> {
  const all = await page.evaluate((what) => {
    const top = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    return [...document.querySelectorAll<HTMLElement>(what)].flatMap((el, at) =>
      top.contains(el) && el.checkVisibility() && !(el as HTMLButtonElement).disabled
        ? [{ name: (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim(), at }]
        : [],
    );
  }, TAPPABLE);
  const seen = new Set<string>();
  return all.filter(({ name }) => name && !LEAVE.test(name) && !seen.has(sort(name)) && seen.add(sort(name)));
}
/** False when it isn't there to tap any more. With a key, it is worked from the keyboard. */
export async function tap(page: Page, name: string, key?: 'Enter'): Promise<boolean> {
  const now = (await taps(page)).find((t) => sort(t.name) === sort(name));
  if (now) await page.evaluate(([what, i, key]) => document.querySelectorAll<HTMLElement>(what)[i]?.[key ? 'focus' : 'click'](), [TAPPABLE, now.at, key] as const);
  if (now && key) await page.keyboard.press(key);
  await page.waitForTimeout(250);
  return !!now;
}
/** The name of the sheet that is up, if there is one. */
export const sheet = (page: Page): Promise<string | null> => page.evaluate(() => [...document.querySelectorAll('dialog[open]')].pop()?.getAttribute('aria-label') ?? null);

/** Looks at each address, then again after each thing there is tapped, and after each thing in whatever that opened. */
export async function walk(page: Page, places: string[], tapping: boolean, look: (where: string) => Promise<void>): Promise<string[]> {
  const steps: string[] = [];
  const done = new Set<string>();
  const see = async (where: string) => {
    steps.push(where);
    await look(where);
  };
  /** Back to an address, afresh, and into a sheet there. */
  const open = async (place: string, ...names: string[]): Promise<boolean> => {
    await page.evaluate(() => {
      document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close());
      localStorage.removeItem('golf-caddie-big-map'); // or half the round's buttons would be missing from then on
    });
    await goTo(page, 'settings/about');
    await goTo(page, place);
    for (const name of names) if (!(await tap(page, name))) return false;
    return true;
  };
  for (const place of places) {
    await goTo(page, place);
    await page.waitForTimeout(500);
    await see(place || '(start)');
    const map = page.locator('.map canvas').first();
    if (await map.isVisible()) {
      // Measures to the middle of the map, as a tap there does.
      await map.press('Enter');
      await page.waitForTimeout(400);
      await see(`${place} > a tap on the map`);
      if (await tap(page, 'Aim here')) await see(`${place} > a tap on the map > Aim here`);
    }
    // Every tap on the list of clubs puts one more in the bag, and the rest of the walk would have two of each.
    if (!tapping || place === 'bag/new') continue;
    const screen = place.split('/').filter((_, i) => i !== 1).join('/');
    for (const first of await taps(page)) {
      if (done.has(`${screen} ${sort(first.name)}`)) continue;
      done.add(`${screen} ${sort(first.name)}`);
      if (!(await open(place, first.name))) continue;
      await see(`${place} > ${first.name}`);
      const title = await sheet(page);
      if (title === null) continue;
      for (const second of await taps(page)) {
        const key = `${sort(title)} ${sort(second.name)}`;
        if (/^(done|cancel|close)$/i.test(second.name) || done.has(key)) continue;
        done.add(key);
        if ((await sheet(page)) !== title && !(await open(place, first.name))) break;
        if (await tap(page, second.name)) await see(`${place} > ${first.name} > ${second.name}`);
      }
    }
  }
  return steps;
}
