/** The map can take nearly all of the screen, with the club, how far and the big button still there under it. */
import type { Locator, Page } from '@playwright/test';
import type { Club } from '../src/bag/model.ts';
import type { Round, RoundHole } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { CLUBS, courseOf, Golfer, nineInTheMorning } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { standAt } from './gps/stand.ts';
import { smartSays } from './made-up.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, eventsOf, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, cutLines, SIZES } from './sizes.ts';

// Everyone starts with the small board. These begin with the whole one, to go from one to the other.
test.use({ board: 'full' });

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const main = (page: Page) => page.locator('.map-screen.round');
const panel = (page: Page) => page.locator('.hole-panel');
const mark = (page: Page) => page.locator('.round-do .mark');
/** The tab on the board. Its word says what it does next. */
const grab = (page: Page) => page.locator('.grab');
const box = async (l: Locator) => (await l.boundingBox())!;
const small = (page: Page, is = true) => expect(main(page)).toHaveAttribute('data-small', is ? 'true' : /never/);
const normal = (page: Page) => expect(main(page)).not.toHaveAttribute('data-small');

/** Opens a round on one of the course's holes. */
async function open(page: Page, number: number, { settings = {}, clubs = courseBag(), ...more }: Partial<Round> & { settings?: object; clubs?: Club[] } = {}): Promise<RoundHole[]> {
  const holes = packOf(COURSE).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  const round: Round = { ...roundOf('now', more), holes: [...holes.slice(first), ...holes.slice(0, first)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })) };
  await putCourse(page, COURSE, { photo: true, records: { clubs, settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [round] } });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
  return round.holes;
}
/** How much of the page is map with no board over it, in hundredths. */
const share = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('.hole-panel')!.getBoundingClientRect();
    const map = document.querySelector('.map-area')!.getBoundingClientRect();
    const under = Math.max(0, Math.min(map.right, p.right) - Math.max(map.left, p.left)) * Math.max(0, Math.min(map.bottom, p.bottom) - Math.max(map.top, p.top));
    return Math.round((100 * (map.width * map.height - under)) / (innerWidth * innerHeight));
  });

const EVERY = [...SIZES, [393, 800, 'the owner’s phone, installed'], [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'a big Android phone']] as const;
const [LOW, FOLDED, OPEN] = [{ width: 393, height: 700 }, { width: 382, height: 600 }, { width: 951, height: 620 }];
const GLANCE = ['.hole-sign', '.sign-club', '.sign-swing b', '.brief-far b', '.to-do', '.round-do .mark'];

/** Which of these a golfer can't see all of: off the screen, or under something else. */
const unseen = (page: Page, parts: string[]) =>
  page.evaluate((parts) => {
    const box = document.querySelector('.hole-panel')!.getBoundingClientRect();
    return parts.filter((s) => {
      const el = document.querySelector(s);
      const r = el?.getBoundingClientRect();
      if (!el || !r || r.width < 2 || r.top < box.top || r.bottom > Math.min(innerHeight, box.bottom) || r.left < 0 || r.right > innerWidth) return true;
      return [0.1, 0.5, 0.9].some((x) => {
        const on = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2);
        return !on || !(el.contains(on) || on.contains(el));
      });
    });
  }, parts);
/** What is on the map and under a button, a bar or the board. */
const hidden = (page: Page) =>
  page.evaluate(() => {
    const over = [...document.querySelectorAll('.map-top > *, .map-tools > *, .map-menu, .grab > span, .hole-panel')].map((el) => [el.className, el.getBoundingClientRect()] as const);
    return ['.flag-pin', '.aim-pin:not(.bare)', '.maplibregl-marker .me', '.map-label'].flatMap((s) =>
      [...document.querySelectorAll(s)].flatMap((el) => {
        const r = el.getBoundingClientRect();
        // The ring and its edge, not the soft space round it for a thumb.
        const less = s.startsWith('.aim') ? 10 : 1;
        return over.filter(([, o]) => r.left + less < o.right && r.right - less > o.left && r.top + less < o.bottom && r.bottom - less > o.top).map(([name]) => `${s} is under ${name}`);
      }),
    );
  });
/** A finger on the glass, from one place to another. */
async function drag(page: Page, [x, y]: [number, number], to: [number, number], ms: number, { end = true, back = false }: { end?: boolean; back?: boolean } = {}): Promise<() => Promise<unknown>> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const steps = Math.max(3, Math.round(ms / 25));
  const go = async (part: number) => {
    await send('touchMove', [x + (to[0] - x) * part, y + (to[1] - y) * part]);
    await page.waitForTimeout(ms / steps);
  };
  await send('touchStart', [x, y]);
  for (let i = 1; i <= steps; i++) await go(i / steps);
  if (back) for (let i = steps; i >= 0; i--) await go(i / steps);
  if (end) await send('touchEnd');
  return () => send('touchEnd');
}
const centre = async (l: Locator): Promise<[number, number]> => {
  const b = await box(l);
  return [b.x + b.width / 2, b.y + b.height / 2];
};
const height = async (page: Page) => Math.round((await box(panel(page))).height);
async function shrink(page: Page): Promise<void> {
  await button(page, 'Bigger map').tap();
  await small(page);
  await settled(page);
}
/** The last word on the club. The small board has no line about the chances to go by. */
const ready = async (page: Page) => {
  await expect(page.locator('button.advice-chance, .brief:not([aria-busy])').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(400);
};

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test.skip(() => test.info().project.name !== 'pixel', 'The size is what counts here');
  for (const [i, [width, height, what]] of EVERY.entries()) {
    test(`${width}x${height}, ${what}: the map gets bigger, and the club, how far and the button stay`, async ({ page, context, watch }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 10, from: 200 });
      // All three screens where the owner will see them, and one of them at each other size.
      const themes = width === 393 || width === 951 ? ['light', 'dark', 'outdoor'] : [['light', 'dark', 'outdoor'][i % 3]!];
      for (const theme of themes) {
        await page.evaluate(() => localStorage.clear()).catch(() => undefined);
        await open(page, 1, { practice: true, settings: { theme } });
        await expect(page.locator('button.advice-chance')).toBeVisible();
        await settled(page);
        const before = await share(page);
        expect.soft(await cutLines(page), `${theme}, normal`).toEqual([]);
        expect.soft(await hidden(page), `${theme}, normal`).toEqual([]);
        await check(page, `${theme}, normal`);
        if (theme === themes[0]) await shot(page, `big-normal-${width}x${height}`);
        await shrink(page);
        await page.waitForTimeout(500);
        const after = await share(page);
        console.log(`MAP ${width}x${height}: ${before}% before, ${after}% after`);
        expect.soft(after).toBeGreaterThanOrEqual(height < 600 && width < 520 ? 54 : height <= 640 && width < 520 ? 60 : 64);
        expect.soft(await unseen(page, GLANCE), `${theme}, small`).toEqual([]);
        expect.soft(await hidden(page), `${theme}, small`).toEqual([]);
        expect.soft(await cutLines(page), `${theme}, small`).toEqual([]);
        await check(page, `${theme}, small`);
        if (theme === themes.at(-1)) await shot(page, `big-small-${width}x${height}`);
      }
    });
  }
});

test('a button, the bar and a drag all change the size, and a drag that goes back changes nothing', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 0 });
  await open(page, 1, { practice: true });
  await ready(page);
  await settled(page);
  const tall = await height(page);
  const flag = page.locator('.flag-pin');
  const was = await box(flag);
  await expect(grab(page)).toHaveText('Bigger map');
  await grab(page).tap();
  await small(page);
  await expect(page.locator('.sr[role="status"]')).toHaveText(/^Bigger map/);
  await expect(grab(page)).toHaveText('More');
  await settled(page);
  const low = await height(page);
  expect(low).toBeLessThan(tall * 0.5);
  // The hole grew with the map: the flag and the ball are further apart than before.
  await page.waitForTimeout(500);
  expect((await box(page.locator('.maplibregl-marker .me'))).y - (await box(flag)).y).toBeGreaterThan(2 * ((await box(page.locator('.maplibregl-marker .me'))).height + 40));
  expect((await box(flag)).y).toBeLessThan(was.y + 60);

  await grab(page).tap();
  await normal(page);
  await settled(page);
  expect(await height(page)).toBe(tall);
  await grab(page).tap();
  await small(page);
  await settled(page);

  // Up by the club, slowly, past halfway.
  const club = await centre(page.locator('.sign-club'));
  await drag(page, club, [club[0], club[1] - (tall - low) * 0.7], 600);
  await normal(page);
  await settled(page);
  expect(await height(page)).toBe(tall);
  // Down by the header. It goes with the finger all the way.
  const par = await centre(page.getByRole('heading', { level: 1 }));
  const letGo = await drag(page, par, [par[0], par[1] + (tall - low) * 0.3], 500, { end: false });
  expect(Math.abs((await height(page)) - (tall - (tall - low) * 0.3))).toBeLessThan(4);
  await normal(page);
  await shot(page, `big-dragging-${test.info().project.name}`);
  await letGo();
  await settled(page);
  await normal(page);
  expect(await height(page), 'not far enough, so it goes back').toBe(tall);
  // All the way down and up again.
  await drag(page, par, [par[0], par[1] + (tall - low)], 400, { back: true });
  await settled(page);
  await normal(page);
  expect(await height(page)).toBe(tall);
  // A flick is short and fast. It begins on a button in the header, which mustn't open.
  const sign = await centre(page.locator('.hole-sign'));
  await drag(page, sign, [sign[0], sign[1] + 60], 75);
  await small(page);
  await settled(page);
  expect(await height(page)).toBe(low);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await drag(page, club, [club[0], club[1] - 60], 75);
  await normal(page);
  // And a tap on that button still opens it.
  await settled(page);
  await page.waitForTimeout(450);
  await page.locator('.hole-sign').tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('dragging the words scrolls them, and dragging the map moves the map', async ({ page, context, watch }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await forecast(context, watch, { kmh: 10, from: 200 });
  await open(page, 1, { practice: true });
  await ready(page);
  await settled(page);
  const scrolled = () => page.locator('.hole-scroll').evaluate((el) => el.scrollTop);
  await expect(page.locator('.more-below')).toBeVisible();
  const words = await centre(page.locator('.sign-swing'));
  await drag(page, words, [words[0], words[1] - 70], 300);
  await expect.poll(scrolled).toBeGreaterThan(20);
  await normal(page);
  // At rest again, whole lines only, wherever it stopped.
  for (const to of [15, 33, 50, 71, 400]) {
    await page.locator('.hole-scroll').evaluate((el, y) => el.scrollTo(0, y), to);
    await page.waitForTimeout(300);
    expect.soft(await cutLines(page), `scrolled to ${to}`).toEqual([]);
  }
  await expect(page.locator('.more-below')).toBeHidden();
  // The word that says there is more shows it, too.
  await page.locator('.hole-scroll').evaluate((el) => el.scrollTo(0, 0));
  await expect(page.locator('.more-below')).toBeVisible();
  await page.locator('.more-below').click();
  await expect.poll(scrolled).toBeGreaterThan(20);

  await shrink(page);
  await page.waitForTimeout(500);
  const flag = page.locator('.flag-pin');
  const at = await box(flag);
  await drag(page, [150, 300], [210, 330], 400);
  await page.waitForTimeout(1600); // it glides on for a while
  const moved = await box(flag);
  expect(Math.hypot(moved.x - at.x, moved.y - at.y)).toBeGreaterThan(40);
  await small(page);
  // A map they have moved stays where they put it, until they ask for the hole again.
  await button(page, 'More').tap();
  await normal(page);
  await page.waitForTimeout(700);
  expect((await box(flag)).x).toBeCloseTo(moved.x, 0);
  await button(page, 'Bigger map').tap();
  await small(page);
  await page.waitForTimeout(700);
  expect((await box(flag)).x).toBeCloseTo(moved.x, 0);
  await button(page, 'Centre on what is left of the hole').tap();
  await page.waitForTimeout(1000);
  expect(Math.abs((await box(flag)).x - at.x)).toBeLessThan(25);
  expect(await hidden(page)).toEqual([]);
});

test('other holes’ numbers wait until the player looks further out', async ({ page, context, watch }) => {
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 0 });
  await open(page, 1, { practice: true });
  await ready(page);
  const map = page.locator('.map-gl');
  await expect(map).toHaveAttribute('data-others', 'hidden');
  await shrink(page);
  await page.waitForTimeout(500);
  await page.mouse.move(190, 300);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(80);
  }
  await expect(map).toHaveAttribute('data-others', 'shown');
  await page.waitForTimeout(500);
  await shot(page, `big-others-${test.info().project.name}`);
  await button(page, 'Centre on what is left of the hole').tap();
  await expect(map).toHaveAttribute('data-others', 'hidden');
});

test('nothing moves when the smart club takes the place of the plain one, or when there is a warning', async ({ page, context, watch }) => {
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 25, from: 120 });
  await smartSays(page, { club: 'pw', name: 'Pitching wedge', aimM: 14, afterMs: 1500 });
  await open(page, 1);
  await button(page, 'Bigger map').tap();
  await small(page);
  for (const size of ['small', 'normal']) {
    if (size === 'normal') await button(page, 'More').tap();
    await page.addInitScript(() => {
      const seen = ((window as unknown as { seen: string[] }).seen = [] as string[]);
      const look = () => {
        const club = document.querySelector('.sign.advice .sign-club');
        const [c, m] = [club, document.querySelector('.round-do .mark')].map((el) => Math.round(el?.getBoundingClientRect().top ?? 0));
        const now = `${club?.textContent} at ${c}, button at ${m}`;
        if (club?.textContent && seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.reload();
    await expect(page.locator('.sign-club')).toHaveText('Pitching wedge');
    await page.waitForTimeout(600);
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(new Set(seen.map((s) => s.split(' at ')[0])).size, seen.join('; ')).toBeGreaterThan(1);
    expect(new Set(seen.map((s) => s.slice(s.indexOf(' at ')))).size, seen.join('; ')).toBe(1);
  }
});

test('small lasts through a reload, the next hole and folding the phone', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(FOLDED);
  await forecast(context, watch, { kmh: 0 });
  const holes = await open(page, 1, { practice: true });
  await shrink(page);
  await page.reload();
  await small(page);
  await page.locator('.hole-sign').tap();
  await page.getByRole('dialog').getByRole('button', { name: /^Hole 2\b/ }).or(page.getByRole('dialog').getByRole('button', { name: /^2\b/ })).first().tap();
  await expect(main(page)).toHaveAttribute('data-hole', holes[1]!.key);
  await small(page);
  await ready(page);
  await mark(page).tap();
  await expect(page.locator('.practice-bar')).toContainText(/went \d+\sm/);
  const says = await page.locator('.practice-bar p').innerText();

  await page.setViewportSize(OPEN);
  await small(page);
  await page.waitForTimeout(700);
  await expect(page.locator('.practice-bar p')).toHaveText(says.replace(/\n/g, ' '));
  expect.soft(await unseen(page, ['.hole-sign', '.sign-club', '.round-do .mark'])).toEqual([]);
  expect.soft(await hidden(page)).toEqual([]);
  // Everything on it is on one side of the fold or the other, with nothing to read across it.
  const across = await page.evaluate(() =>
    ['.practice-bar', '.hole-panel', '.map-tools', '.map-credit', '.map-label', '.aim-pin', '.flag-pin', '.maplibregl-marker .me'].flatMap((s) => [...document.querySelectorAll(s)].filter((el) => el.getBoundingClientRect().left < innerWidth / 2 && el.getBoundingClientRect().right > innerWidth / 2).map(() => s)),
  );
  expect.soft(across).toEqual([]);
  await check(page, 'open');
  await button(page, 'More').tap();
  await normal(page);
  await button(page, 'Bigger map').tap();
  await small(page);
  await page.setViewportSize(FOLDED);
  await small(page);
  await page.waitForTimeout(700);
  expect.soft(await unseen(page, ['.hole-sign', '.sign-club', '.round-do .mark'])).toEqual([]);
  expect.soft(await hidden(page)).toEqual([]);
});

test('a whole practice hole with the big map, and the panel stays the same height all the way', async ({ page, context, watch }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 10, from: 200 });
  const holes = await open(page, 3, { practice: true });
  await ready(page);
  await shrink(page);
  const low = await height(page);
  for (let n = 0; n < 20; n++) {
    await expect(mark(page)).toBeEnabled({ timeout: 8000 });
    await page.waitForTimeout(700);
    expect.soft(Math.abs((await height(page)) - low), await panel(page).innerText()).toBeLessThanOrEqual(8);
    expect.soft(await cutLines(page)).toEqual([]);
    expect.soft(await hidden(page), `shot ${n}: ${await panel(page).innerText()}`).toEqual([]);
    if (n && n < 4) await shot(page, `big-practice-${n}-${test.info().project.name}`);
    const says = await mark(page).innerText();
    await mark(page).tap();
    if (/^Go to hole \d+/.test(says)) break;
  }
  await expect(main(page)).toHaveAttribute('data-hole', holes[1]!.key);
  await small(page);
  expect((await eventsOf(page)).filter((e) => e.kind === 'score')).toHaveLength(1);
  await page.getByRole('button', { name: /^Undo/ }).tap();
  await expect(main(page)).toHaveAttribute('data-hole', holes[0]!.key);
});

test('two holes walked on a real course with the big map, marked and scored', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(240_000);
  page.setDefaultTimeout(10_000);
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 14, from: 300 });
  const course = courseOf(COURSE);
  const first = course.pack.holes.find((h) => h.number === 1)!;
  const outing = await Outing.begin(page, first.line[0]!, nineInTheMorning(), { accuracyM: 5, seed: 3, every: 2 });
  const holes = await open(page, 1, { clubs: CLUBS, startedAt: nineInTheMorning(), updatedAt: nineInTheMorning() });
  await shrink(page);
  const g = new Golfer(page, outing, course, holes, 'a big map');
  for (const [i, h] of holes.slice(0, 2).entries()) {
    const now = await g.playHole(h, async (n) => {
      await expect.soft(page.locator('.sign-club')).toBeVisible();
      expect.soft(await cutLines(page)).toEqual([]);
      expect.soft(await unseen(page, ['.hole-sign', '.sign-club', '.round-do .mark']), `hole ${h.number}, shot ${n}`).toEqual([]);
      await shot(page, `big-round-${h.number}-${n}`);
    });
    const next = course.pack.holes.find((x) => x.id === holes[i + 1]!.holeId)!;
    await g.leaveGreen(next.line[0]!);
    await g.checkScore(now);
    await g.scoreSheet.getByRole('button', { name: /^Save/ }).tap();
    await g.showing(holes[i + 1]!);
    await small(page);
  }
  expect(g.corrected).toEqual([]);
  const events = await eventsOf(page);
  for (const p of g.played) expect(events.filter((e) => e.kind === 'shot' && e.shot.hole === p.key)).toHaveLength(p.balls.length);
});

test('in a competition small says nothing that normal doesn’t', async ({ page, context, watch }) => {
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 25, from: 120 });
  await open(page, 1, { competition: true });
  await expect(page.locator('.sign-club')).toHaveText(/^\d+\sm$/);
  const words = async () => (await panel(page).innerText()).split(/\n/).map((w) => w.trim().replace(/\.$/, '')).filter((w) => w && !/^(More|Bigger map)$/.test(w));
  const all = await words();
  await shrink(page);
  await page.waitForTimeout(500);
  const less = await words();
  expect(less.length).toBeGreaterThan(5);
  expect(less.filter((w) => !all.includes(w))).toEqual([]);
  expect(less.join(' ')).not.toMatch(/plays|aim|swing|wood|iron|wedge|driver/i);
  expect(await unseen(page, ['.hole-sign', '.sign-club', '.sign-swing', '.to-do', '.round-do .mark'])).toEqual([]);
  await shot(page, `big-competition-${test.info().project.name}`);
});

test('measuring, the flag and the ball with the big map', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, holeOf(COURSE, 1).line[0]!, 5);
  await open(page, 1);
  await ready(page);
  await shrink(page);
  await page.waitForTimeout(500);
  const club = (await box(page.locator('.sign-club'))).y;
  await page.touchscreen.tap(190, 320);
  await expect(page.locator('.brief')).toHaveText(/^\d+\sm.*To there\. Then \d+\sm to the flag\.$/);
  await shot(page, `big-measure-${test.info().project.name}`);
  expect.soft(await unseen(page, ['.sign-club', '.sign-swing', '.round-strip .btn:nth-child(1)', '.round-strip .btn:nth-child(2)', '.round-strip .btn:nth-child(3)', '.round-do .mark'])).toEqual([]);
  expect.soft(await cutLines(page)).toEqual([]);
  await check(page, 'measuring');
  await button(page, 'My ball is here').tap();
  await expect(page.locator('.round-strip')).toContainText('put on the map by hand');
  await ready(page);
  expect((await box(page.locator('.sign-club'))).y, 'the club is where it was').toBeCloseTo(club, 0);
  await shot(page, `big-strip-${test.info().project.name}`);

  await button(page, 'Where the flag is').tap();
  await button(page, 'Put it on the map').tap();
  await expect(page.locator('.round-strip')).toContainText('Tap the green where the flag is');
  await page.waitForTimeout(500);
  await check(page, 'placing the flag');
  expect.soft(await cutLines(page)).toEqual([]);
  await shot(page, `big-placing-${test.info().project.name}`);
  const flag = await box(page.locator('.flag-pin'));
  await page.touchscreen.tap(flag.x + 20, flag.y + flag.height + 12);
  await button(page, 'Put it here').tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'pin', pin: { where: 'placed' } });
  await small(page);
  await mark(page).tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)!.kind).toBe('shot');
  await expect(page.locator('.round-strip')).toContainText('saved');
  await small(page);
  await stop();
});

test('with a keyboard', async ({ page, context, watch }) => {
  await page.setViewportSize(LOW);
  await forecast(context, watch, { kmh: 0 });
  await open(page, 1, { practice: true });
  await grab(page).focus();
  await page.keyboard.press('Enter');
  await small(page);
  await expect(grab(page)).toBeFocused();
  await page.keyboard.press('Space');
  await normal(page);
  await page.keyboard.press('Enter');
  await small(page);
  await expect(button(page, 'More')).toBeFocused();
});
