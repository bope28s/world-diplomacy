import { useState } from 'react';
import type { GameState, Player, ResourceKey } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import { canPay, isAllied, relationOf, tradeHint, type Action } from '../engine/game';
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
  const [panel, setPanel] = useState<'main' | 'trade' | 'aid'>('main');
  const [giveRes, setGiveRes] = useState<ResourceKey>('money');
  const [giveQty, setGiveQty] = useState(2);
  const [wantRes, setWantRes] = useState<ResourceKey>('food');
  const [wantQty, setWantQty] = useState(2);
  const [aidRes, setAidRes] = useState<ResourceKey>('food');
  const [aidQty, setAidQty] = useState(2);
  if (!target) return null;

  const def = country(target.country);
  const isMe = target.id === me.id;
  const rel = relationOf(state, me.id, target.id);
  const allied = isAllied(state, me.id, target.id);
  const apLeft = me.ap;
  const crisis = !!state.event?.crisis;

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

      {!isMe && <RelationBadges state={state} a={me.id} b={target.id} />}
      {crisis && !isMe && (
        <p className="crisis-note">
          ⚠️ 지금은 위기 상황 — 원조하면 신뢰도 +{RULES.aid.trustCrisis}, 세계 안정도 +{RULES.stability.aidCrisis}
        </p>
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
      ) : panel === 'main' ? (
        <>
          <div className="dip-list">
            <button
              type="button"
              className="option"
              disabled={apLeft <= 0}
              onClick={() => {
                sfx.tap();
                setPanel('trade');
              }}
            >
              <span className="oico">🔁</span>
              <span className="omain">
                <b>무역 협상 · 0AP</b>
                <span>수량을 직접 조절해 자원을 교환하고 항로를 엽니다.</span>
              </span>
              <span className="pgo">›</span>
            </button>

            <button
              type="button"
              className="option"
              disabled={apLeft <= 0 || (allied && rel.tariff === 0)}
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
                  {allied ? ` (${rel.allianceUntil}라운드까지 동맹)` : ''}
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
                  상대 무역 수익 −{RULES.tariff.theirLoss}, 내 자금 +{RULES.tariff.myMoney}, 세계 안정도{' '}
                  {RULES.stability.tariff}
                </span>
              </span>
              <span className="pgo">›</span>
            </button>

            <button
              type="button"
              className="option"
              disabled={
                apLeft < RULES.apCost.blockade ||
                !canPay(me, RULES.blockade) ||
                me.blockadeCount >= RULES.blockade.maxPerGame ||
                target.blockadeImmuneUntil >= state.round
              }
              onClick={() => {
                sfx.select();
                onAction({ type: 'blockade', target: target.id });
                onClose();
              }}
            >
              <span className="oico">🚢</span>
              <span className="omain">
                <b>해상 봉쇄 · 2AP</b>
                <span>
                  다음 라운드 무역 차단 · 게임당 {RULES.blockade.maxPerGame}회 중 {me.blockadeCount}회 사용
                  {target.blockadeImmuneUntil >= state.round ? ' · 재봉쇄 면역 중' : ''}
                </span>
              </span>
              <span className="ocost">
                💰{RULES.blockade.money} · 🔬{RULES.blockade.tech}
              </span>
            </button>

            <button
              type="button"
              className="option"
              disabled={apLeft <= 0}
              onClick={() => {
                sfx.tap();
                setPanel('aid');
              }}
            >
              <span className="oico">🎁</span>
              <span className="omain">
                <b>자원 원조 · 1AP</b>
                <span>
                  {crisis ? '위기 구호! ' : ''}신뢰도 +{crisis ? RULES.aid.trustCrisis : RULES.aid.trustNormal}, 세계 안정도 +
                  {crisis ? RULES.stability.aidCrisis : RULES.stability.aidNormal}
                </span>
              </span>
              <span className="pgo">›</span>
            </button>
          </div>
          <button type="button" className="btn btn-quiet btn-block" onClick={onClose}>
            닫기
          </button>
        </>
      ) : panel === 'trade' ? (
        <div className="trade-form">
          <div className="field">
            <label>내가 주는 것 — {RESOURCE_LABEL[giveRes].icon} {giveQty}개 (보유 {me.res[giveRes]})</label>
            <div className="slider-row">
              <input
                type="range"
                min={1}
                max={Math.max(1, Math.min(20, me.res[giveRes]))}
                value={giveQty}
                onChange={(e) => setGiveQty(Number(e.target.value))}
              />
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
            <select className="select" value={giveRes} onChange={(e) => setGiveRes(e.target.value as ResourceKey)}>
              {RES_ORDER.map((r) => (
                <option key={r} value={r}>
                  {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name} ({me.res[r]})
                </option>
              ))}
            </select>
          </div>

          <div className="trade-hint">🧭 {tradeHint(state, me, { [giveRes]: giveQty }, { [wantRes]: wantQty })}</div>

          <div className="field">
            <label>내가 받는 것 — {RESOURCE_LABEL[wantRes].icon} {wantQty}개</label>
            <div className="slider-row">
              <input
                type="range"
                min={1}
                max={20}
                value={wantQty}
                onChange={(e) => setWantQty(Number(e.target.value))}
              />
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
            <select className="select" value={wantRes} onChange={(e) => setWantRes(e.target.value as ResourceKey)}>
              {RES_ORDER.map((r) => (
                <option key={r} value={r}>
                  {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setPanel('main')}>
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
      ) : (
        <div className="trade-form">
          <div className="field">
            <label>
              {def.name}에 보낼 자원 — {RESOURCE_LABEL[aidRes].icon} {aidQty}개 (보유 {me.res[aidRes]})
            </label>
            <div className="slider-row">
              <input
                type="range"
                min={1}
                max={Math.max(1, Math.min(20, me.res[aidRes]))}
                value={aidQty}
                onChange={(e) => setAidQty(Number(e.target.value))}
              />
              <div className="qty">
                <button type="button" onClick={() => setAidQty(Math.max(1, aidQty - 1))}>
                  −
                </button>
                <input
                  value={aidQty}
                  inputMode="numeric"
                  onChange={(e) => setAidQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                />
                <button type="button" onClick={() => setAidQty(aidQty + 1)}>
                  +
                </button>
              </div>
            </div>
            <select className="select" value={aidRes} onChange={(e) => setAidRes(e.target.value as ResourceKey)}>
              {RES_ORDER.map((r) => (
                <option key={r} value={r}>
                  {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name} ({me.res[r]})
                </option>
              ))}
            </select>
          </div>
          <p className="tiny-note">
            원조는 되돌려 받지 않는 선물입니다. 위기 라운드에는 신뢰도·세계 안정도가 크게 오르고, 평시에도 관계가 좋아집니다.
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setPanel('main')}>
              취소
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1.4 }}
              disabled={apLeft <= 0 || me.res[aidRes] < aidQty}
              onClick={() => {
                sfx.select();
                onAction({ type: 'aid', target: target.id, give: { [aidRes]: aidQty } });
                onClose();
              }}
            >
              원조 보내기
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
