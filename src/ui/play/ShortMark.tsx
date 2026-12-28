/** Where to land a chip or a pitch, on the map. No line after it: how it rolls from there is the player's to read. */
import type { LngLat } from '../../geo/geo.ts';
import { Pin } from '../map/overlays.tsx';
import './short.css';

export const LandingSpot = ({ at }: { at: LngLat }) => (
  <Pin at={at} passive>
    <span className="land-spot" role="img" aria-label="Where to land it" />
  </Pin>
);
