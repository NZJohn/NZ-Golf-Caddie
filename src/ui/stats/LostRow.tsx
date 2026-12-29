/** The way from "Your game" to where shots are lost, with the one thing it says. */
import { useEffect, useState } from 'react';
import { whereLost } from '../../stats/lost.ts';
import { sayWhereLost } from '../../stats/lostWords.ts';
import { Icon } from '../controls.tsx';
import { targetOf, type StatsProps } from './props.ts';

export function LostRow(p: StatsProps) {
  const { rounds } = p;
  const target = targetOf(p);
  const [said, say] = useState<string | null>(null);
  // Hundreds of rounds take a moment, so the numbers above it come first. The line is always there, so nothing moves.
  useEffect(() => {
    const later = setTimeout(() => {
      const w = whereLost(rounds, target);
      say(w?.worst.length ? sayWhereLost(w).title : null);
    }, 60);
    return () => clearTimeout(later);
  }, [rounds, target]);
  return (
    <a className="row" href="#play/stats/lost">
      <span className="tile" style={{ background: '#b3261e' }}>
        <Icon name="slope" />
      </span>
      <span className="row-text">
        Where you lose shots
        <small>{said ?? 'And what to practise'}</small>
      </span>
      <Icon name="next" />
    </a>
  );
}
