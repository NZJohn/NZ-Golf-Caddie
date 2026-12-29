/**
 * The owner's phone has the live version on it, with the only copy of their clubs. After Update, is it all still there?
 *
 * These use the two real builds at one address: the version that is live now (see `live.ts`), then this one. The live version is
 * driven by its own `golfer.ts`, so changing a screen here doesn't stop these tests working the old one.
 *
 * If one fails because this version means to keep or show something differently, that is the question to answer before publishing:
 * what happens to the clubs of someone who already has the app?
 */
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BrowserContextOptions, Locator, Page } from '@playwright/test';
import * as nextSteps from './golfer.ts';
import { expect, test as base } from './golfer.ts';
import { liveVersion, type Built } from './live.ts';
import { put, session } from './range-steps.ts';
import { shot } from './shots.ts';
import { BASE } from './site.ts';

type Steps = typeof nextSteps;
/** Every record in every database, and everything in localStorage. */
interface Kept {
  tables: Record<string, unknown[]>;
  words: Record<string, string>;
}
/** What the screens say. */
interface Seen {
  bags: Record<string, nextSteps.Row[]>;
  clubs: Record<string, string[]>;
  shot: string[];
  settings: Record<string, string[]>;
  colours: string | undefined;
  /** The holes and scorecards of the course on the phone. Null if there isn't one. */
  course: string[] | null;
  /** The end of a finished round. Null if there isn't one. */
  round: string[] | null;
}

// ---- The website ----

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};
interface Site {
  url: string;
  publish: (v: Built) => void;
  /** With no signal, nothing gets an answer. The browser's own offline switch misses its checks for a new version. */
  signal: (on: boolean) => void;
  /** Never finish sending these files. Returns how many times they were asked for. */
  stick: (files: RegExp | null) => () => number;
}
async function open(): Promise<Site & { close: () => void }> {
  let now: Built | null = null;
  let stuck: RegExp | null = null;
  const waiting: ServerResponse[] = [];
  let signal = true;
  const server = createServer((req, res) => {
    if (!signal) {
      req.socket.destroy();
      return;
    }
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    const name = path.startsWith(BASE) ? path.slice(BASE.length) || 'index.html' : '';
    if (stuck?.test(name)) {
      waiting.push(res);
      return;
    }
    // The few photos kept for the tests are used where there are no others.
    const folders = !now || !name ? [] : /^(courses|photos)\//.test(name) ? [join(now.source, 'data'), join(now.source, 'e2e')] : [now.dist];
    const file = folders.map((f) => join(f, name)).find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}${BASE}`,
    publish: (v) => (now = v),
    signal: (on) => {
      signal = on;
      if (!on) for (const res of waiting) res.destroy();
    },
    stick: (files) => {
      stuck = files;
      waiting.length = 0;
      return () => waiting.length;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

// ---- Reading a phone ----

const kept = (page: Page): Promise<Kept> =>
  page.evaluate(async () => {
    const tables: Record<string, unknown[]> = {};
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open(name!);
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      const names = [...db.objectStoreNames];
      const asks = names.map((n) => db.transaction(n).objectStore(n).getAll());
      await Promise.all(asks.map((a) => new Promise((done, fail) => ((a.onsuccess = done), (a.onerror = () => fail(a.error))))));
      names.forEach((n, i) => (tables[`${name}/${n}`] = asks[i]!.result));
      db.close();
    }
    return { tables, words: { ...localStorage } };
  });

/** What rounds came to is worked out from them behind the scenes, by either version, whenever it gets round to it. So it isn't the player's, and it can turn up at any moment. */
const FACTS = 'golf-caddie/roundFacts';
const withoutFacts = ({ tables: { [FACTS]: _, ...tables }, words }: Kept): Kept => ({ tables, words });

/** Boxes, switches and choices with what is in them, as a screen reader finds them. */
async function values(area: Locator): Promise<string[]> {
  await area.evaluate((el) => el.querySelectorAll('details').forEach((d) => (d.open = true)));
  return (await area.ariaSnapshot()).split('\n').map((l) => l.trim()).filter((l) => /^- (textbox|combobox|option|radio|switch|slider|status)\b/.test(l) && !NEW.test(l));
}
/** Asked for the first time in Phase 6, and off for everyone who already had a bag. */
const NEW = /^- switch "I play left-handed[^\]]*"$/;
/**
 * The clubs it names and what was typed in, but not its metres: each version works those out afresh from the same clubs, and a
 * better calculation is allowed to move them. The distances the player put in are compared to the last digit, under My bag.
 */
const answer = async (page: Page, s: Steps): Promise<string[]> => [
  await s.bestClub(page).innerText(),
  ...(await Promise.all([s.swingLine(page), s.playsLine(page)].map((l) => l.innerText()))).map((words) => words.replace(/\d+/g, '#')),
  ...(await page.getByRole('main').first().getByRole('listitem').allInnerTexts()).map((row) => row.replace(/\d+\s(m|yd) (past|short)|right on it/, '# past or short')), // the clubs either side
  ...(await values(page.getByRole('main').first())),
];

/** Since Phase 6 a number stays on the line with its unit, which takes another kind of space. The words are the same. */
const oneSpace = <T>(seen: T): T => JSON.parse(JSON.stringify(seen).replaceAll('\u00a0', ' ')) as T;
/** Opens every screen that shows something the player put in. */
const look = async (page: Page, s: Steps): Promise<Seen> => oneSpace(await lookAt(page, s));
async function lookAt(page: Page, s: Steps): Promise<Seen> {
  await s.openTab(page, 'Shot');
  await expect(s.playsLine(page)).toBeVisible();
  const lastShot = await answer(page, s);

  await s.openTab(page, 'My bag');
  const pick = page.getByRole('combobox', { name: 'Bag in use' });
  const inUse = await pick.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]!.text);
  /** The list changes a moment after the name in the box does, so read it until it has settled on something new. */
  const readAfter = async (switching: () => Promise<void>, not?: nextSteps.Row[]): Promise<nextSteps.Row[]> => {
    await switching();
    let rows = await s.readBag(page);
    await expect.poll(async () => {
      const last = JSON.stringify(rows);
      rows = await s.readBag(page);
      return JSON.stringify(rows) === last && last !== JSON.stringify(not);
    }).toBe(true);
    return rows;
  };
  const mine = await readAfter(async () => undefined);
  const bags: Seen['bags'] = { [inUse]: mine };
  for (const name of (await pick.getByRole('option').allTextContents()).filter((n) => n !== inUse)) bags[name] = await readAfter(() => s.useBag(page, name), mine);
  expect(await readAfter(() => s.useBag(page, inUse), Object.values(bags).at(-1))).toEqual(mine);
  const clubs: Seen['clubs'] = {};
  for (const { name } of mine) {
    await s.editClub(page, name);
    clubs[name] = await values(page.getByRole('main').first());
    await s.cancelEdit(page);
  }

  const settings: Seen['settings'] = {};
  await s.openSettings(page);
  settings.first = await values(page.getByRole('main').first());
  for (const part of ['Player and bag', 'Wind'] as const) {
    await s.openSettings(page, part);
    settings[part] = await values(page.getByRole('main').first());
  }
  await s.openSettings(page, 'Backup');
  settings.backup = [await page.getByText('Last saved').locator('xpath=..').innerText()];
  const colours = await page.evaluate(() => document.documentElement.dataset.theme);

  if (!(await kept(page)).tables['golf-caddie/downloads']?.length) return { bags, clubs, shot: lastShot, settings, colours, course: null, round: null };
  await page.goto(`./#courses/${COURSE.id}`);
  const holes = page.getByRole('link', { name: /^Hole \d+,/ });
  await expect(holes.first()).toBeVisible();
  const course = await holes.allInnerTexts();
  await page.goto(`./#courses/${COURSE.id}/cards`);
  course.push(await page.getByRole('link', { name: /^White, men/ }).innerText());
  const played = (await kept(page)).tables['golf-caddie/rounds'] as { id: string }[] | undefined;
  let round: string[] | null = null;
  if (played?.length) {
    await page.goto(`./#play/${played[0]!.id}/summary`);
    await expect(s.heading(page, 'Round finished')).toBeVisible();
    round = await page.getByRole('main').getByRole('button', { name: /^Hole [12]\b/ }).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? (b as HTMLElement).innerText));
    round = round.map((hole) => hole.replace(/, net \d+$/, '')); // read out since Phase 6
    expect(round.join(), 'the score that was put in').toMatch(/\b5\b/);
  }
  await page.goto('./#settings');
  return { bags, clubs, shot: lastShot, settings, colours, course, round };
}

// ---- A golfer who has had the app for a while ----

/** One with a photo kept for the tests. */
const COURSE = { id: 'wanaka-golf-club', name: 'Wanaka Golf Club' };
/** The first version had none. */
const hasCourses = (page: Page): Promise<boolean> => page.getByRole('navigation').getByRole('link', { name: 'Courses' }).isVisible();
/** Keeps a course on the phone, stars it, takes a hole off its map and starts a scorecard. */
async function useCourses(page: Page, s: Steps): Promise<void> {
  await page.goto(`./#courses/${COURSE.id}`);
  await expect(s.heading(page, COURSE.name)).toBeVisible();
  await page.getByRole('button', { name: /^Download/ }).tap();
  await expect(page.getByRole('link', { name: /^Hole 18,/ })).toBeVisible(SLOW);
  await expect(page.getByRole('progressbar')).toHaveCount(0, SLOW);
  await s.button(page, 'Favourite').tap();
  const pack = JSON.parse(readFileSync(join(PROJECT, `data/courses/${COURSE.id}.json`), 'utf8')) as { holes: { id: string; number: number }[] };
  await page.goto(`./#courses/${COURSE.id}/edit/${encodeURIComponent(pack.holes.find((h) => h.number === 3)!.id)}`);
  await s.button(page, 'Delete this hole').tap();
  await expect(page.getByText('Hole 3 deleted.').first()).toBeVisible();
  await page.goto(`./#courses/${COURSE.id}/cards`);
  await page.getByRole('link', { name: 'Add a scorecard' }).tap();
  await s.button(page, 'White').tap();
  await s.choose(page, 'For', 'Men');
  await s.button(page, 'Start typing').tap();
  await page.getByRole('main').getByRole('button', { name: /^Hole 1 length/ }).tap();
  for (const digit of '352471') await page.locator('.pad').getByRole('button', { name: digit, exact: true }).tap();
  await s.button(page, 'Done').tap();
  await expect(page.getByRole('link', { name: /^White, men/ })).toBeVisible();
  await page.goto('./#settings');
}

/** The first versions had none. */
const hasRounds = (page: Page): Promise<boolean> => page.getByRole('navigation').getByRole('link', { name: 'Play' }).isVisible();
/** Marks a shot, scores a hole and finishes, so that there is a round to lose. */
async function playARound(page: Page): Promise<void> {
  await page.goto(`./#play/new/${COURSE.id}`);
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page.locator('[data-hole]')).toBeVisible(SLOW);
  // With no GPS a shot is marked from the tee, and until its club is up the app doesn't know the tee yet: it would ask for the place on the map.
  await expect(page.locator('.sign-club')).toHaveText(/\w{3}/, SLOW);
  await page.getByRole('button', { name: /^Mark shot/ }).tap();
  const events = async () => ((await kept(page)).tables['golf-caddie/roundEvents'] as { kind: string }[]).map((e) => e.kind);
  await expect.poll(events).toContain('shot');
  await page.getByRole('button', { name: 'Score', exact: true }).tap();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^5\b/ }).first().tap();
  await expect.poll(events).toContain('score');
  await page.goto('./#play');
  await page.getByRole('button', { name: 'Finish this round' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
  await expect.poll(events).toContain('finish');
  await page.goto('./#settings');
}

async function useTheApp(page: Page, s: Steps): Promise<Buffer> {
  const change = async (club: string, how: () => Promise<unknown>) => {
    await s.editClub(page, club);
    await how();
    await s.save(page);
  };
  // Some have a hint after the name.
  const box = (name: string) => page.getByRole('textbox', { name: new RegExp(`^${name}`) });

  await s.setUp(page); // three known distances, the rest estimated
  await change('5-iron', () => s.editorCarry(page).fill('151'));
  await change('8-iron', () => s.button(page, 'That’s right').tap());
  await change('9-iron', async () => {
    await s.editorCarry(page).fill('112');
    await box('Total').fill('117');
    await s.choose(page, 'Height', 'Low');
    await s.choose(page, 'Usual shape', 'Draw');
    await s.choose(page, 'Usual miss', 'Right');
  });
  await change('Sand wedge', () => page.getByRole('textbox', { name: '¾ swing carry' }).fill('55'));
  await change('3-wood', async () => {
    await page.getByText('Launch monitor numbers').tap();
    await box('Ball speed').fill('128');
    await box('Spin').fill('3900');
  });
  await change('Gap wedge', () => s.turn(page, 'In the bag', false));
  await s.removeClub(page, '4-hybrid');
  await s.addClubLink(page).tap();
  await page.getByRole('button', { name: /^My own club/ }).tap();
  await expect(s.heading(page, 'My own club')).toBeVisible();
  await box('Name').fill('Wānaka special');
  await s.press(s.more(page, 'loft'), 2);
  await s.save(page);

  await s.openSettings(page, 'Player and bag');
  await box('Name').fill('Sunday bag');
  await box('Handicap').fill('14.5');
  await s.press(s.more(page, 'temperature'), 3);
  await s.press(s.more(page, 'height above sea level'), 6);
  await s.button(page, 'Add another bag').tap();
  await s.fillSetup(page, { Driver: 160, '7-iron': 100 });
  await s.useBag(page, 'Sunday bag');

  await s.openSettings(page, 'Wind');
  await s.turn(page, 'Stronger wind up high', true);
  await s.openSettings(page);
  await s.choose(page, 'Distances in', 'Yards');
  await s.choose(page, 'Screen', 'Dark');

  await s.openTab(page, 'Shot');
  await s.typeDistance(page, 147);
  await s.press(s.more(page, 'height'), 6);
  await s.press(s.more(page, 'wind'), 3);
  await s.tapRing(page, 60);
  await s.openGroundAndAir(page);
  await s.choose(page, 'Where it lands is', 'Firm');
  await s.press(s.less(page, 'temperature'), 4);
  await s.closeSheet(page);
  if (await hasCourses(page)) await useCourses(page, s);
  if (await hasRounds(page)) await playARound(page);
  const { path } = await s.saveBackup(page);
  await expect(page.getByText('Never', { exact: true })).toHaveCount(0);
  return readFileSync(path);
}

// ---- Getting ready ----

interface Phone {
  kept: Kept;
  seen: Seen;
  /** The backup file it saved. */
  backup: Buffer;
}
interface Versions {
  live: Built & { steps: Steps };
  next: Built & { steps: Steps };
}
const PROJECT = fileURLToPath(new URL('..', import.meta.url));

const test = base.extend<{ site: Site }, { versions: Versions; server: Site; phone: Phone }>({
  versions: [
    async ({}, use) => {
      const { source, dist } = await liveVersion();
      const steps = (await import(pathToFileURL(join(source, 'e2e/golfer.ts')).href)) as Steps;
      await use({ live: { source, dist, steps }, next: { source: PROJECT, dist: fileURLToPath(new URL('./.dist', import.meta.url)), steps: nextSteps } });
    },
    { scope: 'worker', timeout: 180_000 },
  ],
  server: [
    async ({}, use) => {
      const site = await open();
      await use(site);
      site.close();
    },
    { scope: 'worker' },
  ],
  /** Set up once by hand in the live version. Tests that need the same phone get a copy of what it kept. */
  phone: [
    async ({ browser, versions: { live }, server }, use, info) => {
      server.publish(live);
      const context = await browser.newContext({ ...(info.project.use as BrowserContextOptions), baseURL: server.url });
      context.setDefaultTimeout(15_000);
      await context.route('https://api.open-meteo.com/**', (route) => route.abort());
      const page = await context.newPage();
      const backup = await useTheApp(page, live.steps);
      const seen = await look(page, live.steps);
      const phone = { backup, seen, kept: await kept(page) };
      await context.close();
      await use(phone);
    },
    { scope: 'worker', timeout: 180_000 },
  ],
  site: async ({ server, versions, watch, context }, use) => {
    // Not the port the other tests use. Nothing else is allowed.
    watch.expected.push(new RegExp(`^request to another host: ${new URL(server.url).host}$`), /GPU stall due to ReadPixels/);
    // Rounds ask for a forecast. There is none here.
    watch.expected.push(/open-meteo/, /ERR_FAILED/);
    await context.route('https://api.open-meteo.com/**', (route) => route.abort());
    server.publish(versions.live);
    server.signal(true);
    server.stick(null);
    await use(server);
    server.stick(null);
  },
  baseURL: async ({ server }, use) => use(server.url),
});

// These tests may take minutes, so say which step is stuck and don't wait for the end.
test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });
/** Storing a whole version can take a while on a slow machine. */
const SLOW = { timeout: 30_000 };
const ready = (page: Page): Locator => page.getByText('A new version is ready.');
/** Leave the app and come back to it, without closing it. */
const comeBack = (page: Page): Promise<unknown> => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
/** Wait until the app has stored itself on the phone. */
const stored = (page: Page): Promise<void> => page.evaluate(async () => void (await navigator.serviceWorker.ready));

const appFile = (v: Built): string => /assets\/index-[\w-]+\.js/.exec(readFileSync(join(v.dist, 'index.html'), 'utf8'))![0];
/** Which of the two is on the screen. */
const running = (page: Page): Promise<string> => page.evaluate(() => /assets\/index-[\w-]+\.js/.exec(document.querySelector<HTMLScriptElement>('script[type="module"]')!.src)![0]);

/** The first screen on an empty phone. Until Phase 6 that was the clubs. */
const nothingYet = (page: Page, s: Partial<Steps>): Locator => s.firstScreen?.(page) ?? page.getByRole('heading', { name: 'What’s in your bag?', exact: true, level: 1 });
/** The live version, stored on the phone and in use, with the golfer's things in it. */
async function hasLiveVersion(page: Page, { live }: Versions, phone: Phone): Promise<void> {
  await page.goto('./');
  await expect(nothingYet(page, live.steps)).toBeVisible();
  await page.evaluate(async ({ tables, words }) => {
    for (const [where, records] of Object.entries(tables)) {
      const [name, table] = where.split('/') as [string, string];
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      const t = db.transaction(table, 'readwrite');
      for (const record of records) t.objectStore(table).put(record);
      await new Promise((done, fail) => ((t.oncomplete = done), (t.onerror = () => fail(t.error))));
      db.close();
    }
    for (const [key, text] of Object.entries(words)) localStorage.setItem(key, text);
  }, phone.kept);
  await stored(page);
  await page.reload();
  await expect(live.steps.playsLine(page)).toBeVisible();
  expect(await running(page)).toBe(appFile(live));
  expect(withoutFacts(await kept(page))).toEqual(withoutFacts(phone.kept));
}
/** Every record and every field, exactly as it was. A new version may add tables and notes of its own, but not touch these. */
async function expectAllKept(page: Page, before: Kept): Promise<void> {
  const now = await kept(page);
  for (const [name, records] of Object.entries(withoutFacts(before).tables)) expect(now.tables[name], name).toEqual(records);
  for (const [name, text] of Object.entries(before.words)) expect(now.words[name], name).toEqual(text);
}
async function expectRunning(page: Page, v: Versions, which: 'live' | 'next'): Promise<void> {
  await expect(v[which].steps.playsLine(page)).toBeVisible(SLOW);
  expect(await running(page)).toBe(appFile(v[which]));
}

/** The browser's ordinary cache is emptied too, because it would hide a file the app forgot to store. */
async function loseSignal(page: Page, site: Site): Promise<void> {
  site.signal(false);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
  await page.context().setOffline(true);
}
/** What a phone does to an app it wants the memory back from: everything stops at once, with no goodbye. */
async function kill(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  let gone = false;
  page.on('crash', () => (gone = true));
  // Asked in the middle of a reload, the browser can miss it, so ask again, but not a page that is already gone: that can take the whole browser with it.
  for (let i = 0; i < 100 && !gone; i++) {
    if (i % 10 === 0) void cdp.send('Page.crash').catch(() => undefined);
    await new Promise((ok) => setTimeout(ok, 50));
  }
  expect(gone, 'the app was killed').toBe(true);
  await page.close();
}
async function openAgain(page: Page): Promise<Page> {
  const again = await page.context().newPage();
  await again.goto('./');
  await expect(again.getByRole('navigation')).toBeVisible(SLOW);
  return again;
}
/** The phone may take until the second opening to swap the versions over. Nothing may be missing either time. */
async function openUntilNew(page: Page, v: Versions, before: Kept): Promise<Page> {
  for (let opened = 1; ; opened++) {
    page = await openAgain(page);
    const which = (await running(page)) === appFile(v.next) ? 'next' : 'live';
    await expectRunning(page, v, which);
    await expectAllKept(page, before);
    if (which === 'next') return page;
    expect(opened, 'openings before the new version is used').toBe(1);
    await page.close();
  }
}

// ---- The tests ----

test('Update keeps every club, bag, setting and the last shot, to the last field', async ({ page, site, versions }) => {
  test.setTimeout(180_000); // Every screen, three times.
  const { live, next } = versions;
  await useTheApp(page, live.steps);
  await stored(page);
  await page.reload();
  const seen = await look(page, live.steps);
  const before = await kept(page);
  // Make sure there is something to lose, and of every sort.
  expect(before.tables['golf-caddie/bags']).toHaveLength(2);
  expect(before.tables['golf-caddie/clubs']).toHaveLength(24);
  expect(before.tables['golf-caddie/deleted']).toHaveLength(1);
  expect(before.tables['golf-caddie/settings']).toEqual([expect.objectContaining({ units: 'yards', theme: 'dark', windGrowsWithHeight: true })]);
  expect(before.tables['golf-caddie/settings'], 'a backup was saved').not.toEqual([expect.objectContaining({ lastBackupAt: null })]);
  expect(JSON.parse(before.words['golf-caddie-shot']!)).toMatchObject({ windKmh: 15, windFromDeg: 60, firmness: 'firm', tempC: 11 });
  expect(seen.shot.join()).toContain('"147"');

  site.publish(next);
  await comeBack(page);
  await expect(ready(page)).toBeVisible(SLOW);
  expect(await running(page)).toBe(appFile(live));
  await live.steps.openTab(page, 'Shot');
  await shot(page, `update-ready-${test.info().project.name}`);
  await live.steps.button(page, 'Update').tap();
  await expect.poll(() => running(page).catch(() => ''), SLOW).toBe(appFile(next));
  await expectRunning(page, versions, 'next');
  await expect(ready(page)).toHaveCount(0);
  await shot(page, `update-done-${test.info().project.name}`);

  await expectAllKept(page, before);
  expect(await look(page, next.steps)).toEqual(seen);

  // All of it is on the phone, so it opens the same with no signal.
  await loseSignal(page, site);
  await page.reload();
  await expect(page.getByRole('navigation')).toBeVisible(SLOW);
  expect(await look(page, next.steps)).toEqual(seen);
  expect(await running(page)).toBe(appFile(next));

  // What this version makes of a round that was played in the last one.
  if (seen.round) {
    const now = await kept(page); // looking at a course has been noted since
    const [played] = now.tables['golf-caddie/rounds'] as { id: string }[];
    await page.goto('./#play/stats');
    await expect.poll(async () => (await kept(page)).tables[FACTS], SLOW).toEqual([expect.objectContaining({ id: played!.id, facts: expect.objectContaining({ courseId: COURSE.id }) as unknown })]);
    await expectAllKept(page, now);
  }
});

test('Update works with no signal, once the new version is on the phone', async ({ page, site, versions, phone }) => {
  test.slow();
  await hasLiveVersion(page, versions, phone);
  site.publish(versions.next);
  await comeBack(page);
  await expect(ready(page)).toBeVisible(SLOW);
  await loseSignal(page, site);
  await versions.live.steps.button(page, 'Update').tap();
  await expect.poll(() => running(page).catch(() => ''), SLOW).toBe(appFile(versions.next));
  await expectRunning(page, versions, 'next');
  await expectAllKept(page, phone.kept);
  expect(await look(page, versions.next.steps)).toEqual(phone.seen);
});

test('closing the app instead of tapping Update keeps everything too', async ({ page, site, versions, phone }) => {
  test.slow();
  await hasLiveVersion(page, versions, phone);
  site.publish(versions.next);
  await comeBack(page);
  await expect(ready(page)).toBeVisible(SLOW);
  await page.close();
  const now = await openUntilNew(page, versions, phone.kept);
  expect(await look(now, versions.next.steps)).toEqual(phone.seen);
});

test('a phone that loses signal and shuts the app halfway through the download still has the old version, whole', async ({ page, site, versions, phone, watch }) => {
  test.slow();
  await hasLiveVersion(page, versions, phone);
  // The new page is stored before the biggest file, which never finishes.
  const assets = join(versions.next.dist, 'assets');
  const biggest = readdirSync(assets).filter((f) => f.endsWith('.js')).sort((a, b) => statSync(join(assets, b)).size - statSync(join(assets, a)).size)[0]!;
  const asked = site.stick(new RegExp(biggest.replaceAll('.', '\\.')));
  watch.expected.push(new RegExp(`^request failed: \\S+/${biggest.replaceAll('.', '\\.')} `));
  site.publish(versions.next);
  await comeBack(page);
  await expect.poll(asked, SLOW).toBeGreaterThan(0);
  const newPage = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await caches.open(k)).keys()))).flat().filter((r) => r.url.includes('index.html')).length);
  expect(await newPage(), 'both versions’ pages are stored').toBe(2);
  await loseSignal(page, site);
  await kill(page);

  let again = await openAgain(page);
  await expectRunning(again, versions, 'live');
  await expect(ready(again)).toHaveCount(0);
  await expectAllKept(again, phone.kept);
  expect(await look(again, versions.live.steps)).toEqual(phone.seen);
  const since = await kept(again); // looking at a course is noted too

  // With a signal it picks up the new version after all.
  await again.context().setOffline(false);
  site.signal(true);
  site.stick(null);
  await again.close();
  again = await openAgain(again);
  await expect(async () => {
    await comeBack(again);
    await expect(ready(again)).toBeVisible();
  }).toPass(SLOW);
  await versions.live.steps.button(again, 'Update').tap();
  await expect.poll(() => running(again).catch(() => ''), SLOW).toBe(appFile(versions.next));
  await expectRunning(again, versions, 'next');
  await expectAllKept(again, since);
});

for (const ms of [0, 40, 150, 500]) {
  test(`a phone that kills the app ${ms} ms after Update is tapped loses nothing`, async ({ page, site, versions, phone, watch }) => {
    test.slow();
    watch.expected.push(/^request failed: /); // whatever it was in the middle of
    await hasLiveVersion(page, versions, phone);
    site.publish(versions.next);
    await comeBack(page);
    await expect(ready(page)).toBeVisible(SLOW);
    await loseSignal(page, site);
    await versions.live.steps.button(page, 'Update').tap();
    await page.waitForTimeout(ms);
    await kill(page);
    // Killed again while the new version opens for the first time and adds its tables.
    const first = await page.context().newPage();
    await first.goto('./', { waitUntil: 'commit' });
    await first.waitForTimeout(ms);
    await kill(first);

    const again = await openUntilNew(first, versions, phone.kept);
    expect(await look(again, versions.next.steps)).toEqual(phone.seen);
  });
}

test('with the app open twice, Update in one brings the other along', async ({ page, context, site, versions, phone }) => {
  test.slow();
  await hasLiveVersion(page, versions, phone);
  const other = await context.newPage();
  await other.goto('./');
  await expectRunning(other, versions, 'live');
  site.publish(versions.next);
  await comeBack(page);
  await comeBack(other);
  await expect(ready(page)).toBeVisible(SLOW);
  await expect(ready(other)).toBeVisible(SLOW);
  await page.bringToFront();
  await versions.live.steps.button(page, 'Update').tap();
  for (const p of [page, other]) {
    await expect.poll(() => running(p).catch(() => ''), SLOW).toBe(appFile(versions.next));
    await p.bringToFront();
    await expectRunning(p, versions, 'next');
    await expectAllKept(p, phone.kept);
  }
});

test('someone who already has the app sees nothing of the first screens or the hints, ever', async ({ page, site, versions, phone, watch }) => {
  test.slow();
  watch.expected.push(/GPU stall due to ReadPixels/);
  await hasLiveVersion(page, versions, phone);
  const known = await page.evaluate(() => localStorage.getItem('golf-caddie-welcome'));
  site.publish(versions.next);
  await comeBack(page);
  await expect(ready(page)).toBeVisible(SLOW);
  await versions.live.steps.button(page, 'Update').tap();
  await expect.poll(() => running(page).catch(() => ''), SLOW).toBe(appFile(versions.next));
  await expectRunning(page, versions, 'next');

  const asked: string[] = [];
  let sentAway = false;
  page.on('request', (r) => sentAway || asked.push(new URL(r.url()).pathname));
  const none = async (where: string) => {
    const words = await page.evaluate(() => document.body.innerText);
    expect(words, where).not.toMatch(/Set up my bag|Where do you play most|You’re ready|Home Screen first|Got it|What’s in your bag/i);
  };
  // Opened afresh, on every tab, and at the first screens' own addresses.
  for (const at of ['', '#play', '#shot', '#courses', '#bag', '#settings', '#welcome', '#welcome/course', '#welcome/ready', `#welcome/ready/${COURSE.id}`]) {
    await page.goto('about:blank');
    sentAway = at.startsWith('#welcome'); // nothing leads there, and it takes that file to send them on
    await page.goto(`./${at}`);
    await expect(page.getByRole('navigation')).toBeVisible(SLOW);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (at.startsWith('#welcome')) await expect(page).toHaveURL(/#play$/);
    await page.waitForTimeout(300);
    await none(at || 'opening the app');
  }
  await page.goto('about:blank');
  sentAway = false;
  // On the first few tees of a round, where someone new gets a hint.
  await page.goto(`./#play/practice/${COURSE.id}`);
  await versions.next.steps.button(page, 'Start practising').tap();
  for (const hole of [1, 2, 4, 5]) {
    if (hole > 1) {
      await page.getByRole('button', { name: /Choose another hole$/ }).tap();
      await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Hole ${hole},`) }).tap();
    }
    await expect(page.locator('.hole-sign')).toHaveText(String(hole));
    await expect(page.locator('button.advice-chance')).toBeVisible(SLOW);
    await page.waitForTimeout(500);
    await none(`hole ${hole}`);
  }
  expect(asked.filter((f) => /Welcome/i.test(f)), 'files only someone new needs').toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('golf-caddie-welcome'))).toEqual(known);
});

test('if the new version has to be withdrawn, going back to the old one keeps everything', async ({ page, site, versions, phone, watch }) => {
  test.slow();
  await hasLiveVersion(page, versions, phone);
  const sessions = async () => (await kept(page)).tables['golf-caddie/ranges'];
  let before: unknown[] | undefined;
  let has = phone.kept;
  for (const [to, from] of [['next', 'live'], ['live', 'next']] as const) {
    if (from === 'next') {
      await put(page, { ranges: [session('s')] });
      before = await sessions();
      // A live version that knows them too has to keep it like the rest.
      if (has.tables['golf-caddie/ranges']) has = { ...has, tables: { ...has.tables, 'golf-caddie/ranges': before! } };
    }
    site.publish(versions[to]);
    await comeBack(page);
    await expect(ready(page)).toBeVisible(SLOW);
    await versions[from].steps.button(page, 'Update').tap();
    await expect.poll(() => running(page).catch(() => ''), SLOW).toBe(appFile(versions[to]));
    await expectRunning(page, versions, to);
    await expectAllKept(page, has);
  }
  expect(await look(page, versions.live.steps)).toEqual(phone.seen);
  // What only the new version knows about would wait for it to come back.
  expect(before).toHaveLength(1);
  expect(await sessions()).toEqual(before);
});

// ---- Backups ----

const backupFile = (buffer: Buffer) => ({ name: 'golf-caddie-backup.json', mimeType: 'application/json', buffer });

test('a backup saved by the live version loads in this one, and all of it comes back', async ({ page, site, versions: { next }, phone }) => {
  test.slow();
  const s = next.steps;
  site.publish(next);
  await page.goto('./');
  await expect(nothingYet(page, s)).toBeVisible();
  await s.loadBackup(page, backupFile(phone.backup));
  await s.openTab(page, 'My bag');
  await expect(s.clubRow(page, 'Wānaka special')).toBeVisible();

  const now = await kept(page);
  for (const table of ['bags', 'clubs', 'scorecards', 'courseEdits', 'rounds', 'roundEvents']) {
    const before = phone.kept.tables[`golf-caddie/${table}`];
    if (before) expect(now.tables[`golf-caddie/${table}`], table).toEqual(before);
  }
  // This phone hasn't saved a backup itself yet.
  expect(now.tables['golf-caddie/settings']).toEqual([expect.objectContaining({ ...(phone.kept.tables['golf-caddie/settings']![0] as object), lastBackupAt: null })]);
  if (phone.seen.course) {
    // Courses aren't in backups, so this one is fetched again.
    await page.goto(`./#courses/${COURSE.id}`);
    await page.getByRole('button', { name: /^Download/ }).tap();
    await expect(page.getByRole('progressbar')).toHaveCount(0, SLOW);
  }
  // Nor is the last shot, or when a backup was saved.
  const inBackup = (seen: Seen) => ({ ...seen, shot: null, settings: { ...seen.settings, backup: null } });
  expect(inBackup(await look(page, s))).toEqual(inBackup(phone.seen));

  // Loading it again finds nothing to add.
  await s.openSettings(page, 'Backup');
  await s.loadBackup(page, backupFile(phone.backup));
  await expect(page.getByText('You already have everything in that backup.')).toBeVisible();
  expect((await kept(page)).tables['golf-caddie/clubs']).toEqual(phone.kept.tables['golf-caddie/clubs']);
});

test('a backup saved by this version is taken by the live one, or turned away with the reason', async ({ page, site, versions: { live, next }, phone }) => {
  test.slow();
  site.publish(next);
  await page.goto('./');
  await expect(nothingYet(page, next.steps)).toBeVisible();
  await next.steps.loadBackup(page, backupFile(phone.backup));
  await put(page, { ranges: [session('s')] });
  const { path } = await next.steps.saveBackup(page);
  const newer = readFileSync(path);

  site.publish(live);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await live.steps.wipePhone(page);
  expect(await running(page)).toBe(appFile(live));
  const empty = await kept(page);
  await live.steps.loadBackup(page, backupFile(newer));
  const version = (file: Buffer) => (JSON.parse(file.toString()) as { version: number }).version;
  if (version(newer) > version(phone.backup)) {
    await expect(page.getByRole('alert')).toContainText('newer version of the app');
    expect(await kept(page)).toEqual(empty);
    // A phone in use keeps what it has.
    await live.steps.loadBackup(page, backupFile(phone.backup));
    await live.steps.openTab(page, 'My bag');
    await expect(live.steps.clubRow(page, 'Wānaka special')).toBeVisible();
    await live.steps.openSettings(page, 'Backup');
    const mine = withoutFacts(await kept(page));
    await live.steps.loadBackup(page, backupFile(newer));
    await expect(page.getByRole('alert')).toContainText('newer version of the app');
    expect(withoutFacts(await kept(page))).toEqual(mine);
  } else {
    await live.steps.openTab(page, 'My bag');
    await expect(live.steps.clubRow(page, 'Wānaka special')).toBeVisible();
    expect((await kept(page)).tables['golf-caddie/clubs']).toEqual(phone.kept.tables['golf-caddie/clubs']);
  }
});
