/** What a round does about the battery that the player can see: saving it, and finding out what the round used. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import type { Settings } from '../../bag/model.ts';
import { batteryUse } from '../../round/battery.ts';
import { sayMinutes } from '../../round/pace.ts';
import type { RoundState } from '../../round/types.ts';
import { getSettings, saveSettings } from '../../store/db.ts';
import { record } from '../../store/rounds.ts';
import { LOW, usePhoneBattery, useSaving } from '../battery.ts';
import { Choice, NumberInput } from '../controls.tsx';
import { Group } from '../layout.tsx';

/** Often enough to see a rate, and at most twenty times a round. */
const EVERY = 5;
/** Long enough to have got to the car. After that, a level says nothing about the round. */
const LATE_MS = 45 * 60_000;

/** Keeps the battery's level with the round, where the phone gives it. `exact` for the last one. */
export function useBatteryLog({ round, finished, battery }: RoundState, exact = false): void {
  const b = usePhoneBattery();
  const last = useRef(battery?.at(-1));
  if (battery?.length && battery.at(-1)!.at >= (last.current?.at ?? 0)) last.current = battery.at(-1);
  useEffect(() => {
    if (!b || round.practice || finished) return;
    const was = last.current;
    // One that has been on charge all along has nothing to tell.
    if (was ? was.charging === b.charging && Math.abs(was.percent - b.percent) < (exact ? 1 : EVERY) : b.charging) return;
    last.current = { at: Date.now(), by: 'phone', ...b };
    // It isn't worth a word to the player if it can't be kept.
    void record(round.id, { kind: 'battery', by: 'phone', ...b }).catch(() => undefined);
  }, [b?.percent, b?.charging, round.id, finished]);
}

/** "Used 38% in 4 h 10 min." Null when there is nothing measured to say. */
export function sayBattery({ battery }: Pick<RoundState, 'battery'>): string | null {
  const use = batteryUse(battery);
  if (!use || use.ms < 60_000) return null;
  return `Used ${use.used}% in ${sayMinutes(use.ms / 60_000)}${use.chargedMs >= 5 * 60_000 ? `, leaving out ${sayMinutes(use.chargedMs / 60_000)} when it was charged` : ''}.`;
}

export function SaveBattery({ settings }: { settings: Settings }) {
  const b = usePhoneBattery();
  const saving = useSaving(settings);
  const how = settings.saveBattery ?? 'auto';
  const note = `The GPS rests now and then while you walk between shots, the map dims until you touch the screen, and the numbers change less often on the way. Near your ball, a green or a tee it all works as usual. ${
    b === null ? `This browser doesn’t say how full the battery is, so Auto can’t tell when to start. Choose On to save it.` : `Auto starts it when the battery is down to ${LOW}%.`
  }`;
  return (
    <Group note={note}>
      <div className="row stack">
        <Choice label="Save battery" value={how} options={[['auto', 'Auto'], ['on', 'On'], ['off', 'Off']]} onChange={(saveBattery) => void saveSettings({ saveBattery })} />
      </div>
      {how === 'auto' && saving && <p className="row prose">It’s on now, because the battery is low.</p>}
    </Group>
  );
}

/** In the round, under •••. */
export function BatterySheet({ state }: { state: RoundState }) {
  const settings = useLiveQuery(getSettings, []);
  return (
    <>
      {settings && <SaveBattery settings={settings} />}
      {!state.round.practice && <Used state={state} />}
    </>
  );
}

/** After the round, or as it ends. Nothing if no level was kept on the way. */
export function BatteryUsed({ state }: { state: RoundState }) {
  useBatteryLog(state, true);
  return state.round.practice || !state.battery?.length ? null : <Used state={state} ending />;
}

function Used({ state, ending = false }: { state: RoundState; ending?: boolean }) {
  const { round, finished, battery = [] } = state;
  const b = usePhoneBattery();
  const [typed, setTyped] = useState<number | null>(null);
  const said = sayBattery(state);
  const last = battery.at(-1);
  // One that is always on charge is a computer, or a browser that won't say.
  const tells = !!b && (!b.charging || battery.some((l) => l.by === 'phone'));
  const asks = !tells && (!finished || (round.finishedAt !== null && Date.now() - round.finishedAt < LATE_MS));
  if (ending && !said && !asks) return null;
  return (
    <Group title="Battery this round" note={!asks || said ? undefined : last ? 'Type it in again at the end, and the round says what it used.' : 'Type it in at the start and again at the end, and the round says what it used.'}>
      {(said || last || tells) && (
        <div className="row prose" role="status">
          {said ?? (last ? `${last.percent}% at ${new Date(last.at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })}.` : `${b!.percent}% now.`)}
        </div>
      )}
      {asks && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === null) return;
            void record(round.id, { kind: 'battery', percent: Math.round(typed), by: 'player' });
            setTyped(null);
          }}
        >
          <label className="row-text" htmlFor="battery-now">
            Battery now
            <small>It’s at the top of your phone’s screen</small>
          </label>
          <NumberInput id="battery-now" label="Battery now" min={1} max={100} value={typed} onChange={setTyped} />
          <span className="unit">%</span>
          <button className="btn small" disabled={typed === null}>
            Save
          </button>
        </form>
      )}
    </Group>
  );
}
