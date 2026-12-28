import { useEffect, useRef, useState } from 'react';
import type { Ask, Replies } from './caddie.worker.ts';

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
/** An answer takes well under a second. A phone can shut a worker down without a word, and the last club would then stay up for good. */
let patienceMs = 5000;
/** For an answer to arrive once the phone wakes, when a timer that ran out in a pocket goes off first. */
const GRACE_MS = 1000;

function start(): Worker {
  const w = new Worker(new URL('./caddie.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<{ id: number; reply: never }>) => {
    waiting.get(e.data.id)?.resolve(e.data.reply);
    waiting.delete(e.data.id);
  };
  w.onerror = (e) => stop(e.message);
  return w;
}
function stop(why: string): void {
  for (const p of waiting.values()) p.reject(new Error(why || 'The calculator stopped.'));
  waiting.clear();
  worker?.terminate();
  worker = null; // a fresh one starts with the next question
}
function giveUp(id: number): void {
  if (!waiting.has(id)) return;
  patienceMs *= 2; // in case it was only slow
  stop('The calculator went quiet.');
}

export function ask<K extends Ask['kind']>(question: Extract<Ask, { kind: K }>): Promise<Replies[K]> {
  worker ??= start();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ id, ask: question });
    setTimeout(() => waiting.has(id) && setTimeout(giveUp, GRACE_MS, id), patienceMs);
  });
}

interface Asked<K extends Ask['kind']> {
  reply: Replies[K] | null;
  /** The question that reply answers. Show its numbers beside the reply, not newer ones. */
  asked: Extract<Ask, { kind: K }> | null;
  failed: boolean;
}

/** The same question gives the same words. Heights go with the place and the course, so how many there are is enough. */
const keyOf = (question: Ask | null): string => JSON.stringify(question, (_, v: unknown) => (v instanceof Float32Array ? v.length : v));

/**
 * The latest reply. The previous one stays up until the next arrives, so nothing flashes. One question
 * is asked at a time, then the newest: holding a button down must not leave a slow phone with a queue.
 * Null asks nothing.
 */
export function useAsk<K extends Ask['kind']>(question: Extract<Ask, { kind: K }> | null): Asked<K> {
  const [state, setState] = useState<Asked<K>>({ reply: null, asked: null, failed: false });
  const key = keyOf(question);
  const latest = useRef({ key, question });
  const busy = useRef(false);
  const here = useRef(true);
  const next = () => {
    const now = latest.current;
    const asked = now.question;
    if (!asked) return;
    const done = (reply: Replies[K] | null) => {
      busy.current = false;
      if (!here.current) return;
      setState({ reply, asked, failed: !reply });
      if (latest.current.key !== now.key) next();
    };
    busy.current = true;
    ask<K>(asked).then(done, () => done(null));
  };
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useEffect(() => {
    latest.current = { key, question };
    if (!busy.current) next();
  }, [key]);
  return state;
}
