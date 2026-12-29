/** How the caddie's club has worked out against the player's own choice. Plain about it either way, and quiet until there is something to say. */
import { useMemo } from 'react';
import { caddieCheck, type Side } from '../../stats/lost.ts';
import { plural, sayCaddieCheck } from '../../stats/lostWords.ts';
import { BackButton, Group, Screen } from '../layout.tsx';
import { Share } from './charts.tsx';
import { ownHandicap } from './LostScreen.tsx';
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
        <Group title="Shots that worked out" note="A shot worked out if it left you at least as well off as you usually are from there, by our own estimate for your handicap.">
          <Row label="With the caddie’s club" side={c.followed} />
          <Row label="With a club you chose" side={c.own} />
        </Group>
      )}
      <div className="far">
        <Group title="What this goes by">
          <p className="row prose">Every shot but putts, on holes where every shot was marked. Drives are compared with drives, and short shots with short shots.</p>
          <p className="row prose">If you mark a shot without changing the club on the screen, it counts as the caddie’s. So change it when you hit something else.</p>
          <p className="row prose">Competition rounds aren’t here, because the caddie says nothing in them.</p>
        </Group>
      </div>
    </Screen>
  );
}

const Row = ({ label, side: { shots, well } }: { label: string; side: Side }) => (
  <div className="row figure">
    <span className="row-text">
      {label}
      {shots > 0 && <Share made={well} of={shots} />}
    </span>
    <span className="row-value">
      <b>{shots ? `${well} of ${shots}` : '–'}</b>
      <small>{shots ? (shots < 20 ? plural(shots, 'shot') : `${Math.round((well / shots) * 100)}%`) : 'No shots yet'}</small>
    </span>
  </div>
);
