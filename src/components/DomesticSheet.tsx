import { useMemo, useState } from 'react';
import type { GameState, Player, ResourceKey } from '../types';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import {
  canPay,
  industryCost,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  relationOf,
  researchCost,
  type Action,
} from '../engine/game';
import Modal from './Modal';
import { sfx } from '../audio/sound';
import { fmt, RES_ORDER } from '../lib/format';

interface Props {
  state: GameState;
  me: Player;
  onAction: (a: Action) => void;
  onClose: () => void;
}

type Tab = 'invest' | 'market';

export default function DomesticSheet({ state, me, onAction, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('invest');
  const [res, setRes] = useState<ResourceKey>('food');
  const [qty, setQty] = useState(2);

  const ind = industryCost(me, state);
  const rnd = researchCost(me, state);
  const buyPrice = marketBuyPrice(state, res);
  const sellPrice = marketSellPrice(state, res);
  const disabled = me.ap <= 0;

  return (
    <Modal onClose={onClose} center={false} title="국내 투자">
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>국내 투자</h3>
          <p>
            남은 행동력 <b>{me.ap}</b> / {RULES.apPerTurn} · 행동마다 1AP
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'invest' ? 'is-on' : ''} onClick={() => setTab('invest')}>
          산업·연구
        </button>
        <button type="button" className={tab === 'market' ? 'is-on' : ''} onClick={() => setTab('market')}>
          시장 매매
        </button>
      </div>

      {tab === 'invest' ? (
        <>
          <button
            type="button"
            className="option"
            disabled={disabled || me.industry >= RULES.industry.max || !canPay(me, ind)}
            onClick={() => {
              sfx.coin();
              onAction({ type: 'industry' });
            }}
          >
            <span className="oico">🏭</span>
            <span className="omain">
              <b>산업 투자 · Lv.{me.industry}</b>
              <span>라운드마다 💰+{me.industry} 생산 · 최대 Lv.{RULES.industry.max}</span>
            </span>
            <span className="ocost">
              💰{ind.money} · 🔬{ind.tech}
            </span>
          </button>
          <button
            type="button"
            className="option"
            disabled={disabled || me.research >= RULES.research.max || !canPay(me, rnd)}
            onClick={() => {
              sfx.coin();
              onAction({ type: 'research' });
            }}
          >
            <span className="oico">🔬</span>
            <span className="omain">
              <b>기술 연구 · Lv.{me.research}</b>
              <span>라운드마다 🔬+{me.research} · 번영도 보너스</span>
            </span>
            <span className="ocost">
              💰{rnd.money} · ⚡{rnd.energy}
            </span>
          </button>
          <p className="tiny-note">
            산업은 자금·식량·에너지 생산을, 연구는 기술 생산과 번영도를 올립니다.
          </p>
        </>
      ) : (
        <>
          <div className="market-list">
            {RES_ORDER.map((r) => (
              <button
                key={r}
                type="button"
                className={`market-row ${res === r ? 'is-on' : ''}`}
                onClick={() => {
                  sfx.tap();
                  setRes(r);
                }}
              >
                <span className="mico">{RESOURCE_LABEL[r].icon}</span>
                <span className="mname">{RESOURCE_LABEL[r].name}</span>
                <span className="mprice">
                  매수 <b>{fmt(marketBuyPrice(state, r))}</b> · 매도 <b>{fmt(marketSellPrice(state, r))}</b>
                </span>
                <span className="mhave">{me.res[r]}</span>
              </button>
            ))}
          </div>

          <div className="field" style={{ marginTop: 12 }}>
            <label>수량</label>
            <div className="row">
              <div className="qty">
                <button type="button" onClick={() => setQty(Math.max(1, qty - 1))}>
                  −
                </button>
                <input
                  value={qty}
                  inputMode="numeric"
                  onChange={(e) => setQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                />
                <button type="button" onClick={() => setQty(Math.min(99, qty + 1))}>
                  +
                </button>
              </div>
              <span className="muted small">
                {RESOURCE_LABEL[res].icon} {fmt(buyPrice * qty)} 자금으로 매수 · {fmt(sellPrice * qty)} 자금에 매도
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ flex: 1 }}
              disabled={disabled || me.res.money < buyPrice * qty}
              onClick={() => {
                sfx.coin();
                onAction({ type: 'market', resource: res, qty, side: 'buy' });
              }}
            >
              매수
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ flex: 1 }}
              disabled={disabled || me.res[res] < qty}
              onClick={() => {
                sfx.coin();
                onAction({ type: 'market', resource: res, qty, side: 'sell' });
              }}
            >
              매도
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function RelationBadges({ state, a, b }: { state: GameState; a: string; b: string }) {
  const rel = useMemo(() => relationOf(state, a, b), [state, a, b]);
  const allied = isAllied(state, a, b);
  const blocked = rel.blockedUntil >= state.round;
  const items: { key: string; text: string; cls: string }[] = [];
  if (allied) items.push({ key: 'al', text: '🤝 동맹', cls: 'bd-al' });
  if (rel.trade) items.push({ key: 'tr', text: `🔁 무역${rel.tariff ? ` (관세 ${rel.tariff})` : ''}`, cls: 'bd-tr' });
  if (rel.tariff && !rel.trade) items.push({ key: 'tf', text: `🧾 관세 ${rel.tariff}`, cls: 'bd-tf' });
  if (blocked) items.push({ key: 'bl', text: '🚫 봉쇄', cls: 'bd-bl' });
  if (!items.length) items.push({ key: 'none', text: '관계 없음', cls: 'bd-none' });
  return (
    <div className="badges">
      {items.map((i) => (
        <span key={i.key} className={`badge ${i.cls}`}>
          {i.text}
        </span>
      ))}
    </div>
  );
}
