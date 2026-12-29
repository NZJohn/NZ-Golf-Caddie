/** The hole being played: distances, the club, marking shots, everything around them, and moving on. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { smartSays } from './made-up.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
const GPU = /GPU stall due to ReadPixels/;
const HOLE = holeOf(COURSE, 1);
/** A spot on the way from a tee to its green, and metres off to the right. */
function along(number: number, part: number, right = 0): LngLat {
  const h = holeOf(COURSE, number);
  const f = localFrame(h.line[0]!);
  const [x, y] = f.toXY(h.green.centre);
  const d = Math.hypot(x, y);
  return f.toLngLat([x * part + (y / d) * right, y * part - (x / d) * right]);
}
const big = (page: Page) => page.locator('.advice .sign-club');
const CLUB = /^(Driver|\d-(wood|hybrid|iron)|(Pitching|Gap|Sand) wedge)$/;
const middle = async (page: Page): Promise<number> => Number(/\d+/.exec(await page.locator('.reading dl > div', { hasText: /^Middle/ }).locator('dd').innerText())?.[0]);
const strip = (page: Page) => page.locator('.round-strip');
/** The big one. What it says changes, and where it is doesn't. */
const markButton = (page: Page) => page.locator('.round-do .mark');
const more = async (page: Page, what: string | RegExp) => {
  await button(page, 'Menu').tap();
  await page.getByRole('dialog').getByRole('button', { name: what }).tap();
};
async function openRound(page: Page): Promise<void> {
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}

test.beforeEach(({ watch }) => void watch.expected.push(GPU));

test('on the tee: how far, which club, then a shot marked, measured and taken back', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await smartSays(page, { does: 'real', smartMs: 1500 }); // or the plain club can be gone before it has settled
  let stop = await standAt(context, along(1, 0));
  await putRounds(page, [roundOf('now')]);
  await page.addInitScript(() => {
    (window as unknown as { shook: number }).shook = 0;
    navigator.vibrate = () => ((window as unknown as { shook: number }).shook++, true);
    // Every club that is up, in turn. The smart one can follow the plain one too soon for a test to look in between.
    const clubs: string[] = [];
    Object.assign(window, { clubs });
    new MutationObserver(() => {
      const now = document.querySelector('.advice .sign-club')?.textContent;
      if (now && clubs.at(-1) !== now) clubs.push(now);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await openRound(page);
  // Nothing tapped yet, and the club is there.
  // Out of reach, so it is the longest club.
  await expect.poll(() => page.evaluate(() => (window as unknown as { clubs: string[] }).clubs)).toContain('Driver');
  expect(Math.abs((await middle(page)) - HOLE.lineLengthM)).toBeLessThan(25);
  // Then the hazards are checked, which can change the club. The one on the board by then is the one that is saved.
  await expect(page.locator('.advice button.advice-chance')).toBeVisible({ timeout: 10_000 });
  await shot(page, `round-tee-${test.info().project.name}`);
  const club = (await big(page).innerText()).trim();
  await expect(markButton(page)).toContainText(club);

  await markButton(page).tap();
  await expect(strip(page)).toContainText('Shot 1 saved');
  expect(await page.evaluate(() => (window as unknown as { shook: number }).shook)).toBe(1);
  let events = await eventsOf(page);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ kind: 'shot', shot: { hole: HOLE.id, lie: 'tee', clubName: club, provisional: false, wind: { source: 'forecast' } } });
  await shot(page, `round-marked-${test.info().project.name}`);

  // Walk on. The figures follow.
  await stop();
  stop = await standAt(context, along(1, 0.55));
  await expect.poll(() => middle(page), { timeout: 20_000 }).toBeLessThan(HOLE.lineLengthM * 0.55);
  await expect(strip(page)).toContainText('from your last shot', { timeout: 20_000 });
  await shot(page, `round-walked-${test.info().project.name}`);
  await markButton(page).tap();
  await expect(strip(page)).toContainText(/Shot 2 saved.*The one before went \d+\sm/);

  // Changed after the event, then taken back, then put back.
  await strip(page).getByRole('button', { name: 'Change' }).tap();
  await settled(page);
  await shot(page, `round-change-${test.info().project.name}`);
  await page.getByRole('dialog').getByRole('button', { name: '6-iron' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Heavy rough' }).tap();
  await button(page, 'Done').tap();
  await expect(strip(page)).toContainText('6-iron, heavy rough');
  await button(page, 'Undo').or(page.getByRole('button', { name: /^Undo/ })).first().tap();
  await expect(strip(page)).not.toContainText('Shot 2 saved');
  // Faster than this, a tap on Undo counts as the last one bouncing.
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^Undo/ }).tap();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^Undo shot 2/ }).tap();
  await expect(markButton(page)).toContainText('2');
  await button(page, 'Put back').tap();
  await expect(markButton(page)).toContainText('3');
  events = await eventsOf(page);
  expect(events.map((e) => e.kind)).toEqual(['shot', 'shot', 'shotChange', 'shotChange', 'undo', 'undo', 'undo', 'undo']);
  await stop();
});

test('by hand with no GPS: the ball goes on the map', async ({ page, context, watch }) => {
  await forecast(context, watch, 'down');
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await expect(page.getByText('From the tee')).toBeVisible();
  await expect(big(page)).toHaveText(/\w/);
  await expect(strip(page)).toContainText('Turn on location');
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  // Nobody knows where it went, so it asks, and the big button is for showing it.
  await expect(page.locator('.to-do')).toHaveText('Hit it. Where did it go?');
  await expect(markButton(page)).toContainText('Put ball on map');
  await page.waitForTimeout(1300);
  await markButton(page).tap();
  await expect(strip(page)).toContainText('Tap the map where your ball is');
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2, map.y + 150);
  await shot(page, `round-by-hand-${test.info().project.name}`);
  await button(page, 'Put it here').tap();
  await expect(markButton(page)).toContainText('Mark shot 2');
  await page.waitForTimeout(600);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('3');
  const events = await eventsOf(page);
  expect(events).toHaveLength(2);
  expect(events[1]).toMatchObject({ kind: 'shot', shot: { accuracyM: null, hole: HOLE.id } });
  // The GPS is still a tap away.
  await context.grantPermissions(['geolocation']);
});

test('the flag, the target and any spot on the map', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0.5));
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await expect(big(page)).toHaveText(/\w/);
  await button(page, 'Where the flag is').tap();
  await settled(page);
  await shot(page, `round-flag-${test.info().project.name}`);
  await button(page, 'Back').last().tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'pin', pin: { where: 'back' } });
  await button(page, 'Where the flag is').tap();
  await button(page, 'Put it on the map').tap();
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2, map.y + 130);
  await button(page, 'Put it here').tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'pin', pin: { where: 'placed' } });

  await page.touchscreen.tap(map.x + map.width / 2 - 30, map.y + 160);
  await expect(page.getByText('On to the flag')).toBeVisible();
  await shot(page, `round-measure-${test.info().project.name}`);
  await button(page, 'Aim here').tap();
  await expect(page.getByText('On to the flag')).toBeHidden();
  const target = page.getByRole('img', { name: /^Where to aim/ });
  await expect(target).toBeVisible();
  // Set for this shot, and still there after the app is closed.
  await page.reload();
  await drawn(page);
  await expect(target).toBeVisible();
  await stop();
});

test('a lost ball: the clock survives a reload, then a provisional, penalties and the score', async ({ page, context, watch }) => {
  test.setTimeout(60_000); // seven sheets, and a wait before each tap that could be a bounce
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0));
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await expect(big(page)).toHaveText(/\w/);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  await more(page, /Hit a provisional/);
  await expect(markButton(page)).toContainText('Mark provisional');
  await page.waitForTimeout(1300);
  await markButton(page).tap();
  await expect(strip(page)).toContainText('Provisional saved');
  await more(page, /Look for a ball/);
  const clock = page.getByRole('timer');
  await expect(clock).toContainText(/2:5\d/);
  await page.reload();
  await drawn(page);
  await expect(clock).toContainText(/2:[45]\d/);
  await expect(strip(page)).toContainText('Is the first ball found?');
  await shot(page, `round-search-${test.info().project.name}`);
  await clock.getByRole('button', { name: 'Found' }).tap();
  await expect(clock).toBeHidden();
  // Found on the clock is the answer to the strip's question too. It wasn't theirs after all, so that is taken back.
  await expect(strip(page)).not.toContainText('Is the first ball found?');
  await page.getByRole('button', { name: 'Undo finding the first ball' }).tap();
  await strip(page).getByRole('button', { name: 'Lost' }).tap();
  await more(page, /Shots on this hole/);
  await settled(page);
  await expect(page.getByRole('dialog')).toContainText('Lost ball');
  await shot(page, `round-shots-${test.info().project.name}`);
  await button(page, 'Done').tap();
  await more(page, /Penalty or drop/);
  // One row comes up under the thumb where the last one was, and sooner than this it's the same tap bouncing.
  await page.waitForTimeout(600);
  await shot(page, `round-penalty-${test.info().project.name}`);
  await page.getByRole('dialog').getByRole('button', { name: /In the water/ }).tap();
  await expect.poll(async () => (await eventsOf(page)).map((e) => e.kind)).toEqual(['shot', 'shot', 'provisional', 'undo', 'provisional', 'penalty']);

  await button(page, 'Score').tap();
  await settled(page);
  await shot(page, `round-score-${test.info().project.name}`);
  // It has to be told how many putts, or the hole would go by with no score.
  await expect(button(page, 'Tap how many putts first')).toBeDisabled();
  await page.getByRole('group', { name: 'Putts for You' }).getByRole('button', { name: '2', exact: true }).tap();
  await button(page, 'Save, next hole').tap();
  await expect(page.locator('.map-screen')).toHaveAttribute('data-hole', holeOf(COURSE, 2).id);
  await stop();
});

test('holes by hand: any hole, one skipped, a pause, a note, and the end', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  const showing = (n: number) => expect(page.locator('.map-screen')).toHaveAttribute('data-hole', holeOf(COURSE, n).id);
  await showing(1);
  await page.getByRole('button', { name: /^Hole 1\. Choose/ }).tap();
  await settled(page);
  await shot(page, `round-holes-${test.info().project.name}`);
  await page.getByRole('button', { name: /^Skip hole 1/ }).tap();
  await showing(2);
  await page.getByRole('button', { name: /^Hole 2\. Choose/ }).tap();
  await page.getByRole('button', { name: 'Hole 18, no score' }).tap();
  await showing(18);
  await page.reload();
  await showing(18);

  await more(page, /^Note/);
  await page.getByRole('textbox', { name: 'Note for hole 18' }).fill('Aim at the clock');
  await button(page, 'Done').tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'note', text: 'Aim at the clock' });

  await button(page, 'Menu').tap();
  await settled(page);
  await shot(page, `round-more-${test.info().project.name}`);
  await page.getByRole('button', { name: /^Pause the round/ }).tap();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await shot(page, `round-paused-${test.info().project.name}`);
  await button(page, 'Carry on').tap();
  await expect(page.getByText('Paused', { exact: true })).toBeHidden();

  await button(page, 'Score').tap();
  await page.getByRole('group', { name: /^Score for/ }).getByRole('button', { name: /^4/ }).tap();
  await button(page, 'Save').tap();
  await expect(page.getByRole('dialog')).toContainText('16 holes have no score');
  await button(page, 'Finish the round').tap();
  await expect(page).toHaveURL(/#play\/now\/summary$/);
  expect((await eventsOf(page)).at(-1)!.kind).toBe('finish');
});

test('the screen stays on, and it says so when it can’t', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putRounds(page, [roundOf('now')]);
  await page.addInitScript(() => {
    const w = window as unknown as { locks: number; lock: (EventTarget & { released: boolean }) | null };
    w.locks = 0;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          w.locks++;
          const lock = Object.assign(new EventTarget(), { released: false, release: async () => void (lock.released = true) });
          return (w.lock = lock);
        },
      },
    });
  });
  await openRound(page);
  const asked = () => page.evaluate(() => (window as unknown as { locks: number }).locks);
  await expect.poll(asked).toBeGreaterThan(1); // one to see whether it can, and one to keep
  const before = await asked();
  // The phone lets go when the app is out of sight. Coming back asks again.
  await page.evaluate(() => {
    (window as unknown as { lock: { released: boolean } }).lock.released = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(asked).toBe(before + 1);

  await page.addInitScript(() => Object.defineProperty(navigator, 'wakeLock', { value: { request: () => Promise.reject(new Error('no')) } }));
  await page.reload();
  await drawn(page);
  await button(page, 'Menu').tap();
  await expect(page.getByText('The screen may turn off')).toBeVisible();
});

test.describe('fits every screen', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'an ordinary Android phone'] as const]) {
    test(`${width}x${height}, ${what}`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel', 'The size is set here');
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 24, from: 30 });
      const stop = await standAt(context, along(1, 0.45, 8));
      for (const theme of ['light', 'dark', 'outdoor'] as const) {
        await putRounds(page, [roundOf('now')], [], { settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', theme }] });
        await openRound(page);
        await expect(big(page)).toHaveText(/\w/);
        await expect(markButton(page)).toContainText('light rough', { timeout: 10_000 }); // the lie it will save, even where the rest has to scroll
        if (theme === 'light' || width === 390) await shot(page, `fit-${width}-${theme}`);
        await check(page, `${theme}: playing`);
        await markButton(page).tap();
        await expect(strip(page)).toContainText('saved');
        await check(page, `${theme}: just marked`);
        if (theme === 'dark') {
          await page.waitForTimeout(2500); // a second shot from the same spot sooner than this counts as the same tap
          continue;
        }
        for (const [name, open] of [['shots', () => more(page, /Shots on this hole/)], ['change', () => more(page, /Shots on this hole/).then(() => page.locator('dialog[open] .row').first().tap())], ['more', () => button(page, 'Menu').tap()], ['holes', () => page.getByRole('button', { name: /Choose another hole/ }).tap()], ['flag', () => button(page, 'Where the flag is').tap()]] as const) {
          await open();
          await settled(page);
          await check(page, `${theme}: ${name}`);
          await page.keyboard.press('Escape');
        }
      }
      await stop();
    });
  }
});

test('a hole that isn’t on the map, and a course that has gone from the phone, can still be scored', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0.3));
  const round = roundOf('now');
  round.holes[0] = { key: 'card:1', holeId: 'card:1', lap: 1, number: 1 };
  await putRounds(page, [round]);
  await openRound(page);
  await expect(strip(page)).toContainText('Hole 1 isn’t on the map');
  await shot(page, `round-unmapped-${test.info().project.name}`);
  await markButton(page).tap();
  await expect.poll(async () => (await eventsOf(page)).length).toBe(1);
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const open = indexedDB.open('golf-caddie');
        open.onsuccess = () => {
          const t = open.result.transaction('packs', 'readwrite');
          t.objectStore('packs').clear();
          t.oncomplete = () => (open.result.close(), ok());
        };
      }),
  );
  await page.reload();
  await expect(strip(page)).toContainText('isn’t on this phone any more');
  await shot(page, `round-no-course-${test.info().project.name}`);
  await button(page, 'Score').tap();
  await page.getByRole('group', { name: /^Score for/ }).getByRole('button', { name: /^5/ }).tap();
  await button(page, 'Save, next hole').tap();
  await expect(page.locator('.map-screen')).toHaveAttribute('data-hole', holeOf(COURSE, 2).id);
  await stop();
});

test('straight out of the pocket: a tap before the GPS has caught up is marked where the player is now', async ({ page, context, watch }) => {
  await forecast(context, watch);
  let stop = await standAt(context, along(1, 0));
  await putRounds(page, [roundOf('now')]);
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    (window as unknown as { pocket: (h: boolean) => void }).pocket = (h) => {
      hidden = h;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await openRound(page);
  await expect(markButton(page)).toContainText('Mark shot');
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  const pocket = (h: boolean) => page.evaluate((x) => (window as unknown as { pocket: (h: boolean) => void }).pocket(x), h);
  await pocket(true);
  await stop();
  await page.waitForTimeout(11_000);
  await pocket(false);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('Finding you…');
  stop = await standAt(context, along(1, 0.5));
  await expect(markButton(page)).toContainText('3', { timeout: 15_000 });
  const second = (await eventsOf(page))[1]!;
  expect(second.kind === 'shot' && Math.hypot((second.shot.from[0] - along(1, 0.5)[0]) * 79_000, (second.shot.from[1] - along(1, 0.5)[1]) * 111_200)).toBeLessThan(12);
  await stop();
});

test('the way to the tee, and distances that outlive the map', async ({ page, context, watch }) => {
  await forecast(context, watch);
  // On the 1st green, with the 2nd to play next.
  const stop = await standAt(context, HOLE.green.centre);
  await putRounds(page, [roundOf('now')], [{ id: 'g', roundId: 'now', n: 1, at: Date.now(), kind: 'goto', hole: holeOf(COURSE, 2).id, why: 'player' }]);
  await openRound(page);
  await expect(strip(page)).toContainText(/Walk to the tee: \d+\sm/, { timeout: 15_000 });
  await expect(page.getByText('From the tee')).toBeVisible();
  await shot(page, `round-to-tee-${test.info().project.name}`);

  watch.expected.push(/RoundMap/, /ERR_FAILED/, /dynamically imported module/);
  await page.route(/RoundMap-.*\.js/, (r) => r.abort());
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const c of await caches.keys()) await caches.delete(c);
  });
  await page.reload();
  await expect(page.getByText('The map stopped working.')).toBeVisible();
  await expect(big(page)).toHaveText(/\w/);
  await shot(page, `round-no-map-${test.info().project.name}`);
  await markButton(page).tap();
  await expect(markButton(page)).toContainText('2');
  await page.unroute(/RoundMap-.*\.js/);
  await button(page, 'Try the map again').tap();
  await expect(page.locator('.map[data-ready]')).toBeVisible({ timeout: 15_000 });
  await expect(markButton(page)).toContainText('2');
  await stop();
});

test('opening and closing a folding phone loses nothing', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'The size is set here');
  await forecast(context, watch);
  await page.setViewportSize({ width: 466, height: 678 });
  const stop = await standAt(context, along(1, 0.5));
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await more(page, /^Note/);
  const box = page.getByRole('textbox', { name: 'Note for hole 1' });
  await box.fill('Two bunkers you can’t see');
  await page.setViewportSize({ width: 951, height: 620 });
  await expect(box).toHaveValue('Two bunkers you can’t see');
  await button(page, 'Done').tap();
  await more(page, /Put my ball on the map/);
  await expect(strip(page)).toContainText('Tap the map where your ball is');
  await page.setViewportSize({ width: 466, height: 678 });
  await expect(strip(page)).toContainText('Tap the map where your ball is');
  await button(page, 'Put it here').tap();
  await expect(page.getByText('From your ball on the map')).toBeVisible();
  await page.setViewportSize({ width: 951, height: 620 });
  await expect(page.getByText('From your ball on the map')).toBeVisible();
  await stop();
});

test('putting the record right: a forgotten shot goes in its place, and one can be moved or deleted', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const hit = (id: string, n: number, part: number, lie: string) => ({
    id: `e${n}`, roundId: 'now', n, at: Date.now() - 60_000 + n, kind: 'shot' as const,
    shot: { id, hole: HOLE.id, from: along(1, part), accuracyM: 5, lie: lie as 'tee', clubId: 'driver', clubName: 'Driver', size: 'full' as const, target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 + n },
  });
  await putRounds(page, [roundOf('now')], [hit('a', 1, 0, 'tee'), hit('b', 2, 0.8, 'fairway')]);
  await openRound(page);
  await expect(markButton(page)).toContainText('3');
  await more(page, /Shots on this hole/);
  await expect(page.getByRole('dialog')).toContainText(/Driver, tee.*\d{3} m/s);
  await button(page, 'Add a shot I forgot').tap();
  await expect(strip(page)).toContainText('the shot you forgot');
  // All of the hole is there to choose from, tee at the bottom.
  await page.waitForTimeout(900);
  const map = (await page.locator('.map-gl').boundingBox())!;
  const board = (await page.locator('.hole-panel').boundingBox())!;
  const middleY = 60 + (board.y - 60) * 0.55;
  await page.touchscreen.tap(map.x + map.width / 2, middleY);
  await button(page, 'Put it here').tap();
  await page.getByRole('dialog').getByRole('button', { name: '5-iron' }).tap();
  await button(page, 'Done').tap();
  await expect(markButton(page)).toContainText('4');
  await more(page, /Shots on this hole/);
  const rows = page.locator('dialog[open] .group').first().locator('.row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('5-iron');
  await expect(rows.nth(1)).toContainText(/\d+\sm/);
  await rows.nth(1).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Move it on the map' }).tap();
  await page.waitForTimeout(900);
  await page.touchscreen.tap(map.x + map.width / 2 + 20, middleY + 20);
  await button(page, 'Put it here').tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)!.kind).toBe('shotChange');
  await more(page, /Shots on this hole/);
  await rows.nth(2).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete this shot' }).tap();
  await expect(markButton(page)).toContainText('3');
  await page.getByRole('button', { name: /^Undo deleting a shot/ }).tap();
  await expect(markButton(page)).toContainText('4');
});

test('opened again in the middle of a hole on a slow phone, the club is there in seconds', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, along(1, 0.5));
  await putRounds(page, [roundOf('now')]);
  await openRound(page);
  await expect(big(page)).toHaveText(CLUB);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const from = Date.now();
  await page.reload();
  await expect(page.getByText('Middle')).toBeVisible({ timeout: 15_000 });
  const figures = Date.now() - from;
  await expect(big(page)).toHaveText(CLUB, { timeout: 15_000 });
  const club = Date.now() - from;
  await page.locator('.map[data-ready]').waitFor({ timeout: 20_000 });
  console.log(`At a quarter of the speed: distances after ${figures} ms, the club after ${club} ms, the map after ${Date.now() - from} ms`);
  expect(club).toBeLessThan(8000);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await stop();
});
