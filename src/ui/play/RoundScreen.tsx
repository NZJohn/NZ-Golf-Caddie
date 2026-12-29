import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { guessLie, LIE_NAMES } from '../../caddie/lies.ts';
import type { ShortShot } from '../../caddie/short.ts';
import type { ShotAdvice } from '../../caddie/shot.ts';
import { whereOnCourse, type Position } from '../../course/fix.ts';
import { climb, goodHeights, holeBearing } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import { holeInfo, sayFact } from '../../course/scorecard.ts';
import { distanceM, localFrame, nearestOnLine, type LngLat } from '../../geo/geo.ts';
import { aimAt, type Aim, flagAt, hasEdges, headingTo, reach, walking, whichWay } from '../../round/aim.ts';
import { holeWatcher, told, type HoleWatcher, type Offer } from '../../round/detect.ts';
import { isDone, mapHoleOf, nextHole, roundHole, shotLength, shotsOn } from '../../round/holes.ts';
import { stepOf, type Now } from '../../round/moment.ts';
import { onGreen, teeAt } from '../../round/practice.ts';
import { movedSince, onEdge } from '../../round/marks.ts';
import { holeLabel } from '../../round/scoreWords.ts';
import { cardOf, join, playerHole, scorers, strokesOn } from '../../round/scoring.ts';
import type { EventBody, Lie, RoundEvent, RoundState, Shot, Wind } from '../../round/types.ts';
import { useCourse, useLinz, usePhoto, useTerrain } from '../../store/courses.ts';
import { useCompetition } from '../../store/competition.ts';
import { newId, saveSettings } from '../../store/db.ts';
import { oldNotes, record, useRound, useWaiting } from '../../store/rounds.ts';
import { useWeather } from '../../store/weather.ts';
import { wake } from '../../worker/client.ts';
import { stretchTo, type Stretch } from '../../round/aim.ts';
import { announce } from '../announce.tsx';
import { bounced } from '../bounce.ts';
import { Icon } from '../controls.tsx';
import { Greens, Reading, sayShort, SIDE, Tool, useMedia, useOnline } from '../courses/board.tsx';
import { onPosition, useGps, useLocationAllowed } from '../gps.ts';
import { useSaving } from '../battery.ts';
import { BackButton, Sheet } from '../layout.tsx';
import { sayClimb } from '../map/HoleDetails.tsx';
import { coursePath, go, swap } from '../route.ts';
import { toast } from '../toast.tsx';
import { buzz } from '../voice.ts';
import { Advice, type Shown } from './Advice.tsx';
import { LockedScreen } from './Competition.tsx';
import { HolePlanCard, usePlan, type HoleGlance } from './HolePlan.tsx';
import { PracticeBar, usePractice } from './Practice.tsx';
import { useBatteryLog } from './Battery.tsx';
import { useCalm } from './calm.ts';
import { FAR_M, FarAway } from './FarAway.tsx';
import { FirstSteps, useFirstSteps } from './FirstSteps.tsx';
import { forget, NOTHING, useKept, type Next } from './kept.ts';
import { useKnows } from './knows.ts';
import { Brief, sayFar } from './Brief.tsx';
import { RoundClock, sayRoundTime, useRoundTime } from './Clock.tsx';
import { Grab, SizeTool, usePanel, WholeLines } from './panel.tsx';
import type { RoundProps } from './props.ts';
import type { Placing } from './RoundMap.tsx';
import { RoundSheets, type Open, type Place } from './RoundSheets.tsx';
import { clock, sayEvent, sayShot, sayStrokes, whose } from './say.ts';
import './round.css';
import './panel.css';
import { useScene } from './smart.ts';
import { useWakeLock } from './wakelock.ts';
import { Explain } from './explain/Explain.tsx';
import { useHint } from '../welcome/hints.ts';
import { noteHint } from '../welcome/progress.ts';

/** Browsers remember a file that didn't arrive and won't ask for it again, so only opening the app again helps. The round is all saved. */
let missing = false;
const loadMap = () =>
  import('./RoundMap.tsx').catch((e: unknown) => {
    missing = true;
    throw e;
  });
let RoundMap = lazy(loadMap);

export default function RoundScreen(props: RoundProps) {
  const open = useRound(props.roundId);
  const courseId = open?.state.round.courseId ?? '';
  const course = useCourse(courseId);
  const photo = usePhoto(courseId);
  const over = open?.state.finished;
  const strict = useCompetition();
  // Starting them is most of the wait for the first club, and the course takes as long to open.
  const wanted = !!open && !over && !strict && !open.state.round.competition && !!props.bag && props.clubs.length > 0;
  useEffect(() => {
    if (wanted) wake(props.bag!, props.clubs);
  }, [wanted]);
  useEffect(() => {
    if (!over) return;
    forget(props.roundId);
    swap(`play/${props.roundId}/summary`);
  }, [over]);
  if (open === null) {
    return (
      <main className="page map-none">
        <BackButton to="play" />
        <h1>No such round</h1>
        <p>It may have been deleted, or it is on another phone.</p>
      </main>
    );
  }
  if (!open || over || course === undefined) return null;
  // It would show how far each club goes from any spot on the course being played.
  if (strict && open.state.round.practice) return <LockedScreen title="Practice" what="Practice" />;
  return <Playing key={props.roundId} {...props} state={open.state} course={course} photo={photo} />;
}

/** Where distances are measured from, and how that is known. */
interface Stand {
  at: LngLat;
  how: 'gps' | 'old' | 'placed' | 'tee' | 'shot';
  accuracyM: number | null;
}
const FROM = { gps: 'From you', old: 'From where you were', placed: 'From your ball on the map', tee: 'From the tee', shot: 'From your last shot' } as const;

/** Further from the course than this, the GPS is no use for playing it. */
const OFF_COURSE_M = 100;
/** The Rules give three minutes to look for a ball. */
export const SEARCH_MS = 3 * 60_000;
const SAID_MS = 40_000;
/** Within this far, a position is good enough to mark a shot with and say nothing. How far out it could be always shows. */
const GOOD_M = 15;
/** The first position after the phone comes out of a pocket can be a rough one, so give it this long to get better. */
const SETTLE_MS = 6000;
/** Someone can walk a club's worth in this long, so a position from before it won't do. */
const STALE_MS = 10_000;
/** After this long with no position, the player puts the ball on the map instead. */
const WAIT_MS = 12_000;
/** A mark waits this long for the club for where they are now. After that it goes in without one. */
const CLUB_MS = 3000;
/** Having walked this far with nothing marked, they are at another ball. */
const MOVED_M = 40;
/** Out of sight for longer than this, they have been doing something else. */
const PUT_AWAY_MS = 30_000;
/** A second tap this soon is the same tap. */
const AGAIN_MS = 1200;
/** The map waits this long for the smart club, once the plain one is up. */
const SMART_MS = 1200;
/** This close to the flag it is worth offering to finish the hole, green or not. */
const BY_FLAG_M = 5;
/** Hardly moved since the last mark, so that ball is still to be hit. */
const STILL_M = 15;
/** A finger held down longer than this is waiting to see what comes up. */
const PRESS_MS = 3000;
/** A ball put on the map this near to where the club was worked out for is that ball. */
const SAME_BALL_M = 15;

interface PlayingProps extends RoundProps {
  state: RoundState;
  course: Course | null;
  /** Undefined while it is being read, which holds up the map and nothing else. */
  photo: ReturnType<typeof usePhoto>;
}
function Playing({ state, course, photo: opened, settings, units, clubs, bag, roundId }: PlayingProps) {
  const { round } = state;
  // Another round can be opened while a competition is on, and the same rules hold there.
  const strict = useCompetition() || round.competition;
  const phoneFull = useWaiting() > 0;
  const me = round.players.find((p) => p.me) ?? round.players[0]!;
  const rh = roundHole(state) ?? round.holes[0]!;
  const hole = course && mapHoleOf(course, rh);
  const shots = useMemo(() => shotsOn(state, rh.key), [state, rh.key]);
  const [kept, keep] = useKept(roundId);
  const [open, setOpen] = useState<Open | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [drag, setDrag] = useState<LngLat | null>(null);
  /** `by` is where they stood when they tapped it. */
  const [spot, setSpot] = useState<{ hole: string; at: LngLat; by: LngLat | null } | null>(null);
  /** The plain advice, which is what the target and Mark shot wait for. `shown` is the club on the board, and may be the smart caddie's. */
  const [advice, setAdvice] = useState<ShotAdvice | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [short, setShort] = useState<ShortShot | null>(null);
  const [said, setSaid] = useState<{ shot: string } | null>(null);
  const [knows, marked] = useKnows();
  const [recentred, setRecentred] = useState(0);
  const side = useMedia(SIDE);
  const online = useOnline();
  const linz = useLinz();
  const sharper = online && linz ? linz.url : null;
  const photo = opened ?? null;
  const look = photo || sharper ? settings.courseLook : 'drawn';

  // ---- Saving ----

  const save = useCallback(
    async (body: EventBody): Promise<RoundEvent | null> => {
      try {
        return await record(roundId, body);
      } catch {
        toast('That didn’t save. This phone may be out of room.');
        return null;
      }
    },
    [roundId],
  );
  // What is set for the next shot belongs to that shot only.
  const shotKey = `${rh.key}/${shots.length}`;
  const next = kept.shot === shotKey ? kept.next : NOTHING;
  const setNext = (change: Partial<Next>) =>
    keep((was) => ({ shot: shotKey, next: { ...(was.shot === shotKey ? was.next : NOTHING), setAt: change.ball ?? held.current?.at ?? null, ...change } }));

  // ---- Where the player is ----

  const allowed = useLocationAllowed();
  const [asked, setAsked] = useState(false);
  /** They tapped to turn location on, and the phone won't have it. How to change that is a good few words. */
  const [refused, setRefused] = useState<string | null>(null);
  const on = !state.paused && (round.practice || asked || allowed === 'yes' || (kept.gps && allowed !== 'no'));
  const gps = useGps(on, round.practice);
  useEffect(() => {
    if (gps.fix && !kept.gps && !round.practice) keep(() => ({ gps: true }));
  }, [!!gps.fix]);
  useEffect(() => {
    if (!gps.blocked) return;
    if (asked) setRefused(gps.problem);
    setAsked(false);
    keep(() => ({ gps: false }));
  }, [gps.blocked]);
  const screenOff = useWakeLock(!state.paused && !round.practice);
  /** When the app last came into view. A position from before that is where the phone went into the pocket. */
  const back = useRef(Date.now());
  const [waiting, setWaiting] = useState(false);
  /** Just back in view, so the first position has a moment to come before anything is said about an older one. */
  const [looking, setLooking] = useState(true);
  useEffect(() => {
    let away = 0;
    let timer = window.setTimeout(() => setLooking(false), SETTLE_MS);
    const look = () => {
      if (document.hidden) return void (away = Date.now());
      back.current = Date.now();
      if (away && back.current - away > PUT_AWAY_MS) setSpot(null);
      setLooking(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLooking(false), SETTLE_MS);
    };
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  const place = useMemo(() => (gps.fix && course ? whereOnCourse(gps.fix.at, course.pack, hole?.id) : null), [gps.fix, course, hole?.id]);
  const here = gps.fix && (!course || round.practice || (place && place.distanceM <= OFF_COURSE_M)) ? gps.fix : null;
  const tee = useMemo(() => course && hole && teeAt(course, round, hole), [course, hole, round]);
  const lastShot = shots.findLast((s) => !s.dead && !s.provisional) ?? null;
  const spare = shots.some((s) => s.provisional && !s.dead);
  const calm = useCalm({ on: on && !round.practice, saving: useSaving(settings), gps, course, state, shots, tee, clubs });
  useBatteryLog(state);

  // Walking off lets go of a ball put on the map by hand.
  useEffect(() => {
    if (next.ball && next.ballGps && here && !gps.old && distanceM(next.ballGps, here.at) > Math.max(25, here.accuracyM)) setNext({ ball: null, ballGps: null });
    if (next.laserAt && here && !gps.old && distanceM(next.laserAt, here.at) > Math.max(12, here.accuracyM)) setNext({ laserM: null, laserAt: null });
    if (spot?.by && here && !gps.old && distanceM(spot.by, here.at) > Math.max(25, here.accuracyM)) setSpot(null);
  }, [here]);

  /** On the way to the tee, distances are still from the tee: that is the shot to think about. */
  const toTee = here && tee && hole && !shots.length && !next.ball ? distanceM(here.at, tee) : 0;
  const walkingToTee = useMemo(() => {
    // Any of the hole's tees will do. Nobody has to say which one they are playing from. In practice they stand where they like.
    if (round.practice || toTee < 20 || guessLie(course!, hole!.id, here!.at, null, true).lie === 'tee') return false;
    const f = localFrame(tee!);
    const n = nearestOnLine(f.toXY(here!.at), hole!.line.map(f.toXY));
    return n.along < 60 || n.distance > 60;
  }, [here, toTee, hole]);
  const now: Stand | null = next.ball
    ? { at: next.ball, how: 'placed', accuracyM: null }
    : here && !walkingToTee
      ? { at: here.at, how: gps.old ? 'old' : 'gps', accuracyM: here.accuracyM }
      : !hole
        ? null
        : lastShot
          ? { at: lastShot.end ?? lastShot.from, how: lastShot.end ? 'placed' : 'shot', accuracyM: null }
          : { at: tee!, how: 'tee', accuracyM: null };
  // Small steps would have the caddie work everything out again for nothing.
  const held = useRef<Stand | null>(null);
  const was = held.current;
  if (!was || !now || was.how !== now.how || Math.abs((was.accuracyM ?? 0) - (now.accuracyM ?? 0)) >= 1 || distanceM(was.at, now.at) >= calm.stepM) held.current = now;
  const from = held.current;
  /** Where they were before the phone went into the pocket says nothing about the shot in front of them, and its club would be read as this one's. */
  const unsure = on && !round.practice && looking && !gps.problem && !next.ball && (!gps.fix || gps.old || gps.fix.time < back.current - STALE_MS);

  const trail = useRef<LngLat[]>([]);
  if (gps.fix && trail.current.at(-1) !== gps.fix.at) trail.current = [...trail.current.slice(-11), gps.fix.at];

  const time = useRoundTime(state, course?.pack.centre ?? null, !state.paused);

  // ---- Moving on ----

  const done = isDone(state, rh.key);
  const unscored = state.skipped.includes(rh.key) ? [] : scorers(round).filter((p) => !state.scores[p.id]?.[rh.key]);
  const after = nextHole(state, rh.key);
  const watcher = useRef<{ course: Course; see: HoleWatcher['see'] } | null>(null);
  /** With the hole it was made on. For a moment after moving on, the last one is still here. */
  const [offered, setOffered] = useState<{ on: string; offer: Offer } | null>(null);
  const offer = offered?.on === rh.key ? offered.offer : null;
  /** Another hole they look to be on, long before it is worth saying so. */
  const looksOn = useRef<{ on: string; hole: string | null } | null>(null);
  const saw = useRef<Position | null>(null);
  const follow = useRef((_: Position) => {});
  useEffect(() => {
    const known = told(state, kept.stay ?? 0);
    follow.current = (p) => {
      if (!course || !on || round.practice) return;
      saw.current = p;
      if (watcher.current?.course !== course) watcher.current = { course, see: holeWatcher(course, round.holes).see };
      const { hole: looks, tee, offer: now } = watcher.current.see(p, known);
      looksOn.current = { on: known.hole, hole: looks && looks !== known.hole ? looks : tee };
      setOffered((was) => (was?.on === known.hole && JSON.stringify(was.offer) === JSON.stringify(now) ? was : now && { on: known.hole, offer: now }));
    };
    if (saw.current) follow.current(saw.current); // what they just did can change what the same place means
  }, [course, on, state, kept.stay]);
  // Every position, and not only the ones drawn: it adds up where they have been.
  useEffect(() => onPosition((p) => follow.current(p)), []);
  // Nothing slides up or changes hole while someone is in the middle of something.
  const touchedAt = useRef(0);
  useEffect(() => {
    const touch = () => void (touchedAt.current = Date.now());
    window.addEventListener('pointerdown', touch, true);
    return () => window.removeEventListener('pointerdown', touch, true);
  }, []);
  const which = kept.asking?.shot.hole === rh.key ? kept.asking : null;
  useEffect(() => {
    if (!offer || offer.kind === 'other' || open || placing || spot || which || Date.now() - touchedAt.current < 3000) return;
    if (document.querySelector('dialog[open]')) return; // the board has sheets of its own
    if (unscored.length && !kept.later.includes(`${rh.key}/${offer.kind}`)) return setOpen('score');
    if (done && offer.kind === 'next' && offer.sure) void goTo(offer.hole, 'auto');
  }, [offer, here, open, placing, spot, which, done, unscored.length]);

  // What was just saved has been read by the time they have put the club away and set off.
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), phoneFull ? 6000 : SAID_MS);
    return () => window.clearTimeout(t);
  }, [said, phoneFull]);
  useEffect(() => {
    const shot = said && shots.find((s) => s.id === said.shot);
    if (shot && here && distanceM(here.at, shot.from) > 25 + here.accuracyM) setSaid(null);
  }, [here]);

  // ---- What to aim at ----

  const heights = useTerrain(course?.id ?? '');
  const terrain = heights ?? null;
  const guess: Lie | null = useMemo(() => {
    const last = shots.at(-1);
    if (!course || !hole || !from || strict) return last ? null : 'tee';
    // A provisional is hit from the same place, and so is another ball off the tee.
    if (last && (next.provisional ? MOVED_M : last.lie === 'tee' && from.how !== 'shot' ? 15 : 0) > distanceM(from.at, last.from)) return last.lie;
    if (from.how === 'shot') return last ? null : 'tee';
    return guessLie(course, hole.id, from.at, terrain, !last).lie;
  }, [course, hole, from, terrain, shots, next.provisional]);
  const pin = useMemo(() => (course && hole ? flagAt(course, hole, state.pins[rh.key]) : null), [course, hole, state.pins, rh.key]);
  /** The green goes by how near the flag is and by the outline, which a competition allows. What the player says comes first. */
  const near = useMemo(() => {
    if (round.practice || !hole || !course || !from || !pin) return { green: false, flag: false };
    const last = shots.at(-1);
    if (from.how === 'shot') return { green: last?.lie === 'green', flag: last?.lie === 'green' };
    if (from.how === 'tee' || !shots.length) return { green: false, flag: from.how !== 'tee' && distanceM(from.at, pin) <= BY_FLAG_M };
    const green = onGreen(course, hole, from.at);
    return { green, flag: green || distanceM(from.at, pin) <= BY_FLAG_M };
  }, [round.practice, hole, course, from, pin, shots]);
  const putting = next.lie ? next.lie === 'green' : near.green || guess === 'green';
  const lie = next.lie ?? (putting && !strict ? 'green' : guess);
  // Hit, not marked, and walked away from. What was set for that shot would give the wrong club for this one. Tees are long, so not on one.
  useEffect(() => {
    if (round.practice || from?.how !== 'gps' || (guess === 'tee' && !strict) || !next.setAt || !(next.target || next.lie || next.club || next.provisional)) return;
    if (distanceM(next.setAt, from.at) > Math.max(MOVED_M, from.accuracyM ?? 0)) setNext({ target: null, lie: null, club: null, provisional: false });
  }, [from]);
  const flag = useMemo(() => (course && hole ? (placing?.what === 'flag' ? placing.at : flagAt(course, hole, state.pins[rh.key])) : null), [course, hole, state.pins, rh.key, placing]);
  // In a competition the app may not suggest a line, so it measures to the flag until the player picks something else.
  const usual = useMemo(() => (strict ? null : reach(clubs, lie, settings.lies)), [clubs, lie, settings.lies, strict]);
  const [stretch, setStretch] = useState<Stretch | null>(null);
  const stretchOn = `${shotKey}/${lie}`;
  const far = usual !== null && stretch?.on === stretchOn ? stretch.m : usual;
  const aim: Aim | null = useMemo(() => {
    if (!hole || !from || !flag) return null;
    // A putt goes at the hole. A finger meant for the ball or the flag used to take hold of the target there, and move it.
    if (putting) return { at: flag, onTheWay: false };
    if (drag ?? next.target) return { at: (drag ?? next.target)!, onTheWay: true };
    return aimAt(hole, from.at, flag, far);
  }, [hole, from, flag, drag, next.target, far, putting]);

  /** Where the target goes once this answer is in. Null when it stays. */
  const stretched = (a: ShotAdvice | null): Stretch | null => {
    if (!aim?.far || !from || far === null || a?.kind !== 'advice' || Math.abs(a.distanceM - distanceM(from.at, aim.at)) > 3) return null;
    const { best, longer } = a.answer;
    return stretchTo(stretch, stretchOn, from.at, a.distanceM + (longer ?? best).past, far);
  };
  useEffect(() => {
    const further = stretched(advice);
    if (further) setStretch(further);
  }, [advice]);

  const forecast = useWeather(course ? round.courseId : null);
  const wind: Wind | null = state.wind ?? (forecast.now && { kmh: forecast.now.windKmh, fromDeg: forecast.now.windFromDeg, source: 'forecast' });

  // A chip is no measure of how far the club goes, so it is saved with no size of swing.
  const suggested = short && !strict ? { id: short.clubId, size: null } : shown && !strict ? { id: shown.best.clubId, size: shown.best.size } : lie === 'green' && !strict ? putter(clubs) : null;
  const club = next.club ?? suggested;
  /** The answer is for where they stand now. It takes a moment to come after a jump. */
  const onBoard = !!advice && (advice.kind !== 'advice' || !!shown || !!short);
  const answered = strict || putting || !bag || !course || !hole || !from || !aim || (onBoard && (next.laserM !== null || Math.abs(advice.distanceM - distanceM(from.at, aim.at)) < 10));
  useEffect(() => {
    if (unsure) (setAdvice(null), setShown(null), setShort(null));
  }, [unsure]);
  const clubName = clubs.find((c) => c.id === club?.id)?.name ?? null;

  // Asked for right after the plain club and made beside it, so that the smart one can follow straight away.
  const scene = useScene(course, heights, hole?.id ?? null, !strict && !!bag && clubs.length > 0);
  const picked = !putting && !!(drag ?? next.target);
  /** What is drawn as the target. When the shot isn't at the flag, it is where the smart caddie would put the ball. */
  const ring: Aim | null = aim && shown?.goes && !picked ? { at: shown.goes, onTheWay: true } : aim;

  // The whole hole from the tee, and what comes after this shot on the way. It starts with the club on the board.
  const { plan, planning } = usePlan(!strict && bag && shown?.smart && shown.asked && (!shots.length || ring?.onTheWay || open === 'more' || open === 'plan') ? { answer: shown.smart, asked: shown.asked, bag, clubs, units } : null);
  const glance: HoleGlance | null = !strict && course && hole && from && flag ? { course, hole, terrain, units, from: from.at, target: ring?.at ?? flag, reachM: usual, plan, planning, onTee: lie === 'tee' } : null;
  const planKey = `${rh.key}/plan`;
  /** It waits for the plan, unless there won't be one. */
  const planUp = !!glance && !!shown && (!!plan || scene === null) && lie === 'tee' && !shots.length && !placing && !spot && !state.paused && !unsure && !kept.later.includes(planKey);

  const steps = useFirstSteps(!state.shots.length && rh === round.holes[0] && !done && !placing && !state.paused, round.practice);
  // Marking one shows they know, so it doesn't come back with an Undo.
  useEffect(() => {
    if (state.shots.length) noteHint(round.practice ? 'steps-practice' : 'steps', 'done');
  }, [!state.shots.length]);

  const practice = usePractice({ state, course, terrain: heights, hole, bag, clubs, settings, scene });

  /** Standing at a shot to hit, with nothing else going on. Not where the last one was marked: that ball has gone. Nor on the green, which in a competition goes by how near the flag is. */
  const lastFrom = shots.at(-1)?.from;
  const ready =
    !!from && (from.how === 'gps' || from.how === 'placed') && (!round.practice || gps.still) && !(lastFrom && distanceM(from.at, lastFrom) < 15) &&
    !putting && !(strict && flag && distanceM(from.at, flag) < 20) && !done && !waiting && !open && !placing && !spot && !which && !practice?.instead && !practice?.holed;

  // ---- What the buttons do ----

  const tapped = useRef(0);
  /** The big button changes under the thumb in practice, so a tap that bounces must not press the next thing too. */
  const once = (run: () => void) => {
    if (Date.now() - tapped.current < 400) return;
    tapped.current = Date.now();
    run();
  };
  /** Practice does as the caddie says, and that isn't always straight at the flag. On the course nobody knows whether they did. */
  const toward = (round.practice && !picked && !next.club && shown?.smart?.best.lands.at) || (ring?.at ?? null);
  /** A shot from here, with everything the screen says about it now. */
  const shotAt = (at: LngLat, accuracyM: number | null): Shot => ({
    ...plain(rh.key, at, accuracyM), lie: putting ? 'green' : lie, ...(putting && !next.lie && accuracyM !== null && onEdge(course!, rh, at, accuracyM) && { edge: true }), clubId: club?.id ?? null, clubName, size: club?.size ?? null, target: putting ? flag : toward,
    advised: shown && !strict ? { clubId: shown.best.clubId, size: shown.best.size, playsLikeM: shown.playsLikeM } : null,
    wind, tempC: forecast.now?.tempC ?? null, provisional: next.provisional,
  });
  /** The same, as it was when the finger went down on Mark shot. A new club can come up before it lifts, and that isn't the one they tapped. */
  const pressed = useRef<{ on: string; at: number; from: LngLat | null; shotAt: typeof shotAt } | null>(null);
  const press = () => void (pressed.current = clubName && !waiting ? { on: shotKey, at: Date.now(), from: from?.at ?? null, shotAt } : null);
  const saveShot = async (shot: Shot) => {
    tapped.current = Date.now();
    setPlacing(null);
    setSpot(null);
    // It is safe from the moment of the tap and shows at once. A slow phone can take a while longer to put it with the round.
    setSaid({ shot: shot.id });
    if (!(await save({ kind: 'shot', shot }))) return;
    marked();
    buzz();
    announce(`Shot ${shots.length + 1} marked. ${sayShot(shot)}.`);
  };
  /** Where a tap on Mark shot would put it. Null when the GPS has to catch up first, or only the player can say. */
  const lost = !on || !!gps.problem || (!!place && !here);
  const caughtUp = here && !gps.old && !gps.catching && (round.practice || (here.time > back.current - 5000 && (here.accuracyM <= GOOD_M || Date.now() - back.current > SETTLE_MS)));
  const ball = next.ball ? { at: next.ball, accuracyM: null } : caughtUp ? { at: here.at, accuracyM: here.accuracyM } : lost && !here && !shots.length && tee ? { at: tee, accuracyM: null } : null;
  const sayAway = (m: number) => (m < FAR_M ? units.say(m) : `${Math.round(m / 1000)}\u00a0km`);
  const byHand = () => {
    setWaiting(false);
    const start = from?.at ?? course?.pack.centre;
    if (start) setPlacing({ what: 'ball', at: start, mark: true });
  };
  /** How far away they are, for the one time it is asked whether this is meant to be a real round. */
  const [farAway, setFarAway] = useState<string | null>(null);
  const asksFar = !round.practice && !round.competition && !here && place && place.distanceM > FAR_M && !state.shots.length && !Object.values(state.scores).some((s) => Object.keys(s).length) && !kept.later.includes('far');
  const mark = async (sure = false) => {
    const down = pressed.current;
    pressed.current = null;
    if (Date.now() - tapped.current < (round.practice ? 300 : AGAIN_MS)) return;
    if (asksFar && !sure) return setFarAway(sayAway(place!.distanceM));
    // The GPS was having a rest, and a second later it knows. The club is still the one that was up when they tapped.
    if (!ball && gps.catching) return void (setWaiting(true), (pressed.current = down));
    if (!ball) return lost || waiting ? byHand() : setWaiting(true);
    setWaiting(false);
    const same = down?.on === shotKey && Date.now() - down.at < PRESS_MS && (!down.from || distanceM(down.from, ball.at) < SAME_BALL_M);
    void markOrAsk((same ? down.shotAt : shotAt)(ball.at, ball.accuracyM));
  };
  /**
   * A shot put on the map by hand. With no GPS the board is about the last place they were known to be, so further off its club,
   * its lie and its target aren't this shot's.
   */
  const shotOnMap = (at: LngLat): Shot => {
    const shot = shotAt(at, null);
    if (!from || distanceM(from.at, at) <= SAME_BALL_M) return shot;
    const lie = next.lie ?? (course && hole && !strict ? guessLie(course, hole.id, at, terrain, !shots.length).lie : null);
    return {
      ...shot, lie, advised: null, ...(!next.club && { clubId: null, clubName: null, size: null }),
      target: next.target ?? (hole && flag ? aimAt(hole, at, flag, strict ? null : reach(clubs, lie, settings.lies)).at : null),
    };
  };
  /** Marks a shot, once it is clear which hole it belongs to. A wrong guess would put it, and then a score, on the wrong one. */
  const markOrAsk = async (shot: Shot) => {
    if (round.practice) return saveShot(shot);
    if (done && offer?.kind === 'next' && offer.sure) return markOn(offer.hole, 'auto', shot);
    const looks = looksOn.current?.on === rh.key ? looksOn.current.hole : null;
    // A hole with a score is over, whatever the GPS makes of it.
    const seen = offer && offer.kind !== 'score' ? offer.hole : looks;
    const elsewhere = seen ?? (done && after ? after.key : null);
    if (!elsewhere) return saveShot(shot);
    tapped.current = Date.now();
    setPlacing(null);
    // They may have put the phone away without looking, so it keeps until they answer.
    keep(() => ({ asking: { hole: elsewhere, seen: !!seen, shot } }));
  };
  /** On another hole than the one showing, whose club and lie would be wrong for it. */
  const markOn = async (key: string, why: 'auto' | 'player', { from: at, accuracyM, at: time }: Shot) => {
    tapped.current = Date.now();
    await goTo(key, why);
    const shot: Shot = { ...plain(key, at, accuracyM), lie: shotsOn(state, key).length ? null : 'tee', at: time };
    if (!(await save({ kind: 'shot', shot }))) return;
    buzz();
    setSaid({ shot: shot.id });
  };
  const answer = ({ shot }: NonNullable<typeof which>, key: string) => {
    keep(() => ({ asking: null, stay: Date.now() }));
    void (key === rh.key ? saveShot(shot) : markOn(key, 'player', shot));
  };
  // Tapped before the GPS had caught up, so it is marked as soon as it has, with the club for there.
  useEffect(() => {
    if (!waiting) return;
    if (!ball && lost) return byHand();
    if (ball && answered) return void mark();
    const t = window.setTimeout(ball ? () => void mark() : byHand, ball ? CLUB_MS : WAIT_MS);
    return () => window.clearTimeout(t);
  }, [waiting, !!ball, lost, answered]);

  const startPlacing = (what: Place) => {
    setOpen(null);
    setSpot(null);
    const start = from?.at ?? course!.pack.centre;
    if (what === 'flag') setPlacing({ what, at: flag ?? start });
    else if (what === 'ball') setPlacing({ what, at: start, mark: false });
    else if (what === 'forgotten') setPlacing({ what, at: start });
    else setPlacing({ what: 'shot', id: what.shot.id, at: what.shot.from });
  };
  const changeLook = () => void saveSettings({ courseLook: look === 'photo' ? 'drawn' : 'photo' });

  const undone = useRef(0);
  const undo = async (click: { timeStamp: number }) => {
    const e = state.lastEvent;
    // A tap that bounced would take back two things, and one right after Mark shot would take back what came before it.
    if (!e || bounced(click, 350) || Date.now() - Math.max(undone.current, tapped.current) < 400) return;
    undone.current = Date.now();
    tapped.current = 0; // marking it again straight away is meant
    const what = sayEvent(e, state);
    const took = await save({ kind: 'undo', event: e.id });
    setSaid(null);
    if (took) toast(`Took back ${what}.`, { label: 'Put back', run: () => void save({ kind: 'undo', event: took.id }) });
  };

  const goTo = async (key: string, why: 'auto' | 'player' | 'skip' = 'player') => {
    setWaiting(false);
    setOpen(null);
    setPlacing(null);
    setSpot(null);
    if (key === rh.key) return;
    await save({ kind: 'goto', hole: key, why });
    // Nobody is still looking for a ball on the hole they have left.
    keep(() => ({ searching: null, ...(why !== 'auto' && { stay: Date.now() }) }));
  };
  const scoreDone = async (finished: boolean) => {
    if (!finished) {
      // Closed for now. That doesn't say they are still on the hole: they may be on the next tee with a club in their hand.
      keep((k) => ({ later: [...new Set([...k.later, `${rh.key}/score`, ...(offer ? [`${rh.key}/${offer.kind}`] : [])])] }));
      return setOpen(null);
    }
    const key = rh.key;
    if (unscored.length) toast(`No score yet for ${join(unscored.map((p) => whose(round, p)))} on hole ${rh.number}.`, { label: 'Add', run: () => go(`play/${encodeURIComponent(roundId)}/card/${encodeURIComponent(key)}`) });
    if (after) await goTo(after.key, 'auto');
    else setOpen('finish');
  };

  /** A shot nobody marked at the time goes in after the last one that was further from the green. */
  const addForgotten = async (at: LngLat) => {
    const d = (p: LngLat) => (hole ? distanceM(p, hole.green.centre) : 0);
    const shot: Shot = { ...plain(rh.key, at, null), lie: course && hole && !strict ? guessLie(course, hole.id, at, terrain, false).lie : null };
    const before = shots.findLast((s) => d(s.from) > d(at));
    if (await save({ kind: 'shot', shot, after: before?.id ?? (shots.length ? null : undefined) })) setOpen({ shot: shot.id });
  };

  const put = (at: LngLat) => {
    if (placing) return setPlacing({ ...placing, at });
    setSpot({ hole: rh.key, at, by: here?.at ?? null });
  };
  const placed = async (click: { timeStamp: number }) => {
    if (!placing || bounced(click)) return;
    if (placing.what === 'flag') await save({ kind: 'pin', hole: rh.key, pin: { where: 'placed', at: placing.at } });
    else if (placing.what === 'shot') await save({ kind: 'shotChange', shot: placing.id, change: { from: placing.at, accuracyM: null } });
    else if (placing.what === 'forgotten') await addForgotten(placing.at);
    else if (placing.mark) return markOrAsk(shotOnMap(placing.at));
    else setNext({ ball: placing.at, ballGps: gps.fix?.at ?? null });
    setPlacing(null);
  };

  // A note is for the next time they play the hole, so earlier rounds' notes are here too. Read once: it goes through every round here.
  const [before, setBefore] = useState<Record<string, string>>({});
  useEffect(() => {
    let there = true;
    oldNotes(round.courseId, round.id).then((n) => there && setBefore(n), () => undefined);
    return () => void (there = false);
  }, [round.id]);
  const other = round.holes.find((h) => h.holeId === rh.holeId && h.key !== rh.key);
  const wrote = state.notes[rh.key] ?? (other && state.notes[other.key]) ?? before[rh.holeId] ?? '';

  // ---- The map ----

  const area = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const { small, edges, toggle, turns, moving, on: finger } = usePanel(area, panel, side);

  // The flag stands up from the green, so it needs more room than the green under whatever is at the top of the map. The credits
  // are up beside Back, so the hole can start just over the board. Over the small one there has to be room for a word of warning
  // as well, or the map would move each time there is one.
  const overIt = round.practice || planUp || !!steps || kept.searching !== null;
  /** Hardly any map between the two. The flag is drawn smaller then, or it wouldn't fit. */
  const tight = !side && !small && overIt && edges.clear < 130;
  const room = useMemo(() => {
    const top = overIt ? edges.top + (tight ? 18 : 34) : small ? 84 : side ? edges.top : 68;
    return side ? { ...edges, top, bottom: 48 } : { ...edges, top, left: 78, bottom: small ? edges.board + 86 : edges.panel + (tight ? 16 : 26) };
  }, [edges, side, small, overIt, tight]);

  // The map shows what is left of the hole. It only moves when that has changed a good deal, which also saves the battery.
  const stage = useRef({ key: '', d: 0, n: 0 });
  const d = from && hole ? distanceM(from.at, hole.green.centre) : 0;
  const inPlay = from && (from.how === 'gps' || from.how === 'placed' || from.how === 'old' || from.how === 'shot') && (shots.length > 0 || d < (hole?.lineLengthM ?? 0) * 0.8);
  // A shot from earlier can be anywhere on the hole.
  const whole = placing?.what === 'shot' || placing?.what === 'forgotten';
  const base = `${rh.key}/${shots.length}/${!!inPlay}/${walkingToTee}/${recentred}/${whole}`;
  if (stage.current.key !== base || d < stage.current.d * 0.62 || d > stage.current.d * 1.3 + 20) stage.current = { key: base, d, n: stage.current.n + 1 };
  const fit = useMemo(() => {
    if (!hole || !from) return null;
    const f = localFrame(hole.green.centre);
    const green = [[15, 0], [-15, 0], [0, 15], [0, -15]].map((p) => f.toLngLat(p as [number, number]));
    if (walkingToTee && toTee < 400) return { key: `${stage.current.n}`, points: [...hole.line, here!.at, ...green], up: holeBearing(hole) };
    if (!inPlay || whole) return recentred || whole ? { key: `${stage.current.n}`, points: [...hole.line, ...green], up: holeBearing(hole) } : null;
    return { key: `${stage.current.n}`, points: [from.at, ...(aim ? [aim.at] : []), ...green], up: headingTo(from.at, hole.green.centre) };
  }, [stage.current.n, hole]);

  // Opened again in the middle of a hole, the club comes first and then the map, which keeps the phone busy for a second or two.
  const [showMap, setShowMap] = useState(false);
  const clubUp = onBoard || strict || !bag || !hole;
  // The smart one too, if it isn't long: with the phone that busy, its answer couldn't be shown.
  const lastWord = clubUp && (advice?.kind !== 'advice' || !!short || !!shown?.smart || scene === null);
  useEffect(() => {
    if (showMap) return;
    const t = window.setTimeout(() => setShowMap(true), lastWord ? 0 : clubUp ? SMART_MS : 2500);
    return () => window.clearTimeout(t);
  }, [clubUp, lastWord]);

  // ---- Words ----

  const card = playerHole(state, me.id, rh);
  const info = useMemo(() => (hole && course ? holeInfo(course, hole.id, cardOf(round, me.id), rh.lap) : null), [course, hole, round, me.id, rh.lap]);
  const par = card.par ?? (info && (sayFact(info.par) || null));
  const index = card.strokeIndex ?? (info && (sayShort(info.strokeIndex) || null));
  const length = card.lengthM ?? info?.lengthM.value ?? null;
  const gets = strokesOn(state, me.id, rh);
  const spoken = `Hole ${rh.number}${par ? `, par ${par}` : ''}${length ? `, ${units.show(length)} ${units.long}` : ''}`;
  // The club is at the top of the board, whatever they scrolled down to for the last shot.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => void scroller.current?.scrollTo(0, 0), [shotKey]);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) announce(spoken);
    first.current = false;
    setSaid(null);
    setAdvice(null); // or a hole that isn't on the map would be marked with the last one's club
    setShown(null);
    setShort(null);
  }, [rh.key]);

  const to = spot?.hole === rh.key && !placing ? spot.at : null;
  const measure = useMemo(() => {
    if (!to || !from) return null;
    // On the green a climb would be help with a putt, so there it is only how far.
    const putt = lie === 'green' && !!flag && distanceM(to, flag) < 40;
    const t = course && goodHeights(course.pack) && !putt ? terrain : null;
    return { there: distanceM(from.at, to), up: climb(t, from.at, to), on: flag && distanceM(to, flag), onUp: flag && climb(t, to, flag) };
  }, [to, from, flag, terrain, course, lie]);
  useEffect(() => {
    if (measure) announce(`${units.say(measure.there)} there.${measure.on === null ? '' : ` Then ${units.say(measure.on)} to the flag.`}`);
  }, [to]);

  const notes: Note[] = [];
  const number = (key: string) => roundHole(state, key)?.number ?? '';
  if (offer?.kind === 'other') notes.push({ ask: true, text: `You look to be on hole ${number(offer.hole)}.`, actions: [[`Go to ${number(offer.hole)}`, () => void goTo(offer.hole)], ['No', () => (keep(() => ({ stay: Date.now() })), setOffered(null))]] });
  else if (offer && !done) {
    notes.push({ ask: true, text: `Hole ${rh.number} has no score yet.`, actions: [['Score', () => setOpen('score')], ...(offer.kind === 'next' ? [[`Go to ${number(offer.hole)}`, () => void goTo(offer.hole)] as [string, () => void]] : [])] });
  }
  const saidShot = said && shots.find((s) => s.id === said.shot);
  let saidNote: Note | null = null;
  if (saidShot) {
    const n = shots.indexOf(saidShot);
    const before = shots[n - 1];
    const went = before && !strict && shotLength(state, before);
    saidNote = {
      text: `${saidShot.provisional ? 'Provisional' : `Shot ${n + 1}`} saved: ${sayShot(saidShot)}.${went && !small ? ` The one before went ${units.say(went)}.` : ''}`,
      actions: [[saidShot.clubName ? 'Change' : 'Add club', () => setOpen({ shot: saidShot.id })]],
    };
    notes.push(saidNote);
  }
  if (phoneFull) notes.push({ text: 'This phone looks full. Your round is safe so far, but free some space soon.', warn: true });
  if (spare) notes.push({ ask: true, text: 'Is the first ball found?', actions: [['Found', () => void save({ kind: 'provisional', hole: rh.key, use: 'leave' })], ['Lost', () => void save({ kind: 'provisional', hole: rh.key, use: 'keep' })]] });
  if (!course) notes.push({ text: 'This course isn’t on this phone any more, so there are no distances. You can still mark shots and keep score.', actions: [['Get it', () => go(coursePath(round.courseId))]] });
  else if (!hole) notes.push({ text: `Hole ${rh.number} isn’t on the map. You can still mark shots and keep score.` });
  if (on && gps.finding && !shots.length) notes.push({ text: 'Finding you…' });
  if (!on && !state.paused) notes.push({ ask: allowed !== 'no' && !shots.length, text: allowed === 'no' ? 'Location is off for this app, so put your ball on the map by hand.' : 'Turn on location for distances from where you stand.', actions: allowed === 'checking' ? [] : [[allowed === 'no' ? 'Try again' : 'Turn on', () => setAsked(true)]] });
  else if (gps.problem && !here) notes.push({ text: gps.problem, warn: true });
  else if (place && !here) notes.push({ text: `You’re ${sayAway(place.distanceM)} from the course. Distances are from ${from?.how === 'tee' ? 'the tee' : from?.how === 'shot' ? 'your last shot' : 'your ball on the map'}.` });
  else if (here && gps.old) notes.push({ text: 'No GPS for a while. Distances are from where you were.', warn: true });
  else if (here && here.accuracyM > GOOD_M && !next.ball) notes.push({ text: `GPS is rough here: up to ${units.say(here.accuracyM)} out.`, warn: true });
  if (time.late && !shots.length) notes.push({ text: time.late, warn: true });
  if (screenOff && !shots.length && rh === round.holes[0]) notes.push({ text: small ? 'The screen may turn off. See Menu.' : `Screen may turn off: ${/Low power/.test(screenOff) ? 'check low power mode' : 'set auto-lock to never'}.`, warn: true }); // all of it is under More
  if (wrote && !shots.length) notes.push({ text: `Your note: ${wrote.length > 110 ? `${wrote.slice(0, 100)}…` : wrote}` });
  const fromLast = here && lastShot && !lastShot.end && !next.ball && distanceM(here.at, lastShot.from) > 15 ? `${units.say(distanceM(here.at, lastShot.from))} from your last shot` : null;
  // The whole board says it beside the club.
  if (small && !strict && !putting && !short && advice?.kind === 'advice' && advice.missing.length) notes.push({ text: `${advice.missing.join('. ')}.` });
  if (fromLast && !next.ball && !round.practice && !done) notes.push({ text: `${fromLast}.`, quiet: true });
  if (next.ball && here) notes.push({ text: 'Your ball was put on the map by hand.', actions: [['Use GPS', () => setNext({ ball: null, ballGps: null })]] });
  // For someone new, and only on a tee with nothing else to say. The first tee has its own.
  // Only what is on the screen: the small panel has no chance line, wind button or three dots.
  const hint = useHint(!notes.length && !walkingToTee && !shots.length && rh !== round.holes[0] && !state.paused && !placing && !spot && (strict || lastWord) ? `${roundId}/${rh.key}` : null, small ? ['why', 'change'] : strict ? ['why', 'change'] : shown?.smart ? undefined : ['why']);
  if (hint) notes.push({ text: hint.text, actions: [['Got it', hint.putAway]] });
  const note = notes[0];

  // ---- The next step ----

  const facing = walking(trail.current);
  const sinceM = lastShot && from && (from.how === 'gps' || from.how === 'old') ? distanceM(from.at, lastShot.from) : 0;
  const step = stepOf({
    paused: state.paused,
    placing: placing && (placing.what === 'ball' && placing.mark ? 'mark' : placing.what),
    practice: round.practice ? { penalty: practice?.penalty?.why ?? null, onGreen: !!practice?.onGreen, walking: !practice || !!practice.walking } : null,
    done: !done ? null : state.skipped.includes(rh.key) ? 'skipped' : 'scored',
    hole: rh.number,
    next: after?.number ?? null,
    shots: shots.length,
    provisional: next.provisional,
    waiting: waiting ? (gps.catching ? 'soon' : 'long') : null,
    finding: on && gps.finding,
    toTee: walkingToTee && tee && here ? `${units.say(toTee)}${facing === null ? ' away' : `, ${whichWay(headingTo(here.at, tee), facing)}`}` : null,
    still: from?.how !== 'placed' && sinceM <= Math.max(STILL_M, from?.accuracyM ?? 0),
    lost: !!hole && !!course && from?.how === 'shot',
    near: near.flag || putting,
    putting,
    putted: shots.at(-1)?.lie === 'green',
    knows,
  } satisfies Now);
  /** The ball may have been putted since the last mark, so the score sheet asks. */
  const moved = !lastShot || !from || movedSince(lastShot, pin, from.how === 'shot' || from.how === 'tee' ? null : from);
  const asks = !!note?.ask && !placing && !state.paused && !done;
  const mine = state.scores[me.id]?.[rh.key] ?? null;
  const act = {
    resume: () => void save({ kind: 'resume' }),
    put: placed,
    mark: (e: React.MouseEvent) => (round.practice || !bounced(e)) && void mark(),
    // It was going to the target, so that is the best place to start looking.
    place: () => from && setPlacing({ what: 'ball', at: lastShot?.target ?? from.at, mark: false }),
    instead: () => once(practice!.instead!.run),
    next: () => once(() => after && void goTo(after.key, round.practice ? 'player' : 'auto')),
    finish: () => once(() => setOpen('finish')),
  }[step.act] as (e: React.MouseEvent) => void;
  const toldKind = useRef(step.kind);
  useEffect(() => {
    // What to do has changed by itself. A shot that was just marked has its own words.
    if (toldKind.current !== step.kind && ['green', 'where', 'done', 'penalty', 'puttOut'].includes(step.kind)) announce(step.line);
    toldKind.current = step.kind;
  }, [step.kind]);
  // The figures in it change at every step, and nobody wants that read out. What it is about is worth a word.
  const about = note && note !== saidNote && (note.warn || note.actions?.length) ? note.text.replace(/\d+/g, '') : '';
  useEffect(() => {
    if (about) announce(note!.text);
  }, [about]);

  const facts = (
    <header>
      <button className="hole-sign" aria-label={`Hole ${rh.number}. Choose another hole`} onClick={() => setOpen('holes')}>
        {rh.number}
      </button>
      <div>
        <h1 tabIndex={-1}>
          <span className="sr">Hole {rh.number}. </span>
          {par ? `Par ${par}` : small ? 'No par' : 'Par not known'}
        </h1>
        <p className="hole-facts">
          {index && <span>Index {index}</span>}
          {length !== null && (
            <span>
              {card.lengthM === null && info?.lengthM.source === 'derived' && 'About '}
              {units.say(length)}
            </span>
          )}
          {gets !== 0 && <span className="gets">{`You ${gets > 0 ? 'get' : 'give'} ${Math.abs(gets)}`}<span className="in-full"> {Math.abs(gets) === 1 ? 'stroke' : 'strokes'}</span></span>}
        </p>
      </div>
    </header>
  );

  return (
    <main className="map-screen round" data-hole={rh.key} data-side={side || undefined} data-small={small || undefined} data-tight={tight || undefined} data-practice={round.practice || undefined} data-placing={placing?.what}>
      <div className="map-area" ref={area} data-dim={calm.dim || undefined} style={{ '--panel': `${edges.panel}px`, '--credit': `${edges.panel + (side ? 8 : 5)}px` } as React.CSSProperties}>
        {course && opened !== undefined && showMap && (
          <MapSafety
            onRetry={() => {
              if (missing) return location.reload();
              RoundMap = lazy(loadMap); // the old one remembers that it failed
              setRecentred((n) => n + 1);
            }}
          >
            <Suspense fallback={null}>
              <RoundMap
                {...{ course, photo, look, sharper, state, shots, placing, flag, practice, units, fit }}
                aim={ring}
                putting={putting}
                plan={!drag && plan && plan.shots.length > 1 ? plan : null}
                land={!strict && !drag && short && short.kind !== 'putt' ? short.land : null}
                smart={!strict && !drag ? (shown?.smart?.best ?? null) : null}
                hole={hole?.id ?? null}
                padding={room}
                label={placing ? 'Map. Enter puts it at the cross in the middle.' : `Map of hole ${rh.number}. Enter measures to the cross in the middle.`}
                from={from?.at ?? null}
                gps={on ? gps : null}
                ball={next.ball}
                spot={to}
                onTap={put}
                onTarget={(at) => (setDrag(null), setNext({ target: at }))}
                onDrag={setDrag}
              />
            </Suspense>
          </MapSafety>
        )}

        <div className="map-top">
          <BackButton to="play" />
          {round.practice && <PracticeBar practice={practice} units={units} />}
          {steps && <FirstSteps practice={round.practice} onDone={steps} />}
          {planUp && !steps && <HolePlanCard {...glance!} onOpen={() => setOpen('plan')} onHide={() => keep((k) => ({ later: [...k.later, planKey] }))} />}
          {kept.searching !== null && <Search since={kept.searching} onDone={(lost) => (keep(() => ({ searching: null })), spare ? void save({ kind: 'provisional', hole: rh.key, use: lost ? 'keep' : 'leave' }) : lost && setOpen('penalty'))} />}
        </div>
        {!side && (
          <div className="map-menu">
            <Tool icon="menu" text="Menu" label="Menu" onClick={() => setOpen('more')} />
          </div>
        )}
        <div className="map-tools">
          {side && <SizeTool small={small} onTap={toggle} />}
          {side && <Tool icon="menu" text="Menu" label="Menu" onClick={() => setOpen('more')} />}
          {hole && <Tool icon="shot" text="Flag" label="Where the flag is" onClick={() => setOpen('flag')} />}
          {course && <Tool icon="here" text="Centre" label="Centre on what is left of the hole" onClick={() => setRecentred((n) => n + 1)} />}
        </div>
        <Explain />
      </div>

      <section className="hole-panel" ref={panel} aria-label="Hole" data-full={(!strict && !placing && !state.paused && !!hole) || undefined} data-glance={(!!hole && !!course && !state.paused) || undefined} {...finger}>
        {!side && <Grab small={small} onTap={toggle} />}
        <div className="hole-scroll" ref={scroller}>
          <div className="hole-board">
            {facts}
            {state.paused ? (
              <Brief big="Paused">The GPS is off and the clock has stopped.</Brief>
            ) : placing ? (
              <Brief big={PUT_NAMES[placing.what]} to="To the flag" far={!hole || !flag || !from ? undefined : sayFar(distanceM(placing.what === 'flag' ? from.at : placing.at, flag), units)} label="What you’re putting on the map" />
            ) : done ? (
              <Brief big={mine?.pickedUp ? 'Picked up' : mine ? 'In the hole' : 'Skipped'} to="Score" far={mine?.strokes ? String(mine.strokes) : undefined} label="How the hole went" />
            ) : !hole || !course || !from ? (
              <Brief big={`Hole ${rh.number}`}>No distances for this hole.</Brief>
            ) : unsure ? (
              <Brief big="Finding you…" busy>
                Hold still for a moment.
              </Brief>
            ) : measure ? (
              small ? (
                <Brief big={units.say(measure.there)} label="How far to there">
                  To there.{measure.on === null ? '' : ` Then ${units.say(measure.on)} to the flag.`}
                </Brief>
              ) : (
                <Reading
                  figures={[
                    ['To there', units.show(measure.there), measure.up === null ? '' : sayClimb(measure.up, units)],
                    ['On to the flag', measure.on === null ? null : units.show(measure.on), measure.onUp === null ? '' : sayClimb(measure.onUp, units)],
                  ]}
                  unit={units.short}
                />
              )
            ) : (
              <>
                {!small && !putting && (
                  <Greens course={course} hole={hole} from={from.at} units={units} aside={fromLast ?? undefined} title={`${FROM[from.how]}${from.accuracyM === null ? '' : ` (±${units.say(from.accuracyM)})`}`} />
                )}
                {aim && (
                  <Advice
                    key={rh.key}
                    course={course}
                    terrain={heights}
                    bag={bag}
                    clubs={clubs}
                    settings={settings}
                    units={units}
                    from={from.at}
                    accuracyM={from.accuracyM}
                    target={aim.at}
                    onTheWay={aim.onTheWay}
                    lie={lie ?? 'fairway'}
                    lieKnown={lie !== null}
                    onLie={(l) => setNext({ lie: l })}
                    weather={forecast.now}
                    weatherAgeMs={forecast.ageMs}
                    wind={state.wind}
                    onWind={(w) => void save({ kind: 'wind', wind: w })}
                    laserM={next.laserM}
                    onLaser={(laserM) => setNext({ laserM, laserAt: laserM === null ? null : from.at })}
                    club={next.club}
                    onClub={(club) => setNext({ club })}
                    competition={strict}
                    small={small}
                    putting={putting}
                    scene={scene}
                    strideM={calm.strideM}
                    flag={flag}
                    picked={picked}
                    moves={(a) => !!stretched(a)}
                    onAdvice={setAdvice}
                    onShown={setShown}
                    hole={hole}
                    onShort={setShort}
                    moment={{ round: roundId, shot: shotKey, ready, walks: on && !round.practice && !!here }}
                  />
                )}
              </>
            )}
          </div>
        </div>
        {!small && <WholeLines scroller={scroller} moving={moving} turns={turns} />}

        {measure && !placing && !state.paused && !done ? (
          <div className="round-strip spread">
            {!putting && (
              <button className="btn small on-board" onClick={() => (setNext({ target: to! }), setSpot(null), setShown(null))}>
                Aim here
              </button>
            )}
            <button className="btn small on-board" onClick={() => (practice ? practice.goTo(to!) : setNext({ ball: to!, ballGps: gps.fix?.at ?? null }), setSpot(null), setShown(null))}>
              {practice ? 'Stand there' : 'My ball is here'}
            </button>
            <button className="btn small on-board" onClick={() => setSpot(null)}>
              Clear
            </button>
          </div>
        ) : (
          <div className="round-strip" data-warn={(!asks && note?.warn) || undefined}>
            <div>
              <p className="to-do">{asks ? note!.text : step.line}</p>
              {!asks && !placing && !state.paused && (note ? <p className="strip-note" data-quiet={note.quiet || undefined}>{note.text}</p> : !small && (shots.length > 0 || rh !== round.holes[0]) && <p className="strip-note" data-quiet>{sayRoundTime(time)}</p>)}
            </div>
            {!placing &&
              !state.paused &&
              note?.actions?.map(([label, run]) => (
                <button key={label} className="btn small on-board" onClick={run}>
                  {label}
                </button>
              ))}
          </div>
        )}

        <div className={`round-do${step.act === 'put' ? ' placing' : step.act === 'resume' ? ' alone' : step.holed ? ' two-ways' : ''}`}>
          {step.act === 'put' ? (
            <button className="side-btn" onClick={() => setPlacing(null)}>
              Cancel
            </button>
          ) : (
            step.act !== 'resume' && (
              <button className="side-btn" disabled={!state.lastEvent} aria-label={state.lastEvent ? `Undo ${sayEvent(state.lastEvent, state)}` : 'Nothing to undo'} onClick={(e) => void undo(e)}>
                <Icon name="undo" />
                Undo
              </button>
            )
          )}
          <button
            className="mark"
            data-quiet={step.quiet || undefined}
            disabled={step.act === 'mark' && ((!course && !ball) || (round.practice && (!practice || !!practice.walking)))}
            onPointerDown={step.act === 'mark' ? press : undefined}
            onClick={act}
          >
            {step.label}
            {step.act === 'mark' && <small>{step.small ?? ([clubName, lie && lie !== 'tee' && LIE_NAMES[lie].toLowerCase()].filter(Boolean).map(unbroken).join(', ') || (round.practice ? `shot ${shots.length + 1}` : 'before you hit it'))}</small>}
            {step.act === 'place' && <small>{step.small}</small>}
          </button>
          {step.holed ? (
            <button className="mark holed" onClick={() => once(() => setOpen('score'))}>
              In the hole
              <small>finish hole {rh.number}</small>
            </button>
          ) : (
            step.act !== 'put' &&
            step.act !== 'resume' && (
              <button className="side-btn" onClick={() => setOpen('score')}>
                <Icon name="card" />
                Score
              </button>
            )
          )}
        </div>
      </section>
      <RoundSheets
        {...{ open, setOpen, state, course, terrain, hole, glance, rh, me, shots, clubs, units, photo, changeLook, next, setNext, save, goTo, screenOff, wrote, moved }}
        look={photo || sharper ? look : null}
        scoreDone={(finished) => void scoreDone(finished)}
        place={startPlacing}
        again={(shot) => setNext({ ball: shot.from, ballGps: gps.fix?.at ?? null, lie: shot.lie })}
        search={() => (keep(() => ({ searching: Date.now() })), setOpen(null))}
        time={<RoundClock time={time} />}
      />
      <Sheet open={!!which} onClose={() => keep(() => ({ asking: null }))} title="Which hole is this shot on?" close="Cancel">
        {which && (
          <div className="finish">
            <p>{which.seen ? `You look to be on hole ${number(which.hole)}, and the app is on hole ${rh.number}.` : `Hole ${rh.number} has a score already.`}</p>
            {[which.hole, rh.key].map((key, i) => (
              <button key={key} className={i ? 'btn grey' : 'btn'} onClick={() => answer(which, key)}>
                {holeLabel(round, roundHole(state, key)!)}
              </button>
            ))}
          </div>
        )}
      </Sheet>
      <FarAway far={farAway} round={round} course={course} onClose={() => setFarAway(null)} onReal={() => (setFarAway(null), keep((k) => ({ later: [...k.later, 'far'] })), void mark(true))} />
      <Sheet open={!!refused} onClose={() => setRefused(null)} title="Location is off">
        <p className="lead">{refused}</p>
        <p className="note">You can play without it. Tap Mark shot, then tap the map where your ball is.</p>
      </Sheet>
    </main>
  );
}

const PUT_NAMES = { ball: 'Your ball', flag: 'The flag', shot: 'That shot', forgotten: 'That shot' } as const;
/** Two lines break between the club and the lie, and not in the middle of either. */
const unbroken = (part: unknown): string => String(part).replace(/ /g, '\u00a0');

interface Note {
  text: string;
  /** It wants an answer before anything else, so it takes the place of what to do next. */
  ask?: boolean;
  warn?: boolean;
  /** Nice to know, and left out where the club and the reason need the room. */
  quiet?: boolean;
  actions?: [label: string, run: () => void][];
}
/** If the map fails, only the map is lost. Distances, marking and scoring carry on. */
class MapSafety extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="map-broken" role="alert">
        <p>
          <b>The map stopped working.</b> Distances, marking and scoring still work.
        </p>
        <button className="btn small" onClick={() => (this.props.onRetry(), this.setState({ failed: false }))}>
          Try the map again
        </button>
      </div>
    );
  }
}

/** A shot with nothing known about it but where. */
const plain = (hole: string, from: LngLat, accuracyM: number | null): Shot => ({
  id: newId(), hole, from, accuracyM, lie: null, clubId: null, clubName: null, size: null, target: null, advised: null, wind: null, tempC: null,
  end: null, provisional: false, dead: false, at: Date.now(),
});
const putter = (clubs: PlayingProps['clubs']) => {
  const p = clubs.find((c) => c.kind === 'putter' && c.enabled);
  return p ? { id: p.id, size: 'full' as const } : null;
};

/** Counts down the three minutes. It runs on the clock, so a reload or a locked screen doesn't stop it. */
function Search({ since, onDone }: { since: number; onDone: (lost: boolean) => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  const left = since + SEARCH_MS - now;
  const up = left <= 0;
  useEffect(() => {
    if (up) {
      buzz([200, 100, 200]);
      announce('Three minutes are up. The ball is lost.');
    }
  }, [up]);
  return (
    <div className="search-clock" role="timer" aria-label={up ? 'Three minutes are up' : `${clock(left)} left to look`}>
      <b>{up ? 'Time’s up' : clock(left)}</b>
      <button className="nav-btn" onClick={() => onDone(false)}>
        Found
      </button>
      <button className="nav-btn" onClick={() => onDone(true)}>
        Lost
      </button>
    </div>
  );
}
