import { useEffect, useState, type ReactNode } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import { sayHoles } from '../../course/completeness.ts';
import type { Course } from '../../course/mine.ts';
import { isRough } from '../../course/fix.ts';
import { compassPoint, sayAge } from '../../round/weather.ts';
import { mapHoleOf } from '../../round/holes.ts';
import type { Run } from '../../round/setup.ts';
import type { Round } from '../../round/types.ts';
import { useDownload } from '../../store/courses.ts';
import { useWeather, type Forecast } from '../../store/weather.ts';
import { Icon } from '../controls.tsx';
import { useGps, useLocationAllowed } from '../gps.ts';
import { Group } from '../layout.tsx';
import { checkStorage, isInstalled, type Check } from '../phone.ts';
import { coursePath } from '../route.ts';
import type { Units } from '../units.ts';

interface Line {
  id: string;
  name: string;
  /** Null while finding out. */
  ok: boolean | null;
  text: ReactNode;
  fix?: { label: string; href?: string; run?: () => void };
}

interface Props {
  course: Course;
  run: Run;
  bag: Bag | null;
  clubs: Club[];
  settings: Settings;
  units: Units;
  practice: boolean;
  competition: boolean;
  rounds: Round[];
  /** How many need a look, for the button that starts the round. */
  onProblems: (n: number) => void;
}

/** What a round needs, looked at while there is still time to put it right. None of it stops the round. */
export function Checks({ course, run, bag, clubs, settings, units, practice, competition, rounds, onProblems }: Props) {
  const photo = usePhotoLine(course.id);
  const gps = useGpsLine(units, !practice);
  const forecast = useWeather(practice ? null : course.id);
  const battery = useBatteryLine();
  const storage = useStorageLine();
  const outside = practice ? [] : [gps, forecastLine(forecast), battery];
  const lines = [mapLine(course, run, competition, practice), clubsLine(bag, clubs), photo, ...outside, storage, practice ? null : backupLine(settings, rounds)].filter((l) => l !== null);
  const bad = lines.filter((l) => l.ok !== true);
  const good = lines.filter((l) => l.ok === true);
  const count = bad.filter((l) => l.ok === false).length;
  useEffect(() => onProblems(count), [count]);
  return (
    <Group title="Before you start" className="checks" note={count ? 'You can start anyway.' : undefined}>
      {bad.map((l) => (
        <Row key={l.id} line={l} />
      ))}
      {good.map((l) => (
        <Row key={l.id} line={l} />
      ))}
    </Group>
  );
}

const Row = ({ line: l }: { line: Line }) => (
  <div className="row check">
    <span className={l.ok === null ? 'badge' : l.ok ? 'badge ok' : 'badge no'}>{l.ok !== null && <Icon name={l.ok ? 'check' : 'warn'} />}</span>
    <span className="row-text">
      {l.name}
      <small>{l.text}</small>
    </span>
    {l.fix &&
      (l.fix.href ? (
        <a className="btn grey small" href={l.fix.href}>
          {l.fix.label}
        </a>
      ) : (
        <button className="btn grey small" onClick={l.fix.run}>
          {l.fix.label}
        </button>
      ))}
  </div>
);

/** What isn't mapped on the holes about to be played, and what that switches off. */
function mapLine(course: Course, { holes, unmapped }: Run, competition: boolean, practice: boolean): Line {
  const { pack } = course;
  const name = 'Course map';
  const fix = { label: 'Fix', href: `#${coursePath(course.id, 'edit')}` };
  const found = holes.flatMap((h) => mapHoleOf(course, h) ?? []);
  if (!found.length) return { id: 'map', name, ok: false, text: practice ? 'No holes are mapped here, so there’s nowhere to practise yet.' : 'No holes are mapped here, so you can keep score but not see distances.', fix };
  const which = (list: typeof found): string => {
    const numbers = [...new Set(list.map((h) => h.number ?? 0))];
    return numbers.length === new Set(found).size ? 'any hole' : `hole${numbers.length > 1 ? 's' : ''} ${sayHoles(numbers)}`;
  };
  const lacks: string[] = [];
  if (unmapped.length) lacks.push(`Hole${unmapped.length > 1 ? 's' : ''} ${sayHoles(unmapped)} ${unmapped.length > 1 ? 'aren’t' : 'isn’t'} on the map, so ${practice ? `practice leaves ${unmapped.length > 1 ? 'them' : 'it'} out` : 'there you can only keep score'}.`);
  const noGreen = found.filter((h) => !h.green.featureId);
  if (noGreen.length) lacks.push(`No green outline on ${which(noGreen)}, so there’s no true front and back there.`);
  if (!pack.features.some((f) => f.kind === 'bunker')) lacks.push('Bunkers aren’t mapped, so you won’t be told about them.');
  const mine = !!lacks.length;
  const ground = course.heightsHidden ? course.heightsHidden.ground : pack.terrain?.ground.source;
  // Not used in a competition anyway.
  if (ground !== 'lidar-1m' && !competition) lacks.push(ground ? 'Heights here are too rough for plays-like distances.' : 'There are no heights here, so no plays-like distances.');
  return { id: 'map', name, ok: !lacks.length, text: lacks.join(' ') || `All ${holes.length} holes are ready.`, ...(mine && { fix }) };
}

function clubsLine(bag: Bag | null, clubs: Club[]): Line {
  const n = clubs.filter((c) => c.enabled).length;
  if (!bag || !n) return { id: 'clubs', name: 'Your clubs', ok: false, text: 'None yet, so you’ll get distances but no club.', fix: { label: 'Add', href: '#bag' } };
  return { id: 'clubs', name: 'Your clubs', ok: true, text: `${n} in ${bag.name}.` };
}

function usePhotoLine(id: string): Line | null {
  const d = useDownload(id);
  const name = 'Works with no signal';
  if (!d.saved) return null;
  if (d.state === 'downloading') return { id: 'photo', name, ok: null, text: d.waiting ? 'The photo is waiting its turn.' : `Downloading, ${Math.round(d.part * 100)}%.` };
  if (d.photoMissing) return { id: 'photo', name, ok: false, text: 'The course is on your phone, but not its photo. The drawn map works without it.', fix: { label: 'Get it', run: d.start } };
  if (d.needsUpdate) return { id: 'photo', name, ok: true, text: 'The course is on your phone. There’s a newer one.', fix: { label: 'Update', run: d.start } };
  return { id: 'photo', name, ok: true, text: d.saved.photoVersion ? 'The course and its photo are on your phone.' : 'The course is on your phone. There’s no photo of it.' };
}

function useGpsLine(units: Units, on: boolean): Line {
  const allowed = useLocationAllowed();
  const [asked, setAsked] = useState(false);
  const gps = useGps(on && (allowed === 'yes' || asked));
  const name = 'GPS';
  if (gps.problem) return { id: 'gps', name, ok: false, text: gps.problem };
  if (allowed === 'no') return { id: 'gps', name, ok: false, text: 'Location is turned off for this app. You can still play by hand on the map.', fix: { label: 'Why?', run: () => setAsked(true) } };
  if (allowed === 'ask' && !asked) return { id: 'gps', name, ok: false, text: 'The phone will ask if it may use your location. Say yes to see distances as you walk.', fix: { label: 'Turn on', run: () => setAsked(true) } };
  if (!gps.fix) return { id: 'gps', name, ok: null, text: 'Finding where you are.' };
  const within = units.say(gps.fix.accuracyM);
  return isRough(gps.fix) ? { id: 'gps', name, ok: false, text: `Only good to about ${within} here. It’s better in the open.` } : { id: 'gps', name, ok: true, text: `Good to about ${within}.` };
}

function forecastLine({ weather, now, ageMs, state, refresh }: Forecast): Line {
  const name = 'Wind forecast';
  const again = { label: 'Try again', run: refresh };
  if (weather === undefined || (!now && state === 'loading')) return { id: 'wind', name, ok: null, text: 'Getting it.' };
  if (!now) return { id: 'wind', name, ok: false, text: 'None yet. You can type the wind in, or it comes when there’s a signal.', fix: again };
  const kmh = Math.round(now.windKmh);
  const wind = kmh < 1 ? 'Calm' : `${kmh}\u00a0km/h from the ${compassPoint(now.windFromDeg)}${now.gustKmh !== null && now.gustKmh > now.windKmh + 10 ? `, gusts to ${Math.round(now.gustKmh)}` : ''}`;
  const age = sayAge(ageMs ?? 0);
  const old = (ageMs ?? 0) > 3 * 3_600_000;
  return { id: 'wind', name, ok: !old, text: `${wind}. ${Math.round(now.tempC)}\u00a0°C. ${age === 'just now' ? 'Fetched just now' : `The forecast is ${age}`}.`, ...(old && { fix: again }) };
}

interface Battery extends EventTarget {
  level: number;
  charging: boolean;
}
/** Only Chrome and the like say. Nothing is shown on an iPhone, where only the player can see it. */
function useBatteryLine(): Line | null {
  const [b, setB] = useState<{ level: number; charging: boolean } | null>(null);
  useEffect(() => {
    let battery: Battery | null = null;
    const look = () => battery && setB({ level: battery.level, charging: battery.charging });
    void (navigator as { getBattery?: () => Promise<Battery> }).getBattery?.().then(
      (got) => {
        battery = got;
        look();
        for (const e of ['levelchange', 'chargingchange']) got.addEventListener(e, look);
      },
      () => undefined,
    );
    return () => {
      for (const e of ['levelchange', 'chargingchange']) battery?.removeEventListener(e, look);
    };
  }, []);
  if (!b) return null;
  const percent = Math.round(b.level * 100);
  const low = percent < 60 && !b.charging;
  return { id: 'battery', name: 'Battery', ok: !low, text: low ? `${percent}%. A round keeps the screen and GPS on for hours, so charge it or bring a power bank.` : `${percent}%${b.charging ? ' and charging' : ''}.` };
}

function useStorageLine(): Line | null {
  const [c, setC] = useState<Check | null>(null);
  useEffect(() => {
    let here = true;
    void checkStorage().then(
      (r) => here && setC(r),
      () => undefined,
    );
    return () => void (here = false);
  }, []);
  if (!c) return null;
  if (c.ok) return { id: 'storage', name: 'Your rounds are kept', ok: true, text: 'The phone has agreed to keep them.' };
  return { id: 'storage', name: 'Your rounds are kept', ok: false, text: isInstalled() ? 'The phone won’t promise that. Save a backup after each round.' : 'Put the app on your Home Screen so the phone keeps them.', ...(!isInstalled() && { fix: { label: 'How', href: '#settings' } }) };
}

function backupLine({ lastBackupAt }: Settings, rounds: Round[]): Line | null {
  const since = rounds.filter((r) => !r.practice && (r.finishedAt ?? 0) > (lastBackupAt ?? 0)).length;
  if (!lastBackupAt && !since) return null; // nothing to lose yet that the bag's own screen doesn't ask about
  const fix = { label: 'Back up', href: '#settings/backup' };
  if (since) return { id: 'backup', name: 'Last backup', ok: false, text: `${since === 1 ? 'Your last round isn’t' : `Your last ${since} rounds aren’t`} in a backup.`, fix };
  return { id: 'backup', name: 'Last backup', ok: true, text: new Date(lastBackupAt!).toLocaleDateString('en-NZ', { dateStyle: 'medium' }) };
}
