import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import type { CountryId, GameState } from '../types';
import { ROOM_STALE_MS, isStaleRoom } from './cleanup';
import { newInstanceId } from './instance';

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? 'https://ushboobehhbdkxbqhygx.supabase.co';
const SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  realtime: { params: { eventsPerSecond: 10 } },
});

export interface Seat {
  id: string;
  name: string;
  country: CountryId;
  support: boolean;
  advisor: boolean;
  joinedAt: number;
}

export interface RoomData {
  code: string;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  seats: Seat[];
  game: GameState | null;
  createdAt: number;
  /**
   * v8.5 — 판 고유 ID. 방을 만들거나 되살릴 때마다 새로 발급한다.
   * 같은 4자리 코드로 48시간 지난 방을 다시 쓰므로, 코드만으로는 '지금 이 판'을 알 수 없다.
   * 세션 복귀·사건 커서는 (code, instanceId)를 함께 본다. 구버전 방은 빈 문자열('모름').
   */
  instanceId: string;
}

interface RoomRow {
  code: string;
  status: RoomData['status'];
  state: RoomData;
  version: number;
  closed: boolean;
  created_at?: string;
  updated_at?: string;
}

function randomCode(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
}

/* ───────────── v8.4 오래된 방 정리 ─────────────
 * 판정 규칙은 net/cleanup.ts(순수 함수 · 단위 시험 대상)에 있다.
 * createRoom은 48시간 넘게 갱신이 없는 방만 되살리고, 최근 방은 건드리지 않는다.
 */
export { ROOM_STALE_MS, isStaleRoom, roomLastActiveAt } from './cleanup';

/**
 * 4자리 코드가 이미 쓰이고 있는지(기본키 중복 23505) — 이때만 다른 코드로 다시 뽑는다.
 * v8.2: upsert는 같은 코드일 때 기존 방을 통째로 덮어썼다(다른 가족의 방이 사라짐). insert로 바꾸고
 * 중복 에러일 때만 재시도한다.
 */
export function isDuplicateCodeError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '23505') return true;
  return /duplicate|violat|23505/i.test(error.message ?? '');
}

export function newSeat(name: string, country: CountryId, support: boolean, advisor: boolean): Seat {
  return {
    id: `p-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim().slice(0, 10) || '플레이어',
    country,
    support,
    advisor,
    joinedAt: Date.now(),
  };
}

export async function fetchRoom(code: string, signal?: AbortSignal): Promise<RoomData | null> {
  const query = supabase.from('diplomacy_rooms').select('*').eq('code', code);
  // v8.5 — 폴링이 응답 없는 요청을 끊을 수 있게 신호를 받는다
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle<RoomRow>();
  if (error) throw error;
  if (!data || data.closed) return null;
  return normalizeRoom(data.state);
}

/** 구버전 방(state에 instanceId 없음)은 '모름'(빈 문자열)으로 채워 읽는다 */
function normalizeRoom(state: RoomData): RoomData {
  return { ...state, instanceId: state.instanceId ?? '' };
}

function emptyRoom(code: string, seat: Seat): RoomData {
  return {
    code,
    status: 'lobby',
    hostId: seat.id,
    seats: [seat],
    game: null,
    createdAt: Date.now(),
    instanceId: newInstanceId(),
  };
}

/**
 * v8.4 — 48시간 넘게 갱신이 없는 방 하나를 내 새 방으로 되살린다(코드 재사용).
 *  · 가장 오래된 방부터 살피고, 그 사이 누가 갱신했으면(version 불일치) 건너뛴다.
 *  · 최근에 쓰인 방은 cutoff에서 걸러지므로 진행 중인 판을 덮어쓰지 않는다.
 *  · 정리에 실패해도(권한·네트워크) 방 만들기는 그대로 insert로 진행한다.
 */
async function reclaimStaleRoom(seat: Seat): Promise<RoomData | null> {
  try {
    const cutoff = new Date(Date.now() - ROOM_STALE_MS).toISOString();
    const { data: rows, error } = await supabase
      .from('diplomacy_rooms')
      .select('code,status,state,version,closed,created_at,updated_at')
      .lt('updated_at', cutoff)
      .order('updated_at', { ascending: true })
      .limit(4);
    if (error || !rows?.length) return null;
    for (const row of rows as RoomRow[]) {
      if (!row?.code || !isStaleRoom(row)) continue;
      const state = emptyRoom(row.code, seat);
      const { data: updated } = await supabase
        .from('diplomacy_rooms')
        .update({
          state,
          status: 'lobby',
          version: row.version + 1,
          closed: false,
          updated_at: new Date().toISOString(),
        })
        .eq('code', row.code)
        .eq('version', row.version)
        .select()
        .maybeSingle<RoomRow>();
      if (updated?.state) return normalizeRoom({ ...updated.state, code: row.code });
    }
    return null;
  } catch {
    return null;
  }
}

export async function createRoom(seat: Seat, seed: number): Promise<RoomData> {
  void seed;
  // ① 먼저 오래된 방을 되살린다 — 코드 고갈·테이블 증가를 막고, 최근 방은 cutoff로 보호된다
  const revived = await reclaimStaleRoom(seat);
  if (revived) return revived;

  // ② 빈 코드로 새로 만든다 — 이미 쓰는 코드(23505)일 때만 다시 뽑는다
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode();
    const state = emptyRoom(code, seat);
    const { data, error } = await supabase
      .from('diplomacy_rooms')
      .insert({ code, status: 'lobby', state, version: 1, closed: false, updated_at: new Date().toISOString() })
      .select()
      .maybeSingle<RoomRow>();
    if (!error && data) return normalizeRoom(data.state);
    if (!isDuplicateCodeError(error)) throw error ?? new Error('방을 만들지 못했어요.');
  }
  // ③ 8번 모두 겹쳤다면 한 번 더 정리를 시도하고, 그래도 안 되면 안내한다
  const retried = await reclaimStaleRoom(seat);
  if (retried) return retried;
  throw new Error('방을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
}

export async function joinRoom(code: string, seat: Seat): Promise<RoomData> {
  const room = await updateRoom(code, (r) => {
    if (r.status !== 'lobby') throw new Error('이미 시작된 방이에요.');
    if (r.seats.some((s) => s.id === seat.id)) return r;
    if (r.seats.length >= 4) throw new Error('방이 가득 찼어요(최대 4명).');
    if (r.seats.some((s) => s.country === seat.country)) throw new Error('이미 선택된 나라예요.');
    r.seats = [...r.seats, seat];
    return r;
  });
  return room;
}

/** 낙관적 잠금으로 방 상태를 갱신한다. */
export async function updateRoom(code: string, mutator: (room: RoomData) => RoomData): Promise<RoomData> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data: row, error } = await supabase
      .from('diplomacy_rooms')
      .select('*')
      .eq('code', code)
      .maybeSingle<RoomRow>();
    if (error) throw error;
    if (!row) throw new Error('방을 찾을 수 없어요. 코드를 확인해 주세요.');

    const draft: RoomData = JSON.parse(JSON.stringify(row.state));
    // v8.5 — 구버전 방이 한 번이라도 갱신되면 그때부터 고유 ID를 가진다(이후 코드 재사용과 구분된다)
    if (!draft.instanceId) draft.instanceId = newInstanceId();
    const next = mutator(draft);
    const { data: updated, error: updateError } = await supabase
      .from('diplomacy_rooms')
      // updated_at을 함께 쓴다 — v8.4 정리 로직이 '살아 있는 방'을 구분하는 근거
      .update({ state: next, status: next.status, version: row.version + 1, updated_at: new Date().toISOString() })
      .eq('code', code)
      .eq('version', row.version)
      .select()
      .maybeSingle<RoomRow>();
    if (updateError) {
      lastError = updateError;
      if (!/violat|conflict|row-level|duplicate/i.test(updateError.message)) throw updateError;
    } else if (updated) {
      return normalizeRoom(updated.state);
    }
    await new Promise((r) => setTimeout(r, 120 + attempt * 90));
  }
  throw lastError instanceof Error ? lastError : new Error('방 상태를 저장하지 못했어요.');
}

export function subscribeRoom(code: string, onChange: (room: RoomData) => void): RealtimeChannel {
  return supabase
    .channel(`diplomacy-room-${code}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'diplomacy_rooms', filter: `code=eq.${code}` },
      (payload) => {
        const row = payload.new as RoomRow;
        if (row?.state) onChange(normalizeRoom(row.state));
      },
    )
    .subscribe();
}

/* v8.2 — closeRoom은 없었다: 한 사람이 나가도 방을 닫지 않는다(다른 참가자가 결과를 계속 본다). */

export async function leaveRoom(code: string, seatId: string): Promise<void> {
  try {
    await updateRoom(code, (room) => {
      if (room.status !== 'lobby') return room;
      room.seats = room.seats.filter((s) => s.id !== seatId);
      if (room.hostId === seatId && room.seats.length) room.hostId = room.seats[0].id;
      return room;
    });
  } catch {
    /* 나가기는 조용히 넘어간다 */
  }
}
