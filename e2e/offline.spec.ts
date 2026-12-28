import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page, Response } from '@playwright/test';
import {
  addClubLink, bestClub, button, cancelEdit, clubRow, closeSheet, editClub, expect, heading, HITTERS, KNOWN, landAtTarget, openSettings, openTab, openWorking,
  readBag, saveBackup, setUp, showView, tapRing, test, typeDistance, type SettingsPage,
} from './golfer.ts';
import { BASE, PORT } from './site.ts';

/** Wait until the app has stored itself on the phone. */
const stored = (page: Page): Promise<void> => page.evaluate(async () => void (await navigator.serviceWorker.ready));

/**
 * Lose the signal. The browser's ordinary cache is emptied too: it would hide a file the app forgot to store, because it
 * keeps everything for ten minutes. The app's own storage is left alone.
 */
async function loseSignal(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
  await page.context().setOffline(true);
}

/** Ask for a known club's own distance. It sets everything it needs, so it doesn't matter what the app remembered. */
async function picks(page: Page, club: keyof typeof KNOWN): Promise<void> {
  await openTab(page, 'Shot');
  await landAtTarget(page);
  await typeDistance(page, KNOWN[club]);
  await expect(bestClub(page)).toHaveText(club);
}

// ---- No connection ----

test('after one visit, the app opens with no connection and still picks a club', async ({ page, context }) => {
  await setUp(page);
  const bag = await readBag(page);
  await stored(page);
  await loseSignal(page);

  const files: Response[] = [];
  context.on('response', (r) => files.push(r));
  await page.reload();
  expect(await readBag(page)).toEqual(bag);
  await picks(page, 'Pitching wedge');
  await picks(page, '7-iron');
  // The page, the app and the calculator all came from the phone.
  const names = files.map((r) => new URL(r.url()).pathname.slice(BASE.length));
  expect(names).toEqual(expect.arrayContaining(['', expect.stringMatching(/^assets\/index-.*\.js$/), expect.stringMatching(/^assets\/caddie\.worker-.*\.js$/)]));
  expect(files.filter((r) => !r.fromServiceWorker()).map((r) => r.url()), 'files that did not come from the phone').toEqual([]);

  // Closed, then opened from the icon.
  await page.close();
  const again = await context.newPage();
  await again.goto('./');
  await picks(again, 'Pitching wedge');
  await openTab(again, 'My bag');
  expect(await readBag(again)).toEqual(bag);
});

test('with no connection, an address inside the app opens straight to its screen', async ({ page, context }) => {
  await setUp(page);
  await stored(page);
  await loseSignal(page);
  await page.close();
  // A new page each time, because changing only what follows the # doesn't load anything.
  for (const [address, title] of [['#bag', 'My bag'], ['#settings', 'Settings'], ['#settings/backup', 'Backup'], ['#settings/phone', 'Phone check']] as const) {
    const opened = await context.newPage();
    await opened.goto(`./${address}`);
    await expect(heading(opened, title)).toBeVisible();
    if (address === '#bag') for (const club of HITTERS) await expect(clubRow(opened, club)).toBeVisible();
    if (address === '#settings/phone') {
      await button(opened, 'Check this phone').tap();
      await expect(opened.getByText('Ready to use with no signal.')).toBeVisible();
    }
    await opened.close();
  }
});

// ---- Install ----

test('the install details point inside the app’s own folder, and every icon is the size it says', async ({ page }) => {
  await page.goto('./');
  const link = (rel: string) => page.evaluate((r) => document.querySelector<HTMLLinkElement>(`link[rel="${r}"]`)?.href ?? '', rel);
  const address = await link('manifest');
  const response = await page.request.get(address);
  expect(response.status()).toBe(200);
  const manifest = (await response.json()) as { start_url: string; scope: string; icons: { src: string; sizes: string }[] };
  const folder = `http://localhost:${PORT}${BASE}`;
  expect(new URL(manifest.start_url, address).href).toBe(folder);
  expect(new URL(manifest.scope, address).href).toBe(folder);

  // iPhones ignore the list and use this one, which should be 180 by 180.
  const apple = await link('apple-touch-icon');
  expect(apple).toContain(folder);
  expect(manifest.icons.length).toBeGreaterThan(0);
  for (const icon of [...manifest.icons, { src: apple, sizes: '180x180' }]) {
    const url = new URL(icon.src, address).href;
    expect(url).toContain(folder);
    // Drawn by the browser, so a broken picture fails too.
    const size = await page.evaluate(async (src) => {
      const picture = await createImageBitmap(await (await fetch(src)).blob());
      return `${picture.width}x${picture.height}`;
    }, url);
    expect(size, icon.src).toBe(icon.sizes);
  }
});

// ---- Privacy ----

test('a full visit asks nothing of any other website', async ({ page, context }) => {
  test.slow(); // It opens every screen.
  const asked: { host: string; file: string; byStorage: boolean }[] = [];
  context.on('request', (r) => {
    const url = new URL(r.url());
    // blob: and data: addresses are made on the phone and go nowhere.
    if (!/^(blob|data):$/.test(url.protocol)) asked.push({ host: url.host, file: url.pathname, byStorage: !!r.serviceWorker() });
  });
  page.on('websocket', (w) => asked.push({ host: new URL(w.url()).host, file: 'websocket', byStorage: false }));

  await setUp(page);
  await stored(page);
  await picks(page, 'Pitching wedge');
  await tapRing(page, 90);
  await openWorking(page);
  await closeSheet(page);
  await openTab(page, 'My bag');
  for (const view of ['Gaps', 'Flights', 'Clubs'] as const) await showView(page, view);
  await editClub(page, '7-iron');
  await cancelEdit(page);
  await addClubLink(page).tap();
  await button(page, 'My bag').tap();
  for (const part of ['Player and bag', 'Wind', 'About the numbers', 'Phone check'] satisfies SettingsPage[]) await openSettings(page, part);
  await button(page, 'Check this phone').tap();
  await expect(button(page, 'Check this phone')).toBeEnabled();
  await saveBackup(page);
  await page.reload();
  await expect(heading(page, 'Backup')).toBeVisible();

  // Make sure this test can hear the calculator and the part that stores the app, not only the page.
  expect(asked.some((a) => a.file.includes('/caddie.worker-'))).toBe(true);
  expect(asked.some((a) => a.byStorage)).toBe(true);
  expect([...new Set(asked.map((a) => a.host))]).toEqual([`localhost:${PORT}`]);
  // Nor does it warm up a connection to one.
  await expect(page.locator('link[rel~="preconnect"], link[rel~="dns-prefetch"]')).toHaveCount(0);
});

// ---- A new version ----

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

/** A copy of the site on its own port, so a test can publish to it without touching the build the others are using. */
const ownSite = test.extend<{ site: { url: string; folder: string } }>({
  site: async ({}, use, info) => {
    const folder = info.outputPath('site');
    cpSync(fileURLToPath(new URL('./.dist', import.meta.url)), folder, { recursive: true });
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      const file = join(folder, path === BASE ? 'index.html' : path.slice(BASE.length));
      if (!path.startsWith(BASE) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
      createReadStream(file).pipe(res);
    });
    await new Promise<void>((ready) => server.listen(0, 'localhost', ready));
    await use({ url: `http://localhost:${(server.address() as AddressInfo).port}${BASE}`, folder });
    server.closeAllConnections();
    server.close();
  },
  baseURL: async ({ site }, use) => use(site.url),
});

const NEW_BUILD = { iso: '2031-01-02T03:04:05.000Z', shown: '2 Jan 2031' };
/** What a new build changes: its date, and the names of its files. The old files go, as they do on GitHub Pages. */
function publishNewVersion(folder: string): void {
  const change = (file: string, from: string | RegExp, to: string): void => {
    const before = readFileSync(join(folder, file), 'utf8');
    const after = before.replaceAll(from, to);
    expect(after, `${file} has ${from}`).not.toBe(before);
    writeFileSync(join(folder, file), after);
  };
  const find = (name: RegExp): string => readdirSync(join(folder, 'assets')).find((f) => name.test(f))!;
  const app = find(/^index-.*\.js$/);
  const worker = find(/^caddie\.worker-.*\.js$/);
  change(`assets/${app}`, /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, NEW_BUILD.iso);
  change(`assets/${app}`, worker, 'caddie.worker-new.js');
  change('index.html', app, 'index-new.js');
  change('sw.js', worker, 'caddie.worker-new.js');
  change('sw.js', app, 'index-new.js');
  change('sw.js', /(url:"index\.html",revision:")\w+/g, '$1new');
  renameSync(join(folder, 'assets', worker), join(folder, 'assets/caddie.worker-new.js'));
  renameSync(join(folder, 'assets', app), join(folder, 'assets/index-new.js'));
}

/** The site under test is not the usual one, so allow it. Nothing else is. */
const allow = (site: { url: string }): RegExp => new RegExp(`^request to another host: ${new URL(site.url).host}$`);
const ready = (page: Page): Locator => page.getByText('A new version is ready.');
/** Leave the app and come back to it, without closing it. */
const comeBack = (page: Page): Promise<unknown> => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
/** Storing a whole version can take a while on a slow machine. */
const SLOW = { timeout: 30_000 };

ownSite('a new version waits for the player, then Update brings it in and keeps the clubs', async ({ page, site, watch }) => {
  ownSite.slow(); // The app opens five times.
  watch.expected.push(allow(site));
  const main = page.getByRole('main');

  await setUp(page);
  const bag = await readBag(page);
  await stored(page);
  await page.reload();
  await openSettings(page, 'About the numbers');
  const oldVersion = await main.innerText();
  expect(oldVersion).not.toContain(NEW_BUILD.shown);
  await expect(ready(page)).toHaveCount(0);

  publishNewVersion(site.folder);
  // Without tapping Update it is still the old one, and still asking, both when left open and when opened again.
  for (const [look, club] of [[() => comeBack(page), 'Pitching wedge'], [() => page.reload(), '7-iron']] as const) {
    await look();
    await expect(ready(page)).toBeVisible(SLOW);
    expect(await main.innerText()).toBe(oldVersion);
    // The old calculator has gone from the website, so this is the copy on the phone.
    await picks(page, club);
    await openSettings(page, 'About the numbers');
  }

  await button(page, 'Update').tap();
  await expect(main).toContainText(NEW_BUILD.shown, SLOW);
  await expect(ready(page)).toHaveCount(0);
  await openTab(page, 'My bag');
  expect(await readBag(page)).toEqual(bag);

  // All of the new version is stored, not just the part that was opened.
  await loseSignal(page);
  await page.reload();
  expect(await readBag(page)).toEqual(bag);
  await picks(page, 'Pitching wedge');
  await openSettings(page, 'About the numbers');
  await expect(main).toContainText(NEW_BUILD.shown);
});

ownSite('Update also works if the new version comes out during the very first visit', async ({ page, site, watch }) => {
  ownSite.slow();
  watch.expected.push(allow(site));
  await setUp(page);
  const bag = await readBag(page);
  await stored(page);
  publishNewVersion(site.folder);
  await comeBack(page);
  await expect(ready(page)).toBeVisible(SLOW);
  await openSettings(page, 'About the numbers');
  await expect(page.getByRole('main')).not.toContainText(NEW_BUILD.shown);
  await button(page, 'Update').tap();
  await expect(page.getByRole('main')).toContainText(NEW_BUILD.shown, SLOW);
  await openTab(page, 'My bag');
  expect(await readBag(page)).toEqual(bag);
});
