export interface Units {
  short: 'm' | 'yd';
  long: 'metres' | 'yards';
  /** Metres to a whole number in the player's units. */
  show: (metres: number) => number;
  metres: (shown: number) => number;
  /** "132 m", with a space that never breaks, so the number and its unit stay on one line. */
  say: (metres: number) => string;
}
const make = (short: Units['short'], long: Units['long'], per: number): Units => {
  const show = (m: number): number => Math.round(m * per) || 0;
  return { short, long, show, metres: (v) => v / per, say: (m) => `${show(m)}\u00a0${short}` };
};
export const UNITS: Record<Units['long'], Units> = {
  metres: make('m', 'metres', 1),
  yards: make('yd', 'yards', 1 / 0.9144),
};
