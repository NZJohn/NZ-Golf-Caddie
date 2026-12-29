import { lazy, Suspense } from 'react';
import { HomeScreen } from './HomeScreen.tsx';
import { NewRound } from './NewRound.tsx';
import type { PlayProps } from './props.ts';

/** Asked for as soon as it is known that there is a round to open. */
export const fetchRound = () => import('./RoundScreen.tsx');
const RoundScreen = lazy(fetchRound);
const CardScreen = lazy(() => import('./CardScreen.tsx'));
const SummaryScreen = lazy(() => import('./SummaryScreen.tsx'));
const StatsArea = lazy(() => import('../stats/StatsArea.tsx'));

/**
 * Everything under #play. `play` is the list, `play/new/<course>` sets one up, `play/practice/<course>` a practice one, `play/<round>` is the hole being played,
 * `play/<round>/card/<hole>` its scorecard and `play/<round>/summary` the end of it. `play/stats` is "Your game", in ../stats.
 */
export function PlayArea({ route: [, id, screen, sub], ...area }: PlayProps & { route: string[] }) {
  if (!id) return <HomeScreen {...area} />;
  if (id === 'new' || id === 'practice') return <NewRound {...area} courseId={screen} practice={id === 'practice'} />;
  if (id === 'stats') {
    return (
      <Suspense fallback={null}>
        <StatsArea {...area} page={screen} sub={sub} />
      </Suspense>
    );
  }
  const props = { ...area, roundId: id, sub };
  return (
    <Suspense fallback={null}>
      {screen === 'card' ? <CardScreen {...props} /> : screen === 'summary' ? <SummaryScreen {...props} /> : <RoundScreen {...props} />}
    </Suspense>
  );
}
