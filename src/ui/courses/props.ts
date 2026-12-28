import type { Settings } from '../../bag/model.ts';
import type { UNITS } from '../units.ts';

export interface AreaProps {
  settings: Settings;
  units: (typeof UNITS)[Settings['units']];
  /** 700 px or more: two halves side by side, with nothing to tap down the middle. */
  wide: boolean;
}
export interface CourseProps extends AreaProps {
  courseId: string;
  /** The part of the address after the screen's name: a hole or a scorecard. */
  sub?: string | undefined;
}
