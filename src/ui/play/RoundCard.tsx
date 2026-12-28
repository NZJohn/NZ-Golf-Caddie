import { sayHandicap } from '../../round/handicap.ts';
import { headline, holeLabel, plural, sayHow, sayStrokes, standings } from '../../round/scoreWords.ts';
import { halves, type HoleResult, type PlayerScore, type RoundScore, type Sum } from '../../round/scoring.ts';
import type { RoundHole, RoundState } from '../../round/types.ts';
import './score.css';

/** Who stands where, on the green board. */
export function Standings({ state, score }: { state: RoundState; score: RoundScore }) {
  const head = headline(state, score);
  return (
    <section className="sign stand" aria-label="Scores">
      {head && <p className="sign-title">{head}</p>}
      <ul>
        {standings(state, score).map((s) => (
          <li key={s.id}>
            <span>
              {s.name}
              <small>{s.sub}</small>
            </span>
            <b>{s.main}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

const MARKS: Record<string, string> = { [-2]: 'under two', [-1]: 'under', 1: 'over', 2: 'over two' };
/** As on a printed card: a ring for a birdie, a square for a bogey, and two of them for more. */
const markOf = (r: HoleResult): string => (r.toPar === null ? '' : (MARKS[Math.max(-2, Math.min(2, r.toPar))] ?? ''));

interface CardProps {
  state: RoundState;
  score: RoundScore;
  /** Tapping a hole. */
  onHole: (h: RoundHole) => void;
}
/** Everyone's card, one row to a hole. */
export function RoundCard({ state, score, onHole }: CardProps) {
  const { round } = state;
  const parts = halves(round.holes);
  const shared = (hole: RoundHole, field: 'par' | 'strokeIndex'): string => {
    const values = [...new Set(score.players.map((p) => p.holes[hole.key]![field]))];
    return values.map((v) => v ?? '–').join('/');
  };
  /** Under the number: what it was worth. */
  const worth = (p: PlayerScore, hole: RoundHole): string => {
    const r = p.holes[hole.key]!;
    const { skins, match } = score;
    if (match) return match.holes[hole.key] === p.player.id ? 'won' : '';
    if (skins) return skins.holes[hole.key]?.winner === p.player.id ? plural(skins.holes[hole.key]!.worth, 'skin') : '';
    if (score.format === 'stableford') return r.points === null ? '' : `${r.points} pt`;
    return r.net === null || !p.handicap ? '' : `net ${r.net}`;
  };
  const say = (hole: RoundHole): string => {
    const par = shared(hole, 'par');
    const index = shared(hole, 'strokeIndex');
    const skipped = state.skipped.includes(hole.key);
    return [
      holeLabel(round, hole),
      par === '–' ? 'par not known' : `par ${par.replace('/', ' or ')}`,
      index !== '–' && `stroke index ${index.replace('/', ' or ')}`,
      skipped && 'skipped',
      ...score.players.map((p) => {
        const r = p.holes[hole.key]!;
        if (!r.score) return !skipped && `${p.name} no score`;
        return `${p.name} ${[r.gross, sayHow(score.format, r), score.match || score.skins ? worth(p, hole) : ''].filter(Boolean).join(', ')}`;
      }),
      score.match?.holes[hole.key] === null && 'halved',
    ].filter(Boolean).join('. ');
  };
  const total = (label: string, holes: RoundHole[], pick: (p: PlayerScore) => Sum) => {
    const pars = [...new Set(score.players.map((p) => pick(p).par))].map((v) => v ?? '–').join('/');
    return (
      <div className="card-line sum">
        <b>{label}</b>
        <span className="card-par" aria-label={`Par ${pars}`}>
          {pars}
        </span>
        {score.players.map((p) => {
          const s = pick(p);
          const under = score.format === 'stableford' ? (s.points === null ? '' : `${s.points} pt`) : s.net !== null && p.handicap ? `net ${Math.round(s.net * 100) / 100}` : '';
          return (
            <span key={p.player.id} className={s.whole ? 'card-score' : 'card-score part'} aria-label={`${p.name} ${s.gross ?? 'no score'}${under && `, ${under}`}${s.whole || !s.played ? '' : `, ${plural(s.played, 'hole')}`}`}>
              <b>{s.gross ?? '–'}</b>
              {under && <small>{under}</small>}
            </span>
          );
        })}
      </div>
    );
  };
  return (
    <div className="round-card" style={{ '--players': score.players.length } as React.CSSProperties}>
      {parts.map((holes, i) => (
        <section key={i} className="group" aria-label={parts.length < 2 ? 'Card' : i ? 'In' : 'Out'}>
          <div className="card-line head">
            <span>Hole</span>
            <span className="card-par">
              Par
              <small>Index</small>
            </span>
            {score.players.map((p) => (
              <span key={p.player.id} className="card-name">
                {p.name}
                {round.net && <small aria-label={sayStrokes(p.handicap)}>{p.handicap === null ? '–' : `(${sayHandicap(p.handicap)})`}</small>}
              </span>
            ))}
          </div>
          {holes.map((h) => (
            <button key={h.key} className="card-line" aria-label={say(h)} aria-current={!state.finished && h.key === state.hole ? 'step' : undefined} onClick={() => onHole(h)}>
              <b>{h.number}</b>
              <span className="card-par">
                {shared(h, 'par')}
                <small>{shared(h, 'strokeIndex')}</small>
              </span>
              {state.skipped.includes(h.key) && score.players.every((p) => !p.holes[h.key]!.score) ? (
                <span className="card-skipped">Skipped</span>
              ) : (
                score.players.map((p) => {
                  const r = p.holes[h.key]!;
                  const under = worth(p, h);
                  return (
                    <span key={p.player.id} className="card-score">
                      {!!r.strokes && <i className={r.strokes > 0 && r.strokes < 4 ? 'dots' : ''}>{r.strokes < 0 ? `−${-r.strokes}` : r.strokes > 3 ? r.strokes : '•'.repeat(r.strokes)}</i>}
                      {r.gross !== null ? <b className={markOf(r)}>{r.gross}</b> : <b className="none">{r.pickedUp ? 'Up' : '–'}</b>}
                      {under && <small>{under}</small>}
                    </span>
                  );
                })
              )}
            </button>
          ))}
          {parts.length > 1 && total(i ? 'In' : 'Out', holes, (p) => (i ? p.in : p.out)!)}
          {i === parts.length - 1 && total('Total', round.holes, (p) => p.total)}
        </section>
      ))}
    </div>
  );
}
