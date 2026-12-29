import { useEffect, useState } from 'react';
import { downloadMany, needsUpdate, photoMissing, provider, removeDownload, sayBytes, useDownload, useFailed, useRunning, useSavedCourses } from '../../store/courses.ts';
import type { SavedCourse } from '../../store/db.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Alert, Group } from '../layout.tsx';
import { toast } from '../toast.tsx';
import { nameOf } from './names.ts';
import './settings.css';
import { SubPage } from './SubPage.tsx';

const about = new Map(provider.list().map((c) => [c.id, c]));
const day = (at: number): string => new Date(at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
const courses = (n: number): string => (n === 1 ? '1 course' : `${n} courses`);

/** What is here, how much room it takes, and a way to remove or update it. */
export function CoursesPage() {
  const saved = useSavedCourses();
  const running = useRunning();
  const failed = useFailed();
  const [asking, setAsking] = useState<SavedCourse | null>(null);
  if (!saved) return <SubPage title="Courses on this phone">{null}</SubPage>;

  const ids = [...new Set([...saved.map((s) => s.id), ...running, ...failed])].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en-NZ'));
  const behind = saved.filter((s) => {
    const now = about.get(s.id);
    return now && !running.includes(s.id) && (needsUpdate(s, now) || photoMissing(s, now));
  });
  const update = async () => {
    const { failed, cancelled } = await downloadMany(behind.map((s) => s.id));
    if (!failed.length && !cancelled.length) toast('Everything is up to date.');
  };
  const remove = async (s: SavedCourse) => {
    setAsking(null);
    await removeDownload(s.id);
    toast(`${nameOf(s.id)} removed.`);
    [...document.querySelectorAll('h1')].pop()?.focus({ preventScroll: true }); // its button has gone
  };
  return (
    <SubPage title="Courses on this phone">
      {ids.length === 0 ? (
        <div className="empty">
          <p className="lead">None yet. A course you download works with no signal.</p>
          <a className="btn" href="#courses">
            Find a course
          </a>
        </div>
      ) : (
        <>
          {behind.length > 0 && (
            <Group note="Your scorecards and changes stay.">
              <button className="row action" onClick={() => void update()}>
                {behind.length === 1 ? `Update ${nameOf(behind[0]!.id)}` : `Update ${courses(behind.length)}`}
              </button>
            </Group>
          )}
          <Group title={courses(ids.length)} note="Downloaded courses work with no signal. Removing one keeps your scorecards, changes and favourites.">
            {ids.map((id) => (
              <Kept key={id} id={id} onRemove={setAsking} />
            ))}
          </Group>
        </>
      )}
      <Space used={saved.reduce((sum, s) => sum + s.bytes + s.photoBytes, 0)} />
      <Alert
        open={!!asking}
        onClose={() => setAsking(null)}
        title={`Remove ${asking ? nameOf(asking.id) : 'this course'}?`}
        text={`This frees ${sayBytes(asking ? asking.bytes + asking.photoBytes : 0)}. Your scorecards, changes and favourites stay. You’ll need a signal to download it again.`}
        action="Remove"
        onAction={() => asking && void remove(asking)}
      />
    </SubPage>
  );
}

function Kept({ id, onRemove }: { id: string; onRemove: (s: SavedCourse) => void }) {
  const d = useDownload(id);
  const name = nameOf(id);
  const busy = d.state === 'downloading';
  useEffect(() => {
    if (d.error) announce(`${name}. ${d.error}`);
  }, [d.error]);
  const percent = Math.round(d.part * 100);
  return (
    <div className="row kept">
      <span className="row-text">
        {name}
        {d.saved && (
          <small>
            {sayBytes(d.saved.bytes + d.saved.photoBytes)}, {day(d.saved.downloadedAt)}
          </small>
        )}
        {busy ? (
          <small>
            {d.waiting ? 'Waiting its turn' : `Downloading, ${percent}%`}
            <progress className="bar-part" value={d.part} max={1} aria-label={`${name} download`} />
          </small>
        ) : d.error ? (
          <small className="bad">{d.error}</small>
        ) : d.needsUpdate ? (
          <small className="want">Update available</small>
        ) : d.photoMissing ? (
          <small className="want">No photo yet</small>
        ) : null}
      </span>
      {busy ? (
        <button className="btn grey small" aria-label={`Cancel ${name}`} onClick={d.cancel}>
          Cancel
        </button>
      ) : d.saved ? (
        <button className="icon-btn" aria-label={`Remove ${name}`} onClick={() => onRemove(d.saved!)}>
          <Icon name="bin" />
        </button>
      ) : (
        d.error && (
          <button className="btn grey small" aria-label={`Try ${name} again`} onClick={d.start}>
            Try again
          </button>
        )
      )}
    </div>
  );
}

function Space({ used }: { used: number }) {
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then(({ quota, usage }) => setFree(quota === undefined || usage === undefined ? null : Math.max(0, quota - usage)), () => undefined);
  }, [used]);
  return (
    <Group title="Space">
      <div className="row fact">
        <span className="row-text">Used by courses</span>
        <b>{used ? sayBytes(used) : 'None'}</b>
      </div>
      {free !== null && (
        <div className="row fact">
          <span className="row-text">Free for this app</span>
          <b>{free >= 1e9 ? `About ${Math.round(free / 1e9)}\u00a0GB` : `About ${sayBytes(free)}`}</b>
        </div>
      )}
    </Group>
  );
}
