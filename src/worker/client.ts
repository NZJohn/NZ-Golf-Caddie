import { useEffect, useState } from 'react';
import type { Ask, Replies } from './caddie.worker.ts';

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();

function start(): Worker {
  const w = new Worker(new URL('./caddie.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<{ id: number; reply: never }>) => {
    waiting.get(e.data.id)?.resolve(e.data.reply);
    waiting.delete(e.data.id);
  };
  w.onerror = (e) => {
    for (const p of waiting.values()) p.reject(new Error(e.message || 'The calculator stopped.'));
    waiting.clear();
    w.terminate();
    worker = null; // a fresh one starts with the next question
  };
  return w;
}

export function ask<K extends Ask['kind']>(question: Extract<Ask, { kind: K }>): Promise<Replies[K]> {
  worker ??= start();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ id, ask: question });
  });
}

/** The latest reply. The previous one stays up until the next arrives, so nothing flashes. */
export function useAsk<K extends Ask['kind']>(question: Extract<Ask, { kind: K }> | null): { reply: Replies[K] | null; failed: boolean } {
  const [state, setState] = useState<{ reply: Replies[K] | null; failed: boolean }>({ reply: null, failed: false });
  const key = question ? JSON.stringify(question) : '';
  useEffect(() => {
    if (!key) return;
    let current = true;
    ask<K>(JSON.parse(key) as Extract<Ask, { kind: K }>).then(
      (reply) => current && setState({ reply, failed: false }),
      () => current && setState({ reply: null, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}
