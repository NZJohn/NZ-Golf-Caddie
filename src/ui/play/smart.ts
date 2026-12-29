/** The smart caddie behind the club on the round screen: the ground it judges by, what it is asked, and how long an answer stays up. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import type { CaddieAnswer, CaddieQuestion } from '../../caddie/caddie.ts';
import { stillHolds } from '../../caddie/joined.ts';
import type { Scene } from '../../caddie/scene.ts';
import type { ShotQuestion } from '../../caddie/shot.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { ask, useAsk, type Before } from '../../worker/client.ts';

/** Undefined while it is being made. Null where the map has too little for one, or it couldn't be made. */
export type SceneNow = Scene | null | undefined;

const TRIES = 3;
const LATE_MS = 6000;
/** What is on the ground round the hole. Only while `on`, which it never is in a competition. */
export function useScene(course: Course | null, terrain: Terrain | null | undefined, holeId: string | null, on: boolean): SceneNow {
  const [made, setMade] = useState<{ of: unknown[]; scene: Scene | null } | null>(null);
  const of = [course, terrain, holeId];
  const same = !!made && made.of.every((x, i) => x === of[i]);
  useEffect(() => {
    if (!on || same || !course || !holeId || terrain === undefined) return;
    let timer = 0;
    let here = true;
    const go = (tries: number) =>
      void ask<'scene'>({ kind: 'scene', course, terrain, holeId }).then(
        (scene) => here && setMade({ of, scene }),
        () => here && (tries < TRIES ? (timer = window.setTimeout(go, 700 * tries, tries + 1)) : setMade({ of, scene: null })),
      );
    go(1);
    return () => {
      here = false;
      window.clearTimeout(timer);
    };
  }, [course, terrain, holeId, on]);
  return on && same ? made.scene : undefined;
}

export interface SmartAsk {
  question: ShotQuestion;
  bag: Bag;
  clubs: Club[];
  scene: SceneNow;
  flag: LngLat;
  /** The player chose the target. */
  picked: boolean;
  settings: Settings;
}
export interface SmartNow {
  answer: CaddieAnswer | null;
  /** What `answer` was worked out from. */
  asked: CaddieQuestion | null;
  /** One is on its way, and there is none to show until it comes. */
  coming: boolean;
}
/** The last answer goes with the next question, so that a metre's walk doesn't change the club for one that is no better. */
const steady = (next: Before<'caddie'>['asked'], { reply: { best }, asked }: Before<'caddie'>): Before<'caddie'>['asked'] =>
  stillHolds(asked.question, next.question) ? { ...next, question: { ...next.question, was: { clubId: best.option.clubId, size: best.option.size, to: best.aim } } } : next;

/**
 * The smart caddie's answer for this shot, while it holds. Null asks nothing and answers nothing. Whatever goes wrong with
 * it, it only says that there is no answer, and the plain club stays up. Until they have gone `strideM`, nothing new is asked.
 */
export function useSmart(p: SmartAsk | null, strideM = 0): SmartNow {
  const scene = p?.scene;
  const now: CaddieQuestion | null = useMemo(
    () =>
      p && scene
        ? { ...p.question, scene: scene.key, flag: p.flag, strategy: p.settings.strategy ?? 'normal', strokes: p.settings.strokes ?? null, favouriteM: p.settings.favouriteM ?? null, picked: p.picked }
        : null,
    [p?.question, scene, p?.flag[0], p?.flag[1], p?.picked, p?.settings.strategy, p?.settings.strokes, p?.settings.favouriteM],
  );
  /** The question before this one, while it will still do. */
  const held = useRef<CaddieQuestion | null>(null);
  if (!now || !held.current || !(distanceM(held.current.setup.from, now.setup.from) < strideM) || !stillHolds(held.current, now)) held.current = now;
  const due = held.current;
  // One more go, in case the phone had only shut the worker down.
  const [tries, setTries] = useState(0);
  const { reply, asked, failed } = useAsk<'caddie'>(due && p ? { kind: 'caddie', bag: p.bag, clubs: p.clubs, question: due, tries } : null, steady);
  useEffect(() => {
    if (failed && tries < 2) setTries(tries + 1);
  }, [failed, tries]);
  // Any setting that is saved gives a new copy of the same bag.
  const sameBag = useMemo(() => !!p && !!asked && JSON.stringify([asked.bag, asked.clubs]) === JSON.stringify([p.bag, p.clubs]), [asked, p?.bag, p?.clubs]);
  const holds = !!now && !!reply && !!asked && sameBag && stillHolds(asked.question, now);
  // Not for ever: a phone too slow for it is better told nothing than to wait.
  const waiting = !!p && scene !== null && !holds && !failed;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return setLate(false);
    const t = window.setTimeout(setLate, LATE_MS, true);
    return () => window.clearTimeout(t);
  }, [waiting]);
  return { answer: holds ? reply : null, asked: holds ? asked.question : null, coming: waiting && !late };
}
