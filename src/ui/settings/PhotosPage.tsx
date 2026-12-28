import { useState } from 'react';
import type { Settings } from '../../bag/model.ts';
import { checkLinzKey, keyAge, LINZ_HOST, type KeyCheck } from '../../course/linz.ts';
import { askAboutKey, provider, useLinz, useSavedCourses } from '../../store/courses.ts';
import { saveSettings } from '../../store/db.ts';
import { Alert, Group } from '../layout.tsx';
import { toast } from '../toast.tsx';
import { nameOf } from './names.ts';
import './settings.css';
import { SubPage } from './SubPage.tsx';

const list = provider.list();
const day = (at: number): string => new Date(at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });

/** From the oldest photo to the newest. Null when no course has one. */
export function photoYears(years: string[]): string | null {
  const all = years.flatMap((y) => y.match(/\d{4}/g) ?? []).sort();
  if (!all.length) return null;
  return all[0] === all.at(-1) ? all[0]! : `${all[0]} to ${all.at(-1)}`;
}

/** For the list of settings, so a key that has run out is seen without opening this page. */
export function keyNote({ linzKey, linzKeyAt, linzKeyState }: Settings, now = Date.now()): string {
  if (!linzKey) return '';
  if (linzKeyState === 'expired') return 'Key has run out';
  if (linzKeyState === 'wrong') return 'Key isn’t working';
  return { fine: 'With your key', soon: 'Key runs out soon', over: 'Key has run out' }[keyAge(linzKey, linzKeyAt, now).state];
}

const SAYS: Record<KeyCheck, string> = {
  ok: 'It works. LINZ is sending photos.',
  expired: 'That key has run out. Get a new one with the steps below, then paste it here.',
  wrong: 'LINZ doesn’t know that key. Check that all of it was copied.',
  offline: 'LINZ didn’t answer. Check your signal, then try again.',
  busy: 'LINZ is too busy to answer. Try again in a few minutes.',
};

export function PhotosPage({ settings }: { settings: Settings }) {
  const saved = useSavedCourses();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ of: 'typed' | 'saved'; check: KeyCheck } | null>(null);
  const [asking, setAsking] = useState(false);
  useLinz(); // checks a key that is near its end
  const key = settings.linzKey;
  const age = key ? keyAge(key, settings.linzKeyAt, Date.now()) : null;
  const trouble =
    settings.linzKeyState === 'expired' ? 'Your key has run out. Get a new one with the steps below, then paste it here.'
    : settings.linzKeyState === 'wrong' ? SAYS.wrong
    : age?.state === 'soon' ? 'Your key runs out soon. Get a new one with the steps below.'
    : age?.state === 'over' && settings.linzKeyState !== 'ok' ? 'LINZ keys last 90 days, so yours has probably run out. Get a new one with the steps below.'
    : null;
  const years = photoYears(list.flatMap((c) => c.photo?.year ?? []));
  const here = saved?.map((s) => {
    const now = list.find((x) => x.id === s.id)?.photo;
    // The year on the list is the newest photo's, which may not be the one here.
    return { id: s.id, year: s.photoVersion === null ? 'No photo' : now?.version === s.photoVersion ? now.year.replace('-', ' to ') : 'Older photo' };
  });

  const check = async (of: 'typed' | 'saved') => {
    const k = of === 'typed' ? typed.trim() : key!;
    setBusy(true);
    setResult(null);
    const answer = await (of === 'saved' ? askAboutKey(k) : checkLinzKey(k));
    setBusy(false);
    // One that LINZ couldn't be asked about is kept, or it would have to be pasted again.
    if (of === 'typed' && (answer === 'ok' || answer === 'offline' || answer === 'busy')) {
      await saveSettings({ linzKey: k, linzKeyAt: Date.now(), linzKeyState: answer === 'ok' ? 'ok' : null });
      setTyped('');
      toast(answer === 'ok' ? 'Key saved. It works.' : 'Key saved, but not checked yet.');
      setResult({ of: 'saved', check: answer });
    } else setResult({ of, check: answer });
  };
  const said = (of: 'typed' | 'saved') =>
    result?.of === of && (
      <p className={result.check === 'ok' ? 'note row' : 'row problem'} role="status">
        {SAYS[result.check]}
      </p>
    );

  return (
    <SubPage title="Aerial photos">
      <Group note="LINZ is Land Information New Zealand.">
        <p className="row prose">Each course comes with its own photo, so it works with no signal and needs no key.</p>
        <div className="row">
          <span className="row-text">From</span>
          <span className="row-value">LINZ, CC BY 4.0</span>
        </div>
        <div className="row">
          <span className="row-text">Taken</span>
          <span className="row-value">{years ?? 'No photos yet'}</span>
        </div>
      </Group>
      {!!here?.length && (
        <Group title="On this phone">
          {here.map(({ id, year }) => (
            <div key={id} className="row">
              <span className="row-text">{nameOf(id)}</span>
              <span className="row-value">{year}</span>
            </div>
          ))}
        </Group>
      )}

      {key && age && (
        <Group title="Your LINZ key">
          <div className="row">
            <span className="row-text">Key</span>
            <span className="row-value">
              {key.slice(0, 4)}…{key.slice(-4)}
            </span>
          </div>
          {settings.linzKeyAt !== null && (
            <div className="row">
              <span className="row-text">Added</span>
              <span className="row-value">{day(settings.linzKeyAt)}</span>
            </div>
          )}
          <div className="row">
            <span className="row-text">{age.state === 'over' ? 'Due to run out' : 'Runs out about'}</span>
            <span className="row-value">{day(age.endsAt)}</span>
          </div>
          {trouble && result?.of !== 'saved' && (
            <p className="row problem" role="status">
              {trouble}
            </p>
          )}
          {said('saved')}
          <button className="row action" disabled={busy} onClick={() => void check('saved')}>
            {busy ? 'Checking' : 'Check key'}
          </button>
          <button className="row action danger" onClick={() => setAsking(true)}>
            Remove key
          </button>
        </Group>
      )}

      <Group
        title={key ? 'Put in a new key' : 'Closer views, with your own key'}
        note="The key stays on this phone. It’s only ever sent to LINZ, and it isn’t in your backups."
      >
        {!key && <p className="row prose">If you have a free LINZ key, the map can also fetch closer photos straight from LINZ while you have a signal. You don’t need one to play.</p>}
        <form
          className="key-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim() && !busy) void check('typed');
          }}
        >
          <input
            aria-label="LINZ key"
            placeholder="Paste your key"
            value={typed}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={result?.of === 'typed' || undefined}
            onChange={(e) => {
              setTyped(e.target.value);
              setResult(null);
            }}
          />
          <button className="btn" disabled={busy || !typed.trim()}>
            {busy ? 'Checking' : 'Check and save'}
          </button>
        </form>
        {said('typed')}
      </Group>
      <Group title="How to get a key" note="A key is free and lasts 90 days.">
        <ol className="steps">
          <li>
            Open{' '}
            <a href={`https://${LINZ_HOST}`} target="_blank" rel="noreferrer">
              {LINZ_HOST}
            </a>
          </li>
          <li>Open the menu and find “API key”.</li>
          <li>Copy the key.</li>
          <li>Come back here and paste it in.</li>
        </ol>
      </Group>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title="Remove your key?"
        text="The photos that come with each course still work."
        action="Remove"
        onAction={() => {
          setAsking(false);
          setResult(null);
          void saveSettings({ linzKey: null, linzKeyAt: null, linzKeyState: null }).then(() => toast('Key removed.'));
        }}
      />
    </SubPage>
  );
}
