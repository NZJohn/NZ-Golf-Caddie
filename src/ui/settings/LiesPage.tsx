import type { Settings } from '../../bag/model.ts';
import { effectOf, LIE_EFFECTS, LIE_NAMES, type LieEffect } from '../../caddie/lies.ts';
import type { Lie } from '../../round/types.ts';
import { saveSettings } from '../../store/db.ts';
import { announce } from '../announce.tsx';
import { Estimate, Stepper } from '../controls.tsx';
import { Group } from '../layout.tsx';
import { SubPage } from './SubPage.tsx';

/** A tee and a fairway are what the distances in the bag are for, so there is nothing to change. */
const POOR: Lie[] = ['lightRough', 'heavyRough', 'fairwayBunker', 'greensideBunker', 'bare', 'trees'];
const per = (n: number) => Math.round(n * 100);

export function LiesPage({ settings }: { settings: Settings }) {
  const mine = settings.lies ?? {};
  const set = (lie: Lie, change: Partial<LieEffect>) => void saveSettings({ lies: { ...mine, [lie]: { ...effectOf(lie, mine), ...change } } });
  return (
    <SubPage title="Lies">
      <p className="lead">What each lie does to a shot, next to the same swing off the fairway. These are estimates, so change them as you learn your own.</p>
      {POOR.map((lie) => {
        const e = effectOf(lie, mine);
        return (
          <Group
            key={lie}
            title={
              <>
                {LIE_NAMES[lie]} {!mine[lie] && <Estimate />}
              </>
            }
          >
            <Stepper label={`Distance, ${LIE_NAMES[lie].toLowerCase()}`} value={per(e.carry)} step={5} min={30} max={110} unit="%" onChange={(n) => set(lie, { carry: n / 100 })} />
            <Stepper label={`Backspin, ${LIE_NAMES[lie].toLowerCase()}`} value={per(e.spin)} step={10} min={20} max={130} unit="%" onChange={(n) => set(lie, { spin: n / 100 })} />
            <Stepper label={`Scatter, ${LIE_NAMES[lie].toLowerCase()}`} value={per(e.spread)} step={10} min={50} max={300} unit="%" onChange={(n) => set(lie, { spread: n / 100 })} />
          </Group>
        );
      })}
      {POOR.some((l) => mine[l]) && (
        <Group>
          <button
            className="row action"
            onClick={() => {
              void saveSettings({ lies: {} });
              announce('Our estimates are back');
            }}
          >
            Put our estimates back
          </button>
        </Group>
      )}
    </SubPage>
  );
}
export const liesNote = (s: Settings): string => (POOR.some((l) => s.lies?.[l] && JSON.stringify(s.lies[l]) !== JSON.stringify(LIE_EFFECTS[l])) ? 'Yours' : 'Estimates');
