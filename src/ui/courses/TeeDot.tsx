import type { TeeColour } from '../../course/mine.ts';

/** Paint, not theme: a red tee is red in every theme. */
const PAINT: Record<TeeColour, string> = {
  black: '#151515', blue: '#1d5fd1', white: '#ffffff', yellow: '#ffd60a', gold: '#c39a1c',
  silver: '#b4b9c0', green: '#1f8a3f', red: '#d11f2a', orange: '#f07c12', purple: '#7a3db8',
};
/** Always beside the tee's name, never instead of it. */
export const TeeDot = ({ colour }: { colour: TeeColour | null }) => (
  <svg className="tee-dot" viewBox="0 0 20 20" width="20" height="20" aria-hidden>
    <circle cx="10" cy="10" r="8.500" fill={colour ? PAINT[colour] : 'none'} stroke="currentColor" strokeWidth="1.5" strokeDasharray={colour ? undefined : '3 2.500'} />
  </svg>
);
