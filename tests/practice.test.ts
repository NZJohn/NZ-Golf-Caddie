import { describe, expect, it } from 'vitest';
import type { Course } from '../src/course/mine.ts';
import type { LngLat } from '../src/geo/geo.ts';
import { aimAt, flagAt } from '../src/round/aim.ts';
import { keyOf, nextHole } from '../src/round/holes.ts';
import { onGreen, practiceBall, puttOut, teeAt } from '../src/round/practice.ts';
import { replay } from '../src/round/replay.ts';
import { makeRound, runs } from '../src/round/setup.ts';
import type { PracticeSetup } from '../src/round/simulate.ts';
import type { EventBody, Round, RoundEvent, RoundState, Shot } from '../src/round/types.ts';
import { packIds, readPack } from './packs.ts';

const courseOf = (id: string): Course => {
  const pack = readPack(id);
  return { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
};
const roundOn = (course: Course): Round => ({
  id: 'r', courseId: course.id, courseName: course.pack.name,
  holes: course.pack.holes.map((h, i) => ({ key: keyOf(h.id), holeId: h.id, lap: 1, number: h.number ?? i + 1 })),
  players: [{ id: 'me', name: 'Sam', me: true, gender: 'men', cardId: null, handicapIndex: null, courseHandicap: null }],
  cards: [], format: 'stroke', net: false, bagId: null, competition: false, practice: true, startedAt: 0, finishedAt: null, updatedAt: 0,
});
const setupOf = (course: Course): PracticeSetup => ({ course, terrain: null, bag: null, clubs: [], firmness: 'normal', windGrowsWithHeight: false });

/** Plays a hole or a round the way the screens do: one event for each tap, and everything read back from them. */
function player(course: Course) {
  const round = roundOn(course);
  const setup = setupOf(course);
  const events: RoundEvent[] = [];
  const add = (body: EventBody): RoundEvent => {
    const e = { ...body, ...(body.kind === 'penalty' && { place: body.at }), id: `e${events.length + 1}`, roundId: 'r', n: events.length + 1, at: events.length } as RoundEvent;
    events.push(e);
    return e;
  };
  const state = (): RoundState => replay(round, events);
  const now = () => {
    const s = state();
    const hole = course.pack.holes.find((h) => keyOf(h.id) === s.hole)!;
    const flag = flagAt(course, hole, s.pins[s.hole]);
    return { s, hole, flag, ball: practiceBall(s, hole, flag, setup) };
  };
  const hit = (from: LngLat, target: LngLat) => {
    const shot: Shot = { id: `s${events.length}`, hole: state().hole, from, accuracyM: 3, lie: null, clubId: null, clubName: null, size: null, target, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: 0 };
    return add({ kind: 'shot', shot });
  };
  return { course, round, events, add, state, now, hit };
}

describe('a practice round', () => {
  it('starts on the tee, and goes to where each ball finished', () => {
    const g = player(courseOf('alexandra-golf-club'));
    const start = g.now();
    expect(start.ball).toMatchObject({ last: null, penalty: null, onGreen: false, holed: false });
    expect(start.ball.at).toEqual(start.hole.line[0]);
    g.hit(start.ball.at, start.hole.line[1] ?? start.flag);
    const after = g.now();
    expect(after.ball.last).not.toBeNull();
    expect(after.ball.at).toEqual(after.ball.last!.finish.at);
    expect(g.now().ball.at).toEqual(after.ball.at); // the same after a reload
  });

  it('goes back to where it was when the shot is undone', () => {
    const g = player(courseOf('alexandra-golf-club'));
    const { ball, flag } = g.now();
    const e = g.hit(ball.at, flag);
    g.add({ kind: 'undo', event: e.id });
    expect(g.now().ball).toEqual(ball);
  });

  it('starts from the player’s own tee when they placed one', () => {
    const course = courseOf('alexandra-golf-club');
    const h = course.pack.holes[0]!;
    const point: LngLat = [h.line[0]![0] + 0.0002, h.line[0]![1]];
    course.teeSpots[h.id] = [{ name: 'Red', colour: 'red', point, accuracyM: null }];
    const round = roundOn(course);
    expect(teeAt(course, round, h)).toEqual(h.line[0]);
    round.cards = [{ id: 'c', courseId: course.id, loopId: 'all', tee: 'red', colour: 'red', gender: 'men', holes: [], rating: null, slope: null, updatedAt: 0 }];
    round.players[0]!.cardId = 'c';
    expect(teeAt(course, round, h)).toEqual(point);
  });

  it('asks for a penalty after water, once for each ball, and plays on from the drop', () => {
    const course = courseOf('clearwater-golf-club');
    let wet = 0;
    for (const h of course.pack.holes) {
      const g = player(course);
      g.add({ kind: 'goto', hole: keyOf(h.id), why: 'player' });
      for (let i = 0; i < 12; i++) {
        const { ball, flag } = g.now();
        if (ball.onGreen) break;
        if (ball.penalty) {
          wet++;
          const { why, drop } = ball.penalty;
          const e = g.add({ kind: 'penalty', hole: keyOf(h.id), why, strokes: 1, at: drop });
          expect(g.now().ball).toMatchObject({ penalty: null, at: drop });
          g.add({ kind: 'undo', event: e.id });
          expect(g.now().ball.penalty).toEqual({ why, drop });
          g.add({ kind: 'penalty', hole: keyOf(h.id), why, strokes: 1, at: drop });
        }
        g.hit(g.now().ball.at, flag);
      }
    }
    expect(wet).toBeGreaterThan(5);
  });

  // Every course on the phone can be practised, whatever is missing from its map.
  it('can be played from first tee to last green on every course', () => {
    let holes = 0;
    let most = 0;
    for (const id of packIds) {
      const course = courseOf(id);
      if (!course.pack.holes.length) continue;
      const g = player(course);
      for (const h of course.pack.holes) {
        for (let i = 0; ; i++) {
          const { ball, flag, hole } = g.now();
          expect(hole.id).toBe(h.id);
          if (ball.penalty) g.add({ kind: 'penalty', hole: keyOf(h.id), why: ball.penalty.why, strokes: 1, at: ball.penalty.drop });
          if (ball.onGreen) break;
          expect(i, `${id} hole ${h.number}`).toBeLessThan(15);
          const { at } = g.now().ball;
          g.hit(at, aimAt(hole, at, flag, 200).at);
        }
        const { s, ball, flag } = g.now();
        const strokes = s.shots.filter((x) => x.hole === keyOf(h.id)).length;
        const penalties = s.penalties.filter((p) => p.hole === keyOf(h.id)).length;
        const score = puttOut(s, ball, flag, 18);
        expect(score.strokes).toBe(strokes + penalties + score.putts!);
        expect(score.strokes).toBeGreaterThan(score.putts!);
        most = Math.max(most, score.strokes!);
        g.add({ kind: 'score', hole: keyOf(h.id), player: 'me', score });
        expect(g.now().ball).toMatchObject({ holed: true, at: flag });
        const next = nextHole(g.state());
        if (next) g.add({ kind: 'goto', hole: next.key, why: 'player' });
        holes++;
      }
      expect(Object.keys(g.state().scores.me!).length).toBe(course.pack.holes.length);
    }
    expect(holes).toBeGreaterThan(1900);
    expect(most).toBeLessThan(20);
  }, 60_000);
});

it('knows the green from its outline, or by distance when it has none', () => {
  const course = courseOf('alexandra-golf-club');
  const h = course.pack.holes[0]!;
  expect(onGreen(course, h, h.green.centre)).toBe(true);
  expect(onGreen(course, h, h.line[0]!)).toBe(false);
  const bare = { ...h, green: { ...h.green, featureId: null } };
  expect(onGreen(course, bare, h.green.centre)).toBe(true);
  expect(onGreen(course, bare, [h.green.centre[0] + 0.0003, h.green.centre[1]])).toBe(false);
});

it('leaves holes that aren’t on the map out of a practice round, but not out of a real one', () => {
  const course = courseOf('alexandra-golf-club');
  course.pack = { ...course.pack, holes: course.pack.holes.filter((h) => h.number !== 7) };
  const run = runs(course)[0]!;
  const plan = { course, run, start: 'none', format: 'stroke' as const, net: false, players: [], bagId: null, competition: true };
  const real = makeRound({ ...plan, practice: false }, 'a', 1);
  const practice = makeRound({ ...plan, practice: true }, 'b', 1);
  expect(real.holes).toHaveLength(18);
  expect(practice.holes.map((h) => h.number)).toEqual(real.holes.map((h) => h.number).filter((n) => n !== 7));
  // Practice never locks anything.
  expect(practice).toMatchObject({ practice: true, competition: false });
});
