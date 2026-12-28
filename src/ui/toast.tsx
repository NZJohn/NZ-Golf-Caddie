import { useSyncExternalStore } from 'react';

interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}
let current: Toast | null = null;
let timer = 0;
const listeners = new Set<() => void>();
const set = (t: Toast | null) => {
  current = t;
  for (const f of listeners) f();
};
export function toast(text: string, action?: Toast['action']): void {
  clearTimeout(timer);
  set({ text, action });
  timer = window.setTimeout(() => set(null), action ? 8000 : 4000);
}
export function Toaster() {
  const t = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
  );
  return (
    <div className="toaster" role="status">
      {t && (
        <div className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                set(null);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
