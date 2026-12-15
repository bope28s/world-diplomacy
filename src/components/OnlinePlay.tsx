import { useCallback, useEffect, useRef, useState } from 'react';
import type { CountryId, GameState } from '../types';
import { COUNTRIES, DEFAULT_POOL, country } from '../data/countries';
import { createGame, runAITurns } from '../engine/game';
import { mergeOnlineState } from '../engine/online';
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
import { clearOnlineSession, loadOnlineSession, saveOnlineSession, touchOnlineSession } from '../onlineSession';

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

interface Props {
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

export default function OnlinePlay({ onExit, muted, onToggleMute }: Props) {
  const [phase, setPhase] = useState<'entry' | 'lobby' | 'playing'>('entry');
  const [name, setName] = useState('나');
  const [countryId, setCountryId] = useState<CountryId>('KR');
  const [support, setSupport] = useState(false);
  const [code, setCode] = useState('');
  const [room, setRoom] = useState<RoomData | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 진행 중(playing) 화면에서도 보이는 연결·저장 실패 알림 — v8.2 */
  const [netError, setNetError] = useState<string | null>(null);
  const channel = useRef<ReturnType<typeof subscribeRoom> | null>(null);

  useEffect(() => {
    return () => {
      channel.current?.unsubscribe();
    };
  }, []);

  /* 새로고침·재접속 — localStorage에 남긴 방·좌석으로 조용히 돌아간다 (12시간 만료) */
  useEffect(() => {
    const saved = loadOnlineSession();
    if (!saved) return;
    (async () => {
      try {
        const r = await fetchRoom(saved.code);
        const mine = r?.seats.find((x) => x.id === saved.seat.id);
        if (!r || !mine) {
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

  // 실시간 구독이 늦거나 끊겨도 2초 폴링으로 상태를 맞춘다.
  useEffect(() => {
    if (!room?.code || !seat) return;
    const id = window.setInterval(async () => {
      try {
        const next = await fetchRoom(room.code);
        if (!next) return;
        touchOnlineSession(next.code, seat);
        // 달라진 점이 없으면 상태를 갱신하지 않는다(불필요한 리렌더·DB 쓰기 방지)
        setRoom((prev) => (sameRoom(prev, next) ? prev : next));
        if (next.game) {
          // myId를 덧붙인 새 객체가 아니라 원본을 먼저 검사해야 실제 수리가 있었는지 알 수 있다
          const repaired = repairStart(next.game);
          const remote = repaired === next.game ? { ...next.game, myId: seat.id } : { ...repaired, myId: seat.id };
          setGame((prev) => {
            const merged = prev ? mergeOnlineState(prev, remote) : remote;
            return sameGame(prev, merged) ? prev : merged;
          });
          setPhase((prev) => {
            const want = next.status === 'lobby' ? 'lobby' : 'playing';
            return prev === want ? prev : want;
          });
          if (repaired !== next.game) persistGame(remote);
          else kickStalledAI({ ...next.game, myId: seat.id });
        }
        setNetError((prev) => (prev ? null : prev));
      } catch {
        /* 폴링 실패는 조용히 넘긴다 */
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [room?.code, seat]);

  const attach = (r: RoomData, mySeat: Seat) => {
    setRoom(r);
    setSeat(mySeat);
    // 새로고침·재접속·앱 재시작해도 같은 방으로 돌아온다(진행 중인 온라인 게임 이어하기)
    saveOnlineSession(r.code, mySeat);
    channel.current?.unsubscribe();
    channel.current = subscribeRoom(r.code, (next) => {
      touchOnlineSession(next.code, mySeat);
      setRoom((prev) => (sameRoom(prev, next) ? prev : next));
      if (next.game) {
        // 원본으로 수리 여부를 먼저 판단한다 — 새 객체를 넘기면 항상 '바뀐 것'이 된다
        const fixed = repairStart(next.game);
        const remote = fixed === next.game ? { ...next.game, myId: mySeat.id } : { ...fixed, myId: mySeat.id };
        setGame((prev) => {
          const merged = prev ? mergeOnlineState(prev, remote) : remote;
          return sameGame(prev, merged) ? prev : merged;
        });
        setPhase((prev) => {
          const want = next.status === 'playing' || next.status === 'finished' ? 'playing' : 'lobby';
          return prev === want ? prev : want;
        });
        if (fixed !== next.game) persistGame(remote);
      }
    });
    if (r.game) {
      setGame({ ...r.game, myId: mySeat.id });
      setPhase('playing');
    } else {
      setPhase('lobby');
    }
  };

  /** 목표를 모두 골랐는데 phase가 goal에 머문 상태를 고친다(동시 저장 경쟁 대비) */
  const repairStart = (g: GameState): GameState => {
    if (g.phase !== 'goal') return g;
    const humans = g.players.filter((p) => !p.isAI);
    if (!humans.length || humans.some((p) => !p.goal)) return g;
    return { ...g, phase: 'play' };
  };

  /** AI 차례에서 멈춘 온라인 상태를 방장 기기 한 곳에서만 진행한다 */
  const kickAI = (g: GameState): GameState => {
    if (!room || !seat || room.hostId !== seat.id) return g;
    if (g.phase !== 'play' || g.pendingDeal) return g;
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
      setNetError('진행 저장이 지연되고 있어요 — 연결을 확인해 주세요.');
    });
  };

  /**
   * 방장 기기에서만 — AI 차례가 폴링 사이에 멈춰 있으면 이어서 진행한다.
   * v8.2: 마지막 비밀임무를 고른 사람이 방장이 아니면 AI 첫 턴이 시작되지 않던 문제 방어.
   */
  const kickStalledAI = (g: GameState) => {
    if (!room || !seat || room.hostId !== seat.id) return;
    if (g.phase !== 'play' || g.pendingDeal) return;
    if (!g.players.find((p) => p.id === g.activeId)?.isAI) return;
    const advanced = runAITurns(g);
    if (advanced === g) return;
    updateRoom(room.code, (r) => {
      if (!r.game) return r;
      if ((r.game.turnSerial ?? 0) > (advanced.turnSerial ?? 0)) return r;
      return { ...r, game: { ...advanced, myId: seat.id } };
    })
      .then((r) => setRoom(r))
      .catch(() => setNetError('AI 진행을 저장하지 못했어요 — 연결을 확인해 주세요.'));
  };

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      const mySeat = newSeat(name, countryId, support, true);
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
      const mySeat = newSeat(name, countryId, support, true);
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

  const syncGame = useCallback(
    (next: GameState) => {
      if (!room || !seat) return;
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
        .catch((e) => {
          setNetError(
            e instanceof Error && /저장|network|fetch|timeout/i.test(e.message)
              ? '진행 저장이 지연되고 있어요 — 연결을 확인해 주세요.'
              : e instanceof Error
                ? e.message
                : '동기화 실패 — 잠시 뒤 다시 시도합니다.',
          );
        });
    },
    [room, seat],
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
          game={game}
          setGame={syncGame}
          onExit={exitAll}
          muted={muted}
          onToggleMute={onToggleMute}
          online={{ code: room?.code ?? '', mine: game.activeId === game.myId }}
          onlineError={netError}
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
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`rival ${countryId === id ? 'is-on' : ''}`}
                      style={{ ['--cc' as string]: c.color }}
                      onClick={() => setCountryId(id)}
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
            <label className="toggle-line">
              <input type="checkbox" checked={support} onChange={(e) => setSupport(e.target.checked)} />
              <span>지원 모드(초보·어린이)로 참가</span>
            </label>
          </div>

          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={handleCreate}>
            🌐 새 방 만들기
          </button>

          <div className="card" style={{ padding: 14 }}>
            <div className="field" style={{ marginBottom: 8 }}>
              <label>방 코드로 참가</label>
              <div className="row">
                <input
                  className="text-input code-input"
                  value={code}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="0000"
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={handleJoin}>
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
                        {c.name} · {s.support ? '지원' : '일반'}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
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
