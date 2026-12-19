import { useCallback, useEffect, useState } from 'react';
import type { CountryId, Difficulty, GameState } from './types';
import Home from './components/Home';
import GameScreen from './components/GameScreen';
import OnlinePlay from './components/OnlinePlay';
import { createGame } from './engine/game';
import { clearGame, loadGame, saveGame } from './persist';
import { isMuted, loadMuted, setMuted as applyMuted, unlock } from './audio/sound';
import { loadOnlineSession } from './onlineSession';
import { parseJoinCode } from './lib/invite';

export default function App() {
  const [game, setGame] = useState<GameState | null>(null);
  /**
   * v9.4 — `/join/7284` 초대 링크: 앱을 열자마자 그 방의 입장 화면으로 간다.
   * 한 번만 읽어 두고(주소를 지우지 않아 새로고침해도 이어짐) OnlinePlay에 넘긴다.
   */
  const [joinCode, setJoinCode] = useState(() =>
    typeof window === 'undefined' ? null : parseJoinCode(window.location.pathname),
  );
  // 새로고침·탭 복귀·앱 재시작 뒤에도 진행 중이던 온라인 방으로 바로 돌아간다
  // (localStorage 표식 — 12시간이 지나거나 정상 종료하면 지워진다)
  const [online, setOnline] = useState(() => !!loadOnlineSession() || !!joinCode);
  const [saved, setSaved] = useState<GameState | null>(() => loadGame());
  const [muted, setMuted] = useState(() => loadMuted());

  // 앱 높이를 visualViewport 기준으로 맞춰 모바일 하단 잘림을 막는다.
  useEffect(() => {
    const setVh = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty('--app-vh', `${h}px`);
    };
    setVh();
    window.visualViewport?.addEventListener('resize', setVh);
    window.addEventListener('orientationchange', setVh);
    return () => {
      window.visualViewport?.removeEventListener('resize', setVh);
      window.removeEventListener('orientationchange', setVh);
    };
  }, []);

  useEffect(() => {
    if (game) saveGame(game);
  }, [game]);

  // v9.2 — 첫 터치·키 입력에서 AudioContext를 깨워 둔다(모바일 자동재생 차단 회피)
  useEffect(() => {
    const wake = () => unlock();
    window.addEventListener('pointerdown', wake, { once: true, passive: true });
    window.addEventListener('keydown', wake, { once: true });
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  const start = useCallback((c: CountryId, rivals: CountryId[], difficulty: Difficulty, advisor: boolean) => {
    const g = createGame({ myCountry: c, aiCountries: rivals, difficulty, support: difficulty === 'easy', advisor });
    setGame(g);
    setSaved(g);
  }, []);

  /**
   * v9.3 — 즉시 재대전: 방금 끝난 판과 같은 국가·같은 상대 3개국·같은 지원 설정으로 새 판.
   * 새 seed가 발급되므로 세계 정세 브리핑도 새로 뜨고, 비밀임무도 다시 고른다.
   */
  const rematch = useCallback(() => {
    if (!game) return;
    const me = game.players.find((p) => p.id === game.myId);
    if (!me) return;
    const rivals = game.players.filter((p) => p.id !== game.myId).map((p) => p.country);
    // v11.2 — 같은 난이도로 재대전(구버전 세이브는 support로 판정)
    const difficulty: Difficulty = me.difficulty ?? (me.support ? 'easy' : 'normal');
    const g = createGame({
      myCountry: me.country,
      aiCountries: rivals,
      difficulty,
      support: me.support,
      advisor: me.advisor,
    });
    setGame(g);
    setSaved(g);
  }, [game]);

  const toggleMute = useCallback(() => {
    const next = !isMuted();
    applyMuted(next);
    setMuted(next);
    if (!next) unlock();
  }, []);

  const exit = useCallback(() => {
    if (game && game.phase !== 'finished') setSaved(game);
    else {
      clearGame();
      setSaved(null);
    }
    setGame(null);
  }, [game]);

  if (online) {
    return (
      <OnlinePlay
        onExit={() => {
          // v9.4 — 초대 링크로 들어왔던 주소는 홈으로 돌아올 때 정리한다(다음 온라인 입장에 영향 없게)
          setOnline(false);
          setJoinCode(null);
          try {
            if (parseJoinCode(window.location.pathname)) window.history.replaceState(null, '', '/');
          } catch {
            /* 주소를 못 바꿔도 화면은 홈으로 간다 */
          }
        }}
        muted={muted}
        onToggleMute={toggleMute}
        initialJoin={joinCode ?? undefined}
      />
    );
  }

  if (game) {
    return (
      <div className="app">
        <GameScreen
          key={game.seed}
          game={game}
          setGame={setGame}
          onExit={exit}
          onRematch={rematch}
          muted={muted}
          onToggleMute={toggleMute}
        />
      </div>
    );
  }

  return (
    <div className="app">
      <Home
        onStart={start}
        onOnline={() => setOnline(true)}
        hasSave={!!saved && saved.phase !== 'finished'}
        onResume={() => saved && setGame(saved)}
        muted={muted}
        onToggleMute={toggleMute}
      />
    </div>
  );
}
