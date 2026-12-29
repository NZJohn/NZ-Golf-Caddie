/** How the player has gone on the holes of one course before, for the hole being played. Kept small, because it is wanted in the middle of a round. */
import { useEffect, useMemo, useState } from 'react';
import { holeHistory, type HoleHistory, type Played } from '../stats/summary.ts';
import { useCompetition } from './competition.ts';
import { db } from './db.ts';
import { makeAll } from './stats.ts';

let kept: { courseId: string; from: string; rounds: Played[] } | null = null;
/** The club comes first when a hole opens. This can wait. */
const WAIT_MS = 1200;
/** Read a few at a time, so the screen never sticks. */
const AT_ONCE = 10;

export async function pastOn(courseId: string): Promise<Played[]> {
  await makeAll();
  // Changes when any round's facts do, and is quick to read.
  const from = (await db.roundFacts.orderBy('[id+madeFrom]').keys()).join();
  if (kept?.courseId === courseId && kept.from === from) return kept.rounds;
  const ids = (await db.rounds.filter((r) => r.courseId === courseId && r.finishedAt !== null && !r.practice).primaryKeys()) as string[];
  const rounds: Played[] = [];
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    for (const row of await db.roundFacts.bulkGet(ids.slice(i, i + AT_ONCE))) {
      if (!row?.facts) continue;
      const { format, startedAt, holes } = row.facts;
      rounds.push({ courseId, format, startedAt, holes: holes.map(({ holeId, par, strokes, pickedUp }) => ({ holeId, par, strokes, pickedUp })) });
    }
  }
  kept = { courseId, from, rounds };
  return rounds;
}

/** Null until it is known, when they haven't played it before, and all through a competition. */
export function useHoleHistory(courseId: string, holeId: string): HoleHistory | null {
  const locked = useCompetition();
  const [rounds, setRounds] = useState<Played[] | null>(() => (kept?.courseId === courseId ? kept.rounds : null));
  useEffect(() => {
    if (locked) return;
    let there = true;
    const t = window.setTimeout(() => void pastOn(courseId).then((r) => there && setRounds(r), () => undefined), WAIT_MS);
    return () => {
      there = false;
      window.clearTimeout(t);
    };
  }, [courseId, locked]);
  return useMemo(() => (locked || !rounds ? null : holeHistory(rounds, courseId, holeId)), [rounds, courseId, holeId, locked]);
}
