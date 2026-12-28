import { lazy, Suspense } from 'react';
import { HomeScreen } from './HomeScreen.tsx';
import { NewRound } from './NewRound.tsx';
import type { PlayProps } from './props.ts';

const RoundScreen = lazy(() => import('./RoundScreen.tsx'));
const CardScreen = lazy(() => import('./CardScreen.tsx'));
const SummaryScreen = lazy(() => import('./SummaryScreen.tsx'));

/**
 * Everything under #play. `play` is the list, `play/new/<course>` sets one up, `play/practice/<course>` a practice one, `play/<round>` is the hole being played,
 * `play/<round>/card/<hole>` its scorecard and `play/<round>/summary` the end of it.
 */
export function PlayArea({ route: [, id, screen, sub], ...area }: PlayProps & { route: string[] }) {
  if (!id) return <HomeScreen {...area} />;
  if (id === 'new' || id === 'practice') return <NewRound {...area} courseId={screen} practice={id === 'practice'} />;
  const props = { ...area, roundId: id, sub };
  return (
    <Suspense fallback={null}>
      {screen === 'card' ? <CardScreen {...props} /> : screen === 'summary' ? <SummaryScreen {...props} /> : <RoundScreen {...props} />}
    </Suspense>
  );
}
