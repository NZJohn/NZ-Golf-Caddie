/**
 * The steps a golfer takes, in one place. If a screen changes, only this file should need to.
 */
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { PORT } from './site.ts';

/** What the golfer in these tests knows about their game. Everything else is an estimate. */
export const KNOWN = { Driver: 200, '7-iron': 130, 'Pitching wedge': 95 } as const;
/** The clubs already ticked on the first screen. */
export const USUAL = [
  'Driver', '3-wood', '4-hybrid', '5-iron', '6-iron', '7-iron', '8-iron', '9-iron', 'Pitching wedge', 'Gap wedge', 'Sand wedge', 'Putter',
];
/** Longest first. */
export const HITTERS = USUAL.filter((c) => c !== 'Putter');

interface Watch {
  /** Problems this test causes on purpose. */
  expected: RegExp[];
}

/**
 * Every test also fails if anything goes wrong behind the scenes: a console error, a page error,
 * a failed or missing file, or a request to any computer but our own.
 */
export const test = base.extend<{ watch: Watch; board: 'full' | null }>({
  /** The round screen starts with its small board, as it does for everyone. 'full' is for tests about what is on the whole one. */
  board: [null, { option: true }],
  context: async ({ context, board }, use) => {
    if (board)
      await context.addInitScript(() => {
        try {
          if (localStorage.getItem('golf-caddie-big-map') === null) localStorage.setItem('golf-caddie-big-map', '0');
        } catch {
          // An empty page, before the app is opened, has no storage.
        }
      });
    await use(context);
  },
  watch: [
    async ({ context }, use) => {
      const problems: string[] = [];
      context.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') problems.push(`console ${m.type()}: ${m.text()}`);
      });
      context.on('weberror', (e) => problems.push(`page error: ${e.error().message}`));
      context.on('request', (r) => {
        const url = new URL(r.url());
        if (/^(https?|wss?):$/.test(url.protocol) && url.host !== `localhost:${PORT}`) problems.push(`request to another host: ${url.host}`);
      });
      context.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
      context.on('response', (r) => {
        if (r.status() >= 400) problems.push(`${r.status()}: ${r.url()}`);
      });
      const watch: Watch = { expected: [] };
      await use(watch);
      expect(problems.filter((p) => !watch.expected.some((e) => e.test(p))), 'problems behind the scenes').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });
export const heading = (page: Page, name: string): Locator => page.getByRole('heading', { name, exact: true, level: 1 });

/** Says what the ball is on, when the app has it wrong. The board says it in a few words, and a tap there has the rest. */
export async function onLie(page: Page, lie: string): Promise<void> {
  await page.locator('.lie-now').tap();
  await page.getByRole('dialog').getByRole('button', { name: lie, exact: true }).tap();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

/** Wait for anything sliding or fading to finish. */
export const settled = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
/** Put a thumb on this spot, whatever turns out to be on top there. */
async function tapOn(page: Page, target: Locator): Promise<void> {
  await settled(page);
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
/** Tap the words, as a golfer would, then check the right one lit up. */
export async function choose(page: Page, group: string, option: string): Promise<void> {
  const choices = page.getByRole('group', { name: group, exact: true });
  await tapOn(page, choices.getByText(option, { exact: true }));
  await expect(choices.getByRole('radio', { name: option, exact: true })).toBeChecked();
}
export async function turn(page: Page, name: string, on: boolean): Promise<void> {
  const box = page.getByRole('switch', { name });
  if ((await box.isChecked()) !== on) await tapOn(page, box.locator('..').getByText(name).first());
  await expect(box).toBeChecked({ checked: on });
}
export async function press(target: Locator, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await target.tap();
}
/** Hold a finger down, for real, through the browser's own touch input: for a time, or until something happens. */
export async function hold(page: Page, target: Locator, until: number | (() => Promise<void>)): Promise<void> {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  if (typeof until === 'number') await page.waitForTimeout(until);
  else await until();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
/** Slide a thumb up the screen from the middle of something, to scroll the page. */
export async function scrollFrom(page: Page, target: Locator): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 15; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 10 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  expect(await page.evaluate(() => window.scrollY), 'the page scrolled').toBeGreaterThan(50);
}

// ---- Getting started ----

export const carryBox = (page: Page, club: string): Locator => page.getByRole('textbox', { name: `${club} carry` });
/** The very first screen, on a phone with nothing in it. */
export const firstScreen = (page: Page): Locator => heading(page, 'NZ Golf Caddie');
/** On to the clubs, from there or from anywhere later on. */
export async function pastFirst(page: Page): Promise<void> {
  const begin = page.getByRole('button', { name: /^Set up my bag/ });
  await expect(begin.or(button(page, 'Next'))).toBeVisible();
  if (await begin.isVisible()) await begin.tap();
  await expect(button(page, 'Next')).toBeVisible();
}
/** After Done, someone new is asked where they play and shown what is next. Past all that, to the bag. */
export async function pastRest(page: Page): Promise<void> {
  const here = page.getByRole('heading', { level: 1, name: /^(My bag|Where do you play most\?)$/ });
  await expect(here.first()).toBeVisible();
  if ((await here.first().innerText()) !== 'My bag') {
    await page.getByRole('link', { name: 'Skip', exact: true }).tap();
    await expect(heading(page, 'You’re ready')).toBeVisible();
    await button(page, 'Done').tap();
    await expect(heading(page, 'Play')).toBeVisible();
    await openTab(page, 'My bag');
  }
  await expect(heading(page, 'My bag')).toBeVisible();
}
/** First run, as a golfer would do it: keep the usual clubs, type three distances, Done. */
export async function setUp(page: Page): Promise<void> {
  await page.goto('./');
  await fillSetup(page, KNOWN);
}
export async function fillSetup(page: Page, known: Record<string, number>): Promise<void> {
  await pastFirst(page);
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(known)) await carryBox(page, club).fill(String(metres));
  await button(page, 'Done').tap();
  await pastRest(page);
  await expect(clubRow(page, 'Sand wedge')).toContainText('Estimate');
}

export type Tab = 'Shot' | 'My bag' | 'Settings';
export const tab = (page: Page, name: Tab): Locator => page.getByRole('navigation').getByRole('link', { name });
export async function openTab(page: Page, name: Tab): Promise<void> {
  await tab(page, name).tap();
  await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
}

// ---- Shot ----

const CLUB_NAME = /^(Driver|\d+-(wood|hybrid|iron)|(Pitching|Gap|Sand|Lob) wedge)$/;
const answerLine = (page: Page, text: RegExp): Locator => page.getByRole('main').getByRole('paragraph').filter({ hasText: text });
/** The big club name. */
export const bestClub = (page: Page): Locator => answerLine(page, CLUB_NAME).first();
/** "Full swing. Aim 4 m left." */
export const swingLine = (page: Page): Locator => answerLine(page, /swing\. Aim /);
/** "128 m, plays 141 Uphill 6 m and into the wind." */
export const playsLine = (page: Page): Locator => answerLine(page, /^\d+\s(m|yd)/);
/** The recommended club and the ones either side, with where each would finish. */
export const optionRow = (page: Page, club: string): Locator =>
  page.getByRole('main').getByRole('listitem').filter({ hasText: new RegExp(`^${escape(club)}.*(past|short|right on it)$`, 's') });
export const outOfReach = (page: Page): Locator => page.getByText(/out of reach/i);
export const tooClose = (page: Page): Locator => page.getByText(/too close for any of your swings|shorter than any swing/i);
export const plays = async (page: Page): Promise<number> => Number(/plays (\d+)/.exec(await playsLine(page).innerText())?.[1]);

export const more = (page: Page, name: string): Locator => button(page, `More ${name}`);
export const less = (page: Page, name: string): Locator => button(page, `Less ${name}`);
export const distanceBox = (page: Page): Locator => page.getByRole('textbox', { name: 'Distance' });
export const readout = (page: Page, name: string): Locator => page.getByRole('group', { name, exact: true }).getByRole('status');
export const windRing = (page: Page): Locator => page.getByRole('slider', { name: 'Where the wind comes from' });

export async function typeDistance(page: Page, n: number): Promise<void> {
  // The controls move a little when the first answer comes up, so wait to see it, as a golfer would.
  await expect(page.getByRole('main').first()).toContainText(/plays \d|reach|too close|no clubs/i);
  await distanceBox(page).tap();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(String(n));
  await page.keyboard.press('Enter');
  await expect(distanceBox(page)).toHaveValue(String(n));
}
/** Tap the wind ring where the wind comes from: 0 is the flag, 90 is the right-hand side. */
export async function tapRing(page: Page, degrees: number): Promise<void> {
  const box = (await windRing(page).boundingBox())!;
  const a = (degrees * Math.PI) / 180;
  const r = box.width * 0.4;
  await windRing(page).tap({ position: { x: box.width / 2 + r * Math.sin(a), y: box.height / 2 - r * Math.cos(a) } });
}
const sheet = (page: Page, name: string): Locator => page.getByRole('dialog', { name, exact: true });
export async function closeSheet(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
export async function openGroundAndAir(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Ground and air/ }).tap();
  await expect(sheet(page, 'Ground and air')).toBeVisible();
}
/** Judge clubs by where they land, so a club's own carry is the exact answer. */
export async function landAtTarget(page: Page): Promise<void> {
  await openGroundAndAir(page);
  await choose(page, 'I want it to', 'Land at target');
  await closeSheet(page);
}
export async function openWorking(page: Page): Promise<Locator> {
  await button(page, 'Show the working').tap();
  await expect(sheet(page, 'Show the working')).toBeVisible();
  return sheet(page, 'Show the working');
}
/** A figure in the working, by the words beside it. */
export async function workingFigure(page: Page, label: string): Promise<number> {
  const text = await sheet(page, 'Show the working').innerText();
  const found = new RegExp(`^${escape(label)}\\s*(?:Estimate\\s*)?\\n\\s*([+−±]?)(\\d+)`, 'm').exec(text);
  if (!found) throw new Error(`No figure for ${label} in: ${text}`);
  return Number(found[2]) * (found[1] === '−' ? -1 : 1);
}

// ---- My bag ----

export const clubRow = (page: Page, name: string): Locator =>
  page.getByRole('main').getByRole('link', { name: new RegExp(`^${escape(name)}\\b`) });

export interface Row {
  name: string;
  carry: number | null;
  unit: string | null;
  estimate: boolean;
  inBag: boolean;
}
/** The list on My bag as a golfer reads it. */
export async function readBag(page: Page): Promise<Row[]> {
  await expect(heading(page, 'My bag')).toBeVisible();
  const rows = await page.getByRole('main').first().locator('a.club').allInnerTexts();
  return rows.map((text) => {
    const carry = /(\d+)\s*(m|yd)\s*$/.exec(text);
    return {
      name: text.trim().split('\n')[0]!.trim(),
      carry: carry ? Number(carry[1]) : null,
      unit: carry ? carry[2]! : null,
      estimate: /estimate/i.test(text),
      inBag: !/not in the bag/i.test(text),
    };
  });
}
export const addClubLink = (page: Page): Locator => page.getByRole('link', { name: 'Add a club' });
export async function startMoving(page: Page): Promise<void> {
  await button(page, 'Edit').tap();
}
export async function stopMoving(page: Page): Promise<void> {
  await button(page, 'Done').tap();
}
export async function showView(page: Page, view: 'Clubs' | 'Gaps' | 'Flights'): Promise<void> {
  await choose(page, 'Show', view);
}
export async function openTable(page: Page): Promise<Locator> {
  await page.getByText('Show as a table').tap();
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  return table;
}
/** One figure for the picked club on Gaps or Flights, such as "Carry" or "High point". */
export const fact = (page: Page, term: string): Locator =>
  page.getByRole('main').getByRole('term').filter({ hasText: new RegExp(`^${escape(term)}`) }).locator('xpath=following-sibling::dd');

// ---- Club editor ----

export async function editClub(page: Page, name: string): Promise<void> {
  await clubRow(page, name).tap();
  await expect(heading(page, name)).toBeVisible();
}
export const editorCarry = (page: Page): Locator => page.getByRole('textbox', { name: /^Carry/ });
export async function save(page: Page): Promise<void> {
  await button(page, 'Save').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
}
export async function removeClub(page: Page, name: string): Promise<void> {
  await editClub(page, name);
  await button(page, `Remove ${name}`).tap();
  await expect(heading(page, 'My bag')).toBeVisible();
  await expect(clubRow(page, name)).toHaveCount(0);
}
/** Leave the editor without saving. */
export async function cancelEdit(page: Page): Promise<void> {
  await button(page, 'Cancel').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
}
export const notSaved = (page: Page, club: string): Locator => page.getByText(`${club} wasn’t saved.`);

// ---- Settings ----

export type SettingsPage = 'Player and bag' | 'Wind' | 'Backup' | 'Help' | 'Phone check' | 'About the numbers';
export async function openSettings(page: Page, part?: SettingsPage): Promise<void> {
  await openTab(page, 'Settings');
  await expect(heading(page, 'Settings')).toBeVisible();
  if (!part) return;
  await page.getByRole('main').getByRole('link', { name: new RegExp(`^${escape(part)}`) }).tap();
  await expect(heading(page, part)).toBeVisible();
}
const deleteQuestion = (page: Page, name: string): Locator => page.getByRole('alertdialog', { name: `Delete ${name}?` });
/** From Player and bag. */
export async function deleteThisBag(page: Page, name: string): Promise<void> {
  await button(page, `Delete ${name}`).tap();
  await deleteQuestion(page, name).getByRole('button', { name: 'Delete' }).tap();
}
export async function askThenKeepThisBag(page: Page, name: string): Promise<void> {
  await button(page, `Delete ${name}`).tap();
  await deleteQuestion(page, name).getByRole('button', { name: 'Cancel' }).tap();
  await expect(deleteQuestion(page, name)).toHaveCount(0);
}
export async function useBag(page: Page, name: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Bag in use' }).selectOption(name);
}

/** Save a backup and return the file. From anywhere. */
export async function saveBackup(page: Page): Promise<{ name: string; path: string }> {
  await openSettings(page, 'Backup');
  const downloading = page.waitForEvent('download');
  await button(page, 'Save a backup').tap();
  const download = await downloading;
  return { name: download.suggestedFilename(), path: await download.path() };
}
type Upload = string | { name: string; mimeType: string; buffer: Buffer };
export async function loadBackup(page: Page, file: Upload): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await button(page, 'Load a backup').tap();
  await (await choosing).setFiles(file);
}
/** What "clear browsing data" or a lost phone does. */
export async function wipePhone(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', { origin: new URL(page.url()).origin, storageTypes: 'all' });
  await cdp.detach();
  await page.goto('about:blank');
  await page.goto('./');
  await expect(firstScreen(page)).toBeVisible();
}

// ---- Unfolded phones and phones on their side ----

/** Side by side, each half is a screen of its own. */
export const half = (page: Page, side: 'left' | 'right'): Locator => page.getByRole('main').nth(side === 'left' ? 0 : 1);

/** Yards are 0.9144 m. */
export const yards = (metres: number): number => Math.round(metres / 0.9144);
