import type { GameState } from './types';
import { LEGACY_SAVE_KEY, SAVE_KEY, SAVE_VERSION, migrateSave } from './engine/migrate';

/**
 * 세이브 — v7.1은 `wd.game.v7`(version 10)을 쓴다.
 * v6.x(`wd.game.v6`, version 8) 세이브는 한 번 올려서 이어하고, 옛 키는 지운다.
 */
export function saveGame(state: GameState | null) {
  try {
    if (!state || state.phase === 'finished') {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(LEGACY_SAVE_KEY);
      return;
    }
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...state, version: SAVE_VERSION }));
  } catch {
    /* 저장 실패는 조용히 넘긴다 */
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return migrateSave(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_SAVE_KEY);
    if (!legacy) return null;
    const migrated = migrateSave(JSON.parse(legacy));
    if (!migrated) {
      localStorage.removeItem(LEGACY_SAVE_KEY);
      return null;
    }
    localStorage.setItem(SAVE_KEY, JSON.stringify(migrated));
    localStorage.removeItem(LEGACY_SAVE_KEY);
    return migrated;
  } catch {
    return null;
  }
}

export function clearGame() {
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(LEGACY_SAVE_KEY);
  } catch {
    /* ignore */
  }
}
