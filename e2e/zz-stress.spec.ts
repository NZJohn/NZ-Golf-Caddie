/** TEMPORARY: the same nine twice round with other GPS errors and no map, to look for what only goes wrong now and then. */
import { nineInTheMorning, CLUBS, courseOf, Golfer, savedRounds } from './golf-round.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, test } from './golfer.ts';
import { Outing } from './gps/outing.ts';
import { putCourse } from './on-course.ts';
import type { LngLat } from '../src/geo/geo.ts';
const near = (p: LngLat, east: number, north: number): LngLat => [p[0] + east / 79_000, p[1] + north / 111_200];
for (const seed of [21, 1, 2, 3]) {
  test(`seed ${seed}`, async ({ page, context, watch }) => {
    test.setTimeout(400_000);
    page.setDefaultTimeout(10_000);
    watch.expected.push(/./);
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...a: unknown[]) {
        return /webgl/.test(kind) ? null : (real as (...x: unknown[]) => unknown).call(this, kind, ...a);
      } as never;
    });
    await forecast(context, watch);
    const course = courseOf('frankton-golf-centre');
    const s = seed + (test.info().project.name === 'pixel' ? 100 : 0);
    const first = course.pack.holes.find((h) => h.number === 1)!.line[0]!;
    const outing = await Outing.begin(page, near(first, 20, 15), nineInTheMorning(), { accuracyM: 7, speed: false, seed: s });
    await putCourse(page, course.id, { records: { clubs: CLUBS } });
    await page.goto('./#play/new/frankton-golf-centre');
    await page.reload();
    await choose(page, 'Holes', '18, twice round');
    await page.getByRole('button', { name: /^Start round/ }).tap();
    await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
    const { holes } = (await savedRounds(page)).rounds[0]!;
    const g = new Golfer(page, outing, course, holes, `twice round${s === 21 ? '' : s}`);
    await outing.walkTo(near(first, 1, 1));
    for (const [i, h] of holes.entries()) {
      const now = await g.playHole(h);
      const next = holes[i + 1];
      await g.leaveGreen(next ? near(g.mapHole(next).line[0]!, -1, 1) : near(outing.at, 50, 50));
      await g.checkScore(now);
      await button(page, next ? 'Save, next hole' : 'Save').tap();
      if (next) await g.showing(next);
    }
    console.log(`Seed ${s} waited`, g.waited.join(' '), 'corrected', g.corrected.join(' '));
  });
}
