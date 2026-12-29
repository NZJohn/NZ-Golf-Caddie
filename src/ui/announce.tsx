import { useEffect, useId, useSyncExternalStore } from 'react';

let said: { by: string; text: string } = { by: '', text: '' };
let timer = 0;
const listeners = new Set<() => void>();
/** Who is on the screen to say it. The last is the sheet on top: everything behind an open sheet is silent. */
const voices: string[] = [];

/** For screen readers. Waits for things to settle, so holding a button reads out one result, not twenty. */
export function announce(next: string): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const by = voices.at(-1) ?? '';
    // The same words again are only read if something about them is new.
    said = { by, text: next && said.by === by && said.text === next ? `${next}\u00a0` : next };
    for (const f of listeners) f();
  }, 600);
}

/** One for the app, and one in each open sheet. */
export function Announcer() {
  const id = useId();
  useEffect(() => {
    voices.push(id);
    return () => void voices.splice(voices.indexOf(id), 1);
  }, [id]);
  const now = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => (said.by === id ? said.text : ''),
  );
  return (
    <div className="sr" role="status">
      {now}
    </div>
  );
}
