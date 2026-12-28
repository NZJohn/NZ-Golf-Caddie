import { useEffect, useState } from 'react';
import { checkWakeLock } from '../phone.ts';

/**
 * Keeps the screen on while `on` is true. The phone takes the lock back whenever the app goes out of sight, so it is
 * asked for again each time it returns, and now and then in case the phone has dropped it for a flat battery.
 * Gives words to show when the phone won't do it, or null.
 */
export function useWakeLock(on: boolean): string | null {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let here = true;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    const take = async () => {
      if (!here || asking || document.hidden || (lock && !lock.released)) return;
      asking = true;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (here) setProblem((was) => (was === TOO_OLD ? was : null));
        else void lock.release();
      } catch {
        if (here && !document.hidden) setProblem('The phone won’t keep the screen on. Low power mode often causes this.');
      }
      asking = false;
    };
    const TOO_OLD = 'This phone can’t keep the screen on for the app. Set its auto-lock to Never while you play.';
    if (!('wakeLock' in navigator)) {
      setProblem(TOO_OLD);
      return;
    }
    // Older iPhones say yes and then do nothing. Only the phone check knows about those.
    void checkWakeLock().then((c) => here && !c.ok && !document.hidden && setProblem(/iOS 18/.test(c.text) ? TOO_OLD : c.text));
    void take();
    const again = () => void take();
    document.addEventListener('visibilitychange', again);
    const timer = window.setInterval(again, 30_000);
    return () => {
      here = false;
      document.removeEventListener('visibilitychange', again);
      window.clearInterval(timer);
      void lock?.release().catch(() => undefined);
      setProblem(null);
    };
  }, [on]);
  return problem;
}
