import type { Bag, Club } from '../../bag/model.ts';
import type { AreaProps } from '../courses/props.ts';

export interface PlayProps extends AreaProps {
  /** Null before the first bag is set up. A round can still be scored. */
  bag: Bag | null;
  clubs: Club[];
}
export interface RoundProps extends PlayProps {
  roundId: string;
  /** A hole's key, on the card screen. */
  sub?: string | undefined;
}
