import { useEffect, useState } from 'react';
import { checkWakeLock } from '../phone.ts';

/**
 * Keeps the screen on while `on` is true. The phone takes the lock back whenever the app goes out of sight, so it is
 * asked for again on the way back, and now and then in case the phone has dropped it. Gives the reason when it won't.
 */
export function useWakeLock(on: boolean): string | null {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let here = true;
    let lock: WakeLockSentinel | null = null;
    let works = true;
    const take = async () => {
      if (!here || !works || document.hidden || (lock && !lock.released)) return;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (!here || (lock && !lock.released)) return void got.release();
        lock = got;
        setProblem(null);
      } catch {
        if (here && !document.hidden) setProblem('The phone refused. Low power mode often causes this.');
      }
    };
    // Older iPhones say yes and then do nothing. The phone check knows about those.
    void checkWakeLock().then((c) => {
      works = c.ok || /refused/.test(c.text);
      if (here && !c.ok) setProblem(c.text);
      void take();
    });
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
