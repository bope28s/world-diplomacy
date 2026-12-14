import { useEffect } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { economyWorth, starRank } from '../engine/game';
import { goalDef } from '../data/goals';
import { RULES } from '../data/rules';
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
  { key: 'aid', label: '원조' },
  { key: 'betray', label: '배신' },
  { key: 'upkeep', label: '유지' },
  { key: 'goal', label: '목표' },
  { key: 'economy', label: '경제' },
];

const MEDAL = ['🥇', '🥈', '🥉', '4️⃣'];

export default function ResultScreen({ game, onRestart }: Props) {
  const ranking = starRank(game);
  const total = ranking.length;
  const myIdx = Math.max(0, ranking.findIndex((p) => p.id === game.myId));
  const me = ranking[myIdx];
  const leader = ranking[0];
  const iWon = game.winnerIds.includes(game.myId);
  const gap = leader ? Math.max(0, leader.stars - (me?.stars ?? 0)) : 0;
  const winners = game.players.filter((p) => game.winnerIds.includes(p.id));

  const hero =
    myIdx === 0
      ? iWon
        ? `🥇 1위 우승!`
        : `🥇 1위`
      : `${MEDAL[Math.min(myIdx, 3)] ?? `${myIdx + 1}위`} ${myIdx + 1}위 (${total}개국 중)`;

  useEffect(() => {
    const mine = game.goalResults?.[game.myId];
    if (mine) window.setTimeout(() => sfx.goal(), 220);
    window.setTimeout(() => sfx.win(), mine ? 620 : 120);
  }, [game.goalResults, game.myId]);

  return (
    <div className="result">
      <div className={`result-hero ${myIdx === 0 ? 'is-champion' : ''}`}>
        <span className="eyebrow">Final · {game.maxRounds}라운드 완주</span>
        <h1>{hero}</h1>
        <p className="rh-sub">
          {myIdx === 0
            ? winners.length > 1
              ? `공동 우승 — ${winners.map((p) => `${country(p.country).flag} ${country(p.country).short}`).join(' · ')} ⭐${me?.stars ?? 0}`
              : `내 별 ⭐${me?.stars ?? 0} · ${total}개국 중 최다`
            : `1위 ${country(leader.country).flag} ${country(leader.country).short} ⭐${leader.stars} — 나와 ${gap}별 차`}
        </p>

        <div className="rh-score">
          <div>
            <span>내 별</span>
            <b>⭐{me?.stars ?? 0}</b>
          </div>
          <div>
            <span>1위와 차이</span>
            <b>{gap === 0 ? '동률' : `−${gap}`}</b>
          </div>
          <div>
            <span>내 경제력</span>
            <b>{me ? (game.economyFinal?.[me.id] ?? economyWorth(me.res)) : 0}</b>
          </div>
          <div>
            <span>내 발전</span>
            <b>Lv.{me?.dev ?? 1}</b>
          </div>
        </div>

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
          <span className="title-chip">🏭 발전 Lv.{me?.dev ?? 1}</span>
          <span className="title-chip">🏆 계약 {me?.stats.contracts ?? 0}회</span>
          <span className="title-chip">🤝 무역 {me?.stats.trades ?? 0}회</span>
          <span className="title-chip">🌐 동맹 {me?.stats.alliances ?? 0}회</span>
          <span className="title-chip">🎁 원조 {me?.aidGiven ?? 0}회</span>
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
                  발전 Lv.{p.dev} · 계약 {p.stats.contracts}회 · 무역 {p.stats.trades}회 · 동맹 {p.stats.alliances}회 · 원조{' '}
                  {p.aidGiven}회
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
        <div>
          <span>🎁 원조</span>
          <b>
            {me?.aidGiven ?? 0}/{RULES.aid.maxGive}
          </b>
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
