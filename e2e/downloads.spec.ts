import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { button, choose, expect, heading, loadBackup, openSettings, saveBackup, settled, setUp, test } from './golfer.ts';
import { shot as take } from './shots.ts';

const WANAKA = ['wanaka-golf-club', 'Wanaka Golf Club'] as const;
/** Like Wānaka, one of the few with a photo kept in `e2e/photos`. */
const QUEENSTOWN = ['queenstown-golf-club', 'Queenstown Golf Club'] as const;
const LINZ = 'https://basemaps.linz.govt.nz/**';
/** Plainly made up, in the shape LINZ uses. */
const FAKE_KEY = 'c00FAKEFAKEFAKEFAKEFAKEFAKE';

/** Once anything sliding in has stopped. */
const shot = async (page: Page, name: string): Promise<void> => {
  await settled(page);
  await take(page, name);
};

const go = async (page: Page, where: string, title: string): Promise<void> => {
  await page.evaluate((w) => void (location.hash = w), where);
  await expect(heading(page, title)).toBeVisible();
};
const coursesPage = (page: Page) => go(page, 'settings/courses', 'Courses on this phone');
const openCourse = (page: Page, [id, name]: readonly [string, string]) => go(page, `courses/${id}`, name);
const downloadButton = (page: Page) => page.getByRole('button', { name: /^Download/ }).first();
const row = (page: Page, name: string) => page.locator('.kept').filter({ hasText: name });
const remove = (page: Page, name: string) => button(page, `Remove ${name}`);

/** What the phone has, read straight from its storage. */
const stored = (page: Page): Promise<Record<string, unknown[]>> =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('golf-caddie');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const names = ['downloads', 'packs', 'packFiles'];
          const t = open.result.transaction(names);
          const asks = names.map((n) => t.objectStore(n).getAllKeys());
          t.oncomplete = () => {
            open.result.close();
            done(Object.fromEntries(names.map((n, i) => [n, asks[i]!.result])));
          };
        };
      }),
  );
/** Make the phone think it has an older copy. */
const makeOld = (page: Page, id: string): Promise<void> =>
  page.evaluate(
    (course) =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('golf-caddie');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const t = open.result.transaction('downloads', 'readwrite');
          const s = t.objectStore('downloads');
          const ask = s.get(course);
          ask.onsuccess = () => s.put({ ...ask.result, version: 'old', downloadedAt: Date.UTC(2026, 0, 5) });
          t.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
    id,
  );
/** Holds back one kind of file until told to let it go. */
async function holdBack(page: Page, files: string): Promise<{ asked: () => number; letGo: () => void }> {
  let letGo = () => {};
  let asked = 0;
  const gate = new Promise<void>((r) => (letGo = r));
  await page.route(files, async (route) => {
    asked++;
    await gate;
    await route.continue().catch(() => undefined); // cancelled while it waited
  });
  return { asked: () => asked, letGo };
}

test('a download carries on while the player looks at other screens, and shows up in Settings', async ({ page }) => {
  await setUp(page);
  const heights = await holdBack(page, '**/*.terrain.bin.gz');
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await expect.poll(heights.asked).toBe(1);
  await go(page, 'shot', 'Shot');
  await coursesPage(page);
  await expect(row(page, WANAKA[1])).toContainText(/Downloading, \d+%/);
  await expect(page.getByRole('progressbar', { name: `${WANAKA[1]} download` })).toBeVisible();
  await shot(page, 'storage-courses-busy-390-light');
  heights.letGo();
  await expect(remove(page, WANAKA[1])).toBeVisible();
  await expect(row(page, WANAKA[1])).toContainText(/\d(\.\d)?\sMB, \d+\s\w+\s20\d\d/);
  const kept = await stored(page);
  expect(kept.downloads).toEqual([WANAKA[0]]);
  expect(kept.packFiles).toEqual([`${WANAKA[0]}/photo`, `${WANAKA[0]}/terrain`]);
  await photosPage(page);
  await expect(page.getByText(/^20\d\d( to 20\d\d)?$/).last()).toBeVisible();
});

test('the course can be used while its photo is still coming, and a photo that fails can be fetched on its own', async ({ page, watch }) => {
  watch.expected.push(/^503: .*photo/, /status of 503/, /^request failed: .*photo/);
  await setUp(page);
  let letGo = () => {};
  const gate = new Promise<void>((r) => (letGo = r));
  await page.route('**/*.photo', async (route) => {
    await gate;
    await route.fulfill({ status: 503, body: '' });
  });
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await expect(page.getByRole('link', { name: /^Map/ }).first()).toBeVisible();
  await coursesPage(page);
  await expect(row(page, WANAKA[1])).toContainText(/Downloading, \d+%/);
  letGo();
  await expect(row(page, WANAKA[1])).toContainText('The course is on your phone, but its photo didn’t come.');
  await shot(page, 'storage-courses-no-photo-390-light');
  // Closed and opened again, it still knows what is missing.
  await page.reload();
  await expect(row(page, WANAKA[1])).toContainText('No photo yet');
  await page.unroute('**/*.photo');
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname.split('/').pop()!));
  await button(page, `Update ${WANAKA[1]}`).tap();
  await expect(page.getByText('Everything is up to date.')).toBeVisible();
  expect(asked.filter((f) => f.includes(WANAKA[0]))).toEqual([`${WANAKA[0]}.photo`]);
});

test('cancelling leaves nothing behind, and it can be downloaded after that', async ({ page, watch }) => {
  watch.expected.push(/^request failed: .*terrain/);
  await setUp(page);
  await coursesPage(page);
  await expect(page.getByText('None yet.')).toBeVisible();
  await shot(page, 'storage-courses-none-390-light');
  const heights = await holdBack(page, '**/*.terrain.bin.gz');
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await expect.poll(heights.asked).toBe(1);
  await coursesPage(page);
  await button(page, `Cancel ${WANAKA[1]}`).tap();
  await expect(page.getByText('None yet.')).toBeVisible();
  heights.letGo();
  await expect.poll(() => stored(page)).toEqual({ downloads: [], packs: [], packFiles: [] });
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await coursesPage(page);
  await expect(remove(page, WANAKA[1])).toBeVisible();
});

test('no signal says so and keeps nothing, then works once there is some', async ({ page, context, watch }) => {
  watch.expected.push(/^request failed: .*courses/, /ERR_INTERNET_DISCONNECTED/);
  await setUp(page);
  await openCourse(page, WANAKA);
  await context.setOffline(true);
  await downloadButton(page).tap();
  await expect(page.getByText(/No signal, so the download stopped/).first()).toBeVisible();
  expect((await stored(page)).downloads).toEqual([]);
  await context.setOffline(false);
  await page.getByRole('button', { name: /^(Download|Try again)/ }).first().tap();
  await coursesPage(page);
  await expect(remove(page, WANAKA[1])).toBeVisible();
});

test('a dropped connection picks itself up without the player doing anything', async ({ page, watch }) => {
  watch.expected.push(/^request failed: .*terrain/, /ERR_CONNECTION_RESET/);
  await setUp(page);
  let tries = 0;
  await page.route('**/*.terrain.bin.gz', (route) => (tries++ ? route.continue() : route.abort('connectionreset')));
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await coursesPage(page);
  await expect(remove(page, WANAKA[1])).toBeVisible({ timeout: 10_000 });
  expect(tries).toBe(2);
});

test('an old copy says so, updates without fetching the heights again, and stays usable if the update fails', async ({ page, watch }) => {
  watch.expected.push(/503/, /^request failed: .*wanaka-golf-club\.json/);
  await setUp(page);
  for (const c of [WANAKA, QUEENSTOWN]) {
    await openCourse(page, c);
    await downloadButton(page).tap();
    await coursesPage(page);
    await expect(remove(page, c[1])).toBeVisible();
  }
  for (const [id] of [WANAKA, QUEENSTOWN]) await makeOld(page, id);
  await page.reload();
  await expect(row(page, WANAKA[1])).toContainText('Update available');
  await expect(row(page, QUEENSTOWN[1])).toContainText('Update available');
  await expect(button(page, 'Update 2 courses')).toBeVisible();
  await shot(page, 'storage-courses-old-390-light');

  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname.split('/').pop()!));
  await page.route(`**/${WANAKA[0]}.json`, (route) => route.fulfill({ status: 503, body: '' }));
  await button(page, 'Update 2 courses').tap();
  await expect(row(page, WANAKA[1])).toContainText('isn’t answering');
  await expect(row(page, WANAKA[1])).toContainText('5 Jan 2026');
  await expect(row(page, QUEENSTOWN[1])).not.toContainText('Update available');
  await shot(page, 'storage-courses-failed-390-light');
  expect(asked.filter((f) => /\.(gz|photo)$/.test(f))).toEqual([]);
  // The old one still opens.
  await openCourse(page, WANAKA);
  await expect(page.getByRole('link', { name: /^Map/ }).first()).toBeVisible();

  await page.unroute(`**/${WANAKA[0]}.json`);
  await coursesPage(page);
  await button(page, `Update ${WANAKA[1]}`).tap();
  await expect(page.getByText('Everything is up to date.')).toBeVisible();
  await expect(page.getByText('Update available')).toHaveCount(0);
});

test('removing a course asks first, frees the space, and says what stays', async ({ page }) => {
  await setUp(page);
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await coursesPage(page);
  await remove(page, WANAKA[1]).tap();
  const question = page.getByRole('alertdialog', { name: `Remove ${WANAKA[1]}?` });
  await expect(question).toContainText('Your scorecards, changes and favourites stay.');
  await shot(page, 'storage-remove-390-light');
  await question.getByRole('button', { name: 'Cancel' }).tap();
  await expect(row(page, WANAKA[1])).toBeVisible();
  await remove(page, WANAKA[1]).tap();
  await question.getByRole('button', { name: 'Remove' }).tap();
  await expect(page.getByText(`${WANAKA[1]} removed.`)).toBeVisible();
  await expect(page.getByText('None yet.')).toBeVisible();
  expect(await stored(page)).toEqual({ downloads: [], packs: [], packFiles: [] });
});

test('a downloaded course is there with no signal, and the phone check counts it', async ({ page, context }) => {
  await setUp(page);
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await coursesPage(page);
  await expect(remove(page, WANAKA[1])).toBeVisible();
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  await expect(row(page, WANAKA[1])).toBeVisible();
  await go(page, 'settings/phone', 'Phone check');
  await button(page, 'Check this phone').tap();
  await expect(page.getByText('Ready to use with no signal. 1 course is on this phone.')).toBeVisible();
});

test('the data credits are in About and in the phone check, with links', async ({ page }) => {
  await setUp(page);
  for (const [where, title] of [['settings/about', 'About the numbers'], ['settings/phone', 'Phone check']] as const) {
    await go(page, where, title);
    await expect(page.getByRole('link', { name: '© OpenStreetMap contributors, ODbL' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    await expect(page.getByRole('link', { name: 'LINZ, CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
    await shot(page, `storage-${title.split(' ')[0]!.toLowerCase()}-390-light`);
  }
});

// ---- The player's own LINZ key. LINZ is never really asked. ----

const box = (page: Page) => page.getByRole('textbox', { name: 'LINZ key' });
const photosPage = (page: Page) => go(page, 'settings/photos', 'Aerial photos');
/** Any small picture will do. */
const PICTURE = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');

test('a working key is saved and sent only to LINZ, is not in backups, and can be removed', async ({ page, watch }) => {
  watch.expected.push(/^request to another host: basemaps\.linz\.govt\.nz$/);
  await setUp(page);
  const carried: string[] = [];
  page.on('request', (r) => {
    if ((r.url() + JSON.stringify(r.headers()) + (r.postData() ?? '')).includes(FAKE_KEY)) carried.push(new URL(r.url()).host);
  });
  await page.route(LINZ, (route) => {
    expect(route.request().headers().referer).toBeUndefined();
    return route.fulfill({ contentType: 'image/webp', headers: { 'access-control-allow-origin': '*' }, body: PICTURE });
  });
  await photosPage(page);
  await shot(page, 'storage-photos-390-light');
  await expect(button(page, 'Check and save')).toBeDisabled();
  await box(page).fill(`  ${FAKE_KEY} `);
  await button(page, 'Check and save').tap();
  await expect(page.getByText('It works. LINZ is sending photos.')).toBeVisible();
  await expect(box(page)).toHaveValue('');
  await expect(page.getByText('c00F…FAKE')).toBeVisible();
  expect(carried).toEqual(['basemaps.linz.govt.nz']);
  await shot(page, 'storage-photos-key-390-light');

  const { path } = await saveBackup(page);
  expect(await readFile(path, 'utf8')).not.toContain('FAKEFAKE');
  await loadBackup(page, path);
  await page.reload();
  await photosPage(page);
  await expect(page.getByText('c00F…FAKE')).toBeVisible();

  await button(page, 'Remove key').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).tap();
  await expect(page.getByText('Key removed.')).toBeVisible();
  await expect(page.getByText('c00F…FAKE')).toHaveCount(0);
  await expect(button(page, 'Remove key')).toHaveCount(0);
});

test('a key that has run out or is wrong is not saved, and one LINZ can’t be asked about is', async ({ page, watch }) => {
  watch.expected.push(/^request to another host: basemaps/, /^request failed: .*basemaps/, /^400: .*basemaps/, /status of 400/, /ERR_FAILED/);
  await setUp(page);
  await photosPage(page);
  await box(page).fill('not a key at all');
  await button(page, 'Check and save').tap();
  await expect(page.getByText('LINZ doesn’t know that key.')).toBeVisible();

  let answer = '{"message":"API Key Invalid: expired"}';
  await page.route(LINZ, (route) =>
    answer ? route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: answer }) : route.abort());
  await box(page).fill(FAKE_KEY);
  await expect(page.getByText('LINZ doesn’t know that key.')).toHaveCount(0);
  await button(page, 'Check and save').tap();
  await expect(page.getByText('That key has run out.')).toBeVisible();
  await expect(box(page)).toHaveValue(FAKE_KEY);
  await expect(button(page, 'Remove key')).toHaveCount(0);
  await shot(page, 'storage-photos-expired-390-light');

  answer = '';
  await button(page, 'Check and save').tap();
  await expect(page.getByText('Key saved, but not checked yet.')).toBeVisible();
  await expect(button(page, 'Remove key')).toBeVisible();
});

/** A key that was pasted in some days ago. */
const putKey = (page: Page, days: number, state: 'ok' | null): Promise<void> =>
  page.evaluate(
    (key) =>
      new Promise<void>((done) => {
        const open = indexedDB.open('golf-caddie');
        open.onsuccess = () => {
          const t = open.result.transaction('settings', 'readwrite');
          const s = t.objectStore('settings');
          const ask = s.get('app');
          ask.onsuccess = () => s.put({ ...ask.result, ...key });
          t.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
    { linzKey: FAKE_KEY, linzKeyAt: Date.now() - days * 86_400_000, linzKeyState: state },
  );

test('Settings warns when the key is close to running out, and after', async ({ page, watch }) => {
  watch.expected.push(/^request to another host: basemaps/, /^400: .*basemaps/, /status of 400/);
  await setUp(page);
  await page.route(LINZ, (route) =>
    late ? route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, body: 'API Key Invalid: expired' })
    : route.fulfill({ contentType: 'image/webp', headers: { 'access-control-allow-origin': '*' }, body: PICTURE }));
  let late = false;
  for (const [days, note, words] of [[10, 'With your key', null], [82, 'Key runs out soon', 'Your key runs out soon.'], [95, 'Key has run out', 'Your key has run out.']] as const) {
    late = days > 90;
    await putKey(page, days, 'ok');
    await page.reload();
    await openSettings(page);
    await expect(page.getByRole('link', { name: /^Aerial photos/ })).toContainText(note);
    await page.getByRole('link', { name: /^Aerial photos/ }).tap();
    if (words) await expect(page.getByText(words)).toBeVisible();
    else await expect(page.getByText(/key (runs|has|have).* out/i)).toHaveCount(0);
  }
});

test('a key LINZ has stopped accepting is noticed without pressing Check', async ({ page, watch }) => {
  watch.expected.push(/^request to another host: basemaps/, /^400: .*basemaps/, /status of 400/);
  await setUp(page);
  let asked = 0;
  await page.route(LINZ, (route) => {
    asked++;
    return route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, body: 'API Key Invalid: expired' });
  });
  await putKey(page, 85, 'ok');
  await page.reload();
  await photosPage(page);
  await expect(page.getByText('Your key has run out.')).toBeVisible();
  await openSettings(page);
  await expect(page.getByRole('link', { name: /^Aerial photos/ })).toContainText('Key has run out');
  await photosPage(page);
  expect(asked).toBe(1);
});

// ---- Every size and every screen colour ----

const SIZES = [[320, 568], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const;
for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, contextOptions: { reducedMotion: 'reduce' } });
    test('the new settings pages fit', async ({ page }, info) => {
      test.skip(info.project.name !== 'pixel', 'the size is what matters');
      await setUp(page);
      await openSettings(page);
      await choose(page, 'Screen', ({ 320: 'Bright sun', 466: 'Dark', 951: 'Dark' } as Record<number, string>)[width] ?? 'Light');
      await openCourse(page, WANAKA);
      await downloadButton(page).tap();
      await coursesPage(page);
      await expect(remove(page, WANAKA[1])).toBeVisible();
      for (const [where, title] of [['courses', 'Courses on this phone'], ['photos', 'Aerial photos'], ['backup', 'Backup'], ['about', 'About the numbers'], ['phone', 'Phone check']] as const) {
        await go(page, `settings/${where}`, title);
        await shot(page, `storage-${where}-${width}`);
        const faults = await page.evaluate(() => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways');
          for (const el of document.querySelectorAll<HTMLElement>('main button, main a, main input:not([type=radio],[type=checkbox])')) {
            if (!el.checkVisibility() || el.tabIndex < 0) continue;
            el.scrollIntoView({ block: 'center' });
            const r = el.getBoundingClientRect();
            const name = el.getAttribute('aria-label') ?? el.textContent!.slice(0, 40);
            if (r.width < 43.5 || r.height < 43.5) out.push(`${name} is ${Math.round(r.width)}x${Math.round(r.height)}`);
            if (r.left < 0 || r.right > innerWidth) out.push(`${name} runs off the side`);
            if (innerWidth >= 700 && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${name} crosses the fold`);
            const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!on || !(el.contains(on) || on.contains(el))) out.push(`${name} is covered`);
          }
          return out;
        });
        expect.soft(faults, title).toEqual([]);
      }
    });
  });
}

// ---- Downloads that fail while the player is looking at something else ----

test('a first download that fails while Settings is open says why, and can be tried again there', async ({ page, watch }) => {
  watch.expected.push(/503/, /^request failed: .*wanaka/);
  await setUp(page);
  let letGo = () => {};
  const gate = new Promise<void>((r) => (letGo = r));
  await page.route(`**/${WANAKA[0]}.json`, async (route) => {
    await gate;
    await route.fulfill({ status: 503, body: '' });
  });
  await openCourse(page, WANAKA);
  await downloadButton(page).tap();
  await coursesPage(page);
  await expect(row(page, WANAKA[1])).toContainText('Downloading');
  letGo();
  await expect(row(page, WANAKA[1])).toContainText('The download isn’t answering.');
  await shot(page, 'storage-courses-first-failed-390-light');
  await page.unroute(`**/${WANAKA[0]}.json`);
  await button(page, `Try ${WANAKA[1]} again`).tap();
  await expect(remove(page, WANAKA[1])).toBeVisible();
});

test('favourites that don’t download say so', async ({ page, context, watch }) => {
  watch.expected.push(/^request failed: .*courses/, /ERR_INTERNET_DISCONNECTED/);
  await setUp(page);
  for (const c of [WANAKA, QUEENSTOWN]) {
    await openCourse(page, c);
    await page.getByRole('button', { name: 'Favourite', exact: true }).tap();
  }
  await go(page, 'courses', 'Courses');
  await context.setOffline(true);
  await button(page, 'Download 2 favourites').tap();
  await expect(page.getByText('2 courses didn’t fully download. Open one to see why.')).toBeVisible();
});

test('courses with no name can be told apart, and an old photo isn’t given the new one’s year', async ({ page }) => {
  await setUp(page);
  await page.evaluate(() => new Promise<void>((ok) => {
    const open = indexedDB.open('golf-caddie');
    open.onsuccess = () => {
      const t = open.result.transaction('downloads', 'readwrite');
      for (const [id, photoVersion] of [['unnamed-w206505369', null], ['unnamed-w384154219', null], ['wanaka-golf-club', 'older']]) {
        t.objectStore('downloads').put({ id, version: 'v', photoVersion, bytes: 1e6, photoBytes: 0, downloadedAt: 1 });
      }
      t.oncomplete = () => (open.result.close(), ok());
    };
  }));
  await page.reload();
  await coursesPage(page);
  const unnamed = page.getByRole('button', { name: /^Remove Unnamed course, .+ of .+/ });
  await expect(unnamed).toHaveCount(2);
  const names = await unnamed.evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(2);
  await shot(page, 'storage-courses-unnamed-390-light');
  await photosPage(page);
  await expect(page.locator('.row').filter({ hasText: WANAKA[1] })).toContainText('Older photo');
});
