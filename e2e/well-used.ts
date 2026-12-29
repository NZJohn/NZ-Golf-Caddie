/** A phone that has been used a lot, so every screen has something on it. */
import type { Page } from '@playwright/test';
import type { RoundEvent } from '../src/round/types.ts';
import { localFrame } from '../src/geo/geo.ts';
import { courseBag } from './bag.ts';
import { expect } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, putRounds, roundOf } from './play-steps.ts';
import { session } from './range-steps.ts';
import { season } from './season.ts';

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
export async function wellUsed(page: Page, settings: object = {}): Promise<void> {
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
