/** The map was updated under something the player had changed. One plain question for each. */
import { useEffect } from 'react';
import { orphanChoices, type Choice } from '../../../course/update.ts';
import type { LngLat } from '../../../geo/geo.ts';
import { Panel, Up, type Acts } from './Panels.tsx';

export function Questions({ acts, lookAt, onUp }: { acts: Acts; lookAt: (p: LngLat) => void; onUp: () => void }) {
  const asks = orphanChoices(acts.course);
  const q = asks[0];
  const at = q?.at;
  useEffect(() => {
    if (at) lookAt(at);
    if (!q) onUp();
  }, [q?.id]);
  if (!q) return null;
  const answer = (c: Choice, label: string) => void acts.commit({ changes: c.save, drops: c.drop }, label, { again: true });
  return (
    <Panel
      title="The map has changed"
      left={<Up to="all holes" onClick={onUp} />}
      foot={
        <>
          {q.both && (
            <button className="btn grey" onClick={() => answer(q.both!, 'Kept both')}>
              {q.both.label}
            </button>
          )}
          <div className="ed-pair">
            <button className="btn grey" onClick={() => answer(q.map, 'Went with the map')}>
              {q.map.label}
            </button>
            {q.mine && (
              <button className="btn" onClick={() => answer(q.mine!, 'Kept yours')}>
                {q.mine.label}
              </button>
            )}
          </div>
        </>
      }
    >
      <p className="ed-hint">{q.text}</p>
      {asks.length > 1 && <p className="ed-where">{asks.length - 1} more to look at after this.</p>}
    </Panel>
  );
}
