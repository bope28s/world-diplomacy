import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, DipMemoryKind, GameEvent, GameState, ResourceKey } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward } from '../data/rules';
import { goalBonus, goalDef } from '../data/goals';
import { chapterLabel, chapterOf } from '../data/chapters';
import { personaAcceptedLine, worldBriefModel } from '../data/aiPersona';
import { advisorAdvice } from '../lib/advisor';
import { intentHint } from '../lib/intent';
import { endgameBrief } from '../lib/endgame';
import { TIP_DEFS, loadSeenTips, nextTip, resetTips, saveSeenTips, setTipsEnabled, tipsEnabled, type TipKey } from '../lib/tips';
import {
  applyAction,
  bidOpen,
  isAllied,
  devCost,
  economyWorth,
  liveAwards,
  myPlayer,
  playerOf,
  rankInfo,
  relationOf,
  relationship,
  REL_ICON,
  resToText,
  stepAITurn,
  upkeepFor,
  upkeepForNext,
  upkeepGap,
  nextProductionOf,
} from '../engine/game';
import { isGoldenPair } from '../engine/golden';
import { standInCandidates } from '../engine/online';
import WorldMap, { type MapFx } from './WorldMap';
import Modal from './Modal';
import CountryFlag, { cleanFlags } from './CountryFlag';
import ResultScreen from './ResultScreen';
import CountrySheet from './CountrySheet';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import RichText from './RichText';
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
  | 'awards'
  | 'info'
  | 'event';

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
  /** v10.3 — 지도 나라 팝업 [무역]으로 열었을 때만 그 나라 1:1 전용(lockedTarget) */
  const [tradeLock, setTradeLock] = useState<string | null>(null);
  const [allianceTarget, setAllianceTarget] = useState<string | null>(null);
  const [aidTarget, setAidTarget] = useState<string | null>(null);
  const [countryId, setCountryId] = useState<string | null>(null);
  /** v10.0 — 지도에서 직접 누른 나라(플로팅 미니 액션 팝업) */
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    /** v11.0 — 이 판정에 실제로 작동한 외교 기억(없으면 undefined) */
    memory?: DipMemoryKind;
  } | null>(null);
  /** v10.1 — 내가 방금 제안·수락한 협상에서 이미 대사를 봤으면 수락 플래시를 겹쳐 띄우지 않는다 */
  const skipPersonaIds = useRef<Set<string>>(new Set());
  /** 챕터 전환 알림 — 모달 없이 2초 배너로만 */
  const [chapterFlash, setChapterFlash] = useState<{ id: number; text: string; mood: string } | null>(null);
  /** 시작 세계 정세 브리핑 — R1에서 한 번, 1탭으로 닫는다
   *  v10.2 — 이어하기·새로고침으로 R1에 바로 들어와도(협상이 걸려 있어도) 첫 프레임부터 브리핑이 맨 앞이다 */
  const [briefOpen, setBriefOpen] = useState(() => {
    if (game.phase !== 'play' || game.round > 1) return false;
    try {
      return !localStorage.getItem(`wd.brief.${game.seed}`);
    } catch {
      return true;
    }
  });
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
      // v11.0 — 세계 위기(불황·유가 충격·보호무역)는 낮게 깔리는 경고음으로 알린다
      if (game.event?.tone === 'bad') playSfx('crisis', () => sfx.crisis(), 600);
      else playSfx('round', () => sfx.event(), 600);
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
        // v11.1 — 단발 🚢 이동(0.85초) 뒤 도착 나라 반짝임까지 보이도록 조금 길게 유지
        window.setTimeout(() => setTradeFx(null), 1800);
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
          const memory = next.data?.memory;
          if (!skipPersonaIds.current.has(next.id) && personaAcceptedLine(game, me, other, kind, memory)) {
            const id = Date.now();
            setPersonaFlash({ id, targetId: other, kind, memory });
            window.setTimeout(() => setPersonaFlash((cur) => (cur?.id === id ? null : cur)), 2600);
          }
        }
        skipPersonaIds.current.delete(next.id);
      }
      const ms = bannerMs(next);
      window.setTimeout(() => setActiveEvent(null), ms);
    } else if (next.kind === 'upkeepShort') {
      // v11.0 — 유지비 부족은 세계 위기 경고음
      playSfx('crisis', () => sfx.crisis(), 600);
    } else {
      playSfx('event', () => sfx.event());
    }
  }, [queue, activeEvent, game, me, game.pendingDeal, briefOpen, addFx, addMapFx, markProcessed, playSfx]);

  const closeEvent = () => setActiveEvent(null);

  // 이어하기 — 지금 라운드에 이미 들어와 있는 사건(입찰 공고·내가 당한 배신)은 한 번만 다시 알린다.
  // (새 사건은 위의 seq 대기열이 맡고, 여기서는 마운트 시점의 상태만 본다)
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (game.phase !== 'play') return;
    const boot: GameEvent[] = [];
    // v11.1 — 입찰 공고 팝업은 위의 '내 차례 1회' 효과가 맡는다(라운드 시작에 AI 차례면 띄우지 않는다)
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

  // v10.2 — R1 세계 정세 브리핑: 새 판(seed)에서 한 번. 중앙 팝업 카드로 띄우고 [확인] 1탭으로 닫는다.
  //  (새 게임은 비밀임무 선택(phase 'goal') 뒤에 play가 되므로 마운트가 아니라 play 진입을 본다)
  //  · AI가 먼저 턴을 잡아 협상(pendingDeal)을 걸어 왔어도 브리핑이 언제나 먼저다.
  //  · '봤음' 표시는 [확인]을 누른 순간에만 저장한다 — 그 전에는 AI 첫 턴도 진행하지 않는다.
  useEffect(() => {
    if (briefBooted.current) return;
    if (game.phase !== 'play' || game.round > 1) return;
    briefBooted.current = true;
    try {
      if (localStorage.getItem(`wd.brief.${game.seed}`)) return;
    } catch {
      /* 저장소를 못 읽으면 그냥 보여 준다 */
    }
    setBriefOpen(true);
  }, [game.phase, game.round, game.seed]);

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

  /* v11.1 — 하단 띠 우선순위: 참모 조언·AI 수 읽기 힌트가 있으면 TIP 띠는 숨긴다.
     (지도 하단에 띠가 여러 줄 겹쳐 나라 카드를 가리지 않게 — 한 번에 최대 두 줄 + 속보)
     화면 아래에서 다시 쓰도록 여기서 한 번만 계산한다. */
  const earlyAdvice = game.phase === 'play' && me.advisor ? advisorAdvice(game, me) : null;
  const earlyIntent = game.phase === 'play' && !game.pendingDeal && myTurnNow ? intentHint(game, me) : null;
  // v9.4 — 팁 띠는 다른 팝업·토스트가 없고, 참모·수 읽기 힌트와 겹치지 않을 때만 화면에 보인다
  const tipVisible = !!tip && !toast && !briefOpen && !sheet && !activeEvent && !game.pendingDeal && !earlyAdvice && !earlyIntent;

  /**
   * v9.4 — 팁 띠가 실제로 보이는 동안에만 20초를 센다.
   * (브리핑·협상 창을 읽는 시간에 팁이 소리 없이 지나가 버리지 않게)
   */
  useEffect(() => {
    if (!tipVisible) return;
    const t = window.setTimeout(() => setTip(null), 20000);
    return () => window.clearTimeout(t);
  }, [tipVisible, tip]);

  /* v11.1 — 입찰 공고 팝업은 라운드 시작(AI 차례)에 뜨지 않는다.
     내 차례(isMyTurn)가 왔을 때 그 라운드 1회만 띄운다 — 이미 입찰했으면 띄우지 않는다. */
  const bidNoticeRound = useRef<number>(-1);
  useEffect(() => {
    if (game.phase !== 'play' || !myTurnNow) return;
    if (!bidOpen(game)) return;
    if (bidNoticeRound.current === game.round) return;
    if (game.contract.submitted.includes(game.myId)) {
      bidNoticeRound.current = game.round;
      return;
    }
    // 다른 팝업·시트·브리핑·협상 창이 떠 있으면 닫힌 뒤에 띄운다
    if (activeEvent || queue.length || briefOpen || sheet || game.pendingDeal) return;
    bidNoticeRound.current = game.round;
    const c = game.contract;
    setActiveEvent({
      id: `bid-myturn-${game.round}`,
      seq: -2000,
      round: game.round,
      kind: 'bidOpen',
      audience: game.myId,
      text: `R${game.round} ${c.title} 입찰 공고`,
      data: { title: c.title, icon: c.icon, resource: c.resource, minBid: c.minBid, reward: c.reward },
    });
  }, [game, myTurnNow, activeEvent, queue.length, briefOpen, sheet]);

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
  /** v10.3 — 부족 내역은 도크 부제 대신 버튼 설명(aria-label·title)·발전 시트에서 보여 준다 */
  const devLackText = devLack.map((x) => `${RESOURCE_LABEL[x.k].name} ${x.n}`).join(' · ');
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
  const iBid = c.submitted.includes(game.myId);
  /** v11.1 — 최소 입찰 수량보다 자원이 적다: 상단 배너·공고 팝업 모두 비활성 톤으로 */
  const bidPoor = openBid && !iBid && me.res[c.resource] < c.minBid;
  const bidShort = Math.max(0, c.minBid - me.res[c.resource]);
  // v10.1 — 자원바: 다음 라운드 생산 예정(발전·동맹 보너스 포함, 마지막 라운드는 0) · 이번 라운드 유지비 · 예상 잔여
  const lastRound = game.round >= game.maxRounds;
  const nextProdRaw = nextProductionOf(game, me);
  const nextId = game.turnOrder[game.turnIndex + 1];
  const nextP = nextId ? playerOf(game, nextId) : null;
  const econOrder = [...game.players].sort((a, b) => economyWorth(b.res) - economyWorth(a.res));
  const econRank = econOrder.findIndex((p) => p.id === game.myId) + 1;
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
  // v9.4 — 참모 한 줄: 구체적 수치·대상 + 바로 열 버튼 (v11.1: 위에서 계산한 값 재사용)
  const advice = earlyAdvice;
  /* v11.0 — AI 수 읽기 힌트(1줄) · R9~10 막판 브리핑(1줄) — 텍스트 축소 원칙: 각각 한 줄만 */
  const intent = earlyIntent;
  const endgame = game.phase === 'play' ? endgameBrief(game, me) : null;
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
    const prevSeq = game.eventSeq;
    const result = applyAction(game, a, game.myId, !paced);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    // v10.1 — 협상 창에서 이미 대사를 봤으니, 이 행동으로 즉시 성사된 협상의 수락 대사 플래시는 생략
    if (
      a.type === 'tradeOffer' ||
      a.type === 'dealAccept' ||
      a.type === 'dealCounter' ||
      a.type === 'aidOffer' ||
      a.type === 'aidRequest' ||
      a.type === 'allianceOffer'
    ) {
      for (const e of result.state.events ?? []) {
        if (e.seq > prevSeq && (e.kind === 'tradeDone' || e.kind === 'aidDone' || e.kind === 'allianceOther')) {
          skipPersonaIds.current.add(e.id);
        }
      }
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

  const openTrade = (target?: string, lock = false) => {
    if (lock) {
      setTradeLock(target ?? null);
      setTradeTarget(null);
    } else {
      setTradeLock(null);
      setTradeTarget(target ?? null);
    }
    setSheet('trade');
  };

  const openCountry = (id: string) => {
    setCountryId(id);
    setSheet('country');
  };

  /* ── v10.0 지도 직접 터치 — 선택한 나라 옆 플로팅 미니 액션 ── */
  const selPlayer = selectedId ? game.players.find((p) => p.id === selectedId) ?? null : null;
  const selIsMe = !!selPlayer && selPlayer.id === game.myId;
  const selDef = selPlayer ? country(selPlayer.country) : null;
  const selRel = selPlayer && !selIsMe ? relationship(game, me.id, selPlayer.id) : 'neutral';
  const selAlly = !!selPlayer && !selIsMe && isAllied(game, me.id, selPlayer.id);
  const selGolden = !!selPlayer && !selIsMe && isGoldenPair(game.goldenRoute, game.myId, selPlayer.id);
  const closePop = () => setSelectedId(null);
  const popupNode = selPlayer && selDef ? (
    <div className="map-pop" role="menu" aria-label={`${selDef.short} 행동`}>
      <div className="mp-head">
        <CountryFlag id={selPlayer.country} title={`${selDef.short} 국기`} />
        <b>{selDef.short}</b>
        {selIsMe ? (
          <em className="mp-me">내 나라</em>
        ) : selAlly ? (
          <em className="mp-ally">동맹</em>
        ) : (
          <em className={`mp-rel is-${selRel}`}>{REL_ICON[selRel]}</em>
        )}
      </div>
      {selGolden && (
        <div className="mp-gold">
          <RichText text="✨ 황금 항로 — 제안해 성사하면 💰+1" size={14} />
        </div>
      )}
      {selIsMe ? (
        <div className="mp-btns">
          <button
            type="button"
            className="mp-btn is-dev"
            onClick={() => {
              closePop();
              setSheet('dev');
            }}
          >
            <UIIcon k="dev" size={17} /> 발전
          </button>
          <button
            type="button"
            className="mp-btn is-info"
            onClick={() => {
              closePop();
              openCountry(game.myId);
            }}
          >
            <UIIcon k="compass" size={17} /> 내 정보
          </button>
        </div>
      ) : (
        <div className="mp-btns">
          <button
            type="button"
            className="mp-btn is-trade"
            disabled={!canAct}
            onClick={() => {
              closePop();
              openTrade(selPlayer.id, true);
            }}
          >
            <UIIcon k="trade" size={17} /> 무역
          </button>
          {selAlly ? (
            <button
              type="button"
              className="mp-btn is-betray"
              disabled={!canAct}
              onClick={() => {
                closePop();
                setAllianceTarget(selPlayer.id);
                setSheet('alliance');
              }}
              aria-label={`${selDef.short} 배신 — 확인 화면 열기`}
            >
              <UIIcon k="betray" size={17} /> 배신
            </button>
          ) : (
            <button
              type="button"
              className="mp-btn is-ally"
              disabled={!canAct}
              onClick={() => {
                closePop();
                setAllianceTarget(selPlayer.id);
                setSheet('alliance');
              }}
              aria-label={`${selDef.short} 동맹 제안 — 확인 화면 열기`}
            >
              <UIIcon k="diplomacy" size={17} /> 동맹
            </button>
          )}
          {/* v10.3 — 원조는 동맹국끼리만: 비동맹국은 비활성 + '동맹 필요' 힌트 */}
          <button
            type="button"
            className={`mp-btn is-aid ${!selAlly ? 'is-locked-aid' : ''}`}
            disabled={!canAct || !selAlly}
            onClick={() => {
              closePop();
              setAidTarget(selPlayer.id);
              setSheet('aid');
            }}
            aria-label={selAlly ? `${selDef.short}에게 원조` : `${selDef.short} 원조 — 동맹이 필요합니다`}
            title={selAlly ? undefined : '동맹국만 원조할 수 있습니다 — 먼저 동맹을 맺으세요'}
          >
            <UIIcon k="aid" size={17} /> 원조
            {!selAlly && <em className="mp-note">동맹 필요</em>}
          </button>
          <button
            type="button"
            className="mp-btn is-info"
            onClick={() => {
              closePop();
              openCountry(selPlayer.id);
            }}
          >
            <UIIcon k="compass" size={17} /> 정보
          </button>
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className={`bd v51 v10 ${myTurn ? 'is-my-turn' : ''}`}>
      <header className="bd-top v10-top">
        <div className="bd-round" title={`${game.round} / ${game.maxRounds} 라운드`}>
          <b>R{game.round}</b>
          <span>/{game.maxRounds}</span>
        </div>
        <div className="v10-title" aria-hidden>
          세계 외교 대전
        </div>
        <button
          type="button"
          className="bd-stars"
          onClick={() => setSheet('star')}
          aria-label={`내 별 ${me.stars} · ${info.rank}위${info.gap ? ` · 선두와 ${info.gap}별 차` : ' · 선두'}`}
          title={`내 별 ${me.stars} · ${info.rank}위`}
        >
          <b>
            <ResourceIcon k="star" size={18} /> {me.stars}
          </b>
          {info.gap > 0 && <em>−{info.gap}</em>}
        </button>
        <button
          type="button"
          className="icon-btn bd-goal"
          onClick={() => setSheet('goal')}
          aria-label="내 비밀 목표와 진행 상황"
        >
          <UIIcon k="goal" size={19} title="비밀임무" />
        </button>
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          <UIIcon k={muted ? 'mute' : 'sound'} size={19} title={muted ? '소리 꺼짐' : '소리 켜짐'} />
        </button>
        <button type="button" className="icon-btn" onClick={() => setSheet('menu')} aria-label="메뉴">
          ☰
        </button>
      </header>

      <div className={`bd-res v10-res ${myFx ? `is-fx-${myFx.kind}` : ''}`}>
        {RES_ORDER.map((k) => {
          const watch = upkeepWatch(k);
          const need = upkeepNeed[k];
          const short = up[k] > 0;
          const gain = lastRound ? 0 : nextProdRaw[k];
          return (
            <button
              type="button"
              key={k}
              className={`brs ${short ? 'is-short' : ''} ${!short && watch !== null ? 'is-upkeep' : ''} ${k === 'money' ? 'is-money' : ''}`}
              onClick={() => setSheet('res')}
              title={
                short
                  ? `유지비 부족 — 이번 라운드 ${RESOURCE_LABEL[k].name} ${need} 필요`
                  : watch !== null
                    ? `유지비 주의 — ${need}개 내면 ${watch}개 남음`
                    : undefined
              }
              aria-label={`${RESOURCE_LABEL[k].name} ${me.res[k]} · 다음 생산 +${gain} · 유지비 −${need}${short ? ' — 유지비 부족' : !short && watch !== null ? ' — 유지비 주의' : ''} — 자원 상세 보기`}
            >
              <span className="brs-top">
                <span className="brs-ic">
                  <ResourceIcon k={k} size={22} />
                </span>
                <b>{me.res[k]}</b>
                {short && <em className="short">−{up[k]}</em>}
                {!short && watch !== null && need > 0 && <i className="upw">주의</i>}
                {/* v10.4 — 실제 유지비 부족 칸도 '주의'와 같은 자리(오른쪽 위)에 빨간 '부족' 배지 */}
                {short && need > 0 && <i className="upw is-short">부족</i>}
              </span>
              <span className="brs-flow">
                <i className={`plus ${gain <= 0 ? 'is-zero' : ''}`}>+{gain}</i>
                <i className="minus">−{need}</i>
              </span>
            </button>
          );
        })}
      </div>

      {/* v10.1 — 상단 이벤트 배너 슬롯(높이 고정): 3·6·9R 입찰 강조 · 2·5·8R 세계 정세 · 그 외는 유지비 부족만 */}
      <div className="v101-bidslot">
        {openBid ? (
          <button
            type="button"
            className={`v101-bid is-open ${iBid ? 'is-done' : bidPoor ? 'is-poor' : ''}`}
            onClick={() => setSheet('bid')}
            aria-label={
              iBid
                ? `특별 계약 입찰 완료 — ${c.title} · 현황 보기`
                : bidPoor
                  ? `특별 계약 입찰 중 — ${c.title} · 자원 부족 ${bidShort}개, 현황 보기`
                  : `특별 계약 입찰 중 — ${c.title} · 입찰 창 열기`
            }
          >
            <span className="v101-bid-tag">
              <UIIcon k="trophy" size={15} /> {iBid ? '입찰 완료' : bidPoor ? '자원 부족' : '입찰 중'}
            </span>
            <b>
              <RichText text={`${c.icon} ${c.title}`} size={15} />
            </b>
            <span className="v101-bid-info">
              <ResourceIcon k={c.resource} size={14} /> {c.minBid}+ · <ResourceIcon k="star" size={14} />+{c.reward}
            </span>
            <em className="v101-bid-go">{iBid ? '완료 ›' : bidPoor ? `${bidShort} 부족 · 보기 ›` : '입찰 ›'}</em>
          </button>
        ) : event ? (
          <button
            type="button"
            className={`v101-bid is-event is-${event.tone}`}
            onClick={() => setSheet('event')}
            aria-label={`세계 정세 — ${event.title} · ${event.detail} · 상세 보기`}
          >
            <b>
              <RichText text={`${event.icon} ${event.title}`} size={15} />
            </b>
            <span className="v101-bid-info">
              <RichText text={event.detail} size={13} />
            </span>
            <em className="v101-bid-go">상세 ›</em>
          </button>
        ) : up.any ? (
          <button
            type="button"
            className="v101-bid is-warn"
            onClick={() => setSheet('res')}
            aria-label="유지비 부족 경고 — 자원 상세 보기"
          >
            <span className="v101-bid-tag">⚠️ 유지비</span>
            <b>부족</b>
            <span className="v101-bid-info">
              {up.short.map((k) => (
                <ResourceIcon key={k} k={k} size={15} />
              ))}{' '}
              이번 라운드 정산 시 ⭐−1
            </span>
            <em className="v101-bid-go">확인 ›</em>
          </button>
        ) : (
          <div className="v101-bid-idle" aria-hidden />
        )}
      </div>

      <div className="v51-stage v10-stage">
        {/* v11.1 — 막판 브리핑은 지도 바깥(지도 위 띠)에 둔다 — 지도 안 건물을 가리지 않게 */}
        {endgame && (
          <div className={`v11-endgame ${endgame.leading ? 'is-lead' : ''}`} role="status" aria-live="polite">
            <RichText text={endgame.text} size={13} />
          </div>
        )}
        {online?.offline && (
          <div className="net-alert is-offline" role="status">
            ⚠️ 연결이 끊겼습니다 · 입력 잠김
          </div>
        )}
        {onlineNotice && (
          <div className={`net-alert ${onlineNotice.tone === 'ok' ? 'is-ok' : ''}`} role="status">
            {onlineNotice.text}
          </div>
        )}
        <div className="v51-map-wrap v10-map-wrap">
          <div className="bd-map v10-map">
            <WorldMap
              state={game}
              selectedId={selectedId}
              onSelect={(id) => setSelectedId((cur) => (cur === id ? null : id))}
              onDeselect={() => setSelectedId(null)}
              // v11.2 — 지도 위 황금 항로 배지(내가 낀 경우만)를 누르면 그 상대와의 무역 제안 창을 바로 연다
              goldenActionable={canAct}
              onGoldenOffer={(id) => {
                setSelectedId(null);
                openTrade(id, true);
              }}
              tradeFx={tradeFx}
              betrayFx={betrayFx}
              pulse={pulse}
              allyFx={allyFx}
              fx={mapFx}
              popup={popupNode}
              overlay={
                <>
                  <div className="v10-map-top">
                    <div className={`v10-turnchip ${myTurn ? 'is-mine' : ''}`}>
                      {dealElsewhere && dealTarget ? (
                        <b>⏳ {country(dealTarget.country).short} 응답 대기</b>
                      ) : myTurn ? (
                        <b className="is-mine">내 차례 {actionNo}/2</b>
                      ) : active ? (
                        <b>
                          <CountryFlag id={active.country} /> {country(active.country).short} 차례
                        </b>
                      ) : null}
                      {!myTurn && !dealElsewhere && nextP && <em>다음 {country(nextP.country).short}</em>}
                      {up.any && (
                        <span className="tc-short">
                          {up.short.map((k) => (
                            <ResourceIcon key={k} k={k} size={16} />
                          ))}{' '}
                          부족
                        </span>
                      )}
                      {online?.code && (
                        <button type="button" className="bt-room" onClick={copyRoom} aria-label={`방 코드 ${online.code} 복사`}>
                          {copied ? '복사됨' : `방 ${online.code}`}
                          {!copied && isOnline ? ` · ${humans.length}인` : ''}
                        </button>
                      )}
                      {online?.busy && <span className="bt-sending">⏳</span>}
                    </div>
                  </div>
                  <div className="v10-map-bottom">
                    {advice && (
                      <div className="bd-advisor is-advice v10-advisor">
                        <span className="adv-line">
                          <UIIcon k="compass" size={17} /> <RichText text={advice.text} size={15} />
                        </span>
                        {advice.sheet && (
                          <button type="button" className="adv-open" onClick={openAdvice} aria-label={`${advice.label} — 해당 화면 열기`}>
                            {advice.label} ›
                          </button>
                        )}
                      </div>
                    )}
                    {intent && (
                      <div className="v11-intent" role="status" aria-live="polite">
                        <span className="vi-tag">👁 수 읽기</span>
                        <RichText text={intent.text} size={13} />
                      </div>
                    )}
                    {tipVisible && (
                      <div className="mini-tip v10-tip" role="status" aria-live="polite">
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
                    <button type="button" className="bd-news v10-news" onClick={() => setSheet('news')} aria-label="속보 전체 보기">
                      <span className="bn-live">📡</span>
                      <span className={`bn-text ${newsImportant ? 'is-important' : ''}`}>
                        {latestNews ? <RichText text={cleanFlags(latestNews.text)} size={14} /> : '아직 속보가 없습니다.'}
                      </span>
                      <span className="bn-more">›</span>
                    </button>
                  </div>
                  {toast && !activeEvent && !game.pendingDeal && !sheet && !briefOpen && (
                  <div className="toast v10-toast">
                    <RichText text={toast} size={16} />
                  </div>
                )}
                </>
              }
            />
          </div>
          {briefOpen && (
            <Modal onClose={closeBrief} title="세계 정세">
              <div className="brief-card">
                <span className="eyebrow">R1 · {chapterLabel(1)}</span>
                <h3 className="brief-title">세계 정세</h3>
                <div className="brief-teams">
                  {worldBriefModel(game).teams.map((t) => (
                    <div key={t.country} className={`brief-team ${t.country === me.country ? 'is-me' : ''}`}>
                      <span className="bt-flag">
                        <CountryFlag id={t.country} title={`${t.short} 국기`} />
                      </span>
                      <b>{t.short}</b>
                      <span className="bt-spec">
                        <ResourceIcon k={t.specialty} size={17} /> {t.specialtyLabel}
                      </span>
                      <em>{t.label}</em>
                    </div>
                  ))}
                </div>
                <ul className="brief-lines">
                  {worldBriefModel(game).lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
                <button type="button" className="btn btn-primary btn-block" onClick={closeBrief}>
                  확인
                </button>
              </div>
            </Modal>
          )}
          <div className="bd-legend is-below v10-legend">
            <span>
              <i className="blg lg-ally" /> 동맹
            </span>
            <span>
              <i className="blg lg-trade" /> 교역
            </span>
            <span>
              <i className="blg lg-stand" /> 단골
            </span>
            <span>
              <i className="blg lg-betray" /> 배신
            </span>
            <span>
              <i className="blg lg-golden" /> 황금
            </span>
            <button type="button" className="lg-awards" onClick={() => setSheet('awards')} aria-label="공개상 실시간 현황">
              <UIIcon k="medal" size={17} /> 공개상
            </button>
            <span className="lg-hint">눌러서 행동</span>
          </div>
        </div>
      </div>

      {turnFlash !== null && !briefOpen && (
        <div
          className={`turn-flash ${banner ? 'is-over-banner' : ''} ${game.pendingDeal ? 'is-over-sheet' : ''}`}
          role="status"
          aria-live="polite"
        >
          <UIIcon k="turn" size={18} /> 내 차례 {turnFlash}/2
        </div>
      )}

      {/* v10.1 — 하단 도크 6개(3열×2행): 발전·무역·동맹 / 원조·턴 넘김·정보 */}
      <div className="v51-deck v10-deck">
        <div className="bd-actions v10-dock">
          {/* v10.3 — 발전이 막힌 상태(자원 부족·Lv.5)는 밝은 파랑 대신 어두운 비활성 톤.
              누르면 부족 내역을 보여 주는 시트는 그대로 열린다. */}
          <button
            type="button"
            className={`bact act-dev v10-act ${devMaxed || devLack.length ? 'is-off' : 'is-primary'}`}
            onClick={() => setSheet('dev')}
            aria-label={
              devMaxed
                ? `내 나라 발전 Lv.${me.dev} 최고 단계 — 발전 시트 열기`
                : devLack.length
                  ? `내 나라 발전 Lv.${me.dev} — 자원 부족(${devLackText}) — 발전 시트 열기`
                  : `내 나라 발전 Lv.${me.dev} — 발전 시트 열기`
            }
            title={devLack.length ? `자원 부족: ${devLackText}` : undefined}
          >
            <span className="bact-ico">
              <UIIcon k="dev" size={22} />
            </span>
            <span className="bact-tx">
              <b>발전</b>
              {/* v10.3 — 360px 3열 도크에서 ...으로 잘리지 않게 짧게: 부족 내역은 시트에서 */}
              <em className={devMaxed ? 'is-done' : devLack.length ? 'is-lack' : ''}>
                {devMaxed ? (
                  '완료 · Lv5'
                ) : devLack.length ? (
                  '자원 부족'
                ) : me.dev + 1 === 3 ? (
                  'Lv3 분기'
                ) : (
                  <>
                    <ResourceIcon k="star" size={15} />+{devStarReward(me.dev + 1)} · Lv{me.dev + 1}
                  </>
                )}
              </em>
            </span>
          </button>
          <button
            type="button"
            className="bact act-trade v10-act"
            onClick={() => {
              setTradeLock(null);
              setTradeTarget(null);
              setSheet('trade');
            }}
            aria-label="무역 · 국제시장"
          >
            <span className="bact-ico">
              <UIIcon k="trade" size={22} />
            </span>
            <span className="bact-tx">
              <b>무역</b>
              <em>협상 · 시장</em>
            </span>
          </button>
          <button
            type="button"
            className="bact act-ally v10-act"
            onClick={() => {
              setAllianceTarget(null);
              setSheet('alliance');
            }}
            aria-label="외교 — 동맹 · 배신"
          >
            <span className="bact-ico">
              <UIIcon k="diplomacy" size={22} />
            </span>
            <span className="bact-tx">
              <b>외교</b>
              {/* v10.3 — 부제는 [동맹 n/2]로: 배신만 보이던 것을 동맹 수가 드러나게 */}
              <em className={(me.allyIds ?? []).length === 0 ? 'is-off-count' : ''}>
                동맹 {(me.allyIds ?? []).length}/{RULES.alliance.max}
              </em>
            </span>
          </button>
          <button
            type="button"
            className="bact act-aid v10-act"
            onClick={() => {
              setAidTarget(null);
              setSheet('aid');
            }}
            aria-label="원조"
          >
            <span className="bact-ico">
              <UIIcon k="aid" size={22} />
            </span>
            <span className="bact-tx">
              <b>원조</b>
              <em>동맹끼리</em>
            </span>
          </button>
          <button type="button" className="bact act-pass v10-act" disabled={!canAct} onClick={() => run({ type: 'pass' })} aria-label="턴 넘기기">
            <span className="bact-ico">
              <UIIcon k="turn" size={22} />
            </span>
            <span className="bact-tx">
              <b>턴 넘김</b>
              <em>{myTurn ? `${actionNo}/2 남음` : '대기'}</em>
            </span>
          </button>
          <button type="button" className="bact act-info v10-act" onClick={() => setSheet('info')} aria-label="정보 메뉴">
            <span className="bact-ico">
              <UIIcon k="compass" size={22} />
            </span>
            <span className="bact-tx">
              <b>정보</b>
              <em>속보 · 현황</em>
            </span>
          </button>
        </div>
      </div>

      {sheet === 'event' && event && (
        <Modal onClose={() => setSheet(null)} title="세계 정세" center>
          <span className="eyebrow">세계 정세 · R{game.round}</span>
          <h3 style={{ marginTop: 6 }}>
            <RichText text={`${event.icon} ${event.title}`} size={18} />
          </h3>
          <p>
            <RichText text={event.detail} size={15} />
          </p>
          <p className="tiny-note">이번 라운드에만 적용 · R{game.round}이 끝나면 사라져요</p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setSheet(null)}>
            확인
          </button>
        </Modal>
      )}

      {sheet === 'info' && (
        <Modal onClose={() => setSheet(null)} title="정보" center={false}>
          <div className="sheet-head">
            <div>
              <h3>정보 · 현황</h3>
              <p>이번 판 현황을 확인합니다</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="info-grid is-status">
            <button type="button" onClick={() => setSheet('news')}>
              📡 속보
            </button>
            <button type="button" onClick={() => setSheet('awards')}>
              <UIIcon k="medal" size={19} /> 공개상
            </button>
            <button type="button" onClick={() => setSheet('goal')}>
              <UIIcon k="goal" size={19} /> 비밀임무
            </button>
            <button type="button" onClick={() => setSheet('res')}>
              자원 상세
            </button>
            <button
              type="button"
              onClick={() => {
                setSheet(null);
                openCountry(game.myId);
              }}
            >
              내 나라 전황
            </button>
            <button type="button" onClick={() => setSheet('bid')}>
              <UIIcon k="trophy" size={19} /> 특별 계약
            </button>
          </div>
        </Modal>
      )}

      {sheet === 'country' && countryId && (
        <CountrySheet
          game={game}
          targetId={countryId}
          onClose={() => setSheet(null)}
          onTrade={(id) => {
            setTradeLock(null);
            setTradeTarget(id);
            setSheet('trade');
          }}
        />
      )}
      {sheet === 'trade' && (
        <TradeSheet
          game={game}
          me={me}
          myTurn={canAct}
          onAction={run}
          onClose={() => {
            setSheet(null);
            setTradeLock(null);
            setTradeTarget(null);
          }}
          initialTarget={tradeTarget}
          lockedTarget={tradeLock}
        />
      )}
      {sheet === 'dev' && <DevSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'bid' && <BidSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'alliance' && (
        <AllianceSheet
          game={game}
          me={me}
          myTurn={canAct}
          onAction={run}
          onClose={() => {
            setSheet(null);
            setAllianceTarget(null);
          }}
          lockedTarget={allianceTarget}
        />
      )}
      {sheet === 'aid' && (
        <AidSheet game={game} me={me} myTurn={canAct} onAction={run} onClose={() => { setSheet(null); setAidTarget(null); }} lockedTarget={aidTarget} />
      )}
      {sheet === 'res' && <ResourceSheet game={game} me={me} onClose={() => setSheet(null)} />}
      {sheet === 'goal' && <GoalSheet game={game} me={me} onClose={() => setSheet(null)} />}
      {sheet === 'news' && (
        <Modal onClose={() => setSheet(null)} title="외교 속보" center={false}>
          <div className="sheet-head">
            <div>
              <h3>📡 속보</h3>
              <p>세계 소식</p>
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
                  <span className="nr-icon">
                    <RichText text={n.icon} size={15} />
                  </span>
                  <span>
                    <RichText text={cleanFlags(n.text)} size={15} />
                    {mine && (
                      <em className="nr-terms">
                        {}
                        · <RichText text={n.trade!.terms} size={14} />
                      </em>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="tiny-note">남의 무역은 체결만 표시</p>
        </Modal>
      )}

      {sheet === 'awards' && (
        <Modal onClose={() => setSheet(null)} title="공개상 현황" center={false}>
          <div className="sheet-head">
            <div>
              <h3>
                <UIIcon k="medal" size={18} /> 공개상 3종
              </h3>
              <p>종료 시 1위 ⭐+1 · 동률 모두</p>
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
                      <RichText text={`${row.icon} ${row.label}`} size={14} />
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
                            <ResourceIcon k="star" size={14} />+1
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
            경제=환산(<ResourceIcon k="money" size={15} />1 <ResourceIcon k="food" size={15} />2{' '}
            <ResourceIcon k="energy" size={15} />3 <ResourceIcon k="tech" size={15} />3) · 무역=교역 · 원조=제공
          </p>
        </Modal>
      )}

      {sheet === 'star' && (
        <Modal onClose={() => setSheet(null)} title="성장 별" center={false}>
          <div className="sheet-head">
            <div>
              <h3>
                <ResourceIcon k="star" size={20} /> {me.stars}{' '}
                <em className="dim">
                  {info.rank === 1 && <UIIcon k="crown" size={16} title="선두" />}
                  {info.rank}위
                </em>
              </h3>
              <p>{info.rank === 1 ? '선두' : `선두와 ${info.gap}별 · ${game.maxRounds - game.round + 1}R 남음`}</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="star-break">
            {[
              { k: 'dev' as const, label: '발전', hint: 'Lv2 +1 · Lv3 +1 · Lv4 +2 · Lv5 +2' },
              { k: 'trade' as const, label: '신규 교역', hint: '새 나라 +2 · 3국' },
              { k: 'contract' as const, label: '특별 계약', hint: '수주 +3 · R3·6·9' },
              { k: 'alliance' as const, label: '첫 동맹', hint: `양국 +${RULES.alliance.firstStar} · 1회` },
              { k: 'aid' as const, label: '원조', hint: `제공 +1 · 최대 ${RULES.aid.maxGive}회` },
              { k: 'betray' as const, label: '배신', hint: `2번째부터 ${RULES.betray.penalty}` },
              { k: 'upkeep' as const, label: '유지비', hint: '부족 시 −1' },
              { k: 'economy' as const, label: '경제력', hint: `1위 +${RULES.economy.bonus}` },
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
                <em>{me.goal ? '진행' : '종료 시 공개'}</em>
              </span>
              <strong>{me.goal ? '진행 ›' : '—'}</strong>
            </button>
            <button type="button" className="sb-row sb-goal" onClick={() => setSheet('awards')}>
              <span>
                <b>공개상 3종</b>
                <em>3종</em>
              </span>
              <strong>현황 ›</strong>
            </button>
            <div className="sb-row">
              <span>
                <b>내 경제력</b>
                <em>환산 · {econRank}위</em>
              </span>
              <strong>{economyWorth(me.res)}</strong>
            </div>
            <div className="sb-row">
              <span>
                <b>이번 라운드 유지비</b>
                <em>
                  <RichText
                    text={
                      upkeepNext
                        ? `다음 라운드 ${RESOURCE_LABEL.food.icon}${upkeepNext.food}` +
                          `${upkeepNext.money ? ` ${RESOURCE_LABEL.money.icon}${upkeepNext.money}` : ''}` +
                          `${upkeepNext.energy ? ` ${RESOURCE_LABEL.energy.icon}${upkeepNext.energy}` : ''}` +
                          `${upkeepNext.tech ? ` ${RESOURCE_LABEL.tech.icon}${upkeepNext.tech}` : ''}`
                        : '마지막 라운드'
                    }
                    size={13}
                  />
                </em>
              </span>
              <strong className={up.any ? 'minus' : ''}>
                {RES_ORDER.filter((k) => upkeepNeed[k] > 0).map((k) => (
                  <span key={k} className="nu-item">
                    <ResourceIcon k={k} size={14} />
                    {upkeepNeed[k]}
                  </span>
                ))}
              </strong>
            </div>
            <div className="sb-row total">
              <span>
                <b>목표</b>
                <em>{game.maxRounds}R 후 최다 별 · 동점 경제력</em>
              </span>
              <strong>
                <ResourceIcon k="star" size={15} />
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
                  <span>
                    <RichText text={cleanFlags(e.note)} size={14} />
                  </span>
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
          <h3>메뉴</h3>
          <p>이 기기에 저장됩니다</p>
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
          <p className="tiny-note">속보 아래 추천 행동 한 줄</p>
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
          <p className="tiny-note">본 팁은 다시 안 뜹니다</p>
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
              showToast('팁 기록 초기화');
            }}
          >
            본 팁 기록 초기화
          </button>
          {standInTargets.length > 0 && (
            <div className="standin-box">
              <h3>🤖 AI 대행</h3>
              <p className="tiny-note">자리를 비운 참가자의 차례·협상을 AI가 대신</p>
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
          <span className="eyebrow">4장 중 1장</span>
          <h3 style={{ marginTop: 6 }}>
            <UIIcon k="goal" size={18} /> 비밀임무
          </h3>
          <p>종료 때 공개 · 달성 시 보상 별</p>
          {me.goal ? (
            <div className="goal-wait">
              선택 완료 · {goalDef(me.goal)?.label ?? '임무'} · 상대 대기 중…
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
                        달성 <ResourceIcon k="star" size={14} />+{goalBonus(g)}
                      </em>
                    </span>
                    <span className="gm-hint">{g.hint}</span>
                  </button>
                );
              })}
            </div>
          )}
          {!me.goal && <p className="tiny-note" style={{ marginTop: 10 }}>1회 선택 · 상단 <UIIcon k="goal" size={17} />에서 진행 확인</p>}
        </Modal>
      )}

      {dealForMe && !briefOpen && (
        <DealSheet key={`deal-${game.round}-${game.turnSerial}`} game={game} me={me} onAction={run} />
      )}

      {/* ── 이벤트 대기열 — 엔진이 붙인 순서대로 하나씩 보여 준다 ── */}
      {!briefOpen && activeEvent?.kind === 'bidOpen' && (
        <Modal onClose={closeEvent} title="특별 계약 입찰 공고" center>
          <span className="eyebrow">R{activeEvent.round} 계약</span>
          <h3 style={{ marginTop: 6 }}>
            <RichText text={`${activeEvent.data?.icon ?? '🏆'} ${activeEvent.data?.title ?? ''}`} size={18} />
          </h3>
          {c && c.round === activeEvent.round && <p>{c.detail}</p>}
          <div className="contract-facts is-announce">
            <div>
              <span>요구 자원</span>
              <b>
                <ResourceIcon k={activeEvent.data?.resource ?? 'food'} size={15} />{' '}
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
          <p className="tiny-note">비공개 입찰 · 라운드 끝 공개 · 1턴</p>
          {(() => {
            // v11.1 — 최소 입찰 수량보다 자원이 적으면 [입찰하기]를 비활성으로 두고 이유를 보여 준다(닫기 가능)
            const evRes = activeEvent.data?.resource ?? c?.resource ?? 'food';
            const evMin = activeEvent.data?.minBid ?? c?.minBid ?? 0;
            const poor = me.res[evRes] < evMin;
            return (
              <div className="sheet-cta is-row">
                <button type="button" className="btn btn-ghost" onClick={closeEvent}>
                  닫기
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={poor}
                  onClick={() => {
                    closeEvent();
                    setSheet('bid');
                  }}
                >
                  {poor ? `자원 부족 · ${evMin} 필요` : '입찰하기'}
                </button>
              </div>
            );
          })()}
        </Modal>
      )}

      {!briefOpen && activeEvent?.kind === 'bidResult' && (
        <Modal onClose={closeEvent} title={`R${activeEvent.round} 입찰 결과`} center>
          <BidResultCard key={activeEvent.id} game={game} e={activeEvent} onClose={closeEvent} />
        </Modal>
      )}

      {/* 내가 당한 배신 — 탈취 내역과 보복 가능 여부(여러 명에게 연속 배신당해도 각각 남는다) */}
      {!briefOpen && activeEvent?.kind === 'betrayed' && (
        <Modal onClose={closeEvent} title="배신" center>
          <span className="eyebrow">배신</span>
          <h3 style={{ marginTop: 6 }}>
            🚨 {country(playerOf(game, activeEvent.data?.byId ?? game.myId).country).short}의 배신
          </h3>
          <p>동맹 파기 · 특화 자원 탈취</p>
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
              ? `보복 가능 — 1턴 · 특화 −${RULES.retaliation.prodPenalty} · ${RULES.alliance.noAllyRounds}R 동맹 금지`
              : '보복 기회 지남'}{' '}
            · R
            {Math.max(
              game.round + RULES.alliance.noAllyRounds,
              (relationOf(game, game.myId, activeEvent.data?.byId ?? game.myId).noAllyUntil ?? 0) + 1,
            )}
            까지 재동맹 불가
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
      {!briefOpen && activeEvent?.kind === 'upkeepShort' && (
        <Modal onClose={closeEvent} title="유지비 부족" center>
          <span className="eyebrow">유지비</span>
          <h3 style={{ marginTop: 6 }}>⚠️ 유지비 부족</h3>
          <p>
            부족 자원 0 처리 · <b>⭐−{Math.abs(activeEvent.data?.star ?? 1)}</b>
          </p>
          <div className="deal-terms">
            {(activeEvent.data?.short ?? []).map((k) => (
              <div key={k}>
                <span>{RESOURCE_LABEL[k].name}</span>
                <b className="bad">
                  <ResourceIcon k={k} size={15} /> 부족
                </b>
              </div>
            ))}
          </div>
          <p className="tiny-note">다음 라운드 유지비가 오릅니다</p>
          <button type="button" className="btn btn-primary btn-block" onClick={closeEvent}>
            확인
          </button>
        </Modal>
      )}

      {/* 내 제안 거절 — 거절 사유 팝업 */}
      {!briefOpen && activeEvent?.kind === 'tradeRefused' && (
        <Modal onClose={closeEvent} title="제안 거절" center>
          <span className="eyebrow">거절 · R{activeEvent.round}</span>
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
              memory={activeEvent.data?.memory}
            />
          )}
          {activeEvent.data?.kind === 'trade' && (
            <div className="deal-terms">
              <div>
                <span>내가 주려던 것</span>
                <b>
                  <RichText text={resToText(activeEvent.data.give ?? {})} size={15} />
                </b>
              </div>
              <em>↔</em>
              <div>
                <span>내가 받으려던 것</span>
                <b>
                  <RichText text={resToText(activeEvent.data.want ?? {})} size={15} />
                </b>
              </div>
            </div>
          )}
          <p className="tiny-note">결과와 무관하게 1턴 · 조건 변경 재시도 가능</p>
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
          <RichText text={banner.text} size={15} />
        </div>
      )}

      {/* 선두 변경 0.8초 · 내 자원 변화 1.0초 — 사건 배너와 다른 높이에서 짧게 뜬다 */}
      {notice && !briefOpen && (
        <div key={notice.id} className="notice-flash" role="status" aria-live="polite" style={{ animationDuration: `${notice.ms}ms` }}>
          <RichText text={notice.text} size={14} />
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
            memory={personaFlash.memory}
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
      shown === 0 ? 200 : 400,
    );
    return () => window.clearTimeout(t);
  }, [shown, done]);

  // v11.0 — 수주국이 드러나는 순간 강조(내가 수주하면 목표 달성음까지)
  useEffect(() => {
    if (!done || !winnerId) return;
    sfx.contract();
    if (winnerId === game.myId) window.setTimeout(() => sfx.goal(), 260);
  }, [done, winnerId, game.myId]);

  return (
    <>
      <span className="eyebrow">Contract result</span>
      <h3 style={{ marginTop: 6 }}>
        <RichText text={`${e.data?.icon ?? '🏆'} ${e.data?.title ?? ''}`} size={18} />
      </h3>
      <p>
        <RichText text={`R${e.round} 정산${e.data?.resource ? ` · 요구 ${res.icon} ${res.name}` : ''}`} size={15} />
      </p>
      <div className={`bid-win ${done ? 'is-open' : ''}`} role="status" aria-live="polite">
        {!done ? (
          <b>
            공개 중… {shown}/{total}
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
              className={`bid-row ${r.id === game.myId ? 'is-me' : ''} ${won ? 'is-lead is-winner' : ''} ${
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
                    <ResourceIcon k={e.data?.resource ?? 'food'} size={15} />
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
      <p className="tiny-note">수주국만 지불 · 탈락국 환불</p>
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
