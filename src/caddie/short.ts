/** Around the green: chip, pitch or bump and run, where to land it and how far it runs. All of it is estimated. */
import type { LngLat } from '../geo/geo.ts';

export interface ShortShot {
  kind: 'chip' | 'pitch' | 'bump' | 'sand' | 'putt';
  clubId: string | null;
  clubName: string;
  land: LngLat;
  carryM: number;
  runM: number;
  why: string;
}
