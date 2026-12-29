/** How the caddie's club has worked out against the player's own choice. Plain about it either way, and quiet until there is something to say. */
import { useMemo } from 'react';
import { caddieCheck, type Side } from '../../stats/lost.ts';
import { PART_NAMES, sayCaddieCheck } from '../../stats/lostWords.ts';
import { BackButton, Group, Screen } from '../layout.tsx';
import { Share } from './charts.tsx';
import { ownHandicap } from './handicap.ts';
import type { StatsProps } from './props.ts';
import { NoneFit, Which } from './Which.tsx';
import './stats.css';
import './lost.css';

export default function CaddieCheckScreen(p: StatsProps) {
  const { all, rounds } = p;
  const mine = ownHandicap(p) ?? 20;
  const c = useMemo(() => caddieCheck(rounds, mine), [rounds, mine]);
  const said = sayCaddieCheck(c);
  return (
    <Screen title="The caddie’s club or yours" pushed split left={<BackButton to="play/stats" />}>
      {all.length > 0 && !rounds.length ? (
        <NoneFit {...p} />
      ) : (
        <section className="sign first" aria-label="The caddie’s club or yours, in short">
          <h2 className="sign-title">{said.title}</h2>
          <p>{said.text}</p>
        </section>
      )}
      {all.length > 0 && <Which {...p} />}
      {c && (
        <Group title="Shots that worked out" note="A shot worked out if it left you at least as well off as someone off your handicap usually is from there, by our own estimate.">
          {c.parts.map((x) => (
            <div key={x.part} className="row practise">
              <h3>{PART_NAMES[x.part]}</h3>
              <Row label="The caddie’s club" side={x.followed} />
              <Row label="A club you chose" side={x.own} />
            </div>
          ))}
        </Group>
      )}
      <div className="far">
        <Group title="What this goes by">
          <p className="row prose">Every shot but putts, on holes where every shot was marked. Only shots of the same kind are compared.</p>
          <p className="row prose">If you mark a shot without changing the club on the screen, it counts as the caddie’s. So change it when you hit something else.</p>
          <p className="row prose">Competition rounds aren’t here, because the caddie says nothing in them.</p>
        </Group>
      </div>
    </Screen>
  );
}

const Row = ({ label, side: { shots, well } }: { label: string; side: Side }) => (
  <p className="worked">
    <span>{label}</span>
    <b>{shots ? `${well} of ${shots}` : 'None yet'}</b>
    <Share made={well} of={shots} />
  </p>
);
