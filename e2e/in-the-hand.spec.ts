/** The round screen as a golfer meets it: the phone just out of a pocket, one hand, a glove, and shots that nobody marked. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { forecast } from './forecast.ts';
import { button, expect, onLie, settled, test } from './golfer.ts';
import { nineInTheMorning } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
const HOLE = holeOf(COURSE, 1);
function along(number: number, part: number, right = 0): LngLat {
  const h = holeOf(COURSE, number);
  const f = localFrame(h.line[0]!);
  const [x, y] = f.toXY(h.green.centre);
  const d = Math.hypot(x, y);
  return f.toLngLat([x * part + (y / d) * right, y * part - (x / d) * right]);
}
const big = (page: Page) => page.locator('.advice .sign-club');
const strip = (page: Page) => page.locator('.round-strip');
const markButton = (page: Page) => page.locator('.round-do .mark');
const SHORTER = /^(\d-(hybrid|iron)|(Pitching|Gap|Sand) wedge)$/;
const teeShot = () => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot' as const,
  shot: { id: 's1', hole: HOLE.id, from: along(1, 0), accuracyM: 5, lie: 'tee' as const, clubId: 'driver', clubName: 'Driver', size: 'full' as const, target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
async function openRound(page: Page): Promise<void> {
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const more = async (page: Page, what: RegExp) => {
  await button(page, 'Menu').tap();
  await page.getByRole('dialog').getByRole('button', { name: what }).tap();
};
/** Which of these can be read in full with nothing tapped or scrolled. */
const readable = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('.hole-scroll')!.getBoundingClientRect();
    const all = (what: string) => {
      const r = document.querySelector(what)?.getBoundingClientRect();
      return !!r && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    };
    const first = () => {
      const r = [...document.querySelector('.sign-plays b')!.getClientRects()][0]!;
      return r.bottom <= box.bottom + 0.5;
    };
    return { club: all('.advice .sign-club'), aim: all('.sign-swing'), distance: first(), why: all('.sign-plays'), lies: all('.lie-now') };
  });
/** A glove, or a thumb that shakes: the same spot twice, as fast as that happens. */
async function bounce(page: Page, name: string, apart: number): Promise<void> {
  await settled(page);
  const b = (await button(page, name).boundingBox())!;
  await twice(page, b.x + b.width / 2, b.y + b.height / 2, apart);
}
/** The second tap doesn't wait for the page to be done with the first, and neither does a thumb. */
async function twice(page: Page, x: number, y: number, apart: number): Promise<void> {
  const first = page.touchscreen.tap(x, y);
  await page.waitForTimeout(apart);
  await Promise.all([first, page.touchscreen.tap(x, y)]);
}

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test.describe('the club, how far and why, with nothing tapped', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'an ordinary Android phone']] as const) {
    test(`${width}x${height}, ${what}`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel', 'The size is set here');
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 24, from: 30 });
      const stop = await standAt(context, along(1, 0.55, 8));
      await putRounds(page, [roundOf('now')], [teeShot()], { settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', theme: width % 4 ? 'outdoor' : 'light' }] });
      await openRound(page);
      await expect(big(page)).toHaveText(SHORTER);
      await expect(strip(page)).toContainText('from your last shot');
      await page.waitForTimeout(300);
      await shot(page, `hand-${width}x${height}`);
      const now = await readable(page);
      const aside = width > height && height < 500;
      expect.soft(now, 'standing at the ball').toEqual({ club: true, aim: true, distance: true, why: true, lies: aside ? now.lies : true });
      // Something to read about takes room, but never the club.
      await markButton(page).tap();
      await expect(strip(page)).toContainText('saved');
      await shot(page, `hand-saved-${width}x${height}`);
      expect.soft(await readable(page), 'with a message up').toMatchObject({ club: true, aim: true, distance: true });
      await stop();
    });
  }
});

test('a provisional off the tee is hit off the tee', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0));
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  // Whichever long club the caddie likes on this tee, once it has looked at the hazards. Off grass it would be a shorter one.
  await expect(page.locator('button.advice-chance')).toBeVisible();
  await expect(big(page)).toHaveText(/^(Driver|3-wood)$/);
  const club = (await big(page).innerText()).trim();
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  await more(page, /Hit a provisional/);
  await page.waitForTimeout(1300);
  await expect(page.locator('button.advice-chance')).toBeVisible();
  await expect(big(page)).toHaveText(club);
  await markButton(page).tap();
  await expect(strip(page)).toContainText(`Provisional saved: ${club}, tee`);
  expect((await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { lie: 'tee', provisional: true } });
  await stop();
});

test('what was set for a shot nobody marked doesn’t follow the player to the next one', async ({ page, context, watch }) => {
  await forecast(context, watch);
  let stop = await standAt(context, along(1, 0.35));
  await putRounds(page, [roundOf('now')], [teeShot()]);
  await openRound(page);
  await expect(big(page)).toHaveText(/\w/);
  await onLie(page, 'Heavy rough');
  await expect(page.locator('.advice')).toContainText('from heavy rough');
  await button(page, 'Club, wind: change this shot, or see the working').tap();
  await button(page, 'Sand wedge').tap();
  await button(page, 'Done').tap();
  await expect(markButton(page)).toContainText('Sand wedge, heavy rough');
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2, map.y + 160);
  await button(page, 'Aim here').tap();
  await expect(page.getByRole('img', { name: /^Where to aim/ })).toBeVisible();
  // They hit it, forget to mark it, and walk on.
  await stop();
  stop = await standAt(context, along(1, 0.75));
  await expect(strip(page)).toContainText('from your last shot', { timeout: 20_000 });
  await shot(page, `hand-forgot-${test.info().project.name}`);
  await expect(page.locator('.advice')).not.toContainText('heavy rough', { timeout: 15_000 });
  await expect(markButton(page)).not.toContainText('Sand wedge, heavy');
  await expect(page.getByRole('img', { name: /^Aiming at the flag/ })).toBeAttached();
  await stop();
});

test('out of a pocket and marked at once, the club kept is the one for there', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await forecast(context, watch);
  const outing = await Outing.begin(page, along(1, 0), nineInTheMorning(), { accuracyM: 4, seed: 3 });
  const round = roundOf('now', { startedAt: nineInTheMorning() - 600_000, updatedAt: nineInTheMorning() - 600_000 });
  await putRounds(page, [round]);
  await openRound(page);
  await outing.stand(10);
  // The plain club is one of these, and the smart one the other.
  await expect(big(page)).toHaveText(/^(Driver|3-wood)$/);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  // Four minutes in a pocket, on the way to the ball. The screen is watched from the moment the phone comes out.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    setInterval(() => {
      const club = document.querySelector('.advice .sign-club')?.textContent;
      if (!document.hidden && club && seen.at(-1) !== club) seen.push(club);
    }, 20);
  });
  await page.evaluate((at) => window.outing.hide(true, 0, at), outing.at);
  await page.waitForTimeout(200);
  await page.evaluate(() => ((window as unknown as { seen: string[] }).seen.length = 0));
  await page.evaluate((at) => window.outing.hide(false, 240, at), along(1, 0.6));
  await page.waitForTimeout(60);
  await shot(page, `hand-pocket-${test.info().project.name}`);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('3', { timeout: 15_000 });
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  console.log('Seen on the way out of the pocket:', seen.join(' > '));
  const e = (await eventsOf(page)).at(-1)!;
  console.log('Kept:', JSON.stringify(e.kind === 'shot' && [e.shot.clubName, e.shot.lie, e.shot.advised]));
  expect(e.kind === 'shot' && e.shot.clubName).toMatch(SHORTER);
  expect(seen.filter((c) => /Driver|wood/.test(c)), 'clubs for where the last shot was').toEqual([]);
});

for (const apart of [120, 260, 420]) {
  test(`a thumb that taps twice, ${apart} ms apart, marks nothing and moves on once`, async ({ page, context, watch }) => {
    await forecast(context, watch);
    const stop = await standAt(context, HOLE.green.centre);
    await putRounds(page, [roundOf('now')], [teeShot()]);
    await openRound(page);
    await page.evaluate(() => {
      const taps: number[] = [];
      Object.assign(window, { taps });
      window.addEventListener('click', (e) => void taps.push(Math.round(e.timeStamp)), true);
    });
    const shots = async () => (await eventsOf(page)).filter((e) => e.kind === 'shot').length;
    await bounce(page, 'Menu', apart);
    await page.waitForTimeout(700);
    await expect(page.getByRole('dialog', { name: 'Hole 1' })).toBeVisible();
    await expect(page.getByRole('timer')).toHaveCount(0);
    await button(page, 'Done').tap();
    // Opening the score saves nothing, though the big button comes up right under the thumb.
    await bounce(page, 'Score', apart);
    await page.waitForTimeout(700);
    expect.soft((await eventsOf(page)).length, 'after opening the score').toBe(1);
    await expect(page.locator('.scores')).toBeVisible();
    await page.getByRole('group', { name: /^Score for/ }).getByRole('button', { name: /^5/ }).tap();
    await bounce(page, 'Save, next hole', apart);
    await page.waitForTimeout(700);
    expect.soft(await shots(), 'after the score').toBe(1);
    await expect(page.locator('.map-screen')).toHaveAttribute('data-hole', holeOf(COURSE, 2).id);
    await more(page, /^Pause the round/);
    await bounce(page, 'Carry on', apart);
    await page.waitForTimeout(700);
    expect.soft(await shots(), 'after a break').toBe(1);
    await more(page, /^Put my ball on the map/);
    await bounce(page, 'Put it here', apart);
    await page.waitForTimeout(700);
    expect.soft(await shots(), 'after putting the ball on the map').toBe(1);
    await page.waitForTimeout(1000);
    const taps = await page.evaluate(() => (window as unknown as { taps: number[] }).taps);
    console.log(`Taps meant to be ${apart} ms apart came after`, taps.slice(1).map((t, i) => t - taps[i]!).join(' '));
    await markButton(page).tap();
    await expect.poll(shots).toBe(2);
    if (apart > 300) return stop(); // people do tap Undo this fast, when they want two things back
    // One tap on Undo, one thing taken back.
    const before = (await eventsOf(page)).length;
    const undo = (await page.getByRole('button', { name: /^Undo/ }).boundingBox())!;
    await page.waitForTimeout(1000);
    await twice(page, undo.x + 20, undo.y + 20, apart);
    await page.waitForTimeout(700);
    expect.soft((await eventsOf(page)).length - before, 'taken back').toBe(1);
    await shot(page, `hand-undo-${apart}-${test.info().project.name}`);
    await stop();
  });
}

test('a spot tapped on the map gives the club back once the phone has been put away', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const outing = await Outing.begin(page, along(1, 0.3), Date.now(), { accuracyM: 4 });
  await putRounds(page, [roundOf('now')], [teeShot()]);
  await openRound(page);
  await expect(big(page)).toHaveText(/\w/);
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2 - 20, map.y + 150);
  await expect(page.getByText('On to the flag')).toBeVisible();
  // A glance away changes nothing.
  await outing.away(3);
  await expect(page.getByText('On to the flag')).toBeVisible();
  await outing.away(90, along(1, 0.6));
  await expect(page.getByText('On to the flag')).toBeHidden();
  await expect(big(page)).toHaveText(SHORTER);
});

test('found on the clock is found, and the words are to the player', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0));
  const ben = { id: 'ben', name: 'Ben', me: false, gender: 'men' as const, cardId: 'white', handicapIndex: 9, courseHandicap: 9 };
  await putRounds(page, [roundOf('now', { players: [...roundOf('now').players, ben] })]);
  await openRound(page);
  await expect(big(page)).toHaveText(/\w/);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  await more(page, /Hit a provisional/);
  await page.waitForTimeout(1300);
  await markButton(page).tap();
  await expect(strip(page)).toContainText('Provisional saved');
  await more(page, /Look for a ball/);
  await page.getByRole('timer').getByRole('button', { name: 'Found' }).tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'provisional', use: 'leave' });
  await expect(strip(page)).not.toContainText('Is the first ball found?');

  await button(page, 'Score').tap();
  await page.getByRole('group', { name: 'Score for You' }).getByRole('button', { name: /^5/ }).tap();
  await button(page, 'Save, next hole').tap();
  await expect(page.locator('.toast')).toContainText('No score yet for Ben on hole 1.');
  await more(page, /^Finish the round/);
  await expect(page.getByRole('dialog')).toContainText('17 holes have no score for you.');
  await stop();
});

test('with no GPS, a double tap on Mark shot doesn’t also say where the ball is', async ({ page, context, watch }) => {
  await forecast(context, watch, 'down');
  await putRounds(page, [roundOf('now')], [teeShot()]);
  await openRound(page);
  await expect(strip(page)).toContainText('Where did it go?');
  const b = (await markButton(page).boundingBox())!;
  await twice(page, b.x + b.width / 2, b.y + b.height / 2, 260);
  await expect(strip(page)).toContainText('Tap the map where your ball is');
  expect((await eventsOf(page)).length).toBe(1);
});

test('with location refused, it says how to allow it', async ({ page, context, watch }) => {
  await forecast(context, watch, 'down');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: (_: unknown, no: (e: object) => void) => (setTimeout(() => no({ code: 1, PERMISSION_DENIED: 1 }), 50), 1), clearWatch: () => undefined } });
    navigator.permissions.query = () => Promise.resolve(Object.assign(new EventTarget(), { state: 'denied' }) as unknown as PermissionStatus);
  });
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await expect(strip(page)).toContainText('Location is off for this app');
  await shot(page, `hand-refused-${test.info().project.name}`);
  await strip(page).getByRole('button').tap();
  await settled(page);
  await shot(page, `hand-refused-why-${test.info().project.name}`);
  await expect(page.getByRole('dialog', { name: 'Location is off' }).getByText(/Location is turned off for this (app|page)\. (On your iPhone, open|Hold your finger|Tap the icon)/)).toBeVisible();
  // And the round goes on without it.
  await page.keyboard.press('Escape');
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
});

test('the clock for a lost ball doesn’t follow them to the next hole', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0.5));
  await putRounds(page, [roundOf('now')], [teeShot()]);
  await openRound(page);
  await more(page, /Look for a ball/);
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('button', { name: /^Hole 1\. Choose/ }).tap();
  await page.getByRole('button', { name: 'Hole 2, no score' }).tap();
  await expect(page.locator('.map-screen')).toHaveAttribute('data-hole', holeOf(COURSE, 2).id);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await stop();
});

test('everything on the strip fits beside the thumb on a small phone', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'The size is set here');
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0.55));
  for (const [width, height] of [[320, 568], [640, 360]] as const) {
    await page.setViewportSize({ width, height });
    await putRounds(page, [roundOf('now')], [teeShot()]);
    await openRound(page);
    await expect(big(page)).toHaveText(/\w/);
    const map = (await page.locator('.map-area').boundingBox())!;
    await page.touchscreen.tap(map.x + 150, map.y + 100);
    await expect(button(page, 'Clear')).toBeVisible();
    await check(page, `${width}x${height}, a spot on the map`);
    await button(page, 'Clear').tap();
  }
  await stop();
});
