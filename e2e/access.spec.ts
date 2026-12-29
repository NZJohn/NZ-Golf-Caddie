/**
 * Easy to see, hear and work, by numbers, on every screen: goes to every address and taps what there is to tap, and checks how
 * letters stand out, what a screen reader is told, the keyboard, and words that break or are cut off when the phone's text is large.
 */
import type { Page } from '@playwright/test';
import type { RoundEvent } from '../src/round/types.ts';
import { localFrame } from '../src/geo/geo.ts';
import { cut, faint, heard, loose, tabbing, textSize } from './access.ts';
import { courseBag } from './bag.ts';
import { PLACES, walk } from './everywhere.ts';
import { forecast } from './forecast.ts';
import { expect, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, putRounds, roundOf } from './play-steps.ts';
import { session } from './range-steps.ts';
import { season } from './season.ts';
import { faults } from './sizes.ts';

const THEN = Date.now() - 30 * 86_400_000;
/** Four players, with every sort of score a card can show. */
const four = ['Me', 'Hana', 'Wiremu', 'Jo'].map((name, i) => ({ id: i ? `p${i}` : 'me', name, me: !i, gender: 'men' as const, cardId: 'white', handicapIndex: 18 - i * 7, courseHandicap: 18 - i * 7 }));
const scores = (round: string, holes: number, at: number): RoundEvent[] =>
  Array.from({ length: holes }, (_, h) => h).flatMap((h) =>
    four.map((p, i): RoundEvent => {
      const strokes = [3, 4, 5, 6, 2, 7, 4, 3][(h * 3 + i) % 8]!;
      const up = (h + i) % 11 === 5;
      return { kind: 'score', id: `${round}${h}${i}`, roundId: round, n: h * 4 + i + 1, at: at + h * 4 + i, hole: holeOf(COURSE, h + 1).id, player: p.id, score: { strokes: up ? null : strokes, putts: up ? null : 2, penalties: h % 5 ? 0 : 1, pickedUp: up } };
    }),
  );

/** A well used phone: a season of rounds, one being played from the fairway, sessions at the range, and the weather. */
async function wellUsed(page: Page, settings: object = {}): Promise<void> {
  const context = page.context();
  const h = holeOf(COURSE, 3);
  const f = localFrame(h.green.centre);
  const p = f.toXY(h.line[0]!);
  const d = Math.hypot(...p);
  const here = f.toLngLat([(p[0] * 130) / d, (p[1] * 130) / d]);
  await standAt(context, here);
  const s = season(24, 'access', { courses: [COURSE] });
  const drive: RoundEvent = {
    kind: 'shot', id: 'drive', roundId: 'now', n: 100, at: Date.now() - 60_000,
    shot: { id: 's1', hole: h.id, from: h.line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
  };
  await putRounds(
    page,
    [...s.rounds, roundOf('old', { startedAt: THEN, finishedAt: THEN + 900, updatedAt: THEN + 900, players: four }), roundOf('chair', { startedAt: 2, practice: true }), roundOf('now', { players: four })],
    [...s.events, ...scores('old', 18, THEN), { kind: 'finish', id: 'oldend', roundId: 'old', n: 900, at: THEN + 900 }, ...scores('now', 2, Date.now() - 900_000), { kind: 'goto', why: 'player', id: 'to3', roundId: 'now', n: 90, at: Date.now() - 100_000, hole: h.id }, drive],
    {
      clubs: courseBag(),
      bags: [{ id: 'bag', name: 'My bag', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 }],
      settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }],
      ranges: [session('now', { finishedAt: null }), session('old', { startedAt: 5 })],
    },
  );
  await page.goto('./#play/now');
  await page.reload();
  await expect(page.locator('[data-hole]')).toBeVisible();
  await expect(page.locator('button.advice-chance')).toBeVisible({ timeout: 15_000 });
}

/** Calls this at the top, and again a screen further down until there is no more. */
async function down(page: Page, look: () => Promise<void>): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await look();
    const more = await page.evaluate(() => {
      const parts = [...document.querySelectorAll('dialog[open]')].pop() ? [[...document.querySelectorAll('dialog[open]')].pop()!] : [document.scrollingElement!, ...document.querySelectorAll('.hole-scroll, .panes > div, .ed-body, .card-page')];
      let moved = false;
      for (const el of parts) {
        const was = el.scrollTop;
        el.scrollTop += el.clientHeight * 0.7;
        if (el.scrollTop > was + 8) moved = true;
      }
      return moved;
    });
    if (!more) return;
    await page.waitForTimeout(60);
  }
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(async ({ watch, context }) => {
  test.skip(test.info().project.name !== 'pixel', 'The same browser either way');
  watch.expected.push(/GPU stall due to ReadPixels/, /photo/, /404/);
  await forecast(context, watch, { kmh: 25, from: 200 });
});

const log = (kind: string, found: Map<string, string>) => {
  for (const [fault, where] of found) console.log(`FAULT|${kind}|${where}|${fault}`);
  console.log(`COUNT|${kind}|${found.size}`);
};
for (const [area, places] of Object.entries(PLACES)) {
  for (const theme of ['light', 'dark', 'outdoor'] as const) {
    test(`${area}, ${theme}: letters and icons stand out`, async ({ page }) => {
      test.setTimeout(600_000);
      await wellUsed(page, { theme });
      const found = new Map<string, string>();
      const steps = await walk(page, places, false, (where) => down(page, async () => (await faint(page)).forEach((f) => found.has(f) || found.set(f, where))));
      log(`contrast ${theme} ${area}`, found);
      expect(steps.length).toBeGreaterThan(0);
    });
  }
  test(`${area}: what a screen reader is told, and words that break`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const names = new Map<string, string>();
    const breaks = new Map<string, string>();
    await walk(page, places, true, async (where) => {
      const { faults, order } = await heard(page);
      faults.forEach((f) => names.has(f) || names.set(f, where));
      if (!where.includes('>')) console.log(`HEARD|${where}|${order.join(' / ').slice(0, 6000)}`);
      (await loose(page)).forEach((f) => breaks.has(f) || breaks.set(f, where));
    });
    log(`names ${area}`, names);
    log(`breaks ${area}`, breaks);
  });
  test(`${area}: the keyboard`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await walk(page, places, false, async (where) => (await tabbing(page)).forEach((f) => found.has(f) || found.set(f, where)));
    log(`keyboard ${area}`, found);
  });
  test(`${area}: twice the text`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await textSize(page, 2);
    await expect(page.locator('body')).toHaveCSS('font-size', '34px');
    await walk(page, places, false, async (where) => [...(await cut(page)), ...(await faults(page))].forEach((f) => found.has(f) || found.set(f, where)));
    log(`large ${area}`, found);
  });
}
