/** Rounds put straight onto the phone, and reading back what is kept of them. */
import type { Page } from '@playwright/test';
import { courseBag } from './bag.ts';
import { isRound, isRoundEvent } from '../src/round/check.ts';
import type { Round, RoundEvent } from '../src/round/types.ts';
import { holeOf, packOf, putCourse } from './on-course.ts';

export const COURSE = 'queenstown-golf-club';

export { courseBag };
/** A round over every hole of a course, for one player, with a card. */
export function roundOf(id: string, more: Partial<Round> = {}): Round {
  const pack = packOf(COURSE);
  const holes = Array.from({ length: 18 }, (_, i) => holeOf(COURSE, i + 1));
  const at = Date.now() - 3_600_000;
  return {
    id, courseId: COURSE, courseName: pack.name,
    holes: holes.map((h, i) => ({ key: h.id, holeId: h.id, lap: 1 as const, number: i + 1 })),
    players: [{ id: 'me', name: 'Me', me: true, gender: 'men', cardId: 'white', handicapIndex: 18, courseHandicap: 18 }],
    cards: [{ id: 'white', courseId: COURSE, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 70, slope: 120, updatedAt: 1, holes: holes.map((_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 + i })) }],
    format: 'stroke', net: true, bagId: 'bag', competition: false, practice: false, startedAt: at, finishedAt: null, updatedAt: at, ...more,
  };
}

/** Every row of a table. */
export const rows = <T>(page: Page, table: string): Promise<T[]> =>
  page.evaluate(
    (name) =>
      new Promise<never[]>((ok, no) => {
        const open = indexedDB.open('golf-caddie');
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const ask = open.result.transaction(name).objectStore(name).getAll();
          ask.onsuccess = () => (open.result.close(), ok(ask.result as never[]));
          ask.onerror = () => no(ask.error);
        };
      }),
    table,
  );
/** Every one has to be fit for a backup as well: one that isn't would make the whole file unreadable. */
export async function eventsOf(page: Page, round?: string): Promise<RoundEvent[]> {
  const events = (await rows<RoundEvent>(page, 'roundEvents')).filter((e) => !round || e.roundId === round).sort((a, b) => a.n - b.n);
  const odd = events.filter((e) => !isRoundEvent(JSON.parse(JSON.stringify(e))));
  if (odd.length) throw new Error(`A backup with this in it couldn’t be read: ${JSON.stringify(odd[0])}`);
  return events;
}
export async function theRound(page: Page): Promise<Round> {
  const round = (await rows<Round>(page, 'rounds')).sort((a, b) => b.startedAt - a.startedAt)[0]!;
  if (!isRound(JSON.parse(JSON.stringify(round)))) throw new Error(`A backup with this in it couldn’t be read: ${JSON.stringify(round)}`);
  return round;
}

/** A golfer with a full bag and the course on the phone, and these rounds. */
export async function putRounds(page: Page, rounds: Round[], events: RoundEvent[] = [], records: Record<string, object[]> = {}): Promise<void> {
  await putCourse(page, COURSE, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo' }], rounds, roundEvents: events, ...records } });
}
