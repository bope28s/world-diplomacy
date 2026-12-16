import type { CountryId, GameState } from '../types';
import { country } from '../data/countries';
import { resultStandings, type Standing } from '../engine/game';
import { playStory } from './resultStory';

/**
 * v9.4 — 최근 20경기 기록.
 *
 * 결과 화면이 뜰 때 한 판의 요약(날짜·방식·국가·순위·별·칭호·주요 기록)을
 * `localStorage`에 남기고, 홈의 '최근 20경기' 버튼에서 다시 본다.
 * 판마다 고유 ID(`matchId`)로 **중복 저장을 막는다** — 결과 화면이 다시 마운트되거나
 * 새로고침해도 같은 판이 두 번 쌓이지 않는다.
 */

export const MATCHES_KEY = 'wd.matches.v1';
export const MATCHES_MAX = 20;

export interface MatchRecord {
  /** 고유 ID — seed + 내 자리 + 인원수 */
  id: string;
  /** 끝난 시각(ms) */
  at: number;
  mode: 'ai' | 'online';
  country: CountryId;
  /** 내 순위 / 참가국 수 */
  rank: number;
  players: number;
  /** 내 최종 별 */
  stars: number;
  title: string;
  basis: string;
  winner: CountryId;
  winnerStars: number;
  /** 주요 기록 */
  stats: {
    trades: number;
    contracts: number;
    alliances: number;
    aid: number;
    dev: number;
    betrayals: number;
  };
}

/** 한 판의 고유 ID — 같은 판을 두 번 저장하지 않는다 */
export function matchId(game: GameState): string {
  const humans = game.players.filter((p) => !p.isAI).length;
  return `m-${game.seed}-${game.myId}-${game.players.length}-${humans}`;
}

/** 결과 상태 → 기록 한 줄 (사실만) */
export function matchRecord(
  game: GameState,
  rows: Standing[] = resultStandings(game),
  now = Date.now(),
  /** 화면이 아는 대전 방식 — 온라인 방은 사람이 1명이어도 'online'으로 남긴다 */
  mode?: 'ai' | 'online',
): MatchRecord | null {
  if (game.phase !== 'finished') return null;
  const meRow = rows.find((r) => r.id === game.myId) ?? rows[0];
  if (!meRow) return null;
  const me = game.players.find((p) => p.id === game.myId);
  const winner = game.players.find((p) => game.winnerIds.includes(p.id)) ?? game.players[0];
  const story = playStory(game, rows);
  const humans = game.players.filter((p) => !p.isAI).length;
  return {
    id: matchId(game),
    at: now,
    mode: mode ?? (humans > 1 ? 'online' : 'ai'),
    country: meRow.country,
    rank: meRow.rank,
    players: rows.length,
    stars: meRow.total,
    title: story.title.title,
    basis: story.title.basis,
    winner: winner?.country ?? meRow.country,
    winnerStars: winner?.stars ?? 0,
    stats: {
      trades: meRow.trades,
      contracts: meRow.contracts,
      alliances: meRow.alliances,
      aid: meRow.aid,
      dev: meRow.dev,
      betrayals: me?.stats.betrayals ?? 0,
    },
  };
}

/** 저장값 파싱 — 모양이 깨진 항목은 버리고 최근 20개만 */
export function parseMatches(raw: string | null): MatchRecord[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    const out: MatchRecord[] = [];
    for (const item of v) {
      const r = item as Partial<MatchRecord> | null;
      if (!r || typeof r !== 'object') continue;
      if (typeof r.id !== 'string' || typeof r.at !== 'number') continue;
      if (typeof r.country !== 'string' || typeof r.rank !== 'number') continue;
      out.push({
        id: r.id,
        at: r.at,
        mode: r.mode === 'online' ? 'online' : 'ai',
        country: r.country as CountryId,
        rank: r.rank,
        players: typeof r.players === 'number' ? r.players : 4,
        stars: typeof r.stars === 'number' ? r.stars : 0,
        title: typeof r.title === 'string' ? r.title : '',
        basis: typeof r.basis === 'string' ? r.basis : '',
        winner: (typeof r.winner === 'string' ? r.winner : r.country) as CountryId,
        winnerStars: typeof r.winnerStars === 'number' ? r.winnerStars : 0,
        stats: {
          trades: r.stats?.trades ?? 0,
          contracts: r.stats?.contracts ?? 0,
          alliances: r.stats?.alliances ?? 0,
          aid: r.stats?.aid ?? 0,
          dev: r.stats?.dev ?? 1,
          betrayals: r.stats?.betrayals ?? 0,
        },
      });
      if (out.length >= MATCHES_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadMatches(): MatchRecord[] {
  const s = storage();
  return s ? parseMatches(s.getItem(MATCHES_KEY)) : [];
}

/** 목록에 한 판을 더한다 — 같은 id는 덮어쓰고, 최근 20개만 남긴다 */
export function mergeMatch(list: MatchRecord[], rec: MatchRecord): MatchRecord[] {
  return [rec, ...list.filter((m) => m.id !== rec.id)]
    .sort((a, b) => b.at - a.at)
    .slice(0, MATCHES_MAX);
}

export function recordMatch(game: GameState, rows?: Standing[], mode?: 'ai' | 'online'): MatchRecord | null {
  const rec = matchRecord(game, rows, Date.now(), mode);
  if (!rec) return null;
  const s = storage();
  if (!s) return rec;
  try {
    s.setItem(MATCHES_KEY, JSON.stringify(mergeMatch(loadMatches(), rec)));
  } catch {
    /* 저장 실패는 조용히 넘긴다 — 기록은 화면에만 남는다 */
  }
  return rec;
}

export function clearMatches(): void {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(MATCHES_KEY);
  } catch {
    /* ignore */
  }
}

/** 화면·시험용 — 'MM.DD HH:mm' */
export function formatMatchDate(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 한 줄 요약 — '09.14 21:05 · 한국 · 2위 ⭐18' */
export function matchLine(rec: MatchRecord): string {
  return `${formatMatchDate(rec.at)} · ${country(rec.country).short} · ${rec.rank}위 ⭐${rec.stars}`;
}
