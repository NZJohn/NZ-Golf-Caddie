/**
 * Wind direction always means where the wind comes FROM, as in a forecast. A northerly blows
 * towards the south.
 */
export interface WindParts {
  /** Towards the target, m/s. Negative is a headwind. */
  along: number;
  /** To the right, m/s. */
  across: number;
}

/** `fromDeg` is measured clockwise from the target line: 0 is straight in your face, 90 is from the right. */
export function windParts(speedKmh: number, fromDeg: number): WindParts {
  const v = speedKmh / 3.6;
  const a = (fromDeg * Math.PI) / 180;
  return { along: -v * Math.cos(a) || 0, across: -v * Math.sin(a) || 0 };
}

/** Turn a compass forecast ("from 270°") into the angle from the line of a shot played on `bearingDeg`. */
export const relativeWind = (compassFromDeg: number, bearingDeg: number): number =>
  (((compassFromDeg - bearingDeg) % 360) + 360) % 360;

export function windWords(speedKmh: number, fromDeg: number): string {
  if (speedKmh < 1) return 'no wind';
  const a = ((fromDeg % 360) + 360) % 360;
  const side = a < 180 ? 'right' : 'left';
  const off = a < 180 ? a : 360 - a;
  if (off <= 11) return 'into the wind';
  if (off < 70) return `into the wind from the ${side}`;
  if (off <= 110) return `across from the ${side}`;
  if (off < 169) return `downwind from the ${side}`;
  return 'downwind';
}
