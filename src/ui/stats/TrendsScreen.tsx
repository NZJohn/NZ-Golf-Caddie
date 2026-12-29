import { useState } from 'react';
import { addUp, changeIn, count, eachMonth, eachRound, HOW, isMeasure, KINDS, lastRounds, missedFairways, puttKinds, running, RUN, scoreKinds, valueOf, type Count, type Measure, type Point } from '../../stats/summary.ts';
import { NAMES, sayChange, sayCount, sayFigure, sayLeftOut, sayOver, sayRound } from '../../stats/statWords.ts';
import type { RoundFacts } from '../../stats/types.ts';
import { Choice, Icon } from '../controls.tsx';
import { BackButton, Group, Screen } from '../layout.tsx';
import { Strip, TimeChart } from './charts.tsx';
import type { StatsProps } from './props.ts';
import { NoneFit, Which } from './Which.tsx';
import './stats.css';

const FIRST = 12;
const day = (t: number): string => new Date(t).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const month = (t: number): string => new Date(t).toLocaleDateString('en-NZ', { month: 'long', year: 'numeric' });

/** One number: how it stands, how it has gone over time, and the rounds behind it. */
export default function TrendsScreen(p: StatsProps) {
  const measure = isMeasure(p.sub) ? p.sub : 'score';
  const { rounds } = p;
  const { title, what } = NAMES[measure];
  const points = eachRound(measure, rounds);
  const c = count(measure, rounds);
  const { big, small } = sayCount(measure, c);
  const left = sayLeftOut(measure, c, rounds.length);
  return (
    <Screen title={title} pushed split left={<BackButton to="play/stats" />}>
      {rounds.length === 0 ? (
        <NoneFit {...p} />
      ) : (
        <section className="sign first" aria-label={title}>
          <h2 className="sign-title">{c.of ? [big, small].filter(Boolean).join(HOW[measure].per === 'share' ? ', ' : ' ') : 'Nothing to go by yet'}</h2>
          <p>
            {what} {c.of > 0 && sayChange(measure, changeIn(measure, points), points.length)}
          </p>
        </section>
      )}
      <Which {...p} />
      {points.length > 1 && <OverTime key={measure} measure={measure} rounds={rounds} points={points} />}
      <Kinds measure={measure} rounds={rounds} />
      {c.of > 0 && <Windows measure={measure} points={points} all={c} />}
      <div className="far">
        {points.length > 0 && <Behind measure={measure} rounds={rounds} points={points} />}
        {left && rounds.length > 0 && <p className="lead">{left}</p>}
      </div>
    </Screen>
  );
}

/** Chances a round has to have before it gets a dot of its own. One bunker shot in a round is 0% or 100%, and says nothing. */
const ENOUGH: Partial<Record<Measure, number>> = { fairways: 5, greens: 9, threePutts: 9, upAndDowns: 4, sandSaves: 4, par3: 2, par4: 5, par5: 2 };
const value = (m: Measure, c: Count): number | null => (c.of < (ENOUGH[m] ?? 1) ? null : valueOf(m, c));
/** Strokes or a share that don't matter. A drawing never stretches less than this from top to bottom. */
const LEAST = { round: 4, hole: 0.4, share: 0.2 };

function OverTime({ measure, rounds, points }: { measure: Measure; rounds: RoundFacts[]; points: Point[] }) {
  const [by, setBy] = useState<'round' | 'month'>('round');
  const [picked, pick] = useState<string | null>(null);
  const { per } = HOW[measure];
  const shift = per === 'hole' ? Number(measure.slice(3)) : 0;
  const list = by === 'round' ? points : eachMonth(measure, rounds);
  const dots = list.flatMap((q) => {
    const v = value(measure, q);
    return v === null ? [] : [{ id: q.id, at: q.at, value: v + shift }];
  });
  const line = by === 'round' ? running(list.filter((q) => value(measure, q) !== null)).map((q) => ({ at: q.at, value: valueOf(measure, q)! + shift })) : [];
  const chosen = list.find((q) => q.id === picked);
  const say = (v: number): string => (per === 'share' ? `${Math.round(v * 100)}%` : measure === 'score' ? (v > 0 ? `+${v}` : String(v).replace('-', '−')) : String(v));
  const better = HOW[measure].better === 'more' ? 'Higher is better.' : 'Lower is better.';
  const one = chosen && by === 'round' ? sayRound(measure, chosen) : null;
  const course = chosen && by === 'round' ? rounds.find((r) => r.id === chosen.id)?.courseName : null;
  return (
    <Group title="Over time" note={`${better}${line.length > 1 ? ` The line averages ${RUN} rounds at a time.` : ''}`}>
      <div className="row stack">
        <Choice label="A dot for each" hideLabel value={by} options={[['round', 'By round'], ['month', 'By month']]} onChange={(v) => (setBy(v), pick(null))} />
      </div>
      {dots.length > 1 ? (
        <TimeChart
          dots={dots}
          line={line}
          say={say}
          limits={per === 'share' ? { min: 0, max: 1 } : measure === 'score' || per === 'hole' ? {} : { min: 0 }}
          least={LEAST[per]}
          picked={picked}
          onPick={pick}
          title={`${NAMES[measure].title}, ${by === 'round' ? `${dots.length} rounds` : `${dots.length} months`}, from ${say(Number(dots[0]!.value.toFixed(2)))} to ${say(Number(dots.at(-1)!.value.toFixed(2)))}. ${better}`}
        />
      ) : (
        <p className="row prose">{by === 'month' ? 'Only one month so far.' : 'Too few chances in each round to draw. The rows below add them up.'}</p>
      )}
      {dots.length > 1 && (
        <p className="row prose picked" aria-live="polite">
          {chosen ? (
            <>
              <b>{one ? one.was : sayFigure(measure, chosen)}</b> {one ? `on ${day(chosen.at)}, ${course}${one.drawn ? `. Drawn as ${one.drawn}.` : ''}` : `in ${month(chosen.at)}, over ${chosen.rounds} ${chosen.rounds === 1 ? 'round' : 'rounds'}`}
            </>
          ) : (
            `Tap the drawing to read a ${by}.`
          )}
        </p>
      )}
    </Group>
  );
}

function Kinds({ measure, rounds }: { measure: Measure; rounds: RoundFacts[] }) {
  if (measure === 'fairways') {
    const { left, hit, right, missed } = missedFairways(rounds);
    if (!left && !right) return null;
    return (
      <Group title="Which way you miss" note={missed ? `${missed} more missed, and the side isn’t known.` : undefined}>
        <Strip title="Which way you miss" parts={[{ name: 'Left', n: left }, { name: 'Hit', n: hit }, { name: 'Right', n: right }]} />
      </Group>
    );
  }
  if (measure === 'score') {
    const n = scoreKinds(rounds);
    return n.some((x) => x) ? (
      <Group title="Holes by score">
        <Strip title="Holes by score" parts={KINDS.map((name, i) => ({ name, n: n[i]! }))} />
      </Group>
    ) : null;
  }
  if (measure === 'putts' || measure === 'threePutts') {
    const n = puttKinds(rounds);
    return n.some((x) => x) ? (
      <Group title="Holes by putts">
        <Strip title="Holes by putts" parts={['One or none', 'Two', 'Three or more'].map((name, i) => ({ name, n: n[i]! }))} />
      </Group>
    ) : null;
  }
  return null;
}

function Windows({ measure, points, all }: { measure: Measure; points: Point[]; all: Count }) {
  const rows = [...lastRounds(points).map((w) => ({ name: `Last ${w.last} rounds`, c: w.count })), { name: points.length === 1 ? 'The one round' : `All ${points.length} rounds`, c: all }];
  return (
    <Group title="So far">
      {rows.map(({ name, c }) => {
        const { big, small } = sayCount(measure, c);
        return (
          <div key={name} className="row fact">
            <span className="row-text">{name}</span>
            <b>
              {big}
              {small && <small> {small}</small>}
            </b>
          </div>
        );
      })}
    </Group>
  );
}

function Behind({ measure, rounds, points }: { measure: Measure; rounds: RoundFacts[]; points: Point[] }) {
  const [all, setAll] = useState(false);
  const list = [...points].reverse();
  const byId = new Map(rounds.map((r) => [r.id, r]));
  return (
    <Group title="The rounds behind it" note={points.length < rounds.length ? undefined : `Added up, ${sayFigure(measure, addUp(points))}.`}>
      {(all ? list : list.slice(0, FIRST)).map((q) => {
        const r = byId.get(q.id)!;
        return (
          <a key={q.id} className="row past" href={`#play/${q.id}/summary`}>
            <span className="row-text">
              <b>{r.courseName}</b>
              <small>
                {day(r.startedAt)}
                {r.competition && ' · Competition'}
              </small>
            </span>
            <span className="row-value">
              <b>{measure === 'score' ? (r.strokes ?? sayOver(q.sum)) : HOW[measure].per === 'share' ? `${q.sum} of ${q.of}` : HOW[measure].per === 'hole' ? sayCount(measure, q).big : q.sum}</b>
              <small>{measure === 'score' ? (r.strokes === null ? `on ${q.of} holes` : sayOver(q.sum)) : HOW[measure].per === 'share' ? '' : `on ${q.of} ${q.of === 1 ? 'hole' : 'holes'}`}</small>
            </span>
            <Icon name="next" />
          </a>
        );
      })}
      {!all && list.length > FIRST && (
        <button className="row action" onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      )}
    </Group>
  );
}
