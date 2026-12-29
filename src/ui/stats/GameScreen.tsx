import { useEffect, useMemo, useState } from 'react';
import { sayFirst } from '../../stats/first.ts';
import { count, HOW, KINDS, scoreKinds, summarise, valueOf, type Measure } from '../../stats/summary.ts';
import { AVERAGES, NAMES, sayCount } from '../../stats/statWords.ts';
import { BackButton, Group, LinkRow, Screen } from '../layout.tsx';
import { ShareAll } from '../share/ShareSheet.tsx';
import { FigureRow, Share, Strip } from './charts.tsx';
import { targetHandicap } from './handicap.ts';
import type { StatsProps } from './props.ts';
import { NoneFit, Which } from './Which.tsx';
import './stats.css';

/** "Your game": the one thing worth saying first, then the usual numbers. Each opens how it has gone over time and the rounds behind it. */
export function GameScreen(p: StatsProps) {
  const { all, rounds, working } = p;
  if (!all.length) {
    return (
      <Screen title="Your game" pushed left={<BackButton to="play" />}>
        <p className="lead">{working ? 'Working out your rounds…' : 'This fills up as you finish rounds: fairways, greens, putts, your records, and where you lose shots. Practice and Ambrose rounds don’t count.'}</p>
      </Screen>
    );
  }
  return (
    <Screen title="Your game" pushed split left={<BackButton to="play" />}>
      {rounds.length > 0 ? <First {...p} /> : <NoneFit {...p} />}
      <Which {...p} />
      {rounds.length > 0 && <Scoring rounds={rounds} />}
      <div className="far">
        {rounds.length > 0 && <Rest rounds={rounds} />}
        <Group>
          <LinkRow href="#play/stats/lost" icon="slope" colour="#b3261e" label="Where you lose shots" />
          <LinkRow href="#play/stats/caddie" icon="bag" colour="#14763b" label="The caddie’s club or yours" />
          <LinkRow href="#play/stats/records" icon="star" colour="#8a5a00" label="Records" />
        </Group>
        <ShareAll />
      </div>
    </Screen>
  );
}

const where = (m: Measure): string => `#play/stats/trends/${m}`;

const NONE: StatsProps['rounds'] = [];
/** More than most people play in a year. */
const MANY = 60;
function First(p: StatsProps) {
  const { rounds, units } = p;
  const target = targetHandicap(p);
  // Where shots go takes a slow phone a moment for hundreds of rounds, so the screen doesn't wait for it then.
  const [later, setLater] = useState(NONE);
  useEffect(() => {
    if (rounds.length <= MANY) return;
    const soon = setTimeout(() => setLater(rounds), 100);
    return () => clearTimeout(soon);
  }, [rounds]);
  const looked = rounds.length > MANY ? later : rounds;
  const { title, text, lost } = useMemo(() => sayFirst(rounds, target, units, looked), [rounds, target, units, looked]);
  const said = (
    <>
      <h2 className="sign-title">{title}</h2>
      <p>{text}</p>
    </>
  );
  return lost ? (
    <a className="sign first" href="#play/stats/lost">
      {said}
    </a>
  ) : (
    <section className="sign first" aria-label="Your game in short">
      {said}
    </section>
  );
}

function Figure({ measure: m, rounds, hint }: { measure: Measure; rounds: StatsProps['rounds']; hint?: string }) {
  const c = count(m, rounds);
  const { big, small } = sayCount(m, c);
  return (
    <FigureRow href={where(m)} label={NAMES[m].row} hint={c.of ? hint : `Needs ${NAMES[m].needs}`} big={big} small={small}>
      {HOW[m].per === 'share' && c.of > 0 && <Share made={c.sum} of={c.of} />}
    </FigureRow>
  );
}

function Scoring({ rounds }: { rounds: StatsProps['rounds'] }) {
  const kinds = scoreKinds(rounds);
  const pars = (['par3', 'par4', 'par5'] as const).filter((m) => count(m, rounds).of);
  const { pickedUp } = summarise(rounds);
  const par = kinds.some((n) => n);
  const averaged = valueOf('score', count('score', rounds)) !== null;
  return (
    <Group title="Scoring" note={[par && pickedUp > 0 && `Not counting ${pickedUp === 1 ? 'a hole' : `${pickedUp} holes`} you picked up on.`, averaged && AVERAGES].filter(Boolean).join(' ')}>
      <Figure measure="score" rounds={rounds} />
      {par && <Strip title="Holes by score" parts={KINDS.map((name, i) => ({ name, n: kinds[i]! }))} />}
      {pars.map((m) => (
        <Figure key={m} measure={m} rounds={rounds} />
      ))}
    </Group>
  );
}

const Rest = ({ rounds }: { rounds: StatsProps['rounds'] }) => (
  <>
    <Group title="Tee to green">
      <Figure measure="fairways" rounds={rounds} />
      <Figure measure="greens" rounds={rounds} hint="With two putts left for par" />
      <Figure measure="penalties" rounds={rounds} />
    </Group>
    <Group title="On and round the green">
      <Figure measure="putts" rounds={rounds} />
      <Figure measure="threePutts" rounds={rounds} />
      <Figure measure="upAndDowns" rounds={rounds} hint="Missed the green, then down in two" />
      <Figure measure="sandSaves" rounds={rounds} hint="From a bunker beside the green" />
    </Group>
  </>
);
