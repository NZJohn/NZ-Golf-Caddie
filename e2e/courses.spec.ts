import type { Page } from '@playwright/test';
import { courseLinks, download, groupOf, holeRow, searchBox, standAt, star, startWithBag, WANAKA } from './course-steps.ts';
import { button, expect, half, heading, settled, test } from './golfer.ts';
import { shot } from './shots.ts';

const COUNT = 164;
const names = (page: Page) => courseLinks(page).locator('> span').allInnerTexts();
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

test.beforeEach(({ watch }) => {
  // Only two courses have their photo in the tests. The rest still download, and say the photo didn't come.
  watch.expected.push(/404.*\/photos\//, /Failed to load resource.*404/);
});

test.describe('the list', () => {
  test('has every course from A to Z, and asks nothing about location by itself', async ({ page }) => {
    // Any use of location before a tap would show the phone's question.
    await page.addInitScript(() => {
      const w = window as unknown as { asked: number };
      w.asked = 0;
      for (const f of ['getCurrentPosition', 'watchPosition'] as const) {
        const real = navigator.geolocation[f].bind(navigator.geolocation) as (...a: unknown[]) => unknown;
        navigator.geolocation[f] = ((...a: unknown[]) => {
          w.asked++;
          return real(...a);
        }) as never;
      }
    });
    await startWithBag(page, 'courses');
    await expect(heading(page, 'Courses')).toBeVisible();
    await expect(courseLinks(page)).toHaveCount(COUNT);
    const all = await names(page);
    expect(all[0]).toBe('12 Oaks Golf Club');
    expect(all.slice(-5)).toEqual(Array(5).fill('Unnamed course'));
    await expect(page.getByText('The North Island isn’t in the app yet.')).toBeVisible();
    // Courses with no name are told apart by where they are.
    const where = await page.locator('.course', { hasText: 'Unnamed course' }).allInnerTexts();
    expect(new Set(where).size).toBe(5);
    for (const w of where) expect(w).toMatch(/km (north|south|east|west)[\w-]* of /);
    // Big gaps are plain to see.
    await expect(courseLinks(page).filter({ hasText: /^Castle Hill/ })).toContainText('Outline only');
    await expect(courseLinks(page).filter({ hasText: /^Cromwell/ })).toContainText('Rough heights only');
    await expect(courseLinks(page).filter({ hasText: /^Wanaka/ })).not.toContainText('only');
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
    await shot(page, 'list-first');
  });

  test('shows the closest first when location is already allowed', async ({ page, context }) => {
    await standAt(context, WANAKA);
    await startWithBag(page, 'courses');
    const near = courseLinks(groupOf(page, 'Closest to you'));
    await expect(near).toHaveCount(5);
    await expect(near.first()).toContainText('Wanaka Golf Club');
    await expect(near.first()).toContainText(/Under 1\skm|1(\.\d)?\skm/);
    await expect(near.nth(1)).toContainText(/Lake Hawea Golf Club.*1\d\skm/s);
    // Every other row has its distance too.
    await expect(courseLinks(page).filter({ hasText: /^Bluff/ })).toContainText(/2\d\d\skm/);
    await shot(page, 'list-near');
  });

  test('finds the closest after one tap', async ({ page, context }) => {
    await standAt(context, WANAKA);
    // As an iPhone does, until the player has answered.
    await page.addInitScript(() => {
      navigator.permissions.query = () => Promise.resolve({ state: 'prompt' } as PermissionStatus);
    });
    await startWithBag(page, 'courses');
    await button(page, 'Find courses near me').tap();
    await expect(courseLinks(groupOf(page, 'Closest to you')).first()).toContainText('Wanaka Golf Club');
  });

  test('says what to do when location is refused, and still lists everything', async ({ page, context }) => {
    await context.clearPermissions();
    await startWithBag(page, 'courses');
    await button(page, 'Find courses near me').tap();
    await expect(page.getByRole('alert')).toContainText('Location is turned off');
    await expect(courseLinks(page)).toHaveCount(COUNT);
    await shot(page, 'list-refused');
  });

  test('searches as you type', async ({ page }) => {
    await startWithBag(page, 'courses');
    const box = searchBox(page);
    await box.tap();
    await box.pressSequentially('wānaka');
    await expect(courseLinks(groupOf(page, '1 course'))).toHaveText(/Wanaka Golf Club/);
    await expect(courseLinks(groupOf(page, 'Near Wanaka Golf Club')).first()).toContainText('Lake Hawea');
    await shot(page, 'list-search-wanaka');
    for (const [typed, want] of [['qeenstown', 'Queenstown Golf Club'], ['CLUB golf owaka', 'Ōwaka Golf Club'], ['jacks pt', null]] as const) {
      await box.fill(typed);
      if (want) await expect(courseLinks(page).first()).toContainText(want);
    }
    await box.fill('southland');
    await expect(courseLinks(groupOf(page, 'In or near Southland')).filter({ hasText: /^Te Anau/ })).toBeVisible();
    await box.fill('Titirangi');
    await expect(page.getByText('No course found for “Titirangi”.')).toBeVisible();
    await expect(page.getByText('Only South Island courses')).toBeVisible();
    await shot(page, 'list-search-none');
    await button(page, 'Show every course').tap();
    await expect(courseLinks(page)).toHaveCount(COUNT);
    await expect(box).toHaveValue('');
    await box.fill('gore');
    await button(page, 'Clear the search').tap();
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
  });

  test('searching from halfway down the list shows the best match, not the end of what was found', async ({ page }) => {
    await startWithBag(page, 'courses');
    await courseLinks(page).filter({ hasText: /^Reefton/ }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await searchBox(page).tap();
    await searchBox(page).pressSequentially('wai');
    await expect(groupOf(page, '10 courses')).toBeVisible();
    await expect(courseLinks(page).first()).toBeInViewport({ ratio: 1 });
    expect(await scrollY(page)).toBe(0);
  });

  test('a starred course goes to the top, without moving the list under the thumb', async ({ page }) => {
    await startWithBag(page, 'courses');
    await expect(courseLinks(page)).toHaveCount(COUNT);
    const naseby = star(page, 'Naseby Golf Club');
    await naseby.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = (await naseby.boundingBox())!.y;
    await naseby.tap();
    const favourites = courseLinks(groupOf(page, 'Favourites'));
    await expect(favourites).toHaveCount(1);
    const stars = star(page, 'Naseby Golf Club');
    await expect(stars).toHaveCount(2);
    expect(Math.abs((await stars.last().boundingBox())!.y - before)).toBeLessThan(2);
    await expect(stars.last()).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(favourites).toContainText('Naseby Golf Club');
    await star(groupOf(page, 'Favourites'), 'Naseby Golf Club').tap();
    await expect(favourites).toHaveCount(0);
  });

  test('keeps its place and what was typed while a course is open', async ({ page }) => {
    await startWithBag(page, 'courses');
    const row = courseLinks(page).filter({ hasText: /^Reefton/ });
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const y = await scrollY(page);
    expect(y).toBeGreaterThan(3000);
    await row.tap();
    await expect(heading(page, 'Reefton Golf Club')).toBeVisible();
    await settled(page);
    expect(await scrollY(page)).toBe(0);
    await button(page, 'Courses').tap();
    await expect(heading(page, 'Courses')).toBeAttached();
    await expect(row).toBeInViewport();
    expect(Math.abs((await scrollY(page)) - y)).toBeLessThan(3);
    await expect(row).toBeFocused();
    // The phone's own Back does the same.
    await row.tap();
    await expect(heading(page, 'Reefton Golf Club')).toBeVisible();
    await page.goBack();
    await expect(row).toBeInViewport();
    expect(Math.abs((await scrollY(page)) - y)).toBeLessThan(3);
    // And so does coming back from another tab. A second tap on the tab goes to the top.
    const courses = page.getByRole('navigation').getByRole('link', { name: 'Courses' });
    await page.getByRole('navigation').getByRole('link', { name: 'My bag' }).tap();
    await expect(heading(page, 'My bag')).toBeVisible();
    await courses.tap();
    await expect(row).toBeInViewport();
    await courses.tap();
    await expect.poll(() => scrollY(page)).toBe(0);

    await searchBox(page).fill('wai');
    const found = await names(page);
    await courseLinks(page).nth(6).tap();
    await expect(heading(page, found[6]!)).toBeVisible();
    await button(page, 'Courses').tap();
    await expect(searchBox(page)).toHaveValue('wai');
    expect(await names(page)).toEqual(found);
  });

  test('scrolls smoothly on a slow phone', async ({ page }, info) => {
    await startWithBag(page, 'courses');
    await expect(courseLinks(page)).toHaveCount(COUNT);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.evaluate(() => {
      const w = window as unknown as { frames: number[] };
      w.frames = [];
      let last = performance.now();
      const tick = (t: number) => {
        w.frames.push(t - last);
        last = t;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 400, yDistance: -6000, speed: 3000, gestureSourceType: 'touch' });
    const frames = (await page.evaluate(() => (window as unknown as { frames: number[] }).frames)).slice(2).sort((a, b) => a - b);
    const at = (p: number) => Math.round(frames[Math.floor(frames.length * p)]!);
    // Typing has to keep up as well.
    const typing = await page.evaluate(async () => {
      const box = document.querySelector<HTMLInputElement>('input[type="search"]')!;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      const times: number[] = [];
      for (const text of ['w', 'wa', 'wan', 'wana', 'wanak', 'wanaka', 'wanak', 'wana', '']) {
        const start = performance.now();
        set.call(box, text);
        box.dispatchEvent(new Event('input', { bubbles: true }));
        void document.body.offsetHeight;
        times.push(Math.round(performance.now() - start));
        await new Promise(requestAnimationFrame);
      }
      return times;
    });
    console.log(`SCROLL ${info.project.name}: ${frames.length} frames, median ${at(0.5)} ms, 95th ${at(0.95)} ms, worst ${at(0.999)} ms. Typing, ms: ${typing.join(' ')}`);
    expect(at(0.5)).toBeLessThan(40);
  });
});

test.describe('one course', () => {
  test('is worth looking at before it is downloaded, then downloads and shows its holes', async ({ page, watch }) => {
    watch.expected.push(/GPU stall due to ReadPixels/);
    await startWithBag(page, 'courses/wanaka-golf-club');
    await expect(heading(page, 'Wanaka Golf Club')).toBeVisible();
    await expect(page.getByText('18 holes').first()).toBeVisible();
    await expect(page.getByText('Laser survey')).toBeVisible();
    await expect(button(page, 'Remove from this phone')).toHaveCount(0);
    await settled(page);
    await shot(page, 'course-before');
    await download(page);
    await expect(page.getByText('18 holes, par 70 for men and 72 for women')).toBeVisible();
    await expect(holeRow(page, 1)).toHaveAccessibleName(/^Hole 1, par 4 for men, 5 for women, stroke index 4 for men, 15 for women, about 393\sm on the map$/);
    await expect(page.getByRole('link', { name: /^Hole \d+,/ })).toHaveCount(18);
    await expect(page.getByRole('link', { name: /^Course website/ })).toHaveAttribute('target', '_blank');
    await expect(page.getByText('90 of 100')).toBeVisible();
    await shot(page, 'course-after');
    await page.getByText('What’s known').tap();
    await expect(page.getByRole('link', { name: /^No scorecard yet/ })).toHaveAttribute('href', '#courses/wanaka-golf-club/cards/new');
    await page.getByText('What’s known').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(page, 'course-missing');
    await button(page, 'How the score works').tap();
    await expect(page.getByRole('dialog')).toContainText('Stroke index');
    await settled(page);
    await shot(page, 'course-score');
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
    // To a hole and back, to where the list of holes was.
    await holeRow(page, 14).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const y = (await holeRow(page, 14).boundingBox())!.y;
    await shot(page, 'course-holes');
    await holeRow(page, 14).tap();
    await expect(page).toHaveURL(/#courses\/wanaka-golf-club\/map\/osm%3A/);
    await page.goBack();
    await expect(holeRow(page, 14)).toBeInViewport();
    await settled(page);
    expect(Math.abs((await holeRow(page, 14).boundingBox())!.y - y)).toBeLessThan(3);
    await expect(page.locator('details').last()).toHaveAttribute('open', '');
    // Then Back goes to the list, which knows it is on this phone.
    await button(page, 'Courses').tap();
    await expect(courseLinks(groupOf(page, 'On this phone'))).toHaveText(/Wanaka Golf Club/);
  });

  test('with only an outline says so, and points to adding holes', async ({ page }) => {
    await startWithBag(page, 'courses/castle-hill-golf-course-9-hole-rustic');
    await expect(page.getByText('Only the outline of this course is mapped.')).toBeVisible();
    await expect(page.getByText('Not mapped')).toBeVisible();
    await shot(page, 'course-outline-before');
    await download(page);
    await expect(page.getByText('5 of 100')).toBeVisible();
    // Open from the start, because it stops a round.
    await expect(page.getByRole('link', { name: /^No holes mapped/ })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/no bunkers/i);
    await settled(page);
    await shot(page, 'course-outline-after');
  });

  test('with holes missing from the map never says that is all of them, and counts bunkers the player drew', async ({ page }) => {
    await startWithBag(page, 'courses/barley-station-golf-course');
    await expect(page.locator('.lead')).toContainText('8 holes mapped');
    await download(page);
    await expect(page.locator('.lead')).toContainText('8 holes mapped');
    const bunkers = page.locator('.fact', { hasText: 'Bunkers' });
    await expect(bunkers).toContainText('Not mapped');
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open('golf-caddie');
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      const pack = await new Promise<{ pack: { centre: [number, number] } }>((done) => {
        const q = db.transaction('packs').objectStore('packs').get('barley-station-golf-course');
        q.onsuccess = () => done(q.result as never);
      });
      const [x, y] = pack.pack.centre;
      const ring = [[x, y], [x + 1e-4, y], [x + 1e-4, y + 1e-4], [x, y]];
      const t = db.transaction('courseEdits', 'readwrite');
      t.objectStore('courseEdits').put({
        id: 'barley-station-golf-course|shape|user:1', courseId: 'barley-station-golf-course', field: 'shape', target: 'user:1', updatedAt: 1,
        value: { kind: 'bunker', geometry: { type: 'Polygon', coordinates: [ring] } },
      });
      await new Promise((done) => (t.oncomplete = done));
      db.close();
    });
    await page.reload();
    await expect(bunkers).toContainText('1 mapped');
  });

  test('can be starred, removed, and keeps the star', async ({ page }) => {
    await startWithBag(page, 'courses/te-anau-golf-club');
    await download(page);
    await expect(page.getByRole('heading', { name: '8 mapped holes' })).toBeVisible();
    await page.getByRole('button', { name: 'Favourite' }).tap();
    await expect(page.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Remove from this phone/ }).tap();
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('stay');
    await settled(page);
    await shot(page, 'course-remove');
    await ask.getByRole('button', { name: 'Remove' }).tap();
    await expect(page.getByRole('button', { name: /^Download/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('shows how a download is going, and can stop it', async ({ page }) => {
    let go = () => {};
    const held = new Promise<void>((r) => (go = r));
    await page.route('**/courses/clearwater-golf-club.json', async (route) => {
      await held;
      await route.continue().catch(() => undefined);
    });
    await startWithBag(page, 'courses/clearwater-golf-club');
    await page.getByRole('button', { name: /^Download/ }).tap();
    await expect(page.getByRole('progressbar', { name: 'Downloading Clearwater Golf Club' })).toBeVisible();
    await shot(page, 'course-downloading');
    // It goes on while the player looks around.
    await button(page, 'Courses').tap();
    await expect(courseLinks(page).filter({ hasText: /^Clearwater/ })).toContainText('Downloading');
    await courseLinks(page).filter({ hasText: /^Clearwater/ }).tap();
    go();
    await expect(page.getByRole('link', { name: 'Map', exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test('that isn’t in the app says so', async ({ page }) => {
    await startWithBag(page, 'courses/titirangi');
    await expect(page.getByText('isn’t in this version of the app')).toBeVisible();
    await page.getByRole('link', { name: 'See every course' }).tap();
    await expect(courseLinks(page)).toHaveCount(COUNT);
  });
});

test('courses can be looked at before there is a bag', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'Look at the courses first' }).tap();
  await expect(courseLinks(page)).toHaveCount(COUNT);
  await courseLinks(page).first().tap();
  await expect(heading(page, '12 Oaks Golf Club')).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Shot' }).tap();
  await expect(heading(page, 'What’s in your bag?')).toBeVisible();
});

test.describe('side by side', () => {
  test.use({ viewport: { width: 951, height: 620 } });
  test('the list stays beside the course', async ({ page }) => {
    await startWithBag(page, 'courses');
    await expect(half(page, 'left').getByRole('heading', { level: 1 })).toHaveText('Courses');
    await expect(half(page, 'right').getByRole('heading', { level: 1 })).toHaveText('Pick a course');
    await shot(page, 'wide-none');
    const row = courseLinks(page).filter({ hasText: /^Omakau/ });
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const y = (await row.boundingBox())!.y;
    await row.tap();
    await expect(half(page, 'right').getByRole('heading', { level: 1 })).toHaveText('Omakau Golf Club');
    await expect(row).toHaveAttribute('aria-current', 'true');
    expect(Math.abs((await row.boundingBox())!.y - y)).toBeLessThan(2);
    await download(page);
    await shot(page, 'wide-course');
    // Coming back later, the last one opened is there.
    await page.goto('./?later#courses');
    await expect(half(page, 'right').getByRole('heading', { level: 1 })).toHaveText('Omakau Golf Club');
  });
  test('folding keeps what was typed, and the course that was open', async ({ page }) => {
    await startWithBag(page, 'courses');
    await searchBox(page).fill('gor');
    await page.setViewportSize({ width: 382, height: 600 });
    await expect(searchBox(page)).toHaveValue('gor');
    await page.setViewportSize({ width: 951, height: 620 });
    await expect(searchBox(page)).toHaveValue('gor');
    await courseLinks(page).filter({ hasText: /^Gore/ }).tap();
    await expect(half(page, 'right').getByRole('heading', { level: 1 })).toHaveText('Gore Golf Club');
    await page.setViewportSize({ width: 382, height: 600 });
    await expect(heading(page, 'Gore Golf Club')).toBeVisible();
    await button(page, 'Courses').tap();
    await expect(searchBox(page)).toHaveValue('gor');
  });
});

test('a course sliding in doesn’t widen the page or move the tabs', async ({ page }) => {
  await startWithBag(page, 'courses');
  await courseLinks(page).first().waitFor();
  const seen = page.evaluate(async () => {
    const out = { wide: 0, tabs: new Set<number>() };
    const end = performance.now() + 900;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      out.wide = Math.max(out.wide, document.documentElement.scrollWidth - innerWidth);
      out.tabs.add(Math.round(document.querySelector('nav')!.getBoundingClientRect().bottom));
    }
    return { wide: out.wide, tabs: [...out.tabs] };
  });
  await page.evaluate(() => void (location.hash = 'courses/wanaka-golf-club'));
  const { wide, tabs } = await seen;
  await expect(heading(page, 'Wanaka Golf Club')).toBeVisible();
  expect(wide).toBeLessThanOrEqual(0);
  expect(tabs).toHaveLength(1);
});

test('the five tabs stay on one line with their words inside them, zoomed in too', async ({ page }) => {
  await startWithBag(page, 'courses');
  // 260 is a 390 screen at 150%.
  for (const width of [390, 360, 320, 260]) {
    await page.setViewportSize({ width, height: 568 });
    const tabs = await page.getByRole('navigation').evaluate((nav) =>
      [...nav.querySelectorAll('a')].map((a) => {
        const range = document.createRange();
        range.selectNodeContents(a);
        const [box, text] = [a.getBoundingClientRect(), range.getBoundingClientRect()];
        return { top: Math.round(box.top), spare: Math.min(text.left - box.left, box.right - text.right) };
      }),
    );
    expect(tabs).toHaveLength(5);
    expect(new Set(tabs.map((t) => t.top)).size, `${width}: one line`).toBe(1);
    for (const t of tabs) expect(t.spare, `${width}: words fit`).toBeGreaterThanOrEqual(1);
  }
});

for (const [width, height] of [[320, 568], [382, 600], [640, 360], [669, 902], [852, 393]] as const) {
  test(`pictures: ${width}x${height}`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'pixel', 'one set is enough');
    await page.setViewportSize({ width, height });
    await standAt(context, WANAKA);
    await startWithBag(page, 'courses');
    await expect(courseLinks(groupOf(page, 'Closest to you'))).toHaveCount(5);
    await settled(page);
    await shot(page, `list-${width}`);
    await page.goto('./?go#courses/te-anau-golf-club');
    await download(page);
    await settled(page);
    await shot(page, `course-${width}`);
    await holeRow(page, 8).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(page, `holes-${width}`);
  });
}

for (const screen of ['dark', 'outdoor'] as const) {
  test(`pictures: ${screen}`, async ({ page, context }) => {
    await standAt(context, WANAKA);
    await startWithBag(page, 'courses/cromwell-golf-club', { theme: screen });
    await download(page);
    await page.getByRole('button', { name: 'Favourite' }).tap();
    await settled(page);
    await shot(page, `course-${screen}`);
    await button(page, 'Courses').tap();
    await expect(courseLinks(groupOf(page, 'Favourites'))).toHaveCount(1);
    await settled(page);
    await shot(page, `list-${screen}`);
  });
}
