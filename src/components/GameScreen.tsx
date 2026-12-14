import { useEffect, useRef, useState } from 'react';
import type { Action, GameState } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward, upkeepForRound } from '../data/rules';
import { goalDef } from '../data/goals';
import {
  advisorTip,
  alliesOf,
  applyAction,
  bidOpen,
  devCost,
  economyWorth,
  myPlayer,
  playerOf,
  rankInfo,
  relationOf,
  starRank,
  upkeepGap,
  upcomingBidRound,
} from '../engine/game';
import WorldMap from './WorldMap';
import Modal from './Modal';
import ResultScreen from './ResultScreen';
import CountrySheet from './CountrySheet';
import { AidSheet, AllianceSheet, BidSheet, DealSheet, DevSheet, TradeSheet } from './ActionSheets';
import { sfx } from '../audio/sound';

interface Props {
  game: GameState;
  setGame: (g: GameState) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  online?: { code: string; mine: boolean };
}

type Sheet = null | 'trade' | 'dev' | 'bid' | 'alliance' | 'aid' | 'news' | 'star' | 'menu' | 'country';

const RES_ORDER = ['money', 'food', 'energy', 'tech'] as const;

export default function GameScreen({ game, setGame, onExit, muted, onToggleMute, online }: Props) {
  const me = myPlayer(game);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tradeTarget, setTradeTarget] = useState<string | null>(null);
  const [countryId, setCountryId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tradeFx, setTradeFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [betrayFx, setBetrayFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [starFloat, setStarFloat] = useState<number | null>(null);
  const [turnFlash, setTurnFlash] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  const prevStars = useRef(me.stars);
  const prevRound = useRef(game.round);
  const prevSerial = useRef(game.turnSerial);
  const prevMyTurn = useRef(game.activeId === game.myId && game.phase === 'play');
  const flashTimer = useRef<number | null>(null);
  const prevBetray = useRef(-1);
  const seenNews = useRef<Set<string>>(new Set(game.news.map((n) => n.id)));
  /** 3·6·9R 입찰 결과 모달 — 라운드당 한 번만 */
  const [bidResult, setBidResult] = useState<NonNullable<GameState['roundReport']> | null>(null);
  const seenBidRound = useRef<number>(game.roundReport?.round ?? 0);
  /** R3·6·9 시작 알림 — 특별 계약 입찰 공고 팝업 */
  const [bidAnnounce, setBidAnnounce] = useState(false);
  const announcedRound = useRef<number>(0);
  /** 무역·원조 거절 사유 팝업 */
  const [rejectInfo, setRejectInfo] = useState<{ title: string; body: string } | null>(null);
  /** 중앙 자동 소멸 배너 — 무역 성사·원조 완료·타국 동맹 */
  const [flash, setFlash] = useState<{ key: number; text: string; kind: 'trade' | 'aid' | 'alliance' } | null>(null);
  const flashSeq = useRef(0);
  /** 내가 당한 배신 팝업 */
  const [betrayAlert, setBetrayAlert] = useState<{ byId: string; resource: string; amount: number } | null>(null);
  const seenBetrayAlert = useRef<number>(-1);

  const showToast = (msg: string) => {
    setToast(msg);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2400);
  };

  useEffect(() => {
    if (me.stars !== prevStars.current) {
      const d = me.stars - prevStars.current;
      if (d !== 0) {
        setStarFloat(d);
        window.setTimeout(() => setStarFloat(null), 1600);
      }
      prevStars.current = me.stars;
    }
  }, [me.stars]);

  useEffect(() => {
    if (game.round !== prevRound.current) {
      prevRound.current = game.round;
      sfx.event();
    }
  }, [game.round]);

  // 타국 행동은 지도 위 배너 대신 국가 카드의 '직전 행동' 줄에 남는다(속보는 그대로).
  useEffect(() => {
    seenNews.current = new Set(game.news.map((n) => n.id));
  }, [game.news]);

  // 3·6·9R 입찰 정산 — 비공개가 풀린 결과를 큰 모달로 한 번 보여 준다.
  // 10R 종료는 바로 결과 화면으로 가므로 열지 않고, 이미 본 라운드는 다시 띄우지 않는다.
  useEffect(() => {
    const rep = game.roundReport;
    if (!rep || !rep.contractBids?.length) return;
    if (![3, 6, 9].includes(rep.round)) return;
    if (rep.round <= seenBidRound.current) return;
    seenBidRound.current = rep.round;
    setBidResult(rep);
  }, [game.roundReport]);

  // 다른 나라의 무역이 성사되면 지도에 배가 지나간다
  useEffect(() => {
    if (game.turnSerial === prevSerial.current) return;
    prevSerial.current = game.turnSerial;
    const latest = game.news[game.news.length - 1];
    if (!latest || latest.tone !== 'good') return;
    const match = game.players.filter((p) => latest.text.includes(country(p.country).short));
    if (latest.text.includes('↔') && match.length >= 2) {
      setTradeFx({ key: Date.now(), a: match[0].id, b: match[1].id });
      window.setTimeout(() => setTradeFx(null), 1000);
    }
  }, [game.news, game.players, game.turnSerial]);

  // 배신 — 지도에 붉은 선이 끊긴다. 내가 당했으면 큰 모달로 탈취 내역을 알린다
  useEffect(() => {
    const serial = game.lastBetrayal?.serial ?? -1;
    if (serial === prevBetray.current || !game.lastBetrayal) return;
    prevBetray.current = serial;
    // 이전 라운드의 배신은 다시 띄우지 않는다(이어하기로 들어왔을 때만 현재 라운드 배신을 알린다)
    if (game.lastBetrayal.round !== game.round) return;
    setBetrayFx({ key: Date.now(), a: game.lastBetrayal.byId, b: game.lastBetrayal.toId });
    window.setTimeout(() => setBetrayFx(null), 2000);
    if (game.lastBetrayal.toId === game.myId && seenBetrayAlert.current !== serial) {
      seenBetrayAlert.current = serial;
      setBetrayAlert({
        byId: game.lastBetrayal.byId,
        resource: game.lastBetrayal.resource,
        amount: game.lastBetrayal.amount,
      });
    }
  }, [game.lastBetrayal, game.myId]);

  // 핵심 이벤트 — 무역·원조 성사는 1.2초 중앙 배너, 타국 동맹은 1.5초 배너
  const prevNewsFlash = useRef<string>('');
  useEffect(() => {
    const item = game.news[game.news.length - 1];
    if (!item?.flash || item.id === prevNewsFlash.current) return;
    prevNewsFlash.current = item.id;
    const mine = item.flash.aId === game.myId || item.flash.bId === game.myId;
    let text = '';
    let ms = 1200;
    if (item.flash.kind === 'trade' && mine) text = '🤝 무역 성사!';
    else if (item.flash.kind === 'aid' && mine) text = '🎁 원조 완료!';
    else if (item.flash.kind === 'alliance' && !mine) {
      const a = playerOf(game, item.flash.aId);
      const b = playerOf(game, item.flash.bId);
      text = `🤝 ${country(a.country).short} · ${country(b.country).short} 동맹 체결`;
      ms = 1500;
    }
    if (!text) return;
    flashSeq.current += 1;
    setFlash({ key: flashSeq.current, text, kind: item.flash.kind });
    window.setTimeout(() => setFlash(null), ms);
  }, [game.news, game.players, game.myId]);

  // R3·6·9 시작 — 특별 계약 입찰 공고 팝업(라운드당 한 번)
  const openBidNow = bidOpen(game);
  useEffect(() => {
    if (!openBidNow) return;
    if (announcedRound.current === game.round) return;
    announcedRound.current = game.round;
    setBidAnnounce(true);
  }, [game.round, openBidNow]);

  // 내 차례 전환 — 화면 중앙 플래시 + 골드 펄스 + 차임 (약 1.2초)
  const myTurnNow = game.activeId === game.myId && game.phase === 'play';
  useEffect(() => {
    const wasMine = prevMyTurn.current;
    prevMyTurn.current = myTurnNow;
    if (wasMine || !myTurnNow) return;
    const no = game.turnOrder.slice(0, game.turnIndex + 1).filter((id) => id === game.myId).length;
    setTurnFlash(no);
    sfx.turn();
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setTurnFlash(null), 1200);
  }, [myTurnNow, game.turnOrder, game.turnIndex, game.myId]);

  if (game.phase === 'finished') {
    return <ResultScreen game={game} onRestart={onExit} />;
  }

  const info = rankInfo(game, game.myId);
  const myTurn = game.activeId === game.myId && game.phase === 'play';

  const copyRoom = () => {
    if (!online?.code) return;
    navigator.clipboard?.writeText(online.code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  const active = game.players.find((p) => p.id === game.activeId);
  const up = upkeepGap(game, me);
  const upkeepNeed = upkeepForRound(game.round);
  // 발전 버튼 — 자원 부족을 구체적으로 (💰3 ⚡1 부족), 최고 단계는 '발전 완료'
  const devNeed = devCost(game, me);
  const devMaxed = me.dev >= RULES.dev.max;
  const devLack = [
    devNeed.money > me.res.money ? `💰${devNeed.money - me.res.money}` : '',
    devNeed.energy > me.res.energy ? `⚡${devNeed.energy - me.res.energy}` : '',
    devNeed.tech > me.res.tech ? `🔬${devNeed.tech - me.res.tech}` : '',
  ].filter(Boolean);
  const myAllies = alliesOf(game, me);
  // 자원 바 — 이번 라운드 유지비를 내고 나면 1개 이하로 남는 칸은 '유지비 주의'
  // (정확히 맞아 0개가 남는 경우도 경고, 이미 모자란 칸은 기존 빨강 '−n' 표시)
  const upkeepWatch = (k: 'money' | 'food' | 'energy' | 'tech'): number | null => {
    const need = k === 'food' ? upkeepNeed.food : k === 'money' ? upkeepNeed.money : 0;
    if (!need) return null;
    const left = me.res[k] - need;
    return left >= 0 && left <= 1 ? left : null;
  };
  // 즉시 협상 — 내게 온 창인지, 남의 응답을 기다리는 중인지
  const deal = game.pendingDeal;
  const dealForMe = !!deal && deal.toId === game.myId;
  const dealElsewhere = !!deal && deal.toId !== game.myId;
  const canAct = myTurn && !deal;
  const dealTarget = dealElsewhere ? playerOf(game, deal!.toId) : null;
  const actionNo = game.turnOrder.slice(0, game.turnIndex + 1).filter((id) => id === game.myId).length;
  // 속보 1줄 — 배신·동맹·계약 수주·선두 변경 같은 중요 소식이 일반 소식에 덮이지 않는다
  const importantNews = [...game.news].reverse().find((n) => (n.priority ?? 0) >= 2 && game.round - n.round <= 1);
  const latestNews = importantNews ?? game.news[game.news.length - 1];
  const newsImportant = (latestNews?.priority ?? 0) >= 2;
  const humans = game.players.filter((p) => !p.isAI);
  const isOnline = humans.length > 1;
  const event = game.event;
  const openBid = openBidNow;
  const nextBid = upcomingBidRound(game);
  void nextBid;
  const c = game.contract;
  const myBid = c.bids[game.myId] ?? 0;
  const iBid = c.submitted.includes(game.myId);
  const prod = game.production[game.myId];
  const nextId = game.turnOrder[game.turnIndex + 1];
  const nextP = nextId ? playerOf(game, nextId) : null;
  const nextLabel = nextP ? `${country(nextP.country).flag} ${country(nextP.country).short}` : '다음 라운드';
  const econOrder = [...game.players].sort((a, b) => economyWorth(b.res) - economyWorth(a.res));
  const econRank = econOrder.findIndex((p) => p.id === game.myId) + 1;
  const aidGiveLeft = RULES.aid.maxGive - me.aidGiven;

  const run = (a: Action) => {
    const result = applyAction(game, a, game.myId);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    const turnChanged = result.state.activeId !== game.activeId || result.state.round !== game.round;
    setGame(result.state);
    if (result.message) {
      const rejected = /거절/.test(result.message);
      if (rejected && (a.type === 'tradeOffer' || a.type === 'aidOffer' || a.type === 'aidRequest')) {
        // 거절은 이유를 담은 확인 모달로 — 토스트로 흘리지 않는다
        setRejectInfo({
          title: a.type === 'tradeOffer' ? '무역 제안 거절' : a.type === 'aidOffer' ? '원조 제안 거절' : '원조 요청 거절',
          body: result.message,
        });
      } else {
        showToast(result.message);
      }
      if (!/거절|부족|막혔|없습니다|포기/.test(result.message)) sfx.success();
    }
    if (a.type === 'tradeOffer') {
      const partner = a.target;
      if (partner) {
        setTradeFx({ key: Date.now(), a: game.myId, b: partner });
        window.setTimeout(() => setTradeFx(null), 1000);
      }
    }
    if (a.type === 'dev' || a.type === 'bid' || a.type === 'market' || a.type === 'betray' || a.type === 'allianceOffer' || a.type === 'allianceRelease') {
      setSheet(null);
    }
    // AI가 그 자리에서 역제안/제안하면 협상 창으로 바로 넘긴다
    if (result.state.pendingDeal) setSheet(null);
    if (turnChanged && sheet === 'trade') setSheet(null);
  };

  const openTrade = (target?: string) => {
    setTradeTarget(target ?? null);
    setSheet('trade');
  };

  const openCountry = (id: string) => {
    setCountryId(id);
    setSheet('country');
  };

  return (
    <div className={`bd v51 ${myTurn ? 'is-my-turn' : ''}`}>
      <header className="bd-top">
        <div className="bd-id">
          <span>{country(me.country).flag}</span>
          <b>{country(me.country).short}</b>
          <em>내 국가</em>
        </div>
        <div className="bd-round">
          <b>R{game.round}</b>
          <span>/{game.maxRounds}</span>
        </div>
        <button type="button" className="bd-stars" onClick={() => setSheet('star')} aria-label="내 별 내역">
          <b>★ {me.stars}</b>
          <span>{info.gap ? `−${info.gap}` : '선두'}</span>
          <em>{info.rank}위</em>
        </button>
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          {muted ? '🔇' : '🔊'}
        </button>
        <button type="button" className="icon-btn" onClick={() => setSheet('menu')} aria-label="메뉴">
          ☰
        </button>
      </header>

      <div className="bd-rank">
        {starRank(game).map((p, i) => {
          const d = country(p.country);
          const isMe = p.id === game.myId;
          const isActive = p.id === game.activeId;
          return (
            <button
              key={p.id}
              type="button"
              className={`bc ${isMe ? 'is-me' : ''} ${isActive ? 'is-active' : ''} ${i === 0 ? 'is-first' : ''}`}
              style={{ ['--cc' as string]: d.color }}
              onClick={() => openCountry(p.id)}
              aria-label={`${d.name} 전황 보기`}
            >
              <span className="bc-n">{i === 0 ? '👑' : i + 1}</span>
              <span className="bc-flag">{d.flag}</span>
              <span className="bc-main2">
                <b>
                  <i className="bc-spec" aria-hidden>
                    {RESOURCE_LABEL[d.specialty].icon}
                  </i>
                  {d.short}
                </b>
                <span>
                  ★{p.stars} · Lv{p.dev}
                  {(p.allyIds ?? []).length ? ` ·🤝${p.allyIds.length}` : ''}
                  {p.retaliationChoice ? ' ·⚔️' : ''}
                </span>
                <span className={`bc-last ${p.lastAction ? '' : 'is-idle'}`}>
                  {p.lastAction ? `직전 ${p.lastAction}` : '대기'}
                </span>
              </span>
              {isActive && <i className="bc-turn">{game.pendingDeal ? '협상' : isMe ? '내 차례' : '차례'}</i>}
              {upkeepGap(game, p).any && <i className="bc-warn">!</i>}
            </button>
          );
        })}
      </div>

      {/* 입찰은 하단 4버튼에서 빠지고, R3·6·9에만 지도 위에 눈에 띄는 전용 버튼으로 뜬다 */}
      {openBid && (
        <button type="button" className="bd-contract is-open bid-loud" onClick={() => setSheet('bid')}>
          <span className="bc-ico">{c.icon}</span>
          <span className="bc-main">
            <b>🏆 지금 입찰 — {c.title}</b>
            <span>
              {RESOURCE_LABEL[c.resource].icon} 최소 {c.minBid}개 · 수주 <em>★+{c.reward}</em>
            </span>
          </span>
          <span className="bc-lead">
            {iBid ? (
              <>
                <b>🔒 입찰 완료</b>
                <em>{myBid}개 제출</em>
              </>
            ) : (
              <>
                <b>{c.submitted.length}개국 입찰</b>
                <em>비공개 →</em>
              </>
            )}
          </span>
        </button>
      )}

      <div className="bd-res">
        {RES_ORDER.map((k) => {
          const watch = upkeepWatch(k);
          const need = k === 'food' ? upkeepNeed.food : k === 'money' ? upkeepNeed.money : 0;
          const short = k === 'food' ? up.food > 0 : k === 'money' ? up.money > 0 : false;
          return (
            <button
              type="button"
              key={k}
              className={`brs ${short ? 'is-short' : ''} ${!short && watch !== null ? 'is-upkeep' : ''} ${k === 'money' ? 'is-money' : ''}`}
              onClick={() => openCountry(game.myId)}
              title={
                !short && watch !== null
                  ? `유지비 주의 — 이번 라운드 🌾${upkeepNeed.food}${upkeepNeed.money ? ` 💰${upkeepNeed.money}` : ''}를 내면 ${RESOURCE_LABEL[k].name} ${watch}개만 남습니다`
                  : undefined
              }
              aria-label={`${RESOURCE_LABEL[k].name} ${me.res[k]}${!short && watch !== null ? ' — 유지비 주의' : ''} — 보유 내역 보기`}
            >
              <span>{RESOURCE_LABEL[k].icon}</span>
              <b>{me.res[k]}</b>
              {prod && <i className="lock">+{prod[k]}</i>}
              {k === 'food' && up.food > 0 && <em className="short">−{up.food}</em>}
              {k === 'money' && up.money > 0 && <em className="short">−{up.money}</em>}
              {!short && watch !== null && need > 0 && <i className="upw">주의</i>}
            </button>
          );
        })}
        <button type="button" className="brs-dev" onClick={() => setSheet('dev')} aria-label="국가 발전 시트 열기">
          <span>🏭</span>
          <b>Lv{me.dev}</b>
        </button>
      </div>

      <div className="v51-stage">
        <div className="v51-map-wrap">
          <div className="bd-map">
            <WorldMap state={game} onSelect={(id) => openCountry(id)} tradeFx={tradeFx} betrayFx={betrayFx} />
            {event && (
              <button type="button" className="v51-event" onClick={() => setSheet('news')}>
                {event.icon} {event.title}
              </button>
            )}
          </div>
          {/* 범례는 지도 바깥 아래로 — 어떤 나라의 마커·별 배지도 가리지 않는다 */}
          <div className="bd-legend is-below">
            <span>
              <i className="blg lg-ally" /> 동맹
            </span>
            <span>
              <i className="blg lg-betray" /> 배신
            </span>
            <span className="lg-hint">나라를 누르면 전황</span>
          </div>
        </div>

        <button type="button" className="bd-news" onClick={() => setSheet('news')} aria-label="속보 전체 보기">
          <span className="bn-live">📡 속보</span>
          <span className={`bn-text ${newsImportant ? 'is-important' : ''}`}>
            {latestNews ? latestNews.text : '아직 속보가 없습니다.'}
          </span>
          <span className="bn-more">전체 ›</span>
        </button>
        {toast && !bidResult && !game.pendingDeal && <div className="toast">{toast}</div>}
      </div>

      <div className="v51-deck">
        {me.advisor && game.phase === 'play' && <div className="bd-advisor">🧭 {advisorTip(game, me)}</div>}

        <div className={`bd-turn ${myTurn ? 'is-mine' : ''} ${deal ? 'is-dealing' : ''}`}>
          <div className="bt-text">
            {dealElsewhere && dealTarget ? (
              <>
                <b className="bt-wait">⏳ {country(dealTarget.country).short} 응답 대기 중…</b>
                <span>{deal!.kind === 'trade' ? '무역' : '동맹'} 협상 · 응답 오면 자동 진행</span>
              </>
            ) : (
              <>
                <b>{myTurn ? `내 차례 ${actionNo}/2` : active ? `${country(active.country).flag} ${country(active.country).short} 차례` : ''}</b>
                <span>
                  {myTurn ? '' : active?.isAI ? 'AI가 움직이는 중 · ' : '상대 입력 대기 · '}
                  다음 {nextLabel}
                </span>
              </>
            )}
          </div>
          {up.any && (
            <div className="bt-food is-short">
              {up.food > 0 ? '🌾' : ''}
              {up.money > 0 ? '💰' : ''} 부족 ⭐−1
            </div>
          )}
          {online?.code && (
            <button type="button" className="bt-room" onClick={copyRoom} aria-label={`방 코드 ${online.code} 복사`}>
              {copied ? '복사됨' : `방 ${online.code}`}
              {!copied && isOnline ? ` · ${humans.length}인` : ''}
            </button>
          )}
          {canAct && (
            <button type="button" className="bt-pass" onClick={() => run({ type: 'pass' })}>
              패스
            </button>
          )}
        </div>

        <div className="bd-actions is-four">
          <button
            type="button"
            className="bact act-dev"
            disabled={!canAct || devMaxed || devLack.length > 0}
            onClick={() => setSheet('dev')}
          >
            <span className="bact-ico">🏭</span>
            <span className="bact-tx">
              <b>발전</b>
              <em className={devMaxed ? 'is-done' : devLack.length ? 'is-lack' : ''}>
                {devMaxed
                  ? '발전 완료'
                  : devLack.length
                    ? `${devLack.join(' ')} 부족`
                    : `★+${devStarReward(me.dev + 1)} · Lv${me.dev + 1}`}
              </em>
            </span>
          </button>
          <button type="button" className="bact act-trade" disabled={!canAct} onClick={() => openTrade()}>
            <span className="bact-ico">🤝</span>
            <span className="bact-tx">
              <b>무역</b>
              <em>협상·시장</em>
            </span>
          </button>
          <button type="button" className="bact act-ally" disabled={!canAct} onClick={() => setSheet('alliance')}>
            <span className="bact-ico">🌐</span>
            <span className="bact-tx">
              <b>외교</b>
              <em className={me.retaliationChoice ? 'is-warn' : ''}>
                {me.retaliationChoice
                  ? '⚔️ 보복 가능'
                  : myAllies.length
                    ? `🤝 ${myAllies.length}/${RULES.alliance.max} 동맹 중`
                    : '동맹 체결'}
              </em>
            </span>
          </button>
          <button type="button" className="bact act-aid" disabled={!canAct} onClick={() => setSheet('aid')}>
            <span className="bact-ico">🎁</span>
            <span className="bact-tx">
              <b>원조</b>
              <em className={aidGiveLeft <= 0 ? 'is-done' : ''}>
                {aidGiveLeft > 0 ? `⭐+1 · ${me.aidGiven}/${RULES.aid.maxGive}` : '제공 완료'}
              </em>
            </span>
          </button>
        </div>

        {turnFlash !== null && (
          <div className={`turn-flash ${game.pendingDeal ? 'is-over-sheet' : ''}`} role="status" aria-live="polite">
            ⚡ 내 차례입니다! ({turnFlash}/2)
          </div>
        )}
      </div>

      {sheet === 'country' && countryId && (
        <CountrySheet
          game={game}
          targetId={countryId}
          onClose={() => setSheet(null)}
          onTrade={(id) => {
            setTradeTarget(id);
            setSheet('trade');
          }}
        />
      )}
      {sheet === 'trade' && (
        <TradeSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} initialTarget={tradeTarget} />
      )}
      {sheet === 'dev' && <DevSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'bid' && <BidSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'alliance' && (
        <AllianceSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />
      )}
      {sheet === 'aid' && <AidSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'news' && (
        <Modal onClose={() => setSheet(null)} title="외교 속보" center={false}>
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>📡 외교 속보</h3>
              <p>세계 이벤트와 나라들의 움직임.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="news-list">
            {[...game.news].reverse().map((n) => {
              const mine = n.trade && (n.trade.aId === game.myId || n.trade.bId === game.myId);
              return (
                <div key={n.id} className={`news-row tone-${n.tone}`}>
                  <span className="nr-round">R{n.round}</span>
                  <span className="nr-icon">{n.icon}</span>
                  <span>
                    {n.text}
                    {mine && <em className="nr-terms"> · {n.trade!.terms}</em>}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="tiny-note">남의 무역은 체결 사실만 — 교환 품목·수량은 당사자만 봅니다.</p>
        </Modal>
      )}

      {bidResult && (
        <Modal onClose={() => setBidResult(null)} title={`R${bidResult.round} 입찰 결과`} center>
          <span className="eyebrow">Contract result</span>
          <h3 style={{ marginTop: 6 }}>
            {bidResult.contractIcon ?? '🏆'} {bidResult.contractTitle}
          </h3>
          <p>
            R{bidResult.round} 정산 — 비공개 입찰이 공개되었습니다.
            {bidResult.contractResource && (
              <>
                {' '}요구 자원 {RESOURCE_LABEL[bidResult.contractResource].icon}{' '}
                {RESOURCE_LABEL[bidResult.contractResource].name}.
              </>
            )}
          </p>
          <div className="bid-win">
            {bidResult.contractWinnerId ? (
              <>
                <span>{country(playerOf(game, bidResult.contractWinnerId).country).flag} 수주</span>
                <b>
                  {country(playerOf(game, bidResult.contractWinnerId).country).short} ⭐+{bidResult.contractReward}
                </b>
              </>
            ) : (
              <b>입찰한 나라가 없어 유찰</b>
            )}
          </div>
          <div className="bid-list bid-result-list" style={{ marginTop: 8 }}>
            {[...(bidResult.contractBids ?? [])]
              .sort((a, b) => b.qty - a.qty)
              .map((r) => {
                const won = r.id === bidResult.contractWinnerId;
                const top = Math.max(1, ...(bidResult.contractBids ?? []).map((x) => x.qty));
                const res = RESOURCE_LABEL[bidResult.contractResource ?? 'food'];
                return (
                  <div key={r.id} className={`bid-row ${r.id === game.myId ? 'is-me' : ''} ${won ? 'is-lead' : ''}`}>
                    <span>{country(r.country).flag}</span>
                    <b>{country(r.country).short}</b>
                    <span className="bid-bar">
                      <i style={{ width: `${Math.min(100, (r.qty / top) * 100)}%` }} />
                    </span>
                    <em>{res.icon}{r.qty} · {won ? `수주 ⭐+${bidResult.contractReward}` : '환불'}</em>
                  </div>
                );
              })}
          </div>
          <p className="tiny-note">
            제출 수량은 정산과 함께 공개됩니다. 수주국만 자원을 내고, 탈락국은 제출분을 그대로 돌려받습니다.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setBidResult(null)}>
            확인
          </button>
        </Modal>
      )}
      {sheet === 'star' && (
        <Modal onClose={() => setSheet(null)} title="성장 별" center={false}>
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>
                ⭐ {me.stars} <em className="dim">{info.rank}위 · {game.maxRounds}R 완주 뒤 최다 별</em>
              </h3>
              <p>
                {info.rank === 1
                  ? '지금 선두입니다. 모두가 나를 견제합니다.'
                  : `선두와 ${info.gap}별 차 · 남은 라운드 ${game.maxRounds - game.round + 1}회.`}
              </p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="star-break">
            {[
              { k: 'dev' as const, label: '국가 발전', hint: 'Lv.2~4 +2 · Lv.5 +3' },
              { k: 'trade' as const, label: '신규 교역', hint: '새 나라와 첫 거래 +2 (최대 3개국)' },
              { k: 'contract' as const, label: '특별 계약', hint: '수주 +3 (3·6·9R)' },
              { k: 'alliance' as const, label: '첫 동맹', hint: `양국 +${RULES.alliance.firstStar} (게임당 1회)` },
              { k: 'aid' as const, label: '🎁 원조', hint: `제공 성사 +1 (최대 ${RULES.aid.maxGive}회)` },
              { k: 'betray' as const, label: '배신 페널티', hint: `2번째 배신부터 ${RULES.betray.penalty}` },
              { k: 'upkeep' as const, label: '유지비', hint: `식량 2 · R6부터 식량 3+자금 3 · 부족 −1` },
              { k: 'economy' as const, label: '경제력', hint: `종료 시 환산 가치 1위 +${RULES.economy.bonus}` },
            ].map((r) => (
              <div key={r.k} className="sb-row">
                <span>
                  <b>{r.label}</b>
                  <em>{r.hint}</em>
                </span>
                <strong className={me.starBreak[r.k] < 0 ? 'minus' : ''}>
                  {me.starBreak[r.k] > 0 ? '+' : ''}
                  {me.starBreak[r.k]}
                </strong>
              </div>
            ))}
            <div className="sb-row">
              <span>
                <b>비밀 목표</b>
                <em>종료 시 공개 · 달성 +3</em>
              </span>
              <strong>{me.goal ? '🎯' : '—'}</strong>
            </div>
            <div className="sb-row">
              <span>
                <b>💠 내 경제력</b>
                <em>💰1 🌾2 ⚡3 🔬4 환산 · 지금 {econRank}위</em>
              </span>
              <strong>{economyWorth(me.res)}</strong>
            </div>
            <div className="sb-row">
              <span>
                <b> 이번 라운드 유지비</b>
                <em>R6부터 식량 3·자금 3으로 올라갑니다</em>
              </span>
              <strong className={up.any ? 'minus' : ''}>
                🌾{upkeepNeed.food}
                {upkeepNeed.money ? ` 💰${upkeepNeed.money}` : ''}
              </strong>
            </div>
            <div className="sb-row total">
              <span>
                <b>목표</b>
                <em>{game.maxRounds}라운드 완주 후 최다 별 · 동점은 경제력 우위</em>
              </span>
              <strong>
                ⭐{me.stars} · {info.rank}위
              </strong>
            </div>
          </div>
          <div className="star-log">
            {game.starLog
              .filter((e) => e.playerId === game.myId)
              .slice(-12)
              .reverse()
              .map((e, i) => (
                <div key={i} className="sl-row">
                  <span>R{e.round}</span>
                  <span>{e.note}</span>
                  <b className={e.delta < 0 ? 'minus' : ''}>
                    {e.delta > 0 ? '+' : ''}
                    {e.delta}
                  </b>
                </div>
              ))}
          </div>
        </Modal>
      )}
      {sheet === 'menu' && (
        <Modal onClose={() => setSheet(null)} title="메뉴">
          <h3>잠시 멈추기</h3>
          <p>진행 상황은 이 기기에 저장됩니다. 나갔다가 이어할 수 있어요.</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setSheet(null)}>
              계속하기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => {
                setSheet(null);
                onExit();
              }}
            >
              홈으로
            </button>
          </div>
        </Modal>
      )}

      {game.phase === 'goal' && (
        <Modal onClose={() => {}} title="비밀 목표">
          <span className="eyebrow">Secret Objective</span>
          <h3 style={{ marginTop: 6 }}>🎯 비밀 목표를 고르세요</h3>
          <p>둘 중 하나. 다른 나라에 공개되지 않고, 게임이 끝날 때 달성하면 ⭐+3.</p>
          {me.goal ? (
            <div className="goal-wait">🕐 선택 완료 — 다른 참가자를 기다리는 중입니다…</div>
          ) : (
            <div className="goal-list">
              {me.goals.map((gid) => {
                const g = goalDef(gid);
                if (!g) return null;
                return (
                  <button
                    key={gid}
                    type="button"
                    className="goal-card"
                    onClick={() => {
                      sfx.select();
                      run({ type: 'setGoal', goal: g.id });
                    }}
                  >
                    <b>{g.label}</b>
                    <span>{g.hint}</span>
                    <em>달성 ⭐+{g.bonus}</em>
                  </button>
                );
              })}
            </div>
          )}
        </Modal>
      )}

      {dealForMe && (
        <DealSheet key={`deal-${game.round}-${game.turnSerial}`} game={game} me={me} onAction={run} />
      )}

      {/* R3·6·9 — 특별 계약 입찰 공고 팝업 */}
      {bidAnnounce && openBid && (
        <Modal onClose={() => setBidAnnounce(false)} title="특별 계약 입찰 공고" center>
          <span className="eyebrow">Contract auction · R{game.round}</span>
          <h3 style={{ marginTop: 6 }}>
            {c.icon} {c.title}
          </h3>
          <p>{c.detail}</p>
          <div className="contract-facts is-announce">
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
              <b>이번 라운드에만 · 1회 한정</b>
            </div>
          </div>
          <p className="tiny-note">
            비공개 입찰 — 라운드 종료 때 동시 공개됩니다. 증액·취소할 수 없고, 탈락국은 제출분을 돌려받습니다. 입찰은{' '}
            <b>1턴</b>을 씁니다.
          </p>
          <div className="sheet-cta is-row">
            <button type="button" className="btn btn-ghost" onClick={() => setBidAnnounce(false)}>
              나중에
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setBidAnnounce(false);
                setSheet('bid');
              }}
            >
              입찰하러 가기
            </button>
          </div>
        </Modal>
      )}

      {/* 내가 당한 배신 — 탈취 내역과 보복 가능 여부 */}
      {betrayAlert && (
        <Modal onClose={() => setBetrayAlert(null)} title="배신" center>
          <span className="eyebrow">Betrayal</span>
          <h3 style={{ marginTop: 6 }}>
            🚨 {country(playerOf(game, betrayAlert.byId).country).short}의 배신
          </h3>
          <p>
            동맹이 깨졌습니다 — 내 특화 자원을 빼앗겼습니다.
          </p>
          <div className="betray-plunder">
            <span>{RESOURCE_LABEL[betrayAlert.resource as keyof typeof RESOURCE_LABEL].icon}</span>
            <b>
              {RESOURCE_LABEL[betrayAlert.resource as keyof typeof RESOURCE_LABEL].name} −{betrayAlert.amount}
            </b>
            <em>{country(playerOf(game, betrayAlert.byId).country).short}이(가) 가져감</em>
          </div>
          <p className="tiny-note">
            {me.retaliationChoice
              ? `보복할 수 있습니다 — 내 다음 차례에 1턴을 쓰면 다음 라운드 ${country(playerOf(game, betrayAlert.byId).country).short} 특화 생산 −${RULES.retaliation.prodPenalty}·${RULES.alliance.noAllyRounds}라운드 전 세계 동맹 금지.`
              : '이번 라운드 보복 기회는 이미 지났습니다.'}{' '}
            이번 판에는 같은 나라와 R
            {Math.max(game.round + RULES.alliance.noAllyRounds, (relationOf(game, game.myId, betrayAlert.byId).noAllyUntil ?? 0) + 1)}까지
            재동맹할 수 없습니다.
          </p>
          <div className="sheet-cta is-row">
            <button type="button" className="btn btn-ghost" onClick={() => setBetrayAlert(null)}>
              확인
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setBetrayAlert(null);
                setSheet('alliance');
              }}
            >
              {me.retaliationChoice ? '⚔️ 보복 검토' : '외교 화면'}
            </button>
          </div>
        </Modal>
      )}

      {/* 무역·원조 거절 — 이유를 담은 확인 팝업 */}
      {rejectInfo && (
        <Modal onClose={() => setRejectInfo(null)} title={rejectInfo.title} center>
          <span className="eyebrow">Declined</span>
          <h3 style={{ marginTop: 6 }}>❌ {rejectInfo.title}</h3>
          <p>{rejectInfo.body}</p>
          <p className="tiny-note">제안은 성공 여부와 무관하게 1턴을 씁니다. 조건을 바꿔 다시 시도할 수 있습니다.</p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setRejectInfo(null)}>
            확인
          </button>
        </Modal>
      )}

      {/* 무역 성사·원조 완료·타국 동맹 — 1.2~1.5초 중앙 배너 */}
      {flash && (
        <div key={flash.key} className={`event-flash is-${flash.kind}`} role="status" aria-live="polite">
          {flash.text}
        </div>
      )}

      {starFloat !== null && (
        <div className={`star-float ${starFloat < 0 ? 'is-minus' : ''}`}>
          ⭐ {starFloat > 0 ? '+' : ''}
          {starFloat}
        </div>
      )}
    </div>
  );
}
