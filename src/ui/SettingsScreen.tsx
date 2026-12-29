import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useRef, useState, useSyncExternalStore } from 'react';
import type { Bag, Settings } from '../bag/model.ts';
import { useSavedCourses } from '../store/courses.ts';
import { db, deleteBag, newBag, saveBag, saveSettings } from '../store/db.ts';
import { useRounds } from '../store/rounds.ts';
import { NumberRow } from './ClubEditor.tsx';
import { Choice, Icon, Select, Stepper, Switch } from './controls.tsx';
import { Alert, Group, LinkRow, Screen } from './layout.tsx';
import { LoadBackup } from './LoadBackup.tsx';
import { checkGps, checkOffline, checkStorage, checkWakeLock, installPrompt, isInstalled, isIPhone, type Check } from './phone.ts';
import { go } from './route.ts';
import { backupFile, give, roundsFile, saveBackup, useReady } from './saveFile.ts';
import { Aside } from './settings/Aside.tsx';
import { CaddiePage, caddieNote } from './settings/CaddiePage.tsx';
import { CoursesPage } from './settings/CoursesPage.tsx';
import { Credits } from './settings/Credits.tsx';
import { LiesPage, liesNote } from './settings/LiesPage.tsx';
import { KeptHere } from './settings/Kept.tsx';
import { keyNote, PhotosPage } from './settings/PhotosPage.tsx';
import { SubPage } from './settings/SubPage.tsx';
import { VoicePage } from './settings/VoicePage.tsx';
import { SaveBattery } from './play/Battery.tsx';
import { toast } from './toast.tsx';
import type { Units } from './units.ts';

const Help = lazy(() => import('./welcome/Help.tsx'));

const COLOURS = { bag: '#2a9d4e', caddie: '#14763b', wind: '#1c93a8', lies: '#6b7a1f', voice: '#b03a6e', battery: '#3d7a2a', courses: '#2c7be5', photos: '#a2632a', backup: '#0a6fe0', phone: '#5856d6', help: '#b0561c', info: '#7a7a80' };

/** `id` is the answer to open in Help. Without a bag the rest still works. */
export function SettingsPage({ settings, bag, bags, units, page, id }: { settings: Settings; bag: Bag | null; bags: Bag[]; units: Units; page: string; id?: string | undefined }) {
  switch (page) {
    case 'wind':
      return <WindSettings settings={settings} />;
    case 'caddie':
      return <CaddiePage settings={settings} bag={bag} units={units} />;
    case 'lies':
      return <LiesPage settings={settings} />;
    case 'voice':
      return <VoicePage settings={settings} units={units} />;
    case 'battery':
      return (
        <SubPage title="Battery">
          <SaveBattery settings={settings} />
        </SubPage>
      );
    case 'courses':
      return <CoursesPage />;
    case 'photos':
      return <PhotosPage settings={settings} />;
    case 'backup':
      return <BackupSettings settings={settings} />;
    case 'phone':
      return <PhoneCheck />;
    case 'about':
      return <About />;
    case 'help':
      return (
        <Suspense fallback={null}>
          <Help id={id} />
        </Suspense>
      );
    default:
      if (!bag) return null;
      return <BagSettings key={bag.id} bag={bag} bags={bags} />;
  }
}

/** `page` is the one open alongside, when there is room for both. */
export function SettingsScreen({ settings, bag, page }: { settings: Settings; bag: Bag | null; page?: string }) {
  const courses = useSavedCourses();
  return (
    <Screen title="Settings">
      <Install />
      <Group>
        <LinkRow href={bag ? '#settings/bag' : '#bag'} current={page === 'bag'} icon="bag" colour={COLOURS.bag} label="Player and bag" value={bag?.name ?? 'None yet'} />
      </Group>
      <Group>
        <div className="row stack">
          <Choice label="Distances in" value={settings.units} options={[['metres', 'Metres'], ['yards', 'Yards']]} onChange={(units) => void saveSettings({ units })} />
        </div>
        <div className="row stack">
          <Choice
            label="Screen"
            value={settings.theme}
            options={[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark'], ['outdoor', 'Bright sun']]}
            onChange={(theme) => void saveSettings({ theme })}
          />
        </div>
      </Group>
      <Group>
        <LinkRow href="#settings/caddie" current={page === 'caddie'} icon="shot" colour={COLOURS.caddie} label="Caddie" value={caddieNote(settings)} />
        <LinkRow href="#settings/wind" current={page === 'wind'} icon="wind" colour={COLOURS.wind} label="Wind" value={settings.windGrowsWithHeight ? 'Stronger up high' : 'Steady'} />
        <LinkRow href="#settings/lies" current={page === 'lies'} icon="slope" colour={COLOURS.lies} label="Lies" value={liesNote(settings)} />
        <LinkRow href="#settings/voice" current={page === 'voice'} icon="voice" colour={COLOURS.voice} label="Voice and vibration" value={settings.voice?.on ? 'Voice on' : 'Voice off'} />
        <LinkRow href="#settings/battery" current={page === 'battery'} icon="battery" colour={COLOURS.battery} label="Save battery" value={{ auto: 'Auto', on: 'On', off: 'Off' }[settings.saveBattery ?? 'auto']} />
      </Group>
      <Group>
        <LinkRow href="#settings/courses" current={page === 'courses'} icon="courses" colour={COLOURS.courses} label="Courses on this phone" value={courses ? String(courses.length || 'None') : ''} />
        <LinkRow href="#settings/photos" current={page === 'photos'} icon="layers" colour={COLOURS.photos} label="Aerial photos" value={keyNote(settings)} />
      </Group>
      <Group>
        <LinkRow
          href="#settings/backup" current={page === 'backup'}
          icon="backup"
          colour={COLOURS.backup}
          label="Backup"
          value={settings.lastBackupAt ? new Date(settings.lastBackupAt).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) : 'None yet'}
        />
        <LinkRow href="#settings/help" current={page === 'help'} icon="help" colour={COLOURS.help} label="Help" />
        <LinkRow href="#settings/phone" current={page === 'phone'} icon="phone" colour={COLOURS.phone} label="Phone check" />
        <LinkRow href="#settings/about" current={page === 'about'} icon="info" colour={COLOURS.info} label="About the numbers" />
      </Group>
    </Screen>
  );
}

const WindSettings = ({ settings }: { settings: Settings }) => (
  <SubPage title="Wind">
    <Group note="Forecasts give the wind at 10 metres. Turn this on to weaken it near the ground and strengthen it above. It’s an approximation.">
      <Switch label="Stronger wind up high" value={settings.windGrowsWithHeight} onChange={(windGrowsWithHeight) => void saveSettings({ windGrowsWithHeight })} />
    </Group>
  </SubPage>
);

const About = () => (
  <SubPage title="About the numbers">
    <Group>
      <p className="row prose">
        Every shot is worked out from drag, lift, spin, wind and air density, tuned so each club carries the distance you entered. Launch and spin start
        from published LPGA and PGA Tour averages.
      </p>
      <p className="row prose">
        Anything marked “Estimate” is a guess until you replace it: missing distances, bounce and roll, part swings, scatter, what a poor lie does, and how many strokes it takes from each place.
      </p>
    </Group>
    <Credits />
    <Group>
      <div className="row">
        <span className="row-text">Version</span>
        <span className="row-value">{new Date(__BUILT__).toLocaleString('en-NZ', { dateStyle: 'medium', timeStyle: 'short' })}</span>
      </div>
    </Group>
  </SubPage>
);

function Install() {
  const prompt = useSyncExternalStore(installPrompt.subscribe, installPrompt.get);
  if (isInstalled()) return null;
  return (
    <section className="group install">
      <img src="./icon-192.png" alt="" width="60" height="60" />
      <div>
        <h2>Install on this phone</h2>
        <p>
          {prompt
            ? 'Opens full screen and works with no signal.'
            : isIPhone()
              ? 'In Safari, tap Share (it may be under •••), then Add to Home Screen. Open it from the new icon.'
              : 'Open your browser’s menu and choose Install app, or Add to Home screen.'}
        </p>
      </div>
      {prompt ? (
        <button className="btn" onClick={() => void installPrompt.show()}>
          Install
        </button>
      ) : (
        <a className="btn grey" href="#settings/help/install">
          Show me how
        </a>
      )}
    </section>
  );
}

function BagSettings({ bag, bags }: { bag: Bag; bags: Bag[] }) {
  // What is in the name box while it's being typed in. Otherwise it shows the name as stored.
  const [typed, setTyped] = useState<string | null>(null);
  // The name to go back to if the box is left empty. Deleting letter by letter saves each shorter one.
  const before = useRef(bag.name);
  const [asking, setAsking] = useState(false);
  const add = async () => {
    const b = newBag(`Bag ${bags.length + 1}`);
    await db.bags.put(b);
    await saveSettings({ activeBagId: b.id });
    go('bag/setup');
  };
  return (
    <SubPage title="Player and bag">
      <Group>
        {bags.length > 1 && (
          <label className="row">
            <span className="row-text">In use</span>
            <Select label="In use" value={bag.id} options={bags.map((b) => [b.id, b.name])} onChange={(id) => void saveSettings({ activeBagId: id })} />
          </label>
        )}
        <label className="row">
          <span className="row-text">Name</span>
          <input
            className="text"
            value={typed ?? bag.name}
            maxLength={24}
            autoComplete="off"
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onFocus={() => {
              before.current = bag.name;
            }}
            onChange={(e) => {
              // Saved as it's typed: folding the phone or going back gives no other chance.
              setTyped(e.target.value);
              void saveBag(bag.id, { name: e.target.value.trim() || before.current });
            }}
            onBlur={() => setTyped(null)}
          />
        </label>
        <NumberRow id="hcp" label="Handicap" hint="Used to guess your scatter" unit="" decimals min={0} max={54} value={bag.handicap} onChange={(handicap) => void saveBag(bag.id, { handicap })} />
      </Group>
      <LeftHanded bag={bag} />
      <Group title="When you measured your distances" note="Cold or heavy air shortens every club. These let the app allow for the difference on the day.">
        <Stepper label="Temperature" value={bag.measuredTempC} min={-5} max={40} unit="°C" onChange={(measuredTempC) => void saveBag(bag.id, { measuredTempC })} />
        <Stepper label="Height above sea level" value={bag.measuredAltitudeM} step={50} min={0} max={1500} unit="m" onChange={(measuredAltitudeM) => void saveBag(bag.id, { measuredAltitudeM })} />
      </Group>
      <Group>
        <button className="row action" onClick={() => void add()}>
          Add another bag
        </button>
        {bags.length > 1 && (
          <button className="row action danger" onClick={() => setAsking(true)}>
            Delete {bag.name}
          </button>
        )}
      </Group>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete ${bag.name}?`}
        text="This removes the bag and all its clubs. It can’t be undone."
        action="Delete"
        onAction={() => void deleteBag(bag)}
      />
    </SubPage>
  );
}

function LeftHanded({ bag }: { bag: Bag }) {
  // Before there was a switch, the app told left-handers to put a draw in as a fade.
  const curved = useLiveQuery(() => db.clubs.where('bagId').equals(bag.id).filter((c) => c.shape !== 'straight').count(), [bag.id]);
  return (
    <Group note={bag.leftHanded && curved ? 'A draw now goes left to right. If you swapped draw and fade on your clubs to make up for that, swap them back.' : undefined}>
      <Switch label="I play left-handed" hint="Turns round draws, fades and side slopes" value={!!bag.leftHanded} onChange={(leftHanded) => void saveBag(bag.id, { leftHanded })} />
    </Group>
  );
}

function BackupSettings({ settings }: { settings: Settings }) {
  const [problem, setProblem] = useState('');

  const rounds = useRounds();
  const file = useReady(backupFile, 'backup');
  const allRounds = useReady(roundsFile, 'rounds');
  const run = (save: () => Promise<boolean>) => {
    setProblem('');
    save().catch((e: Error) => setProblem(e.message));
  };

  return (
    <SubPage title="Backup">
      <p className="lead">Everything you put in lives only on this phone. Save a copy somewhere safe.</p>
      {problem && (
        <p className="warn" role="alert">
          {problem}
        </p>
      )}
      <Group note="Loading a backup adds what’s missing and keeps the newer copy of anything you already have. A guess never replaces a distance you’ve confirmed.">
        <div className="row">
          <span className="row-text">Last saved</span>
          <span className="row-value">
            {settings.lastBackupAt ? new Date(settings.lastBackupAt).toLocaleDateString('en-NZ', { dateStyle: 'medium' }) : 'Never'}
          </span>
        </div>
        <button className="row action" onClick={() => run(() => saveBackup(file))}>
          Save a backup
        </button>
        <LoadBackup />
      </Group>
      {!!rounds?.length && (
        <Group note="Your rounds on their own, in a file that loads like a backup. They are in every backup as well.">
          <button className="row action" onClick={() => run(async () => give(await allRounds()))}>
            Save all rounds to a file
          </button>
        </Group>
      )}
      <Aside />
      <KeptHere />
      <Group title="What’s in a backup" note="Downloaded courses aren’t in it, because you can download them again. Nor is your LINZ key.">
        {['Your rounds, with every shot and score', 'Your bags, clubs and settings', 'Your range sessions', 'Scorecards you’ve entered', 'Changes you’ve made to courses', 'Your favourite courses'].map((what) => (
          <div key={what} className="row check">
            <span className="badge ok">
              <Icon name="check" />
            </span>
            <span className="row-text">{what}</span>
          </div>
        ))}
      </Group>
    </SubPage>
  );
}

const CHECKS: [string, () => Promise<Check>][] = [
  ['Location', checkGps],
  ['Screen stays on', checkWakeLock],
  ['Works offline', checkOffline],
  ['Clubs and courses are kept', checkStorage],
];

function PhoneCheck() {
  const [results, setResults] = useState<Record<string, Check>>({});
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setResults({});
    await Promise.all(CHECKS.map(async ([name, check]) => {
      const r = await check().catch((e: Error): Check => ({ ok: false, text: e.message }));
      setResults((old) => ({ ...old, [name]: r }));
    }));
    setBusy(false);
  };
  return (
    <SubPage title="Phone check">
      <p className="lead">Checks the things a round will need. Your position isn’t saved or sent anywhere.</p>
      <Group>
        {CHECKS.map(([name]) => {
          const r = results[name];
          return (
            <div key={name} className="row check">
              <span className={r ? (r.ok ? 'badge ok' : 'badge no') : 'badge'}>{r && <Icon name={r.ok ? 'check' : 'warn'} />}</span>
              <span className="row-text">
                {name}
                <small>{r ? r.text : busy ? 'Checking' : 'Not checked yet'}</small>
              </span>
            </div>
          );
        })}
      </Group>
      <button className="btn" disabled={busy} onClick={() => void run()}>
        {busy ? 'Checking' : 'Check this phone'}
      </button>
      <Credits />
    </SubPage>
  );
}
