import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, GameEvent, GameState, ResourceKey } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward } from '../data/rules';
import { goalBonus, goalDef } from '../data/goals';
import { chapterLabel, chapterOf } from '../data/chapters';
import { personaAcceptedLine, worldBriefModel } from '../data/aiPersona';
import { advisorAdvice } from '../lib/advisor';
import { TIP_DEFS, loadSeenTips, nextTip, resetTips, saveSeenTips, setTipsEnabled, tipsEnabled, type TipKey } from '../lib/tips';
import {
  alliesOf,
  applyAction,
  bidOpen,
  devCost,
  economyWorth,
  liveAwards,
  myPlayer,
  playerOf,
  rankInfo,
  relationOf,
  resToText,
  starRank,
  stepAITurn,
  upkeepFor,
  upkeepForNext,
  upkeepGap,
} from '../engine/game';
import { standInCandidates } from '../engine/online';
import WorldMap, { type MapFx } from './WorldMap';
import Modal from './Modal';
import CountryFlag, { cleanFlags } from './CountryFlag';
import ResultScreen from './ResultScreen';
import CountrySheet from './CountrySheet';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import { participatingCountries, preloadBuildings } from '../lib/buildings';
import { AidSheet, AllianceSheet, BidSheet, DealSheet, DevSheet, GoalSheet, PersonaLine, ResourceSheet, TradeSheet } from './ActionSheets';
import { sfx } from '../audio/sound';
import { setPlaying } from '../pwa';
import { evCursorKey, evCursorValue, parseEvCursor } from '../onlineSession';
import {
  BANNER_KINDS,
  RES_FLASH_MS,
  LEADER_FLASH_MS,
  MERGED_FLASH_MS,
  bannerMs,
  collectEvents,
  mergeBacklog,
} from '../engine/events';

interface Props {
  game: GameState;
  setGame: (g: GameState) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  online?: {
    code: string;
    /** v8.5 — 그 방의 판 고유 ID(사건 커서를 판 단위로 구분한다) */
    instanceId?: string;
    mine: boolean;
    /** 저장(전송) 중 — 중복 입력 잠금(v8.4) */
    busy?: boolean;
    /** 2초 폴링 3회 연속 실패 — 연결 끊김 배너(v8.4) */
    offline?: boolean;
    /** 내가 방장인가 — 다른 좌석 AI 대행 전환(v8.4) */
    host?: boolean;
  };
  /** 온라인 안내 배너 — 저장 실패·서버 복구·AI 대행 복귀 등 (v8.2~v8.4) */
  onlineNotice?: { text: string; tone: 'warn' | 'ok' } | null;
  /** 방장 — 다른 사람 좌석의 AI 대행을 켜고 끈다(v8.4) */
  onToggleStandIn?: (playerId: string, on: boolean) => void;
  /** v9.3 — 같은 국가·같은 상대로 바로 한 판 더(결과 화면 '즉시 재대전') */
  onRematch?: () => void;
  /** v9.4 — 온라인: 나라를 바꿔 새 판(방장만) */
  onRematchNewCountry?: () => void;
  /** 온라인 결과 화면에서 재대전을 누를 수 있는 사람인가(방장) */
  rematchHint?: string;
}

type Sheet =
  | null
  | 'trade'
  | 'dev'
  | 'bid'
  | 'alliance'
  | 'aid'
  | 'news'
  | 'star'
  | 'menu'
  | 'country'
  | 'res'
  | 'goal'
  | 'awards';

const RES_ORDER = ['money', 'food', 'energy', 'tech'] as const;
/** 자동으로 사라지는 배너 종류 — engine/events의 BANNER_KINDS를 쓴다 */

/* ── 행동 연출(v6.5) — 상태 변화에서 바로 감지해 실제 결과와 어긋나지 않게 한다 ── */
type FxKind = 'dev' | 'trade' | 'aid' | 'alliance' | 'betray' | 'market' | 'star' | 'res' | 'leader';
interface ActionFx {
  kind: FxKind;
  id?: string;
  a?: string;
  b?: string;
  key: number;
}
interface SnapPlayer {
  dev: number;
  stars: number;
  tradeSuccess: number;
  aid: number;
  market: number;
  contract: number;
  res: Record<ResourceKey, number>;
}
interface Snap {
  players: Record<string, SnapPlayer>;
  pairs: string[];
  betraySerial: number;
  leaderId: string;
  round: number;
}
function snapshot(g: GameState): Snap {
  const players: Record<string, SnapPlayer> = {};
  const pairs: string[] = [];
  for (const p of g.players) {
    players[p.id] = {
      dev: p.dev,
      stars: p.stars,
      tradeSuccess: p.stats.tradeSuccess,
      aid: p.aidGiven + p.aidTaken,
      market: RES_ORDER.reduce((s, k) => s + (p.marketBought[k] ?? 0), 0),
      contract: p.starBreak.contract,
      res: { money: p.res.money, food: p.res.food, energy: p.res.energy, tech: p.res.tech },
    };
    for (const ally of p.allyIds ?? []) {
      const k = p.id < ally ? `${p.id}|${ally}` : `${ally}|${p.id}`;
      if (!pairs.includes(k)) pairs.push(k);
    }
  }
  return { players, pairs, betraySerial: g.lastBetrayal?.serial ?? -1, leaderId: g.leaderId, round: g.round };
}

export default function GameScreen({ game, setGame, onExit, muted, onToggleMute, online, onlineNotice, onToggleStandIn, onRematch, onRematchNewCountry, rematchHint }: Props) {
  const me = myPlayer(game);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tradeTarget, setTradeTarget] = useState<string | null>(null);
  const [countryId, setCountryId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tradeFx, setTradeFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [betrayFx, setBetrayFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [starFloat, setStarFloat] = useState<number | null>(null);
  const [turnFlash, setTurnFlash] = useState<number | null>(null);
  /** 선두 변경 0.8초 · 내 자원 변화 1.0초 짧은 알림 (v7.0) */
  const [notice, setNotice] = useState<{ id: number; text: string; ms: number } | null>(null);
  const [copied, setCopied] = useState(false);

  /* ── v9.4 첫 플레이 미니 팁 — 게임 상태는 건드리지 않는다 ── */
  const [tip, setTip] = useState<TipKey | null>(null);
  const [tipsOff, setTipsOff] = useState(() => !tipsEnabled());
  const seenTips = useRef<TipKey[]>(loadSeenTips());

  /* ── v9.1 살아 움직이는 세계지도 · AI 개성 대사 · 챕터·브리핑 ── */
  /** 지도 연출 — aid·contract·crown·upkeep·dev. 1.3초 뒤 스스로 사라져 다음 입력을 막지 않는다 */
  const [mapFx, setMapFx] = useState<MapFx[]>([]);
  const mapFxKey = useRef(0);
  const addMapFx = useCallback((items: Omit<MapFx, 'key'>[]) => {
    if (!items.length) return;
    const withKeys = items.map((f) => ({ ...f, key: (mapFxKey.current += 1) }));
    setMapFx((list) => [...list, ...withKeys]);
    const keys = withKeys.map((f) => f.key);
    window.setTimeout(() => setMapFx((list) => list.filter((x) => !keys.includes(x.key))), 1300);
  }, []);
  /** AI 지도자 수락 한 마디 — 배너와 별개로 2.6초만 뜬다 */
  const [personaFlash, setPersonaFlash] = useState<{
    id: number;
    targetId: string;
    kind: 'trade' | 'alliance' | 'aid';
  } | null>(null);
  /** 챕터 전환 알림 — 모달 없이 2초 배너로만 */
  const [chapterFlash, setChapterFlash] = useState<{ id: number; text: string; mood: string } | null>(null);
  /** 시작 세계 정세 브리핑 — R1에서 한 번, 1탭으로 닫는다 */
  const [briefOpen, setBriefOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);
  /** 같은 효과음이 한 행동에서 두 번 울리지 않게 — 320ms 안 중복은 건너뛴다 */
  const soundAt = useRef<Record<string, number>>({});
  const playSfx = useCallback((key: string, fn: () => void, gap = 320) => {
    const now = Date.now();
    if (now - (soundAt.current[key] ?? 0) < gap) return;
    soundAt.current[key] = now;
    fn();
  }, []);
  const showNotice = useCallback((text: string, ms: number) => {
    setNotice({ id: Date.now(), text, ms });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), ms);
  }, []);
  const prevStars = useRef(me.stars);
  const prevRound = useRef(game.round);
  /** v9.1 — 챕터 전환 감지 */
  const prevChapter = useRef(chapterOf(game.round).no);
  const prevMyTurn = useRef(game.activeId === game.myId && game.phase === 'play');
  const flashTimer = useRef<number | null>(null);
  const prevBetray = useRef(-1);
  const paced = !online;
  /** v8.5 — 저장이 시작되기 직전의 짧은 틈(같은 프레임 연타)을 막는 동기 잠금 */
  const sendGate = useRef(false);
  useEffect(() => {
    if (!online?.busy) sendGate.current = false;
  }, [online?.busy]);

  /* ── v6.5: 행동별 연출·효과음 — 이전 상태와 비교해 실제로 일어난 일만 강조한다 ── */
  const [fxList, setFxList] = useState<ActionFx[]>([]);
  const fxKey = useRef(0);
  const snapRef = useRef<Snap | null>(null);

  /** 연출 한 묶음 추가 — 0.9초 뒤 스스로 사라진다 */
  const addFx = useCallback((items: Omit<ActionFx, 'key'>[]) => {
    if (!items.length) return;
    const withKeys = items.map((f) => ({ ...f, key: (fxKey.current += 1) }));
    setFxList((list) => [...list, ...withKeys]);
    const keys = withKeys.map((f) => f.key);
    window.setTimeout(() => setFxList((list) => list.filter((x) => !keys.includes(x.key))), 900);
  }, []);

  useEffect(() => {
    const cur = snapshot(game);
    const prev = snapRef.current;
    snapRef.current = cur;
    if (!prev) return;
    const out: ActionFx[] = [];
    const mapOut: Omit<MapFx, 'key'>[] = [];
    const push = (f: Omit<ActionFx, 'key'>) => out.push({ ...f, key: (fxKey.current += 1) });
    // 라운드 정산(생산·유지비)은 모든 나라 자원이 한꺼번에 바뀐다 — 카드가 4장 동시에 반짝이지 않게 건너뛴다
    const settle = prev.round !== game.round && game.players.filter((p) => {
      const a = prev.players[p.id];
      return a && RES_ORDER.some((k) => a.res[k] !== p.res[k]);
    }).length >= 3;
    for (const p of game.players) {
      const a = prev.players[p.id];
      const b = cur.players[p.id];
      if (!a || !b) continue;
      if (b.dev > a.dev) {
        push({ kind: 'dev', id: p.id });
        mapOut.push({ kind: 'dev', a: p.id });
        playSfx('dev', () => sfx.dev());
      }
      if (b.tradeSuccess > a.tradeSuccess) {
        push({ kind: 'trade', id: p.id });
        playSfx('trade', () => sfx.trade());
      }
      if (b.aid > a.aid) {
        push({ kind: 'aid', id: p.id });
        playSfx('aid', () => sfx.aid());
      }
      if (b.market > a.market) {
        push({ kind: 'market', id: p.id });
        playSfx('market', () => sfx.market());
      }
      if (b.contract > a.contract) {
        mapOut.push({ kind: 'contract', a: p.id });
        // v9.2 — 계약 수주: 트로피 반짝임과 함께 짧은 상승 3음
        playSfx('contract', () => sfx.contract());
      }
      if (!settle) {
        if (b.stars !== a.stars) push({ kind: 'star', id: p.id });
        if (RES_ORDER.some((k) => b.res[k] !== a.res[k])) push({ kind: 'res', id: p.id });
      }
    }
    for (const pair of cur.pairs) {
      if (prev.pairs.includes(pair)) continue;
      const [aId, bId] = pair.split('|');
      push({ kind: 'alliance', a: aId, b: bId });
      playSfx('alliance', () => sfx.alliance());
    }
    if (cur.betraySerial !== prev.betraySerial && cur.betraySerial >= 0) {
      if (game.lastBetrayal) {
        push({ kind: 'betray', id: game.lastBetrayal.byId });
        push({ kind: 'betray', id: game.lastBetrayal.toId });
      }
      playSfx('betray', () => sfx.betray());
    }
    // 선두 변경 0.8초 · 내게 중요한 자원 변화 1.0초 — 짧은 알림으로만 알린다
    if (cur.leaderId && prev.leaderId && cur.leaderId !== prev.leaderId) {
      push({ kind: 'leader', id: cur.leaderId });
      mapOut.push({ kind: 'crown', a: cur.leaderId });
      // v9.2 — 선두 탈환: 관이 내려앉는 순간의 짧은 팡파르
      playSfx('leader', () => sfx.leader());
      const lp = game.players.find((p) => p.id === cur.leaderId);
      if (lp) showNotice(`👑 ${country(lp.country).short} 선두`, LEADER_FLASH_MS);
    }
    const mineBefore = prev.players[game.myId];
    const mineAfter = cur.players[game.myId];
    if (mineBefore && mineAfter && !settle) {
      const v = { money: 1, food: 2, energy: 3, tech: 4 } as const;
      const delta = RES_ORDER.reduce((s, k) => s + (mineAfter.res[k] - mineBefore.res[k]) * v[k], 0);
      if (delta > 0) {
        // v9.2 — 자원 획득: 동전 한 닢(같은 판에서 연속으로 얻어도 320ms 안엔 한 번)
        playSfx('gain', () => sfx.coin());
      }
      if (Math.abs(delta) >= 5) {
        const chips = RES_ORDER.filter((k) => mineAfter.res[k] !== mineBefore.res[k])
          .map((k) => `${RESOURCE_LABEL[k].icon}${mineAfter.res[k] - mineBefore.res[k] > 0 ? '+' : ''}${mineAfter.res[k] - mineBefore.res[k]}`)
          .join(' ');
        if (chips) showNotice(chips, RES_FLASH_MS);
      }
    }
    addMapFx(mapOut);
    addFx(out);
  }, [game, addFx, addMapFx, playSfx, showNotice]);

  /**
   * 공통 이벤트 대기열 — 엔진이 붙인 seq 순서대로 하나씩 보여 준다.
   * 팝업이 겹치거나 연속 사건이 누락되지 않고, 라운드가 바뀌어도 배신 알림이 사라지지 않는다.
   */
  const [queue, setQueue] = useState<GameEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<GameEvent | null>(null);
  /**
   * 사건 커서 — '지금까지 화면에 보여 준 마지막 seq'.
   * 온라인은 (방 코드 + 판 ID)별로 sessionStorage에 남겨 새로고침·재접속에서도
   * 이미 본 사건은 다시 뜨지 않고, 못 본 사건만 이어서 뜨게 한다.
   * v8.5 — 코드를 되살려 쓴 다른 판의 커서는 읽지 않는다(값 안의 code·instanceId까지 확인).
   */
  const cursorKey = online?.code ? evCursorKey(online.code, online.instanceId ?? '') : '';
  const onlineCode = online?.code ?? '';
  const onlineInstance = online?.instanceId ?? '';
  const processedCursor = useRef<number>(-1);
  if (processedCursor.current < 0) {
    let saved: number | null = null;
    if (cursorKey) {
      try {
        saved = parseEvCursor(sessionStorage.getItem(cursorKey), onlineCode, onlineInstance);
      } catch {
        /* ignore */
      }
    }
    processedCursor.current = saved ?? (game.events ?? []).reduce((m, e) => Math.max(m, e.seq), 0);
  }
  const queuedIds = useRef<Set<string>>(new Set());
  const booted = useRef(false);
  /** v9.1 — 세계 정세 브리핑은 마운트당 한 번만 판단한다 */
  const briefBooted = useRef(false);
  const markProcessed = useCallback(
    (seq: number) => {
      if (seq <= processedCursor.current) return;
      processedCursor.current = seq;
      if (!cursorKey || !onlineCode) return;
      try {
        sessionStorage.setItem(cursorKey, evCursorValue(seq, onlineCode, onlineInstance));
      } catch {
        /* ignore */
      }
    },
    [cursorKey, onlineCode, onlineInstance],
  );

  // v9.3 — 참가 4개국 건물 12장만 미리 받아 둔다(비차단, 게임 시작을 막지 않는다)
  useEffect(() => {
    preloadBuildings(participatingCountries(game));
    // 판이 바뀌면(국가 구성이 바뀌면) 다시 받는다
  }, [game.seed, game.players.length]);

  // v8.5 — 플레이 중에는 PWA 새 버전이 페이지를 강제 새로고침하지 않는다(홈으로 나가면 반영).
  useEffect(() => {
    setPlaying(true);
    return () => setPlaying(false);
  }, []);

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
      playSfx('round', () => sfx.event(), 600);
      // v9.1 — 챕터가 바뀌면 2초 배너(모달 아님)
      const ch = chapterOf(game.round);
      if (ch.no !== prevChapter.current) {
        prevChapter.current = ch.no;
        const id = Date.now();
        setChapterFlash({ id, text: chapterLabel(game.round), mood: ch.mood });
        window.setTimeout(() => setChapterFlash((cur) => (cur?.id === id ? null : cur)), 2200);
      }
      // v9.1 — 지난 라운드 유지비 실패국에 짧은 붉은 위기 테두리(report.upkeep은 실제 정산 결과)
      const report = game.roundReport;
      if (report?.upkeep) {
        addMapFx(
          game.players
            .filter((p) => report.upkeep[p.id] === false)
            .map((p) => ({ kind: 'upkeep' as const, a: p.id })),
        );
      }
    }
  }, [game.round, game.roundReport, game.players, playSfx, addMapFx]);

  // 새 사건 수집 — 내가 볼 사건(audience=all 또는 나)만, 아직 보여 주지 않은 것만 큐에 넣는다
  useEffect(() => {
    const { fresh } = collectEvents(game.events ?? [], processedCursor.current, game.myId);
    if (!fresh.length) return;
    const add = fresh.filter((e) => !queuedIds.current.has(e.id));
    if (!add.length) return;
    for (const e of add) queuedIds.current.add(e.id);
    setQueue((q) => [...q, ...add]);
  }, [game.events, game.myId]);

  // 한 번에 하나 — 협상 창(pendingDeal)이 떠 있으면 그 응답이 끝난 뒤에 보여 준다
  useEffect(() => {
    if (activeEvent || !queue.length || game.pendingDeal) return;
    // v9.3 — 브리핑 팝업을 읽는 동안에는 사건 배너를 띄우지 않는다(닫으면 순서대로 재생)
    if (briefOpen) return;
    // 연출이 밀렸을 때(대기열 4건 초과) 배너 종류는 한 줄로 묶어 보여 준다
    const { remaining, merged } = mergeBacklog(queue);
    if (merged) {
      const maxSeq = queue
        .filter((e) => BANNER_KINDS.includes(e.kind))
        .reduce((m, e) => Math.max(m, e.seq), merged.seq);
      setQueue(remaining);
      setActiveEvent(merged);
      markProcessed(maxSeq);
      window.setTimeout(() => setActiveEvent(null), MERGED_FLASH_MS);
      return;
    }
    const [next, ...rest] = queue;
    setQueue(rest);
    setActiveEvent(next);
    markProcessed(next.seq);
    if (BANNER_KINDS.includes(next.kind)) {
      if (next.kind === 'tradeDone' && next.data?.aId && next.data?.bId) {
        const aId = next.data.aId;
        const bId = next.data.bId;
        setTradeFx({ key: Date.now(), a: aId, b: bId });
        window.setTimeout(() => setTradeFx(null), 1000);
        // 무역은 제안국만 stats가 올라간다 — 성사 시점에 양국 카드를 함께 강조한다
        addFx([
          { kind: 'trade', id: aId },
          { kind: 'trade', id: bId },
        ]);
      }
      // v9.1 — 원조: 지도 위로 보급 아이콘이 건너간다(비차단 0.9초)
      if (next.kind === 'aidDone' && next.data?.aId && next.data?.bId && next.data.aId !== next.data.bId) {
        addMapFx([{ kind: 'aid', a: next.data.aId, b: next.data.bId }]);
      }
      // v9.1 — 수락 응답 한 마디: 내가 당사자인 협상일 때만 상대 지도자가 말한다
      if (next.kind === 'tradeDone' || next.kind === 'aidDone' || next.kind === 'allianceOther') {
        const aId = next.data?.aId;
        const bId = next.data?.bId;
        const other = aId === game.myId ? bId : bId === game.myId ? aId : undefined;
        // v9.3 — 실제 사람 상대(온라인)에게는 AI 지도자 대사를 띄우지 않는다
        const otherIsAI = !!game.players.find((p) => p.id === other)?.isAI;
        if (other && otherIsAI) {
          const kind = next.kind === 'tradeDone' ? 'trade' : next.kind === 'aidDone' ? 'aid' : 'alliance';
          if (personaAcceptedLine(game, me, other, kind)) {
            const id = Date.now();
            setPersonaFlash({ id, targetId: other, kind });
            window.setTimeout(() => setPersonaFlash((cur) => (cur?.id === id ? null : cur)), 2600);
          }
        }
      }
      const ms = bannerMs(next);
      window.setTimeout(() => setActiveEvent(null), ms);
    } else {
      playSfx('event', () => sfx.event());
    }
  }, [queue, activeEvent, game, me, game.pendingDeal, addFx, addMapFx, markProcessed, playSfx]);

  const closeEvent = () => setActiveEvent(null);

  // 이어하기 — 지금 라운드에 이미 들어와 있는 사건(입찰 공고·내가 당한 배신)은 한 번만 다시 알린다.
  // (새 사건은 위의 seq 대기열이 맡고, 여기서는 마운트 시점의 상태만 본다)
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (game.phase !== 'play') return;
    const boot: GameEvent[] = [];
    if (bidOpen(game)) {
      boot.push({
        id: `boot-bid-${game.round}`,
        seq: -1000,
        round: game.round,
        kind: 'bidOpen',
        audience: 'all',
        text: `R${game.round} ${game.contract.title} 입찰 공고`,
        data: {
          title: game.contract.title,
          icon: game.contract.icon,
          resource: game.contract.resource,
          minBid: game.contract.minBid,
          reward: game.contract.reward,
        },
      });
    }
    for (const c of me.retaliationChoices ?? []) {
      if (c.round !== game.round) continue;
      const last = game.lastBetrayal;
      const known = last && last.byId === c.betrayerId && last.toId === game.myId;
      boot.push({
        id: `boot-betray-${c.betrayerId}-${game.round}`,
        seq: -1000,
        round: game.round,
        kind: 'betrayed',
        audience: game.myId,
        text: '배신당했습니다',
        data: {
          byId: c.betrayerId,
          toId: game.myId,
          resource: known ? last.resource : 'money',
          amount: known ? last.amount : 0,
        },
      });
    }
    if (boot.length) setQueue((q) => [...boot, ...q]);
    // 최초 1회만 — me/goal은 마운트 시점 값으로 충분하다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // v9.3 — R1 세계 정세 브리핑: 새 판(seed)에서 한 번. 중앙 팝업 카드로 띄우고 [확인] 1탭으로 닫는다.
  //  (새 게임은 비밀임무 선택(phase 'goal') 뒤에 play가 되므로 마운트가 아니라 play 진입을 본다)
  useEffect(() => {
    if (briefBooted.current) return;
    if (game.phase !== 'play' || game.round > 1) return;
    // v9.3 — AI가 건 협상이 떠 있으면 먼저 응답한 뒤에 브리핑을 띄운다(팝업이 겹치지 않게)
    if (game.pendingDeal) return;
    briefBooted.current = true;
    try {
      if (localStorage.getItem(`wd.brief.${game.seed}`)) return;
      localStorage.setItem(`wd.brief.${game.seed}`, '1');
    } catch {
      /* 저장소를 못 읽으면 그냥 보여 준다 */
    }
    setBriefOpen(true);
  }, [game.phase, game.round, game.seed, game.pendingDeal]);

  // 브리핑을 읽는 중에 협상이 들어오면(온라인) 브리핑을 먼저 닫아 서로 가리지 않게 한다
  useEffect(() => {
    if (game.pendingDeal) setBriefOpen(false);
  }, [game.pendingDeal]);

  const closeBrief = useCallback(() => {
    setBriefOpen(false);
    try {
      localStorage.setItem(`wd.brief.${game.seed}`, '1');
    } catch {
      /* ignore */
    }
  }, [game.seed]);

  // 배신 — 지도에 붉은 선이 끊긴다(피해 팝업은 이벤트 대기열이 담당)
  useEffect(() => {
    const serial = game.lastBetrayal?.serial ?? -1;
    if (serial === prevBetray.current || !game.lastBetrayal) return;
    prevBetray.current = serial;
    if (game.lastBetrayal.round !== game.round) return;
    setBetrayFx({ key: Date.now(), a: game.lastBetrayal.byId, b: game.lastBetrayal.toId });
    window.setTimeout(() => setBetrayFx(null), 2000);
  }, [game.lastBetrayal, game.round]);

  // 내 차례 전환 — 화면 중앙 플래시 + 골드 펄스 + 차임 (약 1.2초)
  const myTurnNow = game.activeId === game.myId && game.phase === 'play';
  useEffect(() => {
    const wasMine = prevMyTurn.current;
    prevMyTurn.current = myTurnNow;
    if (wasMine || !myTurnNow) return;
    const no = game.turnOrder.slice(0, game.turnIndex + 1).filter((id) => id === game.myId).length;
    setTurnFlash(no);
    playSfx('turn', () => sfx.turn(), 500);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setTurnFlash(null), 1200);
  }, [myTurnNow, game.turnOrder, game.turnIndex, game.myId, playSfx]);

  /* ── v6.5: AI 3개국 턴 — 0.5~0.7초 간격으로 한 나라씩 진행해 템포를 만든다 ── */
  const aiFirst = useRef(true);
  useEffect(() => {
    if (online || game.phase !== 'play' || game.pendingDeal) return;
    // v9.3 — 세계 정세 브리핑 팝업이 떠 있는 동안은 AI가 움직이지 않는다.
    //        (팝업 뒤에서 판이 흐르면 첫 턴을 놓치고, AI 협상창이 브리핑을 가로막는다)
    if (briefOpen) return;
    const act = game.players.find((p) => p.id === game.activeId);
    if (!act?.isAI) return;
    // 시트·확인 팝업이 떠 있으면 닫힌 뒤에 이어 간다(팝업 뒤에서 판이 흘러가지 않게)
    if (sheet || (activeEvent && !BANNER_KINDS.includes(activeEvent.kind))) return;
    const delay = aiFirst.current ? 380 : 560;
    const t = window.setTimeout(() => {
      aiFirst.current = false;
      const next = stepAITurn(game);
      if (next !== game) setGame(next);
    }, delay);
    return () => window.clearTimeout(t);
  }, [online, game, sheet, activeEvent, setGame, briefOpen]);

  /**
   * v9.4 — 첫 플레이 미니 팁: 지금 조건이 맞는, 아직 안 본 팁 하나만.
   * 게임 상태를 바꾸지 않고(턴·순서·자원 영향 0) 팝업이 뜨면 화면에서만 감춘다.
   */
  useEffect(() => {
    if (tipsOff || tip) return;
    if (game.phase !== 'play') return;
    if (sheet || activeEvent || game.pendingDeal || briefOpen) return;
    const next = nextTip(game, me, seenTips.current);
    if (!next) return;
    seenTips.current = [...seenTips.current, next];
    saveSeenTips(seenTips.current);
    setTip(next);
    // turnSerial·round가 바뀔 때만 다시 본다 — 나머지는 화면 상태
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.turnSerial, game.round, game.phase, tip, tipsOff, sheet, activeEvent, game.pendingDeal, briefOpen]);

  // v9.4 — 팁 띠는 다른 팝업·토스트가 없을 때만 화면에 보인다(레이아웃은 그대로)
  const tipVisible = !!tip && !toast && !briefOpen && !sheet && !activeEvent && !game.pendingDeal;

  /**
   * v9.4 — 팁 띠가 실제로 보이는 동안에만 20초를 센다.
   * (브리핑·협상 창을 읽는 시간에 팁이 소리 없이 지나가 버리지 않게)
   */
  useEffect(() => {
    if (!tipVisible) return;
    const t = window.setTimeout(() => setTip(null), 20000);
    return () => window.clearTimeout(t);
  }, [tipVisible, tip]);

  /* ── v8.4: 저장이 실패해 서버 상태로 되돌렸을 때, 이미 띄운 행동 토스트도 거둔다 ──
     ("차례를 넘겼습니다"가 남아 있으면 화면(내 차례)과 모순된다) */
  useEffect(() => {
    if (onlineNotice?.tone === 'warn') setToast(null);
  }, [onlineNotice?.text, onlineNotice?.tone]);

  if (game.phase === 'finished') {
    return (
      <ResultScreen
        game={game}
        onRestart={onExit}
        onRematch={onRematch}
        onRematchNewCountry={onRematchNewCountry}
        rematchHint={rematchHint}
        online={!!online}
      />
    );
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
  // v8.1 — 나라별 유지비(독일 Lv.2+ 기술 −1)를 쓴다. 공통 표를 쓰면 화면과 정산이 어긋난다
  const upkeepNeed = upkeepFor(game, me);
  const upkeepNext = upkeepForNext(game, me);
  // 발전 버튼 — 자원 부족을 구체적으로 (💰3 ⚡1 부족), 최고 단계는 '발전 완료'
  const devNeed = devCost(game, me);
  const devMaxed = me.dev >= RULES.dev.max;
  const devLack: { k: ResourceKey; n: number }[] = [
    ...(devNeed.money > me.res.money ? [{ k: 'money' as const, n: devNeed.money - me.res.money }] : []),
    ...(devNeed.energy > me.res.energy ? [{ k: 'energy' as const, n: devNeed.energy - me.res.energy }] : []),
    ...(devNeed.tech > me.res.tech ? [{ k: 'tech' as const, n: devNeed.tech - me.res.tech }] : []),
  ];
  const myAllies = alliesOf(game, me);
  // 자원 바 — 이번 라운드 유지비를 내고 나면 1개 이하로 남는 칸은 '유지비 주의'
  // (정확히 맞아 0개가 남는 경우도 경고, 이미 모자란 칸은 기존 빨강 '−n' 표시)
  const upkeepWatch = (k: 'money' | 'food' | 'energy' | 'tech'): number | null => {
    const need = upkeepNeed[k];
    if (!need) return null;
    const left = me.res[k] - need;
    return left >= 0 && left <= 1 ? left : null;
  };
  // 즉시 협상 — 내게 온 창인지, 남의 응답을 기다리는 중인지
  const deal = game.pendingDeal;
  const dealForMe = !!deal && deal.toId === game.myId;
  const dealElsewhere = !!deal && deal.toId !== game.myId;
  // 중요 확인 팝업(입찰 공고·배신 피해·입찰 결과)이 떠 있는 동안은 새 행동을 받지 않는다
  const awaitingConfirm = !!activeEvent && !BANNER_KINDS.includes(activeEvent.kind);
  // v8.5 — 연결이 끊긴 동안(배너가 뜬 상태)에는 행동 버튼을 잠근다.
  //        서버에 못 쓴 행동이 기기에만 쌓여 판이 어긋나는 것을 막는다.
  const offlineLock = !!online?.offline;
  const canAct = myTurn && !deal && !awaitingConfirm && !online?.busy && !offlineLock;
  const dealTarget = dealElsewhere ? playerOf(game, deal!.toId) : null;
  const actionNo = game.turnOrder.slice(0, game.turnIndex + 1).filter((id) => id === game.myId).length;
  // 속보 1줄 — 배신·동맹·계약 수주·선두 변경 같은 중요 소식이 일반 소식에 덮이지 않는다
  const importantNews = [...game.news].reverse().find((n) => (n.priority ?? 0) >= 2 && game.round - n.round <= 1);
  const latestNews = importantNews ?? game.news[game.news.length - 1];
  const newsImportant = (latestNews?.priority ?? 0) >= 2;
  const humans = game.players.filter((p) => !p.isAI || p.aiStandIn);
  const isOnline = humans.length > 1;
  // v8.4 — 방장이면 다른 사람 좌석의 AI 대행을 켜고 끌 수 있다
  const standInTargets = online?.host && online.code ? standInCandidates(game, game.myId) : [];
  const event = game.event;
  const openBid = bidOpen(game);
  const c = game.contract;
  const myBid = c.bids[game.myId] ?? 0;
  const iBid = c.submitted.includes(game.myId);
  const prod = game.production[game.myId];
  const nextId = game.turnOrder[game.turnIndex + 1];
  const nextP = nextId ? playerOf(game, nextId) : null;
  const nextLabel = nextP ? (
    <>
      <CountryFlag id={nextP.country} /> {country(nextP.country).short}
    </>
  ) : (
    '다음 라운드'
  );
  const econOrder = [...game.players].sort((a, b) => economyWorth(b.res) - economyWorth(a.res));
  const econRank = econOrder.findIndex((p) => p.id === game.myId) + 1;
  const aidGiveLeft = RULES.aid.maxGive - me.aidGiven;
  const banner =
    activeEvent && BANNER_KINDS.includes(activeEvent.kind) ? eventBannerText(game, activeEvent) : null;
  // 행동 연출 — 국가 카드·지도·자원 바에 같은 종류의 강조를 붙인다(약 0.5~0.9초)
  const fxOf = (id: string) => fxList.find((f) => f.id === id);
  // 카드·마커 강조 — 같은 순간에 여러 연출이 겹치면 행동 연출이 자원 변화 표시를 이긴다
  const PRIORITY: Record<FxKind, number> = { betray: 5, dev: 4, alliance: 4, trade: 4, aid: 4, leader: 3, market: 2, star: 1, res: 0 };
  const pulse: Record<string, FxKind> = {};
  const pulseRank: Record<string, number> = {};
  for (const f of fxList) {
    const pairs: [string | undefined, FxKind][] = [
      [f.id, f.kind],
      [f.a, f.kind === 'alliance' ? 'alliance' : f.kind],
      [f.b, f.kind === 'alliance' ? 'alliance' : f.kind],
    ];
    for (const [id, kind] of pairs) {
      if (!id) continue;
      if ((pulseRank[id] ?? -1) <= PRIORITY[kind]) {
        pulse[id] = kind;
        pulseRank[id] = PRIORITY[kind];
      }
    }
  }
  const allyFx = [...fxList].reverse().find((f) => f.kind === 'alliance') ?? null;
  const myFx = fxOf(game.myId);
  // v9.4 — 참모 한 줄: 구체적 수치·대상 + 바로 열 버튼
  const advice = game.phase === 'play' && me.advisor ? advisorAdvice(game, me) : null;
  const openAdvice = () => {
    if (!advice?.sheet) return;
    if (advice.sheet === 'trade' && advice.targetId) setTradeTarget(advice.targetId);
    setSheet(advice.sheet);
  };

  const run = (a: Action) => {
    // v8.5 — 연결이 끊긴 동안 걸어 둔 입력 잠금(서버에 못 쓰는 행동을 쌓지 않는다)
    if (online?.offline) {
      showToast('연결이 끊겨 입력을 잠갔습니다 — 다시 연결되면 이어갈 수 있어요');
      return;
    }
    // v8.4 — 저장이 끝나기 전에 들어온 두 번째 행동은 버린다(동시 덮어쓰기 방지)
    if (online?.busy) {
      showToast('저장 중입니다 — 잠시만 기다려 주세요');
      return;
    }
    // v8.5 — 같은 프레임에 두 번 눌렸을 때(sending 상태가 아직 화면에 안 올라온 순간)도 한 번만 처리한다.
    //        저장이 끝나면(online.busy === false) 아래 effect가 잠금을 풀어 준다.
    if (online && sendGate.current) return;
    // v6.5: AI 턴은 UI가 한 칸씩(0.5~0.7초) 진행한다 — 온라인은 기존처럼 한 번에 확정
    const result = applyAction(game, a, game.myId, !paced);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    if (online) sendGate.current = true;
    const turnChanged = result.state.activeId !== game.activeId || result.state.round !== game.round;
    aiFirst.current = true;
    setGame(result.state);
    if (result.message) {
      // 거절은 이벤트 대기열의 사유 팝업이 맡는다 — 토스트를 겹치지 않게 띄우지 않는다
      if (!/거절/.test(result.message)) showToast(result.message);
    }
    if (a.type === 'dev' || a.type === 'bid' || a.type === 'market' || a.type === 'betray' || a.type === 'allianceOffer') {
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
          <span>
            <CountryFlag id={me.country} title={`${country(me.country).short} 국기`} />
          </span>
          <b>{country(me.country).short}</b>
          <em>내 국가</em>
        </div>
        <div className="bd-round" title={`${game.round} / ${game.maxRounds} 라운드`}>
          <b>R{game.round}</b>
          <span>/{game.maxRounds}</span>
          <em className="bd-ch" title={chapterLabel(game.round)}>
            CH.{chapterOf(game.round).roman}
          </em>
        </div>
        <button
          type="button"
          className="bd-stars"
          onClick={() => setSheet('star')}
          aria-label={`내 별 ${me.stars} · ${info.rank}위${info.gap ? ` · 선두와 ${info.gap}별 차` : ' · 선두'}`}
          title={`내 별 ${me.stars} · ${info.rank}위${info.gap ? ` (선두와 ${info.gap}별 차)` : ' (선두)'}`}
        >
          <b>
            <ResourceIcon k="star" size={13} /> {me.stars}
          </b>
          <em>{info.gap ? `−${info.gap}` : '선두'}</em>
          {info.rank > 1 && <i>{info.rank}위</i>}
        </button>
        <button
          type="button"
          className="icon-btn bd-goal"
          onClick={() => setSheet('goal')}
          aria-label="내 비밀 목표와 진행 상황"
        >
          <UIIcon k="goal" size={17} title="비밀임무" />
        </button>
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          <UIIcon k={muted ? 'mute' : 'sound'} size={17} title={muted ? '소리 꺼짐' : '소리 켜짐'} />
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
              className={`bc ${isMe ? 'is-me' : ''} ${isActive ? 'is-active' : ''} ${i === 0 ? 'is-first' : ''} ${
                pulse[p.id] ? `is-fx-${pulse[p.id]}` : ''
              }`}
              style={{ ['--cc' as string]: d.color }}
              onClick={() => openCountry(p.id)}
              aria-label={`${d.name} 전황 보기`}
            >
              <span className="bc-n">{i === 0 ? <UIIcon k="crown" size={12} /> : i + 1}</span>
              <span className="bc-flag">
                <CountryFlag id={p.country} title={`${d.short} 국기`} />
              </span>
              <span className="bc-main2">
                <b>
                  <i className="bc-spec" aria-hidden>
                    <ResourceIcon k={d.specialty} size={12} />
                  </i>
                  {d.short}
                </b>
                <span>
                  <ResourceIcon k="star" size={11} /> {p.stars} · Lv{p.dev}
                  {(p.allyIds ?? []).length ? ` ·🤝${p.allyIds.length}` : ''}
                  {(p.retaliationChoices ?? []).length ? ' ·⚔️' : ''}
                </span>
                <span className={`bc-last ${p.lastAction ? '' : 'is-idle'}`}>
                  {p.lastAction ? `직전 ${p.lastAction}` : '대기'}
                </span>
              </span>
              {isActive && <i className="bc-turn">{game.pendingDeal ? '협상' : isMe ? '내 차례' : '차례'}</i>}
              {p.aiStandIn && (
                <i className="bc-ai" aria-label="AI 대행 중">
                  🤖 AI
                </i>
              )}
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
            <b>지금 입찰 — {c.title}</b>
            <span>
              <ResourceIcon k={c.resource} size={12} /> 최소 {c.minBid}개 · 수주 <em>+{c.reward}</em>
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

      <div className={`bd-res ${myFx ? `is-fx-${myFx.kind}` : ''}`}>
        {RES_ORDER.map((k) => {
          const watch = upkeepWatch(k);
          const need = upkeepNeed[k];
          const short = up[k] > 0;
          return (
            <button
              type="button"
              key={k}
              className={`brs ${short ? 'is-short' : ''} ${!short && watch !== null ? 'is-upkeep' : ''} ${k === 'money' ? 'is-money' : ''}`}
              onClick={() => setSheet('res')}
              title={
                short
                  ? `유지비 부족 — 이번 라운드 ${RESOURCE_LABEL[k].icon}${need} 필요 (${RESOURCE_LABEL[k].name} ${up[k]} 부족)`
                  : watch !== null
                    ? `유지비 주의 — ${RESOURCE_LABEL[k].icon}${need}를 내면 ${RESOURCE_LABEL[k].name} ${watch}개만 남습니다`
                    : undefined
              }
              aria-label={`${RESOURCE_LABEL[k].name} ${me.res[k]}${short ? ' — 유지비 부족' : !short && watch !== null ? ' — 유지비 주의' : ''} — 자원 상세 보기`}
            >
              <span className="brs-ic">
                <ResourceIcon k={k} size={16} />
              </span>
              <b>{me.res[k]}</b>
              {prod && <i className="lock">+{prod[k]}</i>}
              {short && <em className="short">−{up[k]}</em>}
              {!short && watch !== null && need > 0 && <i className="upw">주의</i>}
            </button>
          );
        })}
        <button type="button" className="brs-dev" onClick={() => setSheet('dev')} aria-label={`국가 발전 Lv.${me.dev} — 발전 시트 열기`}>
          <span className="brs-ic"><UIIcon k="dev" size={16} /></span>
          <b>Lv{me.dev}</b>
        </button>
      </div>

      <div className="v51-stage">
        {online?.offline && (
          <div className="net-alert is-offline" role="status">
            ⚠️ 연결이 끊겼습니다 · 재연결 시도 중 · 입력 잠김
          </div>
        )}
        {onlineNotice && (
          <div className={`net-alert ${onlineNotice.tone === 'ok' ? 'is-ok' : ''}`} role="status">
            {onlineNotice.text}
          </div>
        )}
        <div className="v51-map-wrap">
          <div className="bd-map">
            <WorldMap
              state={game}
              onSelect={(id) => openCountry(id)}
              tradeFx={tradeFx}
              betrayFx={betrayFx}
              pulse={pulse}
              allyFx={allyFx}
              fx={mapFx}
            />
            {event && (
              <button type="button" className="v51-event" onClick={() => setSheet('news')}>
                {event.icon} {event.title}
              </button>
            )}
          </div>
          {/* v9.3 — 세계 정세 브리핑은 중앙 팝업 카드: 지도 위에 겹쳐 작은 글씨로 읽던 방식을 버렸다 */}
          {briefOpen && (
            <Modal onClose={closeBrief} title="세계 정세 브리핑">
              <div className="brief-card">
                <span className="eyebrow">R1 · {chapterLabel(1)}</span>
                <h3 className="brief-title">세계 정세 브리핑</h3>
                <div className="brief-teams">
                  {worldBriefModel(game).teams.map((t) => (
                    <div key={t.country} className={`brief-team ${t.country === me.country ? 'is-me' : ''}`}>
                      <span className="bt-flag">
                        <CountryFlag id={t.country} title={`${t.short} 국기`} />
                      </span>
                      <b>{t.short}</b>
                      <span className="bt-spec">
                        <ResourceIcon k={t.specialty} size={13} /> {t.specialtyLabel}
                      </span>
                      <em>{t.label}</em>
                    </div>
                  ))}
                </div>
                <ul className="brief-lines">
                  <li>{worldBriefModel(game).lines[0]}</li>
                  <li className="brief-comp">
                    {worldBriefModel(game).groups.map((g) => (
                      <span key={g.key} className="bc-group">
                        <ResourceIcon k={g.key} size={14} />
                        {g.label} {g.count}개국
                        <em>({g.names.join('·')})</em>
                      </span>
                    ))}
                  </li>
                  <li>{worldBriefModel(game).lines[2]}</li>
                </ul>
                <button type="button" className="btn btn-primary btn-block" onClick={closeBrief}>
                  확인
                </button>
              </div>
            </Modal>
          )}
          {/* 범례는 지도 바깥 아래로 — 어떤 나라의 마커·별 배지도 가리지 않는다 */}
          <div className="bd-legend is-below">
            <span>
              <i className="blg lg-ally" /> 동맹
            </span>
            <span>
              <i className="blg lg-betray" /> 배신
            </span>
            <button type="button" className="lg-awards" onClick={() => setSheet('awards')} aria-label="공개상 실시간 현황">
              <UIIcon k="medal" size={13} /> 공개상
            </button>
            <span className="lg-hint">나라를 누르면 전황</span>
          </div>
        </div>

        <button type="button" className="bd-news" onClick={() => setSheet('news')} aria-label="속보 전체 보기">
          <span className="bn-live">📡 속보</span>
          <span className={`bn-text ${newsImportant ? 'is-important' : ''}`}>
            {latestNews ? cleanFlags(latestNews.text) : '아직 속보가 없습니다.'}
          </span>
          <span className="bn-more">전체 ›</span>
        </button>
        {toast && !activeEvent && !game.pendingDeal && !sheet && !briefOpen && <div className="toast">{toast}</div>}
      </div>

      <div className="v51-deck">
        {/* v9.4 — 첫 플레이 1줄 팁(레이아웃을 밀지 않는 띠) */}
        {tipVisible && (
          <div className="mini-tip" role="status" aria-live="polite">
            <span className="mt-tag">TIP</span>
            <span className="mt-text">{TIP_DEFS[tip].text}</span>
            <button type="button" className="mt-close" onClick={() => setTip(null)} aria-label="팁 닫기">
              ✕
            </button>
            <button
              type="button"
              className="mt-off"
              onClick={() => {
                setTipsOff(true);
                setTipsEnabled(false);
                setTip(null);
              }}
            >
              다시 보지 않기
            </button>
          </div>
        )}
        {advice && (
          <div className="bd-advisor is-advice">
            <span className="adv-line">
              <UIIcon k="compass" size={13} /> {advice.text}
            </span>
            {advice.sheet && (
              <button type="button" className="adv-open" onClick={openAdvice} aria-label={`${advice.label} — 해당 화면 열기`}>
                {advice.label} ›
              </button>
            )}
          </div>
        )}

        <div className={`bd-turn ${myTurn ? 'is-mine' : ''} ${deal ? 'is-dealing' : ''}`}>
          <div className="bt-text">
            {dealElsewhere && dealTarget ? (
              <>
                <b className="bt-wait">⏳ {country(dealTarget.country).short} 응답 대기 중…</b>
                <span>
                  {deal!.kind === 'trade' ? '무역' : deal!.kind === 'aid' ? '원조' : '동맹'} 협상 · 응답 오면 자동 진행
                </span>
              </>
            ) : (
              <>
                <b>
                  {myTurn ? (
                    `내 차례 ${actionNo}/2`
                  ) : active ? (
                    <>
                      <CountryFlag id={active.country} /> {country(active.country).short} 차례
                    </>
                  ) : (
                    ''
                  )}
                </b>
                <span>
                  {myTurn ? '' : active?.isAI ? 'AI가 움직이는 중 · ' : '상대 입력 대기 · '}
                  다음 {nextLabel}
                </span>
              </>
            )}
          </div>
          {up.any && (
            <div className="bt-food is-short">
              {up.short.map((k) => (
                <ResourceIcon key={k} k={k} size={12} />
              ))}{' '}
              부족 ⭐−1
            </div>
          )}
          {online?.code && (
            <button type="button" className="bt-room" onClick={copyRoom} aria-label={`방 코드 ${online.code} 복사`}>
              {copied ? '복사됨' : `방 ${online.code}`}
              {!copied && isOnline ? ` · ${humans.length}인` : ''}
            </button>
          )}
          {online?.busy && (
            <span className="bt-sending" role="status">
              ⏳ 저장 중
            </span>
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
            <span className="bact-ico">
              <UIIcon k="dev" size={20} />
            </span>
            <span className="bact-tx">
              <b>발전</b>
              <em className={devMaxed ? 'is-done' : devLack.length ? 'is-lack' : ''}>
                {devMaxed ? (
                  '발전 완료'
                ) : devLack.length ? (
                  <>
                    {devLack.map((x, i) => (
                      <span key={x.k} className="bact-lack">
                        {i > 0 ? ' ' : ''}
                        <ResourceIcon k={x.k} size={11} /> {x.n}
                      </span>
                    ))}{' '}
                    부족
                  </>
                ) : me.dev + 1 === 3 ? (
                  '분기 선택 · 1턴'
                ) : (
                  <>
                    <ResourceIcon k="star" size={11} />+{devStarReward(me.dev + 1)} · Lv{me.dev + 1}
                  </>
                )}
              </em>
            </span>
          </button>
          <button type="button" className="bact act-trade" disabled={!canAct} onClick={() => openTrade()}>
            <span className="bact-ico">
              <UIIcon k="trade" size={20} />
            </span>
            <span className="bact-tx">
              <b>무역</b>
              <em>협상·시장</em>
            </span>
          </button>
          <button type="button" className="bact act-ally" disabled={!canAct} onClick={() => setSheet('alliance')}>
            <span className="bact-ico">
              <UIIcon k="diplomacy" size={20} />
            </span>
            <span className="bact-tx">
              <b>외교</b>
              <em className={(me.retaliationChoices ?? []).length ? 'is-warn' : ''}>
                {(me.retaliationChoices ?? []).length
                  ? '⚔️ 보복 가능'
                  : myAllies.length
                    ? `🤝 ${myAllies.length}/${RULES.alliance.max} 동맹 중`
                    : '동맹 체결'}
              </em>
            </span>
          </button>
          <button type="button" className="bact act-aid" disabled={!canAct} onClick={() => setSheet('aid')}>
            <span className="bact-ico">
              <UIIcon k="aid" size={20} />
            </span>
            <span className="bact-tx">
              <b>원조</b>
              <em className={aidGiveLeft <= 0 ? 'is-done' : !myAllies.length ? 'is-lack' : ''}>
                {!myAllies.length
                  ? '동맹 필요'
                  : aidGiveLeft > 0
                    ? `+1 · ${me.aidGiven}/${RULES.aid.maxGive}`
                    : '제공 완료'}
              </em>
            </span>
          </button>
        </div>

        {turnFlash !== null && !briefOpen && (
          <div
            className={`turn-flash ${banner ? 'is-over-banner' : ''} ${game.pendingDeal ? 'is-over-sheet' : ''}`}
            role="status"
            aria-live="polite"
          >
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
      {sheet === 'res' && <ResourceSheet game={game} me={me} onClose={() => setSheet(null)} />}
      {sheet === 'goal' && <GoalSheet game={game} me={me} onClose={() => setSheet(null)} />}
      {sheet === 'news' && (
        <Modal onClose={() => setSheet(null)} title="외교 속보" center={false}>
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
                    {cleanFlags(n.text)}
                    {mine && <em className="nr-terms"> · {n.trade!.terms}</em>}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="tiny-note">남의 무역은 체결 사실만 — 교환 품목·수량은 당사자만 봅니다.</p>
        </Modal>
      )}

      {sheet === 'awards' && (
        <Modal onClose={() => setSheet(null)} title="공개상 현황" center={false}>
          <div className="sheet-head">
            <div>
              <h3>
                <UIIcon k="medal" size={16} /> 공개상 3종 — 지금 선두
              </h3>
              <p>10라운드가 끝날 때 이 순위 그대로면 각 ⭐+1 · 동률이면 해당 나라 모두.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="awlive">
            {liveAwards(game).map((row) => {
              const list = [...game.players].sort(
                (a, b) => row.metric[b.id] - row.metric[a.id] || b.stars - a.stars || a.id.localeCompare(b.id),
              );
              const top = Math.max(1, row.top);
              return (
                <div key={row.key} className={`awcard ${row.key}`}>
                  <div className="awhead">
                    <b>
                      {row.icon} {row.label}
                    </b>
                    <em>
                      {row.hint} · {row.top <= 0 ? '아직 없음' : row.tie ? '공동 1위' : '1위'}
                    </em>
                  </div>
                  {list.map((p) => {
                    const lead = row.ids.includes(p.id);
                    return (
                      <div key={p.id} className={`awrow ${lead ? 'is-lead' : ''} ${p.id === game.myId ? 'is-me' : ''}`}>
                        <CountryFlag id={p.country} title={`${country(p.country).short} 국기`} />
                        <b>{country(p.country).short}</b>
                        <span className="awbar">
                          <i style={{ width: `${Math.min(100, (row.metric[p.id] / top) * 100)}%` }} />
                        </span>
                        <em>{row.metric[p.id]}</em>
                        {lead && (
                          <i className="awstar">
                            <ResourceIcon k="star" size={11} />+1
                          </i>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <p className="tiny-note">
            경제 = 자원 환산(
            <ResourceIcon k="money" size={11} />1 <ResourceIcon k="food" size={11} />2{' '}
            <ResourceIcon k="energy" size={11} />3 <ResourceIcon k="tech" size={11} />3) · 무역 = 교역 횟수 · 원조 ={' '}
            <b>제공 성공</b> 횟수.
          </p>
        </Modal>
      )}

      {sheet === 'star' && (
        <Modal onClose={() => setSheet(null)} title="성장 별" center={false}>
          <div className="sheet-head">
            <div>
              <h3>
                <ResourceIcon k="star" size={18} /> {me.stars}{' '}
                <em className="dim">
                  {info.rank}위 · {game.maxRounds}라운드 뒤 최다 별
                </em>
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
              { k: 'dev' as const, label: '국가 발전', hint: 'Lv.2 +1 · Lv.3 +1 · Lv.4 +2 · Lv.5 +2' },
              { k: 'trade' as const, label: '신규 교역', hint: '새 나라와 첫 거래 +2 (최대 3개국)' },
              { k: 'contract' as const, label: '특별 계약', hint: '수주 +3 (3·6·9R)' },
              { k: 'alliance' as const, label: '첫 동맹', hint: `양국 +${RULES.alliance.firstStar} (게임당 1회)` },
              { k: 'aid' as const, label: '원조', hint: `제공 성사 +1 (최대 ${RULES.aid.maxGive}회)` },
              { k: 'betray' as const, label: '배신 페널티', hint: `2번째 배신부터 ${RULES.betray.penalty}` },
              { k: 'upkeep' as const, label: '유지비', hint: '라운드마다 4자원 점진 상승 · 부족 −1' },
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
            <button type="button" className="sb-row sb-goal" onClick={() => setSheet('goal')}>
              <span>
                <b>비밀임무</b>
                <em>{me.goal ? '진행 상황 · 나에게만' : '종료 시 공개'}</em>
              </span>
              <strong>{me.goal ? '진행 ›' : '—'}</strong>
            </button>
            <button type="button" className="sb-row sb-goal" onClick={() => setSheet('awards')}>
              <span>
                <b>공개상 3종</b>
                <em>경제·무역·원조 1위</em>
              </span>
              <strong>현황 ›</strong>
            </button>
            <div className="sb-row">
              <span>
                <b>내 경제력</b>
                <em>
                  <ResourceIcon k="money" size={10} />1 <ResourceIcon k="food" size={10} />2{' '}
                  <ResourceIcon k="energy" size={10} />3 <ResourceIcon k="tech" size={10} />3 환산 · {econRank}위
                </em>
              </span>
              <strong>{economyWorth(me.res)}</strong>
            </div>
            <div className="sb-row">
              <span>
                <b>이번 라운드 유지비</b>
                <em>
                  {upkeepNext
                    ? `다음 라운드 ${RESOURCE_LABEL.food.icon}${upkeepNext.food}` +
                      `${upkeepNext.money ? ` ${RESOURCE_LABEL.money.icon}${upkeepNext.money}` : ''}` +
                      `${upkeepNext.energy ? ` ${RESOURCE_LABEL.energy.icon}${upkeepNext.energy}` : ''}` +
                      `${upkeepNext.tech ? ` ${RESOURCE_LABEL.tech.icon}${upkeepNext.tech}` : ''}`
                    : '마지막 라운드'}
                </em>
              </span>
              <strong className={up.any ? 'minus' : ''}>
                {RES_ORDER.filter((k) => upkeepNeed[k] > 0).map((k) => (
                  <span key={k} className="nu-item">
                    <ResourceIcon k={k} size={11} />
                    {upkeepNeed[k]}
                  </span>
                ))}
              </strong>
            </div>
            <div className="sb-row total">
              <span>
                <b>목표</b>
                <em>{game.maxRounds}라운드 완주 후 최다 별 · 동점은 경제력 우위</em>
              </span>
              <strong>
                <ResourceIcon k="star" size={12} />
                {me.stars} · {info.rank}위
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
                  <span>{cleanFlags(e.note)}</span>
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
          <label className="toggle-line" style={{ marginTop: 12 }}>
            <input
              type="checkbox"
              checked={!!me.advisor}
              onChange={(e) => {
                sfx.tap();
                // 참고 안내(참모)는 언제든 켜고 끌 수 있다 — 시작 화면 대신 여기서 고른다
                const next = structuredClone(game);
                const mine = next.players.find((p) => p.id === next.myId);
                if (mine) mine.advisor = e.target.checked;
                setGame(next);
              }}
            />
            <span>행동 참고 안내 받기</span>
          </label>
          <p className="tiny-note">
            켜면 속보 아래에 지금 할 만한 행동을 숫자·상대와 함께 알려 줍니다(강제 아님).
          </p>
          <label className="toggle-line">
            <input
              type="checkbox"
              checked={!tipsOff}
              onChange={(e) => {
                sfx.tap();
                setTipsOff(!e.target.checked);
                setTipsEnabled(e.target.checked);
              }}
            />
            <span>첫 플레이 팁 보기</span>
          </label>
          <p className="tiny-note">한 번 본 팁은 다시 뜨지 않습니다(게임 진행에는 영향 없음).</p>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            style={{ marginTop: 6 }}
            onClick={() => {
              sfx.tap();
              resetTips();
              seenTips.current = [];
              setTip(null);
              setTipsOff(!tipsEnabled());
              showToast('팁 기록을 초기화했습니다 — 다시 도움말이 뜹니다');
            }}
          >
            본 팁 기록 초기화
          </button>
          {standInTargets.length > 0 && (
            <div className="standin-box">
              <h3>🤖 AI 대행</h3>
              <p className="tiny-note">
                잠시 자리를 비운 참가자의 차례·협상을 AI가 대신합니다. 그 사람이 다시 접속하면 자동으로 직접
                조작으로 돌아갑니다.
              </p>
              <div className="standin-list">
                {standInTargets.map((p) => {
                  const d = country(p.country);
                  return (
                    <div key={p.id} className={`standin-row ${p.aiStandIn ? 'is-on' : ''}`}>
                      <span className="standin-who">
                        <CountryFlag id={p.country} title={`${d.short} 국기`} />
                        <b>{p.name}</b>
                        <em>{d.short}</em>
                      </span>
                      <button
                        type="button"
                        className={`btn ${p.aiStandIn ? 'btn-ghost' : 'btn-primary'} standin-btn`}
                        onClick={() => onToggleStandIn?.(p.id, !p.aiStandIn)}
                        aria-label={`${p.name} ${p.aiStandIn ? 'AI 대행 끄기' : 'AI 대행 켜기'}`}
                      >
                        {p.aiStandIn ? 'AI 대행 끄기' : 'AI 대행 켜기'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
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
        <Modal onClose={() => {}} title="비밀임무 선택">
          <span className="eyebrow">Secret Mission · 4장 중 1장</span>
          <h3 style={{ marginTop: 6 }}>
            <UIIcon k="goal" size={16} /> 비밀임무를 고르세요
          </h3>
          <p>
            네 장 모두 같은 조건으로 주어집니다. 다른 나라에 공개되지 않고, 게임이 끝날 때 달성하면 카드의 보상 별을 받습니다.
          </p>
          {me.goal ? (
            <div className="goal-wait">
              🕐 선택 완료 — {goalDef(me.goal)?.label ?? '임무'} 선택
              <br />
              다른 참가자를 기다리는 중입니다…
            </div>
          ) : (
            <div className="goal-list is-mission">
              {me.goals.map((gid) => {
                const g = goalDef(gid);
                if (!g) return null;
                return (
                  <button
                    key={gid}
                    type="button"
                    className="goal-card mission-card"
                    aria-label={`${g.label} 달성 별 ${goalBonus(g)}`}
                    onClick={() => {
                      sfx.select();
                      run({ type: 'setGoal', goal: g.id });
                    }}
                  >
                    <span className="gm-top">
                      <b>{g.label}</b>
                      <em className="gm-star">
                        달성 <ResourceIcon k="star" size={11} />+{goalBonus(g)}
                      </em>
                    </span>
                    <span className="gm-hint">{g.hint}</span>
                  </button>
                );
              })}
            </div>
          )}
          {!me.goal && <p className="tiny-note" style={{ marginTop: 10 }}>한 번 고르면 바꿀 수 없습니다. 상단 <UIIcon k="goal" size={12} /> 버튼으로 진행 상황을 언제든 확인하세요.</p>}
        </Modal>
      )}

      {dealForMe && (
        <DealSheet key={`deal-${game.round}-${game.turnSerial}`} game={game} me={me} onAction={run} />
      )}

      {/* ── 이벤트 대기열 — 엔진이 붙인 순서대로 하나씩 보여 준다 ── */}
      {activeEvent?.kind === 'bidOpen' && (
        <Modal onClose={closeEvent} title="특별 계약 입찰 공고" center>
          <span className="eyebrow">Contract auction · R{activeEvent.round}</span>
          <h3 style={{ marginTop: 6 }}>
            {activeEvent.data?.icon} {activeEvent.data?.title}
          </h3>
          {c && c.round === activeEvent.round && <p>{c.detail}</p>}
          <div className="contract-facts is-announce">
            <div>
              <span>요구 자원</span>
              <b>
                <ResourceIcon k={activeEvent.data?.resource ?? 'food'} size={12} />{' '}
                {RESOURCE_LABEL[activeEvent.data?.resource ?? 'food'].name} · 최소 {activeEvent.data?.minBid}개
              </b>
            </div>
            <div>
              <span>수주 보상</span>
              <b className="gold">⭐ +{activeEvent.data?.reward}</b>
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
            <button type="button" className="btn btn-ghost" onClick={closeEvent}>
              나중에
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                closeEvent();
                setSheet('bid');
              }}
            >
              입찰하러 가기
            </button>
          </div>
        </Modal>
      )}

      {activeEvent?.kind === 'bidResult' && (
        <Modal onClose={closeEvent} title={`R${activeEvent.round} 입찰 결과`} center>
          <BidResultCard key={activeEvent.id} game={game} e={activeEvent} onClose={closeEvent} />
        </Modal>
      )}

      {/* 내가 당한 배신 — 탈취 내역과 보복 가능 여부(여러 명에게 연속 배신당해도 각각 남는다) */}
      {activeEvent?.kind === 'betrayed' && (
        <Modal onClose={closeEvent} title="배신" center>
          <span className="eyebrow">Betrayal</span>
          <h3 style={{ marginTop: 6 }}>
            🚨 {country(playerOf(game, activeEvent.data?.byId ?? game.myId).country).short}의 배신
          </h3>
          <p>동맹이 깨졌습니다 — 내 특화 자원을 빼앗겼습니다.</p>
          <div className="betray-plunder">
            <span>
              <ResourceIcon k={activeEvent.data?.resource ?? 'money'} size={26} />
            </span>
            <b>
              {RESOURCE_LABEL[activeEvent.data?.resource ?? 'money'].name} −{activeEvent.data?.amount ?? 0}
            </b>
            <em>{country(playerOf(game, activeEvent.data?.byId ?? game.myId).country).short}이(가) 가져감</em>
          </div>
          <p className="tiny-note">
            {(me.retaliationChoices ?? []).some((x) => x.betrayerId === activeEvent.data?.byId)
              ? `보복할 수 있습니다 — 내 다음 차례에 1턴을 쓰면 다음 라운드 ${country(
                  playerOf(game, activeEvent.data?.byId ?? game.myId).country,
                ).short} 특화 생산 −${RULES.retaliation.prodPenalty}·${RULES.alliance.noAllyRounds}라운드 전 세계 동맹 금지.`
              : '이번 라운드 보복 기회는 이미 지났습니다.'}{' '}
            이번 판에는 같은 나라와 R
            {Math.max(
              game.round + RULES.alliance.noAllyRounds,
              (relationOf(game, game.myId, activeEvent.data?.byId ?? game.myId).noAllyUntil ?? 0) + 1,
            )}
            까지 재동맹할 수 없습니다.
          </p>
          <div className="sheet-cta is-row">
            <button type="button" className="btn btn-ghost" onClick={closeEvent}>
              확인
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                closeEvent();
                setSheet('alliance');
              }}
            >
              {(me.retaliationChoices ?? []).length ? '⚔️ 보복 검토' : '외교 화면'}
            </button>
          </div>
        </Modal>
      )}

      {/* 유지비 부족 — 부족 자원과 별 감소 안내 */}
      {activeEvent?.kind === 'upkeepShort' && (
        <Modal onClose={closeEvent} title="유지비 부족" center>
          <span className="eyebrow">Upkeep</span>
          <h3 style={{ marginTop: 6 }}>⚠️ 유지비를 내지 못했습니다</h3>
          <p>
            부족한 자원은 0으로 차감되고 이번 라운드 <b>⭐−{Math.abs(activeEvent.data?.star ?? 1)}</b>이 적용됐습니다.
          </p>
          <div className="deal-terms">
            {(activeEvent.data?.short ?? []).map((k) => (
              <div key={k}>
                <span>{RESOURCE_LABEL[k].name}</span>
                <b className="bad">
                  <ResourceIcon k={k} size={12} /> 부족
                </b>
              </div>
            ))}
          </div>
          <p className="tiny-note">
            자원 바를 누르면 자원별 보유·생산·이번/다음 라운드 유지비를 볼 수 있습니다. 다음 라운드에는 유지비가 더 오릅니다.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={closeEvent}>
            확인
          </button>
        </Modal>
      )}

      {/* 내 제안 거절 — 거절 사유 팝업 */}
      {activeEvent?.kind === 'tradeRefused' && (
        <Modal onClose={closeEvent} title="제안 거절" center>
          <span className="eyebrow">Declined · R{activeEvent.round}</span>
          <h3 style={{ marginTop: 6 }}>
            ❌{' '}
            {activeEvent.data?.kind === 'aid'
              ? '원조 제안 거절'
              : activeEvent.data?.kind === 'alliance'
                ? '동맹 제안 거절'
                : '무역 제안 거절'}
          </h3>
          <p>{activeEvent.data?.reason ?? '상대가 제안을 받아들이지 않았습니다.'}</p>
          {activeEvent.data?.toId && (
            <PersonaLine
              game={game}
              me={me}
              targetId={activeEvent.data.toId}
              kind={activeEvent.data?.kind ?? 'trade'}
              phase="refused"
              reason={activeEvent.data?.reason}
            />
          )}
          {activeEvent.data?.kind === 'trade' && (
            <div className="deal-terms">
              <div>
                <span>내가 주려던 것</span>
                <b>{resToText(activeEvent.data.give ?? {})}</b>
              </div>
              <em>↔</em>
              <div>
                <span>내가 받으려던 것</span>
                <b>{resToText(activeEvent.data.want ?? {})}</b>
              </div>
            </div>
          )}
          <p className="tiny-note">제안은 성공 여부와 무관하게 1턴을 씁니다. 조건을 바꿔 다시 시도할 수 있습니다.</p>
          <button type="button" className="btn btn-primary btn-block" onClick={closeEvent}>
            확인
          </button>
        </Modal>
      )}

      {/* 무역 성사·원조 완료·동맹 — v7.0 단축 배너(무역·원조 0.7초 · 동맹 0.8초). 브리핑 중에는 숨긴다 */}
      {banner && !briefOpen && (
        <div
          key={activeEvent?.id}
          className={`event-flash is-${banner.kind}`}
          role="status"
          aria-live="polite"
          style={{ animationDuration: `${activeEvent ? bannerMs(activeEvent) : MERGED_FLASH_MS}ms` }}
        >
          {banner.text}
        </div>
      )}

      {/* 선두 변경 0.8초 · 내 자원 변화 1.0초 — 사건 배너와 다른 높이에서 짧게 뜬다 */}
      {notice && !briefOpen && (
        <div key={notice.id} className="notice-flash" role="status" aria-live="polite" style={{ animationDuration: `${notice.ms}ms` }}>
          {notice.text}
        </div>
      )}

      {starFloat !== null && (
        <div className={`star-float ${starFloat < 0 ? 'is-minus' : ''}`}>
          <ResourceIcon k="star" size={16} /> {starFloat > 0 ? '+' : ''}
          {starFloat}
        </div>
      )}

      {/* v9.1 — 챕터 전환 2초 배너(흐름을 막지 않는다) */}
      {chapterFlash && (
        <div key={chapterFlash.id} className="chapter-flash" role="status" aria-live="polite">
          <b>{chapterFlash.text}</b>
          <span>{chapterFlash.mood}</span>
        </div>
      )}

      {/* v9.1 — 협상 수락 직후 상대 지도자 한 마디 (2.6초) */}
      {personaFlash && (
        <div key={personaFlash.id} className="persona-flash" role="status" aria-live="polite">
          <PersonaLine
            game={game}
            me={me}
            targetId={personaFlash.targetId}
            kind={personaFlash.kind}
            phase="accepted"
            compact
          />
        </div>
      )}
    </div>
  );
}

/**
 * 3·6·9R 입찰 결과 — 각국 입찰량을 한 줄씩 순차 공개(약 1.2~1.5초).
 * 기다리기 싫으면 '모두 보기'로 바로 펼치고, 확인으로 닫는다.
 */
function BidResultCard({ game, e, onClose }: { game: GameState; e: GameEvent; onClose: () => void }) {
  const bids = [...(e.data?.bids ?? [])].sort((a, b) => b.qty - a.qty || a.id.localeCompare(b.id));
  const total = bids.length;
  const [shown, setShown] = useState(0);
  const done = shown >= total;
  const winnerId = done ? (e.data?.winnerId ?? null) : null;
  const winnerPlayer = winnerId ? playerOf(game, winnerId) : null;
  const res = RESOURCE_LABEL[e.data?.resource ?? 'food'];
  const top = Math.max(1, ...bids.map((b) => b.qty));

  useEffect(() => {
    if (done) return;
    const t = window.setTimeout(
      () => {
        setShown((n) => n + 1);
        sfx.tick();
      },
      shown === 0 ? 160 : 340,
    );
    return () => window.clearTimeout(t);
  }, [shown, done]);

  // 내가 수주했으면 마지막에 목표 달성음과 같은 밝은 화음
  useEffect(() => {
    if (done && winnerId === game.myId) sfx.goal();
  }, [done, winnerId, game.myId]);

  return (
    <>
      <span className="eyebrow">Contract result</span>
      <h3 style={{ marginTop: 6 }}>
        {e.data?.icon ?? '🏆'} {e.data?.title}
      </h3>
      <p>
        R{e.round} 정산 — 비공개 입찰이 공개되었습니다.
        {e.data?.resource && (
          <>
            {' '}
            요구 자원 {res.icon} {res.name}.
          </>
        )}
      </p>
      <div className={`bid-win ${done ? 'is-open' : ''}`} role="status" aria-live="polite">
        {!done ? (
          <b>
            비공개 입찰 공개 중… {shown}/{total}
          </b>
        ) : winnerPlayer ? (
          <>
            <span>
              <CountryFlag id={winnerPlayer.country} /> 수주
            </span>
            <b>
              {country(winnerPlayer.country).short} ⭐+{e.data?.reward}
            </b>
          </>
        ) : (
          <b>입찰한 나라가 없어 유찰</b>
        )}
      </div>
      <div className="bid-list bid-result-list" style={{ marginTop: 8 }}>
        {bids.map((r, i) => {
          // 아래(최저 입찰)부터 위로 채워 마지막에 수주국이 드러난다
          const open = i >= total - shown;
          const won = open && r.id === e.data?.winnerId;
          return (
            <div
              key={r.id}
              className={`bid-row ${r.id === game.myId ? 'is-me' : ''} ${won ? 'is-lead' : ''} ${
                open ? 'is-open' : 'is-locked'
              }`}
            >
              <span>
                <CountryFlag id={r.country} title={`${country(r.country).short} 국기`} />
              </span>
              <b>{country(r.country).short}</b>
              <span className="bid-bar">
                <i style={{ width: open ? `${Math.min(100, (r.qty / top) * 100)}%` : '0%' }} />
              </span>
              <em>
                {open ? (
                  <>
                    <ResourceIcon k={e.data?.resource ?? 'food'} size={12} />
                    {r.qty} · {won ? `수주 ⭐+${e.data?.reward}` : '환불'}
                  </>
                ) : (
                  '비공개'
                )}
              </em>
            </div>
          );
        })}
      </div>
      <p className="tiny-note">
        제출 수량은 정산과 함께 공개됩니다. 수주국만 자원을 내고, 탈락국은 제출분을 그대로 돌려받습니다.
      </p>
      {!done ? (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setShown(total)}>
          모두 보기 ⏭
        </button>
      ) : (
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          확인
        </button>
      )}
    </>
  );
}

/** 이벤트 배너 문구 — 내 사건이면 자원 변화까지, 남의 사건이면 짧게 */
function eventBannerText(game: GameState, e: GameEvent): { text: string; kind: 'trade' | 'aid' | 'alliance' } {
  const mine = e.data?.aId === game.myId || e.data?.bId === game.myId;
  const shortOf = (id?: string) => (id ? country(playerOf(game, id).country).short : '');
  const terms = (out: Partial<Record<ResourceKey, number>>, inn: Partial<Record<ResourceKey, number>>) =>
    [
      ...RES_ORDER.filter((k) => (out[k] ?? 0) > 0).map((k) => `${RESOURCE_LABEL[k].icon}−${out[k]}`),
      ...RES_ORDER.filter((k) => (inn[k] ?? 0) > 0).map((k) => `${RESOURCE_LABEL[k].icon}+${inn[k]}`),
    ].join(' ');

  if (e.kind === 'tradeDone') {
    if (mine) {
      const iAmA = e.data?.aId === game.myId;
      const out = (iAmA ? e.data?.give : e.data?.want) ?? {};
      const inn = (iAmA ? e.data?.want : e.data?.give) ?? {};
      return { text: `🤝 ${shortOf(iAmA ? e.data?.bId : e.data?.aId)}과 무역 성사 ${terms(out, inn)}`, kind: 'trade' };
    }
    return { text: `🤝 ${shortOf(e.data?.aId)} · ${shortOf(e.data?.bId)} 무역 체결`, kind: 'trade' };
  }
  if (e.kind === 'aidDone') {
    const iAmGiver = e.data?.aId === game.myId;
    const bundle = e.data?.give ?? {};
    if (mine) {
      return {
        text: iAmGiver
          ? `🎁 ${shortOf(e.data?.bId)}에 원조 ${resToText(bundle)} · ⭐+${RULES.aid.star}`
          : `🎁 ${shortOf(e.data?.aId)}에게서 원조 ${resToText(bundle)} 받음`,
        kind: 'aid',
      };
    }
    return { text: `🎁 ${shortOf(e.data?.aId)} → ${shortOf(e.data?.bId)} 원조`, kind: 'aid' };
  }
  if (mine) {
    return { text: `🤝 ${shortOf(e.data?.aId === game.myId ? e.data?.bId : e.data?.aId)}과 동맹 체결`, kind: 'alliance' };
  }
  return { text: `🤝 ${shortOf(e.data?.aId)} · ${shortOf(e.data?.bId)} 동맹 체결`, kind: 'alliance' };
}
