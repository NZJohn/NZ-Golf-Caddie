import type { RoundFacts } from '../../stats/types.ts';
import type { PlayProps } from '../play/props.ts';
import type { Filter } from './filter.ts';

/** What every page of "Your game" is given. */
export interface StatsProps extends PlayProps {
  /** The finished rounds that fit what the player picked, newest first. */
  rounds: RoundFacts[];
  /** Every finished round, newest first. */
  all: RoundFacts[];
  /** Rounds still being worked out. */
  working: number;
  filter: Filter;
  setFilter: (change: Partial<Filter>) => void;
  /** The part of the address after the page's name. */
  sub?: string | undefined;
}

/** The player's own handicap: the one in My bag, or the one they last played off. */
export const ownHandicap = ({ bag, all }: Pick<StatsProps, 'bag' | 'all'>): number | null => bag?.handicap ?? all.find((r) => r.handicapIndex !== null)?.handicapIndex ?? null;
/** The handicap their shots are held against: the one they picked, or their own. Not knowing either counts as 20, as the caddie has it. */
export const targetOf = (p: Pick<StatsProps, 'bag' | 'all' | 'settings'>): number => p.settings.targetHandicap ?? ownHandicap(p) ?? 20;
