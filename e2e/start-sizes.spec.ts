/** The Play tab and setting up a round, on every size of screen and in every theme. */
import type { Page } from '@playwright/test';
import { forecast } from './forecast.ts';
import { button, expect, heading, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { putCourse } from './on-course.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const WANAKA = 'wanaka-golf-club';
const LONG = 'Millbrook - Remarkables 18 Course';
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const card = { id: 'c', courseId: 'x', loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 70, slope: 120, updatedAt: 1, holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 })) };
const holes = card.holes.map((h) => ({ key: `h${h.number}`, holeId: `h${h.number}`, lap: 1, number: h.number }));
const player = (id: string, name: string) => ({ id, name, me: id === 'p1', gender: 'men', cardId: 'c', handicapIndex: 12, courseHandicap: 12 });
const round = (id: string, change: object) => ({
  id, courseId: WANAKA, courseName: 'Wanaka Golf Club', holes, players: [player('p1', 'Rangi')], cards: [card], format: 'stableford', net: true, bagId: 'bag',
  competition: false, practice: false, startedAt: 1_798_000_000_000, finishedAt: 1_798_010_000_000, updatedAt: 1_798_010_000_000, ...change,
});
const RECORDS = {
  rounds: [
    round('now', { courseName: LONG, competition: true, startedAt: 1_798_400_000_000, finishedAt: null }),
    round('past', { players: ['Rangi', 'Bartholomew', 'Ana', 'Tui'].map((n, i) => player(`p${i + 1}`, n)) }),
    round('match', { courseName: LONG, format: 'match', competition: true, players: [player('p1', 'Rangi'), player('p2', 'Bartholomew')], startedAt: 1_797_000_000_000 }),
    round('none', { practice: true, startedAt: 1_796_000_000_000 }),
  ],
  roundEvents: ['past', 'match'].flatMap((roundId) =>
    holes.slice(0, 12).map((h, i) => ({ kind: 'score', hole: h.key, player: 'p1', score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false }, id: `${roundId}${i}`, roundId, n: i + 1, at: 1_798_000_000_000 + i })),
  ),
};
const open = async (page: Page, hash: string, title: string) => {
  await page.goto(`./#${hash}`);
  await expect(heading(page, title)).toBeVisible();
};

for (const [width, height, what] of [...SIZES, [412, 839, 'an ordinary Android phone']] as const) {
  test.describe(`${width}x${height}, ${what}`, () => {
    test.use({ viewport: { width, height } });
    for (const theme of ['light', 'dark', 'outdoor']) {
      test(`${theme}: nothing runs off the side, is too small, or is covered`, async ({ page, context, watch }, info) => {
        test.setTimeout(60_000);
        watch.expected.push(/Failed to load resource.*404/, /404.*\/photos\//);
        await forecast(context, watch, theme === 'dark' ? 'down' : { kmh: 38, gust: 60, from: 225 });
        await putCourse(page, WANAKA, { records: { settings: [{ id: 'app', activeBagId: 'bag', theme }] } });
        await open(page, 'play', 'Play');
        await page.reload();
        await check(page, 'Play, no rounds');
        await open(page, 'play/new', 'Which course?');
        await check(page, 'Which course');
        if (info.project.name === 'pixel' && width === 951 && theme === 'light') await shot(page, 'pick-951');
        await page.getByRole('searchbox').fill('queenstown');
        await check(page, 'Which course, searching');
        await open(page, `play/new/${WANAKA}`, 'Wanaka Golf Club');
        await expect(page.getByRole('button', { name: /^Start round/ })).toBeInViewport({ ratio: 1 });
        await turn(page, 'Competition round', true);
        for (let i = 0; i < 3; i++) {
          await button(page, 'Add a player').tap();
          await check(page, 'A new player');
          await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Bartholomew-Alexander Mac');
          await page.getByRole('dialog').getByRole('textbox', { name: 'Handicap index' }).fill('9.4');
          await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
        }
        await turn(page, 'Count handicaps', true);
        await page.getByRole('combobox', { name: 'Format' }).selectOption('ambrose');
        await standAt(context, [169.141, -44.697], 30);
        await check(page, 'Setting up a round');
        if (info.project.name === 'pixel' && ((width === 320 && theme === 'outdoor') || (width === 951 && theme !== 'dark') || (width === 852 && theme === 'dark'))) await shot(page, `setup-${width}-${theme}`);

        // Rounds of every kind on the list.
        await putCourse(page, WANAKA, { records: { ...RECORDS, settings: [{ id: 'app', activeBagId: 'bag', theme }] } });
        await open(page, 'play', 'Play');
        await expect(page.getByText('36 pts')).toBeVisible();
        await check(page, 'Play, with rounds');
        if (info.project.name === 'pixel' && ((width === 320 && theme === 'outdoor') || (width === 951 && theme !== 'dark') || (width === 390 && theme === 'dark'))) await shot(page, `rounds-${width}-${theme}`);
      });
    }

    test('all five tabs have room for their names', async ({ page }) => {
      await putCourse(page, WANAKA);
      // Also with letters a fifth bigger, as someone with weak eyes may have them.
      for (const bigger of [1, 1.2]) {
        const tight = await page.evaluate((k) => {
          return [...document.querySelectorAll<HTMLElement>('.tabs a')].flatMap((a) => {
            a.style.fontSize = '';
            a.style.fontSize = `${parseFloat(getComputedStyle(a).fontSize) * k}px`;
            const words = document.createRange();
            words.selectNodeContents(a.lastChild!);
            const [w, box] = [words.getBoundingClientRect(), a.getBoundingClientRect()];
            return w.left < box.left || w.right > box.right || w.height > 24 ? [`${a.textContent} ${Math.round(w.width)} in ${Math.round(box.width)}`] : [];
          });
        }, bigger);
        expect(tight, `${bigger} times the size`).toEqual([]);
      }
    });
  });
}
