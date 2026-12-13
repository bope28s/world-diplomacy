import { useCallback, useEffect, useState } from 'react';
import type { CountryId, GameState } from './types';
import Home from './components/Home';
import GameScreen from './components/GameScreen';
import { createGame } from './engine/game';
import { clearGame, loadGame, saveGame } from './persist';
import { isMuted, loadMuted, setMuted as applyMuted } from './audio/sound';

export default function App() {
  const [game, setGame] = useState<GameState | null>(null);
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

  const start = useCallback((c: CountryId, rivals: CountryId[]) => {
    const g = createGame({ myCountry: c, aiCountries: rivals });
    setGame(g);
    setSaved(g);
  }, []);

  const toggleMute = useCallback(() => {
    const next = !isMuted();
    applyMuted(next);
    setMuted(next);
  }, []);

  const exit = useCallback(() => {
    if (game && game.phase !== 'finished') setSaved(game);
    else {
      clearGame();
      setSaved(null);
    }
    setGame(null);
  }, [game]);

  if (game) {
    return (
      <div className="app">
        <GameScreen
          game={game}
          setGame={setGame}
          onExit={exit}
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
        hasSave={!!saved && saved.phase !== 'finished'}
        onResume={() => saved && setGame(saved)}
        muted={muted}
        onToggleMute={toggleMute}
      />
    </div>
  );
}
