-- 세계 외교 대전 (WORLD DIPLOMACY) — 온라인 방 테이블
create table if not exists public.diplomacy_rooms (
  code text primary key,
  status text not null default 'lobby',
  state jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.diplomacy_rooms enable row level security;

drop policy if exists "diplomacy_rooms_select" on public.diplomacy_rooms;
create policy "diplomacy_rooms_select" on public.diplomacy_rooms
  for select to anon, authenticated using (true);

drop policy if exists "diplomacy_rooms_insert" on public.diplomacy_rooms;
create policy "diplomacy_rooms_insert" on public.diplomacy_rooms
  for insert to anon, authenticated with check (true);

drop policy if exists "diplomacy_rooms_update" on public.diplomacy_rooms;
create policy "diplomacy_rooms_update" on public.diplomacy_rooms
  for update to anon, authenticated using (true) with check (true);

alter table public.diplomacy_rooms replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'diplomacy_rooms'
  ) then
    alter publication supabase_realtime add table public.diplomacy_rooms;
  end if;
end $$;
