/** Giving a course to a mate, and taking one from them. Nothing is saved until they have seen what would change. */
import { useMemo, useRef, useState } from 'react';
import type { Course } from '../../../course/mine.ts';
import { exportCourse, exportName, MAX_FILE_BYTES, readShared, TOO_BIG, type Shared } from '../../../course/share.ts';
import { Icon, Switch } from '../../controls.tsx';
import { isIPhone } from '../../phone.ts';
import { Panel, Up, type Acts } from './Panels.tsx';

/** Through the phone's share sheet if it takes this kind of file, as a download if not. False if the player backed out. */
async function give(f: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f] });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      // Android's share sheet only takes a few kinds of file.
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}

/** A long name would push what would change off the screen. */
const short = (name: string): string => {
  const s = [...name.replace(/[\p{Cc}\p{Cf}]/gu, '')];
  return s.length > 36 ? `${s.slice(0, 22).join('')}…${s.slice(-12).join('')}` : s.join('');
};
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

export function SharePanel({ acts, onUp }: { acts: Acts; onUp: () => void }) {
  const { course } = acts;
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const [found, setFound] = useState<{ name: string; text: string; first: Shared } | null>(null);
  const share = async (what: 'course' | 'mine') => {
    setProblem('');
    try {
      if (await give(new File([exportCourse(course, what)], exportName(course, what), { type: 'application/geo+json' }))) acts.say('File made. Send it to whoever wants it.');
    } catch {
      setProblem('The phone couldn’t make that file. Try again.');
    }
  };
  const load = async (f: File) => {
    setProblem('');
    try {
      if (f.size > MAX_FILE_BYTES) throw new Error(TOO_BIG);
      const text = await f.text().catch(() => {
        throw new Error('That file didn’t open. If it’s kept online, save it on the phone first.');
      });
      setFound({ name: short(f.name), text, first: readShared(text, course) });
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  if (found) return <Preview {...found} course={course} acts={acts} onUp={() => setFound(null)} onDone={onUp} />;
  const mine = [course.edits.length && plural(course.edits.length, 'change'), course.cards.length && plural(course.cards.length, 'scorecard')].filter(Boolean).join(' and ');
  return (
    <Panel title="Share or load" left={<Up to="all holes" onClick={onUp} />}>
      {problem && (
        <p className="warn" role="alert">
          {problem}
        </p>
      )}
      <div className="group">
        <button className="row action" onClick={() => void share('course')}>
          <Icon name="share" />
          <span className="row-text">
            Share the whole course<small>With your changes and scorecards. Opens in other map tools too.</small>
          </span>
        </button>
        <button className="row action" disabled={!mine} onClick={() => void share('mine')}>
          <Icon name="share" />
          <span className="row-text">
            Share just what you added<small>{mine || 'You haven’t added anything yet'}</small>
          </span>
        </button>
        <button className="row action" onClick={() => file.current?.click()}>
          <Icon name="download" />
          <span className="row-text">
            Load a shared file<small>You see what would change before anything is saved</small>
          </span>
        </button>
      </div>
      <input
        ref={file}
        type="file"
        // iPhones can grey out files whose kind they don't know, so there the player can pick anything.
        accept={isIPhone() ? undefined : '.geojson,.json,application/geo+json,application/json'}
        className="sr"
        tabIndex={-1}
        aria-label="Course file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = '';
        }}
      />
    </Panel>
  );
}

function Preview({ name, text, first, course, acts, onUp, onDone }: { name: string; text: string; first: Shared; course: Course; acts: Acts; onUp: () => void; onDone: () => void }) {
  // The course can change while this is on the screen, when an update comes in, and then so does what the file would do to it.
  const read = useRef({ course, shared: first });
  const busy = useRef(false);
  const shared = useMemo(() => {
    try {
      if (read.current.course !== course && !busy.current) read.current = { course, shared: readShared(text, course) };
    } catch {
      // It could be read a moment ago, so what it said then still holds.
    }
    return read.current.shared;
  }, [text, course]);
  const { words, ignored, replacing } = shared;
  const clashes = replacing.changes.length + replacing.cards.length > 0;
  const [over, setOver] = useState(false);
  const nothing = !words.length && !clashes;
  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    const changes = over ? [...shared.changes, ...replacing.changes] : shared.changes;
    const cards = over ? [...shared.cards, ...replacing.cards] : shared.cards;
    if (await acts.commit({ changes, drops: [] }, `Loaded ${name}`, { cards })) onDone();
    busy.current = false;
  };
  return (
    <Panel
      title={nothing ? 'Nothing new' : 'What would change'}
      left={<Up to="share or load" onClick={onUp} />}
      foot={
        !nothing && (
          <button className="btn ed-main" disabled={!words.length && !over} onClick={() => void save()}>
            Load it
          </button>
        )
      }
    >
      <p className="ed-where">{nothing ? `You already have everything in ${name}.` : `${name}, for ${course.pack.name}`}</p>
      {words.length > 0 && <List items={words} />}
      {clashes && (
        <div className="group">
          <Switch label="Replace mine too" hint={`${replacing.words.join('. ')}.`.replace(/\.\.$/, '.')} value={over} onChange={setOver} />
        </div>
      )}
      {ignored.length > 0 && (
        <section className="ed-block">
          <h2>Left out</h2>
          <List items={ignored} />
        </section>
      )}
    </Panel>
  );
}
const List = ({ items }: { items: string[] }) => (
  <ul className="ed-list">
    {items.map((w) => (
      <li key={w}>{w}</li>
    ))}
  </ul>
);
