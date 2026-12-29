/** How full the phone's battery is, where the browser says: Chrome on Android does. Safari, Firefox and Brave don't, and there only the player can. */
import { useSyncExternalStore } from 'react';
import type { Settings } from '../bag/model.ts';

export interface PhoneBattery {
  percent: number;
  charging: boolean;
}
interface Manager extends EventTarget {
  level: number;
  charging: boolean;
}
/** At this level, and not on charge, a round starts to save it by itself. */
export const LOW = 30;

/** Undefined until it has answered. Null when it doesn't say. */
let now: PhoneBattery | null | undefined;
let asked = false;
const listeners = new Set<() => void>();
const set = (next: PhoneBattery | null): void => {
  if (now && next && now.percent === next.percent && now.charging === next.charging) return;
  now = next;
  for (const f of listeners) f();
};
function ask(): void {
  asked = true;
  const get = (navigator as { getBattery?: () => Promise<Manager> }).getBattery;
  if (!get) return set(null);
  get.call(navigator).then(
    (b) => {
      const look = () => set(Number.isFinite(b.level) ? { percent: Math.round(b.level * 100), charging: b.charging } : null);
      look();
      for (const e of ['levelchange', 'chargingchange']) b.addEventListener(e, look);
    },
    () => set(null),
  );
}
export const usePhoneBattery = (): PhoneBattery | null | undefined =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      if (!asked) ask();
      return () => void listeners.delete(f);
    },
    () => now,
  );

/** Whether a round should do less now. */
export function useSaving(settings: Pick<Settings, 'saveBattery'>): boolean {
  const b = usePhoneBattery();
  const how = settings.saveBattery ?? 'auto';
  return how === 'on' || (how === 'auto' && !!b && !b.charging && b.percent <= LOW);
}
