import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { shortName, type Bag, type Club, type Settings } from '../../bag/model.ts';
import type { Option } from '../../caddie/calculator.ts';
import type { CaddieAnswer, CaddieQuestion, Choice } from '../../caddie/caddie.ts';
import type { SwingSize } from '../../caddie/calibrate.ts';
import { eitherSide, goesTo, sameSetup, stillHolds, withSmart } from '../../caddie/joined.ts';
import type { Scene } from '../../caddie/scene.ts';
import { lineOf, shotQuestion, type ShotAdvice, type ShotSetup } from '../../caddie/shot.ts';
import type { ShortShot } from '../../caddie/short.ts';
import { stanceAt, stanceReason } from '../../caddie/stance.ts';
import { relativeWind } from '../../caddie/wind.ts';
import { wayWords } from '../../caddie/ways.ts';
import { aimWords, besideWords, chanceWords, confidenceWords, shotReason, SWING_WORDS, unmappedWords } from '../../caddie/words.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import type { Lie, Wind } from '../../round/types.ts';
import { compassPoint, sayAge, type WeatherHour } from '../../round/weather.ts';
import { useAsk } from '../../worker/client.ts';
import { announce } from '../announce.tsx';
import { Estimate, Icon } from '../controls.tsx';
import { Sheet } from '../layout.tsx';
import type { Units } from '../units.ts';
import './advice.css';
import { SayIt, type Moment } from './SayIt.tsx';
import { Brief, LieButton, LieKeys, sayFar } from './Brief.tsx';
import { KIND_WORDS, landWords, ShortGame, useShortGame } from './ShortGame.tsx';
import { ShotSheet } from './ShotSheet.tsx';
import { useSmart, type SceneNow } from './smart.ts';
import { clubSaid, farWords, greenSides, shortSaid, type Spoken } from './spoken.ts';
import { WhySheet } from './WhySheet.tsx';

export interface PickedClub {
  id: string;
  size: SwingSize;
}
export interface AdviceProps {
  course: Course;
  /** Undefined while the heights are being opened. */
  terrain: Terrain | null | undefined;
  /** Null, or no clubs, and only distances show. */
  bag: Bag | null;
  clubs: Club[];
  settings: Settings;
  units: Units;
  from: LngLat;
  /** How far out that could be. It widens the scatter. */
  accuracyM?: number | null;
  target: LngLat;
  /** The target is a spot on the way, because the flag is out of reach or round a corner. */
  onTheWay?: boolean;
  lie: Lie;
  /** False when nobody knows what the ball is on, and `lie` is only what the club was worked out for. */
  lieKnown?: boolean;
  onLie: (lie: Lie) => void;
  /** The forecast for now, and how long ago it was fetched. */
  weather: WeatherHour | null;
  weatherAgeMs: number | null;
  /** What the player said the wind is, used instead of the forecast. */
  wind: Wind | null;
  onWind: (wind: Wind | null) => void;
  /** Typed from a laser for this shot. */
  laserM?: number | null;
  onLaser?: (metres: number | null) => void;
  /** The club the player says they are hitting, if it isn't the one suggested. */
  club?: PickedClub | null;
  onClub?: (club: PickedClub | null) => void;
  competition: boolean;
  /** The small board, with only what someone new needs. */
  small?: boolean;
  /** On the green: how far to the flag, and nothing else. */
  putting?: boolean;
  /** The ground round the hole, for the smart caddie. Null, and only the plain advice shows. */
  scene?: SceneNow;
  /** Metres to go before the smart caddie is asked again, while they walk. */
  strideM?: number;
  flag?: LngLat | null;
  /** For the slope of its green. */
  hole?: Hole | null;
  /** The player chose the target. */
  picked?: boolean;
  /** Whether a plain answer will move the target, so that another one is on its way. The first club of a hole waits for that, and doesn't come up twice. */
  moves?: (advice: ShotAdvice) => boolean;
  /** Told each new plain answer. Null while there isn't one. */
  onAdvice?: (advice: ShotAdvice | null) => void;
  /** Told what is on the board, so that Mark shot can fill in the club and the map can show where it goes. */
  onShown?: (shown: Shown | null) => void;
  /** Told the chip, pitch or bunker shot on the board instead. Null when there isn't one. */
  onShort?: (shot: ShortShot | null) => void;
  /** For the voice, where there is one: which shot this is, and whether they are standing at it. */
  moment?: Moment;
}
type Advised = Extract<ShotAdvice, { kind: 'advice' }>;
/** The club on the board, and what goes with it. */
export interface Shown {
  best: Option;
  playsLikeM: number | null;
  /** Null when it is the plain advice that is up. */
  smart: CaddieAnswer | null;
  /** What `smart` was worked out from. The plan for the hole goes on from there. */
  asked: CaddieQuestion | null;
  /** Where the smart caddie would put it, when that isn't by the flag. The player's own target stays where they put it. */
  goes: LngLat | null;
}

/** The target rarely moves more than once, so this many answers in a row that weren't the last word is enough waiting. */
const MOST_MOVES = 3;
/** How long the first plain club of a hole waits for the smart one. On a phone in the middle of the range that comes about 0.4 s after it. */
const FIRST_MS = 500;
/** Share of shots into trees from which another way past them is worth a line. */
const STUCK = 0.25;
/** A forecast older than this is worth a word. */
const OLD_FORECAST_MS = 3 * 3_600_000;

/** What to hit and why. In a competition, only how far. */
export function Advice(p: AdviceProps) {
  const { course, terrain, bag, clubs, settings, units: u, from, target, lie, weather, competition } = p;
  const wind: Wind | null = (!competition && p.wind) || (weather && { kmh: weather.windKmh, fromDeg: weather.windFromDeg, source: 'forecast' });
  const effect = settings.lies?.[lie];
  const laserM = p.laserM ?? null;
  const question = useMemo(
    () =>
      shotQuestion(course, terrain ?? null, {
        from,
        target,
        lie,
        wind,
        tempC: weather?.tempC ?? null,
        pressureHpa: weather?.pressureHpa ?? null,
        firmness: settings.firmness ?? 'normal',
        windGrowsWithHeight: settings.windGrowsWithHeight,
        laserM,
        competition,
        effect,
        accuracyM: p.accuracyM ?? null,
      }),
    [
      course, terrain, from[0], from[1], target[0], target[1], lie, wind?.kmh, wind?.fromDeg, wind?.source, weather?.tempC, weather?.pressureHpa, settings.firmness,
      settings.windGrowsWithHeight, laserM, competition, effect, p.accuracyM,
    ],
  );
  const [tries, setTries] = useState(0);
  const putting = !!p.putting;
  const ask = competition || !bag || putting || terrain === undefined ? null : ({ kind: 'shot', bag, clubs, question, tries } as const);
  const { reply, asked, failed } = useAsk<'shot'>(ask);
  // Nobody should have to do anything about a background worker the phone has shut down.
  useEffect(() => {
    if (!failed || tries > 4) return;
    const t = window.setTimeout(() => setTries(tries + 1), 400 * (tries + 1));
    return () => window.clearTimeout(t);
  }, [failed, tries]);
  // A putt needs no working out, so it is there at once, and stays when they come back to it.
  const putt = useMemo(() => (putting && !competition ? ({ kind: 'short', distanceM: question.distanceM, climbM: null, where: 'green' } as const) : null), [putting, competition, question.distanceM]);
  const latest: ShotAdvice | null = putt ?? (ask ? reply : competition || !bag ? { kind: 'distance', distanceM: question.distanceM } : null);
  useEffect(() => p.onAdvice?.(latest), [latest?.kind, reply, putt]);
  const passed = useRef(new Set<ShotAdvice>());
  const settled = useRef(false);
  if (latest && !settled.current) {
    settled.current = passed.current.size >= MOST_MOVES || (!p.moves?.(latest) && Math.abs(latest.distanceM - question.distanceM) < 3);
    if (!settled.current) passed.current.add(latest);
  }
  const advice = putt ?? (settled.current ? latest : null);

  // Close in, it is where to land it that matters, and the shorter swings have no say.
  const short = useShortGame({ ...p, wind, competition: competition || putting });
  useEffect(() => p.onShort?.(short?.shot ?? null), [short?.shot]);

  // The plain club is worked out first, and the smart caddie is only asked after it.
  const plain = !competition && !short && advice?.kind === 'advice' ? advice : null;
  const { answer: smart, asked: smartAsked, coming: thinking } = useSmart(plain && bag && p.flag ? { question, bag, clubs, scene: p.scene, flag: p.flag, picked: !!p.picked, settings } : null, p.strideM);
  // With the flag out of reach there is nothing to aim at but where the club goes, so how far and "plays like" are for there.
  const goes = smart && smartAsked ? goesTo(smart, smartAsked, !!p.onTheWay) : null;
  const there = useMemo(() => (goes ? shotQuestion(course, terrain ?? null, { ...question.setup, target: goes, laserM: null }) : null), [question, goes?.[0], goes?.[1]]);
  const { reply: thereReply, asked: thereAsked } = useAsk<'shot'>(there && bag ? { kind: 'shot', bag, clubs, question: there } : null);
  /** The smart club was up a moment ago. Then it stays while the way there is measured again, or the plain one would come back for that moment. */
  const up = useRef(false);
  const measured = there && thereReply && thereAsked && Math.abs(thereReply.distanceM - there.distanceM) < 15 && sameSetup(thereAsked.question.setup, there.setup) ? thereReply : null;
  const base: Advised | null = !plain || !goes ? plain : measured || (up.current && there) ? to(plain, measured ?? { kind: 'distance', distanceM: there!.distanceM }) : null;
  const joined = smart && smartAsked && base ? withSmart(base, smart, smartAsked, goes) : null;
  up.current = !!joined;
  const coming = thinking || (!!smart && !joined);
  // The first club of a hole gives the smart caddie a moment, or a phone that takes one would show two clubs one after the other.
  const [patient, setPatient] = useState(true);
  const holding = patient && !!plain && !joined && coming;
  const shown = holding ? null : (joined ?? (short ? null : advice));
  useEffect(() => {
    if (shown || short) setPatient(false);
  }, [!shown, !short]);
  useEffect(() => {
    if (!holding) return;
    const t = window.setTimeout(setPatient, FIRST_MS, false);
    return () => window.clearTimeout(t);
  }, [holding]);
  // Changing how to play it asks again, and the sheet it is changed on stays up with the last answer until the next.
  const why = useRef<{ smart: CaddieAnswer; asked: CaddieQuestion } | null>(null);
  if (joined && smart && smartAsked) why.current = { smart, asked: smartAsked };

  // With trees in the way there is often something better to do than to hit a full shot at them.
  const stuck = !!joined && !!smartAsked && (smart!.best.chances.trees >= STUCK || lie === 'trees');
  const { reply: trees, asked: treesAsked } = useAsk<'trees'>(stuck && bag ? { kind: 'trees', bag, clubs, question: smartAsked } : null);
  const way = stuck && treesAsked && stillHolds(treesAsked.question, smartAsked) ? trees?.ways.find((w) => w.clubId !== smart!.best.option.clubId || Math.abs(w.aimDeg - smart!.best.aimDeg) > 8) : null;
  const past = way ? wayWords(way, u) : null;

  const slope = useMemo(() => {
    if (!joined || !smartAsked || !p.scene) return null;
    const { from, target, lie, accuracyM } = smartAsked.setup;
    const stance = stanceAt(p.scene, from, lineOf(from, target), { lie, accuracyM: accuracyM ?? null });
    return stance && stanceReason(stance);
  }, [!joined, smartAsked, p.scene]);

  const [open, setOpen] = useState<'shot' | 'why' | 'lie' | null>(null);
  const setup = asked?.question.setup ?? question.setup;
  // A laser gives how far the flag is, and not the spot the shot is going to instead. That can be another way to the wind as well.
  const s = joined && goes ? { ...setup, target: goes, laserM: null } : setup;
  const best = shown?.kind === 'advice' ? shown.answer.best : null;
  const playsLikeM = shown?.kind === 'advice' && shown.answer.verdict === 'ok' ? (shown.answer.playsLike?.total ?? null) : null;
  useEffect(() => p.onShown?.(best && { best, playsLikeM, smart: joined && smart, asked: joined && smartAsked, goes: joined && goes }), [best?.clubId, best?.size, playsLikeM, joined && smart, joined && goes]);
  const said = useRef(best?.name);
  useEffect(() => {
    // Only a new club, and only once it is the last word on it. The distance changes at every step, and nobody wants that read out.
    if (coming) return;
    if (best && said.current !== best.name) announce(`${best.name}. ${SWING_WORDS[best.size]}. ${aimWords(best.drift, u)}.`);
    if (best) said.current = best.name;
  }, [best?.name, coming]);

  const talks = !!p.moment && !!settings.voice?.on;
  const onTheWay = p.onTheWay || !!(joined && goes);
  const words = useMemo(() => (talks ? toSay({ ...p, onTheWay }, short?.shot ?? null, shown, joined && smart, s, question.distanceM) : null), [talks, short?.shot, shown, s, u, onTheWay, p.flag, question.distanceM]);
  const spoken = words && { ...words, settled: !coming };

  const sayIt = talks && <SayIt settings={settings.voice!} spoken={spoken} accuracyM={p.accuracyM ?? null} moment={p.moment!} />;
  const lieNow = !competition && advice && !holding && lie !== 'tee' && <LieButton lie={p.lieKnown === false ? null : lie} open={open === 'lie'} onTap={() => setOpen(open === 'lie' ? null : 'lie')} />;
  const pickLie = (l: Lie) => (setOpen(null), p.onLie(l));
  return (
    <>
      {p.small ? (
        <Small {...p} advice={shown} short={short?.shot ?? null} smart={joined && smart} onTheWay={onTheWay} distanceM={question.distanceM} busy={!advice || holding} lieNow={lieNow} sayIt={sayIt} />
      ) : (
        <section className="sign advice" aria-busy={!advice || holding || undefined} aria-label={competition ? 'Distance' : 'Club'}>
          <div className="advice-top">
            <Head advice={shown} name={short?.shot.clubName} units={u} distanceM={question.distanceM} putting={putting} />
            {sayIt}
            <button className="round-btn worded" aria-label={competition ? 'Club, laser: change them for this shot' : 'Club, wind: change this shot, or see the working'} onClick={(e) => (e.currentTarget.focus(), setOpen('shot'))}>
              <Icon name="tune" />
              {competition ? 'Club, laser' : 'Club, wind'}
            </button>
          </div>
          {putting ? (
            <p className="sign-plays">
              <b>{sayFar(question.distanceM, u)}</b> <span>To the flag.</span>
            </p>
          ) : (
            <>
              {short && <ShortGame now={short} distanceM={question.distanceM} units={u} />}
              {shown && <Body {...p} onTheWay={onTheWay} advice={shown} s={s} forecast={wind} smart={joined && smart} past={past} slope={slope} coming={coming} onWhy={() => setOpen('why')} />}
            </>
          )}
          {lieNow}
        </section>
      )}
      {/* Out of the board, or its white letters would come along. */}
      {createPortal(
        <>
          <Sheet open={open === 'lie' && !competition} onClose={() => setOpen((was) => (was === 'lie' ? null : was))} title="What is your ball on?">
            <LieKeys lie={p.lieKnown === false ? null : lie} near={distanceM(from, p.flag ?? target) < 45} onLie={pickLie} />
          </Sheet>
          <Sheet open={open === 'shot'} onClose={() => setOpen(null)} title="This shot">
            <ShotSheet {...p} advice={shown} asked={s} windNow={wind} />
          </Sheet>
          <Sheet open={open === 'why' && !competition} onClose={() => setOpen(null)} title="Why this club">
            {why.current && p.scene && bag && <WhySheet {...why.current} scene={p.scene} settings={settings} units={u} bag={bag} clubs={clubs} />}
          </Sheet>
        </>,
        document.body,
      )}
    </>
  );
}

interface SmallProps extends AdviceProps {
  advice: ShotAdvice | null;
  short: ShortShot | null;
  smart: CaddieAnswer | null;
  /** To the target. The flag can be further. */
  distanceM: number;
  busy: boolean;
  lieNow: React.ReactNode;
  sayIt: React.ReactNode;
}
/** A club that has to do this much more or less than the distance says has it said, or the club would look wrong. */
const WORTH_M = 5;
function Small({ advice, short, smart, onTheWay, distanceM: there, busy, lieNow, sayIt, units: u, flag, from, picked, laserM, competition, putting }: SmallProps) {
  // One figure, and it is to the flag, unless they picked somewhere else to hit it.
  const ring = !!picked && !!onTheWay;
  const farM = ring || !flag || laserM ? there : distanceM(from, flag);
  const to = ring ? 'To the ring' : 'To the flag';
  const far = sayFar(farM, u);
  const foot = (lieNow || sayIt) && (
    <>
      {lieNow}
      {sayIt}
    </>
  );
  if (competition || advice?.kind === 'distance') return <Brief big={far} label="Distance" foot={foot || undefined}>{to}.</Brief>;
  const it = { to, far, label: 'Club', busy };
  if (putting) return <Brief {...it} big="Putt" foot={foot || undefined} />;
  if (short)
    return (
      <Brief {...it} big={short.clubName} foot={foot || undefined}>
        {KIND_WORDS[short.kind]}. {short.kind !== 'putt' && <b>{landWords(short, u)}.</b>} <Estimate />
      </Brief>
    );
  if (!advice) return <Brief {...it} big="…" foot={foot || undefined} />;
  if (advice.kind !== 'advice') return <Brief {...it} big={advice.kind === 'short' ? CLOSE[advice.where] : 'No club'} foot={foot || undefined}>{advice.kind === 'short' ? 'Shorter than any swing in your bag.' : PROBLEMS[advice.problem]}</Brief>;
  const { best, verdict, playsLike } = advice.answer;
  const plays = verdict === 'ok' && !onTheWay && playsLike && Math.abs(playsLike.total - advice.distanceM) >= WORTH_M ? playsLike.total : null;
  const at = onTheWay ? 'the ring' : 'the flag';
  const off = u.show(Math.abs(best.drift));
  return (
    <Brief
      {...it}
      big={best.name}
      foot={
        <>
          {lieNow}
          {plays !== null && <span className="brief-plays">Plays like {u.say(plays)}</span>}
          {sayIt}
        </>
      }
    >
      {best.size !== 'full' && `${SWING_WORDS[best.size]}. `}
      <b>{off < 1 ? `Aim at ${at}` : `Aim ${u.say(Math.abs(best.drift))} ${best.drift > 0 ? 'left' : 'right'} of ${at}`}.</b>
      {smart?.confidence === 'low' && (
        <span className="not-sure">
          {' '}
          <Estimate>Not sure</Estimate>
        </span>
      )}
    </Brief>
  );
}

/** The advice for one target, with another's distance and plays-like in it. Its club doesn't matter: the smart caddie has picked that. */
const to = (a: Advised, there: ShotAdvice): Advised =>
  there.kind === 'advice' ? there : { ...a, distanceM: there.distanceM, climbM: there.kind === 'distance' ? null : there.climbM, answer: { ...a.answer, verdict: 'ok', playsLike: null } };

/** The biggest words on the screen: the club, or how far when there is no club to give. */
function Head({ advice, name, units: u, distanceM: d, putting }: { advice: ShotAdvice | null; name?: string | undefined; units: Units; distanceM: number; putting: boolean }) {
  const text = putting ? 'Putt' : name ?? (advice?.kind === 'advice' ? advice.answer.best.name : u.say(advice?.distanceM ?? d));
  return (
    <p className="sign-club" style={{ '--chars': text.length } as React.CSSProperties}>
      {text}
    </p>
  );
}

const PROBLEMS = {
  'no-clubs': 'No clubs to pick from. Turn some on in My bag.',
  'no-club-for-lie': 'None of your clubs suits this lie.',
  'cannot-reach-height': 'Too high to reach. None of your clubs gets up there from here.',
} as const;
const SHORT = {
  green: 'Putt.',
  bunker: 'Bunker shot, shorter than any swing in your bag.',
  near: 'Chip or pitch, shorter than any swing in your bag.',
} as const;

/** Where the middle of these shots finishes. A shot at the flag that gets there leaves a putt, and that goes without saying. */
const leaves = ({ best, verdict }: Advised['answer'], smart: CaddieAnswer | null, flag: LngLat | null | undefined, onTheWay: boolean): number | null =>
  smart && flag && (onTheWay || smart.best.layUp || verdict === 'too-far') ? distanceM(smart.best.lands.at, flag) : verdict === 'too-far' ? -best.past : null;
/** What a lie does is a guess until the player puts in their own figures. */
const isGuess = (best: Option, s: ShotSetup): boolean => best.estimate || (!s.effect && s.lie !== 'tee' && s.lie !== 'fairway');

const CLOSE = { green: 'Putt', bunker: 'Bunker shot', near: 'Chip or pitch' } as const;
/** The board, to be heard. In a competition there is nothing on it but how far, and nothing else is said. */
function toSay(p: AdviceProps, short: ShortShot | null, shown: ShotAdvice | null, smart: CaddieAnswer | null, s: ShotSetup, farM: number): Omit<Spoken, 'settled'> | null {
  const { units: u, competition, flag } = p;
  if (competition || shown?.kind === 'distance') return { words: `${farWords(farM, u)} to the ${p.onTheWay ? 'ring' : 'flag'}.`, answer: 'distance', distanceM: farM };
  if (short) return { words: shortSaid(short, u), answer: `${short.clubId}/${short.kind}`, distanceM: farM };
  if (!shown) return null;
  if (shown.kind !== 'advice') {
    const [what, answer] = shown.kind === 'short' ? [`${CLOSE[shown.where]}.`, shown.where] : [PROBLEMS[shown.problem], shown.problem];
    return { words: `${what} ${farWords(farM, u)}.`, answer, distanceM: farM };
  }
  const { best, verdict, playsLike } = shown.answer;
  const words = clubSaid(
    {
      best, distanceM: shown.distanceM, playsLikeM: verdict === 'ok' ? (playsLike?.total ?? null) : null, leavesM: leaves(shown.answer, smart, flag, !!p.onTheWay),
      guessed: isGuess(best, s), notSure: smart?.confidence === 'low', atFlag: !p.onTheWay && !p.picked, sides: flag && !p.onTheWay ? greenSides(p.course, p.hole, p.from, flag) : null,
    },
    u,
  );
  return { words, answer: `${best.clubId}/${best.size}`, distanceM: shown.distanceM };
}

interface BodyProps extends AdviceProps {
  advice: ShotAdvice;
  s: ShotSetup;
  forecast: Wind | null;
  smart: CaddieAnswer | null;
  /** Another way past trees: over, round, under or out, and with what. */
  past: [label: string, what: string] | null;
  /** Why the aim or the club allows for the ground under their feet. */
  slope: string | null;
  /** The smart answer is on its way. */
  coming: boolean;
  onWhy: () => void;
}
function Body({ advice, s, forecast, units: u, onTheWay, weatherAgeMs, competition, smart, past, slope, coming, onWhy, scene, flag }: BodyProps) {
  const to = onTheWay ? 'To the ring on the map' : 'To the flag';
  const old = forecast?.source === 'forecast' && weatherAgeMs !== null && weatherAgeMs > OLD_FORECAST_MS ? `The wind is from a forecast ${sayAge(weatherAgeMs)}` : null;
  const laser = s.laserM === null ? null : 'Laser distance';
  if (advice.kind === 'distance') {
    return (
      <>
        <p className="sign-swing">{laser ?? to}.</p>
        {competition && <p className="advice-why">{forecast ? `Forecast wind ${Math.round(forecast.kmh)}\u00a0km/h from the ${compassPoint(forecast.fromDeg)}, ${sayAge(weatherAgeMs ?? 0)}.` : 'No forecast.'}</p>}
      </>
    );
  }
  const blows = s.wind ? relativeWind(s.wind.fromDeg, lineOf(s.from, s.target)) : 0;
  const why = (a: Parameters<typeof shotReason>[0]) => shotReason(a, { climbM: advice.climbM, windKmh: s.wind?.kmh ?? 0, windFromDeg: blows, lie: s.lie, slope }, u);
  if (advice.kind !== 'advice') {
    return (
      <>
        <p className="sign-swing">{advice.kind === 'short' ? SHORT[advice.where] : PROBLEMS[advice.problem]}</p>
        <p className="advice-why">{[laser ?? to, advice.climbM !== null && u.show(Math.abs(advice.climbM)) >= 1 && `${u.say(Math.abs(advice.climbM))} ${advice.climbM > 0 ? 'up' : 'down'}`].filter(Boolean).join(', ')}.</p>
      </>
    );
  }
  const { answer } = advice;
  const { best, longer, shorter, verdict } = answer;
  const beside = smart && eitherSide(smart);
  /** Only what the club on the board doesn't have as well: that has just been said. */
  const also = (c: Choice | null | undefined) => (c?.risk && c.risk !== smart?.best.risk ? c.risk : null);
  const left = leaves(answer, smart, flag, !!onTheWay);
  const guessed = isGuess(best, s);
  const unmapped = smart && scene ? unmappedWords(scene.known) : null;
  const notes = [...advice.missing, ...(old ? [old] : []), ...(s.wind?.source === 'player' ? ['Using the wind you set'] : [])];
  return (
    <>
      <p className="sign-swing">
        {SWING_WORDS[best.size]}. <b>{aimWords(best.drift, u)}.</b> {guessed && <Estimate>est.</Estimate>}
        {smart?.confidence === 'low' && (
          <span className="not-sure" aria-hidden>
            <Estimate>Not sure</Estimate>
          </span>
        )}
      </p>
      <p className="sign-plays">
        <b>
          {u.say(advice.distanceM)}
          {verdict === 'ok' && answer.playsLike ? `, plays ${u.show(answer.playsLike.total)}` : ''}
        </b>{' '}
        <span>
          {laser && `${laser}. `}
          {onTheWay && !laser && 'To the ring. '}
          {left === null ? '' : `${verdict === 'too-far' && !onTheWay ? 'Out of reach, leaves' : smart?.best.layUp ? 'Short of trouble, leaves' : 'Leaves'} about ${u.say(left)}. `}
          {why(answer)}
        </span>
      </p>
      {notes.length > 0 && (
        <p className="advice-missing">
          <Icon name="warn" />
          <span>{notes.join('. ')}.</span>
        </p>
      )}
      {smart && scene ? (
        <button className="advice-chance" onClick={onWhy} aria-label={`${likely(smart, scene, !onTheWay, s)} See why`}>
          <span>{likely(smart, scene, !onTheWay, s)}</span>
          <Icon name="next" />
        </button>
      ) : (
        coming && <p className="advice-chance">Checking the hazards…</p>
      )}
      {/* Known a moment after the club, so it goes under the lies with the rest of what comes then. */}
      {unmapped && (
        <p className="advice-missing advice-unmapped">
          <Icon name="warn" />
          <span>{unmapped}.</span>
        </p>
      )}
      {past && (
        <p className="advice-past">
          Or {past[0].toLowerCase()}: {past[1].split(/(?<=\.) /)[0]}
        </p>
      )}
      {verdict === 'ok' && (
        <ul className="advice-near">
          {[shorter, best, longer].map((o) => o && <Finish key={o === best ? 'best' : o.clubId} o={o} on={o === best} risk={also(o === shorter ? beside?.shorter : o === longer ? beside?.longer : null)} units={u} />)}
        </ul>
      )}
    </>
  );
}
/** Where a club would finish. Short names, as on the charts in My bag, so that all three fit on one line. */
const Finish = ({ o, on, risk, units }: { o: Option; on: boolean; risk: string | null; units: Units }) => (
  <li className={on ? 'on' : ''}>
    <span className="sr">{o.name} </span>
    <span aria-hidden>{shortName(o)}</span> <b>{besideWords(o.past, risk, units)}</b>
  </li>
);
/** "About 60% hit the green. Front bunker in play. High confidence." */
const likely = ({ best, confidence }: CaddieAnswer, { known }: Scene, toFlag: boolean, s: ShotSetup): string =>
  [chanceWords(best.chances, known, toFlag), best.risk?.replace(/\.$/, ''), confidenceWords(confidence, s)].filter(Boolean).join('. ') + '.';
