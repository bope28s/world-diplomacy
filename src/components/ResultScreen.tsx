import { useEffect, useRef, useState } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { resultStandings, standingStars, type Standing } from '../engine/game';
import { goalBonus, goalDef } from '../data/goals';
import { RULES } from '../data/rules';
import { sfx } from '../audio/sound';
import CountryFlag from './CountryFlag';

interface Props {
  game: GameState;
  onRestart: () => void;
}

/** 목표·경제력 보너스는 단계별로 따로 공개하므로 여기서는 나머지 내역만 보여 준다 */
const SOURCES: { key: keyof Player['starBreak']; label: string }[] = [
  { key: 'dev', label: '발전' },
  { key: 'trade', label: '교역' },
  { key: 'contract', label: '계약' },
  { key: 'alliance', label: '동맹' },
  { key: 'aid', label: '원조' },
  { key: 'betray', label: '배신' },
  { key: 'upkeep', label: '유지' },
];

const MEDAL = ['🥇', '🥈', '🥉', '4️⃣'];
const STAGE_AT = [420, 1180, 1960];
const STAGE_LABEL = ['기본 별', '🎯 비밀임무', '🏅 공개상 3종'];

/** v7.1 공개 경쟁상 3종 — 단독·동률 1위 모두 ⭐+1 */
const AWARD_ROWS = [
  { key: 'economy', icon: '💠', label: '경제 1위', unit: '자원 환산' },
  { key: 'trade', icon: '🤝', label: '무역 1위', unit: '교역 성사' },
  { key: 'aid', icon: '🎁', label: '원조 1위', unit: '원조 제공' },
] as const;

/**
 * v6.5 최종 결과 — 10라운드 종료 직후 표를 바로 띄우지 않고
 * 기본 별 → 비밀임무(+⭐1~3) → 공개상 3종(경제·무역·원조, 각 ⭐+1) → 최종 순위를 약 2초에 걸쳐 공개한다.
 * '건너뛰기'로 바로 최종 표를 볼 수 있고, 동점(같은 별·같은 경제력)은 같은 순위로 표시한다.
 */
export default function ResultScreen({ game, onRestart }: Props) {
  const rows = resultStandings(game);
  const total = rows.length;
  const meRow = rows.find((r) => r.id === game.myId) ?? rows[0];
  const myRank = meRow?.rank ?? total;
  const winners = game.players.filter((p) => game.winnerIds.includes(p.id));
  const leaderRow = rows[0];
  const gap = Math.max(0, (leaderRow?.total ?? 0) - (meRow?.total ?? 0));
  const iWon = game.winnerIds.includes(game.myId);

  const [stage, setStage] = useState(0);
  const timers = useRef<number[]>([]);
  const done = stage >= 3;

  useEffect(() => {
    const t1 = window.setTimeout(() => setStage(1), STAGE_AT[0]);
    const t2 = window.setTimeout(() => setStage(2), STAGE_AT[1]);
    const t3 = window.setTimeout(() => setStage(3), STAGE_AT[2]);
    timers.current = [t1, t2, t3];
    return () => timers.current.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    if (stage === 1) (meRow?.goalDone ? sfx.goal() : sfx.reveal());
    if (stage === 2) (meRow && meRow.econ > 0 ? sfx.coin() : sfx.reveal());
    if (stage >= 3) (myRank === 1 ? sfx.champion() : sfx.lose());
    // 단계 전환음 — 값은 마운트 시점 성적표 그대로
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const skip = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    if (stage < 3) setStage(3);
  };

  const starsAt = (r: Standing) => standingStars(r, stage);
  const order = [...rows].sort(
    (a, b) => starsAt(b) - starsAt(a) || b.economy - a.economy || b.dev - a.dev || a.id.localeCompare(b.id),
  );
  const rankAt = (r: Standing) =>
    1 + rows.filter((o) => starsAt(o) > starsAt(r) || (starsAt(o) === starsAt(r) && o.economy > r.economy)).length;

  const hero = iWon
    ? winners.length > 1
      ? '🥇 공동 우승!'
      : '🥇 우승!'
    : `${MEDAL[Math.min(myRank, 4) - 1] ?? `${myRank}위`} ${myRank}위 (${total}개국 중)`;

  return (
    <div className={`result ${done ? 'is-done' : 'is-revealing'}`}>
      <div className={`result-hero ${iWon && done ? 'is-champion' : ''}`} role="status" aria-live="polite">
        <span className="eyebrow">Final · {game.maxRounds}라운드 완주</span>
        {done ? (
          <>
            <h1>{hero}</h1>
            <p className="rh-sub">
              {myRank === 1
                ? winners.length > 1
                  ? `공동 우승 — ${winners.map((p) => country(p.country).short).join(' · ')} ⭐${meRow?.total ?? 0}`
                  : `내 별 ⭐${meRow?.total ?? 0} · ${total}개국 중 최다`
                : `1위 ${country(leaderRow.country).short} ⭐${leaderRow.total} — 나와 ${gap}별 차`}
            </p>
          </>
        ) : (
          <>
            <h1 className="rh-gathering">최종 집계 중…</h1>
            <p className="rh-sub">기본 별 → 🎯 비밀임무 → 🏅 공개상 3종 순서로 공개합니다.</p>
          </>
        )}

        <div className="reveal-steps" aria-hidden={done}>
          {STAGE_LABEL.map((label, i) => (
            <span
              key={label}
              className={`rv-step ${stage > i ? 'is-done' : stage === i ? 'is-now' : ''} ${i === 2 && stage >= 2 ? 'is-final' : ''}`}
            >
              <i>{i + 1}</i>
              {label}
            </span>
          ))}
        </div>
        {!done && (
          <button type="button" className="btn btn-ghost result-skip" onClick={skip}>
            건너뛰기 ⏭
          </button>
        )}
      </div>

      <div className="rank-card">
        {order.map((p) => {
          const d = country(p.country);
          const rk = rankAt(p);
          const stars = starsAt(p);
          const champion = done && rk === 1;
          const tied = rk === 1 && p.tied;
          return (
            <div
              key={p.id}
              className={`rank-row ${p.id === game.myId ? 'is-me' : ''} ${champion ? 'is-first' : ''} ${
                champion && p.tied ? 'is-tied' : ''
              }`}
            >
              <span className="rk">{champion ? '👑' : tied ? '=' : rk}</span>
              <span className="rflag">
                <CountryFlag id={p.country} title={`${d.short} 국기`} />
              </span>
              <span className="rname">
                <b>{d.name}</b>
                <span className="rbreak">
                  {SOURCES.map((s) => (
                    <em key={s.key}>
                      {s.label} {(p.starBreak[s.key] ?? 0) > 0 ? '+' : ''}
                      {p.starBreak[s.key] ?? 0}
                    </em>
                  ))}
                  {stage >= 1 ? (
                    <em className={p.goalDone ? 'is-goal' : 'is-dim'}>
                      목표 {p.goal > 0 ? '+' : ''}
                      {p.goal}
                    </em>
                  ) : (
                    <em className="is-locked">목표 ?</em>
                  )}
                  {stage >= 2 ? (
                    <>
                      <em className="is-econ">경제 +{p.econ}</em>
                      <em className={p.starBreak.tradeAward ? 'is-econ' : 'is-dim'}>
                        무역 +{p.starBreak.tradeAward ?? 0}
                      </em>
                      <em className={p.starBreak.aidAward ? 'is-econ' : 'is-dim'}>원조 +{p.starBreak.aidAward ?? 0}</em>
                    </>
                  ) : (
                    <em className="is-locked">공개상 ?</em>
                  )}
                </span>
              </span>
              <span className="rscore" key={`${p.id}-${stars}`} data-stars={stars}>
                ⭐{stars}
              </span>
            </div>
          );
        })}
      </div>

      <div className={`goal-reveal ${stage >= 1 ? 'is-open' : 'is-locked'}`}>
        <span className="eyebrow">비밀임무 공개</span>
        {rows.map((p) => {
          const player = game.players.find((x) => x.id === p.id);
          const g = goalDef(player?.goal ?? null);
          return (
            <div key={p.id} className="grow">
              <span>
                <CountryFlag id={p.country} />
              </span>
              <b>{country(p.country).short}</b>
              {stage >= 1 && g ? (
                <>
                  <span className={p.goalDone ? 'ok' : 'no'}>{g.label}</span>
                  <span className="dim" style={{ marginLeft: 'auto' }}>
                    {p.goalDone ? `달성 ⭐+${goalBonus(g)}` : '실패'}
                  </span>
                </>
              ) : (
                <span className="dim" style={{ marginLeft: 'auto' }}>
                  🔒 공개 전
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className={`award-reveal ${stage >= 2 ? 'is-open' : 'is-locked'}`}>
        <span className="eyebrow">공개 경쟁상 3종 · 각 ⭐+1</span>
        {AWARD_ROWS.map((row) => {
          const a = game.awards?.[row.key];
          const top = a ? Math.max(...Object.values(a.metric)) : 0;
          const names = (a?.ids ?? []).map((id) => {
            const player = game.players.find((x) => x.id === id);
            const cid = player?.country ?? 'KR';
            return (
              <span key={id} className="aw-who">
                <CountryFlag id={cid} />
                {country(cid).short}
              </span>
            );
          });
          return (
            <div key={row.key} className={`aw-row ${a && a.ids.includes(game.myId) ? 'is-me' : ''}`}>
              <span className="aw-label">
                {row.icon} {row.label}
              </span>
              {stage >= 2 && a ? (
                <>
                  <b className={a.tie ? 'is-tie' : ''}>{names}</b>
                  <span className="aw-metric">
                    {row.key === 'economy' ? `${top}` : `${top}회`}
                    {a.tie && <i>공동 1위</i>}
                  </span>
                  <em className="aw-star">⭐+{a.star}</em>
                </>
              ) : (
                <span className="dim" style={{ marginLeft: 'auto' }}>
                  🔒 공개 전
                </span>
              )}
            </div>
          );
        })}
      </div>

      {stage >= 2 && game.tiebreak?.reason === 'economy' && (
        <p className="tiebreak-note">
          ⚖️ 최종 별 동점 — 경제력(자원 환산) 우위로{' '}
          {game.tiebreak.ids
            .map((id) => `${country(game.players.find((p) => p.id === id)?.country ?? 'KR').short}`)
            .join(' · ')}{' '}
          우승
        </p>
      )}

      {done && (
        <>
          <div className="rh-score">
            <div>
              <span>내 별</span>
              <b>⭐{meRow?.total ?? 0}</b>
            </div>
            <div>
              <span>1위와 차이</span>
              <b>{gap === 0 ? '동률' : `−${gap}`}</b>
            </div>
            <div>
              <span>내 경제력</span>
              <b>{meRow?.economy ?? 0}</b>
            </div>
            <div>
              <span>내 발전</span>
              <b>Lv.{meRow?.dev ?? 1}</b>
            </div>
          </div>

          <div className="title-chips">
            <span className="title-chip">🏭 발전 Lv.{meRow?.dev ?? 1}</span>
            <span className="title-chip">🏆 계약 {meRow?.contracts ?? 0}회</span>
            <span className="title-chip">🤝 무역 {meRow?.trades ?? 0}회</span>
            <span className="title-chip">🌐 동맹 {meRow?.alliances ?? 0}회</span>
            <span className="title-chip">🎁 원조 {meRow?.aid ?? 0}회</span>
          </div>

          <div className="result-stats">
            <div>
              <span>내 최종 별</span>
              <b>⭐{meRow?.total ?? 0}</b>
            </div>
            <div>
              <span>국가 발전</span>
              <b>Lv.{meRow?.dev ?? 1}</b>
            </div>
            <div>
              <span>계약 수주</span>
              <b>{meRow?.contracts ?? 0}</b>
            </div>
            <div>
              <span>무역 성사</span>
              <b>{meRow?.trades ?? 0}</b>
            </div>
            <div>
              <span>🎁 원조</span>
              <b>
                {meRow?.aid ?? 0}/{RULES.aid.maxGive}
              </b>
            </div>
            <div className="is-econ">
              <span>💠 경제력 (자원 환산)</span>
              <b>{meRow?.economy ?? 0}</b>
            </div>
          </div>
        </>
      )}

      <button type="button" className="btn btn-primary btn-block" onClick={onRestart}>
        새 게임 시작
      </button>
    </div>
  );
}
