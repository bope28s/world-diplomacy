import { useMemo, useState } from 'react';
import type { Action, GameState, Player, ResourceKey, Resources } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import {
  contractLeader,
  devCost,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  playerOf,
  relationship,
  REL_ICON,
  resToText,
  tradeBlocked,
  tradeHint,
  activeSanctionOf,
} from '../engine/game';
import Modal from './Modal';
import { sfx } from '../audio/sound';

interface BaseProps {
  game: GameState;
  me: Player;
  myTurn: boolean;
  onAction: (a: Action) => void;
  onClose: () => void;
}

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

function Stepper({
  value,
  onChange,
  max,
  min = 0,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  max: number;
  min?: number;
  label: string;
}) {
  return (
    <div className="stp" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`${label} 줄이기`}>
        −
      </button>
      <b>{value}</b>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`${label} 늘리기`}>
        +
      </button>
    </div>
  );
}

function zero(): Resources {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

function sum(r: Partial<Resources>): number {
  return ORDER.reduce((s, k) => s + (r[k] ?? 0), 0);
}

function otherPlayers(game: GameState, id: string): Player[] {
  return game.players.filter((p) => p.id !== id);
}

/* ───────────── 무역 ───────────── */

export function TradeSheet({ game, me, myTurn, onAction, onClose, initialTarget }: BaseProps & { initialTarget?: string | null }) {
  const others = otherPlayers(game, me.id);
  const [targetId, setTargetId] = useState(initialTarget ?? others[0]?.id ?? '');
  const [give, setGive] = useState<Resources>(zero());
  const [want, setWant] = useState<Resources>(zero());
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const target = game.players.find((p) => p.id === targetId) ?? others[0];
  const incoming = game.proposals.filter((p) => p.toId === me.id && p.kind === 'trade');
  const blocked = target ? tradeBlocked(game, me.id, target.id) : false;

  const edit = (next: { give?: Partial<Resources>; want?: Partial<Resources> }, id = targetId) => {
    if (next.give) setGive({ ...zero(), ...next.give });
    if (next.want) setWant({ ...zero(), ...next.want });
    setTargetId(id);
  };

  const submit = () => {
    if (!target) return;
    if (!sum(give) || !sum(want)) return;
    if (counterFor) {
      onAction({ type: 'tradeCounter', proposalId: counterFor, give, want });
      setCounterFor(null);
    } else {
      onAction({ type: 'tradeOffer', target: target.id, give, want });
    }
    setGive(zero());
    setWant(zero());
  };

  return (
    <Modal onClose={onClose} title="무역" center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>🤝 무역 협상</h3>
          <p>제안·역제안은 <b>턴을 쓰지 않습니다</b>. 체결되면 최초 제안국의 턴만 소모됩니다.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {incoming.length > 0 && (
        <div className="inbox">
          <div className="inbox-head">📨 받은 제안 {incoming.length}건</div>
          {incoming.map((p) => {
            const from = playerOf(game, p.fromId);
            const rel = relationship(game, me.id, from.id);
            return (
              <div key={p.id} className="inbox-card">
                <div className="ib-top">
                  <b>
                    {country(from.country).flag} {country(from.country).short}
                  </b>
                  <span className={`rel rel-${rel}`}>{REL_ICON[rel]}</span>
                  {p.chain > 0 && <em className="mini">역제안 {p.chain}</em>}
                </div>
                <div className="ib-terms">
                  <span className="give">{resToText(p.give)}</span>
                  <span className="arrow">→ 받고</span>
                  <span className="want">{resToText(p.want)}</span>
                </div>
                <p className="ib-note">{p.note}</p>
                <div className="ib-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!myTurn}
                    onClick={() => onAction({ type: 'tradeAccept', proposalId: p.id })}
                  >
                    수락
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setCounterFor(p.id);
                      edit({ give: p.want, want: p.give }, p.fromId);
                      sfx.tap();
                    }}
                  >
                    역제안
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={!myTurn}
                    onClick={() => onAction({ type: 'tradeReject', proposalId: p.id })}
                  >
                    거절
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="field">
        <label>상대 국가</label>
        <div className="rival-row">
          {others.map((o) => {
            const rel = relationship(game, me.id, o.id);
            const ally = isAllied(game, me.id, o.id);
            const block = tradeBlocked(game, me.id, o.id);
            return (
              <button
                key={o.id}
                type="button"
                className={`rival ${o.id === targetId ? 'is-on' : ''} ${block ? 'is-blocked' : ''}`}
                style={{ ['--cc' as string]: country(o.country).color }}
                onClick={() => {
                  setTargetId(o.id);
                  setCounterFor(null);
                }}
                title={block ? '무역 제재로 직접 거래 불가' : ally ? '동맹 — 이번 라운드 첫 무역 턴 무료' : ''}
              >
                <span>{country(o.country).flag}</span>
                <b>{country(o.country).short}</b>
                <em>
                  {ally ? '🤝' : REL_ICON[rel]}
                  {block ? ' 🚫' : ''}
                </em>
              </button>
            );
          })}
        </div>
      </div>

      {target && (
        <div className="trade-board">
          <div className="tb-col">
            <div className="tb-head">
              내가 주는 것 <span>보유 {ORDER.map((k) => `${RESOURCE_LABEL[k].icon}${me.res[k]}`).join(' ')}</span>
            </div>
            {ORDER.map((k) => (
              <div key={k} className="tb-row">
                <span className="tb-res">
                  {RESOURCE_LABEL[k].icon} {RESOURCE_LABEL[k].name}
                </span>
                <Stepper
                  label={`${RESOURCE_LABEL[k].name} 주기`}
                  value={give[k]}
                  max={me.res[k]}
                  onChange={(v) => setGive({ ...give, [k]: v })}
                />
              </div>
            ))}
          </div>
          <div className="tb-col">
            <div className="tb-head">
              내가 받는 것{' '}
              <span>
                상대 {ORDER.map((k) => `${RESOURCE_LABEL[k].icon}${target.res[k]}`).join(' ')}
              </span>
            </div>
            {ORDER.map((k) => (
              <div key={k} className="tb-row">
                <span className="tb-res">
                  {RESOURCE_LABEL[k].icon} {RESOURCE_LABEL[k].name}
                </span>
                <Stepper
                  label={`${RESOURCE_LABEL[k].name} 받기`}
                  value={want[k]}
                  max={Math.max(target.res[k], want[k])}
                  onChange={(v) => setWant({ ...want, [k]: v })}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="hint-line">{tradeHint(game, me, give, want)}</p>
      {counterFor && <p className="warn-line">↩️ 역제안 모드 — 조건을 고쳐 보내면 상대가 바로 답합니다.</p>}
      {blocked && <p className="warn-line">🚫 무역 제재 중인 나라와는 직접 거래할 수 없습니다.</p>}

      <div className="sheet-cta">
        {counterFor && (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              setCounterFor(null);
              setGive(zero());
              setWant(zero());
            }}
          >
            취소
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={!myTurn || blocked || !sum(give) || !sum(want)}
          onClick={submit}
        >
          {counterFor ? '역제안 보내기' : '무역 제안 (턴 무료)'}
        </button>
      </div>
      {!myTurn && <p className="tiny-note">내 차례에만 제안·수락할 수 있습니다.</p>}
    </Modal>
  );
}

/* ───────────── 발전 ───────────── */

export function DevSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const maxed = me.dev >= RULES.dev.max;
  const cost = devCost(game, me);
  const canPay = me.res.money >= cost.money && me.res.energy >= cost.energy && me.res.tech >= cost.tech;
  const nextBonus = country(me.country).specialty;
  const bonusQty = me.country === 'DE' ? 2 : 1;
  return (
    <Modal onClose={onClose} title="국가 발전">
      <span className="eyebrow">Development</span>
      <h3 style={{ marginTop: 6 }}>🏭 국가 발전 Lv.{me.dev} → {maxed ? 'MAX' : `Lv.${me.dev + 1}`}</h3>
      <p>산업과 연구를 하나로 합쳤습니다. 발전 1회 = <b>즉시 ⭐+2</b> + 다음 라운드부터 특화 생산 증가.</p>
      <div className="dev-card">
        <div className="dev-levels">
          {[1, 2, 3, 4, 5].map((lv) => (
            <i key={lv} className={lv <= me.dev ? 'on' : ''} />
          ))}
        </div>
        {!maxed && (
          <>
            <div className="dev-cost">
              <span>비용</span>
              <b>
                💰{cost.money} ⚡{cost.energy} 🔬{cost.tech}
              </b>
              <em className={canPay ? 'ok' : 'bad'}>{canPay ? '지불 가능' : '자원 부족'}</em>
            </div>
            <div className="dev-reward">
              <span>보상</span>
              <b>⭐ +2</b>
              <span>
                다음 라운드부터 {RESOURCE_LABEL[nextBonus].icon} 생산 +{bonusQty}
                {me.country === 'ZA' ? ' (에너지/기술 중 부족한 쪽)' : ''}
              </span>
            </div>
            <p className="tiny-note">
              기회비용: 이번 턴에 계약에 입찰했다면 ⭐+{game.contract.reward}를 노릴 수 있었습니다.
            </p>
          </>
        )}
        {maxed && <p className="hint-line">이미 최고 단계입니다. 이제 계약과 외교로 별을 쌓으세요.</p>}
      </div>
      <div className="sheet-cta">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!myTurn || maxed || !canPay}
          onClick={() => onAction({ type: 'dev' })}
        >
          발전하기 (턴 소모)
        </button>
      </div>
    </Modal>
  );
}

/* ───────────── 계약 ───────────── */

export function ContractSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const c = game.contract;
  const myBid = c.bids[me.id] ?? 0;
  const stock = me.res[c.resource];
  const maxBid = stock + myBid;
  const [qty, setQty] = useState(maxBid >= c.minBid ? Math.min(maxBid, Math.max(myBid, c.minBid)) : 0);
  const lead = contractLeader(game);
  const leading = lead?.id === me.id;
  const rows = game.players
    .map((p) => ({ p, q: c.bids[p.id] ?? 0 }))
    .sort((a, b) => b.q - a.q);

  return (
    <Modal onClose={onClose} title={c.title} center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <span style={{ fontSize: 34, lineHeight: 1 }}>{c.icon}</span>
        <div>
          <h3>{c.title}</h3>
          <p>{c.detail}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <div className="contract-facts">
        <div>
          <span>요구 자원</span>
          <b>
            {RESOURCE_LABEL[c.resource].icon} {RESOURCE_LABEL[c.resource].name} · 최소 {c.minBid}개
          </b>
        </div>
        <div>
          <span>수주 보상</span>
          <b className="gold">⭐ +{c.reward}</b>
        </div>
        <div>
          <span>현재 선두</span>
          <b>
            {lead ? `${country(playerOf(game, lead.id).country).flag} ${country(playerOf(game, lead.id).country).short} ${lead.qty}개` : '입찰 없음'}
          </b>
        </div>
      </div>

      <div className="bid-list">
        {rows.map(({ p, q }) => {
          const max = Math.max(1, ...Object.values(c.bids));
          return (
            <div key={p.id} className={`bid-row ${p.id === me.id ? 'is-me' : ''} ${lead?.id === p.id ? 'is-lead' : ''}`}>
              <span>{country(p.country).flag}</span>
              <b>{country(p.country).short}</b>
              <span className="bid-bar">
                <i style={{ width: `${(q / max) * 100}%` }} />
              </span>
              <em>{q > 0 ? `${q}개` : '—'}</em>
            </div>
          );
        })}
      </div>

      <div className="bid-box">
        <span className="bb-label">내 입찰</span>
        <Stepper
          label="입찰 수량"
          value={qty}
          min={0}
          max={maxBid}
          onChange={(v) => setQty(v === 0 ? 0 : Math.max(c.minBid, v))}
        />
        <span className="bb-stock">
          보유 {RESOURCE_LABEL[c.resource].icon}
          {stock}
          {myBid > 0 ? ` · 입찰 중 ${myBid}` : ''}
        </span>
      </div>
      <p className="tiny-note">
        {maxBid < c.minBid ? `보유 ${RESOURCE_LABEL[c.resource].icon}${maxBid}개 — 최소 ${c.minBid}개가 안 되어 입찰할 수 없습니다. ` : ''}
        최초 입찰·증액은 <b>턴을 소모</b>, 감액·취소는 무료. 입찰한 자원은 라운드가 끝날 때까지 잠깁니다(🔒).
        {leading ? ' 지금 1위 — 유지하면 수주합니다.' : ''}
      </p>

      <div className="sheet-cta">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!myTurn || qty === myBid || (qty > 0 && qty < c.minBid)}
          onClick={() => onAction({ type: 'contractBid', qty })}
        >
          {qty > myBid ? `⭐+${c.reward} 입찰 (턴 소모)` : qty === 0 ? '입찰 취소 (무료)' : '입찰 수정 (무료)'}
        </button>
      </div>
    </Modal>
  );
}

/* ───────────── 동맹 ───────────── */

export function AllianceSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const others = otherPlayers(game, me.id);
  const [confirmBetray, setConfirmBetray] = useState(false);
  const ally = me.allyId && me.allyUntil >= game.round ? game.players.find((p) => p.id === me.allyId) : null;
  const incoming = game.proposals.filter((p) => p.toId === me.id && p.kind === 'alliance');

  return (
    <Modal onClose={onClose} title="동맹" center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>🌐 동맹</h3>
          <p>동시에 1개국과만, 3라운드. 첫 무역 턴 무료 + 제재 방어(시장 페널티 완화).</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {incoming.map((p) => {
        const from = playerOf(game, p.fromId);
        return (
          <div key={p.id} className="inbox-card">
            <div className="ib-top">
              <b>
                {country(from.country).flag} {country(from.country).short}
              </b>
              <em className="mini">동맹 제안</em>
            </div>
            <p className="ib-note">{p.note}</p>
            <div className="ib-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!myTurn}
                onClick={() => onAction({ type: 'allianceAccept', proposalId: p.id })}
              >
                수락
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={!myTurn}
                onClick={() => onAction({ type: 'allianceReject', proposalId: p.id })}
              >
                거절
              </button>
            </div>
          </div>
        );
      })}

      {ally ? (
        <div className="ally-card">
          <div className="ac-top">
            <span>{country(ally.country).flag}</span>
            <b>{country(ally.country).name}</b>
            <em>R{me.allyUntil}까지</em>
          </div>
          <p>🤝 이번 라운드 첫 무역은 턴을 쓰지 않습니다. 상대 제재의 시장 페널티도 완화됩니다.</p>
          {!confirmBetray ? (
            <button type="button" className="btn btn-quiet btn-block" disabled={!myTurn} onClick={() => setConfirmBetray(true)}>
              동맹 파기(배신) 검토
            </button>
          ) : (
            <div className="betray-box">
              <b>🗡️ 배신하면?</b>
              <span>상대는 적대(😠)가 되고, 다음 라운드 무료 보복 제재를 얻습니다.</span>
              <div className="row">
                <button type="button" className="btn btn-quiet" onClick={() => setConfirmBetray(false)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={!myTurn}
                  onClick={() => onAction({ type: 'betray', target: ally.id })}
                >
                  배신 단행 (턴 소모)
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="target-list">
          {others.map((o) => {
            const rel = relationship(game, me.id, o.id);
            const taken = o.allyId && o.allyUntil >= game.round && o.allyId !== me.id;
            return (
              <div key={o.id} className={`target-card ${taken ? 'is-off' : ''}`}>
                <span className="tc-flag">{country(o.country).flag}</span>
                <span className="tc-main">
                  <b>{country(o.country).name}</b>
                  <em>
                    {REL_ICON[rel]} {rel === 'friendly' ? '우호' : rel === 'hostile' ? '적대' : '보통'} · ⭐{o.stars}
                    {taken ? ' · 다른 동맹 있음' : ''}
                  </em>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!myTurn || !!taken}
                  onClick={() => onAction({ type: 'allianceOffer', target: o.id })}
                >
                  동맹 제안
                </button>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

/* ───────────── 제재 ───────────── */

export function SanctionSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const left = RULES.sanction.maxPerGame - me.sanctionUsed;
  const others = otherPlayers(game, me.id);
  return (
    <Modal onClose={onClose} title="무역 제재" center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>🚫 무역 제재</h3>
          <p>턴 1회 · 다음 라운드 종료까지 · 게임당 2회. 대상국 시장 매수 +50%, 두 나라 직접 거래 차단.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="sanction-meter">
        <span>남은 제재</span>
        {[1, 2].map((i) => (
          <i key={i} className={i <= left ? 'on' : ''} />
        ))}
        <em>{left}회</em>
      </div>
      <div className="target-list">
        {others.map((o) => {
          const rel = relationship(game, me.id, o.id);
          const allied = isAllied(game, me.id, o.id);
          const already = activeSanctionOf(game, me.id, o.id);
          const free = me.retaliationRound === game.round && me.retaliationTarget === o.id;
          return (
            <div key={o.id} className="target-card">
              <span className="tc-flag">{country(o.country).flag}</span>
              <span className="tc-main">
                <b>{country(o.country).name}</b>
                <em>
                  {REL_ICON[rel]} ⭐{o.stars}
                  {allied ? ' · 동맹국(제재 불가)' : already ? ' · 제재 중' : ''}
                  {free ? ' · 무료 보복!' : ''}
                </em>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!myTurn || allied || already || left <= 0}
                onClick={() => onAction({ type: 'sanction', target: o.id })}
              >
                {free ? '무료 제재' : '제재'}
              </button>
            </div>
          );
        })}
      </div>
      <p className="tiny-note">제재는 관계를 적대(😠)로 만들고, 대상국은 시장에서 비싸게 삽니다. 선두 견제의 핵심 카드입니다.</p>
    </Modal>
  );
}

/* ───────────── 시장 ───────────── */

export function MarketSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [resource, setResource] = useState<ResourceKey>('food');
  const [qty, setQty] = useState(1);
  const r = resource === 'money' ? 'food' : resource;
  const unit = side === 'buy' ? marketBuyPrice(game, me, r) : marketSellPrice(game, me, r);
  const total = unit * qty;
  const left = Math.max(0, RULES.market.limitPerRound - (me.marketBought[r] ?? 0));
  const max = side === 'buy' ? Math.max(0, Math.min(Math.floor(me.res.money / Math.max(1, unit)), left)) : me.res[r];
  const label = RESOURCE_LABEL[r];
  const can = qty > 0 && (side === 'buy' ? left > 0 && me.res.money >= total : me.res[r] >= qty);

  const prices = useMemo(
    () =>
      (['food', 'energy', 'tech'] as const).map((k) => ({
        k,
        buy: marketBuyPrice(game, me, k),
        sell: marketSellPrice(game, me, k),
      })),
    [game, me],
  );

  return (
    <Modal onClose={onClose} title="국제시장">
      <span className="eyebrow">World Market</span>
      <h3 style={{ marginTop: 6 }}>🛒 국제시장</h3>
      <p>고정가로 즉시 거래합니다. 무역 협상보다 불리하지만 확실한 안전망입니다.</p>
      <div className="seg">
        <button type="button" className={side === 'buy' ? 'on' : ''} onClick={() => { setSide('buy'); setQty(1); }}>
          사기
        </button>
        <button type="button" className={side === 'sell' ? 'on' : ''} onClick={() => { setSide('sell'); setQty(1); }}>
          팔기
        </button>
      </div>
      <div className="price-grid">
        {prices.map((p) => (
          <button
            key={p.k}
            type="button"
            className={`price-card ${r === p.k ? 'is-on' : ''}`}
            onClick={() => { setResource(p.k); setQty(1); }}
          >
            <span>{RESOURCE_LABEL[p.k].icon}</span>
            <b>{RESOURCE_LABEL[p.k].name}</b>
            <em>{side === 'buy' ? `💰${p.buy}` : `+💰${p.sell}`}</em>
            <i>보유 {me.res[p.k]}</i>
          </button>
        ))}
      </div>
      <div className="buy-row">
        <Stepper label="수량" value={qty} min={1} max={Math.max(1, max)} onChange={setQty} />
        <span className="buy-total">
          {side === 'buy' ? `${label.icon}${qty}개 · 💰${total}` : `${label.icon}${qty}개 · +💰${total}`}
        </span>
      </div>
      <p className="tiny-note">
        현재 자금 💰{me.res.money} · {side === 'buy' ? `이번 라운드 매수 ${RULES.market.limitPerRound - left}/${RULES.market.limitPerRound} · 최대 ${max}개` : `보유 ${me.res[r]}개`}
        {game.players.some((p) => p.sanctions.some((s) => s.target === me.id && s.until >= game.round))
          ? ' · 제재 중이라 매수 가격이 올랐습니다'
          : ''}
      </p>
      <div className="sheet-cta">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!myTurn || !can}
          onClick={() => onAction({ type: 'market', resource: r, side, qty })}
        >
          {side === 'buy' ? '즉시 매수 (턴 소모)' : '즉시 매도 (턴 소모)'}
        </button>
      </div>
    </Modal>
  );
}
