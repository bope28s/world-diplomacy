import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import type { CountryId, GameState } from '../types';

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
}

interface RoomRow {
  code: string;
  status: RoomData['status'];
  state: RoomData;
  version: number;
  closed: boolean;
}

function randomCode(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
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

export async function fetchRoom(code: string): Promise<RoomData | null> {
  const { data, error } = await supabase
    .from('diplomacy_rooms')
    .select('*')
    .eq('code', code)
    .maybeSingle<RoomRow>();
  if (error) throw error;
  if (!data || data.closed) return null;
  return data.state;
}

export async function createRoom(seat: Seat, seed: number): Promise<RoomData> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode();
    const state: RoomData = {
      code,
      status: 'lobby',
      hostId: seat.id,
      seats: [seat],
      game: null,
      createdAt: Date.now(),
    };
    const { data, error } = await supabase
      .from('diplomacy_rooms')
      .upsert({ code, status: 'lobby', state, version: 1, closed: false })
      .select()
      .maybeSingle<RoomRow>();
    if (!error && data) return data.state;
    if (error && !/duplicate|violat|23505/i.test(error.message)) throw error;
    void seed;
  }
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
    const next = mutator(draft);
    const { data: updated, error: updateError } = await supabase
      .from('diplomacy_rooms')
      .update({ state: next, status: next.status, version: row.version + 1 })
      .eq('code', code)
      .eq('version', row.version)
      .select()
      .maybeSingle<RoomRow>();
    if (updateError) {
      lastError = updateError;
      if (!/violat|conflict|row-level|duplicate/i.test(updateError.message)) throw updateError;
    } else if (updated) {
      return updated.state;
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
        if (row?.state) onChange(row.state);
      },
    )
    .subscribe();
}

export async function closeRoom(code: string): Promise<void> {
  await supabase.from('diplomacy_rooms').update({ closed: true }).eq('code', code);
}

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
