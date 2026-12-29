import { lazy, Suspense, useMemo, useState } from 'react';
import { useCompetition } from '../../store/competition.ts';
import type { RoundFacts } from '../../stats/types.ts';
import { LockedScreen } from '../play/Competition.tsx';
import type { PlayProps } from '../play/props.ts';
import { AT_FIRST, pick, type Filter } from './filter.ts';
import { GameScreen } from './GameScreen.tsx';
import type { StatsProps } from './props.ts';

const TrendsScreen = lazy(() => import('./TrendsScreen.tsx'));
const RecordsScreen = lazy(() => import('./RecordsScreen.tsx'));
const LostScreen = lazy(() => import('./LostScreen.tsx'));
const CaddieCheckScreen = lazy(() => import('./CaddieCheckScreen.tsx'));

const PAGES = { trends: TrendsScreen, records: RecordsScreen, lost: LostScreen, caddie: CaddieCheckScreen };

/** Until p5-facts brings the real one. */
const useFacts = (): { rounds: RoundFacts[]; working: number } | null => NONE;
const NONE = { rounds: [], working: 0 };

/** Kept while the app is open, so looking at a round and coming back doesn't lose it. */
let last: Filter = AT_FIRST;

/**
 * Everything under #play/stats, called "Your game". `play/stats` is the first page, `play/stats/trends/<number>` one number over time and
 * the rounds behind it, `play/stats/records/<course>` the records, `play/stats/lost` where shots are lost and `play/stats/caddie` the caddie's club against their own.
 */
export default function StatsArea({ page, sub, ...area }: PlayProps & { page: string | undefined; sub: string | undefined }) {
  const strict = useCompetition();
  return strict ? <LockedScreen title="Your game" what="Your game" /> : <Open {...area} page={page} sub={sub} />;
}
function Open({ page, sub, ...area }: PlayProps & { page: string | undefined; sub: string | undefined }) {
  const facts = useFacts();
  const [filter, set] = useState(last);
  const all = useMemo(() => [...(facts?.rounds ?? [])].sort((a, b) => b.startedAt - a.startedAt), [facts?.rounds]);
  const rounds = useMemo(() => pick(all, filter, Date.now()), [all, filter]);
  if (!facts) return null;
  const props: StatsProps = { ...area, all, rounds, working: facts.working, filter, setFilter: (change) => set((f) => (last = { ...f, ...change })), sub };
  const Page = page && page in PAGES ? PAGES[page as keyof typeof PAGES] : null;
  return <Suspense fallback={null}>{Page ? <Page {...props} /> : <GameScreen {...props} />}</Suspense>;
}
