import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import type { Club } from '../bag/model.ts';
import { putAside } from '../store/aside.ts';
import { useCompetition, useCompetitionKnown } from '../store/competition.ts';
import { bagClubs, db, getSettings, unfinished } from '../store/db.ts';
import { loadTerrain } from '../store/courses.ts';
import { useRangeWaiting } from '../store/heldRange.ts';
import { askQuietly } from '../store/keep.ts';
import { useLearned, useWithScatter } from '../store/learned.ts';
import { saveHeldRange } from '../store/ranges.ts';
import { saveHeld, useWaiting } from '../store/rounds.ts';
import { activeBag, BagScreen, ChartsScreen } from './BagScreen.tsx';
import { AddClub, ClubEditor } from './ClubEditor.tsx';
import { Icon } from './controls.tsx';
import { CoursesArea, coversTabs, keepsPlace } from './courses/CoursesArea.tsx';
import { Announcer } from './announce.tsx';
import { LockedScreen } from './play/Competition.tsx';
import { fetchRound, PlayArea } from './play/PlayArea.tsx';
import { Panes, useWide } from './layout.tsx';
import { isIPhone, isInstalled } from './phone.ts';
import { QuickSetup } from './QuickSetup.tsx';
import { swap, useRoute } from './route.ts';
import { SettingsPage, SettingsScreen } from './SettingsScreen.tsx';
import { ShotScreen } from './ShotScreen.tsx';
import { Toaster } from './toast.tsx';
import { UNITS } from './units.ts';
import { begin, useProgress } from './welcome/progress.ts';
import { letBuzz } from './voice.ts';

const RangeArea = lazy(() => import('./range/RangeArea.tsx'));
// Only ever asked for by someone new.
const Welcome = lazy(() => import('./welcome/Welcome.tsx'));
const WelcomeArea = lazy(() => import('./welcome/WelcomeArea.tsx'));

const NO_CLUBS: Club[] = [];
const TABS = [
  ['play', 'Play', 'play'],
  ['shot', 'Shot', 'shot'],
  ['courses', 'Courses', 'courses'],
  ['bag', 'My bag', 'bag'],
  ['settings', 'Settings', 'settings'],
] as const;

/** A round nobody has touched for this long was most likely forgotten, so the app opens on the list with it at the top. */
const FORGOTTEN_MS = 12 * 3_600_000;

/** Opens on the round being played, with no taps, unless the address already leads somewhere. */
async function openOnRound(): Promise<void> {
  if (!/^#?\/?(play\/?)?$/.test(location.hash)) return;
  const going = (await unfinished()).sort((a, b) => b.startedAt - a.startedAt).find((r) => !r.practice);
  if (!going) return;
  const now = Date.now() - going.updatedAt < FORGOTTEN_MS;
  // The club waits for the heights, so they are unpacked while the screen is being put together. If either fails, the screen asks again.
  if (now) for (const early of [fetchRound(), loadTerrain(going.courseId)]) early.catch(() => undefined);
  swap(now ? `play/${going.id}` : 'play');
}

export function App() {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    // First whatever was tapped as the app was last closed. Whatever happens here, the app has to open.
    void saveHeld()
      .catch(() => undefined)
      .then(saveHeldRange)
      .catch(() => undefined)
      .then(openOnRound)
      .catch(() => undefined)
      .finally(() => setOpened(true));
  }, []);
  const data = useLiveQuery(async () => {
    const settings = await getSettings();
    const bag = await activeBag(settings.activeBagId);
    return {
      settings,
      bag,
      bags: await db.bags.toArray(),
      clubs: bag ? await bagClubs(bag.id) : [],
      empty: !bag && !(await db.rounds.count()) && !(await db.downloads.count()) && !(await db.myCourses.count()),
    };
  }, []);
  const progress = useProgress();
  const route = useRoute();
  const [tab = 'shot', sub, id] = route;
  const wide = useWide();
  const competition = useCompetition();
  const known = useCompetitionKnown();
  const arrived = useRef(false);
  const clubsNow = data?.clubs ?? NO_CLUBS;
  const learned = useLearned(data?.bag, clubsNow, data?.settings, { quiet: !opened || (tab === 'play' && !!sub), at: `${tab}/${sub ?? ''}` });
  /** For everything that recommends. Never for a screen that saves clubs. */
  const played = useWithScatter(clubsNow, learned);

  const shakes = data?.settings.buzz !== false;
  useEffect(() => letBuzz(shakes), [shakes]);
  const theme = data?.settings.theme;
  useEffect(() => {
    if (!theme) return;
    document.documentElement.dataset.theme = theme;
    // The phone's status bar takes its colour from here.
    const page = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m, i) => {
      m.content = theme === 'auto' ? ['#f2f2f7', '#000000'][i]! : page;
    });
  }, [theme]);
  useEffect(() => {
    if (!keepsPlace(route)) {
      // Braces matter: newer browsers return a promise from scrollTo, which React would take for a clean-up function.
      void window.scrollTo(0, 0);
      document.querySelectorAll('.panes > div')[1]?.scrollTo(0, 0);
    }
  }, [tab, sub, id, !data]);
  useEffect(() => {
    // What was tapped has gone from the screen, so a screen reader starts again from the new title. The same when a sheet with an address of its own shuts.
    if (arrived.current && document.activeElement === document.body) [...document.querySelectorAll('h1')].pop()?.focus({ preventScroll: true });
    arrived.current = !!data;
  }, [tab, sub, id, route.length, !data]);

  const ready = !!data && known && opened;
  useEffect(() => {
    if (!ready) return;
    window.rescue.up();
    if (isInstalled()) askQuietly();
  }, [ready]);
  if (!ready) return null;
  const { settings, bag, bags, clubs } = data;
  const units = UNITS[settings.units];

  let screen;
  let full = false; // a screen with its own Cancel or Done, so no tabs
  if (tab === 'courses') {
    // Courses can be looked at before there is a bag.
    screen = <CoursesArea route={route} settings={settings} units={units} wide={wide} />;
    full = coversTabs(route);
  } else if (tab === 'play') {
    screen = <PlayArea route={route} settings={settings} units={units} wide={wide} bag={bag ?? null} clubs={played} />;
    full = !!sub;
  } else if (tab === 'welcome') {
    screen = (
      <Suspense fallback={null}>
        <WelcomeArea page={sub} id={id} bag={bag ?? null} clubs={clubs} />
      </Suspense>
    );
    full = true;
  } else if (tab === 'settings') {
    const usual = bag ? 'bag' : 'help';
    const root = <SettingsScreen settings={settings} bag={bag ?? null} page={wide ? (sub ?? usual) : undefined} />;
    const page = (name: string) => <SettingsPage key={name} page={name} id={id} settings={settings} bag={bag ?? null} bags={bags} units={units} />;
    const right = sub ?? (wide ? usual : null);
    screen = <Panes wide={wide} left={wide || !sub ? root : null} right={right && page(right)} />;
  } else if (!bag) {
    // Someone who had to start clean has used the app before.
    screen = data.empty && !progress && !putAside().length ? <First /> : <QuickSetup first units={units} />;
    full = true;
  } else if (tab === 'bag' && sub === 'range') {
    screen = competition ? (
      <LockedScreen title="Range" what="The range" />
    ) : (
      <Suspense fallback={null}>
        <RangeArea id={id} bag={bag} bags={bags} units={units} />
      </Suspense>
    );
    full = !!id && !competition;
  } else if (tab === 'bag') {
    const club = sub === 'club' ? clubs.find((c) => c.id === id) : undefined;
    const list = <BagScreen bag={bag} bags={bags} clubs={clubs} units={units} wide={wide} current={club?.id} learned={learned} />;
    const open = club ? (
      <ClubEditor key={club.id} club={club} clubs={clubs} bag={bag} units={units} learned={learned} />
    ) : sub === 'new' ? (
      <AddClub bag={bag} clubs={clubs} />
    ) : null;
    if (sub === 'setup' && clubs.length === 0) {
      screen = <QuickSetup bag={bag} units={units} />;
      full = true;
    } else {
      full = !!open && !wide;
      const right = open ?? (wide ? <ChartsScreen bag={bag} clubs={played} units={units} /> : null);
      screen = <Panes wide={wide} left={wide || !open ? list : null} right={right} />;
    }
  } else if (competition) screen = <LockedScreen title="Shot" what="The shot calculator" />;
  else screen = <ShotScreen bag={bag} clubs={played} settings={settings} units={units} wide={wide} />;

  return (
    <>
      <Update />
      <Waiting />
      {screen}
      <Toaster />
      <Announcer />
      {!full && (
        <nav className="tabs" aria-label="Main">
          {TABS.map(([path, text, icon]) => (
            <a
              key={path}
              href={`#${path}`}
              aria-current={(['play', 'courses', 'bag', 'settings'].includes(tab) ? tab : 'shot') === path ? 'page' : undefined}
              // A second tap on the tab goes to the top, as on any iPhone app.
              onClick={() => location.hash === `#${path}` && (document.querySelector('.panes > div') ?? window).scrollTo(0, 0)}
            >
              <Icon name={icon} />
              {text}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}

/** The first screen for someone new. An iPhone keeps an app on the Home Screen apart from Safari, so there they have only just read all this. */
function First() {
  const read = isIPhone() && isInstalled();
  useEffect(() => {
    if (read) begin();
  }, []);
  return read ? null : (
    <Suspense fallback={null}>
      <Welcome />
    </Suspense>
  );
}

/** The database has no room for what was just tapped. It is safe for now, and goes in as soon as there is some. */
function Waiting() {
  const waiting = useWaiting() + useRangeWaiting() > 0;
  useEffect(() => {
    if (!waiting) return;
    const again = window.setInterval(() => void saveHeld().finally(saveHeldRange), 15_000);
    return () => window.clearInterval(again);
  }, [waiting]);
  if (!waiting) return null;
  return (
    <div className="update" role="status">
      <span>This phone looks full. What you tapped is safe so far, but it needs some space soon.</span>
      <a className="btn small" href="#settings/courses">
        Free some
      </a>
    </div>
  );
}

/** A new version waits until the player says so. */
function Update() {
  const { needRefresh, updateServiceWorker } = useRegisterSW({
    // An installed app can stay open for days, so look for a new version whenever it comes back into view.
    onRegisteredSW: (_url, sw) =>
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void sw?.update().catch(() => undefined); // no signal is fine
      }),
  });
  if (!needRefresh[0]) return null;
  return (
    <div className="update" role="status">
      <span>A new version is ready.</span>
      <button
        className="btn small"
        onClick={() => {
          void updateServiceWorker(true);
          // On a very first visit nothing else reloads the page.
          window.setTimeout(() => location.reload(), 1500);
        }}
      >
        Update
      </button>
    </div>
  );
}
