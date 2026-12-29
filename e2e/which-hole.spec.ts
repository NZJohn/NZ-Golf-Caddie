/** Which hole a shot is saved on, for people who close the score with the cross and tee off, as plenty will. */
import { distanceM, type LngLat } from '../src/geo/geo.ts';
import type { RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { CLUBS, courseOf, Golfer, nineInTheMorning, savedRounds } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { putCourse } from './on-course.ts';
import { eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';

test.use({ board: 'full' });
test.use({ deviceScaleFactor: 1 });
const near = (p: LngLat, east: number, north: number): LngLat => [p[0] + east / 79_000, p[1] + north / 111_200];
const shotsOn = (events: RoundEvent[], hole: string) => events.filter((e) => e.kind === 'shot' && e.shot.hole === hole).length;

test('closing the score with the cross doesn’t leave the round behind on the last hole', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough for a walk');
  test.setTimeout(240_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch, { kmh: 14, from: 300 });
  const course = courseOf('wanaka-golf-club');
  const tee = (n: number) => near(course.pack.holes.find((h) => h.number === n)!.line[0]!, 1, 1);
  const outing = await Outing.begin(page, tee(1), nineInTheMorning(), { accuracyM: 5, seed: 7, every: 2 });
  await putCourse(page, course.id, { photo: true, records: { clubs: CLUBS } });
  await page.goto('./#play');
  await page.reload();
  await page.getByRole('main').getByRole('link', { name: /naka Golf Club/ }).first().tap();
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
  const { holes } = (await savedRounds(page)).rounds[0]!;
  const g = new Golfer(page, outing, course, holes, 'closes things');
  await page.locator('.map[data-ready]').waitFor();
  await outing.walkTo(near(tee(1), 2, 2));
  const cross = () => g.scoreSheet.getByRole('button', { name: 'Close', exact: true }).tap();

  // A score tapped, and then the cross. That is a finished hole, so the app is on the 2nd by the time they are on its tee.
  await g.playHole(holes[0]!);
  await g.leaveGreen(near(tee(2), 0, 0));
  await g.scoreSheet.getByRole('group', { name: 'Score for You' }).getByRole('button', { name: /^5/ }).tap();
  await cross();
  await outing.stand(25);
  await g.showing(holes[1]!);

  // The cross with nothing tapped, on the green and again on the next tee. Then the tee shot, which has to say where it is.
  const second = await g.playHole(holes[1]!);
  await g.leaveGreen(near(tee(3), 0, 0));
  await cross();
  for (let i = 0; i < 4 && !(await g.scoreSheet.isVisible()); i++) await outing.stand(5);
  if (await g.scoreSheet.isVisible()) await cross();
  await outing.stand(10);
  await g.markButton.tap();
  const ask = page.getByRole('dialog', { name: 'Which hole is this shot on?' });
  await expect(ask).toContainText('You look to be on hole 3, and the app is on hole 2.');
  await settled(page);
  await shot(page, 'which-hole');
  expect(shotsOn(await eventsOf(page), holes[1]!.key), 'nothing is saved until they say').toBe(second.balls.length);
  await page.waitForTimeout(700); // no second tap of a double one
  await ask.getByRole('button', { name: 'Hole 3', exact: true }).tap();
  await g.showing(holes[2]!);
  await expect(g.markButton).toContainText(/Mark shot\s*2/);
  const events = await eventsOf(page);
  expect(shotsOn(events, holes[1]!.key)).toBe(second.balls.length);
  expect(events.filter((e) => e.kind === 'shot').at(-1)).toMatchObject({ shot: { hole: holes[2]!.key, lie: 'tee' } });
  const where = (events.filter((e) => e.kind === 'shot').at(-1) as Extract<RoundEvent, { kind: 'shot' }>).shot.from;
  expect(distanceM(where, tee(3))).toBeLessThan(20);

  // Up the 3rd nobody is asked anything more.
  await outing.walkTo(g.hit(holes[2]!));
  await outing.stand(15);
  await g.markButton.tap();
  await expect(g.markButton).toContainText(/Mark shot\s*3/);
  await expect(ask).toHaveCount(0);
});

test('with no GPS, a shot marked on a hole that has a score asks where it is', async ({ page, context, watch }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  const round = roundOf('now');
  const [first, second] = round.holes as [(typeof round.holes)[0], (typeof round.holes)[0]];
  await putRounds(page, [round], [{ kind: 'score', hole: first.key, player: 'me', score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false }, id: 'e1', roundId: 'now', n: 1, at: round.startedAt + 60_000 }]);
  await page.goto('./#play/now');
  await page.reload();
  const mark = page.locator('.round-do .mark');
  await mark.tap();
  const ask = page.getByRole('dialog', { name: 'Which hole is this shot on?' });
  await expect(ask).toContainText('Hole 1 has a score already.');
  await page.waitForTimeout(700);
  await button(page, 'Cancel').tap();
  await expect(ask).toHaveCount(0);
  expect(await eventsOf(page)).toHaveLength(1);
  // Put away without looking, and closed by the phone. The question is still there, and so is the shot.
  await page.waitForTimeout(1300);
  await mark.tap();
  await expect(ask).toBeVisible();
  await page.reload();
  await expect(ask).toContainText('Hole 1 has a score already.');
  await ask.getByRole('button', { name: 'Hole 2', exact: true }).tap();
  await expect(page.locator('.map-screen.round')).toHaveAttribute('data-hole', second.key);
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { hole: second.key, lie: 'tee' } });
});
