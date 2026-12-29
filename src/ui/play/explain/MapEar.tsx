import { useEffect } from 'react';
import { useMap } from '../../map/CourseMap.tsx';
import { hold } from './probe.ts';

/** A child of the round's map, so that "what's this?" can ask it what is drawn at a spot. */
export function MapEar() {
  const map = useMap();
  useEffect(() => {
    hold(map);
    return () => hold(null);
  }, [map]);
  return null;
}
