import { useMemo, useState } from 'react';
import type { Action, GameState, Player, ResourceKey, Resources } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward } from '../data/rules';
import {
  bidOpen,
  devCost,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  playerOf,
  relationship,
  REL_ICON,
  resToText,
  tradeDemand,
  tradeHint,
  tradeRecommendations,
  upcomingBidRound,
  zaBonusPick,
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
const GOODS: ResourceKey[] = ['food', 'energy', 'tech'];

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

function demandLine(game: GameState, p: Player): string {
  const d = tradeDemand(game, p);
  const want = d.wants.length ? d.wants.map((k) => RESOURCE_LABEL[k].icon).join('') : '급한 자원 없음';
  const sell = d.sells.length ? d.sells.map((k) => RESOURCE_LABEL[k].icon).join('') : '여유 없음';
  return `원하는 자원 ${want} · 내놓을 수 있는 자원 ${sell}`;
}

/* ───────────── 무역 (협상 + 시장) ───────────── */

export function TradeSheet({
  game,
  me,
  myTurn,
  onAction,
  onClose,
  initialTarget,
}: BaseProps & { initialTarget?: string | null }) {
  const others = otherPlayers(game, me.id);
  const [tab, setTab] = useState<'deal' | 'market'>('deal');
  const [targetId, setTargetId] = useState(initialTarget ?? others[0]?.id ?? '');
  const [give, setGive] = useState<Resources>(zero());
  const [want, setWant] = useState<Resources>(zero());
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [buys, setBuys] = useState<Resources>(zero());
  const [sells, setSells] = useState<Resources>(zero());
  const [marketMode, setMarketMode] = useState<'buy' | 'sell'>('buy');

  const target = game.players.find((p) => p.id === targetId) ?? others[0];
  const incoming = game.proposals.filter((p) => p.toId === me.id && p.kind === 'trade');
  const recs = useMemo(() => tradeRecommendations(game, me), [game, me]);

  const setTerms = (g: Partial<Resources>, w: Partial<Resources>, id?: string) => {
    setGive({ ...zero(), ...g });
    setWant({ ...zero(), ...w });
    if (id) setTargetId(id);
  };

  const submitDeal = () => {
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

  const buyCost = GOODS.reduce((s, k) => s + buys[k] * marketBuyPrice(game, me, k), 0);
  const sellIncome = GOODS.reduce((s, k) => s + sells[k] * marketSellPrice(game, me, k), 0);
  const buyLeft = (k: ResourceKey) => RULES.market.limitPerRound - (me.marketBought[k] ?? 0);
  const marketOk =
    myTurn &&
    (marketMode === 'buy'
      ? sum(buys) > 0 &&
        me.res.money >= buyCost &&
        GOODS.every((k) => buys[k] <= Math.max(0, buyLeft(k)))
      : sum(sells) > 0 && GOODS.every((k) => sells[k] <= me.res[k]));

  const switchMarketMode = (next: 'buy' | 'sell') => {
    if (next === marketMode) return;
    sfx.tap();
    setMarketMode(next);
    // 모드를 바꾸면 반대쪽 수량은 초기화한다
    if (next === 'buy') setSells(zero());
    else setBuys(zero());
  };

  return (
    <Modal onClose={onClose} title="무역" center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>🤝 무역 · 국제시장</h3>
          <p>제안·응답은 규칙상 무료, <b>제안하면 1턴 소모</b>. 시장 거래도 1턴. 지난 라운드에 온 제안도 이번 라운드까지 응답할 수 있습니다.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {incoming.length > 0 && (
        <div className="inbox">
          <div className="inbox-head">📨 받은 제안 {incoming.length}건 — 응답은 턴을 쓰지 않습니다</div>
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
                  {p.chain > 0 && <em className="mini">역제안</em>}
                  {p.round < game.round && <em className="mini">지난 라운드</em>}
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
                    onClick={() => onAction({ type: 'tradeAccept', proposalId: p.id })}
                  >
                    수락
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setCounterFor(p.id);
                      setTab('deal');
                      setTerms(p.want, p.give, p.fromId);
                      sfx.tap();
                    }}
                  >
                    역제안
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => onAction({ type: 'tradeReject', proposalId: p.id })}>
                    거절
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="tabs">
        <button type="button" className={tab === 'deal' ? 'is-on' : ''} onClick={() => setTab('deal')}>
          🤝 무역 협상
        </button>
        <button type="button" className={tab === 'market' ? 'is-on' : ''} onClick={() => setTab('market')}>
          🛒 국제시장
        </button>
      </div>

      {tab === 'deal' ? (
        <>
          {recs.length > 0 && (
            <div className="rec-list">
              <div className="inbox-head">💡 이런 거래가 어때요?</div>
              {recs.map((r) => {
                const o = playerOf(game, r.targetId);
                return (
                  <button
                    key={r.targetId}
                    type="button"
                    className="rec-card"
                    onClick={() => {
                      sfx.tap();
                      setCounterFor(null);
                      setTerms(r.give, r.want, o.id);
                    }}
                  >
                    <span className="rec-flag">{country(o.country).flag}</span>
                    <span className="rec-main">
                      <b>
                        {resToText(r.give)} ↔ {resToText(r.want)}
                      </b>
                      <em>{r.reason}</em>
                    </span>
                    <span className="rec-go">조건 채우기</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="field">
            <label>상대 국가 · 원하는 자원 / 내놓을 수 있는 자원</label>
            <div className="rival-row">
              {others.map((o) => {
                const rel = relationship(game, me.id, o.id);
                const ally = isAllied(game, me.id, o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    className={`rival ${o.id === targetId ? 'is-on' : ''}`}
                    style={{ ['--cc' as string]: country(o.country).color }}
                    onClick={() => {
                      setTargetId(o.id);
                      setCounterFor(null);
                    }}
                    title={demandLine(game, o)}
                  >
                    <span>{country(o.country).flag}</span>
                    <b>{country(o.country).short}</b>
                    <em>
                      {ally ? '🤝' : REL_ICON[rel]}
                      {me.partners.includes(o.id) ? ' ✔' : ''}
                    </em>
                  </button>
                );
              })}
            </div>
            {target && <p className="tiny-note">상대 방향 — {demandLine(game, target)}</p>}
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
          {counterFor && <p className="warn-line">↩️ 역제안 — 보내면 상대가 바로 답합니다(역제안은 1회까지).</p>}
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
              disabled={!myTurn || !sum(give) || !sum(want)}
              onClick={submitDeal}
            >
              {counterFor ? '역제안 보내기 (턴 무료)' : '무역 제안 (턴 소모)'}
            </button>
          </div>
          {!myTurn && <p className="tiny-note">제안은 내 차례에만 할 수 있습니다. 받은 제안 응답은 언제든 무료.</p>}
        </>
      ) : (
        <>
          <div className="seg market-seg" style={{ marginBottom: 8 }}>
            <button type="button" className={marketMode === 'buy' ? 'on' : ''} onClick={() => switchMarketMode('buy')}>
              🛒 사기
            </button>
            <button type="button" className={marketMode === 'sell' ? 'on' : ''} onClick={() => switchMarketMode('sell')}>
              💱 팔기
            </button>
          </div>
          <p className="tiny-note" style={{ marginBottom: 8 }}>
            {marketMode === 'buy'
              ? `고정가로 사기만 — 여러 자원을 함께 살 수 있고, 자원별 매수는 라운드당 ${RULES.market.limitPerRound}개까지. 1턴 소모.`
              : '고정가로 팔기만 — 여러 자원을 함께 팔 수 있고, 1턴 소모. 판 자금으로 다음 차례에 살 수 있습니다.'}
          </p>
          <div className={`market-grid ${marketMode}`}>
            <div className="mg-header">
              <span>자원</span>
              <span>{marketMode === 'buy' ? <>사기 <em>−💰</em></> : <>팔기 <em>+💰</em></>}</span>
            </div>
            {GOODS.map((k) => {
              const left = buyLeft(k);
              return (
                <div key={k} className="mg-row">
                  <div className="mg-name">
                    <b>
                      {RESOURCE_LABEL[k].icon} {RESOURCE_LABEL[k].name}
                    </b>
                    <span>
                      보유 {me.res[k]}
                      {marketMode === 'buy'
                        ? ` · 매수 ${me.marketBought[k] ?? 0}/${RULES.market.limitPerRound}`
                        : ` · 최대 ${me.res[k]}개`}
                    </span>
                  </div>
                  <div className="mg-side">
                    <span className="mg-cap">
                      {marketMode === 'buy' ? (
                        <>사기 <em>−💰{marketBuyPrice(game, me, k)}</em></>
                      ) : (
                        <>팔기 <em>+💰{marketSellPrice(game, me, k)}</em></>
                      )}
                    </span>
                    {marketMode === 'buy' ? (
                      <Stepper
                        label={`${RESOURCE_LABEL[k].name} 사기`}
                        value={buys[k]}
                        max={Math.max(0, left)}
                        onChange={(v) => setBuys({ ...buys, [k]: v })}
                      />
                    ) : (
                      <Stepper
                        label={`${RESOURCE_LABEL[k].name} 팔기`}
                        value={sells[k]}
                        max={me.res[k]}
                        onChange={(v) => setSells({ ...sells, [k]: v })}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="market-total">
            {marketMode === 'buy' ? (
              <>
                <span>매수 💰{buyCost}</span>
                <b className={me.res.money - buyCost < 0 ? 'bad' : ''}>결과 💰{me.res.money - buyCost}</b>
              </>
            ) : (
              <>
                <span>매도 +💰{sellIncome}</span>
                <b>결과 💰{me.res.money + sellIncome}</b>
              </>
            )}
          </div>
          <div className="sheet-cta">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setBuys(zero());
                setSells(zero());
              }}
            >
              초기화
            </button>
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={!marketOk}
              onClick={() => {
                onAction({
                  type: 'market',
                  buys: marketMode === 'buy' ? buys : zero(),
                  sells: marketMode === 'sell' ? sells : zero(),
                });
                setBuys(zero());
                setSells(zero());
              }}
            >
              {marketMode === 'buy' ? `사기${sum(buys) ? ` ${sum(buys)}개` : ''} (턴 소모)` : `팔기${sum(sells) ? ` ${sum(sells)}개` : ''} (턴 소모)`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ───────────── 발전 ───────────── */

export function DevSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const maxed = me.dev >= RULES.dev.max;
  const cost = devCost(game, me);
  const canPay = me.res.money >= cost.money && me.res.energy >= cost.energy && me.res.tech >= cost.tech;
  const def = country(me.country);
  const [pick, setPick] = useState<'energy' | 'tech'>(zaBonusPick(me));
  const specialty: ResourceKey = me.country === 'ZA' ? pick : def.specialty;
  const qty = me.country === 'DE' ? 2 : 1;
  return (
    <Modal onClose={onClose} title="국가 발전">
      <span className="eyebrow">Development</span>
      <h3 style={{ marginTop: 6 }}>
        🏭 국가 발전 Lv.{me.dev} → {maxed ? 'MAX' : `Lv.${me.dev + 1}`}
      </h3>
      <p>
        {maxed ? (
          <>
            이미 최고 단계입니다. 발전 별 합계는 최대 <b>⭐9</b>(Lv.5 +3)로 끝납니다.
          </>
        ) : (
          <>
            발전 1회 = <b>즉시 ⭐+{devStarReward(me.dev + 1)}</b> + 다음 라운드부터 특화 생산 증가. 성공 여부와 무관하게{' '}
            <b>1턴</b>을 씁니다. 마지막 Lv.5만 <b>⭐+3</b>(발전 별 합계 최대 ⭐9).
          </>
        )}
      </p>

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
              <b>⭐ +{devStarReward(me.dev + 1)}</b>
              <span>
                다음 라운드부터 {RESOURCE_LABEL[specialty].icon} 생산 +{qty}
              </span>
            </div>
            {me.country === 'ZA' && (
              <div className="seg">
                <button type="button" className={pick === 'energy' ? 'on' : ''} onClick={() => setPick('energy')}>
                  ⚡ 에너지 +1
                </button>
                <button type="button" className={pick === 'tech' ? 'on' : ''} onClick={() => setPick('tech')}>
                  🔬 기술 +1
                </button>
              </div>
            )}
            <p className="tiny-note">
              {def.ability} — {def.abilityDetail}
            </p>
          </>
        )}
        {maxed && <p className="hint-line">이미 최고 단계입니다. 이제 무역·입찰·동맹으로 별을 쌓으세요.</p>}
      </div>

      <div className="sheet-cta">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!myTurn || maxed || !canPay}
          onClick={() => onAction({ type: 'dev', bonusPick: me.country === 'ZA' ? pick : undefined })}
        >
          발전하기 (턴 소모)
        </button>
      </div>
    </Modal>
  );
}

/* ───────────── 입찰 ───────────── */

export function BidSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const c = game.contract;
  const open = bidOpen(game);
  const submitted = c.submitted.includes(me.id);
  const myBid = c.bids[me.id] ?? 0;
  const stock = me.res[c.resource];
  const [qty, setQty] = useState(Math.min(stock, Math.max(c.minBid, myBid || c.minBid)));
  const next = upcomingBidRound(game);
  const def = country(me.country);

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
          <span>입찰 창구</span>
          <b>{open ? `R${game.round} 진행 중` : next ? `R${next}에 열림` : '종료'}</b>
        </div>
      </div>

      <div className="bid-list">
        {game.players.map((p) => {
          const done = c.submitted.includes(p.id);
          return (
            <div key={p.id} className={`bid-row ${p.id === me.id ? 'is-me' : ''}`}>
              <span>{country(p.country).flag}</span>
              <b>{country(p.country).short}</b>
              <span className="bid-bar">
                <i style={{ width: done ? '100%' : '0%' }} />
              </span>
              <em>{done ? '🔒 입찰 완료' : '—'}</em>
            </div>
          );
        })}
      </div>

      {open && !submitted && (
        <>
          <div className="bid-box">
            <span className="bb-label">내 비공개 입찰</span>
            <Stepper
              label="입찰 수량"
              value={qty}
              min={c.minBid}
              max={Math.max(c.minBid, stock)}
              onChange={(v) => setQty(Math.max(c.minBid, v))}
            />
            <span className="bb-stock">
              보유 {RESOURCE_LABEL[c.resource].icon}
              {stock}
            </span>
          </div>
          <p className="tiny-note">
            <b>1회 한정</b> — 증액·취소할 수 없습니다. 라운드 종료 때 동시 공개, 최다 제출국만 수주하고 나머지는 돌려받습니다. 입찰 자원은 배신 탈취에서 보호됩니다.
          </p>
          <div className="sheet-cta">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!myTurn || qty < c.minBid || qty > stock}
              onClick={() => onAction({ type: 'bid', qty })}
            >
              {qty}개 비공개 입찰 (턴 소모)
            </button>
          </div>
        </>
      )}

      {open && submitted && (
        <>
          <p className="hint-line">
            🔒 {RESOURCE_LABEL[c.resource].icon} {myBid}개를 걸었습니다. R{game.round} 종료 때 다른 나라 입찰과 함께 공개됩니다.
          </p>
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
            닫기
          </button>
        </>
      )}

      {!open && (
        <>
          <p className="hint-line">
            {next
              ? `다음 특별 계약은 R${next}. 지금은 예고만 보이고, 입찰 메뉴는 그 라운드에만 열립니다.`
              : '모든 특별 계약이 끝났습니다.'}
          </p>
          <p className="tiny-note">
            {def.flag} {def.short}의 특화는 {RESOURCE_LABEL[def.specialty].icon} {RESOURCE_LABEL[def.specialty].name} — 입찰 전에 모아 두면 유리합니다.
          </p>
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
            닫기
          </button>
        </>
      )}
    </Modal>
  );
}

/* ───────────── 동맹·배신 ───────────── */

export function AllianceSheet({ game, me, myTurn, onAction, onClose }: BaseProps) {
  const others = otherPlayers(game, me.id);
  const [confirm, setConfirm] = useState<null | 'release' | 'betray'>(null);
  const ally = me.allyId ? game.players.find((p) => p.id === me.allyId) ?? null : null;
  const incoming = game.proposals.filter((p) => p.toId === me.id && p.kind === 'alliance');

  return (
    <Modal onClose={onClose} title="동맹·배신" center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>🌐 동맹 · 배신</h3>
          <p>동시에 1개국, 배신·해제 전까지 영구. 다음 라운드부터 상대 특화 자원 +1.</p>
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
              {p.round < game.round && <em className="mini">지난 라운드</em>}
              <em className="mini">동맹 제안</em>
            </div>
            <p className="ib-note">{p.note}</p>
            <div className="ib-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onAction({ type: 'allianceAccept', proposalId: p.id })}>
                수락
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => onAction({ type: 'allianceReject', proposalId: p.id })}>
                거절
              </button>
            </div>
          </div>
        );
      })}

      {me.retaliationChoice && (
        <div className="betray-box" style={{ marginBottom: 10 }}>
          <b>
            ⚔️ 보복 기회 — {country(playerOf(game, me.retaliationChoice.betrayerId).country).flag}
            {country(playerOf(game, me.retaliationChoice.betrayerId).country).short}에게 배신당했습니다
          </b>
          <span>
            보복하면 이번 차례(<b>1턴</b>)를 써서 다음 라운드 배신국 특화 생산 −{RULES.retaliation.prodPenalty}, {RULES.alliance.noAllyRounds}
            라운드 동안 배신국의 새 동맹을 막습니다. 턴을 아껴 발전·입찰에 쓰는 것도 선택입니다.
          </span>
          {myTurn ? (
            <div className="row">
              <button type="button" className="btn btn-quiet" onClick={() => onAction({ type: 'retaliate', yes: false })}>
                넘어간다
              </button>
              <button type="button" className="btn btn-danger" onClick={() => onAction({ type: 'retaliate', yes: true })}>
                보복 단행 (1턴)
              </button>
            </div>
          ) : (
            <p className="tiny-note">내 다음 차례에 보복할지 결정할 수 있습니다.</p>
          )}
        </div>
      )}

      {ally ? (
        <div className="ally-card">
          <div className="ac-top">
            <span>{country(ally.country).flag}</span>
            <b>{country(ally.country).name}</b>
            <em>영구 동맹</em>
          </div>
          <p>
            R{me.allySince + 1}부터 {country(ally.country).short}의 특화 {RESOURCE_LABEL[country(ally.country).specialty].icon} 생산 +1,
            {country(ally.country).short}는 내 특화 {RESOURCE_LABEL[country(me.country).specialty].icon} +1. 무역 협상도 우대됩니다.
          </p>
          <p className="tiny-note">
            상대 보유 특화 {RESOURCE_LABEL[country(ally.country).specialty].icon}
            {ally.res[country(ally.country).specialty]}
          </p>

          {confirm === null && (
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="btn btn-ghost" disabled={!myTurn} onClick={() => setConfirm('release')}>
                평화 해제
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!myTurn || me.betrayUsed || game.round >= game.maxRounds}
                onClick={() => setConfirm('betray')}
              >
                {me.betrayUsed ? '배신 사용됨' : game.round >= game.maxRounds ? '마지막 라운드 배신 불가' : '배신'}
              </button>
            </div>
          )}
          {game.round >= game.maxRounds && !me.betrayUsed && (
            <p className="tiny-note">마지막 라운드에는 배신할 수 없습니다 — 보복할 다음 라운드가 없기 때문입니다.</p>
          )}

          {confirm === 'release' && (
            <div className="betray-box">
              <b>🕊️ 평화 해제</b>
              <span>탈취 없이 1턴을 씁니다. 배신 횟수는 소비하지 않습니다.</span>
              <div className="row">
                <button type="button" className="btn btn-quiet" onClick={() => setConfirm(null)}>
                  취소
                </button>
                <button type="button" className="btn btn-primary" disabled={!myTurn} onClick={() => onAction({ type: 'allianceRelease' })}>
                  해제 (턴 소모)
                </button>
              </div>
            </div>
          )}

          {confirm === 'betray' && (
            <div className="betray-box">
              <b>🗡️ 배신하면?</b>
              <span>
                상대 특화 자원 최대 {RULES.betray.plunder}개 탈취(입찰분 보호), 동맹 소멸, 적대 😠, {RULES.alliance.noAllyRounds}라운드 재동맹
                금지. 피해국은 자기 다음 차례에 <b>1턴을 써서 보복</b>할 수 있습니다(다음 라운드 내 특화 생산 −
                {RULES.retaliation.prodPenalty}, {RULES.alliance.noAllyRounds}라운드 외교 고립). 게임당 1회.
              </span>
              <div className="row">
                <button type="button" className="btn btn-quiet" onClick={() => setConfirm(null)}>
                  취소
                </button>
                <button type="button" className="btn btn-danger" disabled={!myTurn} onClick={() => onAction({ type: 'betray', target: ally.id })}>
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
            const taken = !!o.allyId;
            const blocked = game.relations[`${[me.id, o.id].sort().join('|')}`]?.noAllyUntil ?? 0;
            return (
              <div key={o.id} className={`target-card ${taken ? 'is-off' : ''}`}>
                <span className="tc-flag">{country(o.country).flag}</span>
                <span className="tc-main">
                  <b>{country(o.country).name}</b>
                  <em>
                    {REL_ICON[rel]} ⭐{o.stars} · 특화 {RESOURCE_LABEL[country(o.country).specialty].icon}
                    {taken ? ' · 다른 동맹' : ''}
                    {blocked >= game.round ? ` · R${blocked + 1}부터 재동맹` : ''}
                  </em>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!myTurn || taken || !!me.allyId || blocked >= game.round}
                  onClick={() => onAction({ type: 'allianceOffer', target: o.id })}
                >
                  동맹 제안
                </button>
              </div>
            );
          })}
        </div>
      )}
      <p className="tiny-note">동맹 제안은 1턴 소모, 거절당해도 돌려받지 못합니다.</p>
    </Modal>
  );
}
