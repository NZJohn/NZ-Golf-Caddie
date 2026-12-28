/** What the player is in the middle of: undo, redo and a half-drawn shape. It survives a reload. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { sameCard, sideOf, stepFor, type Plan, type Step } from '../../../course/draw.ts';
import type { Course, CourseEdit, Scorecard } from '../../../course/mine.ts';
import { deleteCard, dropEdits, saveCard, saveEdits } from '../../../store/courses.ts';
import { db, newId } from '../../../store/db.ts';
import { announce } from '../../announce.tsx';
import type { Draft } from './tools.ts';

interface Kept {
  at: number;
  done: Step[];
  undone: Step[];
  draft: Draft | null;
}
const NONE: Kept = { at: 0, done: [], undone: [], draft: null };
const HOURS = 12;
const MOST = 100;
const keyOf = (courseId: string) => `course-edit/${courseId}`;

function recall(courseId: string): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(keyOf(courseId)) ?? 'null') as Kept | null;
    return k && Date.now() - k.at < HOURS * 3600_000 ? { ...NONE, ...k } : NONE;
  } catch {
    return NONE;
  }
}
function keep(courseId: string, k: Kept): void {
  try {
    if (k.done.length || k.undone.length || k.draft) localStorage.setItem(keyOf(courseId), JSON.stringify({ ...k, at: Date.now() }));
    else localStorage.removeItem(keyOf(courseId));
  } catch {
    // Full or blocked: undo still works until the app is closed, and every change is saved already.
  }
}

/** Everything one tap does is saved together or not at all. */
const together = (work: () => Promise<unknown>): Promise<unknown> => db.transaction('rw', db.courseEdits, db.scorecards, db.deleted, work);
/**
 * Puts things exactly as they were, with what was known about the map at the time. When they were done goes back too, because
 * which came last can decide what counts: a green's middle or its outline, a hole or its new number.
 */
export const restore = (s: Step, to: 'before' | 'after') =>
  together(async () => {
    const { changes, drops } = sideOf(s, to);
    if (drops.length) await dropEdits(drops);
    await db.courseEdits.bulkPut(changes);
    await db.deleted.bulkDelete(changes.map((e) => e.id));
    for (const [id, card] of Object.entries(s.cards?.[to] ?? {})) await (card ? saveCard(card) : deleteCard(id));
  });
const current = (courseId: string): Promise<CourseEdit[]> => db.courseEdits.where('courseId').equals(courseId).toArray();
/** Whether the course still stands as this step left it. It won't if the scorecard screen or another tab has changed the same thing. */
async function stands(courseId: string, s: Step, side: 'before' | 'after'): Promise<boolean> {
  const edits = await current(courseId);
  if (!Object.entries(s[side]).every(([id, want]) => JSON.stringify(edits.find((e) => e.id === id)?.value) === JSON.stringify(want?.value))) return false;
  const cards = Object.entries(s.cards?.[side] ?? {});
  const now = await db.scorecards.bulkGet(cards.map(([id]) => id));
  return cards.every(([, want], i) => sameCard(want, now[i]));
}

export interface More {
  /** Scorecards to save with it. */
  cards?: Scorecard[];
  /** Save it even if it is the same as before, because the player has just said that it still holds. */
  again?: boolean;
}
export type Saved = 'saved' | 'same' | 'failed';
export interface Visit {
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  /** Saves at once. `label` is what was done, such as "Bunker added". */
  commit: (plan: Plan, label: string, hole: string | null, more?: More) => Promise<Saved>;
  undo: (() => void) | null;
  redo: (() => void) | null;
  /** What undo and redo would act on, in words. */
  undoLabel: string;
  redoLabel: string;
  /** What just happened, to show in the panel. */
  said: string;
  say: (text: string) => void;
}

export function useVisit(course: Course, onShow: (hole: string | null) => void): Visit {
  const id = course.id;
  const [kept, setKept] = useState(() => recall(id));
  const [said, setSaid] = useState('');
  const latest = useRef(kept);
  const set = useCallback(
    (change: Partial<Kept>) => {
      latest.current = { ...latest.current, ...change };
      keep(id, latest.current);
      setKept(latest.current);
    },
    [id],
  );
  // One at a time, so quick taps on Undo can't overtake each other.
  const queue = useRef(Promise.resolve());
  const inTurn = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const mine = queue.current.then(work);
    queue.current = mine.then(
      () => undefined,
      () => undefined,
    );
    return mine;
  }, []);
  const say = useCallback((text: string) => {
    setSaid(text);
    if (text) announce(text);
  }, []);
  const show = useRef(onShow);
  show.current = onShow;

  const commit = useCallback(
    (plan: Plan, label: string, hole: string | null, { cards = [], again = false }: More = {}) =>
      inTurn(async () => {
        try {
          const step = stepFor(id, await current(id), plan, label, hole, Date.now(), again) ?? { label, hole, before: {}, after: {} };
          if (!Object.keys(step.after).length && !cards.length) return 'same' as const;
          await together(async () => {
            if (cards.length) step.cards = { before: {}, after: {} };
            for (const c of cards) {
              const old = await db.scorecards.get(c.id);
              // A file can't reach the cards of another course.
              const card = old && old.courseId !== id ? { ...c, id: newId() } : c;
              if (!(card.id in step.cards!.before)) step.cards!.before[card.id] = (card === c && old) || null;
              step.cards!.after[card.id] = card;
              await saveCard(card);
            }
            if (plan.drops.length) await dropEdits(plan.drops);
            if (plan.changes.length) await saveEdits(id, plan.changes);
            // As it was stored, for Redo.
            for (const e of Object.keys(step.after)) step.after[e] = (await db.courseEdits.get(e)) ?? null;
          });
          set({ done: [...latest.current.done, step].slice(-MOST), undone: [] });
          say(`${label}.`);
          return 'saved' as const;
        } catch {
          say('The phone couldn’t save that. It may be out of space.');
          return 'failed' as const;
        }
      }),
    [id, inTurn, say, set],
  );
  const move = useCallback(
    (way: 'undo' | 'redo') =>
      inTurn(async () => {
        const { done, undone } = latest.current;
        const step = way === 'undo' ? done[done.length - 1] : undone[undone.length - 1];
        if (!step) return;
        const [from, to] = way === 'undo' ? (['after', 'before'] as const) : (['before', 'after'] as const);
        if (!(await stands(id, step, from))) {
          set({ done: [], undone: [] });
          say('That can’t be undone now, because it has been changed somewhere else since.');
          return;
        }
        try {
          await restore(step, to);
        } catch {
          return say('The phone couldn’t save that. It may be out of space.');
        }
        set(way === 'undo' ? { done: done.slice(0, -1), undone: [...undone, step] } : { done: [...done, step], undone: undone.slice(0, -1) });
        show.current(step.hole);
        say(way === 'undo' ? `Undone: ${lower(step.label)}.` : `${step.label} again.`);
      }),
    [id, inTurn, say, set],
  );

  const draft = kept.draft;
  const points = draft?.points.length ?? 0;
  const taken = draft?.undone.length ?? 0;
  const lastDone = kept.done[kept.done.length - 1];
  const lastUndone = kept.undone[kept.undone.length - 1];
  const setDraft = useCallback((d: Draft | null) => set({ draft: d }), [set]);
  // Halfway through a shape, Undo takes back its last point and not the change before it.
  const undoPoint = () => {
    if (!draft) return;
    set({ draft: { ...draft, points: draft.points.slice(0, -1), undone: [...draft.undone, draft.points[points - 1]!] } });
    say('Last point taken back.');
  };
  const redoPoint = () => {
    if (!draft) return;
    set({ draft: { ...draft, points: [...draft.points, draft.undone[taken - 1]!], undone: draft.undone.slice(0, -1) } });
    say('Point put back.');
  };
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(''), 8000);
    return () => window.clearTimeout(t);
  }, [said]);

  return {
    draft,
    setDraft,
    commit,
    undo: points ? undoPoint : lastDone && !taken ? () => void move('undo') : null,
    redo: taken ? redoPoint : lastUndone && !points ? () => void move('redo') : null,
    undoLabel: points ? 'last point' : lastDone ? lower(lastDone.label) : '',
    redoLabel: taken ? 'point' : lastUndone ? lower(lastUndone.label) : '',
    said,
    say,
  };
}
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
