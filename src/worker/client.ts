import { useEffect, useRef, useState } from 'react';
import type { Bag, Club } from '../bag/model.ts';
import type { Ask, Replies } from './caddie.worker.ts';

/** An answer takes well under a second. A phone can shut a worker down without a word, and the last club would then stay up for good. */
const PATIENCE_MS = 5000;
/** For an answer to arrive once the phone wakes, when a timer that ran out in a pocket goes off first. */
const GRACE_MS = 1000;

/** One background worker, and the questions waiting for it. `first` is what a fresh one has to be told before anything else. */
function helper(first: () => Ask | null = () => null) {
  let worker: Worker | null = null;
  let patienceMs = PATIENCE_MS;
  const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  const start = (): Worker => {
    const w = new Worker(new URL('./caddie.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<{ id: number; reply: never; failed?: string }>) => {
      const p = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.failed === undefined) p?.resolve(data.reply);
      else p?.reject(new Error(data.failed));
    };
    w.onerror = (e) => stop(e.message);
    return w;
  };
  const stop = (why: string): void => {
    for (const p of waiting.values()) p.reject(new Error(why || 'The calculator stopped.'));
    waiting.clear();
    worker?.terminate();
    worker = null; // a fresh one starts with the next question
  };
  const giveUp = (id: number): void => {
    if (!waiting.has(id)) return;
    patienceMs *= 2; // in case it was only slow
    stop('The calculator went quiet.');
  };
  return (question: Ask): Promise<never> => {
    const id = nextId++;
    if (!worker) {
      worker = start();
      const told = question.kind === 'scene' ? null : first();
      if (told) worker.postMessage({ id: 0, ask: told });
    }
    const w = worker;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      w.postMessage({ id, ask: question });
      setTimeout(() => waiting.has(id) && setTimeout(giveUp, GRACE_MS, id), patienceMs);
    });
  };
}
let nextId = 1;
/** The hole the smart one was last told about. */
let scene: Extract<Ask, { kind: 'scene' }> | null = null;

/**
 * Two workers with the same code. The plain club comes from the quick one, so it never waits behind the smart caddie, and
 * still comes if that one is slow, stuck or falls over.
 */
const quick = helper();
const smart = helper(() => scene);

export function ask<K extends Ask['kind']>(question: Extract<Ask, { kind: K }>): Promise<Replies[K]> {
  const q: Ask = question;
  if (q.kind === 'scene') scene = q;
  return (q.kind === 'answer' || q.kind === 'flights' || q.kind === 'shot' ? quick : smart)(q);
}

interface Asked<K extends Ask['kind']> {
  reply: Replies[K] | null;
  /** The question that reply answers. Show its numbers beside the reply, not newer ones. */
  asked: Extract<Ask, { kind: K }> | null;
  failed: boolean;
}

/** Starts both and has them get to know the bag, so that the first question of the day finds them ready. */
export function wake(bag: Bag, clubs: Club[]): void {
  // The first real question tries again.
  for (const one of [quick, smart]) one({ kind: 'flights', bag, clubs }).catch(() => undefined);
  smart({ kind: 'warm', bag, clubs }).catch(() => undefined);
}

/** The last answer there was, and what it answered. */
export interface Before<K extends Ask['kind']> {
  reply: NonNullable<Replies[K]>;
  asked: Extract<Ask, { kind: K }>;
}

/** The same question gives the same words. Heights go with the place and the course, so how many there are is enough. */
const keyOf = (question: Ask | null): string => JSON.stringify(question, (_, v: unknown) => (v instanceof Float32Array ? v.length : v));

/**
 * The latest reply. The previous one stays up until the next arrives, so nothing flashes. One question
 * is asked at a time, then the newest: holding a button down must not leave a slow phone with a queue.
 * Null asks nothing.
 *
 * `finish` puts the last touches to a question at the moment it is asked, when the answer before it is known. A question is
 * often made while that one is still being worked out.
 */
export function useAsk<K extends Ask['kind']>(question: Extract<Ask, { kind: K }> | null, finish?: (question: Extract<Ask, { kind: K }>, before: Before<K>) => Extract<Ask, { kind: K }>): Asked<K> {
  const [state, setState] = useState<Asked<K>>({ reply: null, asked: null, failed: false });
  const before = useRef<Before<K> | null>(null);
  const key = keyOf(question);
  const latest = useRef({ key, question });
  const busy = useRef(false);
  const here = useRef(true);
  const next = () => {
    const now = latest.current;
    if (!now.question) return;
    const asked = finish && before.current ? finish(now.question, before.current) : now.question;
    const done = (reply: Replies[K] | null) => {
      busy.current = false;
      if (!here.current) return;
      if (reply) before.current = { reply, asked };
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
