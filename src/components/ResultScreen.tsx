import { useEffect } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { economyWorth, starRank } from '../engine/game';
import { goalDef } from '../data/goals';
import { sfx } from '../audio/sound';

interface Props {
  game: GameState;
  onRestart: () => void;
}

const SOURCES: { key: keyof Player['starBreak']; label: string }[] = [
  { key: 'dev', label: '발전' },
  { key: 'trade', label: '교역' },
  { key: 'contract', label: '계약' },
  { key: 'alliance', label: '동맹' },
  { key: 'betray', label: '배신' },
  { key: 'upkeep', label: '유지' },
  { key: 'goal', label: '목표' },
  { key: 'economy', label: '경제' },
];

export default function ResultScreen({ game, onRestart }: Props) {
  const ranking = starRank(game);
  const winners = game.players.filter((p) => game.winnerIds.includes(p.id));
  const me = game.players.find((p) => p.id === game.myId);
  const iWon = game.winnerIds.includes(game.myId);

  useEffect(() => {
    const mine = game.goalResults?.[game.myId];
    if (mine) window.setTimeout(() => sfx.goal(), 220);
    window.setTimeout(() => sfx.win(), mine ? 620 : 120);
  }, [game.goalResults, game.myId]);

  return (
    <div className="result">
      <div className="result-hero">
        <span className="eyebrow">
          Final · {game.endedReason === 'stars' ? '목표 별 달성' : `${game.maxRounds}라운드 종료`}
        </span>
        <h1>
          {iWon ? '🏆 우승!' : winners.length ? `${winners.map((p) => country(p.country).name).join(' · ')} 우승` : '무승부'}
        </h1>
        <p>
          {winners.length > 1 ? '공동 우승 — ' : ''}
          {winners.map((p) => `${country(p.country).flag} ${country(p.country).name} ⭐${p.stars}`).join(' · ')}
        </p>
        {game.tiebreak?.reason === 'economy' && (
          <p className="tiebreak-note">
            ⚖️ 최종 별 동점 — 경제력(자원 환산) 우위로{' '}
            {game.tiebreak.ids
              .map((id) => `${country(game.players.find((p) => p.id === id)?.country ?? 'KR').short}`)
              .join(' · ')}{' '}
            우승
          </p>
        )}
        <div className="title-chips">
          <span className="title-chip">⭐ 목표 {game.targetStars}</span>
          <span className="title-chip">🏭 내 발전 Lv.{me?.dev ?? 1}</span>
          <span className="title-chip">🏆 계약 {me?.stats.contracts ?? 0}회</span>
          <span className="title-chip">🌐 동맹 {me?.stats.alliances ?? 0}회 · 🗡️ 배신 {me?.stats.betrayals ?? 0}회</span>
        </div>
      </div>

      <div className="rank-card">
        {ranking.map((p, i) => {
          const d = country(p.country);
          return (
            <div key={p.id} className={`rank-row ${p.id === game.myId ? 'is-me' : ''} ${i === 0 ? 'is-first' : ''}`}>
              <span className="rk">{game.winnerIds.includes(p.id) ? '👑' : i + 1}</span>
              <span className="rflag">{d.flag}</span>
              <span className="rname">
                <b>{d.name}</b>
                <span>
                  발전 Lv.{p.dev} · 계약 {p.stats.contracts}회 · 무역 {p.stats.trades}회 · 동맹 {p.stats.alliances}회
                </span>
                <span className="rbreak">
                  {SOURCES.map((s) => (
                    <em key={s.key}>
                      {s.label} {p.starBreak[s.key] > 0 ? '+' : ''}
                      {p.starBreak[s.key]}
                    </em>
                  ))}
                  <em className="econ">💠 {game.economyFinal?.[p.id] ?? economyWorth(p.res)}</em>
                </span>
              </span>
              <span className="rscore">⭐{p.stars}</span>
            </div>
          );
        })}
      </div>

      <div className="goal-reveal">
        <span className="eyebrow">비밀 목표 공개</span>
        {game.players.map((p) => {
          const g = goalDef(p.goal);
          if (!g) return null;
          const done = !!game.goalResults?.[p.id];
          return (
            <div key={p.id} className="grow">
              <span>{country(p.country).flag}</span>
              <b>{country(p.country).short}</b>
              <span className={done ? 'ok' : 'no'}>{g.label}</span>
              <span className="dim" style={{ marginLeft: 'auto' }}>
                {done ? `달성 ⭐+${g.bonus}` : '실패'}
              </span>
            </div>
          );
        })}
      </div>

      <div className="result-stats">
        <div>
          <span>내 최종 별</span>
          <b>⭐{me?.stars ?? 0}</b>
        </div>
        <div>
          <span>국가 발전</span>
          <b>Lv.{me?.dev ?? 1}</b>
        </div>
        <div>
          <span>계약 수주</span>
          <b>{me?.stats.contracts ?? 0}</b>
        </div>
        <div>
          <span>무역 성사</span>
          <b>{me?.stats.trades ?? 0}</b>
        </div>
        <div className="is-econ">
          <span>💠 경제력 (자원 환산)</span>
          <b>{me ? (game.economyFinal?.[me.id] ?? economyWorth(me.res)) : 0}</b>
        </div>
      </div>

      <button type="button" className="btn btn-primary btn-block" onClick={onRestart}>
        새 게임 시작
      </button>
    </div>
  );
}
