/** The button that reads the board out, and doing it unasked once they have stopped at the ball. Only while the voice is on. */
import { useEffect, useRef, useState } from 'react';
import type { VoiceSettings } from '../../bag/model.ts';
import { bounced } from '../bounce.ts';
import { Icon } from '../controls.tsx';
import { onPosition } from '../gps.ts';
import { go } from '../route.ts';
import { toast } from '../toast.tsx';
import { useVoice, voice } from '../voice.ts';
import { hasStopped, isNews, type Spoken, type Step, type Told } from './spoken.ts';
import './voice.css';

/** What `RoundScreen` knows about the moment, which the board doesn't. */
export interface Moment {
  round: string;
  shot: string;
  /** At their ball, or on the tee, with a shot to hit and nothing else going on. */
  ready: boolean;
  /** The GPS is on, so whether they are walking is for it to say. */
  walks: boolean;
}

/** The club has to have stood this long, because the smart one can still take its place. */
const SETTLED_MS = 1200;
const AGAIN_MS = 700;
/** Cut off by a call, it is said again once that may be over, and no more than this many times in all. */
const [CUT_MS, GOES] = [5000, 3];

/** The last thing said, kept over a reload, and over a look at the scorecard. */
const KEY = 'golf-caddie-told-';
const readTold = (round: string): Told | null => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY + round) ?? 'null') as Told | null;
  } catch {
    return null;
  }
};

/** Whether they have stood still for a few seconds with the app in front of them. */
function useStopped(watching: boolean): boolean {
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (!watching) return setStopped(false);
    let steps: Step[] = [];
    const off = onPosition((p) => {
      steps = [...steps.slice(-59), p];
      setStopped(hasStopped(steps));
    });
    const hide = () => {
      if (document.hidden) setStopped(((steps = []), false));
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      off();
      document.removeEventListener('visibilitychange', hide);
    };
  }, [watching]);
  return stopped;
}

export function SayIt({ settings, spoken, accuracyM, moment: { round, shot, ready, walks } }: { settings: VoiceSettings; spoken: Spoken | null; accuracyM: number | null; moment: Moment }) {
  const { speaking, needsTap } = useVoice();
  const stopped = useStopped(settings.itself && walks);
  const told = useRef<Told | null | undefined>(undefined);
  if (told.current === undefined) told.current = readTold(round);
  const now: Told | null = spoken && { shot, answer: spoken.answer, distanceM: spoken.distanceM };
  const latest = useRef({ spoken, now, accuracyM });
  latest.current = { spoken, now, accuracyM };
  const tell = (what: Told) => {
    told.current = what;
    try {
      sessionStorage.setItem(KEY + round, JSON.stringify(what));
    } catch {
      // Then a reload can have it said once more.
    }
  };

  // Any tap will do for a phone that wants one before it speaks. A drag of the map isn't always a click.
  useEffect(() => {
    const events = ['click', 'touchend', 'keydown'];
    for (const e of events) window.addEventListener(e, voice.tapped, true);
    return () => events.forEach((e) => window.removeEventListener(e, voice.tapped, true));
  }, []);
  // What is being said is about another shot now, or nothing on the screen.
  useEffect(() => voice.stop, [shot]);
  // Or another club. Only once that is the last word: while a new forecast is worked in, another can be up for a moment.
  const saying = useRef<string | null>(null);
  useEffect(() => {
    if (spoken?.settled && saying.current !== null && spoken.answer !== saying.current) voice.stop();
  }, [spoken?.settled, spoken?.answer]);
  const say = async ({ words, answer }: Spoken) => {
    saying.current = answer;
    const out = await voice.say(words, settings);
    // Stopped for another, which has put its own name here.
    if (saying.current === answer) saying.current = null;
    return out;
  };

  const due = settings.itself && ready && (stopped || !walks) && !!spoken?.settled && !needsTap;
  useEffect(() => {
    if (!due) return;
    let timer = 0;
    let goes = 0;
    const again = (ms: number) => void (timer = window.setTimeout(run, ms));
    const run = async () => {
      const { spoken, now, accuracyM } = latest.current;
      if (!spoken || !now || !isNews(told.current ?? null, now, accuracyM ?? 0)) return;
      if (voice.get().speaking || document.hidden || document.querySelector('dialog[open]')) return again(AGAIN_MS);
      timer = 0;
      const out = await say(spoken);
      // Let go of for another shot or another club, which has a turn of its own.
      if (out === 'blocked' || (out === 'stopped' && timer < 0)) return;
      if (out === 'cut' && ++goes < GOES) return timer < 0 ? undefined : again(CUT_MS);
      tell(now);
    };
    again(SETTLED_MS);
    return () => {
      window.clearTimeout(timer);
      timer = -1;
    };
  }, [due, shot, spoken?.answer, Math.round((spoken?.distanceM ?? 0) / 5), settings]);

  const hushed = useRef(false);
  const tap = async (e: React.MouseEvent) => {
    if (bounced(e)) return;
    if (now) tell(now);
    hushed.current = speaking;
    if (speaking) return voice.stop();
    for (let what = latest.current; what.spoken && what.now; what = latest.current) {
      tell(what.now);
      const out = await say(what.spoken);
      // Another club has come up for the same shot, and that is the one to hear.
      if (out === 'stopped' && !hushed.current && latest.current.now?.shot === shot && latest.current.now.answer !== what.now.answer) continue;
      if (out === 'none') toast('This phone has no English voice of its own.', { label: 'Voices', run: () => go('settings/voice') });
      else if (out === 'failed' || out === 'blocked') toast('The voice didn’t start. Try again, or pick another.', { label: 'Voices', run: () => go('settings/voice') });
      return;
    }
  };
  return (
    <button className="round-btn say-it" data-asks={needsTap || undefined} disabled={!spoken} onClick={(e) => void tap(e)}>
      <Icon name={speaking ? 'stop' : needsTap ? 'quiet' : 'voice'} />
      <span>{speaking ? 'Stop' : 'Say it'}</span>
    </button>
  );
}
