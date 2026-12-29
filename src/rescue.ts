/**
 * The last way in, when the app itself won't open. It is written into index.html as it stands (see `vite.config.ts`), so it works
 * when the app's own files don't come, when they stop with an error, and when the database won't open. That is also why it uses
 * nothing of the app's: no imports, no React, no Dexie, and nothing an older browser doesn't know.
 *
 * It never deletes anything. "Start clean" gives the app a new database and leaves the old one where it is.
 */
interface Rescue {
  /** The app is on the screen. Nothing is wrong, or it isn't any more. */
  up(): void;
  isUp(): boolean;
  /** Show the way out now. */
  show(why?: string): void;
  /** Everything the player has put in, read without the app, as a backup file. `name` is another database than the one in use. */
  file(name?: string): Promise<File>;
}
interface Window {
  rescue: Rescue;
}
/** Somebody started clean, and this is what they had. `words` is the browser's small store as it was. */
interface PutAside {
  name: string;
  at: number;
  words: Record<string, string>;
}

(() => {
  const FIRST = 'golf-caddie';
  /** In the small store: which database is in use, and what was put aside. `store/aside.ts` reads them too. */
  const IN_USE = 'golf-caddie-database';
  const ASIDE = 'golf-caddie-aside';
  const TAP = 'golf-caddie-tap-';
  const RANGE_TAP = 'golf-caddie-range-tap-';
  /** The app isn't there after this long. On a weak signal the first visit can take that long too, so the words are calm. */
  const SLOW_MS = 12_000;
  /** After a file of the app's hasn't come, and after an error, which the app often gets over by itself. */
  const MISSING_MS = 2000;
  const WRONG_MS = 5000;
  const QUIET_MS = 8000;

  let isUp = false;
  let panel: HTMLElement | null = null;
  let made: File | null = null;
  let why = '';

  const inUse = (): string => {
    try {
      return localStorage.getItem(IN_USE) || FIRST;
    } catch {
      return FIRST;
    }
  };

  // ---- Everything the player has put in ----

  type Row = Record<string, unknown>;
  const LISTS = ['bags', 'clubs', 'scorecards', 'courseEdits', 'myCourses', 'rounds', 'roundEvents', 'ranges'];
  const answer = <T>(r: IDBRequest<T>): Promise<T> =>
    new Promise((ok, no) => {
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  const inTime = <T>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('The phone’s storage didn’t answer.')), QUIET_MS))]);

  /** One at a time if they won't come together, so that one the phone can't read doesn't cost the others. */
  async function rowsOf(db: IDBDatabase, table: string): Promise<Row[]> {
    if (!db.objectStoreNames.contains(table)) return [];
    const store = () => db.transaction(table).objectStore(table);
    try {
      return await inTime(answer<Row[]>(store().getAll()));
    } catch {
      const out: Row[] = [];
      for (const key of await inTime(answer(store().getAllKeys()))) {
        const row = await inTime(answer<Row | undefined>(store().get(key))).catch(() => undefined);
        if (row) out.push(row);
      }
      return out;
    }
  }
  /** Tapped, and not in the database yet. */
  function tapsOf<T extends { at: number; seq: number }>(start: string): T[] {
    const taps: T[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (key.indexOf(start) !== 0) continue;
      try {
        taps.push(JSON.parse(localStorage.getItem(key)!) as T);
      } catch {
        // Cut short as the phone died.
      }
    }
    return taps.sort((a, b) => a.at - b.at || a.seq - b.seq);
  }
  /** The same as `held.ts` and `asEvent` make of them. */
  function addTaps(rounds: Row[], events: Row[]): void {
    for (const t of tapsOf<{ id: string; roundId: string; at: number; seq: number; body: Row }>(TAP)) {
      const mine = events.filter((e) => e.roundId === t.roundId);
      if (!rounds.some((r) => r.id === t.roundId) || mine.some((e) => e.id === t.id)) continue;
      const n = Math.max(0, ...mine.map((e) => Number(e.n))) + 1;
      events.push({ ...t.body, ...(t.body.kind === 'penalty' && { place: t.body.at }), id: t.id, roundId: t.roundId, n, at: t.at });
    }
  }
  async function file(name = inUse()): Promise<File> {
    let empty = false;
    const db = await inTime(
      new Promise<IDBDatabase>((ok, no) => {
        const ask = indexedDB.open(name);
        // With nothing there yet, looking would make an empty one, and the app would then find it without its tables.
        ask.onupgradeneeded = () => ((empty = true), ask.transaction!.abort());
        ask.onsuccess = () => ok(ask.result);
        ask.onerror = () => no(ask.error);
      }),
    ).catch(() => {
      throw new Error(empty ? 'Nothing has been saved on this phone yet.' : 'The phone can’t open what is saved. Turn it off and on, then try this again.');
    });
    const got: Record<string, Row[]> = {};
    for (const table of LISTS) got[table] = await rowsOf(db, table).catch(() => []);
    const settings = (await rowsOf(db, 'settings').catch(() => []))[0] || {};
    db.close();
    let rangeTaps: Row[] = [];
    if (name === inUse()) {
      try {
        rangeTaps = tapsOf(RANGE_TAP);
        addTaps(got.rounds!, got.roundEvents!);
      } catch {
        // The small store is blocked, so there was nothing in it.
      }
    }
    const all = { app: 'nz-golf-caddie', version: 4, rescued: true, exportedAt: new Date().toISOString(), ...got, rangeTaps, settings: { ...settings, linzKey: null, linzKeyAt: null, linzKeyState: null } };
    return new File([JSON.stringify(all)], `golf-caddie-rescue-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  }

  // ---- What the buttons do ----

  /** Opens it again, and lets in a newer version if there is one: the mended one may be waiting for a tap that this one can't show. */
  async function again(hash?: string): Promise<void> {
    const go = () => {
      if (hash) location.hash = hash;
      location.reload();
    };
    setTimeout(go, 4000);
    try {
      const sw = await navigator.serviceWorker.getRegistration();
      if (sw) {
        await sw.update().catch(() => undefined);
        const next = sw.installing || sw.waiting;
        if (next) {
          if (next.state !== 'installed') await new Promise<void>((ok) => next.addEventListener('statechange', () => ok()));
          next.postMessage({ type: 'SKIP_WAITING' });
          await new Promise((ok) => setTimeout(ok, 700));
        }
      }
    } catch {
      // No signal, or a browser without it.
    }
    go();
  }
  async function save(): Promise<string> {
    const f = made || (made = await file());
    const phone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (phone && navigator.canShare && navigator.canShare({ files: [f] })) {
      try {
        await navigator.share({ files: [f] });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return '';
        return 'The phone wouldn’t share it. Tap again.';
      }
      return 'Saved.';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    return 'It’s in your downloads.';
  }
  function startClean(): string {
    try {
      const words: Record<string, string> = {};
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
      for (const k of keys) if (k !== ASIDE && k !== IN_USE) words[k] = localStorage.getItem(k)!;
      let before: PutAside[] = [];
      try {
        before = JSON.parse(localStorage.getItem(ASIDE) || '[]') as PutAside[];
      } catch {
        // Nothing that could be read.
      }
      const now = Date.now();
      const aside = [...before, { name: inUse(), at: now, words }];
      // Taken out first, or there may be no room for the copy. If even then there isn't, it all goes back.
      for (const k in words) localStorage.removeItem(k);
      try {
        localStorage.setItem(ASIDE, JSON.stringify(aside));
        localStorage.setItem(IN_USE, `${FIRST}-${now}`);
      } catch (e) {
        for (const k in words) localStorage.setItem(k, words[k]!);
        throw e;
      }
    } catch {
      return 'This browser won’t let the app put anything aside. Save a backup file first, then clear the app’s data in the phone’s own settings.';
    }
    void again('settings/backup');
    return 'Starting clean…';
  }

  // ---- The screen ----

  const STYLE = `
    #rescue { position: fixed; inset: 0; z-index: 99; overflow: auto; padding: max(28px, env(safe-area-inset-top)) 20px max(28px, env(safe-area-inset-bottom)); background: #f2f2f7; color: #000; font: 17px/1.4 -apple-system, 'Inter Variable', system-ui, sans-serif; }
    #rescue > div { max-width: 460px; margin: 0 auto; }
    #rescue h1 { margin: 0 0 8px; padding: 0; font-size: 30px; line-height: 1.15; }
    #rescue p { margin: 0 0 14px; }
    #rescue button { display: block; width: 100%; min-height: 56px; margin: 18px 0 6px; padding: 10px 16px; border: 0; border-radius: 14px; background: #14623a; color: #fff; font: inherit; font-weight: 600; }
    #rescue button.second { background: #dcdce3; color: #000; }
    #rescue button:disabled { opacity: 0.6; }
    #rescue small { display: block; color: #55555c; font-size: 15px; }
    #rescue [role='status'] { min-height: 1.4em; font-weight: 600; }
    @media (prefers-color-scheme: dark) {
      #rescue { background: #000; color: #fff; }
      #rescue button.second { background: #333338; color: #fff; }
      #rescue small { color: #b4b4bc; }
    }`;
  function show(reason?: string): void {
    if (reason) why = reason;
    if (panel) return;
    panel = document.createElement('div');
    panel.id = 'rescue';
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-label', 'The app didn’t open');
    const style = document.createElement('style');
    style.textContent = STYLE;
    const inside = document.createElement('div');
    panel.append(style, inside);
    const add = (tag: string, text: string): HTMLElement => {
      const el = document.createElement(tag);
      el.textContent = text;
      inside.append(el);
      return el;
    };
    const title = add('h1', isUp ? 'The app stopped working' : why ? 'The app didn’t open' : 'This is taking a while');
    title.tabIndex = -1;
    add('p', 'Your rounds and clubs are still saved on this phone, and nothing here deletes them. Try these in order.');
    const button = (label: string, hint: string, second: boolean, run: (b: HTMLButtonElement) => string | Promise<string> | void) => {
      const b = add('button', label) as HTMLButtonElement;
      b.type = 'button';
      if (second) b.className = 'second';
      add('small', hint);
      const says = add('div', '');
      says.setAttribute('role', 'status');
      b.onclick = async () => {
        says.textContent = '';
        try {
          says.textContent = (await run(b)) || '';
        } catch (e) {
          says.textContent = (e as Error).message;
        }
      };
    };
    button('Open it again', 'It gets the newest version too, if there’s a signal.', false, (b) => ((b.disabled = true), (b.textContent = 'Opening…'), void again()));
    button('Save a backup file', 'Every round, club and change, in a file the app can load later.', true, save);
    button('Open it at Backup', 'If one round is what stops it, this goes past it.', true, () => void again('settings/backup'));
    let sure = false;
    button('Start clean', 'Opens the app as if it were new. What you have now is put aside on this phone, and you can bring it back under Settings, Backup.', true, (b) => {
      if (sure) return startClean();
      sure = true;
      b.textContent = 'Yes, start clean';
      return 'You’ll see an empty app. Tap once more to do it.';
    });
    const small = add('p', `What went wrong: ${why || 'nothing was said'}`);
    small.style.cssText = 'margin-top:28px;font-size:14px;opacity:.75;overflow-wrap:anywhere';
    document.body.append(panel);
    title.focus();
    // An iPhone opens its share sheet only straight after a tap, so the file is made before it.
    file().then((f) => (made = f), () => undefined);
  }

  window.rescue = {
    up() {
      isUp = true;
      if (panel) panel.remove();
      panel = null;
    },
    isUp: () => isUp,
    show,
    file,
  };
  const wrong = (text: string, ms?: number): void => {
    if (isUp) return;
    why = why || text;
    if (ms) setTimeout(() => isUp || show(), ms);
  };
  addEventListener(
    'error',
    (e) => {
      const from = e.target as HTMLScriptElement | null;
      if (from && from.tagName === 'SCRIPT') wrong(navigator.onLine ? 'A part of the app didn’t come.' : 'There’s no signal, and the app isn’t all on this phone yet.', MISSING_MS);
      else if (e.message) wrong(e.message, WRONG_MS);
    },
    true,
  );
  addEventListener('unhandledrejection', (e) => wrong(String((e.reason as Error | undefined)?.message || e.reason)));
  setTimeout(() => isUp || show(), SLOW_MS);
})();
