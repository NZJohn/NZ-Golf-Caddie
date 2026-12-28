import { useSyncExternalStore } from 'react';

let text = '';
let timer = 0;
const listeners = new Set<() => void>();

/** For screen readers. Waits for things to settle, so holding a button reads out one result, not twenty. */
export function announce(next: string): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    text = next;
    for (const f of listeners) f();
  }, 600);
}

export function Announcer() {
  const now = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => text,
  );
  return (
    <div className="sr" role="status">
      {now}
    </div>
  );
}
