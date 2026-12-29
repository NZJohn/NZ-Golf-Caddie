/** What someone new to the app sees: the first few screens, once, and help after that. `update.spec.ts` checks that nobody else does. */
import type { Page } from '@playwright/test';
import { startWithBag } from './course-steps.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, fillSetup, firstScreen, heading, KNOWN, loadBackup, openSettings, openTab, pastFirst, saveBackup, settled, setUp, test, turn, USUAL } from './golfer.ts';
import { putCourse } from './on-course.ts';
import { COURSE, courseBag, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const NO_PHOTO = [/404.*\/photos\//, /Failed to load resource.*404/];
const link = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('link', { name });
const next = (page: Page) => page.getByRole('link', { name: 'Skip', exact: true });
const picture = async (page: Page, name: string) => {
  await settled(page);
  await shot(page, `${name}-${test.info().project.name}`);
};
const iphone = () => test.info().project.name.startsWith('iphone');
async function openAgain(page: Page, at = ''): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`./${at}`);
}
const kept = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('golf-caddie-welcome') ?? 'null') as { over: boolean; hints: Record<string, string> } | null);

test('someone new: what it does, the bag, their course, and off to a practice round', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await page.goto('./');
  await expect(firstScreen(page)).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: /^(Picks|Needs|Keeps)/ })).toHaveCount(3);
  // An iPhone keeps the app on its Home Screen apart from Safari, so there that comes first.
  await expect(page.getByText('Add this to your Home Screen first')).toHaveCount(iphone() ? 1 : 0);
  await picture(page, 'welcome-first');
  await fillSetup1(page);

  await expect(heading(page, 'Where do you play most?')).toBeVisible();
  await expect(page.getByText('Your phone will ask if this app may use your location')).toBeVisible();
  await picture(page, 'welcome-course');
  await page.getByRole('searchbox').fill('wanaka');
  await link(page, /^Wanaka Golf Club/).tap();
  await expect(heading(page, 'You’re ready')).toBeVisible();
  await expect(page.getByText('On your phone, and one of your favourites')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`${USUAL.length - 1 - Object.keys(KNOWN).length} distances we guessed`)).toBeVisible();
  await expect(page.getByText('Put it on your home screen')).toHaveCount(iphone() ? 0 : 1);
  await picture(page, 'welcome-ready');
  await button(page, 'Try a practice round From your chair, nothing counts').tap();
  await expect(heading(page, 'Wanaka Golf Club')).toBeVisible();
  await button(page, 'Start practising').tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);

  // None of it comes up again, whatever they do.
  await openAgain(page);
  await expect(page.getByRole('navigation')).toBeVisible();
  await expect(firstScreen(page)).toHaveCount(0);
  for (const at of ['#welcome', '#welcome/course', '#welcome/ready']) {
    await openAgain(page, at);
    await expect(page).toHaveURL(/#play$/);
  }
  await page.goto('./#courses');
  await expect(page.getByRole('heading', { name: 'Favourites' })).toBeVisible();
});
/** Only as far as Done. */
async function fillSetup1(page: Page): Promise<void> {
  await pastFirst(page);
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(KNOWN)) await page.getByRole('textbox', { name: `${club} carry` }).fill(String(metres));
  await button(page, 'Done').tap();
}

test('every step can be skipped, and the app still works without a bag', async ({ page }) => {
  await page.goto('./');
  await pastFirst(page);
  await next(page).tap();
  await expect(heading(page, 'Where do you play most?')).toBeVisible();
  await next(page).tap();
  await expect(heading(page, 'You’re ready')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Set up my bag/ })).toBeVisible();
  // Back goes back, while they are still on their way.
  await button(page, 'Course').tap();
  await expect(heading(page, 'Where do you play most?')).toBeVisible();
  await next(page).tap();
  await button(page, 'Done').tap();
  await expect(heading(page, 'Play')).toBeVisible();

  await openAgain(page);
  // The Shot tab can't do without clubs, so it asks for those, and for nothing else.
  await expect(heading(page, 'What’s in your bag?')).toBeVisible();
  await expect(page.getByText('Add this to your Home Screen first')).toHaveCount(0);
  await page.goto('./#settings');
  await expect(heading(page, 'Settings')).toBeVisible();
  await expect(link(page, /^Player and bag/)).toContainText('None yet');
  await page.goto('./#settings/caddie');
  await expect(heading(page, 'Caddie')).toBeVisible();
  await page.goto('./#settings/help');
  await expect(heading(page, 'Help')).toBeVisible();
  await page.goto('./#shot');
  await fillSetup(page, KNOWN);
});

test('someone who looks at the courses first is not asked for one again', async ({ page, watch }) => {
  watch.expected.push(...NO_PHOTO);
  await page.goto('./');
  await link(page, 'Look at the courses first').tap();
  await page.getByRole('searchbox').fill('wanaka');
  await link(page, /^Wanaka Golf Club/).tap();
  await page.getByRole('button', { name: /^Download/ }).tap();
  await expect(page.getByRole('main').last().getByRole('link', { name: 'Map', exact: true })).toBeVisible({ timeout: 15_000 });
  await openTab(page, 'Shot').catch(() => undefined);
  await fillSetup1(page);
  await expect(heading(page, 'You’re ready')).toBeVisible();
  await expect(page.getByText('Wanaka Golf Club', { exact: true })).toBeVisible();
});

test('a backup skips the rest: that is someone who knows the app', async ({ page }) => {
  await setUp(page);
  const { path } = await saveBackup(page);
  for (const from of ['the first screen', 'the clubs']) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Storage.clearDataForOrigin', { origin: new URL(page.url()).origin, storageTypes: 'all' });
    await openAgain(page);
    await expect(firstScreen(page)).toBeVisible();
    if (from === 'the clubs') await pastFirst(page);
    await loadBackup(page, path);
    await expect(page.getByRole('navigation')).toBeVisible();
    expect(await kept(page), from).toBeNull();
    await openAgain(page);
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Shot' })).toHaveAttribute('aria-current', 'page');
  }
});

for (const [what, table, record] of [
  ['a favourite course', 'myCourses', { id: 'wanaka-golf-club', favourite: true, openedAt: 1, updatedAt: 1 }],
  ['an old round', 'rounds', roundOf('old', { bagId: null, finishedAt: Date.now() - 1000 })],
] as const) {
  test(`someone with ${what} on the phone but no bag is asked for their clubs and nothing more`, async ({ page }) => {
    await page.goto('./');
    await expect(firstScreen(page)).toBeVisible();
    await page.evaluate(
      ([to, row]) =>
        new Promise<void>((done) => {
          const open = indexedDB.open('golf-caddie');
          open.onsuccess = () => {
            const t = open.result.transaction(to, 'readwrite');
            t.objectStore(to).put(row);
            t.oncomplete = () => (open.result.close(), done());
          };
        }),
      [table, record] as [string, object],
    );
    await openAgain(page, '#shot');
    await expect(heading(page, 'What’s in your bag?')).toBeVisible();
    await expect(next(page)).toHaveCount(0);
    await button(page, 'Next').tap();
    for (const [club, metres] of Object.entries(KNOWN)) await page.getByRole('textbox', { name: `${club} carry` }).fill(String(metres));
    await button(page, 'Done').tap();
    await expect(heading(page, 'My bag')).toBeVisible();
    expect(await kept(page)).toBeNull();
  });
}

test('someone who had to start clean is not new, and is shown the way back to what they had', async ({ page }) => {
  await page.goto('./');
  await expect(firstScreen(page)).toBeVisible();
  await page.evaluate(() => localStorage.setItem('golf-caddie-aside', JSON.stringify([{ name: 'golf-caddie-old', at: Date.now(), words: {} }])));
  await openAgain(page);
  await expect(heading(page, 'What’s in your bag?')).toBeVisible();
  await expect(firstScreen(page)).toHaveCount(0);
  await link(page, 'Bring back what you put aside').tap();
  await expect(heading(page, 'Backup')).toBeVisible();
  await expect(button(page, 'Bring it back')).toBeVisible();
  expect(await kept(page)).toBeNull();
});

test('opened from an iPhone’s Home Screen, it goes straight to the clubs', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('./');
  if (iphone()) await expect(heading(page, 'What’s in your bag?')).toBeVisible();
  else await expect(firstScreen(page)).toBeVisible();
  await expect(page.getByText('to your Home Screen')).toHaveCount(0);
});

test('Android’s own Install button is used where there is one', async ({ page }) => {
  test.skip(iphone(), 'iPhones have none');
  await page.goto('./');
  await fillSetup1(page);
  await next(page).tap();
  await expect(page.getByText('at the top or bottom right')).toBeVisible();
  await page.evaluate(() => {
    const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => void document.body.setAttribute('data-asked', 'yes') });
    window.dispatchEvent(e);
  });
  await button(page, 'Install').tap();
  await expect(page.locator('body[data-asked="yes"]')).toHaveCount(1);
});

test.describe('opened inside Messenger', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/500.0]' });
  test('it says to use Safari, and copies the address', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./');
    await expect(page.getByText(/Open Safari and go to localhost/)).toBeVisible();
    await button(page, 'Copy the address').tap();
    await expect(page.getByText('Copied. Now paste it there.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url().split('#')[0]);
    await picture(page, 'welcome-messenger');
  });
});

// ---- Help ----

test('help is found by a word or two, and opens at an answer', async ({ page }) => {
  await startWithBag(page, 'settings');
  await link(page, 'Help').tap();
  await expect(heading(page, 'Help')).toBeVisible();
  const box = page.getByRole('searchbox', { name: 'Search help' });
  const questions = page.getByRole('main').last().locator('summary');
  expect(await questions.count()).toBeGreaterThan(20);
  await picture(page, 'help');
  for (const [words, first] of [['mark', 'How do I mark a shot?'], ['move flag', 'How do I move the flag?'], ['compet', 'What is competition mode?'], ['no signal', 'Does it work with no signal?'], ['gps poor', 'The GPS is poor, or in the wrong place'], ['backups', 'How do I keep my rounds safe?'], ['estim', 'What is an estimate?'], ['privacy', 'What leaves my phone?']] as const) {
    await box.fill(words);
    await expect(questions.first(), words).toHaveText(first);
  }
  await box.fill('leaves phone');
  await expect(questions).toHaveCount(1);
  await expect(page.getByText('no tracking')).toBeVisible(); // the only one is open already
  // The answer is under its question and as wide.
  const [q, a] = await page.getByRole('main').last().locator('details').evaluate((d) => [d.querySelector('summary')!, d.querySelector('.says')!].map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(a!.top).toBeGreaterThanOrEqual(q!.bottom - 1);
  expect(a!.width).toBeCloseTo(q!.width, 0);
  await picture(page, 'help-found');
  await box.fill('zebra');
  await expect(page.getByText('Nothing on “zebra”')).toBeVisible();
  await button(page, 'Clear the search').tap();
  await expect(box).toHaveValue('');
  await page.goto('./#settings/help/install');
  await expect(page.getByText(iphone() ? 'the box with an arrow' : 'at the top or bottom right')).toBeInViewport();
  await button(page, 'Settings').tap();
  await expect(heading(page, 'Settings')).toBeVisible();
});

test('help is under the three dots in a round, and Back is back to the round', async ({ page, context, watch }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  await putRounds(page, [roundOf('now')]);
  await page.goto('./#play/now');
  await page.reload();
  await button(page, 'More').tap();
  await button(page, 'Help').tap();
  await expect(heading(page, 'Help')).toBeVisible();
  await button(page, 'Your round').tap();
  await expect(page).toHaveURL(/#play\/now$/);
  await expect(page.locator('.hole-sign')).toHaveText('1');
});

test('a left-hander says so once, and draws and slopes turn round', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  await turn(page, 'I play left-handed', true);
  await expect(page.getByText('swap them back')).toHaveCount(0); // nothing to swap
  await openTab(page, 'My bag');
  await link(page, /^7-iron/).tap();
  await expect(page.getByText('A draw goes left to right')).toBeVisible();
  await openAgain(page, '#settings/bag');
  await expect(page.getByRole('switch', { name: 'I play left-handed' })).toBeChecked();
  await picture(page, 'left-handed');
});

// ---- Hints ----

test('someone new gets one hint a hole on their first few tees, each of them once', async ({ page, context, watch }) => {
  test.slow();
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  await putCourse(page, COURSE, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag' }] } });
  await page.evaluate(() => localStorage.setItem('golf-caddie-welcome', JSON.stringify({ over: true, hints: {} })));
  await page.goto(`./#play/practice/${COURSE}`);
  await page.reload();
  await button(page, 'Start practising').tap();
  const strip = page.locator('.round-strip');
  const sign = page.locator('.hole-sign');
  const toHole = async (n: number, small = false) => {
    await sign.tap();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Hole ${n},`) }).tap();
    await expect(sign).toHaveText(String(n));
    await expect(page.locator('button.advice-chance'))[small ? 'toBeAttached' : 'toBeVisible']({ timeout: 15_000 });
  };
  await expect(sign).toHaveText('1');
  await expect(button(page, 'Got it')).toHaveCount(0);

  await toHole(2);
  await expect(strip).toContainText('Tap ?, then tap it');
  // The club is all there to read, with the hint up, and so is the button it is about.
  await expect(page.locator('.sign.advice .sign-club')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.explain-btn')).toBeInViewport({ ratio: 1 });
  await picture(page, 'hint');
  await page.reload();
  await expect(strip).toContainText('Tap ?, then tap it'); // not read yet, and the same one
  await button(page, 'Got it').tap();
  await expect(button(page, 'Got it')).toHaveCount(0);

  await toHole(3);
  await expect(strip).toContainText('Tap any spot on the map');
  await toHole(4);
  await expect(strip).toContainText('Why this club?');
  // The small panel has none of what the next ones are about.
  await button(page, 'Bigger map').tap();
  await expect(button(page, 'Got it')).toHaveCount(0);
  await toHole(5, true);
  await expect(button(page, 'Got it')).toHaveCount(0);
  await page.waitForTimeout(600); // a second tap on one spot is a bounce
  await button(page, 'Smaller map').tap();
  await expect(strip).toContainText('Wind not right?'); // and walked past without a tap
  await toHole(2);
  await expect(button(page, 'Got it')).toHaveCount(0);
  await toHole(7);
  await expect(strip).toContainText('Tap the three dots');
  await button(page, 'Got it').tap();
  for (const n of [8, 9, 7]) {
    await toHole(n);
    await expect(button(page, 'Got it')).toHaveCount(0);
  }
});

// ---- Every size ----

for (const [width, height, what] of [...SIZES, [412, 839, 'an ordinary Android phone'] as const]) {
  test.describe(`${width}x${height}, ${what}`, () => {
    test.use({ viewport: { width, height }, contextOptions: { reducedMotion: 'reduce' } });
    for (const theme of ['light', 'dark', 'outdoor'] as const) {
      test(`${theme}: nothing runs off the side, is too small, or is covered`, async ({ page, watch }) => {
        test.skip(test.info().project.name !== 'iphone-size' && theme !== 'light', 'the same page');
        watch.expected.push(...NO_PHOTO);
        const keep = async (name: string) => {
          await check(page, name);
          // Enough of them to look at, and no more.
          if (iphone() && (theme === 'light' ? [320, 390, 951, 640].includes(width) : theme === 'dark' ? [390, 669].includes(width) : [320, 390].includes(width))) await shot(page, `w-${name}-${width}x${height}-${theme}`);
        };
        await page.emulateMedia({ colorScheme: theme === 'dark' ? 'dark' : 'light' });
        // There is no bag yet, so the theme can only have been set in Settings.
        if (theme === 'outdoor') {
          await page.goto('./#settings');
          await choose(page, 'Screen', 'Bright sun');
          await page.goto('./#shot');
        } else await page.goto('./');
        await expect(firstScreen(page)).toBeVisible();
        await keep('first');
        await pastFirst(page);
        await check(page, 'clubs');
        await next(page).tap();
        await expect(heading(page, 'Where do you play most?')).toBeVisible();
        await keep('course');
        await page.getByRole('searchbox').fill('te anau');
        await link(page, /^Te Anau/).first().tap();
        await expect(page.getByText('On your phone, and one of your favourites')).toBeVisible({ timeout: 15_000 });
        await keep('ready');
        await button(page, 'Done').tap();
        await page.goto('./#settings/help/install');
        await expect(heading(page, 'Help')).toBeVisible();
        await page.getByRole('main').last().evaluate((el) => el.querySelectorAll('details').forEach((d) => (d.open = true)));
        await keep('help');
      });
    }
  });
}
