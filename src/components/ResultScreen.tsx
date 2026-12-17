import { useEffect, useRef, useState } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { resultStandings, standingStars, type Standing } from '../engine/game';
import { goalBonus, goalDef } from '../data/goals';
import { RULES } from '../data/rules';
import { CHAPTERS } from '../data/chapters';
import { keyBeats, starSeries } from '../lib/history';
import { decisiveMoments, playStory } from '../lib/resultStory';
import { resultCardModel, saveResultCardPng } from '../lib/resultCard';
import { recordMatch } from '../lib/matchLog';
import { sfx } from '../audio/sound';
import CountryFlag from './CountryFlag';
import ResourceIcon, { UIIcon } from './ResourceIcon';

interface Props {
  game: GameState;
  onRestart: () => void;
  /** v9.3 — 같은 국가·같은 상대로 바로 한 판 더 */
  onRematch?: () => void;
  /** v9.4 — 온라인: 나라를 바꿔 새 판(방장만) */
  onRematchNewCountry?: () => void;
  /** 재대전을 누를 수 없는 경우의 안내(온라인 비방장 등) */
  rematchHint?: string;
  /** 온라인 방의 결과인가 — 최근 경기 기록에 '온라인'으로 남긴다(v9.4) */
  online?: boolean;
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

const STAGE_AT = [420, 1180, 1960];
const STAGE_LABEL = ['기본 별', '🎯 임무', '🏅 공개상'];

/* ───────────── v9.1 — 라운드별 ⭐ 추이 · 세계의 역사 ───────────── */

function StarChart({ game }: { game: GameState }) {
  const series = starSeries(game);
  if (series.length < 2) return null;
  const W = 320;
  const H = 152;
  const P = { l: 24, r: 10, t: 12, b: 22 };
  const players = game.players;
  const maxY = Math.max(5, ...series.flatMap((p) => players.map((x) => p.stars[x.id] ?? 0)));
  const n = series.length;
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / Math.max(1, n - 1);
  const y = (v: number) => H - P.b - (v / maxY) * (H - P.t - P.b);
  const xOfRound = (round: number) => {
    const i = series.findIndex((p) => p.round === round);
    return i >= 0 ? x(i) : null;
  };
  const grid = [0, Math.round(maxY / 2), maxY];
  return (
    <div className="star-chart">
      <div className="sc-head">
        <b>
          라운드별 <ResourceIcon k="star" size={15} /> 추이
        </b>
        <em>R{series[0].round}–R{series[series.length - 1].round} · 마지막은 최종</em>
      </div>
      <svg className="sc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="라운드별 별 추이 선 그래프">
        {grid.map((gv) => (
          <g key={`g-${gv}`}>
            <line x1={P.l} x2={W - P.r} y1={y(gv)} y2={y(gv)} className={`sc-grid ${gv === 0 ? 'is-base' : ''}`} />
            <text x={P.l - 5} y={y(gv) + 3} textAnchor="end" className="sc-axis">
              {gv}
            </text>
          </g>
        ))}
        {/* 챕터 경계 — R3/R4, R7/R8 사이 */}
        {CHAPTERS.slice(0, 2).map((c) => {
          const a = xOfRound(c.to);
          const b = xOfRound(c.to + 1);
          if (a === null || b === null) return null;
          const gx = (a + b) / 2;
          return (
            <g key={`ch-${c.no}`}>
              <line x1={gx} x2={gx} y1={P.t} y2={H - P.b} className="sc-chapter" />
              <text x={gx} y={P.t - 2} textAnchor="middle" className="sc-chapter-t">
                {c.roman}
              </text>
            </g>
          );
        })}
        {series.map((p, i) => (
          <text key={`r-${p.round}`} x={x(i)} y={H - 6} textAnchor="middle" className="sc-axis">
            {p.round}
          </text>
        ))}
        {players.map((pl) => {
          const pts = series.map((p, i) => `${x(i).toFixed(1)},${y(p.stars[pl.id] ?? 0).toFixed(1)}`).join(' ');
          const col = country(pl.country).color;
          return (
            <g key={pl.id} className="sc-series">
              <polyline points={pts} fill="none" stroke={col} strokeWidth={pl.id === game.myId ? 2.6 : 1.8} strokeLinejoin="round" />
              <circle cx={x(n - 1)} cy={y(pl.stars)} r={pl.id === game.myId ? 3.4 : 2.6} fill={col} />
            </g>
          );
        })}
      </svg>
      <div className="sc-legend">
        {[...players]
          .sort((a, b) => b.stars - a.stars)
          .map((pl) => (
            <span key={pl.id} className={pl.id === game.myId ? 'is-me' : ''}>
              <i style={{ background: country(pl.country).color }} />
              <CountryFlag id={pl.country} /> {country(pl.country).short}{' '}
              <ResourceIcon k="star" size={13} />
              {pl.stars}
            </span>
          ))}
      </div>
    </div>
  );
}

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
export default function ResultScreen({ game, onRestart, onRematch, onRematchNewCountry, rematchHint, online }: Props) {
  const rows = resultStandings(game);
  const total = rows.length;
  const meRow = rows.find((r) => r.id === game.myId) ?? rows[0];
  const myRank = meRow?.rank ?? total;
  const winners = game.players.filter((p) => game.winnerIds.includes(p.id));
  const leaderRow = rows[0];
  const gap = Math.max(0, (leaderRow?.total ?? 0) - (meRow?.total ?? 0));
  const iWon = game.winnerIds.includes(game.myId);
  const beats = keyBeats(game);
  const [shared, setShared] = useState(false);
  const [cardState, setCardState] = useState<'idle' | 'busy' | 'shared' | 'saved'>('idle');
  const story = playStory(game, rows);
  // v11.0 — 실제 기록(별 추이·계약·배신·최종)만으로 만든 '결정적 순간' 2~3줄
  const moments = decisiveMoments(game, rows);

  // v9.4 — 한 판을 '최근 20경기'에 남긴다. 화면이 다시 마운트돼도 id로 중복을 막는다.
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current) return;
    recorded.current = true;
    recordMatch(game, rows, online ? 'online' : undefined);
    // 결과 상태는 마운트 시점 그대로 — 다시 계산하지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 결과 공유 카드 — 우승국·최종 별·핵심 역사 한 줄을 텍스트로 복사 */
  const shareText = () => {
    const win = game.players.filter((p) => game.winnerIds.includes(p.id));
    const winNames = win.map((p) => country(p.country).short).join('·');
    const winStars = win[0]?.stars ?? leaderRow?.total ?? 0;
    return [
      '🌍 세계 외교 대전 — 10라운드 완주',
      `🥇 우승: ${winNames} ⭐${winStars}`,
      `내 결과: ${country(meRow.country).short} ⭐${meRow.total} · ${myRank}위 / ${total}개국`,
      beats.length ? `📜 ${beats.slice(0, 3).map((b) => `R${b.round} ${b.text}`).join(' / ')}` : '',
      'world-diplomacy.vercel.app',
    ]
      .filter(Boolean)
      .join('\n');
  };
  const copyShare = () => {
    const text = shareText();
    const ok = () => {
      setShared(true);
      window.setTimeout(() => setShared(false), 1800);
    };
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        ok();
      } catch {
        /* 복사 실패는 조용히 넘긴다 */
      }
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(ok).catch(fallback);
    else fallback();
  };

  /** v9.3 — 결과 이미지 카드: Canvas로 PNG를 만들어 공유하거나 저장한다. 실패하면 텍스트 복사로 넘어간다 */
  const saveCard = async () => {
    if (cardState === 'busy') return;
    setCardState('busy');
    sfx.tap();
    const outcome = await saveResultCardPng(resultCardModel(game, rows));
    // v9.4 — 사용자가 공유를 취소한 경우는 정상 — 오류음도, 복사 폴백도 없다
    if (outcome === 'cancelled') {
      setCardState('idle');
      return;
    }
    if (outcome === 'failed') {
      copyShare();
      setCardState('idle');
      return;
    }
    sfx.success();
    setCardState(outcome === 'shared' ? 'shared' : 'saved');
    window.setTimeout(() => setCardState('idle'), 2400);
  };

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
      ? '공동 우승!'
      : '우승!'
    : `${myRank}위`;

  return (
    <div className={`result ${done ? 'is-done' : 'is-revealing'}`}>
      <div className={`result-hero ${iWon && done ? 'is-champion' : ''}`} role="status" aria-live="polite">
        {/* v9.3 — 우승 순간의 축하 연출: 금빛 조각이 한 번 터진다(0.9초, 입력을 막지 않음) */}
        {iWon && done && (
          <div className="celebrate" aria-hidden>
            {Array.from({ length: 16 }).map((_, i) => (
              <i key={i} style={{ ['--i' as string]: i }} />
            ))}
          </div>
        )}
        <span className="eyebrow">Final · {game.maxRounds}라운드 완주</span>
        {done ? (
          <>
            <h1 className={iWon ? 'rh-win' : 'rh-rank'}>
              {iWon && <UIIcon k="crown" size={32} />}
              {hero}
            </h1>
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
            <p className="rh-sub">기본 별 → 임무 → 공개상</p>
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

      {done && (
        <div className={`play-title badge-${story.title.badge}`}>
          <span className="eyebrow">스타일</span>
          <b>{story.title.title}</b>
          <em>{story.title.basis}</em>
          <ul>
            {story.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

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
              <span className="rk">{champion ? <UIIcon k="crown" size={17} /> : tied ? '=' : rk}</span>
              <span className="rflag">
                <CountryFlag id={p.country} title={`${d.short} 국기`} />
              </span>
              <span className="rname">
                <span className="rtop">
                  <b>{d.name}</b>
                  <span className="rscore" key={`${p.id}-${stars}`} data-stars={stars}>
                    <ResourceIcon k="star" size={16} />
                    {stars}
                  </span>
                </span>
                <span className="rbreak">
                  {SOURCES.filter((s) => (p.starBreak[s.key] ?? 0) !== 0).map((s) => (
                    <em key={s.key} className={(p.starBreak[s.key] ?? 0) < 0 ? 'is-minus' : ''}>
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
                    {p.goalDone ? `달성 ⭐+${goalBonus(g)}` : '미달성'}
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
        <span className="eyebrow">공개상 3종 · 각 ⭐+1</span>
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
                  <em className="aw-star">
                    <ResourceIcon k="star" size={14} />+{a.star}
                  </em>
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
          {/* v9.1 — 한 판의 역사: 라운드별 ⭐ 추이 + 실제 사건 타임라인 + 공유 */}
          <StarChart game={game} />
          {moments.length > 0 && (
            <div className="decisive">
              <span className="eyebrow">결정적 순간</span>
              <div className="dc-list">
                {moments.map((m) => (
                  <div key={`${m.round}-${m.text}`} className="dc-row">
                    <span className="dc-r">R{m.round}</span>
                    <span className="dc-i" aria-hidden>
                      {m.icon}
                    </span>
                    <span className="dc-t">{m.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {beats.length > 0 && (
            <div className="world-history">
              <span className="eyebrow">세계의 역사</span>
              <div className="wh-list">
                {beats.map((b) => (
                  <div key={b.key} className={`wh-row tone-${b.tone}`}>
                    <span className="wh-r">R{b.round}</span>
                    <span className="wh-i">{b.icon}</span>
                    <span className="wh-t">{b.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <button type="button" className="btn btn-ghost btn-block share-btn" onClick={copyShare}>
            {shared ? '복사됨 ✓' : '📋 결과 복사'}
          </button>

          <div className="rh-score">
            <div>
              <span>내 별</span>
              <b>
                <ResourceIcon k="star" size={17} />
                {meRow?.total ?? 0}
              </b>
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

          {/* v8.1 — 중복 통계 정리: 위 요약(별·경제력·발전)과 겹치지 않게 활동 내역만 남긴다 */}
          <div className="title-chips">
            <span className="title-chip">계약 {meRow?.contracts ?? 0}회</span>
            <span className="title-chip">무역 {meRow?.trades ?? 0}회</span>
            <span className="title-chip">동맹 {meRow?.alliances ?? 0}회</span>
            <span className="title-chip">원조 {meRow?.aid ?? 0}/{RULES.aid.maxGive}회</span>
          </div>
        </>
      )}

      <div className="result-actions">
        <button type="button" className="btn btn-primary btn-block" onClick={saveCard} disabled={cardState === 'busy'}>
          <UIIcon k="medal" size={17} />{' '}
          {cardState === 'busy'
            ? '카드 만드는 중…'
            : cardState === 'shared'
              ? '공유했습니다 ✓'
              : cardState === 'saved'
                ? '이미지 저장됨 ✓'
                : '결과 이미지 저장 · 공유'}
        </button>
        {onRematch && (
          <button type="button" className="btn btn-gold btn-block" onClick={onRematch}>
            <UIIcon k="trophy" size={17} /> 즉시 재대전 · 같은 상대
          </button>
        )}
        {onRematchNewCountry && (
          <button type="button" className="btn btn-ghost btn-block" onClick={onRematchNewCountry}>
            <UIIcon k="diplomacy" size={17} /> 국가 변경 재대전
          </button>
        )}
        {!onRematch && rematchHint && <p className="tiny-note rematch-hint">{rematchHint}</p>}
        <button type="button" className="btn btn-ghost btn-block" onClick={onRestart}>
          새 게임
        </button>
      </div>
    </div>
  );
}
