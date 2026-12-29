import { sayHandicap } from '../../round/handicap.ts';
import { markOf, shared, worth } from '../../round/onCard.ts';
import { headline, holeLabel, plural, sayHow, sayStrokes, standings } from '../../round/scoreWords.ts';
import { halves, type PlayerScore, type RoundScore, type Sum } from '../../round/scoring.ts';
import type { RoundHole, RoundState } from '../../round/types.ts';
import { Said } from '../controls.tsx';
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
  const say = (hole: RoundHole): string => {
    const par = shared(score, hole, 'par');
    const index = shared(score, hole, 'strokeIndex');
    const skipped = state.skipped.includes(hole.key);
    return [
      holeLabel(round, hole),
      par === '–' ? 'par not known' : `par ${par.replace('/', ' or ')}`,
      index !== '–' && `stroke index ${index.replace('/', ' or ')}`,
      skipped && 'skipped',
      ...score.players.map((p) => {
        const r = p.holes[hole.key]!;
        if (!r.score) return !skipped && `${p.name} no score`;
        return `${p.name} ${[r.gross, sayHow(score.format, r), score.format === 'stableford' && !score.match && !score.skins ? '' : worth(score, p, hole)].filter(Boolean).join(', ')}`;
      }),
      score.match?.holes[hole.key] === null && 'halved',
    ].filter(Boolean).join('. ');
  };
  const total = (label: string, holes: RoundHole[], pick: (p: PlayerScore) => Sum) => {
    const pars = [...new Set(score.players.map((p) => pick(p).par))].map((v) => v ?? '–').join('/');
    return (
      <div className="card-line sum">
        <b>{label}</b>
        <span className="card-par">
          <Said full={`Par ${pars}`}>{pars}</Said>
        </span>
        {score.players.map((p) => {
          const s = pick(p);
          const under = score.format === 'stableford' ? (s.points === null ? '' : `${s.points} pt`) : s.net !== null && p.handicap ? `net ${Math.round(s.net * 100) / 100}` : '';
          return (
            <span key={p.player.id} className={s.whole ? 'card-score' : 'card-score part'}>
              <Said full={`${p.name} ${s.gross ?? 'no score'}${under && `, ${under}`}${s.whole || !s.played ? '' : `, ${plural(s.played, 'hole')}`}`}>
                <b>{s.gross ?? '–'}</b>
                {under && <small>{under}</small>}
              </Said>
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
                {round.net && (
                  <small>
                    <Said full={sayStrokes(p.handicap)}>{p.handicap === null ? '–' : `(${sayHandicap(p.handicap)})`}</Said>
                  </small>
                )}
              </span>
            ))}
          </div>
          {holes.map((h) => (
            <button key={h.key} className="card-line" aria-label={say(h)} aria-current={!state.finished && h.key === state.hole ? 'step' : undefined} onClick={() => onHole(h)}>
              <b>{h.number}</b>
              <span className="card-par">
                {shared(score, h, 'par')}
                <small>{shared(score, h, 'strokeIndex')}</small>
              </span>
              {state.skipped.includes(h.key) && score.players.every((p) => !p.holes[h.key]!.score) ? (
                <span className="card-skipped">Skipped</span>
              ) : (
                score.players.map((p) => {
                  const r = p.holes[h.key]!;
                  const under = worth(score, p, h);
                  return (
                    <span key={p.player.id} className="card-score">
                      {!!r.strokes && (r.strokes > 0 && r.strokes < 5 ? <i className="dots" style={{ height: r.strokes * 6 }} /> : <i>{r.strokes > 0 ? r.strokes : `−${-r.strokes}`}</i>)}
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
