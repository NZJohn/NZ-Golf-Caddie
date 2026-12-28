/**
 * Practising from a chair. The round screen works as it does on the course, but the ball goes where the club and the
 * player's spread send it, and the player is walked to it. Everything on the screen comes from the same events as a real round.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { flagAt } from '../../round/aim.ts';
import { myId } from '../../round/holes.ts';
import { practiceBall, puttOut, teeAt, type PracticeBall as Ball } from '../../round/practice.ts';
import { keepScene, walk, type PracticeSetup } from '../../round/simulate.ts';
import type { RoundState } from '../../round/types.ts';
import { record } from '../../store/rounds.ts';
import { announce } from '../announce.tsx';
import { pretend } from '../gps.ts';
import type { Units } from '../units.ts';
import type { SceneNow } from './smart.ts';
import './practice.css';

const STEP_MS = 90;
const PREVIEW_STEP_M = 6;
const noMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const put = (at: LngLat, still = true) => pretend({ at, accuracyM: 3, time: Date.now() }, still);

export interface PracticeArgs {
  state: RoundState;
  /** Without a course and a hole on the map there is nowhere to practise. */
  course: Course | null;
  /** Undefined while the heights are being opened. Where a ball finishes depends on them, so it waits. */
  terrain: Terrain | null | undefined;
  hole: Hole | null;
  bag: Bag | null;
  clubs: Club[];
  settings: Settings;
  /** The ground round this hole, once the caddie has it. */
  scene: SceneNow;
}
export interface Practice extends Ball {
  flag: LngLat;
  /** Once it's in the hole. */
  result: { strokes: number | null; putts: number | null } | null;
  /** Where the player is standing now. */
  me: LngLat;
  /** On the way somewhere, or being shown the hole. */
  walking: 'to' | 'preview' | null;
  goTo: (at: LngLat) => void;
  preview: () => void;
  stop: () => void;
  /** What the big button does when it isn't time to hit: take the penalty, or putt out. */
  instead: { label: string; run: () => void } | null;
}

/** Null in a real round, which it does nothing to. */
export function usePractice({ state, course, terrain, hole, bag, clubs, settings: { firmness = 'normal', windGrowsWithHeight, lies }, scene }: PracticeArgs): Practice | null {
  const on = state.round.practice;
  const flag = useMemo(() => course && hole && flagAt(course, hole, state.pins[state.hole]), [course, hole, state.pins, state.hole]);
  const ball = useMemo(() => {
    if (!on || !course || !hole || !flag || terrain === undefined) return null;
    const setup: PracticeSetup = { course, terrain, bag, clubs, firmness, windGrowsWithHeight, lies };
    return practiceBall(state, hole, flag, setup);
  }, [on, state, course, terrain, hole, flag, bag, clubs, firmness, windGrowsWithHeight, lies]);
  useEffect(() => {
    if (on && course && hole && terrain !== undefined && scene) keepScene(course, terrain, hole.id, scene);
  }, [on, course, terrain, hole?.id, scene]);

  const [me, setMe] = useState<LngLat | null>(null);
  const [walking, setWalking] = useState<Practice['walking']>(null);
  const timer = useRef(0);
  const stand = (at: LngLat, still = true) => {
    put(at, still);
    setMe(at);
  };
  const halt = () => {
    window.clearInterval(timer.current);
    setWalking(null);
  };
  const follow = (path: LngLat[], why: NonNullable<Practice['walking']>, then: LngLat) => {
    halt();
    if (path.length < 3 || (why === 'to' && noMotion())) return stand(then);
    setWalking(why);
    let i = 0;
    timer.current = window.setInterval(() => {
      const next = path[i++];
      if (next) return stand(next, false);
      halt();
      stand(then);
    }, STEP_MS);
  };
  /** Long walks go faster, so none takes more than about a second and a half. */
  const goTo = (to: LngLat) => follow(me ? walk([me, to], Math.max(4, distanceM(me, to) / 16)) : [], 'to', to);

  // The ball has moved, by a shot, an undo or another hole: the player walks to it. Before the screen is drawn, or it would show them left behind.
  const spot = ball && `${ball.at.join()}/${state.hole}`;
  useLayoutEffect(() => {
    if (ball) goTo(ball.at);
  }, [spot]);
  useEffect(() => {
    if (!on) return;
    return () => {
      window.clearInterval(timer.current);
      pretend(null);
    };
  }, [on]);

  if (!ball || !course || !hole || !flag) return null;
  const holeOut = async () => {
    const player = myId(state);
    if (player === undefined) return;
    const score = puttOut(state, ball, flag, bag?.handicap ?? null);
    await record(state.round.id, { kind: 'score', hole: state.hole, player, score });
  };
  const takePenalty = async () => {
    if (ball.penalty) await record(state.round.id, { kind: 'penalty', hole: state.hole, why: ball.penalty.why, strokes: 1, at: ball.penalty.drop, ...(ball.last && { shot: ball.last.shot.id }) });
  };
  const score = state.scores[myId(state) ?? '']?.[state.hole];
  return {
    ...ball,
    result: ball.holed && score && !score.pickedUp ? { strokes: score.strokes, putts: score.putts } : null,
    flag,
    me: me ?? ball.at,
    walking,
    goTo,
    preview: () => {
      announce('Walking the hole');
      follow(walk([teeAt(course, state.round, hole), ...hole.line.slice(1), flag], PREVIEW_STEP_M), 'preview', ball.at);
    },
    stop: () => {
      halt();
      stand(ball.at);
    },
    instead: ball.penalty ? { label: ball.penalty.why === 'water' ? 'Take a drop' : 'Play it again', run: () => void takePenalty() } : ball.onGreen ? { label: 'Putt out', run: () => void holeOut() } : null,
  };
}

/** What happened to the last shot, in words. */
export function practiceWords(p: Practice, units: Units): string {
  if (p.walking === 'preview') return 'Walking the hole';
  if (p.result) return `${p.result.putts === null ? 'In the hole' : `${p.result.putts} ${p.result.putts === 1 ? 'putt' : 'putts'}`}. ${p.result.strokes ?? 'No score'} on this hole`;
  if (p.holed) return 'Picked up';
  if (!p.last) return 'On the tee';
  const { distanceM: far, sideM } = p.last.finish;
  const off = Math.round(Math.abs(sideM));
  const went = `${p.last.shot.clubName ?? 'Ball'} went ${units.say(far)}${off >= 2 ? `, ${units.say(off)} ${sideM < 0 ? 'left' : 'right'}` : ''}${p.last.finish.tree ? ', off a tree' : ''}`;
  return p.penalty ? `${went}, ${p.penalty.why === 'water' ? 'into water' : 'off the course'}. 1 penalty stroke` : p.onGreen ? `${went}. On the green, ${units.say(distanceM(p.at, p.flag))} from the flag` : went;
}

/** Always on the screen in a practice round, so nobody can take it for a real one. */
export function PracticeBar({ practice: p, units }: { practice: Practice | null; units: Units }) {
  const words = p ? practiceWords(p, units) : '';
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) announce(words);
    first.current = false;
  }, [words]);
  const away = p && !p.walking ? distanceM(p.me, p.at) : 0;
  const act: [string, () => void] | null = !p
    ? null
    : p.walking === 'preview'
      ? ['Stop', p.stop]
      : p.walking
        ? null
        : away > 2
          ? ['To my ball', () => p.goTo(p.at)]
          : !p.last && !p.holed
            ? ['Show hole', p.preview]
            : null;
  return (
    <section className="practice-bar" aria-label="Practice">
      <p>
        {/* Few words beside the button. Nothing new has happened to the ball, so it isn't read out. */}
        <strong>Practice</strong> <span>{away > 2 ? `Your ball is ${units.say(away)} away` : words}</span>
      </p>
      {act && (
        <button className="btn small" onClick={act[1]}>
          {act[0]}
        </button>
      )}
    </section>
  );
}
