import { useMemo, useState } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { isAllied, relationOf } from '../engine/game';
import { RULES } from '../data/rules';

interface Props {
  state: GameState;
  onClose: () => void;
}

const POS = [
  { x: 50, y: 12 },
  { x: 88, y: 50 },
  { x: 50, y: 88 },
  { x: 12, y: 50 },
];

export default function DiplomacyBoard({ state, onClose }: Props) {
  const [focus, setFocus] = useState<string | null>(null);
  const players = useMemo(() => [...state.players].sort((a, b) => b.prosperity - a.prosperity), [state.players]);

  const nodePos = (id: string) => {
    const i = players.findIndex((p) => p.id === id);
    return POS[i % 4];
  };

  const pairs = useMemo(() => {
    const out: {
      a: Player;
      b: Player;
      allied: boolean;
      trade: boolean;
      tariff: number;
      tariffBy?: string;
      blocked: boolean;
      blockadeBy?: string;
      trust: number;
      allianceUntil: number;
    }[] = [];
    for (let i = 0; i < players.length; i += 1) {
      for (let j = i + 1; j < players.length; j += 1) {
        const rel = relationOf(state, players[i].id, players[j].id);
        out.push({
          a: players[i],
          b: players[j],
          allied: isAllied(state, players[i].id, players[j].id),
          trade: rel.trade,
          tariff: rel.tariff,
          tariffBy: rel.tariffBy,
          blocked: rel.blockedUntil >= state.round,
          blockadeBy: rel.blockadeBy,
          trust: Math.round(rel.trust),
          allianceUntil: rel.allianceUntil,
        });
      }
    }
    return out;
  }, [players, state]);

  const nameOf = (id?: string) => {
    const p = players.find((x) => x.id === id);
    return p ? country(p.country).short : '';
  };

  return (
    <div
      className="overlay center"
      role="dialog"
      aria-label="외교 관계도"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="diplo">
        <div className="diplo-head">
          <div>
            <span className="eyebrow">Diplomacy Room</span>
            <h3>외교 관계도</h3>
            <p>
              R{state.round}/{state.maxRounds} · 안정도 {Math.round(state.stability)} ·{' '}
              {state.tradeRegime === 'free'
                ? '자유무역 체제'
                : state.tradeRegime === 'protect'
                  ? '보호무역 체제'
                  : '정상회담 전'}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        <div className="diamond">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <marker id="arrow-red" markerWidth="6" markerHeight="6" refX="4.6" refY="2.6" orient="auto">
                <path d="M0 0 L5 2.6 L0 5.2 Z" fill="#e36b6b" />
              </marker>
            </defs>
            <g className="diamond-lines">
              {pairs.map((p) => {
                const A = nodePos(p.a.id);
                const B = nodePos(p.b.id);
                const active = !focus || focus === p.a.id || focus === p.b.id;
                const cls = `line ${active ? 'focus' : 'dim'}`;
                if (!p.trade && !p.allied && !p.tariff && !p.blocked) {
                  return <line key={`${p.a.id}-${p.b.id}`} className={`${cls} neutral`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} />;
                }
                return (
                  <g key={`${p.a.id}-${p.b.id}`}>
                    {p.trade && !p.allied && (
                      <line className={`${cls} trade`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} />
                    )}
                    {p.allied && (
                      <>
                        <line className={`${cls} alliance`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} transform="translate(0.8 0)" />
                        <line className={`${cls} alliance`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} transform="translate(-0.8 0)" />
                      </>
                    )}
                    {p.tariff > 0 && p.tariffBy && (
                      <line
                        className={`${cls} tariff`}
                        x1={nodePos(p.tariffBy).x}
                        y1={nodePos(p.tariffBy).y}
                        x2={nodePos(p.tariffBy === p.a.id ? p.b.id : p.a.id).x}
                        y2={nodePos(p.tariffBy === p.a.id ? p.b.id : p.a.id).y}
                        markerEnd="url(#arrow-red)"
                      />
                    )}
                    {p.blocked && p.blockadeBy && (
                      <line
                        className={`${cls} blockade`}
                        x1={nodePos(p.blockadeBy).x}
                        y1={nodePos(p.blockadeBy).y}
                        x2={nodePos(p.blockadeBy === p.a.id ? p.b.id : p.a.id).x}
                        y2={nodePos(p.blockadeBy === p.a.id ? p.b.id : p.a.id).y}
                        markerEnd="url(#arrow-red)"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {players.map((p) => {
            const pos = nodePos(p.id);
            const d = country(p.country);
            return (
              <button
                key={p.id}
                type="button"
                className={`dnode ${p.id === state.myId ? 'is-me' : ''} ${focus === p.id ? 'is-active' : ''}`}
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                onClick={() => setFocus(focus === p.id ? null : p.id)}
              >
                <span className="dflag">{d.flag}</span>
                <b>{d.short}</b>
                <span className="dsub">🤝 {Math.round(p.trust)}</span>
                <span className="dscore">🏆 {p.prosperity}</span>
              </button>
            );
          })}
        </div>

        <div className="diplo-legend">
          <span>
            <i className="lg lg-trade" /> 무역
          </span>
          <span>
            <i className="lg lg-alliance" /> 동맹
          </span>
          <span>
            <i className="lg lg-tariff" /> 관세 →
          </span>
          <span>
            <i className="lg lg-blockade" /> 봉쇄 →
          </span>
        </div>

        {focus ? (
          <div className="drel-detail">
            <b>{nameOf(focus)}의 관계</b>
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {pairs
                .filter((p) => p.a.id === focus || p.b.id === focus)
                .map((p) => {
                  const other = p.a.id === focus ? p.b : p.a;
                  const tags: string[] = [];
                  if (p.allied) tags.push(`동맹 (${Math.max(0, p.allianceUntil - state.round + 1)}R 남음)`);
                  if (p.trade) tags.push('무역 항로');
                  if (p.tariff) tags.push(`관세 ${p.tariff}단계 (${nameOf(p.tariffBy)} → ${nameOf(p.tariffBy === p.a.id ? p.b.id : p.a.id)})`);
                  if (p.blocked) tags.push(`봉쇄 (${nameOf(p.blockadeBy)} → ${nameOf(p.blockadeBy === p.a.id ? p.b.id : p.a.id)})`);
                  return (
                    <div key={other.id} style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
                      <span style={{ minWidth: 62 }}>
                        {country(other.country).flag} {country(other.country).short}
                      </span>
                      <span className="dim">신뢰 {p.trust}</span>
                      <span style={{ fontSize: 10.5 }}>{tags.length ? tags.join(' · ') : '관계 없음'}</span>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="drel-detail">
            국가를 누르면 그 나라의 관계선만 강조되고, 남은 동맹 기간·신뢰도가 표시됩니다.
          </div>
        )}

        <div className="diplo-legend" style={{ marginTop: 8 }}>
          <span>세계 안정도 {Math.round(state.stability)}</span>
          <span>·</span>
          <span>
            {state.stability >= RULES.stability.boomAt
              ? '세계 호황: 무역 수익 +20%'
              : state.stability <= RULES.stability.bustAt
                ? '세계 불황: 생산 −25% · 투자비 +20%'
                : '세계 안정'}
          </span>
        </div>
      </div>
    </div>
  );
}
