/**
 * The hole at a glance, for the tee: how to play it, what is in the way, how it went before, and what the player wrote about it. A few lines
 * over the map, and all of it in a sheet. A competition has none of this.
 */
import { useMemo, useRef } from 'react';
import type { Bag, Club } from '../../bag/model.ts';
import type { CaddieAnswer, CaddieQuestion } from '../../caddie/caddie.ts';
import { firstOf, planHolds, planLine, planShort, type HolePlan, type PlanQuestion } from '../../caddie/plan.ts';
import { teeFacts, teeWords } from '../../caddie/tee.ts';
import { SWING_WORDS } from '../../caddie/words.ts';
import { goodHeights, holeClimb, shapeOf } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { sayHistory, sayHistoryShort } from '../../stats/statWords.ts';
import { useCompetition } from '../../store/competition.ts';
import { useHoleHistory } from '../../store/past.ts';
import { useAsk } from '../../worker/client.ts';
import { Estimate, Icon } from '../controls.tsx';
import { Group } from '../layout.tsx';
import { sayClimb } from '../map/HoleDetails.tsx';
import type { Units } from '../units.ts';
import './plan.css';

export interface PlanAsk {
  /** The caddie's answer for the shot in front of the player, and what it was asked. The plan starts with that shot. */
  answer: CaddieAnswer;
  asked: CaddieQuestion;
  bag: Bag;
  clubs: Club[];
  units: Units;
}
/** Further than this from where a plan was made, it was for another shot. */
const ANOTHER_SHOT_M = 30;
/** The plan from here to the green. The last one stays up while the next is worked out, if it starts with the same club. Null asks nothing and gives nothing. */
export function usePlan(p: PlanAsk | null): { plan: HolePlan | null; /** There is none, but one is on its way. */ planning: boolean } {
  const held = useRef<PlanQuestion | null>(null);
  const now = useMemo(() => {
    if (!p) return null;
    // The ground along one line is no use to a plan, and it is a lot to send.
    const { was: _, ...asked } = p.asked;
    const q: PlanQuestion = { ...asked, ground: null, rough: [], first: firstOf(p.answer, asked.setup.from), units: p.units.long };
    if (!held.current || !planHolds(held.current, q)) held.current = q;
    return held.current;
  }, [p?.answer, p?.asked, p?.units]);
  const { reply, asked } = useAsk<'plan'>(now && p ? { kind: 'plan', bag: p.bag, clubs: p.clubs, question: now } : null);
  // One that starts with another club than the board has now is for another shot as well. Until the new one comes there is none.
  const [was, first] = [asked?.question.first, now?.first];
  const holds = !!now && !!asked && asked.question.scene === now.scene && distanceM(asked.question.setup.from, now.setup.from) <= ANOTHER_SHOT_M && was?.clubId === first?.clubId && was?.size === first?.size;
  const plan = holds ? reply : null;
  return { plan, planning: !!now && !plan && asked?.question !== now };
}

const SHAPES = { straight: 'Straight', left: 'Bends left', right: 'Bends right', both: 'Bends both ways' } as const;

export interface HoleGlance {
  course: Course;
  hole: Hole;
  terrain: Terrain | null;
  units: Units;
  /** Where the next shot is hit from, and where it is going. */
  from: LngLat;
  target: LngLat;
  /** How far the longest club goes. Null without clubs. */
  reachM: number | null;
  plan: HolePlan | null;
  planning: boolean;
  onTee: boolean;
}
function useGlance({ course, hole, terrain, units, from, target, reachM }: HoleGlance) {
  // Walking about on the tee doesn't change what there is to carry.
  const [x, y] = [from, target].map((p) => p.map((v) => v.toFixed(4)).join());
  return useMemo(() => {
    const far = reachM ?? 200;
    const facts = teeFacts(course, hole, from, target, far);
    const climb = holeClimb(course.pack, hole, terrain);
    const steep = climb !== null && Math.abs(climb) >= 3 ? sayClimb(climb, units) : null;
    const shape = shapeOf(hole);
    return { rows: teeWords(facts, far, units), climb, shape: SHAPES[shape], look: [shape !== 'straight' && SHAPES[shape], steep].filter(Boolean).join(', ') };
  }, [course, hole, terrain, units, x, y, reachM]);
}
const sentence = (s: string): string => `${s[0]!.toUpperCase()}${s.slice(1)}`;

/** Letters that fit across the card on an ordinary phone, and on the smallest. */
const ROOM = [28, 20] as const;
/** A few lines at the top of the map, out of the way of the club. A tap opens the rest, and the cross puts it away. */
export function HolePlanCard({ onOpen, onHide, ...p }: HoleGlance & { onOpen: () => void; onHide: () => void }) {
  const strict = useCompetition();
  const { rows, look } = useGlance(p);
  const past = useHoleHistory(p.course.pack.id, p.hole.id);
  if (strict || p.course.heightsHidden) return null;
  const plan = p.plan && p.plan.shots.length > 1 ? p.plan : null;
  const lines = [plan && planLine(plan), p.plan?.warnings[0], ...rows.map((r) => r.join(' ')), look && sentence(look)].filter((x) => !!x).slice(0, 2) as string[];
  const said = past && sayHistoryShort(past);
  const before = lines.length ? said : null;
  const [first = said, second] = lines;
  if (!first) return null;
  const long = !plan || first.length <= ROOM[1] ? undefined : first.length <= ROOM[0] ? 'some' : 'most';
  return (
    <div className="plan-card" role="group" aria-label="Plan for this hole">
      <button className="plan-open" aria-label={`${[first, second, before].filter(Boolean).join('. ')}. Show the whole plan`} onClick={onOpen}>
        <b data-short={long}>
          <span>{first}</span>
          {long && <span>{planShort(plan!)}</span>}
        </b>
        {second && <span>{second}</span>}
        {before && <span className="plan-past">{before}</span>}
      </button>
      <button className="plan-hide" aria-label="Hide the plan" onClick={onHide}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Everything about the hole that helps on the tee, in a sheet. */
export function HoleOverview({ gets, wrote, onNote, ...p }: HoleGlance & { gets: number; /** The player's note, or nothing. */ wrote: string; onNote: () => void }) {
  const strict = useCompetition();
  const { rows, shape, climb } = useGlance(p);
  const past = useHoleHistory(p.course.pack.id, p.hole.id);
  const { plan, planning, units, course, onTee } = p;
  if (strict || course.heightsHidden) return null;
  return (
    <>
      {plan ? (
        <Group title="Shot by shot" note={plan.missing.length ? `${plan.missing.join('. ')}.` : undefined}>
          {plan.shots.map((s, i) => (
            <div key={i} className="row plan-shot">
              <b className="shot-no">{i + 1}</b>
              <span className="row-text">
                {s.clubName}
                {s.clubId !== null && s.size !== 'full' && `, ${SWING_WORDS[s.size].toLowerCase()}`}
                <small>{s.note ?? (i === plan.shots.length - 1 ? 'To the flag' : '')}</small>
              </span>
              <b className="row-value">{units.say(s.distanceM)}</b>
            </div>
          ))}
          <div className="row fact">
            <span className="row-text">
              On average <Estimate>About</Estimate>
              <small>Putts included</small>
            </span>
            <b>{plan.strokes.toFixed(1)} strokes</b>
          </div>
        </Group>
      ) : (
        <p className="lead">{planning ? 'Working out a plan…' : 'There’s no plan from here. Plans need clubs with distances in My bag, and a hole that is on the map.'}</p>
      )}
      {plan?.warnings.map((w) => (
        <p key={w} className="plan-warning">
          <Icon name="warn" />
          <span>{w}.</span>
        </p>
      ))}
      <Group title={onTee ? 'Off the tee' : 'On the way'} note="Only what is on the map. There may be more out there.">
        {rows.map(([label, value], i) => (
          <div key={i} className="row fact">
            <span className="row-text">{label}</span>
            <b>{value}</b>
          </div>
        ))}
        {!rows.length && <div className="row fact">Nothing on the map near the line</div>}
      </Group>
      <Group title="The hole">
        <div className="row fact">
          <span className="row-text">Shape</span>
          <b>{shape}</b>
        </div>
        <div className="row fact">
          <span className="row-text">Tee to green</span>
          <b>{climb === null ? <span className="missing">{goodHeights(course.pack) ? 'Height not known' : 'Only rough heights'}</span> : sentence(sayClimb(climb, units))}</b>
        </div>
        {gets !== 0 && (
          <div className="row fact">
            <span className="row-text">{gets > 0 ? 'Strokes you get' : 'Strokes you give'}</span>
            <b>{Math.abs(gets)}</b>
          </div>
        )}
        {past && (
          <div className="row">
            <span className="row-text">
              You here before
              <small>{sayHistory(past)}</small>
            </span>
          </div>
        )}
        <button className="row" onClick={onNote}>
          <span className="row-text">
            Your note
            <small>{wrote || 'None yet. Tap to write one.'}</small>
          </span>
          <Icon name="next" />
        </button>
      </Group>
    </>
  );
}
