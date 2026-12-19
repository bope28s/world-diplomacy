import { useMemo, useState } from 'react';
import type { Action, DipMemoryKind, GameState, Player, ResourceKey, Resources } from '../types';
import { country } from '../data/countries';
import { allyOfferLabel, bidButtonLabel, canOfferAlly } from '../lib/labels';
import {
  RULES,
  RESOURCE_LABEL,
  aidEligible,
  aidWorth,
  allianceBonusFor,
  allianceSignBonus,
  betrayCapFor,
  devStarReward,
  marketLimitFor,
  resourceValueBase,
  sellLeftFor,
  upkeepFailStar,
} from '../data/rules';
import {
  NEED_LABEL,
  aidPairAllowed,
  aidPairReason,
  alliesOf,
  bidOpen,
  canPay,
  devCost,
  goalProgressOf,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  negotiationOutlook,
  nextProductionOf,
  playerOf,
  relationship,
  REL_ICON,
  tradeDemand,
  tradeHint,
  tradeRecommendations,
  upcomingBidRound,
  upkeepAfter,
  upkeepFor,
  upkeepPreview,
  zaBonusPick,
} from '../engine/game';
import { goalBonus, goalDef } from '../data/goals';
import { personaFor, personaLine } from '../data/aiPersona';
import { deltaOf, negRes, previewRows } from '../lib/preview';
import Modal from './Modal';
import CountryFlag from './CountryFlag';
import ResourceIcon, { ResText, UIIcon } from './ResourceIcon';
import RichText from './RichText';
import { buildingAsset } from '../lib/buildings';
import { isGoldenPair } from '../engine/golden';
import { sfx } from '../audio/sound';

interface BaseProps {
  game: GameState;
  me: Player;
  myTurn: boolean;
  onAction: (a: Action) => void;
  onClose: () => void;
  /** v11.6 — 상대 턴 예약 모드: 실행 버튼이 '예약하기'로 바뀌고 클릭 시 onReserve로 대기열(v11.7: 최대 1)에 넣는다 */
  booking?: boolean;
  /** v11.6 — 예약 대기열이 가득 참(v11.7: 1/1) — 추가 예약 불가 안내 */
  reserveFull?: boolean;
  /** v11.7 — 이번 라운드 차례를 다 써 다음 내 차례가 다음 라운드: '다음 라운드 시작 후 예약 가능' 안내 */
  reserveNextRound?: boolean;
  /** v11.6 — 예약 추가 */
  onReserve?: (a: Action, label: string) => void;
}

/** v11.6 — 예약 모드 꼬리말: 안내(평소)·가득 참 경고 · v11.7 다음 라운드 안내 */
function ReserveFoot({ booking, full, nextRound }: { booking?: boolean; full?: boolean; nextRound?: boolean }) {
  if (nextRound) return <p className="tiny-note reserve-note is-wait">다음 라운드 시작 후 예약 가능</p>;
  if (!booking) return null;
  return full ? (
    <p className="hint-line is-warn reserve-full">예약이 가득 찼어요 (1/1) — 기존 예약을 취소하거나 내 차례에 실행하세요</p>
  ) : (
    <p className="tiny-note reserve-note">상대 턴 예약 · 내 차례에 자동 실행 · 최대 1개</p>
  );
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

/** 받침 유무에 따라 주격 조사(이/가)를 고른다 (미국이 / 브라질이 / 한국이) */
function subject(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '가';
  return (code - 0xac00) % 28 === 0 ? '가' : '이';
}

/** 받침 유무에 따라 '과/와'를 고른다 (남아공과의 교환 / 호주와의 교환) */
function gwa(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '와';
  return (code - 0xac00) % 28 === 0 ? '와' : '과';
}

function otherPlayers(game: GameState, id: string): Player[] {
  return game.players.filter((p) => p.id !== id);
}

/** 동맹으로 받는 특화 자원이 내게 왜 필요한지 — 후보 카드 한 줄 */
function allyNeedReason(me: Player, sp: ResourceKey): string {
  if (sp === 'money') return '발전·시장 구매 지원';
  if (sp === 'food') return '식량 유지비 보완';
  if (sp === 'energy') return me.dev < RULES.dev.max ? '부족한 에너지 확보' : '시장 판매·경제력';
  return me.dev < RULES.dev.max ? '발전 가속' : '비싼 자원·경제력';
}

function demandLine(game: GameState, p: Player): string {
  const d = tradeDemand(game, p);
  const want = d.wants.length ? d.wants.map((k) => RESOURCE_LABEL[k].name).join('·') : '급한 자원 없음';
  const sell = d.sells.length ? d.sells.map((k) => RESOURCE_LABEL[k].name).join('·') : '여유 없음';
  return `원함 ${want} · 내놓음 ${sell}`;
}


/** 자원 묶음 부호 뒤집기 */
/** 무역 협상 전망 — 상대 수요·전망·거래 후 내 유지비. 확정 수락/거절은 알려주지 않는다 */
function NegoBlock({
  game,
  me,
  target,
  give,
  want,
}: {
  game: GameState;
  me: Player;
  target: Player;
  give: Partial<Resources>;
  want: Partial<Resources>;
}) {
  const outlook = negotiationOutlook(game, me, target, give, want);
  const after = upkeepAfter(game, me, deltaOf(give, want));
  const need = outlook.need;
  return (
    <div className="nego">
      <div className="nego-head">
        <span>
          <CountryFlag id={target.country} />
        </span>
        <b>{country(target.country).short}의 필요 자원</b>
        <em className={`nego-out is-${outlook.level}`}>협상 전망 {outlook.label}</em>
      </div>
      <PersonaLine game={game} me={me} targetId={target.id} kind="trade" phase="offer" />
      <div className="nego-need">
        {ORDER.map((k) => (
          <span key={k} className={`nn is-${need[k]}`}>
            <ResourceIcon k={k} size={15} /> {NEED_LABEL[need[k]]}
          </span>
        ))}
      </div>
      <p className="nego-note">{outlook.note}</p>
      <p className={`nego-up ${after.ok ? 'is-ok' : 'is-bad'}`}>
        거래 후 유지비 {after.ok ? '충족' : (
          <>
            부족{' '}
            {after.short.map((k) => (
              <ResourceIcon key={k} k={k} size={14} />
            ))}
          </>
        )}
        {' · '}이번 라운드{' '}
        {ORDER.filter((k) => after.need[k] > 0).map((k) => (
          <span key={k} className="nu-item">
            <ResourceIcon k={k} size={14} />
            {after.need[k]}
          </span>
        ))}
      </p>
    </div>
  );
}

/* ───────────── 무역 (협상 + 시장) ───────────── */

export function TradeSheet({
  game,
  me,
  myTurn,
  onAction,
  onClose,
  booking = false,
  reserveFull = false,
  reserveNextRound = false,
  onReserve,
  initialTarget,
  lockedTarget,
}: BaseProps & { initialTarget?: string | null; lockedTarget?: string | null }) {
  /** v11.6 — 예약 모드면 실행 대신 대기열에 넣는다 */
  const fire = (a: Action, label: string) => {
    if (booking) {
      onReserve?.(a, label);
      return;
    }
    onAction(a);
  };
  const others = otherPlayers(game, me.id);
  /**
   * v10.3 — 지도 나라 팝업 [무역]으로만 `lockedTarget`이 들어온다.
   *  · 1:1 전용: 탭(국가무역·국제시장)·상대 칩·타국 추천 거래를 숨기고 그 나라 조건만.
   *  · 하단 도크 [무역]은 값이 없어 기존 전체 화면 그대로다.
   */
  const locked = lockedTarget ? others.find((o) => o.id === lockedTarget) ?? null : null;
  const preset = locked ?? (initialTarget ? others.find((o) => o.id === initialTarget) ?? null : null);
  const recs = useMemo(() => tradeRecommendations(game, me), [game, me]);
  /** 1:1 전용 — 그 나라 추천 거래만 남기고, 없으면 추천 섹션 자체를 숨긴다 */
  const lockRec = locked ? recs.find((r) => r.targetId === locked.id) : undefined;
  const shownRecs = locked ? recs.filter((r) => r.targetId === locked.id) : recs;
  const [tab, setTab] = useState<'deal' | 'market'>('deal');
  const [targetId, setTargetId] = useState(preset?.id ?? others[0]?.id ?? '');
  // 1:1 전용은 그 나라 추천 조건으로 보드를 채워 두고 수량만 조절하게 한다
  const [give, setGive] = useState<Resources>(() => ({ ...zero(), ...(lockRec?.give ?? {}) }));
  const [want, setWant] = useState<Resources>(() => ({ ...zero(), ...(lockRec?.want ?? {}) }));
  // v10.1 — 국제시장: 한 번에 1가지 자원만 · [사기|팔기] → 자원 1개 선택 → 수량 → 거래
  const [marketMode, setMarketMode] = useState<'buy' | 'sell'>('buy');
  const [mKey, setMKey] = useState<ResourceKey>(
    () => GOODS.find((k) => marketLimitFor(k) - (me.marketBought[k] ?? 0) > 0) ?? 'food',
  );
  const [mQty, setMQty] = useState(1);

  /* 간편 협상 모드 — 추천 거래를 고르면 4종 수량 스텝퍼 대신 이 화면이 기본.
     여러 자원을 직접 섞고 싶을 때만 '직접 조절'로 기존 보드를 연다. */
  const firstRec = recs[0];
  const [simple, setSimple] = useState<{ targetId: string; give: Resources; want: Resources } | null>(() =>
    !preset && firstRec
      ? { targetId: firstRec.targetId, give: { ...zero(), ...firstRec.give }, want: { ...zero(), ...firstRec.want } }
      : null,
  );
  const [mode, setMode] = useState<'simple' | 'manual'>(!preset && firstRec ? 'simple' : 'manual');

  const target = game.players.find((p) => p.id === targetId) ?? others[0];
  const simpleTarget = simple ? game.players.find((p) => p.id === simple.targetId) ?? null : null;
  /* v11.2 — 지금 무역 창이 보고 있는 상대가 이번 라운드 내 황금 항로 상대인가 */
  const goldenPartner = mode === 'simple' && simpleTarget ? simpleTarget : target;
  const goldenActive = !!goldenPartner && goldenPartner.id !== me.id && isGoldenPair(game.goldenRoute, me.id, goldenPartner.id);

  const pickRec = (r: { targetId: string; give: Partial<Resources>; want: Partial<Resources> }) => {
    sfx.tap();
    setTargetId(r.targetId);
    // 1:1 전용은 간편 카드로 넘어가지 않고 그 자리에서 보드 수량만 갈아 끼운다
    if (locked) {
      setGive({ ...zero(), ...r.give });
      setWant({ ...zero(), ...r.want });
      return;
    }
    setSimple({ targetId: r.targetId, give: { ...zero(), ...r.give }, want: { ...zero(), ...r.want } });
    setMode('simple');
  };

  const toManual = () => {
    sfx.tap();
    if (simple) {
      setGive({ ...zero(), ...simple.give });
      setWant({ ...zero(), ...simple.want });
      setTargetId(simple.targetId);
    }
    setMode('manual');
  };

  const submitSimple = () => {
    if (!simple) return;
    fire(
      { type: 'tradeOffer', target: simple.targetId, give: simple.give, want: simple.want },
      `무역 → ${simpleTarget ? country(simpleTarget.country).short : ''}`,
    );
  };

  /** 간편 협상 카드 — 8개 스텝퍼를 열지 않고 그 자리에서 수량을 조절한다 */
  const adjustSimple = (side: 'give' | 'want', k: ResourceKey, delta: number) => {
    if (!simple) return;
    sfx.tap();
    const cap = side === 'give' ? me.res[k] : (simpleTarget?.res[k] ?? 0);
    const value = Math.max(0, Math.min(cap, (simple[side][k] ?? 0) + delta));
    setSimple({ ...simple, [side]: { ...simple[side], [k]: value } });
  };

  const submitDeal = () => {
    if (!target) return;
    if (!sum(give) || !sum(want)) return;
    fire({ type: 'tradeOffer', target: target.id, give, want }, `무역 → ${country(target.country).short}`);
    setGive(zero());
    setWant(zero());
  };

  /* v10.1 — 한 번에 1가지 자원만: 남은 한도·가격·최대 수량 */
  const mLeft = (k: ResourceKey) =>
    marketMode === 'buy'
      ? Math.max(0, marketLimitFor(k) - (me.marketBought[k] ?? 0))
      : Math.max(0, sellLeftFor(me.marketSold, k));
  const mCap = (k: ResourceKey) => (marketMode === 'buy' ? mLeft(k) : Math.max(0, Math.min(me.res[k], mLeft(k))));
  const mPrice = (k: ResourceKey) => (marketMode === 'buy' ? marketBuyPrice(game, me, k) : marketSellPrice(game, me, k));
  const maxQty = mCap(mKey);
  const qty = Math.max(0, Math.min(mQty, maxQty));
  const mCost = qty * mPrice(mKey);
  const marketOk = myTurn && qty > 0 && (marketMode === 'sell' || me.res.money >= mCost);

  const pickMarketRes = (k: ResourceKey) => {
    if (k === mKey) return;
    sfx.tap();
    setMKey(k);
    setMQty(1);
  };

  const switchMarketMode = (next: 'buy' | 'sell') => {
    if (next === marketMode) return;
    sfx.tap();
    setMarketMode(next);
    // 모드를 바꾸면 그 모드에서 거래할 수 있는 첫 자원을 고른다(없으면 그대로 → 실행 잠김)
    const k = GOODS.find((x) =>
      next === 'buy'
        ? marketLimitFor(x) - (me.marketBought[x] ?? 0) > 0
        : Math.min(me.res[x], sellLeftFor(me.marketSold, x)) > 0,
    );
    if (k) setMKey(k);
    setMQty(1);
  };

  /* 간편 화면 — 거래 후 내 자원 변화와 최초 교역 별 여부 */
  const sdDeltas = simple
    ? ORDER.filter((k) => (simple.give[k] ?? 0) > 0 || (simple.want[k] ?? 0) > 0).map((k) => {
        const g = simple.give[k] ?? 0;
        const w = simple.want[k] ?? 0;
        return { k, before: me.res[k], after: me.res[k] - g + w, diff: w - g };
      })
    : [];
  const sdPartner = simple ? me.partners.includes(simple.targetId) : false;
  const sdPartnerFull = me.partners.length >= RULES.stars.maxPartners;

  return (
    <Modal onClose={onClose} title="무역" center={false}>
      <div className="sheet-head">
        <div>
          {/* v10.3 — 지도에서 들어오면 그 나라 1:1 전용 제목 */}
          <h3 className={locked ? 'is-locked' : ''}>
            {locked ? (
              <>
                <CountryFlag id={locked.country} title={`${country(locked.country).short} 국기`} />{' '}
                {country(locked.country).short}
                {gwa(country(locked.country).short)} 무역
              </>
            ) : (
              '무역'
            )}
          </h3>
          <p>{locked ? '이 나라와 1:1 · 제안 1턴 · 응답 무료' : '제안 1턴 · 응답 무료 · 역제안 1회'}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {/* v11.2 — 상대가 이번 라운드 황금 항로 대상이면 상단에 금빛 배너로 혜택을 알린다 */}
      {goldenActive && tab === 'deal' && (
        <div className="golden-banner" role="status" aria-label="황금 항로 혜택">
          <RichText text="✨ 황금 항로 · 내가 먼저 제안해 성사 시 💰+1" size={14} />
        </div>
      )}

      {!locked && (
        <div className="tabs v101-tabs">
          <button type="button" className={tab === 'deal' ? 'is-on' : ''} onClick={() => setTab('deal')}>
            국가무역
          </button>
          <button type="button" className={tab === 'market' ? 'is-on' : ''} onClick={() => setTab('market')}>
            국제시장
          </button>
        </div>
      )}

      {tab === 'deal' ? (
        <>
          {shownRecs.length > 0 && (
            <div className="rec-list">
              <div className="inbox-head">추천 거래</div>
              {shownRecs.map((r) => {
                const o = playerOf(game, r.targetId);
                return (
                  <button
                    key={r.targetId}
                    type="button"
                    className="rec-card"
                    onClick={() => pickRec(r)}
                  >
                    <span className="rec-flag">
                      <CountryFlag id={o.country} title={`${country(o.country).short} 국기`} />
                    </span>
                    <span className="rec-main">
                      <b>
                        <ResText r={r.give} size={14} /> ↔ <ResText r={r.want} size={14} />
                      </b>
                      <em>{r.reason}</em>
                    </span>
                    <span className="rec-go">{simple?.targetId === r.targetId ? '선택됨' : '선택'}</span>
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'simple' && simple && simpleTarget ? (
            <>
              <NegoBlock game={game} me={me} target={simpleTarget} give={simple.give} want={simple.want} />
              <div className="sd-card">
                <div className="sd-target">
                  <span>
                    <CountryFlag id={simpleTarget.country} />
                  </span>
                  <b>{country(simpleTarget.country).short}</b>
                  <span>{gwa(country(simpleTarget.country).short)}의 교환</span>
                  {sdPartner ? (
                    <span className="sd-tag">이미 교역한 나라</span>
                  ) : sdPartnerFull ? (
                    <span className="sd-tag">신규 교역 별 소진</span>
                  ) : (
                    <span className="sd-star">
                      <ResourceIcon k="star" size={14} />+2 최초 교역
                    </span>
                  )}
                </div>
                <div className="sd-terms has-steps">
                  <div className="sd-col give">
                    <span>내가 주는 자원</span>
                    <div className="sd-steps">
                      {ORDER.filter((k) => (simple.give[k] ?? 0) > 0 || (simple.want[k] ?? 0) > 0).map((k) =>
                        (simple.give[k] ?? 0) > 0 ? (
                          <div key={k} className="sd-step">
                            <ResourceIcon k={k} size={16} />
                            <button
                              type="button"
                              aria-label={`${RESOURCE_LABEL[k].name} 주는 수량 줄이기`}
                              onClick={() => adjustSimple('give', k, -1)}
                            >
                              −
                            </button>
                            <b>{simple.give[k]}</b>
                            <button
                              type="button"
                              aria-label={`${RESOURCE_LABEL[k].name} 주는 수량 늘리기`}
                              disabled={(simple.give[k] ?? 0) >= me.res[k]}
                              onClick={() => adjustSimple('give', k, 1)}
                            >
                              +
                            </button>
                          </div>
                        ) : null,
                      )}
                      {!ORDER.some((k) => (simple.give[k] ?? 0) > 0) && <b className="is-empty">없음</b>}
                    </div>
                  </div>
                  <em>↔</em>
                  <div className="sd-col want">
                    <span>내가 받는 자원</span>
                    <div className="sd-steps">
                      {ORDER.filter((k) => (simple.give[k] ?? 0) > 0 || (simple.want[k] ?? 0) > 0).map((k) =>
                        (simple.want[k] ?? 0) > 0 ? (
                          <div key={k} className="sd-step">
                            <ResourceIcon k={k} size={16} />
                            <button
                              type="button"
                              aria-label={`${RESOURCE_LABEL[k].name} 받는 수량 줄이기`}
                              onClick={() => adjustSimple('want', k, -1)}
                            >
                              −
                            </button>
                            <b>{simple.want[k]}</b>
                            <button
                              type="button"
                              aria-label={`${RESOURCE_LABEL[k].name} 받는 수량 늘리기`}
                              disabled={(simple.want[k] ?? 0) >= simpleTarget.res[k]}
                              onClick={() => adjustSimple('want', k, 1)}
                            >
                              +
                            </button>
                          </div>
                        ) : null,
                      )}
                      {!ORDER.some((k) => (simple.want[k] ?? 0) > 0) && <b className="is-empty">없음</b>}
                    </div>
                  </div>
                </div>
                <div className="sd-deltas">
                  {sdDeltas.map((d) => (
                    <span key={d.k} className={`sd-delta ${d.diff > 0 ? 'up' : d.diff < 0 ? 'down' : ''}`}>
                      <ResourceIcon k={d.k} size={15} /> {d.before} → {d.after}
                      <i>
                        ({d.diff > 0 ? '+' : ''}
                        {d.diff})
                      </i>
                    </span>
                  ))}
                </div>
                <p className="sd-note">거래 후 내 자원 · 제안은 턴 1회</p>
              </div>

              <p className="hint-line">{tradeHint(game, me, simple.give, simple.want)}</p>
              <div className="sheet-cta is-row">
                <button type="button" className="btn btn-ghost" onClick={toManual}>
                  직접 조절
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!myTurn || (booking && reserveFull)}
                  onClick={submitSimple}
                >
                  {booking ? '무역 제안 예약하기' : '무역 제안 · 1턴'}
                </button>
              </div>
              <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
              {!myTurn && <p className="tiny-note">내 차례에만 제안 · 응답 무료</p>}
            </>
          ) : (
            <>
              {simple && (
                <button type="button" className="btn btn-quiet small sd-switch" onClick={() => setMode('simple')}>
                  추천 조건 보기
                </button>
              )}
              <div className={`field ${locked ? 'is-locked' : ''}`}>
                {!locked && (
                  <>
                    <label>상대</label>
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
                    onClick={() => setTargetId(o.id)}
                    title={demandLine(game, o)}
                  >
                    <span>
                      <CountryFlag id={o.country} title={`${country(o.country).short} 국기`} />
                    </span>
                    <b>{country(o.country).short}</b>
                    <em>
                      {ally ? '🤝' : REL_ICON[rel]}
                      {me.partners.includes(o.id) ? ' ✔' : ''}
                    </em>
                  </button>
                );
              })}
            </div>
                  </>
                )}
            {target && <p className="tiny-note">{demandLine(game, target)}</p>}
          </div>

          {target && (
            <div className="trade-board">
              <div className="tb-col">
                <div className="tb-head">
                  내가 주는 것{' '}
                  <span>
                    보유{' '}
                    {ORDER.map((k) => (
                      <span key={k} className="hk-item">
                        <ResourceIcon k={k} size={13} />
                        {me.res[k]}
                      </span>
                    ))}
                  </span>
                </div>
                {ORDER.map((k) => (
                  <div key={k} className="tb-row">
                    <span className="tb-res">
                      <ResourceIcon k={k} size={17} /> {RESOURCE_LABEL[k].name}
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
                    상대{' '}
                    {ORDER.map((k) => (
                      <span key={k} className="hk-item">
                        <ResourceIcon k={k} size={13} />
                        {target.res[k]}
                      </span>
                    ))}
                  </span>
                </div>
                {ORDER.map((k) => (
                  <div key={k} className="tb-row">
                    <span className="tb-res">
                      <ResourceIcon k={k} size={17} /> {RESOURCE_LABEL[k].name}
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

          {target && <NegoBlock game={game} me={me} target={target} give={give} want={want} />}
          <AfterPreview game={game} me={me} delta={deltaOf(give, want)} label="무역 성사" />
          <p className="hint-line">{tradeHint(game, me, give, want)}</p>
          <div className="sheet-cta">
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={!myTurn || !sum(give) || !sum(want) || (booking && reserveFull)}
              onClick={submitDeal}
            >
              {booking ? '무역 제안 예약하기' : '무역 제안 · 1턴'}
            </button>
          </div>
              <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
              {!myTurn && <p className="tiny-note">내 차례에만 제안 · 응답 무료</p>}
            </>
          )}
        </>
      ) : (
        <>
          <div className="seg market-seg v101-market-mode">
            <button type="button" className={marketMode === 'buy' ? 'on' : ''} onClick={() => switchMarketMode('buy')}>
              사기
            </button>
            <button type="button" className={marketMode === 'sell' ? 'on' : ''} onClick={() => switchMarketMode('sell')}>
              팔기
            </button>
          </div>
          <p className="v101-market-note">한 번에 1가지 자원만 · 1턴</p>
          <div className="v101-mres" role="radiogroup" aria-label="거래할 자원 1개 선택">
            {GOODS.map((k) => {
              const cap = mCap(k);
              const on = k === mKey;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`${RESOURCE_LABEL[k].name} ${marketMode === 'buy' ? '사기' : '팔기'} 선택 — 남은 한도 ${cap}`}
                  className={`v101-mres-btn ${on ? 'is-on' : ''}`}
                  disabled={cap <= 0 && !on}
                  onClick={() => pickMarketRes(k)}
                >
                  <span className="v101-mres-ic">
                    <ResourceIcon k={k} size={24} />
                  </span>
                  <b>{RESOURCE_LABEL[k].name}</b>
                  <span className="v101-mres-price">
                    <ResourceIcon k="money" size={13} />
                    {marketMode === 'buy' ? '−' : '+'}
                    {mPrice(k)}
                  </span>
                  <em>
                    {marketMode === 'buy' ? '한도' : `보유 ${me.res[k]} · 한도`} {cap}
                  </em>
                </button>
              );
            })}
          </div>
          <div className="v101-mqty">
            <span className="v101-mqty-lab">
              <ResourceIcon k={mKey} size={17} /> {RESOURCE_LABEL[mKey].name} {marketMode === 'buy' ? '사기' : '팔기'} 수량
            </span>
            <div className="v101-mqty-ctl">
              <button type="button" aria-label="수량 줄이기" disabled={qty <= 0} onClick={() => setMQty(Math.max(0, qty - 1))}>
                −
              </button>
              <b aria-live="polite">{qty}</b>
              <button type="button" aria-label="수량 늘리기" disabled={qty >= maxQty} onClick={() => setMQty(Math.min(maxQty, qty + 1))}>
                +
              </button>
              <button type="button" className="v101-mqty-max" disabled={maxQty <= 0} onClick={() => setMQty(maxQty)}>
                최대
              </button>
            </div>
          </div>
          <div className="market-total">
            {marketMode === 'buy' ? (
              <>
                <span>
                  {RESOURCE_LABEL[mKey].name} {qty}개 · <ResourceIcon k="money" size={15} />
                  {mCost}
                </span>
                <b className={me.res.money - mCost < 0 ? 'bad' : ''}>
                  결과 <ResourceIcon k="money" size={15} />
                  {me.res.money - mCost}
                </b>
              </>
            ) : (
              <>
                <span>
                  {RESOURCE_LABEL[mKey].name} {qty}개 · +<ResourceIcon k="money" size={15} />
                  {mCost}
                </span>
                <b>
                  결과 <ResourceIcon k="money" size={15} />
                  {me.res.money + mCost}
                </b>
              </>
            )}
          </div>
          <AfterPreview
            game={game}
            me={me}
            delta={
              marketMode === 'buy'
                ? ({ [mKey]: qty, money: -mCost } as Partial<Resources>)
                : ({ [mKey]: -qty, money: mCost } as Partial<Resources>)
            }
            label="시장"
          />
          <div className="sheet-cta">
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={!marketOk || (booking && reserveFull)}
              onClick={() => {
                fire(
                  marketMode === 'buy'
                    ? { type: 'market', buys: { [mKey]: qty }, sells: {} }
                    : { type: 'market', buys: {}, sells: { [mKey]: qty } },
                  `${RESOURCE_LABEL[mKey].name} ${qty}${marketMode === 'buy' ? ' 매수' : ' 매도'}`,
                );
                setMQty(1);
              }}
            >
              {booking
                ? `${RESOURCE_LABEL[mKey].name} ${qty}개 ${marketMode === 'buy' ? '매수' : '매도'} 예약하기`
                : marketMode === 'buy'
                  ? `${RESOURCE_LABEL[mKey].name} ${qty}개 사기 · 1턴`
                  : `${RESOURCE_LABEL[mKey].name} ${qty}개 팔기 · 1턴`}
            </button>
          </div>
          <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
          {!myTurn && <p className="tiny-note">내 차례에만 거래할 수 있어요</p>}
          {myTurn && marketMode === 'buy' && qty > 0 && me.res.money < mCost && (
            <p className="tiny-note">자금이 부족해요 — 수량을 줄여 주세요</p>
          )}
        </>
      )}
    </Modal>
  );
}

/* ───────────── 🎁 원조 ───────────── */

/** 원조 기본 묶음 — 기준(환산 가치 7)을 넘는 가장 작은 구성 */
function aidBundleFor(k: ResourceKey): Resources {
  return { ...zero(), [k]: Math.max(1, Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(k)))) };
}

export function AidSheet({ game, me, myTurn, onAction, onClose, booking = false, reserveFull = false, reserveNextRound = false, onReserve, lockedTarget }: BaseProps & { lockedTarget?: string | null }) {
  const others = otherPlayers(game, me.id);
  /** v7.3 — 원조는 동맹국끼리만. 동맹이 없으면 시트 안에서 외교로 안내한다 */
  const allies = others.filter((o) => isAllied(game, me.id, o.id));
  /** v10.3 — 지도 팝업 [원조]로만 들어온다: 그 나라 1:1 전용(대상 칩·제안/요청 전환·횟수 줄 숨김) */
  const locked = lockedTarget ? others.find((o) => o.id === lockedTarget) ?? null : null;
  const [mode, setMode] = useState<'offer' | 'request'>('offer');
  // 기본 상대는 '지금 바로 원조할 수 있는 동맹국' — 지도에서 누른 상대가 있으면 그 나라
  const [targetId, setTargetId] = useState(() => {
    // v10.2 — 지도 팝업에서 누른 나라가 있으면 동맹이 아니어도 그 나라로 열어 불가 사유를 보여 준다
    if (locked) return locked.id;
    return (allies.find((o) => aidPairAllowed(game, me, o)) ?? allies[0] ?? others[0])?.id ?? '';
  });
  const demands = tradeDemand(game, me);
  const offerKey: ResourceKey =
    ORDER.filter((k) => k !== 'food').sort((a, b) => me.res[b] - me.res[a])[0] ?? 'money';
  const requestKey: ResourceKey = demands.wants[0] ?? 'food';
  /** v10.3 — 처음 열었을 때 바로 제안할 수 있도록: 제공 모드는 내가 가장 많이 가진 자원으로
   *  기준(가치 7)을 넘는 수량을 채우되, 내 보유량을 넘지 않게 줄인다(예전엔 '보유보다 많음'으로 막혔다) */
  const offerBundle = (): Resources => {
    const q = Math.max(1, Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(offerKey))));
    return { ...zero(), [offerKey]: Math.max(0, Math.min(q, me.res[offerKey])) };
  };
  const [bundle, setBundle] = useState<Resources>(offerBundle);
  const target = game.players.find((p) => p.id === targetId) ?? others[0];
  const leader = [...game.players].sort((a, b) => b.stars - a.stars)[0];

  const switchMode = (next: 'offer' | 'request') => {
    if (next === mode) return;
    sfx.tap();
    setMode(next);
    setBundle(next === 'offer' ? offerBundle() : aidBundleFor(requestKey));
  };

  const worth = aidWorth(bundle);
  const qty = ORDER.reduce((s, k) => s + bundle[k], 0);
  const eligible = aidEligible(bundle);
  const giver = mode === 'offer' ? me : target;
  const capFor = (k: ResourceKey) => (mode === 'offer' ? me.res[k] : target?.res[k] ?? 0);
  const giveLeft = RULES.aid.maxGive - me.aidGiven;
  const takeLeft = RULES.aid.maxTake - me.aidTaken;
  /** 상대별 원조 가능 여부 — 동맹국 여부 + 재원조 쿨타임(v7.3) */
  const pairReason = target && !aidPairAllowed(game, me, target) ? aidPairReason(game, me, target) : '';
  const partnerMaxed = target ? target.aidGiven >= RULES.aid.maxGive : false;
  const pickOne = (k: ResourceKey) => {
    sfx.tap();
    const q = Math.max(1, Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(k))));
    // 빠른 선택은 그 자원만 기본 수량으로 채운다 — 다른 자원에 담아 둔 수량은 그대로 둔다(v7.0)
    setBundle((prev) => ({ ...prev, [k]: Math.min(q, capFor(k)) }));
  };

  const blockedReason = !myTurn
    ? '내 차례에만 원조'
    : allies.length === 0
      ? '동맹국만 원조 가능'
      : pairReason
        ? pairReason
        : mode === 'offer' && giveLeft <= 0
          ? `제공 한도(${RULES.aid.maxGive}회) 소진`
          : mode === 'request' && takeLeft <= 0
            ? `요청 한도(${RULES.aid.maxTake}회) 소진`
            : mode === 'request' && partnerMaxed
              ? '상대 제공 한도 소진'
              : !eligible
                ? `가치 ${RULES.aid.minValue} 이상 필요 (지금 ${worth})`
                : ORDER.some((k) => bundle[k] > capFor(k))
                  ? '보유보다 많음'
                  : '';

  return (
    <Modal onClose={onClose} title="원조" center={false}>
      <div className="sheet-head">
        <div>
          {/* v10.3 — 지도에서 들어오면 그 나라 1:1 전용 제목 */}
          <h3 className={locked ? 'is-locked' : ''}>
            {locked ? (
              <>
                <CountryFlag id={locked.country} title={`${country(locked.country).short} 국기`} />{' '}
                {country(locked.country).short}에게 원조
              </>
            ) : (
              '원조'
            )}
          </h3>
          <p>
            동맹끼리 · 주는 쪽 <b><ResourceIcon k="star" size={16} />+{RULES.aid.star}</b> · 1턴
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {!locked && (
        <>
          <div className="seg aid-seg">
            <button type="button" className={mode === 'offer' ? 'on' : ''} onClick={() => switchMode('offer')}>
              원조 제안 · 나 +1
            </button>
            <button type="button" className={mode === 'request' ? 'on' : ''} onClick={() => switchMode('request')}>
              원조 요청 · 상대 +1
            </button>
          </div>

          <div className="aid-counts">
            <span className={giveLeft <= 0 ? 'is-off' : ''}>제공 {me.aidGiven}/{RULES.aid.maxGive}</span>
            <span className={takeLeft <= 0 ? 'is-off' : ''}>요청 {me.aidTaken}/{RULES.aid.maxTake}</span>
            <span>같은 나라 {RULES.aid.cooldownRounds}R 뒤</span>
          </div>
        </>
      )}

      {allies.length === 0 && (
        <p className="aid-need-ally">동맹국 없음 — <b>외교</b>에서 먼저 동맹</p>
      )}

      {!locked && (
        <div className="field">
          <label>{mode === 'offer' ? '누구에게 줄까요' : '누구에게 요청할까요'}</label>
        <div className="rival-row">
          {others.map((o) => {
            const rel = relationship(game, me.id, o.id);
            const ally = isAllied(game, me.id, o.id);
            const used = me.aidPairs.includes(o.id);
            const last = me.aidLastRound?.[o.id];
            const readyAt = last !== undefined ? last + RULES.aid.cooldownRounds : 0;
            const cooling = ally && used && !aidPairAllowed(game, me, o);
            return (
              <button
                key={o.id}
                type="button"
                disabled={!ally}
                className={`rival ${o.id === targetId ? 'is-on' : ''} ${!ally ? 'is-off' : ''} ${
                  cooling ? 'is-used' : ''
                }`}
                style={{ ['--cc' as string]: country(o.country).color }}
                onClick={() => {
                  sfx.tap();
                  setTargetId(o.id);
                  // 대상이 바뀌어도 담아 둔 조합은 유지하고, 새 대상의 보유량까지만 줄인다
                  setBundle((prev) => {
                    const cap = mode === 'offer' ? me.res : o.res;
                    const next = { ...prev };
                    for (const k of ORDER) next[k] = Math.min(next[k], cap[k]);
                    return next;
                  });
                }}
                title={
                  !ally
                    ? '동맹국이 아닙니다 — 원조는 동맹국끼리만 주고받을 수 있습니다'
                    : cooling
                      ? `R${readyAt}부터 재원조할 수 있습니다`
                      : undefined
                }
              >
                <span>
                  <CountryFlag id={o.country} title={`${country(o.country).short} 국기`} />
                </span>
                <b>{country(o.country).short}</b>
                <em>
                  {o.id === leader?.id ? '👑' : REL_ICON[rel]}
                  {ally ? ' 🤝' : ' ✖'}
                  {cooling ? ` R${readyAt}~` : ''}
                </em>
              </button>
            );
          })}
        </div>
        </div>
      )}

      <div className="aid-pick">
        <span className="aid-pick-label">빠른 선택</span>
        {ORDER.map((k) => (
          <button
            key={k}
            type="button"
            className={`aid-chip ${bundle[k] > 0 ? 'is-on' : ''}`}
            disabled={capFor(k) < Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(k)))}
            onClick={() => pickOne(k)}
            aria-label={`${RESOURCE_LABEL[k].name} 원조 추천 수량`}
          >
            <ResourceIcon k={k} size={16} />{' '}
            {Math.max(1, Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(k))))}
          </button>
        ))}
      </div>

      <div className="aid-board">
        <div className="tb-col">
          <div className="tb-head">
            {mode === 'offer' ? '내가 주는 자원' : `${target ? country(target.country).short : '상대'}에게 요청할 자원`}{' '}
            {/* v8.1 — 요청 모드에서는 상대 보유량을 보여 준다(예전에는 내 보유량이 나왔다) */}
            <span>
              {mode === 'offer' ? '내 보유' : `${target ? country(target.country).short : '상대'} 보유`}{' '}
              {ORDER.map((k) => (
                <span key={k} className="hk-item">
                  <ResourceIcon k={k} size={13} />
                  {mode === 'offer' ? me.res[k] : target?.res[k] ?? 0}
                </span>
              ))}
            </span>
          </div>
          {ORDER.map((k) => (
            <div key={k} className="tb-row">
              <span className="tb-res">
                <ResourceIcon k={k} size={17} /> {RESOURCE_LABEL[k].name}
              </span>
              <Stepper
                label={`${RESOURCE_LABEL[k].name} 원조 수량`}
                value={bundle[k]}
                max={capFor(k)}
                onChange={(v) => {
                  // 스테퍼는 그 자원만 바꾼다 — 다른 자원에 담아 둔 수량을 지우지 않는다(v7.0)
                  setBundle((prev) => ({ ...prev, [k]: v }));
                }}
              />
            </div>
          ))}
        </div>
        <div className="aid-summary">
          <div>
            <span>원조 자원</span>
            <b>
              <ResText r={bundle} size={14} />
            </b>
          </div>
          <div>
            <span>시장 가치</span>
            <b className={eligible ? 'ok' : 'bad'}>
              {worth} / {RULES.aid.minValue} {eligible ? '✓ 충족' : '✗ 미달'}
            </b>
          </div>
          <div>
            <span>별</span>
            <b className="gold">
              {country(giver.country).short}{' '}
              <ResourceIcon k="star" size={14} />+{RULES.aid.star}
            </b>
          </div>
        </div>
      </div>

      <p className="tiny-note">
        {qty}개 · 가치 {worth} · {RULES.aid.minValue} 이상 (<ResourceIcon k="food" size={16} />4{' '}
        <ResourceIcon k="energy" size={16} />3 <ResourceIcon k="tech" size={16} />3 <ResourceIcon k="money" size={16} />7)
      </p>
      {target && <PersonaLine game={game} me={me} targetId={target.id} kind="aid" phase="offer" />}
      <AfterPreview
        game={game}
        me={me}
        delta={mode === 'offer' ? negRes(bundle) : bundle}
        label={mode === 'offer' ? '원조 제공' : '원조 요청'}
      />
      {blockedReason && <p className="hint-line is-warn">{blockedReason}</p>}

      <div className="sheet-cta is-row">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!!blockedReason || (booking && reserveFull)}
          onClick={() => {
            if (!target) return;
            const act: Action = mode === 'offer' ? { type: 'aidOffer', target: target.id, give: bundle } : { type: 'aidRequest', target: target.id, want: bundle };
            const label = `${mode === 'offer' ? '원조' : '원조 요청'} → ${country(target.country).short}`;
            if (booking) onReserve?.(act, label);
            else onAction(act);
          }}
        >
          {booking
            ? mode === 'offer'
              ? '원조 제안 예약하기'
              : '원조 요청 예약하기'
            : mode === 'offer'
              ? '원조 제안 · 1턴'
              : '원조 요청 · 1턴'}
        </button>
      </div>
      <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
    </Modal>
  );
}

/* ───────────── 발전 ───────────── */

export function DevSheet({ game, me, myTurn, onAction, onClose, booking = false, reserveFull = false, reserveNextRound = false, onReserve }: BaseProps) {
  const maxed = me.dev >= RULES.dev.max;
  const cost = devCost(game, me);
  const canPay = me.res.money >= cost.money && me.res.energy >= cost.energy && me.res.tech >= cost.tech;
  const def = country(me.country);
  const [pick, setPick] = useState<'energy' | 'tech'>(zaBonusPick(me));
  /** v8.0 Lv.3 전략 분기 — 다음 발전이 Lv.3이면 A/B를 고른다(기본 A) */
  const [branch, setBranch] = useState<'growth' | 'influence'>('growth');
  const atBranch = !maxed && me.dev + 1 === 3;
  const specialty: ResourceKey = me.country === 'ZA' ? pick : def.specialty;
  const qty = def.devQty ?? 1;
  // v8.1 — 남아공 고유 능력(⚡/🔬 선택)은 생산이 늘어나는 경우에만 고른다.
  //        Lv.3 경제 성장형(생산 +1)에서는 함께 고르고, 국제 영향력형(생산 없음)에서는 숨긴다.
  const zaPickVisible = me.country === 'ZA' && (!atBranch || branch === 'growth');
  const starGain = devStarReward(me.dev + 1) + (atBranch && branch === 'influence' ? 1 : 0);
  return (
    <Modal onClose={onClose} title="국가 발전">
      <span className="eyebrow">Development</span>
      <h3 style={{ marginTop: 6 }}>
        국가 발전 Lv.{me.dev} → {maxed ? 'MAX' : `Lv.${me.dev + 1}`}
      </h3>
      {/* v9.3 — 지금 건물 → 다음 단계 건물: 성장이 한눈에 보인다 */}
      <div className={`dev-grow ${maxed ? 'is-max' : ''}`} role="img" aria-label={maxed ? '건물 최고 단계' : `Lv.${me.dev} 건물에서 Lv.${me.dev + 1} 건물로 성장`}>
        <div className="dg-cell">
          <img src={buildingAsset(me.country, me.dev)} alt="" draggable={false} />
          <span>지금 Lv.{me.dev}</span>
        </div>
        {!maxed && (
          <>
            <span className="dg-arrow" aria-hidden>
              →
            </span>
            <div className="dg-cell is-next">
              <img
                src={buildingAsset(me.country, Math.min(RULES.dev.max, me.dev + 1))}
                alt=""
                draggable={false}
              />
              <span>다음 Lv.{me.dev + 1}</span>
            </div>
          </>
        )}
        <em>{def.specialtyLabel} 산업 단지</em>
      </div>
      <p>
        {maxed ? (
          <>
            최고 단계 · 별 최대 <b><ResourceIcon k="star" size={17} />{RULES.dev.maxStars}</b>
          </>
        ) : atBranch ? (
          <>
            <b>Lv.3</b> · <b>전략 분기</b> 선택 · 1턴
          </>
        ) : (
          <>
            즉시 <b><ResourceIcon k="star" size={17} />+{devStarReward(me.dev + 1)}</b> · 다음 라운드 특화 +{qty}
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
                <ResourceIcon k="money" size={16} />
                {cost.money} <ResourceIcon k="energy" size={16} />
                {cost.energy} <ResourceIcon k="tech" size={16} />
                {cost.tech}
              </b>
              <em className={canPay ? 'ok' : 'bad'}>{canPay ? '지불 가능' : '자원 부족'}</em>
            </div>
            {!atBranch && (
              <div className="dev-reward">
                <span>보상</span>
                <b>
                  <ResourceIcon k="star" size={15} /> +{starGain}
                </b>
                <span>
                  다음 라운드 <ResourceIcon k={specialty} size={16} />+{qty}
                </span>
              </div>
            )}
            {atBranch && (
              <div className="branch-pick" role="radiogroup" aria-label="Lv.3 전략 분기 선택">
                <p className="branch-lead">Lv.3 전략 분기 · 1회 선택</p>
                <button
                  type="button"
                  role="radio"
                  aria-checked={branch === 'growth'}
                  className={`branch-card ${branch === 'growth' ? 'is-on' : ''}`}
                  onClick={() => {
                    sfx.tap();
                    setBranch('growth');
                  }}
                >
                  <span className="bp-ico">
                    <UIIcon k="dev" size={22} />
                  </span>
                  <b>경제 성장형</b>
                  <em>
                    +{devStarReward(3)} · 다음 라운드 <ResourceIcon k={specialty} size={16} />+{qty}
                  </em>
                  <i>{Math.max(0, RULES.maxRounds - game.round + 1)}라운드 남음</i>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={branch === 'influence'}
                  className={`branch-card ${branch === 'influence' ? 'is-on' : ''}`}
                  onClick={() => {
                    sfx.tap();
                    setBranch('influence');
                  }}
                >
                  <span className="bp-ico">
                    <UIIcon k="diplomacy" size={22} />
                  </span>
                  <b>국제 영향력형</b>
                  <em>+{devStarReward(3) + 1} · 생산 증가 없음</em>
                  <i>즉시 ⭐+1</i>
                </button>
              </div>
            )}
            {zaPickVisible && (
              <>
                {atBranch && <p className="branch-lead">남아공 고유 능력 — 늘릴 자원을 함께 고르세요</p>}
                <div className="seg">
                  <button type="button" className={pick === 'energy' ? 'on' : ''} onClick={() => setPick('energy')}>
                    <ResourceIcon k="energy" size={15} /> 에너지 +1
                  </button>
                  <button type="button" className={pick === 'tech' ? 'on' : ''} onClick={() => setPick('tech')}>
                    <ResourceIcon k="tech" size={15} /> 기술 +1
                  </button>
                </div>
              </>
            )}
            {!atBranch && (
              <p className="tiny-note">{def.ability}</p>
            )}
          </>
        )}
        {maxed && <p className="hint-line">최고 단계 · 무역·계약·동맹으로 별을</p>}
      </div>
      {!maxed && (
        <AfterPreview
          game={game}
          me={me}
          delta={{ money: -cost.money, energy: -cost.energy, tech: -cost.tech }}
          label="발전"
        />
      )}

      <div className="sheet-cta">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!myTurn || maxed || !canPay || (booking && reserveFull)}
          onClick={() => {
            const act: Action = {
              type: 'dev',
              bonusPick: me.country === 'ZA' && (!atBranch || branch === 'growth') ? pick : undefined,
              branch: atBranch ? branch : undefined,
            };
            const label = atBranch
              ? branch === 'growth'
                ? '경제 성장형'
                : '국제 영향력형'
              : `발전 Lv.${me.dev + 1}`;
            if (booking) onReserve?.(act, label);
            else onAction(act);
          }}
        >
          {booking
            ? atBranch
              ? `${branch === 'growth' ? '경제 성장형' : '국제 영향력형'} 예약하기`
              : `발전 Lv.${me.dev + 1} 예약하기`
            : atBranch
              ? `${branch === 'growth' ? '경제 성장형' : '국제 영향력형'} · 1턴`
              : '발전 · 1턴'}
        </button>
      </div>
      <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
    </Modal>
  );
}

/* ───────────── 입찰 ───────────── */

export function BidSheet({ game, me, myTurn, onAction, onClose, booking = false, reserveFull = false, reserveNextRound = false, onReserve }: BaseProps) {
  const c = game.contract;
  const open = bidOpen(game);
  const submitted = c.submitted.includes(me.id);
  const myBid = c.bids[me.id] ?? 0;
  const stock = me.res[c.resource];
  /** v11.1 — 최소 입찰 수량보다 자원이 적으면 입찰 버튼을 비활성으로 두고 이유를 보여 준다 */
  const poor = stock < c.minBid;
  const [qty, setQty] = useState(Math.min(stock, Math.max(c.minBid, myBid || c.minBid)));
  const next = upcomingBidRound(game);
  const def = country(me.country);
  /* v11.5 — 입찰 준비 창: 실제 게임 흐름과 같은 식으로 다음 라운드 예상 보유량을 계산한다
   *  · settleRound: Math.max(0, 보유 − 이번 라운드 유지비) → startRound: 다음 라운드 생산(nextProductionOf)을 더한다 */
  const need = upkeepFor(game, me)[c.resource];
  const prod = nextProductionOf(game, me)[c.resource];
  const expected = Math.max(0, stock - need) + prod;
  const prepShort = expected < c.minBid;

  return (
    <Modal onClose={onClose} title={c.title} center={false}>
      <div className="sheet-head">
        <span style={{ fontSize: 34, lineHeight: 1 }}>
          <RichText text={c.icon} size={34} />
        </span>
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
            <ResourceIcon k={c.resource} size={16} /> {RESOURCE_LABEL[c.resource].name} · 최소 {c.minBid}개
          </b>
        </div>
        <div>
          <span>수주 보상</span>
          <b className="gold">
            <ResourceIcon k="star" size={15} /> +{c.reward}
          </b>
        </div>
        <div>
          <span>입찰 창구</span>
          <b>{open ? `R${game.round} 진행 중` : next ? `R${next}에 열림` : '종료'}</b>
        </div>
      </div>

      <div className="bid-tiebreak">
        <b>동률 순위</b>
        <span>수량 → 별 적은 나라 → 턴 순서</span>
      </div>

      {/* v11.5 — 사전 예고 중(!open)에는 아직 입찰이 없으니 빈 4개국 입찰 현황(— 목록)은 숨긴다 */}
      {open && (
        <div className="bid-list">
          {game.players.map((p) => {
            const done = c.submitted.includes(p.id);
            return (
              <div key={p.id} className={`bid-row ${p.id === me.id ? 'is-me' : ''}`}>
                <span>
                  <CountryFlag id={p.country} title={`${country(p.country).short} 국기`} />
                </span>
                <b>{country(p.country).short}</b>
                <span className="bid-bar">
                  <i style={{ width: done ? '100%' : '0%' }} />
                </span>
                <em>{done ? '🔒 입찰 완료' : '—'}</em>
              </div>
            );
          })}
        </div>
      )}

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
              보유 <ResourceIcon k={c.resource} size={15} />
              {stock}
            </span>
          </div>
          <AfterPreview game={game} me={me} delta={{ [c.resource]: -qty } as Partial<Resources>} label="입찰" />
          <p className="tiny-note">1회 한정 · 증액·취소 불가 · 라운드 끝 공개 · 낙찰 외 환불 · 탈취 보호</p>
          <div className="sheet-cta">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!myTurn || poor || qty < c.minBid || qty > stock || (booking && reserveFull)}
              onClick={() => {
                const act: Action = { type: 'bid', qty };
                if (booking) onReserve?.(act, `입찰 ${qty}개`);
                else onAction(act);
              }}
            >
              {booking ? `${qty}개 입찰 예약하기` : bidButtonLabel(myTurn, qty, poor, c.minBid)}
            </button>
          </div>
          <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
        </>
      )}

      {open && submitted && (
        <>
          <p className="hint-line">
            🔒 <ResourceIcon k={c.resource} size={17} /> {myBid}개 제출 · R{game.round} 공개
          </p>
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
            닫기
          </button>
        </>
      )}

      {!open && (
        <>
          <p className="hint-line">{next ? `다음 계약 R${next}` : '모든 계약 종료'}</p>
          {next && (
            <div className={`bid-prep ${prepShort ? 'is-short' : 'is-ok'}`} role="status">
              <div className="bp-main">
                <span>
                  <b>입찰 준비</b> — 다음 라운드 예상 <ResourceIcon k={c.resource} size={16} />{' '}
                  <b className="bp-expected">{expected}</b> / 최소 {c.minBid}개
                </span>
              </div>
              <div className="bp-calc">
                <span>
                  보유 <b>{stock}</b> − 유지비 <b>{need}</b> + 생산 <b>{prod}</b> = 다음 라운드 <b>{expected}개</b>
                </span>
                <em>{prepShort ? `${c.minBid - expected}개 더 필요` : '최소 수량 충족'}</em>
              </div>
            </div>
          )}
          <p className="tiny-note">
            <CountryFlag id={def.id} /> {def.short} 특화 <ResourceIcon k={def.specialty} size={17} />{' '}
            {RESOURCE_LABEL[def.specialty].name}
          </p>
          <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
            닫기
          </button>
        </>
      )}
    </Modal>
  );
}

/* ───────────── 동맹·배신 (v6.3 최대 2개국) ───────────── */

export function AllianceSheet({
  game,
  me,
  myTurn,
  onAction,
  onClose,
  booking = false,
  reserveFull = false,
  reserveNextRound = false,
  onReserve,
  initialTarget,
  lockedTarget,
}: BaseProps & { initialTarget?: string | null; lockedTarget?: string | null }) {
  /** v11.6 — 예약 모드면 실행 대신 대기열에 넣는다 */
  const fire = (a: Action, label: string) => {
    if (booking) {
      onReserve?.(a, label);
      return;
    }
    onAction(a);
  };
  const others = otherPlayers(game, me.id);
  const [confirm, setConfirm] = useState<null | { kind: 'betray'; id: string }>(null);
  const allies = alliesOf(game, me);
  const slotsFull = allies.length >= RULES.alliance.max;
  const maxBetrayRound = game.round >= game.maxRounds;
  /**
   * v10.2 — 지도 팝업에서 특정 나라로 열면 그 나라 확인 패널을 맨 먼저 띄운다.
   *  · 동맹국이면 바로 [배신 확인] · 아직 동맹이 아니면 바로 [동맹 제안 확인]
   * v10.3 — 지도 팝업으로만 `lockedTarget`이 들어온다. 그때는 그 나라 카드만 남기고
   *          아래 전체 외교 목록(동맹 자리·타국 목록·보복)을 모두 숨긴다.
   */
  const focusId = lockedTarget ?? initialTarget ?? null;
  const lockName = lockedTarget ? others.find((o) => o.id === lockedTarget) ?? null : null;
  const [focus, setFocus] = useState<{ id: string; mode: 'offer' | 'betray' } | null>(() => {
    if (!focusId) return null;
    const p = others.find((o) => o.id === focusId);
    if (!p) return null;
    return { id: p.id, mode: (me.allyIds ?? []).includes(p.id) ? 'betray' : 'offer' };
  });
  const focusPlayer = focus ? others.find((o) => o.id === focus.id) ?? null : null;
  const focusIsAlly = !!focusPlayer && isAllied(game, me.id, focusPlayer.id);
  /** 1:1 전용 모드 — 지도에서 들어와 그 나라 카드만 보여 준다 */
  const locked = !!lockName;
  const closeFocus = () => {
    if (locked) onClose();
    else setFocus(null);
  };

  const focusPanel = (() => {
    if (!focus || !focusPlayer) return null;
    const f = focusPlayer;
    const short = country(f.country).short;
    const sp = country(f.country).specialty;
    if (focus.mode === 'betray' && focusIsAlly) {
      const cap = betrayCapFor(sp);
      const steal = Math.min(cap, f.res[sp]);
      const penalty = Math.abs(RULES.betray.penalty);
      return (
        <div className="ally-focus is-betray" role="region" aria-label={`${short} 배신 확인`}>
          <b className="af-title">
            <UIIcon k="betray" size={18} /> <CountryFlag id={f.country} title={`${short} 국기`} /> {short} 배신?
          </b>
          {maxBetrayRound ? (
            <p className="af-warn">마지막 라운드에는 배신할 수 없습니다.</p>
          ) : (
            <span>
              특화 <ResourceIcon k={sp} size={16} /> 최대 {cap} 탈취 · 동맹 소멸 · {RULES.alliance.noAllyRounds}R 재동맹 금지
              {me.betrayCount === 0 ? ' · 첫 배신 감점 없음' : ` · ${me.betrayCount + 1}번째 ⭐−${penalty}`}
            </span>
          )}
          <span className="tiny-note">
            지금 <ResourceIcon k={sp} size={15} />
            {steal}개 탈취
          </span>
          <div className="row">
            <button type="button" className="btn btn-quiet" onClick={closeFocus}>
              취소
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!myTurn || maxBetrayRound || (booking && reserveFull)}
              onClick={() => {
                setFocus(null);
                fire({ type: 'betray', target: f.id }, `배신 → ${short}`);
              }}
            >
              {maxBetrayRound ? '마지막 라운드 배신 불가' : booking ? '배신 예약하기' : '배신 · 1턴'}
            </button>
          </div>
        </div>
      );
    }
    // 동맹 제안 확인
    const rel = relationship(game, me.id, f.id);
    const taken = (f.allyIds ?? []).length >= RULES.alliance.max;
    const blocked = game.relations[`${[me.id, f.id].sort().join('|')}` as string]?.noAllyUntil ?? 0;
    const slot = allies.length;
    const offerable = canOfferAlly({ myTurn, mine: false, blockedUntil: blocked, round: game.round, taken, slotsFull });
    const bonus = allianceBonusFor(sp, slot);
    const sign = allianceSignBonus(sp, slot);
    return (
      <div className="ally-focus is-offer" role="region" aria-label={`${short} 동맹 제안 확인`}>
        <b className="af-title">
          <UIIcon k="diplomacy" size={18} /> <CountryFlag id={f.country} title={`${short} 국기`} /> {short}
          {gwa(short)} 동맹 제안
        </b>
        <span>
          특화 <ResourceIcon k={sp} size={16} /> 매 라운드 +{bonus}
          {slot > 0 ? ` · 즉시 +${sign}` : ''} · 첫 동맹 <ResourceIcon k="star" size={15} />+{RULES.alliance.firstStar}
        </span>
        <span className="tiny-note">
          {REL_ICON[rel]} · {allyNeedReason(me, sp)}
          {taken ? ' · 상대 자리 없음' : ''}
          {slotsFull ? ' · 내 자리 꽉 참' : ''}
          {blocked >= game.round ? ` · R${blocked + 1}부터` : ''}
        </span>
        {locked && <PersonaLine game={game} me={me} targetId={f.id} kind="alliance" phase="offer" />}
        <div className="row">
          <button type="button" className="btn btn-quiet" onClick={closeFocus}>
            취소
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!offerable || (booking && reserveFull)}
            onClick={() => {
              setFocus(null);
              fire({ type: 'allianceOffer', target: f.id }, `동맹 → ${short}`);
            }}
          >
            {offerable
              ? booking
                ? '동맹 제안 예약하기'
                : '동맹 제안 · 1턴'
              : allyOfferLabel({ mine: false, blockedUntil: blocked, round: game.round, taken, slotsFull })}
          </button>
        </div>
        <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
      </div>
    );
  })();

  return (
    <Modal onClose={onClose} title="외교" center={false}>
      <div className="sheet-head">
        <div>
          {/* v10.3 — 지도에서 들어오면 그 나라 1:1 전용 제목 */}
          <h3 className={locked ? 'is-locked' : ''}>
            {locked && lockName ? (
              <>
                <CountryFlag id={lockName.country} title={`${country(lockName.country).short} 국기`} />{' '}
                {country(lockName.country).short}
                {focus?.mode === 'betray' && focusIsAlly ? ' 배신' : `${gwa(country(lockName.country).short)} 동맹`}
              </>
            ) : (
              '동맹 · 배신'
            )}
          </h3>
          <p>
            {locked && lockName ? (
              focus?.mode === 'betray' && focusIsAlly ? (
                <>
                  동맹 해지 · 특화 탈취 · <b><ResourceIcon k="star" size={16} />1턴</b>
                </>
              ) : (
                <>
                  이 나라와 1:1 · 제안 1턴 · 첫 동맹 <b><ResourceIcon k="star" size={16} />+{RULES.alliance.firstStar}</b>
                </>
              )
            ) : (
              <>
                최대 {RULES.alliance.max}국 · 매 라운드 특화 +{RULES.alliance.productionBonus}(자금 +{RULES.alliance.moneyBonus}) · 첫 동맹{' '}
                <b><ResourceIcon k="star" size={16} />+{RULES.alliance.firstStar}</b>
              </>
            )}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {focusPanel}

      {!locked && (
        <>
      {(me.retaliationChoices ?? []).map((choice) => {
        const betrayer = playerOf(game, choice.betrayerId);
        return (
          <div key={choice.betrayerId} className="betray-box" style={{ marginBottom: 10 }}>
            <b>
              ⚔️ 보복 기회 — <CountryFlag id={betrayer.country} />{' '}
              {country(betrayer.country).short}에게 배신당했습니다
            </b>
            <span>
              보복 1턴 · 배신국 특화 −{RULES.retaliation.prodPenalty} · {RULES.alliance.noAllyRounds}라운드 동맹 금지
            </span>
            {myTurn && !booking ? (
              <div className="row">
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => onAction({ type: 'retaliate', yes: false, target: choice.betrayerId })}
                >
                  넘어간다
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => onAction({ type: 'retaliate', yes: true, target: choice.betrayerId })}
                >
                  {country(betrayer.country).short} 보복 (1턴)
                </button>
              </div>
            ) : (
              <p className="tiny-note">내 다음 차례에 보복할지 결정할 수 있습니다.</p>
            )}
          </div>
        );
      })}

      <div className="ally-slots">
        {Array.from({ length: RULES.alliance.max }).map((_, i) => {
          const a = allies[i];
          if (!a) {
            return (
              <div key={`slot-${i}`} className="ally-slot is-empty">
                <span className="as-badge">{i + 1}</span>
                <b>빈 동맹 자리</b>
                <em>{`특화 +${RULES.alliance.productionBonus} · 자금 특화 +${RULES.alliance.moneyBonus}`}</em>
              </div>
            );
          }
          const sp = country(a.country).specialty;
          const bonus = allianceBonusFor(sp, i);
          const sign = allianceSignBonus(sp, i);
          return (
            <div key={a.id} className={`ally-card is-slot ${focus?.id === a.id ? 'is-focus' : ''}`}>
              <div className="ac-top">
                <span className="as-badge">{i + 1}</span>
                <span>
                  <CountryFlag id={a.country} title={`${country(a.country).short} 국기`} />
                </span>
                <b>{country(a.country).name}</b>
                <em>동맹 R{me.allySince?.[a.id] ?? game.round}</em>
              </div>
              <p>
                특화 <ResourceIcon k={sp} size={17} /> 즉시 +{sign} · 매 라운드 +{bonus}
              </p>
              <p className="tiny-note">
                보유 <ResourceIcon k={sp} size={16} />
                {a.res[sp]} · 탈취 최대 {betrayCapFor(sp)}
              </p>
              {confirm === null && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={!myTurn || maxBetrayRound}
                    onClick={() => setConfirm({ kind: 'betray', id: a.id })}
                  >
                    {maxBetrayRound
                      ? '마지막 라운드 배신 불가'
                      : me.betrayCount > 0
                        ? `배신 (${me.betrayCount + 1}번째 ⭐−${Math.abs(RULES.betray.penalty)})`
                        : '배신'}
                  </button>
                </div>
              )}
              {confirm?.kind === 'betray' && confirm.id === a.id && (
                <div className="betray-box">
                  <b>🗡️ {country(a.country).short} 배신?</b>
                  <span>
                    특화 <ResourceIcon k={sp} size={16} /> 최대 {betrayCapFor(sp)} 탈취 · 동맹 소멸 ·{' '}
                    {RULES.alliance.noAllyRounds}R 재동맹 금지
                    {me.betrayCount === 0
                      ? ' · 첫 배신 감점 없음'
                      : ` · ${me.betrayCount + 1}번째 ⭐−${Math.abs(RULES.betray.penalty)}`}
                  </span>
                  <span className="tiny-note">
                    지금 <ResourceIcon k={sp} size={16} />
                    {Math.min(betrayCapFor(sp), a.res[sp])}개 탈취
                  </span>
                  <div className="row">
                    <button type="button" className="btn btn-quiet" onClick={() => setConfirm(null)}>
                      취소
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={!myTurn || (booking && reserveFull)}
                      onClick={() => fire({ type: 'betray', target: a.id }, `배신 → ${country(a.country).short}`)}
                    >
                      {booking ? '배신 예약하기' : '배신 · 1턴'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="persona-list">
        {others.map((o) => (
          <PersonaLine
            key={o.id}
            game={game}
            me={me}
            targetId={o.id}
            kind="alliance"
            phase="offer"
            compact
          />
        ))}
      </div>

      <div className="target-list">
        {others.map((o) => {
          const rel = relationship(game, me.id, o.id);
          const taken = (o.allyIds ?? []).length >= RULES.alliance.max;
          const blocked = game.relations[`${[me.id, o.id].sort().join('|')}` as string]?.noAllyUntil ?? 0;
          const sp = country(o.country).specialty;
          const mine = (me.allyIds ?? []).includes(o.id);
          const slot = allies.length;
          // v8.2 — 재동맹 금지·자리 없음도 '누를 수 없는 카드'로 흐리게 표시하고, 버튼 문구로 이유를 보여 준다
          const offerable = canOfferAlly({ myTurn, mine, blockedUntil: blocked, round: game.round, taken, slotsFull });
          const bonus = allianceBonusFor(sp, slot);
          const sign = allianceSignBonus(sp, slot);
          return (
            <div
              key={o.id}
              className={`target-card ${!offerable && !mine ? 'is-off' : ''} ${mine ? 'is-mine' : ''}`}
            >
              <span className="tc-flag">
                <CountryFlag id={o.country} title={`${country(o.country).short} 국기`} />
              </span>
              <span className="tc-main">
                <b>{country(o.country).name}</b>
                <em>
                  {REL_ICON[rel]} <ResourceIcon k="star" size={13} />
                  {o.stars} · 특화 <ResourceIcon k={sp} size={14} /> +{bonus}
                  {slot > 0 ? ` (즉시 +${sign})` : ''}
                  {mine ? ' · 동맹 중' : ''}
                  {taken && !mine ? ' · 자리 없음' : ''}
                  {(o.allyIds ?? []).length ? ` · 🤝${o.allyIds.length}` : ''}
                  {blocked >= game.round ? ` · R${blocked + 1}부터` : ''}
                </em>
                <span className="tc-why">
                  <ResourceIcon k={sp} size={13} /> {slot === 0 ? `매 라운드 +${bonus}` : `매 라운드 +${bonus} · 즉시 +${sign}`} ·{' '}
                  {allyNeedReason(me, sp)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!offerable || (booking && reserveFull)}
                onClick={() => fire({ type: 'allianceOffer', target: o.id }, `동맹 → ${country(o.country).short}`)}
              >
                {offerable && booking
                  ? '동맹 제안 예약하기'
                  : allyOfferLabel({ mine, blockedUntil: blocked, round: game.round, taken, slotsFull })}
              </button>
            </div>
          );
        })}
      </div>
      <ReserveFoot booking={booking} full={reserveFull} nextRound={reserveNextRound} />
      <p className="tiny-note">동맹 제안 1턴 · 거절돼도 턴 소모</p>
        </>
      )}
      {locked && (
        <p className="tiny-note">
          {focus?.mode === 'betray' && focusIsAlly ? '배신은 1턴 · 되돌릴 수 없습니다' : '이 나라와 1:1 · 제안 1턴 · 거절돼도 턴 소모'}
        </p>
      )}
    </Modal>
  );
}


/* ───────────── AI 즉시 협상 (무역·동맹) ───────────── */

/**
 * AI가 나에게 건 제안, 또는 내 제안에 AI가 역제안한 조건.
 * 응답(수락·역제안 1회·거절)은 턴을 쓰지 않는다 — 결정 전에는 다른 행동을 할 수 없다.
 */
export function DealSheet({
  game,
  me,
  onAction,
}: {
  game: GameState;
  me: Player;
  onAction: (a: Action) => void;
}) {
  const deal = game.pendingDeal;
  const [mode, setMode] = useState<'view' | 'counter'>('view');
  const [give, setGive] = useState<Resources>(zero());
  const [want, setWant] = useState<Resources>(zero());
  if (!deal || deal.toId !== me.id) return null;

  const from = playerOf(game, deal.fromId);
  const isTrade = deal.kind === 'trade';
  const isAid = deal.kind === 'aid';
  const canCounter = isTrade && deal.counterLeft > 0;
  const aidBundle = deal.aidKind === 'offer' ? deal.give : deal.want;
  /* v11.3 — 내가 내줄 자원(무역 want · 원조 요청 want)이 모자라면 [수락]을 비활성하고 '자원 부족'을 보여 준다 */
  const payCost: Partial<Resources> | null = isTrade || (isAid && deal.aidKind === 'request') ? deal.want ?? {} : null;
  const canAccept = !payCost || canPay(me, payCost);
  const payShort = !canAccept && payCost ? ORDER.filter((k) => me.res[k] < (payCost[k] ?? 0)) : [];
  const shortFrom = country(from.country).short;
  // v10.2 — 제목은 [상대국 무역 제안 / 역제안] 한 줄로. 영문 eyebrow·장황한 설명은 걷어 낸다
  const title = isTrade
    ? `${shortFrom} ${deal.chain > 0 ? '역제안' : '무역 제안'}`
    : isAid
      ? `${shortFrom} ${deal.aidKind === 'offer' ? '원조 제안' : '원조 요청'}`
      : `${shortFrom} 동맹 제안`;
  // 역제안 코멘트 — 있으면 간결한 1줄로만 (일반 제안 note는 엔진이 빈 문자열로 둔다)
  const note = deal.note || '';

  const startCounter = () => {
    sfx.tap();
    setGive({ ...zero(), ...deal.want });
    setWant({ ...zero(), ...deal.give });
    setMode('counter');
  };
  const hint = tradeHint(game, me, give, want);

  return (
    <Modal onClose={() => {}} title={deal.chain > 0 ? '역제안' : isTrade ? '무역 제안' : isAid ? '원조 협상' : '동맹 제안'} center>
      <h3 className="deal-title">
        <CountryFlag id={from.country} /> <RichText text={title} size={18} />
      </h3>
      <PersonaLine
        game={game}
        me={me}
        targetId={from.id}
        kind={isAid ? 'aid' : isTrade ? 'trade' : 'alliance'}
        phase="incoming"
      />

      {mode === 'view' ? (
        <>
          {isAid ? (
            <div className="deal-terms">
              <div>
                <span>{deal.aidKind === 'offer' ? '내가 받는 자원' : '내가 주는 자원'}</span>
                <b>
                  <ResText r={aidBundle} />
                </b>
              </div>
              <em>↔</em>
              <div>
                <span>별</span>
                <b className="gold">
                  {deal.aidKind === 'offer' ? `${shortFrom} ⭐+${RULES.aid.star}` : `내 ⭐+${RULES.aid.star}`}
                </b>
              </div>
            </div>
          ) : isTrade ? (
            <>
              <div className="deal-terms">
                <div>
                  <span>
                    {shortFrom}
                    {subject(shortFrom)} 주는 것
                  </span>
                  <b>
                    <ResText r={deal.give ?? {}} />
                  </b>
                </div>
                <em>↔</em>
                <div>
                  <span>내가 주는 것</span>
                  <b>
                    <ResText r={deal.want ?? {}} />
                  </b>
                </div>
              </div>
              {note && (
                <p className="hint-line deal-note">
                  <RichText text={note} size={14} />
                </p>
              )}
            </>
          ) : (
            <>
              <div className="deal-terms">
                <div>
                  <span>체결 즉시</span>
                  <b>
                    <ResourceIcon k={country(from.country).specialty} size={15} /> +
                    {allianceSignBonus(country(from.country).specialty, me.allyIds.length)} ↔{' '}
                    <ResourceIcon k={country(me.country).specialty} size={15} /> +
                    {allianceSignBonus(country(me.country).specialty, from.allyIds.length)}
                  </b>
                </div>
                <em>🤝</em>
                <div>
                  <span>첫 동맹 보너스</span>
                  <b>
                    {me.firstAllianceDone ? (
                      '이미 받음'
                    ) : (
                      <>
                        <ResourceIcon k="star" size={15} /> +{RULES.alliance.firstStar}
                      </>
                    )}
                  </b>
                </div>
              </div>
            </>
          )}

          {!canAccept && payCost && (
            <p className="hint-line deal-short" role="alert">
              <b>자원 부족</b> —{' '}
              {payShort.map((k) => (
                <span key={k} className="ds-item">
                  <ResourceIcon k={k} size={14} />
                  {RESOURCE_LABEL[k].name} {me.res[k]}/{payCost[k] ?? 0}
                </span>
              ))}{' '}
              · 수락할 수 없습니다
            </p>
          )}
          <div className="sheet-cta is-row">
            <button type="button" className="btn btn-quiet" onClick={() => onAction({ type: 'dealReject' })}>
              거절
            </button>
            {canCounter && (
              <button type="button" className="btn btn-ghost" onClick={startCounter}>
                역제안
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canAccept}
              title={canAccept ? undefined : '자원 부족 — 내줄 자원이 모자랍니다'}
              aria-label={canAccept ? undefined : '자원 부족 — 수락할 수 없습니다'}
              onClick={() => onAction({ type: 'dealAccept' })}
            >
              수락
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="trade-board">
            <div className="tb-col">
              <div className="tb-head">
                내가 주는 것{' '}
                <span>
                  보유{' '}
                  {ORDER.map((k) => (
                    <span key={k} className="hk-item">
                      <ResourceIcon k={k} size={13} />
                      {me.res[k]}
                    </span>
                  ))}
                </span>
              </div>
              {ORDER.map((k) => (
                <div key={k} className="tb-row">
                  <span className="tb-res">
                    <ResourceIcon k={k} size={17} /> {RESOURCE_LABEL[k].name}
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
                  상대{' '}
                  {ORDER.map((k) => (
                    <span key={k} className="hk-item">
                      <ResourceIcon k={k} size={13} />
                      {from.res[k]}
                    </span>
                  ))}
                </span>
              </div>
              {ORDER.map((k) => (
                <div key={k} className="tb-row">
                  <span className="tb-res">
                    <ResourceIcon k={k} size={17} /> {RESOURCE_LABEL[k].name}
                  </span>
                  <Stepper
                    label={`${RESOURCE_LABEL[k].name} 받기`}
                    value={want[k]}
                    max={Math.max(from.res[k], want[k])}
                    onChange={(v) => setWant({ ...want, [k]: v })}
                  />
                </div>
              ))}
            </div>
          </div>
          <p className="hint-line">{hint}</p>
          <div className="sheet-cta is-row">
            <button type="button" className="btn btn-quiet" onClick={() => setMode('view')}>
              취소
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!sum(give) || !sum(want)}
              onClick={() => onAction({ type: 'dealCounter', give, want })}
            >
              역제안 보내기
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ───────────── 자원 상세 (v6.4) ───────────── */

/* ───────────── v9.1 AI 지도자 대사 · 행동 미리보기 ───────────── */

/**
 * 협상 창의 AI 지도자 한 마디 — 성향 라벨과 함께 표시한다.
 * 문장은 data/aiPersona가 엔진 상태(관계·교역 횟수·배신·순위)만으로 만든다.
 */
export function PersonaLine({
  game,
  me,
  targetId,
  kind,
  phase,
  reason,
  memory,
  compact,
}: {
  game: GameState;
  me: Player;
  targetId: string;
  kind: 'trade' | 'alliance' | 'aid';
  phase: 'offer' | 'incoming' | 'accepted' | 'refused' | 'counter' | 'blocked';
  reason?: string;
  /** v11.0 — 이번 판정에 실제로 작동한 외교 기억(엔진 event.data.memory) */
  memory?: DipMemoryKind;
  compact?: boolean;
}) {
  const text = useMemo(
    () => personaLine(game, me, targetId, { kind, phase, reason, memory }),
    // v10.1 — 같은 라운드·같은 협상 단계에서는 문장을 고정한다(수량 +/- 리렌더에도 대사가 바뀌지 않게)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game.round, me.id, targetId, kind, phase, reason, memory],
  );
  if (!text) return null;
  const p = playerOf(game, targetId);
  // v9.3 — 실제 사람 상대(온라인 2~4인)에게는 자동 생성 AI 대사를 붙이지 않는다.
  //        엔진이 만든 대사는 AI 지도자의 말투이므로, 사람의 말처럼 보이면 안 된다.
  if (!p.isAI) return null;
  const def = country(p.country);
  const persona = personaFor(p);
  return (
    <div className={`persona-line ${compact ? 'is-compact' : ''}`} data-country={p.country}>
      <span className="pl-flag">
        <CountryFlag id={p.country} title={`${def.short} 국기`} />
      </span>
      <span className="pl-body">
        <b>
          {def.short} <em>{persona.label}</em>
        </b>
        <span className="pl-text">
          “<RichText text={text} size={14} />”
        </span>
      </span>
    </div>
  );
}

/**
 * 행동 전/후 미리보기 — `🧪 7 → 4`와 이번 라운드 유지비 충족 여부를 한 블록에.
 * 버튼을 누르기 전에만 보이며, 행동을 막지는 않는다.
 */
function AfterPreview({
  game,
  me,
  delta,
  label,
  onlyUpkeep,
}: {
  game: GameState;
  me: Player;
  delta: Partial<Resources>;
  label: string;
  onlyUpkeep?: boolean;
}) {
  const rows = previewRows(me.res, delta);
  const after = upkeepAfter(game, me, delta);
  const needKeys = ORDER.filter((k) => after.need[k] > 0);
  return (
    <div className="after-preview" role="note" aria-label={`${label} 후 자원 미리보기`}>
      <div className="ap-head">
        <b>{label} 후 내 자원</b>
        <em className={`ap-upkeep ${after.ok ? 'is-ok' : 'is-bad'}`}>
          유지비 {after.ok ? '충족' : (
            <>
              부족{' '}
              {after.short.map((k) => (
                <ResourceIcon key={k} k={k} size={14} />
              ))}
            </>
          )}
        </em>
      </div>
      {!onlyUpkeep && (
        <div className="ap-rows">
          {rows.length ? (
            rows.map((r) => (
              <span key={r.key} className={`ap-row ${r.diff < 0 ? 'is-down' : 'is-up'}`} data-res={r.key}>
                <ResourceIcon k={r.key} size={16} /> {r.before} → {r.after}{' '}
                <i>
                  ({r.diff > 0 ? '+' : ''}
                  {r.diff})
                </i>
              </span>
            ))
          ) : (
            <span className="ap-row is-none">자원 변화 없음</span>
          )}
        </div>
      )}
      <p className="ap-need">
        이번 라운드 유지비{' '}
        {needKeys.length ? (
          needKeys.map((k) => (
            <span key={k} className="nu-item">
              <ResourceIcon k={k} size={14} />
              {after.need[k]}
            </span>
          ))
        ) : (
          '없음'
        )}
      </p>
    </div>
  );
}


export function ResourceSheet({ game, me, onClose }: { game: GameState; me: Player; onClose: () => void }) {
  const pv = upkeepPreview(game, me);
  /** v11.3 — 부족 자원 수에 따른 실제 별 감점(1~2종 ⭐−1 · 3종 이상 ⭐−2) */
  const shortN = pv.rows.filter((r) => r.gap > 0).length;
  const Needy = ({ cost }: { cost: { money: number; food: number; energy: number; tech: number } }) => (
    <>
      {ORDER.filter((k) => cost[k] > 0).map((k) => (
        <span key={k} className="nu-item">
          <ResourceIcon k={k} size={14} />
          {cost[k]}
        </span>
      ))}
    </>
  );
  return (
    <Modal onClose={onClose} title="자원 상세" center={false}>
      <div className="sheet-head">
        <div>
          <h3>자원 상세</h3>
          <p>
            유지비 <b><Needy cost={pv.need} /></b> · 가치 {pv.value}
            {pv.next ? (
              <>
                {' '}
                · 다음 <Needy cost={pv.next} />
              </>
            ) : (
              ' · 마지막'
            )}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <div className="res-table">
        <div className="rt-head">
          <span>자원</span>
          <span>보유</span>
          <span>생산</span>
          <span>이번 유지비</span>
          <span>다음</span>
        </div>
        {pv.rows.map((r) => (
          <div key={r.key} className={`rt-row ${r.gap > 0 ? 'is-short' : ''}`}>
            <span className="rt-name">
              <ResourceIcon k={r.key} size={16} /> {RESOURCE_LABEL[r.key].name}
            </span>
            <b>{r.have}</b>
            <em>{r.prod > 0 ? `+${r.prod}` : '0'}</em>
            <em className={r.gap > 0 ? 'bad' : ''}>
              {r.need > 0 ? `−${r.need}` : '—'}
              {r.gap > 0 && <i className="rt-gap"> ({r.gap} 부족)</i>}
            </em>
            <em className={pv.next && r.next > r.need ? 'rt-up' : ''}>
              {pv.next ? (r.next > 0 ? `${r.next}` : '—') : ''}
              {pv.next && r.next > r.need ? ' ▲' : ''}
            </em>
          </div>
        ))}
      </div>

      <div className="res-summary">
        <div>
          <span>정산 후</span>
          <b className={pv.rows.some((r) => r.gap > 0) ? 'bad' : 'ok'}>
            {pv.rows.some((r) => r.gap > 0) ? (
              <>
                {pv.rows
                  .filter((r) => r.gap > 0)
                  .map((r) => (
                    <ResourceIcon key={r.key} k={r.key} size={14} />
                  ))}{' '}
                부족 ⭐−{Math.abs(upkeepFailStar(shortN))}
              </>
            ) : (
              '유지비 충족'
            )}
          </b>
        </div>
        <div>
          <span>다음 라운드 +</span>
          <b>
            {pv.next
              ? pv.rows.filter((r) => r.next > r.need).length
                ? pv.rows
                    .filter((r) => r.next > r.need)
                    .map((r) => (
                      <span key={r.key} className="nu-item">
                        <ResourceIcon k={r.key} size={14} /> +{r.next - r.need}
                      </span>
                    ))
                : '그대로'
              : '없음'}
          </b>
        </div>
      </div>
      <p className="tiny-note">유지비는 라운드 끝 차감 · 부족 시 그 자원 0 · 부족 1~2종 ⭐−1 · 3종 이상 ⭐−2</p>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        닫기
      </button>
    </Modal>
  );
}

/* ───────────── 🎯 비밀임무 (v7.1) ───────────── */

export function GoalSheet({ game, me, onClose }: { game: GameState; me: Player; onClose: () => void }) {
  const def = goalDef(me.goal);
  const pr = goalProgressOf(game, me);
  return (
    <Modal onClose={onClose} title="비밀임무" center={false}>
      <div className="sheet-head">
        <div>
          <h3>내 비밀임무</h3>
          <p>나만 보기 · 종료 때 공개</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      {!def || !pr ? (
        <p className="hint-line">아직 목표를 고르지 않았습니다.</p>
      ) : (
        <>
          <div className="goal-live">
            <div className="gl-top">
              <b>{def.label}</b>
              <em>
                달성 <ResourceIcon k="star" size={14} />+{goalBonus(def)}
              </em>
            </div>
            <p>{def.hint}</p>
            <div className="gl-bar">
              <i style={{ width: `${Math.min(100, (pr.now / Math.max(1, pr.need)) * 100)}%` }} />
            </div>
            <div className="gl-now">
              <span>진행 상황</span>
              <b className={pr.done ? 'ok' : ''}>
                <RichText text={pr.text} size={15} />
              </b>
            </div>
            <div className={`gl-state ${pr.done ? 'is-done' : ''}`}>
              {pr.done ? '✅ 달성 — 종료 시 +별 확정' : '⏳ 진행 중'}
            </div>
          </div>
          <p className="tiny-note">달성 시 ⭐+{goalBonus(def)}</p>
        </>
      )}
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        닫기
      </button>
    </Modal>
  );
}
