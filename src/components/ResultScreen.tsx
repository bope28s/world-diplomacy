import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { computeTitles, isAllied, starRank } from '../engine/game';
import { goalDef } from '../data/goals';
import { sfx } from '../audio/sound';
import { useEffect } from 'react';

interface Props {
  game: GameState;
  onRestart: () => void;
}

const SOURCES: { key: keyof Player['starBreak']; label: string }[] = [
  { key: 'upkeep', label: '국민' },
  { key: 'industry', label: '산업' },
  { key: 'research', label: '기술' },
  { key: 'contract', label: '계약' },
  { key: 'goal', label: '목표' },
];

export default function ResultScreen({ game, onRestart }: Props) {
  const ranking = starRank(game);
  const winner = ranking[0];
  const me = game.players.find((p) => p.id === game.myId);
  const iWon = winner?.id === game.myId;

  useEffect(() => {
    const mine = game.goalResults?.[game.myId];
    if (mine) window.setTimeout(() => sfx.goal(), 260);
    window.setTimeout(() => sfx.win(), mine ? 700 : 120);
  }, [game.goalResults, game.myId]);

  const myAlliances = game.players.filter((p2) => p2.id !== game.myId && isAllied(game, game.myId, p2.id)).length;
  const titles = computeTitles(game);
  const titleOf = (id: string | null) => (id ? game.players.find((p) => p.id === id) : undefined);

  return (
    <div className="result">
      <div className="result-hero">
        <span className="eyebrow">Final · {game.maxRounds} 라운드</span>
        <h1>
          {game.collapsed ? '🌍 세계 경제 붕괴' : iWon ? '🏆 우승!' : `${winner ? country(winner.country).name : ''} 우승`}
        </h1>
        <p>
          {game.collapsed
            ? '안정도가 0이 되어 모든 나라가 함께 패배했습니다.'
            : `${winner ? country(winner.country).flag : ''} ${winner ? country(winner.country).name : ''} · ⭐${winner?.stars}`}
        </p>
        <div className="title-chips">
          {(['economy', 'diplomacy', 'tech'] as const).map((k) => {
            const who = titleOf(titles[k]);
            if (!who) return null;
            const label = k === 'economy' ? '경제왕' : k === 'diplomacy' ? '외교왕' : '기술왕';
            return (
              <span key={k} className="title-chip">
                {k === 'economy' ? '👑' : k === 'diplomacy' ? '🕊️' : '🔬'} {label} · {country(who.country).flag}{' '}
                {country(who.country).short}
                {who.id === game.myId ? ' (나)' : ''}
              </span>
            );
          })}
        </div>
      </div>

      <div className="rank-card">
        {ranking.map((p, i) => {
          const d = country(p.country);
          return (
            <div key={p.id} className={`rank-row ${p.id === game.myId ? 'is-me' : ''} ${i === 0 ? 'is-first' : ''}`}>
              <span className="rk">{i + 1}</span>
              <span className="rflag">{d.flag}</span>
              <span className="rname">
                <b>{d.name}</b>
                <span>
                  산업 Lv.{p.industry} · 연구 Lv.{p.research} · 계약 {p.stats.contracts}회
                </span>
                <span className="rbreak">
                  {SOURCES.map((s) => (
                    <em key={s.key}>
                      {s.label} {p.starBreak[s.key] > 0 ? '+' : ''}
                      {p.starBreak[s.key]}
                    </em>
                  ))}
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
          <span>계약 수주</span>
          <b>{me?.stats.contracts ?? 0}</b>
        </div>
      </div>

      <button type="button" className="btn btn-primary btn-block" onClick={onRestart}>
        새 게임 시작
      </button>
    </div>
  );
}
