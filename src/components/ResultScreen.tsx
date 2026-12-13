import type { GameState } from '../types';
import { country } from '../data/countries';
import { isAllied } from '../engine/game';
import { sfx } from '../audio/sound';
import { useEffect } from 'react';

interface Props {
  game: GameState;
  onRestart: () => void;
}

export default function ResultScreen({ game, onRestart }: Props) {
  const ranking = [...game.players].sort((a, b) => b.prosperity - a.prosperity);
  const winner = ranking[0];
  const me = game.players.find((p) => p.id === game.myId);
  const iWon = winner.id === game.myId;

  useEffect(() => {
    sfx.win();
  }, []);

  const myAlliances = game.players.filter((p2) => p2.id !== game.myId && isAllied(game, game.myId, p2.id)).length;

  return (
    <div className="result">
      <div className="result-hero">
        <span className="eyebrow">Final · {game.maxRounds} 라운드</span>
        <h1>{iWon ? '🏆 우승!' : `${winner ? country(winner.country).name : ''} 우승`}</h1>
        <p>
          {winner ? country(winner.country).flag : ''} {winner ? country(winner.country).name : ''} · 번영도{' '}
          {winner?.prosperity}
        </p>
      </div>

      <div className="rank-card">
        {ranking.map((p, i) => {
          const d = country(p.country);
          return (
            <div key={p.id} className={`rank-row ${p.id === game.myId ? 'is-me' : ''}`}>
              <span className="rk">{i + 1}</span>
              <span className="rflag">{d.flag}</span>
              <span className="rname">
                <b>{d.name}</b>
                <span>
                  {d.specialty} · 산업 Lv.{p.industry} · 연구 Lv.{p.research} · 🤝{Math.round(p.trust)}
                </span>
              </span>
              <span className="rscore">{p.prosperity}</span>
            </div>
          );
        })}
      </div>

      <div className="result-stats">
        <div>
          <span>내 최종 번영도</span>
          <b>{me?.prosperity ?? 0}</b>
        </div>
        <div>
          <span>맺은 동맹</span>
          <b>{myAlliances}</b>
        </div>
        <div>
          <span>산업 / 연구</span>
          <b>
            {me?.industry} / {me?.research}
          </b>
        </div>
        <div>
          <span>신뢰도</span>
          <b>{Math.round(me?.trust ?? 0)}</b>
        </div>
      </div>

      <button type="button" className="btn btn-primary btn-block" onClick={onRestart}>
        새 게임 시작
      </button>
    </div>
  );
}
