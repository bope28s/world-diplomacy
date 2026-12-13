import { useState } from 'react';
import type { GameState, Player, ResourceKey } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import { canPay, isAllied, relationOf, type Action } from '../engine/game';
import { RelationBadges } from './DomesticSheet';
import Modal from './Modal';
import { sfx } from '../audio/sound';
import { RES_ORDER } from '../lib/format';

interface Props {
  state: GameState;
  me: Player;
  targetId: string;
  onAction: (a: Action) => void;
  onClose: () => void;
}

export default function CountrySheet({ state, me, targetId, onAction, onClose }: Props) {
  const target = state.players.find((p) => p.id === targetId);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [giveRes, setGiveRes] = useState<ResourceKey>('money');
  const [giveQty, setGiveQty] = useState(2);
  const [wantRes, setWantRes] = useState<ResourceKey>('food');
  const [wantQty, setWantQty] = useState(2);
  if (!target) return null;

  const def = country(target.country);
  const isMe = target.id === me.id;
  const rel = relationOf(state, me.id, target.id);
  const allied = isAllied(state, me.id, target.id);
  const apLeft = me.ap;
  const blockadeCost = RULES.blockade;

  return (
    <Modal onClose={onClose} center={false} title={`${def.name} 정보`}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <span style={{ fontSize: 34, lineHeight: 1 }}>{def.flag}</span>
        <div>
          <h3>
            {def.name}
            {isMe && <span className="muted small"> · 내 나라</span>}
          </h3>
          <p>
            {def.tagline} · {def.specialty} 특화
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <span>🏆 번영도</span>
          <b>{target.prosperity}</b>
        </div>
        <div className="stat">
          <span>🤝 신뢰도</span>
          <b>{Math.round(target.trust)}</b>
        </div>
        <div className="stat">
          <span>🏭 산업</span>
          <b>Lv.{target.industry}</b>
        </div>
        <div className="stat">
          <span>🔬 연구</span>
          <b>Lv.{target.research}</b>
        </div>
      </div>

      {!isMe && (
        <div style={{ margin: '10px 0 4px' }}>
          <RelationBadges state={state} a={me.id} b={target.id} />
        </div>
      )}

      <p className="blurb">{def.blurb}</p>

      {isMe ? (
        <div className="perk-list">
          {def.perks.map((p) => (
            <span key={p} className="chip">
              ✦ {p}
            </span>
          ))}
        </div>
      ) : (
        <>
          {!tradeOpen ? (
            <div className="dip-list">
              <button
                type="button"
                className="option"
                disabled={apLeft <= 0}
                onClick={() => {
                  sfx.tap();
                  setTradeOpen(true);
                }}
              >
                <span className="oico">🔁</span>
                <span className="omain">
                  <b>무역 제안 · 1AP</b>
                  <span>자원을 교환하고 항로를 엽니다. 성사 시 양쪽 보너스 자금.</span>
                </span>
                <span className="pgo">›</span>
              </button>

              <button
                type="button"
                className="option"
                disabled={apLeft <= 0 || allied}
                onClick={() => {
                  sfx.select();
                  onAction({ type: 'alliance', target: target.id });
                  onClose();
                }}
              >
                <span className="oico">🤝</span>
                <span className="omain">
                  <b>동맹 체결 · 1AP</b>
                  <span>
                    {RULES.allianceRounds}라운드 지속 · 관세 면제 · 번영도 +{RULES.allianceProsperity}
                    {allied ? ` (이미 ${rel.allianceUntil}라운드까지 동맹)` : ''}
                  </span>
                </span>
                <span className="pgo">›</span>
              </button>

              <button
                type="button"
                className="option"
                disabled={apLeft <= 0 || allied || rel.tariff >= RULES.tariff.max}
                onClick={() => {
                  sfx.select();
                  onAction({ type: 'tariff', target: target.id });
                  onClose();
                }}
              >
                <span className="oico">🧾</span>
                <span className="omain">
                  <b>관세 부과 · 1AP</b>
                  <span>
                    상대 무역 수익 −{RULES.tariff.theirLoss}, 내 자금 +{RULES.tariff.myMoney}, 신뢰도{' '}
                    {RULES.tariff.trust}
                  </span>
                </span>
                <span className="pgo">›</span>
              </button>

              <button
                type="button"
                className="option"
                disabled={apLeft <= 0 || !canPay(me, blockadeCost)}
                onClick={() => {
                  sfx.select();
                  onAction({ type: 'blockade', target: target.id });
                  onClose();
                }}
              >
                <span className="oico">🚢</span>
                <span className="omain">
                  <b>해상 봉쇄 · 1AP</b>
                  <span>다음 라운드 무역 차단. 동맹국이 있으면 효과가 줄어듭니다.</span>
                </span>
                <span className="ocost">
                  💰{blockadeCost.money} · 🔬{blockadeCost.tech}
                </span>
              </button>
            </div>
          ) : (
            <div className="trade-form">
              <div className="field">
                <label>내가 주는 것</label>
                <div className="row">
                  <select
                    className="select"
                    value={giveRes}
                    onChange={(e) => setGiveRes(e.target.value as ResourceKey)}
                  >
                    {RES_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name} ({me.res[r]})
                      </option>
                    ))}
                  </select>
                  <div className="qty">
                    <button type="button" onClick={() => setGiveQty(Math.max(1, giveQty - 1))}>
                      −
                    </button>
                    <input
                      value={giveQty}
                      inputMode="numeric"
                      onChange={(e) => setGiveQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                    />
                    <button type="button" onClick={() => setGiveQty(giveQty + 1)}>
                      +
                    </button>
                  </div>
                </div>
              </div>
              <div className="field">
                <label>내가 받는 것</label>
                <div className="row">
                  <select
                    className="select"
                    value={wantRes}
                    onChange={(e) => setWantRes(e.target.value as ResourceKey)}
                  >
                    {RES_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name}
                      </option>
                    ))}
                  </select>
                  <div className="qty">
                    <button type="button" onClick={() => setWantQty(Math.max(1, wantQty - 1))}>
                      −
                    </button>
                    <input
                      value={wantQty}
                      inputMode="numeric"
                      onChange={(e) => setWantQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                    />
                    <button type="button" onClick={() => setWantQty(wantQty + 1)}>
                      +
                    </button>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setTradeOpen(false)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1.4 }}
                  disabled={apLeft <= 0 || me.res[giveRes] < giveQty}
                  onClick={() => {
                    sfx.select();
                    onAction({
                      type: 'trade',
                      target: target.id,
                      give: { [giveRes]: giveQty },
                      want: { [wantRes]: wantQty },
                    });
                    onClose();
                  }}
                >
                  제안 보내기
                </button>
              </div>
            </div>
          )}

          <button type="button" className="btn btn-quiet btn-block" style={{ marginTop: 6 }} onClick={onClose}>
            닫기
          </button>
        </>
      )}
    </Modal>
  );
}
