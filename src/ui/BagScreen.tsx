import { useState } from 'react';
import { MAX_CLUBS, shortName, type Bag, type Club } from '../bag/model.ts';
import type { ClubFlight } from '../caddie/calibrate.ts';
import { spreadOf } from '../caddie/spread.ts';
import { OWN_SCATTER } from '../caddie/words.ts';
import type { Learned } from '../stats/learn.ts';
import { db, saveClubs, saveSettings } from '../store/db.ts';
import { useWithScatter } from '../store/learned.ts';
import { useAsk } from '../worker/client.ts';
import { SuggestionsRow } from './bag/Suggestions.tsx';
import { Choice, Estimate, Icon, Select } from './controls.tsx';
import { FlightChart } from './FlightChart.tsx';
import { Group, Screen } from './layout.tsx';
import { RangeRow } from './range/RangeRow.tsx';
import type { Units } from './units.ts';

type View = 'clubs' | 'gaps' | 'flights';
interface Props {
  bag: Bag;
  bags: Bag[];
  clubs: Club[];
  units: Units;
  /** The charts have their own half of the screen, so this shows the clubs alone. */
  wide: boolean;
  /** Club open alongside. */
  current?: string;
  learned: Learned | null;
}

export function BagScreen({ bag, bags, clubs, units: u, wide, current, learned }: Props) {
  const [chosen, setView] = useState<View>('clubs');
  const view = wide ? 'clubs' : chosen;
  const { reply: flights } = useAsk<'flights'>({ kind: 'flights', bag, clubs });
  const drawn = useWithScatter(clubs, learned);
  // Worked out while they are looking, it goes under the clubs, where it moves nothing from under a thumb.
  const [early] = useState(!!learned?.suggestions.length);
  const inBag = clubs.filter((c) => c.enabled).length;
  const estimates = clubs.filter((c) => c.enabled && c.kind !== 'putter' && c.carry?.estimate).length;
  const [moving, setMoving] = useState(false);
  const suggestions = view === 'clubs' && !moving && <SuggestionsRow bag={bag} clubs={clubs} learned={learned} units={u} />;
  return (
    <Screen
      title="My bag"
      left={
        view === 'clubs' && clubs.length > 1 ? (
          <button className={moving ? 'nav-btn strong' : 'nav-btn'} onClick={() => setMoving(!moving)}>
            {moving ? 'Done' : 'Edit'}
          </button>
        ) : null
      }
      right={
        <a className="nav-btn round" href="#bag/new" aria-label="Add a club">
          <Icon name="plus" />
        </a>
      }
    >
      {clubs.length > 0 && !wide && (
        <Choice
          hideLabel
          label="Show"
          value={view}
          options={[['clubs', 'Clubs'], ['gaps', 'Gaps'], ['flights', 'Flights']]}
          onChange={(v) => {
            setMoving(false);
            setView(v);
          }}
        />
      )}
      {bags.length > 1 && (
        <Group>
          <label className="row">
            <span className="row-text">Bag in use</span>
            <Select label="Bag in use" value={bag.id} options={bags.map((b) => [b.id, b.name])} onChange={(id) => void saveSettings({ activeBagId: id })} />
          </label>
        </Group>
      )}
      {inBag > MAX_CLUBS && (
        <p className="warn" role="alert">
          <b>{inBag} clubs in the bag.</b> The rules allow {MAX_CLUBS}. Turn off {inBag - MAX_CLUBS} before a competition.
        </p>
      )}
      {early && suggestions}
      {view === 'clubs' && clubs.length > 0 && !moving && <RangeRow />}
      {view === 'clubs' && <ClubList bag={bag} clubs={clubs} current={current} moving={moving} inBag={inBag} estimates={estimates} u={u} />}
      {!early && suggestions}
      {view !== 'clubs' && flights && <Charts key={view} view={view} bag={bag} clubs={drawn} flights={flights} u={u} />}
    </Screen>
  );
}

/** Gaps and flights, for the other half of a wide screen. */
export function ChartsScreen({ bag, clubs, units: u }: { bag: Bag; clubs: Club[]; units: Units }) {
  const [view, setView] = useState<'gaps' | 'flights'>('gaps');
  const { reply: flights } = useAsk<'flights'>({ kind: 'flights', bag, clubs });
  return (
    <Screen title="Distances">
      <Choice hideLabel label="Show" value={view} options={[['gaps', 'Gaps'], ['flights', 'Flights']]} onChange={setView} />
      {flights && <Charts key={view} view={view} bag={bag} clubs={clubs} flights={flights} u={u} />}
    </Screen>
  );
}

function ClubList({ bag, clubs, current, moving, inBag, estimates, u }: { bag: Bag; clubs: Club[]; current?: string; moving: boolean; inBag: number; estimates: number; u: Units }) {
  const move = (i: number, by: 1 | -1) => {
    const list = [...clubs];
    [list[i], list[i + by]] = [list[i + by]!, list[i]!];
    void saveClubs(bag.id, list.map((c, order) => ({ ...c, order })));
  };
  if (!clubs.length) {
    return (
      <section className="empty">
        <p>No clubs yet.</p>
        <a className="btn" href="#bag/setup">
          Quick setup
        </a>
      </section>
    );
  }
  const count = `${inBag} of ${MAX_CLUBS} clubs.`;
  return (
    <Group
      note={
        estimates > 0
          ? `${count} ${estimates} ${estimates === 1 ? 'distance is an estimate' : 'distances are estimates'}. Tap one to confirm it.`
          : count
      }
    >
      {clubs.map((c, i) =>
        moving ? (
          <div key={c.id} className={c.enabled ? 'row club' : 'row club off'}>
            <ClubName c={c} />
            <div className="plus-minus">
              <button aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <Icon name="up" />
              </button>
              <button aria-label={`Move ${c.name} down`} disabled={i === clubs.length - 1} onClick={() => move(i, 1)}>
                <Icon name="down" />
              </button>
            </div>
          </div>
        ) : (
          <a key={c.id} className={c.enabled ? 'row club' : 'row club off'} href={`#bag/club/${c.id}`} aria-current={c.id === current || undefined}>
            <ClubName c={c} />
            {c.kind !== 'putter' && c.carry?.estimate && <Estimate />}
            <span className="club-carry">
              {c.kind === 'putter' ? null : c.carry ? (
                <>
                  {u.show(c.carry.metres)}
                  <small>{u.short}</small>
                </>
              ) : (
                <small>No distance</small>
              )}
            </span>
            <Icon name="next" />
          </a>
        ),
      )}
    </Group>
  );
}

const ClubName = ({ c }: { c: Club }) => (
  <span className="row-text">
    {c.name}
    <small>{c.enabled ? `${c.loft}°` : 'Not in the bag'}</small>
  </span>
);

/** A gap worth pointing out: big for the length of the club. Driver to 3-wood is usually about a tenth. */
const isWide = (gap: number, longer: number): boolean => gap >= 14 && gap / longer > 0.13;
/** Two clubs doing the same job. */
const CLOSE = 5;

function Charts({ view, bag, clubs, flights, u }: { view: 'gaps' | 'flights'; bag: Bag; clubs: Club[]; flights: ClubFlight[]; u: Units }) {
  const rows = flights
    .filter((f) => f.size === 'full')
    .map((f) => ({ f, club: clubs.find((c) => c.id === f.clubId) }))
    .filter((r): r is { f: ClubFlight; club: Club } => !!r.club && r.club.kind !== 'putter')
    .sort((a, b) => b.f.carry - a.f.carry);
  const [picked, setPicked] = useState<string>();
  if (!rows.length) return <p>Add a club with a distance to see this.</p>;
  const pick = rows.find((r) => r.f.clubId === picked) ?? rows.find((r) => r.club.name === '7-iron') ?? rows[0]!;
  return (
    <>
      {view === 'gaps' ? (
        <GapChart rows={rows} bag={bag} picked={pick.f.clubId} onPick={setPicked} u={u} />
      ) : (
        <>
          <Group title="Every full swing, from the side" note="Flat ground, no wind. Tap a flight or a club. Heights are drawn twice as tall.">
            <FlightChart
              lines={rows.map((r) => ({ id: r.f.clubId, label: r.club.name, path: r.f.path }))}
              selected={pick.f.clubId}
              onSelect={setPicked}
              units={u}
              title="Side view of every full swing"
            />
          </Group>
          <div className="chips" role="group" aria-label="Pick a club">
            {rows.map((r) => (
              <button key={r.f.clubId} aria-pressed={r === pick} aria-label={r.club.name} onClick={() => setPicked(r.f.clubId)}>
                {shortName(r.club)}
              </button>
            ))}
          </div>
        </>
      )}
      <Facts f={pick.f} club={pick.club} bag={bag} u={u} />
      <details className="group">
        <summary className="row">
          <span className="row-text">Show as a table</span>
          <Icon name="next" />
        </summary>
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Club</th><th>Carry</th><th>Total</th><th>Gap</th><th>High</th><th>Lands</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.f.clubId}>
                  <th>{r.club.name}{r.f.estimate && ' (est.)'}</th>
                  <td>{u.show(r.f.carry)}</td>
                  <td>{u.show(r.f.total)}</td>
                  <td>{rows[i + 1] ? u.show(r.f.carry) - u.show(rows[i + 1]!.f.carry) : ''}</td>
                  <td>{u.show(r.f.apex)}</td>
                  <td>{Math.round(r.f.landingDeg)}°</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Facts({ f, club, bag, u }: { f: ClubFlight; club: Club; bag: Bag; u: Units }) {
  const s = spreadOf(club, f.carry, bag.handicap);
  const own = (s.shots ?? 0) >= OWN_SCATTER;
  return (
    <section className="group facts" aria-live="polite">
      <h2>
        {club.name} {f.estimate && <Estimate />}
      </h2>
      <dl>
        <div><dt>Carry</dt><dd>{u.say(f.carry)}</dd></div>
        <div><dt>Total</dt><dd>{u.say(f.total)}</dd></div>
        <div><dt>High point</dt><dd>{u.say(f.apex)}</dd></div>
        <div><dt>Comes down at</dt><dd>{Math.round(f.landingDeg)}°</dd></div>
        <div><dt>Usual scatter, long or short {!own && <Estimate />}</dt><dd>±{u.say(s.depth)}</dd></div>
        <div><dt>Usual scatter, sideways {!own && <Estimate />}</dt><dd>±{u.say(s.side)}</dd></div>
      </dl>
      <a className="btn grey" href={`#bag/club/${club.id}`}>
        Edit {club.name}
      </a>
    </section>
  );
}

function GapChart({ rows, bag, picked, onPick, u }: { rows: { f: ClubFlight; club: Club }[]; bag: Bag; picked: string; onPick: (id: string) => void; u: Units }) {
  const spread = (r: (typeof rows)[number]) => spreadOf(r.club, r.f.carry, bag.handicap).depth;
  const lo = Math.min(...rows.map((r) => r.f.carry - spread(r)));
  const hi = Math.max(...rows.map((r) => r.f.carry + spread(r)));
  const step = 50;
  const from = Math.floor(u.show(lo) / step) * step;
  const to = Math.ceil(u.show(hi) / 10) * 10;
  const at = (m: number): number => ((u.show(m) - from) / (to - from || 1)) * 100;
  const ticks = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  return (
    <Group title="Gaps between clubs">
      <ul className="legend">
        <li><i className="dot" /> Your carry</li>
        <li><i className="dot est-dot" /> Estimated carry</li>
        <li><i className="bar" /> Usual scatter, {rows.some((r) => (r.club.scatter?.shots ?? 0) >= OWN_SCATTER) ? 'from your shots where there are enough' : 'an estimate'}</li>
      </ul>
      <div className="gaps">
        <div className="gap-axis" aria-hidden>
          <span />
          <div>
            {ticks.map((t) => (
              <span key={t} style={{ left: `${((t - from) / (to - from || 1)) * 100}%` }}>
                {t}
              </span>
            ))}
          </div>
          <span>{u.short}</span>
        </div>
        {rows.map((r, i) => {
          const next = rows[i + 1];
          const gap = next ? r.f.carry - next.f.carry : null;
          const note = gap === null ? null : isWide(gap, r.f.carry) ? 'wide' : gap < CLOSE ? 'close' : null;
          const s = spread(r);
          return (
            <div key={r.f.clubId}>
              <button className="gap-row" aria-pressed={r.f.clubId === picked} onClick={() => onPick(r.f.clubId)}>
                <span>{shortName(r.club)}</span>
                <div>
                  {ticks.map((t) => (
                    <i key={t} className="gridline" style={{ left: `${((t - from) / (to - from || 1)) * 100}%` }} />
                  ))}
                  <i className="bar" style={{ left: `${at(r.f.carry - s)}%`, right: `${100 - at(r.f.carry + s)}%` }} />
                  <i className={r.f.estimate ? 'dot est-dot' : 'dot'} style={{ left: `${at(r.f.carry)}%` }} />
                </div>
                <b>{u.show(r.f.carry)}</b>
              </button>
              {note && (
                <p className={`gap-note ${note}`}>
                  <b>{u.say(gap!)}</b> {note === 'wide' ? 'gap, a wide one' : 'apart, nearly the same club'}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Group>
  );
}

/** Which bag is in use, falling back to any bag if the chosen one has gone. */
export const activeBag = async (id: string | null): Promise<Bag | undefined> =>
  (id ? await db.bags.get(id) : undefined) ?? (await db.bags.toCollection().first());
