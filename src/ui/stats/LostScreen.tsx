/** Where the player loses shots, against a handicap they pick and against their own rounds before, and what to practise. */
import { useMemo, useState } from 'react';
import { FEWEST_HOLES, whereLost, type PartLoss, type WhereLost } from '../../stats/lost.ts';
import { COUNTS, PART_NAMES, PART_WHAT, plural, sayAgainstSelf, sayLoss, sayLuck, sayMoreHoles, sayWhereLost } from '../../stats/lostWords.ts';
import { sayPlayer, sayShots } from '../../stats/practise.ts';
import { saveSettings } from '../../store/db.ts';
import { Estimate, Icon, Stepper } from '../controls.tsx';
import { useWidth } from '../FlightChart.tsx';
import { BackButton, Group, Screen, Sheet } from '../layout.tsx';
import { Share } from './charts.tsx';
import { ownHandicap, targetHandicap } from './handicap.ts';
import type { StatsProps } from './props.ts';
import { NoneFit, Which } from './Which.tsx';
import './stats.css';
import './lost.css';

export default function LostScreen(p: StatsProps) {
  const { all, rounds, working, settings, units } = p;
  const mine = ownHandicap(p);
  const target = targetHandicap(p);
  const w = useMemo(() => whereLost(rounds, target, units), [rounds, target, units]);
  const said = w && sayWhereLost(w);
  const home = new Set(rounds.map((r) => r.courseId)).size === 1;
  return (
    <Screen title="Where you lose shots" pushed split left={<BackButton to="play/stats" />}>
      {said ? (
        <section className="sign first" aria-label="Where you lose shots, in short">
          <h2 className="sign-title">{said.title}</h2>
          <p>{said.text}</p>
        </section>
      ) : rounds.length ? (
        <p className="lead">None of these rounds has a score on a hole, so there is nothing to go by.</p>
      ) : all.length ? (
        <NoneFit {...p} />
      ) : (
        <p className="lead">{working ? 'Working out your rounds…' : `This compares your tee shots, shots to the green, short shots and putts, once you have finished a few rounds. ${COUNTS} Practice rounds don’t count.`}</p>
      )}
      {all.length > 0 && <Which {...p} />}
      {w && !w.holesNeeded && <Parts w={w} home={home} />}
      {all.length > 0 && <Target target={target} mine={mine} picked={settings.targetHandicap != null} />}
      <div className="far">
        {w && !w.holesNeeded && <ToPractise w={w} home={home} />}
        {w && !w.holesNeeded && <Lately w={w} />}
        {w && <Holes w={w} />}
      </div>
    </Screen>
  );
}

function Parts({ w, home }: { w: WhereLost; home: boolean }) {
  const most = Math.max(2, ...w.parts.map((p) => Math.abs(p.lost) + p.luck));
  return (
    <section className="section">
      <h2>
        Shots lost over 18 holes <Estimate>About</Estimate>
      </h2>
      <div className="group">
        <p className="lost-ends" aria-hidden>
          <span>Fewer shots</span>
          <span>More shots</span>
        </p>
        {w.parts.map((p) => (
          <div key={p.part} className={p.stands ? 'row lost stands' : 'row lost'}>
            <span className="row-text">
              <b>{PART_NAMES[p.part]}</b>
              <small>{PART_WHAT[p.part]}</small>
            </span>
            <span className="row-value">
              <b>{sayLoss(p.lost)}</b>
              <small>{sayLuck(p.luck)}</small>
            </span>
            <Bar part={p} most={most} />
          </div>
        ))}
      </div>
      <p className="note">The thin line under each bar shows how far luck could move it. All of this goes by our own estimate of what {sayPlayer(w.target)} takes from each place, so it is approximate.{home && ' These rounds are all on one course, so some of it may be the course and not you.'}</p>
    </section>
  );
}

const HEIGHT = 26;
/** More shots to the right of the middle, solid. Fewer to the left, only an outline. */
function Bar({ part: { lost, luck }, most }: { part: PartLoss; most: number }) {
  const [ref, width] = useWidth<HTMLSpanElement>();
  const x = (v: number) => width / 2 + (Math.max(-most, Math.min(most, v)) / most) * (width / 2 - 3);
  const [from, to] = [Math.min(x(0), x(lost)), Math.max(x(0), x(lost))];
  return (
    <span ref={ref} className="lost-bar" style={{ height: HEIGHT }} aria-hidden>
      {width > 0 && (
        <svg width={width} height={HEIGHT}>
          <rect className={lost > 0 ? 'part-a' : 'part-c'} x={lost > 0 ? from : from + 1} y={lost > 0 ? 2 : 3} width={Math.max(2, to - from - (lost > 0 ? 0 : 1))} height={lost > 0 ? 14 : 12} rx="3" />
          <path className="lost-luck" d={`M${x(lost - luck)} 19v5M${x(lost + luck)} 19v5M${x(lost - luck)} 21.5H${x(lost + luck)}`} />
          <line className="lost-level" x1={width / 2} x2={width / 2} y1="0" y2={HEIGHT} />
        </svg>
      )}
    </span>
  );
}

const upHalf = (n: number): number => Math.ceil(n * 2) / 2;
function ToPractise({ w, home }: { w: WhereLost; home: boolean }) {
  if (!w.practise.length) {
    return (
      <Group title="What to practise">
        <p className="row prose">
          Nothing in your numbers asks for it yet, so practise what you enjoy. Over {plural(w.holesUsed, 'hole')}, anything under {sayShots(upHalf(w.needsToBe.least))} a round could be luck{home ? ' or the course' : ''}. More rounds{home ? ' and other courses' : ''} make this surer.
        </p>
      </Group>
    );
  }
  return (
    <Group title="What to practise">
      {w.practise.map((x) => (
        <div key={x.title} className="row practise">
          <h3>{x.title}</h3>
          <p>{x.why}</p>
          <p className="do">
            <b>Try this:</b> {x.how}
          </p>
        </div>
      ))}
    </Group>
  );
}

function Lately({ w: { self, parts } }: { w: WhereLost }) {
  if (!self) return null;
  return (
    <Group title="Against your own rounds before" note={`Your last ${plural(self.lately, 'round')} against the ${self.before} before ${self.before === 1 ? 'it' : 'them'}, for 18 holes.`}>
      {!parts.some((p) => p.changed) && <p className="row prose">No part has changed by more than luck.</p>}
      {parts.some((p) => p.changed) && parts.map((p) => (
        <div key={p.part} className="row fact">
          <span className="row-text">{PART_NAMES[p.part]}</span>
          <b>
            {p.changed && <Icon name={p.changed === 'better' ? 'check' : 'warn'} />}
            {sayAgainstSelf(p)}
          </b>
        </div>
      ))}
    </Group>
  );
}

function Holes({ w }: { w: WhereLost }) {
  const more = sayMoreHoles(w);
  return (
    <Group title="Holes this goes by">
      <div className="row stack">
        <span className="row-text">
          {w.holesUsed} of the {plural(w.holesPlayed, 'hole')} you played
          <Share made={w.holesUsed} of={w.holesPlayed} />
          {w.holesNeeded > 0 && <small>{w.holesNeeded} more to go before there is anything to say. That’s about {plural(Math.ceil(w.holesNeeded / 18), 'full round')}.</small>}
        </span>
      </div>
      <p className="row prose">
        {COUNTS} Mark the putt as you would any shot. {more}
      </p>
      {!w.holesNeeded && !w.self && <p className="row prose">Once {2 * FEWEST_HOLES} holes count, this also compares your last rounds with your own before them.</p>}
    </Group>
  );
}

function Target({ target, mine, picked }: { target: number; mine: number | null; picked: boolean }) {
  const [open, setOpen] = useState(false);
  const about = !picked && mine === null ? 'A guess, because we don’t know your handicap' : picked ? 'The handicap you picked' : 'Your own handicap';
  return (
    <>
      <div className="group">
        <button className="row which" onClick={() => setOpen(true)}>
          <span className="row-text">
            Against {sayPlayer(target)}
            <small>{about}</small>
          </span>
          <span className="change">Change</span>
        </button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Compare with">
        <div className="group">
          <Stepper label="Handicap" value={Math.round(target)} min={0} max={54} typed size="big" onChange={(v) => void saveSettings({ targetHandicap: v })} />
          {picked && mine !== null && (
            <button className="row action" onClick={() => void saveSettings({ targetHandicap: null })}>
              Use my own, {Math.round(mine)}
            </button>
          )}
        </div>
        <p className="lead">Pick the player you’d like to be. Every part of your game is held against what someone off that handicap usually takes.</p>
      </Sheet>
    </>
  );
}
