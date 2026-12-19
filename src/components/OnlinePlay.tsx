import { useCallback, useEffect, useRef, useState } from 'react';
import type { CountryId, Difficulty, GameState } from '../types';
import { COUNTRIES, DEFAULT_POOL, country } from '../data/countries';
import { DIFFICULTY_LABEL, resolveDifficulty } from '../data/rules';
import { createGame, runAITurns } from '../engine/game';
import { mergeOnlineState, setStandIn } from '../engine/online';
import {
  createRoom,
  fetchRoom,
  joinRoom,
  leaveRoom,
  newSeat,
  subscribeRoom,
  updateRoom,
  type RoomData,
  type Seat,
} from '../net/room';
import GameScreen from './GameScreen';
import CountryFlag from './CountryFlag';
import { sfx } from '../audio/sound';
import { clearOnlineSession, loadOnlineSession, saveOnlineSession, sessionMatchesRoom, touchOnlineSession } from '../onlineSession';
import { newInstanceId } from '../net/instance';
import {
  firstFreeCountry,
  inviteShareText,
  inviteUrl,
  isShareCancel,
  joinIssue,
  joinIssueMessage,
  reassignCountries,
  type JoinIssue,
} from '../lib/invite';

/** 상태가 실제로 달라졌을 때만 리렌더한다 — 2초 폴링마다 전체 화면이 다시 그려지지 않게 */
function sameGame(a: GameState | null, b: GameState | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify({ ...a, myId: '' }) === JSON.stringify({ ...b, myId: '' });
}

function sameRoom(a: RoomData | null, b: RoomData): boolean {
  if (!a) return false;
  return (
    a.status === b.status &&
    a.hostId === b.hostId &&
    a.seats.length === b.seats.length &&
    a.seats.every((s, i) => s.id === b.seats[i].id && s.country === b.seats[i].country && s.name === b.seats[i].name) &&
    (a.game?.turnSerial ?? -1) === (b.game?.turnSerial ?? -1) &&
    (a.game?.phase ?? '') === (b.game?.phase ?? '')
  );
}

/** 상태 맞추기 주기 — 이전 요청이 끝난 뒤에 다음을 건다(v8.5 중첩 방지) */
const POLL_MS = 2000;
/** 한 번의 폴링 요청에 주는 시간 — 넘기면 실패로 보고 끊는다(오프라인 감지를 늦추지 않게) */
const POLL_TIMEOUT_MS = 3500;

interface Props {
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  /** v9.4 — `/join/7284` 초대 링크로 들어왔을 때의 방 코드 */
  initialJoin?: string;
}

export default function OnlinePlay({ onExit, muted, onToggleMute, initialJoin }: Props) {
  const [phase, setPhase] = useState<'entry' | 'lobby' | 'playing'>('entry');
  const [name, setName] = useState('나');
  const [countryId, setCountryId] = useState<CountryId>('KR');
  // v11.2 — 3단계 난이도(쉬움·보통·어려움). 내 좌석에만 적용되는 대칭 핸디캡이다
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [code, setCode] = useState(initialJoin ?? '');
  /** 초대 링크 확인 결과 — 없는 방·이미 시작·가득 참을 미리 알린다 */
  const [invite, setInvite] = useState<{ issue: JoinIssue; taken: CountryId[] } | null>(
    initialJoin ? { issue: 'loading', taken: [] } : null,
  );
  /** 링크 복사·공유 결과 표시 */
  const [inviteDone, setInviteDone] = useState<'copy' | 'shared' | null>(null);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 진행 중(playing) 화면에서도 보이는 안내 — 저장 실패·서버 복구·AI 대행 복귀 (v8.2~v8.4) */
  const [notice, setNotice] = useState<{ id: number; text: string; tone: 'warn' | 'ok' } | null>(null);
  /** 2초 폴링이 3회 연속 실패한 상태 — 화면 상단에 연결 끊김 배너(v8.4) */
  const [offline, setOffline] = useState(false);
  /** 저장이 진행 중인 동안 행동 입력을 잠근다 — 동시 덮어쓰기 방지(v8.4) */
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  /** 폴링 요청이 진행 중인가 — 2초가 지나도 앞 요청이 안 끝났으면 다음을 겹쳐 보내지 않는다(v8.5) */
  const polling = useRef(false);
  const pollFail = useRef(0);
  const claiming = useRef(false);
  const noticeTimer = useRef<number | null>(null);
  const channel = useRef<ReturnType<typeof subscribeRoom> | null>(null);
  /**
   * v9.3 — 지금 화면이 보고 있는 판(instanceId).
   * 같은 방에서 즉시 재대전하면 방의 instanceId가 새로 발급된다. 폴링·구독이 그것을 보면
   * 낡은(끝난) 판과 병합하지 않고 새 판으로 갈아 끼운다. (turnSerial 0인 새 판이
   * '덜 진행된 상태'로 판정돼 결과 화면에 머무는 것을 막는다)
   */
  const gameInstance = useRef<string>('');

  const showNotice = useCallback((text: string, tone: 'warn' | 'ok' = 'warn', ms = 6000) => {
    setNotice({ id: Date.now(), text, tone });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), ms);
  }, []);

  useEffect(() => {
    return () => {
      channel.current?.unsubscribe();
    };
  }, []);

  /**
   * v9.4 — 초대 링크(`/join/7284`) 확인: 방이 있는지·이미 시작됐는지·자리가 있는지
   * 한 번만 확인하고, 입장 가능하면 이미 쓰인 나라를 뺨 빈 나라를 골라 둔다.
   */
  useEffect(() => {
    if (!initialJoin) return;
    let stopped = false;
    (async () => {
      try {
        const r = await fetchRoom(initialJoin);
        if (stopped) return;
        const issue = joinIssue(r ? { status: r.status, seats: r.seats } : null);
        const taken = (r?.seats ?? []).map((s) => s.country);
        setInvite({ issue, taken });
        if (issue === 'ok') setCountryId(firstFreeCountry(taken));
      } catch {
        if (!stopped) setInvite({ issue: 'missing', taken: [] });
      }
    })();
    return () => {
      stopped = true;
    };
  }, [initialJoin]);

  /* 새로고침·재접속 — localStorage에 남긴 방·좌석으로 조용히 돌아간다 (12시간 만료) */
  useEffect(() => {
    const saved = loadOnlineSession();
    if (!saved) return;
    (async () => {
      try {
        const r = await fetchRoom(saved.code);
        const mine = r?.seats.find((x) => x.id === saved.seat.id);
        // v8.5 — 코드가 같아도 판(instanceId)이 다르면 48시간 지난 방을 되살려 만든 다른 판이다.
        //        옛 세션으로 남의 새 방에 들어가지 않게 표식을 지우고 홈에 남는다.
        if (!r || !mine || !sessionMatchesRoom(saved, r)) {
          // 방이 닫혔거나 내 자리가 사라졌으면 표식을 지우고 홈에 남는다
          clearOnlineSession();
          return;
        }
        attach(r, mine);
      } catch {
        /* 다시 들어가지 못하면 홈에 그대로 둔다 — 네트워크가 돌아오면 새로고침으로 재시도 */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 실시간 구독이 늦거나 끊겨도 폴링으로 상태를 맞춘다.
  // v8.5 — setInterval 대신 '요청이 끝난 뒤 2초' 체인으로 바꿔, 느린 연결에서 요청이 겹치지 않게 한다.
  useEffect(() => {
    if (!room?.code || !seat) return;
    let stopped = false;
    let timer: number | null = null;
    const schedule = () => {
      if (stopped) return;
      timer = window.setTimeout(tick, POLL_MS);
    };
    const tick = async () => {
      if (stopped) return;
      if (polling.current) {
        // 앞 요청이 아직 — 겹쳐 보내지 않고 다음 차례로 미룬다
        schedule();
        return;
      }
      polling.current = true;
      /** 이번 시도의 결론을 냈는가(응답·실패·시간 초과 중 먼저 온 것) */
      let settled = false;
      /** 폴링 잠금과 다음 예약을 풀었는가 — 잠금 해제는 한 번만 */
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        polling.current = false;
        if (!stopped) schedule();
      };
      const gone = () => {
        pollFail.current += 1;
        // v8.4 — 3회 연속이면 조용히 넘기지 않고 화면에 알린다
        if (pollFail.current >= 3) setOffline(true);
      };
      // v8.5 — 응답이 오지 않는 요청(오프라인)을 붙잡고 있지 않는다.
      //        시간이 지나면 이번 시도를 실패로 결론내고 요청을 끊어(abort) 다음 요청과 겹치지 않게 한다.
      const ac = new AbortController();
      const watchdog = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        gone();
        ac.abort();
        release();
      }, POLL_TIMEOUT_MS);
      try {
        const next = await fetchRoom(room.code, ac.signal);
        if (settled) return; // 감시가 먼저 결론냈다 — 늦게 온 응답은 버린다
        settled = true;
        if (!next) return;
        // 폴링이 살아났다 — 연결 배너를 내리고 아래에서 최신 상태로 맞춘다
        pollFail.current = 0;
        setOffline((prev) => (prev ? false : prev));
        touchOnlineSession(next.code, seat, next.instanceId);
        // 달라진 점이 없으면 상태를 갱신하지 않는다(불필요한 리렌더·DB 쓰기 방지)
        setRoom((prev) => (sameRoom(prev, next) ? prev : next));
        if (next.game) {
          // myId를 덧붙인 새 객체가 아니라 원본을 먼저 검사해야 실제 수리가 있었는지 알 수 있다
          const repaired = repairStart(next.game);
          const remote = repaired === next.game ? { ...next.game, myId: seat.id } : { ...repaired, myId: seat.id };
          // 같은 방에서 새 판이 시작됐다(즉시 재대전) — 병합하지 않고 새 판으로 갈아 끼운다
          const fresh = next.instanceId !== gameInstance.current;
          if (fresh) gameInstance.current = next.instanceId;
          setGame((prev) => {
            if (fresh) return remote;
            const merged = prev ? mergeOnlineState(prev, remote) : remote;
            return sameGame(prev, merged) ? prev : merged;
          });
          setPhase((prev) => {
            const want = next.status === 'lobby' ? 'lobby' : 'playing';
            return prev === want ? prev : want;
          });
          if (repaired !== next.game) persistGame(remote);
          else kickStalledAI({ ...next.game, myId: seat.id });
          // 내 좌석이 AI 대행 중인데 내가 접속해 있다 — 바로 본인 조작으로 되돌린다
          claimControl(next, seat);
        } else if (next.status === 'lobby') {
          // v9.4 — 방장이 '국가 변경 후 재대전'으로 방을 대기실로 되돌렸다
          setGame(null);
          setPhase((prev) => (prev === 'lobby' ? prev : 'lobby'));
        }
      } catch {
        if (!settled) {
          settled = true;
          gone();
        }
      } finally {
        window.clearTimeout(watchdog);
        release();
      }
    };
    schedule();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [room?.code, seat]);

  const attach = (r: RoomData, mySeat: Seat) => {
    setRoom(r);
    setSeat(mySeat);
    gameInstance.current = r.instanceId ?? '';
    // 새로고침·재접속·앱 재시작해도 같은 방으로 돌아온다(진행 중인 온라인 게임 이어하기)
    // v8.5 — 그 방의 판(instanceId)까지 함께 남겨, 코드를 되살려 쓴 다른 판으로 돌아가지 않게 한다
    saveOnlineSession(r.code, mySeat, r.instanceId ?? '');
    channel.current?.unsubscribe();
    channel.current = subscribeRoom(r.code, (next) => {
      touchOnlineSession(next.code, mySeat, next.instanceId);
      setRoom((prev) => (sameRoom(prev, next) ? prev : next));
      if (next.game) {
        // 원본으로 수리 여부를 먼저 판단한다 — 새 객체를 넘기면 항상 '바뀐 것'이 된다
        const fixed = repairStart(next.game);
        const remote = fixed === next.game ? { ...next.game, myId: mySeat.id } : { ...fixed, myId: mySeat.id };
        const fresh = next.instanceId !== gameInstance.current;
        if (fresh) gameInstance.current = next.instanceId;
        setGame((prev) => {
          if (fresh) return remote;
          const merged = prev ? mergeOnlineState(prev, remote) : remote;
          return sameGame(prev, merged) ? prev : merged;
        });
        setPhase((prev) => {
          const want = next.status === 'playing' || next.status === 'finished' ? 'playing' : 'lobby';
          return prev === want ? prev : want;
        });
        if (fixed !== next.game) persistGame(remote);
        claimControl(next, mySeat);
      } else if (next.status === 'lobby') {
        // v9.4 — 새 판 대신 대기실로 돌아간 경우(국가 변경 재대전)
        setGame(null);
        setPhase((prev) => (prev === 'lobby' ? prev : 'lobby'));
      }
    });
    if (r.game) {
      setGame({ ...r.game, myId: mySeat.id });
      setPhase('playing');
      // 대행 중이던 좌석으로 돌아왔다면 바로 직접 조작으로 복귀한다
      claimControl(r, mySeat);
    } else {
      setPhase('lobby');
    }
  };

  /**
   * v8.4 — 내 좌석이 AI 대행 중이면 서버에 직접 조작으로 되돌린다.
   * 내 기기가 방을 읽고 있다는 것 자체가 "본인이 돌아왔다"는 뜻이다.
   * 대행 중 AI가 진행한 턴·자원은 그대로 남고, isAI·aiStandIn만내린다.
   */
  const claimControl = (r: RoomData, mySeat: Seat) => {
    const mine = r.game?.players.find((p) => p.id === mySeat.id);
    if (!mine?.aiStandIn) return;
    if (claiming.current) return;
    claiming.current = true;
    updateRoom(r.code, (draft) => (draft.game ? { ...draft, game: setStandIn(draft.game, mySeat.id, false) } : draft))
      .then((saved) => {
        setRoom(saved);
        if (saved.game) {
          setGame((prev) =>
            prev ? mergeOnlineState(prev, { ...saved.game!, myId: mySeat.id }) : { ...saved.game!, myId: mySeat.id },
          );
        }
        showNotice('✅ 직접 조작으로 복귀했습니다', 'ok', 9000);
        sfx.success();
      })
      .catch(() => {
        /* 다음 폴링에서 다시 시도한다 — 복귀 자체를 막지는 않는다 */
      })
      .finally(() => {
        claiming.current = false;
      });
  };

  /** 목표를 모두 골랐는데 phase가 goal에 머문 상태를 고친다(동시 저장 경쟁 대비) */
  const repairStart = (g: GameState): GameState => {
    if (g.phase !== 'goal') return g;
    const humans = g.players.filter((p) => !p.isAI);
    if (!humans.length || humans.some((p) => !p.goal)) return g;
    return { ...g, phase: 'play' };
  };

  /** v10.2 — 이 기기에서 R1 세계 정세 브리핑 [확인]을 눌렀는가 (누르기 전에는 AI 첫 턴을 미룬다) */
  const briefSeen = (seed: number): boolean => {
    try {
      return !!localStorage.getItem(`wd.brief.${seed}`);
    } catch {
      return true;
    }
  };

  /** AI 차례에서 멈춘 온라인 상태를 방장 기기 한 곳에서만 진행한다 */
  const kickAI = (g: GameState): GameState => {
    if (!room || !seat || room.hostId !== seat.id) return g;
    if (g.phase !== 'play' || g.pendingDeal) return g;
    if (g.round <= 1 && !briefSeen(g.seed)) return g;
    if (!g.players.find((p) => p.id === g.activeId)?.isAI) return g;
    return runAITurns(g);
  };

  /** 고친 상태를 서버에 되돌려 쓴다 — hostId가 아니어도 phase만 맞추는 것은 안전하다 */
  const persistGame = (g: GameState) => {
    if (!room || !seat) return;
    const next = kickAI(g);
    // 실제로 바뀐 것이 없으면(수리 없음·AI 진행 없음) DB를 건드리지 않는다
    if (next === g && room.game && room.game.phase === g.phase) return;
    updateRoom(room.code, (r) => {
      if (!r.game) return r;
      if ((r.game.turnSerial ?? 0) > (next.turnSerial ?? 0)) return r;
      return { ...r, game: { ...next, myId: seat.id } };
    }).catch(() => {
      // 다음 폴링에서 다시 맞추지만, 저장이 계속 실패하면 화면에 알린다(v8.2)
      showNotice('진행 저장이 지연되고 있어요 — 연결을 확인해 주세요.');
    });
  };

  /**
   * 방장 기기에서만 — AI 차례가 폴링 사이에 멈춰 있으면 이어서 진행한다.
   * v8.2: 마지막 비밀임무를 고른 사람이 방장이 아니면 AI 첫 턴이 시작되지 않던 문제 방어.
   */
  const kickStalledAI = (g: GameState) => {
    if (!room || !seat || room.hostId !== seat.id) return;
    if (g.phase !== 'play' || g.pendingDeal) return;
    if (g.round <= 1 && !briefSeen(g.seed)) return;
    if (!g.players.find((p) => p.id === g.activeId)?.isAI) return;
    const advanced = runAITurns(g);
    if (advanced === g) return;
    updateRoom(room.code, (r) => {
      if (!r.game) return r;
      if ((r.game.turnSerial ?? 0) > (advanced.turnSerial ?? 0)) return r;
      return { ...r, game: { ...advanced, myId: seat.id } };
    })
      .then((r) => setRoom(r))
      .catch(() => showNotice('AI 진행을 저장하지 못했어요 — 연결을 확인해 주세요.'));
  };

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      const mySeat = newSeat(name, countryId, difficulty, true);
      const r = await createRoom(mySeat, Date.now());
      attach(r, mySeat);
      sfx.success();
    } catch (e) {
      setError(e instanceof Error ? e.message : '방을 만들지 못했어요.');
      sfx.fail();
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (!/^\d{4}$/.test(code)) {
      setError('4자리 숫자 방 코드를 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const mySeat = newSeat(name, countryId, difficulty, true);
      const r = await joinRoom(code, mySeat);
      attach(r, mySeat);
      sfx.success();
    } catch (e) {
      setError(e instanceof Error ? e.message : '입장하지 못했어요.');
      sfx.fail();
    } finally {
      setBusy(false);
    }
  };

  const startGame = async () => {
    if (!room || !seat) return;
    setBusy(true);
    setError(null);
    try {
      // v8.2 — 시작은 한 번의 원자적 갱신으로: 최신 좌석을 읽은 그 자리(updateRoom 내부)에서 게임을 만든다.
      // (fetchRoom 후 createGame 하면 그 사이 들어온 참가자가 게임에서 빠진 채 방만 playing이 됐다.)
      const seed = Date.now();
      const next = await updateRoom(room.code, (r) => {
        if (r.game) return r; // 이미 다른 기기가 시작했다 — 그 게임을 그대로 쓴다
        if (r.hostId !== seat.id) throw new Error('방장만 시작할 수 있어요.');
        const seats = r.seats.map((s) => ({
          id: s.id,
          name: s.name,
          country: s.country,
          support: s.support,
          difficulty: resolveDifficulty(s.difficulty, s.support),
          advisor: s.advisor,
        }));
        const g = createGame({ myCountry: seat.country, seats, seed, myId: seat.id });
        return { ...r, status: 'playing' as const, game: g };
      });
      if (!next.game) throw new Error('게임을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      setGame({ ...next.game, myId: seat.id });
      setRoom(next);
      setPhase('playing');
      sfx.event();
    } catch (e) {
      setError(e instanceof Error ? e.message : '시작하지 못했어요.');
      sfx.fail();
    } finally {
      setBusy(false);
    }
  };

  /**
   * v9.3 — 같은 방에서 즉시 재대전(방장 전용).
   * 좌석·국가·지원 설정은 그대로 두고 새 seed·새 판 ID로 다시 시작한다.
   * 다른 기기는 폴링·구독에서 instanceId가 바뀐 것을 보고 새 판으로 갈아 끼운다.
   */
  const rematch = useCallback(async () => {
    if (!room || !seat) return;
    if (room.hostId !== seat.id) {
      showNotice('방장만 재대전을 시작할 수 있어요.');
      return;
    }
    setBusy(true);
    try {
      const next = await updateRoom(room.code, (r) => {
        if (r.hostId !== seat.id) throw new Error('방장만 재대전을 시작할 수 있어요.');
        const seats = r.seats.map((x) => ({
          id: x.id,
          name: x.name,
          country: x.country,
          support: x.support,
          difficulty: resolveDifficulty(x.difficulty, x.support),
          advisor: x.advisor,
        }));
        const g = createGame({ myCountry: seat.country, seats, seed: Date.now(), myId: seat.id });
        return { ...r, status: 'playing' as const, game: g, instanceId: newInstanceId() };
      });
      gameInstance.current = next.instanceId;
      setRoom(next);
      if (next.game) setGame({ ...next.game, myId: seat.id });
      setPhase('playing');
      sfx.event();
      showNotice('새 판을 시작했습니다 — 같은 좌석·같은 나라로 다시 겨룹니다', 'ok', 5000);
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '재대전을 시작하지 못했어요.');
      sfx.fail();
    } finally {
      setBusy(false);
    }
  }, [room, seat, showNotice]);

  /* ── v9.4 초대 링크 — 복사·공유(navigator.share, 막히면 복사) ── */
  const copyInvite = useCallback(async () => {
    if (!room?.code) return;
    const text = inviteShareText(room.code);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      // 클립보드가 막힌 환경(구형·비보안 컨텍스트)은 임시 입력창으로 복사한다
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        ok = true;
      } catch {
        /* 복사마저 막히면 링크를 화면에 보여 준다 */
      }
    }
    setInviteDone(ok ? 'copy' : null);
    if (ok) {
      sfx.tap();
      window.setTimeout(() => setInviteDone((v) => (v === 'copy' ? null : v)), 2200);
    } else {
      showNotice('링크 복사가 막혔습니다 — 아래 주소를 길게 눌러 복사해 주세요.');
    }
  }, [room?.code, showNotice]);

  const shareInvite = useCallback(async () => {
    if (!room?.code) return;
    const nav = navigator as Navigator & {
      share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
    };
    if (nav.share) {
      try {
        await nav.share({ title: '세계 외교 대전 초대', text: inviteShareText(room.code), url: inviteUrl(room.code) });
        sfx.tap();
        setInviteDone('shared');
        window.setTimeout(() => setInviteDone((v) => (v === 'shared' ? null : v)), 2200);
        return;
      } catch (e) {
        // 사용자가 공유 시트를 닫은 것은 정상 취소 — 복사로 넘어가지 않는다
        if (isShareCancel(e)) return;
      }
    }
    await copyInvite();
  }, [copyInvite, room?.code]);

  /** 대기실에서 내 나라 바꾸기 — 다른 참가자와 겹치지 않게 서버에서 다시 확인한다 */
  const changeMyCountry = useCallback(
    async (next: CountryId) => {
      if (!room || !seat) return;
      if (room.seats.some((s) => s.id !== seat.id && s.country === next)) {
        showNotice('이미 다른 참가자가 고른 나라입니다.');
        return;
      }
      try {
        const saved = await updateRoom(room.code, (r) => {
          if (r.status !== 'lobby') throw new Error('이미 시작된 방에서는 나라를 바꿀 수 없어요.');
          if (r.seats.some((s) => s.id !== seat.id && s.country === next)) throw new Error('이미 다른 참가자가 고른 나라예요.');
          r.seats = r.seats.map((s) => (s.id === seat.id ? { ...s, country: next } : s));
          return r;
        });
        setRoom(saved);
        const mine = saved.seats.find((s) => s.id === seat.id);
        if (mine) {
          setSeat(mine);
          saveOnlineSession(saved.code, mine, saved.instanceId ?? '');
        }
        sfx.select();
      } catch (e) {
        showNotice(e instanceof Error ? e.message : '나라를 바꾸지 못했어요.');
        sfx.fail();
      }
    },
    [room, seat, showNotice],
  );

  /**
   * v9.4 — '국가 변경 후 재대전'(방장 전용).
   * 같은 방좌석을 그대로 두고 방을 대기실로 되돌리며, 나라만 서로 겹치지 않게
   * (가능하면 이전 나라와도 다르게) 새로 배정한다. 각자 대기실에서 다시 바꿀 수 있다.
   */
  const rematchNewCountry = useCallback(async () => {
    if (!room || !seat) return;
    if (room.hostId !== seat.id) {
      showNotice('방장만 국가 변경 재대전을 시작할 수 있습니다.');
      return;
    }
    setBusy(true);
    try {
      const next = await updateRoom(room.code, (r) => {
        if (r.hostId !== seat.id) throw new Error('방장만 국가 변경 재대전을 시작할 수 있어요.');
        // 나라만 다시 배정 — 중복 없이, 가능하면 이전과 다른 나라로(단위 시험 대상)
        const seats = reassignCountries(r.seats);
        return { ...r, status: 'lobby' as const, game: null, seats, instanceId: newInstanceId() };
      });
      gameInstance.current = next.instanceId;
      setRoom(next);
      setGame(null);
      setPhase('lobby');
      const mine = next.seats.find((s) => s.id === seat.id);
      if (mine) {
        setSeat(mine);
        saveOnlineSession(next.code, mine, next.instanceId);
      }
      sfx.event();
      showNotice('나라를 바꿔 새 판을 준비합니다 — 각자 나라를 고른 뒤 시작하세요', 'ok', 6000);
    } catch (e) {
      showNotice(e instanceof Error ? e.message : '국가 변경 재대전을 준비하지 못했어요.');
      sfx.fail();
    } finally {
      setBusy(false);
    }
  }, [room, seat, showNotice]);

  const syncGame = useCallback(
    (next: GameState) => {
      if (!room || !seat) return;
      // v8.4 — 저장이 끝나기 전에 들어온 두 번째 입력은 버린다(동시 덮어쓰기 방지).
      //        화면도 앞서가지 않게 여기서 바로 돌려보낸다 — 버튼도 sending으로 잠긴다.
      if (sendingRef.current) return;
      sendingRef.current = true;
      setSending(true);
      setGame({ ...next, myId: seat.id });
      updateRoom(room.code, (r) => {
        const remote = r.game;
        let merged = next;
        if (remote && remote.phase === 'goal' && next.phase === 'goal') {
          // 두 기기가 동시에 목표를 고를 때 서로 덮어쓰지 않게 병합
          merged = {
            ...next,
            players: next.players.map((p) => ({
              ...p,
              goal: p.goal ?? remote.players.find((x) => x.id === p.id)?.goal ?? null,
            })),
          };
          if (merged.players.filter((p) => !p.isAI).every((p) => p.goal)) {
            merged.phase = 'play';
            // AI는 방장 기기 한 곳에서만 진행한다 — 기기마다 다시 계산하면 상태가 갈라진다
            merged = kickAI({ ...merged, myId: seat.id });
          }
        } else if (remote && remote.turnSerial > next.turnSerial) {
          // 다른 기기가 더 최신 상태면 내 낡은 상태를 쓰지 않는다
          return r;
        }
        return {
          ...r,
          status: merged.phase === 'finished' ? 'finished' : r.status === 'finished' ? 'finished' : r.status,
          game: { ...merged, myId: seat.id },
        };
      })
        .then((r) => {
          setRoom(r);
          if (r.game) setGame((prev) => (prev ? mergeOnlineState(prev, { ...r.game!, myId: seat.id }) : { ...r.game!, myId: seat.id }));
        })
        .catch(async (e) => {
          // v8.4 — 낙관적으로 먼저 그린 내 화면을 그대로 두지 않는다.
          //        서버가 확정한 상태를 다시 불러와 화면을 되돌리고(롤백) 이유를 알린다.
          let restored = false;
          try {
            const fresh = await fetchRoom(room.code);
            if (fresh?.game) {
              setRoom(fresh);
              setGame({ ...fresh.game, myId: seat.id });
              restored = true;
            }
          } catch {
            /* 되돌리기도 실패 — 아래에서 더 강한 안내 */
          }
          if (restored) {
            showNotice('저장에 실패해 서버 상태로 되돌렸습니다', 'warn', 8000);
          } else {
            showNotice(
              e instanceof Error && /방을 찾을 수 없어요/.test(e.message)
                ? e.message
                : '저장에 실패했고 서버 상태도 불러오지 못했어요 — 연결을 확인해 주세요.',
              'warn',
              9000,
            );
          }
        })
        .finally(() => {
          sendingRef.current = false;
          setSending(false);
        });
    },
    [room, seat, showNotice],
  );

  /** v8.4 — 방장이 다른 사람 좌석의 AI 대행을 켜고 끈다 */
  const toggleStandIn = useCallback(
    async (playerId: string, on: boolean) => {
      if (!room || !seat) return;
      if (room.hostId !== seat.id) {
        showNotice('방장만 AI 대행을 바꿀 수 있어요.');
        return;
      }
      try {
        const saved = await updateRoom(room.code, (r) => {
          if (!r.game) return r;
          if (r.hostId !== seat.id) throw new Error('방장만 AI 대행을 바꿀 수 있어요.');
          return { ...r, game: setStandIn(r.game, playerId, on) };
        });
        setRoom(saved);
        if (saved.game) {
          setGame((prev) =>
            prev ? mergeOnlineState(prev, { ...saved.game!, myId: seat.id }) : { ...saved.game!, myId: seat.id },
          );
        }
        sfx.tap();
        showNotice(on ? '🤖 AI 대행을 켰습니다 — 그 자리는 AI가 진행합니다' : 'AI 대행을 껐습니다', 'ok', 4500);
      } catch (e) {
        showNotice(e instanceof Error ? e.message : 'AI 대행 설정을 저장하지 못했어요.');
        sfx.fail();
      }
    },
    [room, seat, showNotice],
  );

  const exitAll = async () => {
    clearOnlineSession();
    // v8.2 — 결과 화면에서 한 명이 나가도 방을 닫지 않는다. 다른 참가자가 결과를 계속 보거나 새로고침해도 남는다.
    // (leaveRoom은 로비일 때만 좌석을 비우고, 진행 중·결과 방은 그대로 둔다.)
    if (room && seat) await leaveRoom(room.code, seat.id);
    channel.current?.unsubscribe();
    onExit();
  };

  if (phase === 'playing' && game) {
    return (
      <div className="app">
        <GameScreen
          key={game.seed}
          game={game}
          setGame={syncGame}
          onExit={exitAll}
          muted={muted}
          onToggleMute={onToggleMute}
          onRematch={room && seat && room.hostId === seat.id ? rematch : undefined}
          onRematchNewCountry={room && seat && room.hostId === seat.id ? rematchNewCountry : undefined}
          rematchHint={
            room && seat && room.hostId !== seat.id
              ? '즉시 재대전은 방장이 시작합니다 — 시작되면 이 화면이 새 판으로 바뀝니다.'
              : undefined
          }
          online={{
            code: room?.code ?? '',
            instanceId: room?.instanceId ?? '',
            mine: game.activeId === game.myId,
            busy: sending,
            offline,
            host: !!room && room.hostId === seat?.id,
          }}
          onlineNotice={notice ? { text: notice.text, tone: notice.tone } : null}
          onToggleStandIn={toggleStandIn}
        />
      </div>
    );
  }

  return (
    <div className="home">
      <header className="home-hero">
        <span className="eyebrow">Online · 2~4인</span>
        <h1>
          온라인 <span>대전</span>
        </h1>
        <p>4자리 방 코드로 친구·가족과 실시간으로 겨룹니다. 빈 자리는 AI가 채웁니다.</p>
      </header>

      {phase === 'entry' ? (
        <>
          {/* v9.4 — 초대 링크로 들어온 경우: 방 상태를 먼저 알린다 */}
          {initialJoin && (
            <div className={`invite-card is-${invite?.issue ?? 'loading'}`} role="status" aria-live="polite">
              <span className="ic-tag">초대 링크</span>
              <b>방 {initialJoin}</b>
              <p>{joinIssueMessage(invite?.issue ?? 'loading', initialJoin)}</p>
              {invite?.issue === 'ok' && (
                <span className="ic-sub">이름과 나라를 고른 뒤 [참가]를 누르세요 — 고를 수 없는 나라는 이미 다른 참가자가 골랐습니다.</span>
              )}
            </div>
          )}
          <div className="card" style={{ padding: 14 }}>
            <div className="field">
              <label>이름</label>
              <input
                className="text-input"
                value={name}
                maxLength={10}
                onChange={(e) => setName(e.target.value)}
                placeholder="플레이어 이름"
              />
            </div>
            <div className="field">
              <label>내 나라</label>
              <div className="rival-row">
                {DEFAULT_POOL.map((id) => {
                  const c = COUNTRIES[id];
                  const taken = invite?.issue === 'ok' && invite.taken.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`rival ${countryId === id ? 'is-on' : ''}`}
                      style={{ ['--cc' as string]: c.color }}
                      onClick={() => setCountryId(id)}
                      disabled={taken}
                      aria-pressed={countryId === id}
                      aria-label={`${c.name}${taken ? ' — 이미 선택됨' : ' 선택'}`}
                    >
                      <span>
                        <CountryFlag id={id} title={`${c.short} 국기`} />
                      </span>
                      <b>{c.short}</b>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="field">
              <label>난이도</label>
              <div className="support-row is-three is-op" role="radiogroup" aria-label="난이도 선택">
                {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === d}
                    data-diff={d}
                    className={`support-card ${difficulty === d ? 'is-on' : ''}`}
                    onClick={() => { sfx.tap(); setDifficulty(d); }}
                  >
                    <b>{DIFFICULTY_LABEL[d]}</b>
                    <em>
                      {d === 'easy'
                        ? '초보·어린이 · 자금 +30% · 매 R 식량 +1 · 발전비 −20%'
                        : d === 'normal'
                          ? '기본 규칙'
                          : '고수 도전 · 시작 자금 −30% · 초기 식량 −1 · 발전비 +20%'}
                    </em>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={handleCreate}>
            🌐 새 방 만들기
          </button>

          <div className="card" style={{ padding: 14 }}>
            <div className="field" style={{ marginBottom: 8 }}>
              <label>{initialJoin ? '초대받은 방 코드' : '방 코드로 참가'}</label>
              <div className="row">
                <input
                  className="text-input code-input"
                  value={code}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="0000"
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy || (!!initialJoin && !!invite && invite.issue !== 'ok')}
                  onClick={handleJoin}
                >
                  참가
                </button>
              </div>
            </div>
          </div>

          {error && <p className="crisis-note">{error}</p>}
          <button type="button" className="btn btn-quiet" onClick={onExit}>
            ← 홈으로
          </button>
        </>
      ) : (
        <>
          <div className="room-code-card">
            <span className="eyebrow">방 코드</span>
            <b>{room?.code}</b>
            <span className="dim small">친구에게 이 4자리를 알려 주세요</span>
          </div>

          {/* v9.4 — 초대 링크: 복사 + 모바일 공유(공유가 막히면 복사) */}
          <div className="invite-box">
            <span className="ib-tag">초대 링크</span>
            <p className="ib-url">{inviteUrl(room?.code ?? '')}</p>
            <div className="ib-row">
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={copyInvite}>
                {inviteDone === 'copy' ? '복사됨 ✓' : '링크 복사'}
              </button>
              <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={shareInvite}>
                {inviteDone === 'shared' ? '공유됨 ✓' : '공유'}
              </button>
            </div>
            <p className="tiny-note">링크를 받은 사람은 이름·나라만 고르면 바로 이 방으로 들어옵니다.</p>
          </div>

          <div className="card" style={{ padding: 12 }}>
            <div className="section-head" style={{ marginBottom: 6 }}>
              <h2>참가자 {room?.seats.length ?? 0} / 4</h2>
              <span className="hint">빈 자리는 AI가 채웁니다</span>
            </div>
            <div className="pick-list">
              {room?.seats.map((s) => {
                const c = country(s.country);
                return (
                  <div key={s.id} className="pick">
                    <span className="pflag">
                      <CountryFlag id={s.country} title={`${c.short} 국기`} />
                    </span>
                    <span className="pmain">
                      <b>
                        {s.name} {s.id === room.hostId ? '· 방장' : ''}
                      </b>
                      <span>
                        {c.name} · {DIFFICULTY_LABEL[resolveDifficulty(s.difficulty, s.support)]}
                      </span>
                    </span>
                    {s.id === seat?.id && (
                      <em className="pick-mine">내 자리</em>
                    )}
                  </div>
                );
              })}
            </div>
            {seat && (
              <div className="pick-switch" role="group" aria-label="내 나라 고르기">
                {DEFAULT_POOL.map((id) => {
                  const taken = room?.seats.some((s) => s.id !== seat.id && s.country === id);
                  const mine = seat.country === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`ps-btn ${mine ? 'is-on' : ''}`}
                      disabled={!!taken}
                      onClick={() => changeMyCountry(id)}
                      aria-pressed={mine}
                      title={taken ? `${COUNTRIES[id].short} — 이미 선택됨` : `${COUNTRIES[id].short}로 변경`}
                    >
                      <CountryFlag id={id} title={`${COUNTRIES[id].short} 국기`} />
                      {COUNTRIES[id].short}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {room?.hostId === seat?.id ? (
            <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={startGame}>
              게임 시작 ({4 - (room?.seats.length ?? 1)}자리 AI)
            </button>
          ) : (
            <p className="tiny-note">방장이 시작하기를 기다리는 중입니다…</p>
          )}

          {error && <p className="crisis-note">{error}</p>}
          <button type="button" className="btn btn-quiet" onClick={exitAll}>
            방 나가기
          </button>
        </>
      )}
    </div>
  );
}
