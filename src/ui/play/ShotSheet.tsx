/** Everything about the shot that can be changed, and how the answer was worked out. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { usesPartSwings } from '../../bag/model.ts';
import type { SwingSize } from '../../caddie/calibrate.ts';
import { hazardsAhead } from '../../caddie/hazards.ts';
import { LIE_NAMES } from '../../caddie/lies.ts';
import { lineOf, type ShotAdvice, type ShotSetup } from '../../caddie/shot.ts';
import { relativeWind, windWords } from '../../caddie/wind.ts';
import { hazardWords, OWN_SCATTER, scatterNote, signed, SWING_WORDS, wholeParts } from '../../caddie/words.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { LIES, type Wind } from '../../round/types.ts';
import { compassPoint, sayAge } from '../../round/weather.ts';
import { saveSettings } from '../../store/db.ts';
import { Choice, NumberInput, Stepper } from '../controls.tsx';
import { Fact, Group } from '../layout.tsx';
import { WindDial } from '../WindDial.tsx';
import type { AdviceProps } from './Advice.tsx';

type Props = AdviceProps & {
  advice: ShotAdvice | null;
  /** What the advice was worked out from. */
  asked: ShotSetup;
  windNow: Wind | null;
};

export function ShotSheet(p: Props) {
  const { competition, lie, onLie, settings } = p;
  return (
    <>
      {!competition && (
        <section className="section">
          <h2>Your ball is on</h2>
          <div className="picks">
            {LIES.map((l) => (
              <button key={l} aria-pressed={l === lie} onClick={() => onLie(l)}>
                {LIE_NAMES[l]}
              </button>
            ))}
          </div>
        </section>
      )}
      {p.onLaser && <Laser {...p} />}
      {!competition && <SetWind {...p} />}
      {p.onClub && <Clubs {...p} />}
      <Hazards {...p} />
      {!competition && p.advice?.kind === 'advice' && <Working {...p} advice={p.advice} />}
      {!competition && (
        <Group title="The ground" note="How much further a ball runs on firm ground is an estimate. This stays until you change it.">
          <div className="row stack">
            <Choice hideLabel label="The ground" value={settings.firmness ?? 'normal'} options={[['soft', 'Soft'], ['normal', 'Normal'], ['firm', 'Firm']]} onChange={(firmness) => void saveSettings({ firmness })} />
          </div>
        </Group>
      )}
      {!competition && (
        <p className="note">
          What a lie does to a shot is an estimate. <a href="#settings/lies">Change the estimates</a>
        </p>
      )}
    </>
  );
}

function Laser({ laserM, onLaser, units: u, from, target }: Props) {
  const mapped = distanceM(from, target);
  const out = laserM ? Math.abs(laserM - mapped) : 0;
  return (
    <Group
      title="Laser distance"
      note={
        out > 30
          ? `That is ${u.say(out)} away from what the map says. Check that the flag and your ball are in the right place on the map.`
          : 'Type the straight distance, not the one your laser adjusts for the slope. It is used for this shot only.'
      }
    >
      <label className="row">
        <span className="row-text">To the target</span>
        <NumberInput label="Laser distance" value={laserM ? u.show(laserM) : null} placeholder={String(u.show(mapped))} min={1} max={u.show(500)} onChange={(v) => onLaser!(v === null ? null : u.metres(v))} />
        <span className="unit">{u.short}</span>
      </label>
      {!!laserM && (
        <button className="row action" onClick={() => onLaser!(null)}>
          Use the map’s {u.say(mapped)}
        </button>
      )}
    </Group>
  );
}

/** Each step of a held button would otherwise be saved as its own change. */
const SETTLE_MS = 600;
function SetWind({ wind, onWind, windNow, weather, weatherAgeMs, from, target }: Props) {
  const line = lineOf(from, target);
  const show = (w: Wind | null) => ({ kmh: Math.round(w?.kmh ?? 0), from: w ? Math.round(relativeWind(w.fromDeg, line)) % 360 : 0 });
  const [typed, setTyped] = useState<{ kmh: number; from: number } | null>(null);
  const now = typed ?? show(windNow);
  const save = () => {
    if (!latest.current) return;
    onWind({ kmh: latest.current.kmh, fromDeg: Math.round(latest.current.from + line) % 360, source: 'player' });
    latest.current = null;
  };
  const latest = useRef(typed);
  const saving = useRef(save);
  saving.current = save;
  const set = (change: Partial<typeof now>) => {
    latest.current = { ...now, ...change };
    setTyped(latest.current);
  };
  useEffect(() => {
    if (!typed) return;
    const t = window.setTimeout(() => saving.current(), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [typed]);
  useEffect(() => {
    const now = () => saving.current();
    document.addEventListener('visibilitychange', now);
    return () => {
      document.removeEventListener('visibilitychange', now);
      now();
    };
  }, []);
  const mine = !!wind || !!typed;
  const forecast = weather && `${Math.round(weather.windKmh)}\u00a0km/h from the ${compassPoint(weather.windFromDeg)}`;
  const note = mine
    ? 'You set this. It’s used until you go back to the forecast.'
    : weather
      ? `Forecast for the course, ${sayAge(weatherAgeMs ?? 0)}: ${forecast}${weather.gustKmh ? `, gusts to ${Math.round(weather.gustKmh)}` : ''}. Trees and hills shelter a hole, so change it if it feels different.`
      : 'There’s no forecast on this phone. Set it by feel, or leave it at 0.';
  return (
    <Group title="Wind" note={note}>
      <Stepper label="Wind" value={now.kmh} step={5} min={0} max={90} unit="km/h" onChange={(kmh) => set({ kmh })} />
      <div className="row wind">
        <WindDial speed={now.kmh} from={now.from} onChange={(deg) => set({ from: deg, kmh: now.kmh || 10 })} />
        <p>
          {now.kmh > 0 && <b>{capital(windWords(now.kmh, now.from))}</b>}
          <span>Tap the ring where the wind comes from. The flag is your target.</span>
        </p>
      </div>
      {mine && (
        <button
          className="row action"
          onClick={() => {
            latest.current = null;
            setTyped(null);
            onWind(null);
          }}
        >
          {forecast ? `Use the forecast, ${forecast}` : 'Leave the wind out'}
        </button>
      )}
    </Group>
  );
}
const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

function Clubs({ clubs, club, onClub, advice, competition }: Props) {
  const best = advice?.kind === 'advice' ? advice.answer.best : null;
  const mine = clubs.find((c) => c.id === club?.id);
  const usable = clubs.filter((c) => c.enabled);
  if (!usable.length) return null;
  const sizes: SwingSize[] = mine && usesPartSwings(mine) ? ['full', 'threeQuarter', 'half'] : [];
  return (
    <section className="section">
      <h2>{competition ? 'The club you’re hitting' : 'Hitting something else?'}</h2>
      <div className="picks">
        {usable.map((c) => {
          const on = club ? c.id === club.id : !competition && c.id === best?.clubId;
          return (
            <button key={c.id} aria-pressed={on} onClick={() => onClub!(club?.id === c.id || (!club && on) ? null : { id: c.id, size: 'full' })}>
              {c.name}
            </button>
          );
        })}
      </div>
      {sizes.length > 0 && <Choice label="Swing" value={club!.size} options={sizes.map((s) => [s, SWING_WORDS[s].replace(' swing', '')] as const)} onChange={(size) => onClub!({ id: mine!.id, size })} />}
      <p className="note">{competition ? 'Kept with the shot when you mark it, to look back on after the round.' : 'Kept with the shot when you mark it.'}</p>
    </section>
  );
}

function Hazards({ course, from, target, units }: Props) {
  const near = (p: LngLat) => p.map((n) => n.toFixed(5)).join();
  const words = useMemo(() => hazardWords(hazardsAhead(course, from, target), units), [course, near(from), near(target), units]);
  return (
    <Group title="Bunkers and water ahead" note={`${words.rows.length ? 'To reach it, then to carry it, in a straight line from you. ' : ''}${words.none ?? ''}` || undefined}>
      {words.rows.map(([label, distance], i) => (
        <Fact key={i} label={label} value={distance} />
      ))}
      {!words.rows.length && <p className="row prose">None on the map near this line. That doesn’t mean there are none.</p>}
    </Group>
  );
}

function Working({ advice, asked, units: u }: Props & { advice: Extract<ShotAdvice, { kind: 'advice' }> }) {
  const { best, playsLike, spread, verdict } = advice.answer;
  const parts = verdict === 'ok' && playsLike && wholeParts(advice.distanceM, playsLike, u);
  return (
    <>
      <Group title="Plays like" note={parts ? 'The same shot off a good lie on level ground, with no wind. It is to where the ball stops, run and all.' : verdict === 'ok' ? 'No single swing would get this far, so there is no “plays like” number.' : 'It’s out of reach, so there is no “plays like” number.'}>
        <Fact label={asked.laserM === null ? 'Distance' : 'Laser distance'} value={u.say(advice.distanceM)} />
        {parts && (
          <>
            {asked.lie !== 'tee' && asked.lie !== 'fairway' && <Fact label={LIE_NAMES[asked.lie]} estimate value={signed(parts.lie)} />}
            <Fact label={advice.climbM === null ? 'Hills' : advice.climbM < -0.5 ? `Downhill ${u.say(-advice.climbM)}` : advice.climbM > 0.5 ? `Uphill ${u.say(advice.climbM)}` : 'Level'} value={advice.climbM === null ? 'Not known' : signed(parts.height)} />
            <Fact label="Wind" value={asked.wind ? signed(parts.wind) : 'Not known'} />
            <Fact label="Air temperature and altitude" value={signed(parts.air)} />
            <Fact strong label="Plays like" value={`${parts.total}\u00a0${u.short}`} />
          </>
        )}
      </Group>
      <Group title={best.size === 'full' ? best.name : `${best.name}, ${SWING_WORDS[best.size].toLowerCase()}`} note={`${scatterNote(spread.shots)} The lie is allowed for. Bounce and roll are estimates.`}>
        <Fact label="Lands" value={u.say(best.carry)} />
        <Fact label="Stops" estimate value={u.say(best.finish)} />
        <Fact label="Highest point" value={u.say(best.apex)} />
        <Fact label="Comes down at" value={`${Math.round(best.landingDeg)}°`} />
        <Fact label="Scatter, long or short" estimate={(spread.shots ?? 0) < OWN_SCATTER} value={`±${u.say(spread.depth)}`} />
        <Fact label="Scatter, sideways" estimate={(spread.shots ?? 0) < OWN_SCATTER} value={`±${u.say(spread.side)}`} />
      </Group>
    </>
  );
}
