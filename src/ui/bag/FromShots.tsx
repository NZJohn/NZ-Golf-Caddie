/** What the player's own shots say about one club, on its page in My bag. */
import type { Club } from '../../bag/model.ts';
import { LIE_NAMES } from '../../caddie/lies.ts';
import { ovalOf } from '../../caddie/spread.ts';
import { withDistance } from '../../range/numbers.ts';
import { FEW, type ClubRecord, type Learned, type Suggestion } from '../../stats/learn.ts';
import { asPutIn, clubWords, inBag, leftOutWords, lengthWords, shotsWords, sidesWords, suggestionWords } from '../../stats/learnWords.ts';
import { useCompetition } from '../../store/competition.ts';
import { announce } from '../announce.tsx';
import { useWidth } from '../FlightChart.tsx';
import { Fact, Group } from '../layout.tsx';
import type { Units } from '../units.ts';
import './bag.css';

interface Props {
  /** With whatever has been changed on this page and not saved yet. */
  club: Club;
  learned: Learned | null;
  units: Units;
  onUse: (changed: Club) => void;
}
export function FromShots({ club, learned, units: u, onUse }: Props) {
  if (useCompetition()) return null;
  // Before anything has been worked out, this is as tall as it will be with no shots, so nothing below it moves.
  const mine = learned?.records.filter((r) => r.clubId === club.id) ?? [];
  const full = mine.find((r) => r.size === 'full' && r.lie === null);
  const parts = mine.filter((r) => r.size !== 'full' && r.lie === null);
  const lies = mine.filter((r) => r.size === 'full' && r.lie !== null).sort((a, b) => b.shots - a.shots);
  const suggestions = learned?.suggestions.filter((s) => s.clubId === club.id).map(asPutIn) ?? [];
  const use = (s: Suggestion) => {
    onUse(withDistance(club, s.size, s.toM));
    announce(`${u.say(s.toM)} put in. Save to keep it.`);
  };
  const offer = (s: Suggestion | undefined) => {
    if (!s) return null;
    // Someone who said they usually come up short gets a little more than their usual carry, and would wonder why.
    const allowed = s.size === 'full' && (club.miss === 'short' || club.miss === 'long');
    // As it stands on this page, which may be ahead of the bag.
    const done = Math.abs((inBag(club, s.size)?.metres ?? 0) - s.toM) < 0.5;
    return (
      <div className="row stack from-shots-offer">
        <p>
          <b>{suggestionWords(club, s, u)}</b>
          {allowed && <small>That allows for the usual miss you picked, {club.miss}.</small>}
        </p>
        {done ? <p className="from-shots-soft">{u.say(s.toM)} is put in above. Tap Save to keep it.</p> : <button className="btn" onClick={() => use(s)}>Use {u.say(s.toM)}</button>}
      </div>
    );
  };
  return (
    <>
      {!full || full.shots < FEW ? (
        <Group title="From your shots">
          <div className="row">
            <span className="row-text">
              {full ? `${full.shots} good ${full.shots === 1 ? 'shot' : 'shots'} so far` : 'No shots to go by yet'}
              <small>{full ? `This shows how far it really goes from ${FEW}.` : 'Mark your shots in a round, and this shows how far it really goes.'}</small>
            </span>
          </div>
        </Group>
      ) : (
        <Full r={full} club={club} u={u} offer={offer(suggestions.find((s) => s.size === 'full'))} />
      )}
      {lies.some((r) => r.shots >= FEW) && (
        <Group title="By lie" note="What it carries from there on a still day, level ground.">
          {lies.map((r) => (
            <div className="row fact" key={r.lie}>
              <span className="row-text">
                {LIE_NAMES[r.lie!]}
                <small>{r.shots} good {r.shots === 1 ? 'shot' : 'shots'}{r.shots >= FEW && r.miss ? `. ${r.miss}` : ''}</small>
              </span>
              {r.shots >= FEW ? <b>{u.say(r.carryM)}</b> : <span className="row-value">Too few yet</span>}
            </div>
          ))}
        </Group>
      )}
      {parts.some((r) => r.shots >= FEW) && (
        <Group title="Part swings, from your shots">
          {parts.map((r) => (
            <div key={r.size}>
              <div className="row fact">
                <span className="row-text">
                  {r.size === 'half' ? 'Half swing' : '¾ swing'}
                  <small>{r.shots >= FEW ? shotsWords(r.shots, r.unsureM, u) : `${r.shots} good ${r.shots === 1 ? 'shot' : 'shots'}`}</small>
                </span>
                {r.shots >= FEW ? <b>{u.say(r.carryM)}</b> : <span className="row-value">Too few yet</span>}
              </div>
              {offer(suggestions.find((s) => s.size === r.size))}
            </div>
          ))}
        </Group>
      )}
    </>
  );
}

function Full({ r, club, u, offer }: { r: ClubRecord; club: Club; u: Units; offer: React.ReactNode }) {
  const bag = inBag(club, 'full');
  return (
    <Group title="From your shots" note={`Worked back to a calm day and flat ground, as the numbers above are.${leftOutWords(r)}`}>
      {offer}
      <div className="row fact">
        <span className="row-text">
          Usual carry
          <small>{shotsWords(r.shots, r.unsureM, u)}{r.range ? ` ${r.range} of them at the range.` : ''}</small>
        </span>
        <b>{u.say(Math.round(r.carryM))}</b>
      </div>
      <Fact label="Usual total" value={u.say(r.totalM)} />
      {r.points.length >= FEW && <FromAbove r={r} name={clubWords(club.name, 'full')} bagM={bag?.metres ?? null} u={u} />}
      <Fact label="Usual scatter, long or short" value={`±${u.say(r.depthM)}`} />
      {r.tally.sides >= FEW && <Fact label="Usual scatter, sideways" value={`±${u.say(r.sideM)}`} />}
      {r.tally.sides >= FEW && (
        <div className="row">
          <span className="row-text">
            {r.miss ?? 'No usual miss'}
            <small>{[sidesWords(r), lengthWords(r)].filter(Boolean).join(' ')}</small>
          </span>
        </div>
      )}
      {r.more !== null && !offer && bag && (
        <p className="row from-shots-soft">
          It may not be {u.say(bag.metres)}. About {r.more} more good {r.more === 1 ? 'shot' : 'shots'} would tell.
        </p>
      )}
    </Group>
  );
}

const HEIGHT = 230;
const PAD = 16;
/** Each good shot from above, hit up the screen at the target line, all to one scale. */
function FromAbove({ r, name, bagM, u }: { r: ClubRecord; name: string; bagM: number | null; u: Units }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const oval = ovalOf(r.points.flat());
  const bagAt = bagM === null ? null : bagM - r.carryM;
  const showBag = bagAt !== null && Math.abs(bagAt) >= 3 && Math.abs(bagAt) < 40;
  const longs = [...r.points.map((p) => p[0]), showBag ? bagAt : 0, oval.along + oval.alongM, oval.along - oval.alongM];
  const wides = [...r.points.map((p) => Math.abs(p[1])), Math.abs(oval.right) + oval.acrossM];
  const [top, bottom] = [Math.max(...longs) + 2, Math.min(...longs) - 2];
  const k = Math.min((HEIGHT - 2 * PAD) / (top - bottom), (width / 2 - PAD) / (Math.max(...wides) + 1));
  const x = (m: number) => width / 2 + m * k;
  const middle = (top + bottom) / 2;
  const y = (m: number) => HEIGHT / 2 - (m - middle) * k;
  // The two numbers on the left would sit on each other when they are close.
  const low = showBag && bagAt < 0;
  const side = Math.round(oval.right);
  const about = `${r.points.length} good shots with the ${name}, from above. Two in three finished inside an oval ${u.say(2 * oval.alongM)} long and ${u.say(2 * oval.acrossM)} wide, ${u.show(Math.abs(side)) < 2 ? 'on the line to the target' : `${u.say(Math.abs(side))} ${side > 0 ? 'right' : 'left'} of the line to the target`}.`;
  return (
    <figure className="chart from-above">
      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && k > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={about}>
            <line className="aim-line" x1={x(0)} x2={x(0)} y1={4} y2={HEIGHT - 4} />
            <line className="base" x1={PAD} x2={width - PAD} y1={y(0)} y2={y(0)} />
            <text className="tick" x={PAD} y={y(0) + (low ? -6 : 16)}>{u.say(Math.round(r.carryM))}</text>
            {showBag && (
              <>
                <line className="bag-line" x1={PAD} x2={width - PAD} y1={y(bagAt)} y2={y(bagAt)} />
                <text className="tick" x={PAD} y={y(bagAt) + (low ? 16 : -6)}>{u.say(bagM!)} in the bag</text>
              </>
            )}
            <ellipse className="oval" cx={x(oval.right)} cy={y(oval.along)} rx={oval.acrossM * k} ry={oval.alongM * k} />
            {r.points.map(([long, right], i) => <circle key={i} className="ball" cx={x(right)} cy={y(long)} r="4" />)}
          </svg>
        )}
      </div>
      <figcaption className="from-shots-soft">From above, hit up the screen. The dashed line runs to the target, and the oval holds two in three.</figcaption>
    </figure>
  );
}
