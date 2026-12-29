/** The small board: what to hit, how far, and what the ball is on. Every word of it has to make sense to someone new. */
import { LIE_NAMES } from '../../caddie/lies.ts';
import type { Lie } from '../../round/types.ts';
import { Icon } from '../controls.tsx';
import type { Units } from '../units.ts';

/** "0 m" reads like a mistake, and nobody's ball is there. */
export const sayFar = (metres: number, u: Units): string => (u.show(metres) < 1 ? `Under 1\u00a0${u.short}` : u.say(metres));

const ON: Record<Lie, string> = {
  tee: 'On the tee', fairway: 'On the fairway', lightRough: 'In light rough', heavyRough: 'In heavy rough', fairwayBunker: 'In a bunker',
  greensideBunker: 'In a bunker', bare: 'On bare ground', trees: 'Under trees', green: 'On the green',
};
/** What the app takes the ball to be on. A tap brings up the others. */
export const LieButton = ({ lie, open, onTap }: { lie: Lie | null; open: boolean; onTap: () => void }) => (
  <button className="lie-now" aria-expanded={open} aria-label={`${lie ? ON[lie] : 'Not known what your ball is on'}. Change it`} onClick={onTap}>
    <span>{lie ? ON[lie] : 'What’s it on?'}</span> <b>{lie ? 'Change' : 'Choose'}</b>
  </button>
);

export interface BriefProps {
  /** The club, or how far when there is none to give. */
  big: string;
  /** What the figure at the side is to, and the figure. */
  to?: string | undefined;
  far?: string | undefined;
  /** Under the club: where to aim, or where to land it. */
  children?: React.ReactNode;
  foot?: React.ReactNode;
  busy?: boolean;
  label?: string;
}
export const Brief = ({ big, to, far, children, foot, busy, label }: BriefProps) => (
  <section className="sign advice brief" aria-busy={busy || undefined} aria-label={label}>
    <p className="sign-club" style={{ '--chars': big.length } as React.CSSProperties}>
      {big}
    </p>
    {far && (
      <p className="brief-far" style={{ '--chars': far.length } as React.CSSProperties}>
        <span>{to}</span> <b>{far}</b>
      </p>
    )}
    <p className="sign-swing">{children}</p>
    {foot && <div className="brief-foot">{foot}</div>}
  </section>
);

/** Every lie there is, a big button each. */
export function LieKeys({ lie, near, onLie }: { lie: Lie | null; near: boolean; onLie: (lie: Lie) => void }) {
  // Which bunker it is depends on how far there is to go, and the player just knows they are in sand.
  const all: Lie[] = ['fairway', 'lightRough', 'heavyRough', near ? 'greensideBunker' : 'fairwayBunker', 'trees', 'bare', 'green'];
  const same = (l: Lie) => l === lie || (l === (near ? 'greensideBunker' : 'fairwayBunker') && (lie === 'greensideBunker' || lie === 'fairwayBunker'));
  return (
    <div className="picks" role="group" aria-label="Your ball is on">
      {all.map((l) => (
        <button key={l} aria-pressed={same(l)} onClick={() => onLie(l)}>
          {l === 'fairwayBunker' || l === 'greensideBunker' ? 'Bunker' : LIE_NAMES[l]}
          {same(l) && <Icon name="check" />}
        </button>
      ))}
    </div>
  );
}
