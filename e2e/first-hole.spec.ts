/**
 * Someone who has never seen the app plays their first hole with it. They read the one line that says what to do now, do that and
 * nothing else, and have to end up on the next tee with the right score.
 */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round, RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { expect, settled, test } from './golfer.ts';
import { nineInTheMorning } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, cutLines, SIZES } from './sizes.ts';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const HOLE = holeOf(COURSE, 1);
const FLAG = HOLE.green.centre;
const TEE = HOLE.line[0]!;
/** Metres back from the flag, the way the hole is played, and off to the right. */
function short(m: number, right = 0): LngLat {
  const f = localFrame(FLAG);
  const [x, y] = f.toXY(TEE);
  const d = Math.hypot(x, y);
  return f.toLngLat([(x * m - y * right) / d, (y * m + x * right) / d]);
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const line = (page: Page) => page.locator('.to-do');
const big = (page: Page) => page.locator('.round-do .mark').first();
const holed = (page: Page) => button(page, /^In the hole/);
const sheet = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('.scores') });
const onHole = (page: Page, n: number) => expect(page.getByRole('heading', { level: 1 })).toContainText(`Hole ${n}.`);
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Save, next hole' });
const scoreOf = (events: RoundEvent[]) => events.flatMap((e) => (e.kind === 'score' && e.hole === HOLE.id ? [e.score] : [])).at(-1);

/** One line says what to do, it is this one, and the button it speaks of is there to be tapped. */
async function told(page: Page, words: RegExp, does: RegExp): Promise<void> {
  await expect(line(page)).toHaveCount(1);
  await expect(line(page)).toHaveText(words, { timeout: 12_000 });
  await expect(big(page)).toHaveText(does);
  await expect(big(page)).toBeInViewport({ ratio: 1 });
}
async function open(page: Page, more: Partial<Round> = {}, events: RoundEvent[] = []): Promise<void> {
  await putRounds(page, [roundOf('now', more)], events);
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const picture = async (page: Page, name: string) => {
  await settled(page);
  await page.waitForTimeout(400);
  await shot(page, name);
};

test.describe('the owner’s phone', () => {
  test.use({ viewport: { width: 393, height: 700 } });
  test.skip(() => test.info().project.name !== 'pixel', 'One phone is enough for the story');

  test('on the course: tee to the next tee by doing what the screen says', async ({ page, context, watch }) => {
    test.setTimeout(150_000);
    await forecast(context, watch);
    const outing = await Outing.begin(page, TEE, nineInTheMorning(), { accuracyM: 3, seed: 3 });
    await open(page);
    await outing.stand(10);
    await told(page, /^Ball on the tee\? Tap Mark shot, then hit\.$/, /^Mark shot 1(Driver|3-wood)$/);
    await expect(page.locator('button.advice-chance')).toHaveCount(0);
    await picture(page, 'flow-1-tee');
    await big(page).tap();
    await told(page, /^Hit it, then walk to your ball\.$/, /^Mark shot 2when you’re at your ball$/);
    await expect(page.locator('.strip-note')).toContainText('Shot 1 saved');
    await picture(page, 'flow-2-marked');
    await outing.walkTo(short(120, 8));
    await outing.stand(10);
    await told(page, /^At your ball\? Tap Mark shot, then hit\.$/, /^Mark shot 2/);
    await expect(page.locator('.lie-now')).toBeVisible();
    await expect.poll(async () => Math.abs(Number(/\d+/.exec(await page.locator('.brief-far').innerText())?.[0]) - 120)).toBeLessThan(12);
    await picture(page, 'flow-3-fairway');
    await button(page, 'More').tap();
    await expect(page.locator('button.advice-chance')).toBeVisible({ timeout: 10_000 });
    await picture(page, 'flow-3-fairway-full');
    await button(page, 'Bigger map').tap();
    await big(page).tap();
    await told(page, /^Hit it, then walk/, /^Mark shot 3/);
    await outing.walkTo(short(8));
    await outing.stand(10);
    await told(page, /^Putt until it drops, then tap In the hole\.$/, /^Mark puttshot 3$/);
    await expect(holed(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.sign-club')).toHaveText('Putt');
    await picture(page, 'flow-4-green');
    // Two putts, and neither of them marked.
    await outing.walkTo(FLAG, 0.8);
    await outing.stand(20);
    await holed(page).tap();
    await expect(sheet(page).getByRole('heading', { name: 'How many putts?' })).toBeVisible();
    await expect(sheet(page).locator('[aria-pressed="true"]')).toHaveCount(0);
    await picture(page, 'flow-5-putts');
    await sheet(page).getByRole('group', { name: 'Putts for You' }).getByRole('button', { name: '2', exact: true }).tap();
    await expect(sheet(page)).toContainText('2 shots to the green and 2 putts: 4.');
    await picture(page, 'flow-6-counted');
    await page.waitForTimeout(600);
    await save(page).tap();
    await onHole(page, 2);
    expect(scoreOf(await eventsOf(page))).toEqual({ strokes: 4, putts: 2, penalties: 0, pickedUp: false });
    await told(page, /^Walk to the tee: \d+\s?m/, /^Mark shot 1when you’re on the tee$/);
    await picture(page, 'flow-7-next');
    // One Undo brings the whole hole back.
    await page.waitForTimeout(600);
    await button(page, /^Undo/).tap();
    await onHole(page, 1);
    await told(page, /tap In the hole\.$/, /^Mark putt/);
  });

  test('from the sofa: the ball put on the map by hand, all the way to the next tee', async ({ page, context, watch }) => {
    test.setTimeout(120_000);
    await forecast(context, watch);
    await standAt(context, [174.76, -36.85]); // Auckland
    await open(page);
    await told(page, /^Ball on the tee\?/, /^Mark shot 1/);
    await expect(page.locator('.strip-note')).toHaveText(/^You’re \d+\s?km from the course\. Distances are from the tee\.$/);
    await big(page).tap();
    await expect(page.getByRole('dialog', { name: /^You’re \d+\s?km away$/ })).toBeVisible();
    await picture(page, 'flow-far');
    await button(page, 'Carry on with a real round').tap();
    await told(page, /^Hit it\. Where did it go\?$/, /^Put ball on mapfor shot 2$/);
    await picture(page, 'flow-sofa-1-where');
    await big(page).tap();
    await told(page, /^Tap the map where your ball is/, /^Put it here$/);
    await tapFlag(page, 0, 4);
    await picture(page, 'flow-sofa-2-placing');
    await page.waitForTimeout(600);
    await big(page).tap();
    await told(page, /tap In the hole\.$/, /^Mark putt/);
    await picture(page, 'flow-sofa-3-green');
    // One number, and it is the same everywhere.
    const far = Number(/\d+/.exec(await page.locator('.brief-far').innerText())?.[0]);
    expect(far).toBeLessThan(40);
    await expect(page.locator('.aim-pin')).toHaveCount(0);
    await expect(page.locator('.map-label')).toHaveCount(0);
    await big(page).tap();
    await told(page, /^Did it drop\? Tap In the hole\. If not, putt again\.$/, /^Mark puttshot 3$/);
    await expect(page.locator('.brief-far')).toContainText(String(far));
    await page.waitForTimeout(600);
    await holed(page).tap();
    // Nothing has moved since that putt was marked, so it is the one that went in.
    await expect(sheet(page)).toContainText('1 shot to the green and 1 putt: 2.');
    await expect(sheet(page).getByRole('heading', { name: 'How many putts?' })).toHaveCount(0);
    await picture(page, 'flow-sofa-4-counted');
    await save(page).tap();
    await onHole(page, 2);
    expect(scoreOf(await eventsOf(page))).toMatchObject({ strokes: 2, putts: 1 });
  });

  test('practice: hit it until it is in', async ({ page, context, watch }) => {
    test.setTimeout(120_000);
    await forecast(context, watch);
    await open(page, { practice: true });
    await told(page, /^Tap Hit it, and see where the ball goes\.$/, /^Hit it/);
    await picture(page, 'flow-practice-1');
    for (let i = 0; i < 14; i++) {
      await expect(big(page)).toBeEnabled({ timeout: 15_000 });
      await page.waitForTimeout(300);
      if (/^Go to/.test(await big(page).innerText())) break;
      if (i === 1) await picture(page, 'flow-practice-2');
      await big(page).tap();
      await page.waitForTimeout(700);
    }
    await told(page, /^Hole 1 is done\. On to the next one\.$/, /^Go to hole 2$/);
    await picture(page, 'flow-practice-3');
    await big(page).tap();
    await onHole(page, 2);
  });

  test('a competition: the same steps, and nothing the Rules forbid', async ({ page, context, watch }) => {
    test.setTimeout(120_000);
    await forecast(context, watch);
    const outing = await Outing.begin(page, TEE, nineInTheMorning(), { accuracyM: 3, seed: 5 });
    await open(page, { competition: true });
    await outing.stand(8);
    await told(page, /^Ball on the tee\?/, /^Mark shot 1/);
    await expect(page.locator('.hole-panel')).not.toContainText(/driver|iron|wedge|plays|aim/i);
    await picture(page, 'flow-strict-1');
    await big(page).tap();
    await told(page, /^Hit it, then walk/, /^Mark shot 2/);
    await outing.walkTo(short(6));
    await outing.stand(8);
    await told(page, /tap In the hole\.$/, /^Mark putt/);
    await expect(page.locator('.hole-panel')).not.toContainText(/driver|iron|wedge|plays|aim/i);
    await picture(page, 'flow-strict-2');
    await big(page).tap();
    await told(page, /^Did it drop\?/, /^Mark putt/);
    await page.waitForTimeout(600); // any sooner is the last tap bouncing
    await holed(page).tap();
    await expect(sheet(page)).toContainText('1 shot to the green and 1 putt: 2.');
    await save(page).tap();
    await onHole(page, 2);
  });
});

/** A finger on the map, this far from the foot of the flag. */
async function tapFlag(page: Page, right: number, down: number): Promise<void> {
  const b = (await page.locator('.flag-pin').boundingBox())!;
  await page.touchscreen.tap(b.x + b.width * 0.23 + right, b.y + b.height + down);
}

const EVERY = [...SIZES, [393, 800, 'the owner’s phone, installed'], [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'a big Android phone']] as const;
const THEMES = ['light', 'dark', 'outdoor'] as const;
/** Everything a newcomer needs, all of it to be seen. */
const NEEDED = ['.hole-sign', '.sign-club', '.to-do', '.round-do .mark', '.map-menu .tool, .map-tools .tool', '.explain-btn'];
const unseen = (page: Page) =>
  page.evaluate((parts) => {
    const out = [...document.querySelectorAll<HTMLElement>('.hole-panel p, .hole-panel button, .hole-panel b, .first-steps li')].filter((el) => el.checkVisibility() && el.getBoundingClientRect().width > 2 && (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline')).map((el) => `“${el.textContent!.trim().slice(0, 40)}” is cut off at the side`);
    for (const s of parts) {
      const el = document.querySelector(s);
      const r = el?.getBoundingClientRect();
      if (!el || !r || r.width < 2 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) out.push(`${s} can’t be seen`);
      else if ([0.1, 0.5, 0.9].some((x) => { const on = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2); return !on || !(el.contains(on) || on.contains(el)); })) out.push(`${s} is under something`);
      // Words across the fold of an open Duo can't be read.
      else if (innerWidth === 951 && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${s} is on the fold`);
    }
    return out;
  }, NEEDED);

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test.skip(() => test.info().project.name !== 'pixel', 'The size is what counts here');
  for (const [i, [width, height, what]] of EVERY.entries()) {
    test(`${width}x${height}, ${what}: every step of a hole can be read and reached`, async ({ page, context, watch }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch);
      const theme = THEMES[i % 3]!;
      let stop = await standAt(context, TEE);
      const walk = async (to: LngLat) => {
        await stop();
        stop = await standAt(context, to);
      };
      await putRounds(page, [roundOf('now')], [], { settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', theme }] });
      await page.evaluate(() => localStorage.setItem('golf-caddie-welcome', JSON.stringify({ over: true, hints: {} })));
      await page.goto('./#play/now');
      await page.reload();
      await drawn(page);
      const heights: number[] = [];
      const look = async (name: string, keeps = true) => {
        await settled(page);
        await page.waitForTimeout(300);
        // What says that a line needs another one is the words. Some phones are too narrow for one.
        const box = (await page.locator('.hole-panel').boundingBox())!;
        if (keeps) heights.push(Math.round(box.height));
        if (keeps) expect.soft(await unseen(page), `${name}, ${theme}`).toEqual([]);
        expect.soft(await cutLines(page), `${name}, ${theme}`).toEqual([]);
        await check(page, `${name}, ${theme}`);
        if ([320, 393, 951, 640].includes(width) && height !== 800) await shot(page, `flow-${width}-${name}`);
      };
      await told(page, /^Ball on the tee\?/, /^Mark shot 1/);
      await expect(page.locator('.first-steps li')).toHaveCount(3);
      await look('steps');
      await button(page, 'Got it').tap();
      await expect(page.locator('.first-steps')).toHaveCount(0);
      await expect(page.locator('.plan-card')).toBeVisible({ timeout: 10_000 });
      await look('tee');
      await big(page).tap();
      await told(page, /^Hit it, then walk/, /^Mark shot 2/);
      await look('marked');
      await walk(short(140, 5));
      await told(page, /^At your ball\?/, /^Mark shot 2/);
      await expect(page.locator('.sign-club')).toHaveText(/iron|wood|wedge/);
      await look('fairway');
      await walk(short(9));
      await told(page, /tap In the hole\.$/, /^Mark putt/);
      await look('green');
      if (width < 700 && height > 400) {
        const b = [(await big(page).boundingBox())!, (await holed(page).boundingBox())!];
        expect(Math.abs(b[0]!.width - b[1]!.width)).toBeLessThan(3);
        expect(Math.min(b[0]!.width, b[0]!.height, b[1]!.height)).toBeGreaterThan(56);
      }
      await holed(page).tap();
      await expect(sheet(page)).toBeVisible();
      await look('putts', false);
      await sheet(page).getByRole('button', { name: '1', exact: true }).first().tap();
      await expect(sheet(page)).toContainText('1 shot to the green and 1 putt: 2.');
      await page.waitForTimeout(600);
      await save(page).tap();
      await onHole(page, 2);
      await look('next');
      // The same height whatever it says, or the map and the big button would jump about.
      // On its side it is a card beside the hole, and there is nothing to jump.
      if (width < 520 || height > width || width === 951) expect(Math.max(...heights) - Math.min(...heights), `heights ${heights.join(', ')}`).toBeLessThanOrEqual(width < 370 ? 22 : 8);
    });
  }
});
