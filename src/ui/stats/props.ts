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
