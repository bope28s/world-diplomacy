import type { GameState } from './types';

const KEY = 'wd.game.v4';

export function saveGame(state: GameState | null) {
  try {
    if (!state || state.phase === 'finished') {
      localStorage.removeItem(KEY);
      return;
    }
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* 저장 실패는 조용히 넘긴다 */
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed?.players?.length || parsed.phase === 'finished') return null;
    if (parsed.version !== 4) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
