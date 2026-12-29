/** Whether someone has marked enough shots on this phone to know how, so that the round screen can use fewer words. */
import { useState } from 'react';

const KEY = 'golf-caddie-marks';
/** About two holes, and a bit. */
const ENOUGH = 12;
const read = (): number => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};
export function useKnows(): [knows: boolean, marked: () => void] {
  const [n, setN] = useState(read);
  const marked = () => {
    const now = read() + 1;
    setN(now);
    if (now > ENOUGH) return;
    try {
      localStorage.setItem(KEY, String(now));
    } catch {
      // Then it says it in full next time as well.
    }
  };
  return [n >= ENOUGH, marked];
}
