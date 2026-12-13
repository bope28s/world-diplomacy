import { useMemo } from 'react';
import type { GameState } from '../types';
import { country } from '../data/countries';
import { isAllied, relationOf } from '../engine/game';
import WorldMap from './WorldMap';

interface Props {
  state: GameState;
  onClose: () => void;
}

export default function DiplomacyBoard({ state, onClose }: Props) {
  const ranking = useMemo(() => [...state.players].sort((a, b) => b.prosperity - a.prosperity), [state.players]);
  const maxScore = Math.max(1, ...ranking.map((p) => p.prosperity));

  const relations = useMemo(() => {
    const out: { key: string; a: string; b: string; allied: boolean; trade: boolean; tariff: number; blocked: boolean }[] = [];
    for (let i = 0; i < state.players.length; i += 1) {
      for (let j = i + 1; j < state.players.length; j += 1) {
        const a = state.players[i].id;
        const b = state.players[j].id;
        const rel = relationOf(state, a, b);
        const allied = isAllied(state, a, b);
        const blocked = rel.blockedUntil >= state.round;
        if (!rel.trade && !allied && !rel.tariff && !blocked) continue;
        out.push({ key: `${a}|${b}`, a, b, allied, trade: rel.trade, tariff: rel.tariff, blocked });
      }
    }
    return out;
  }, [state]);

  const nameOf = (id: string) => {
    const p = state.players.find((x) => x.id === id);
    return p ? country(p.country).short : '';
  };

  return (
    <div className="overlay" role="dialog" aria-label="외교 관계도" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="diplo">
        <div className="diplo-head">
          <div>
            <span className="eyebrow">Diplomacy Room</span>
            <h3>외교 관계도</h3>
            <p>
              R{state.round}/{state.maxRounds} · 세계 안정도 {Math.round(state.stability)} ·{' '}
              {state.tradeRegime === 'free' ? '자유무역 체제' : state.tradeRegime === 'protect' ? '보호무역 체제' : '정상회담 전'}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        <div className="diplo-map">
          <WorldMap state={state} detailed tone="dark" />
        </div>

        <div className="diplo-legend">
          <span>
            <i className="lg lg-trade" /> 무역 협정
          </span>
          <span>
            <i className="lg lg-alliance" /> 동맹
          </span>
          <span>
            <i className="lg lg-tariff" /> 관세
          </span>
          <span>
            <i className="lg lg-blockade" /> 해상 봉쇄
          </span>
        </div>

        <div className="diplo-grid" style={{ marginTop: 12 }}>
          {ranking.map((p) => {
            const d = country(p.country);
            return (
              <div key={p.id} className="diplo-row">
                <span className="dflag">{d.flag}</span>
                <span className="dname">{d.short}</span>
                <span className="dbars">
                  <span className="dbar">
                    <span style={{ width: 26 }}>번영</span>
                    <span className="track">
                      <i style={{ width: `${(p.prosperity / maxScore) * 100}%`, background: '#e8c170' }} />
                    </span>
                  </span>
                  <span className="dbar">
                    <span style={{ width: 26 }}>신뢰</span>
                    <span className="track">
                      <i style={{ width: `${Math.min(100, p.trust)}%`, background: '#4dd4ac' }} />
                    </span>
                  </span>
                </span>
                <span className="dscore">{p.prosperity}</span>
              </div>
            );
          })}
        </div>

        <div className="diplo-relations">
          {relations.length === 0 && <span className="small">아직 맺어진 관계가 없습니다.</span>}
          {relations.map((r) => (
            <div key={r.key} className="diplo-rel">
              <b>
                {nameOf(r.a)} ↔ {nameOf(r.b)}
              </b>
              <span className="tags">
                {r.allied && <span className="badge bd-al">🤝 동맹</span>}
                {r.trade && <span className="badge bd-tr">🔁 무역</span>}
                {r.tariff > 0 && <span className="badge bd-tf">🧾 관세 {r.tariff}</span>}
                {r.blocked && <span className="badge bd-bl">🚫 봉쇄</span>}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
