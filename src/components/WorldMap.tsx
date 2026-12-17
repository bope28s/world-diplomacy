import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import RichText from './RichText';
import { COUNTRY_PATHS, projectLonLat } from '../data/worldGeo';
import { bidOpen, isAllied, relationOf, upkeepGap } from '../engine/game';
import { buildingAsset } from '../lib/buildings';

export { BUILDING_H, buildingStage, buildingAsset } from '../lib/buildings';

export const MAP_BG_W = 1600;
export const MAP_BG_H = 667;
export const MAP_VB_H = 417;
const MAP_W = 1000;
const MAP_H = 417;
const FIT = { sx: 0.98, sy: 0.98, ox: -50, oy: 20 };
const K = MAP_VB_H / 389;

/** v10.0 — 지도 위 건물 확대(기존 25~38px → 40~62px). 값은 CSS `--bh`로도 넘긴다 */
export const MAP_BUILDING_H = [46, 52, 58, 64, 70];

export function projectOnMap(lon: number, lat: number): [number, number] {
  const [x, y] = projectLonLat(lon, lat);
  return [x * FIT.sx + FIT.ox, (y * FIT.sy + FIT.oy) * K];
}

export interface WorldMapProps {
  state: GameState;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** 빈 바다를 눌렀을 때 선택 해제 */
  onDeselect?: () => void;
  detailed?: boolean;
  className?: string;
  /** v10.0 — 참전 4개국 좌표에 맞춰 동적 확대(기본 켬). 홈 배경 지도는 false로 전체 세계 */
  zoom?: boolean;
  /** v10.0 — 선택한 나라 옆에 뜨는 플로팅 미니 액션 팝업 */
  popup?: ReactNode;
  /** v10.0 — 지도 위에 겹쳐 그리는 상태 칩·속보·참모·팁 (지도 경계에 맞춰 잘린다) */
  overlay?: ReactNode;
  tradeFx?: { key: number; a: string; b: string } | null;
  betrayFx?: { key: number; a: string; b: string } | null;
  /** v6.5 행동 연출 — 국가 id별 강조 종류(dev·trade·aid·alliance·betray·market·star·res·leader) */
  pulse?: Record<string, string>;
  /** 방금 맺은 동맹 — 연결선이 그어지는 연출 */
  allyFx?: { key: number; a?: string; b?: string } | null;
  /**
   * v9.1 지도 연출 — 엔진 상태에서 실제로 일어난 일만 0.6~1.2초 비차단으로 그린다.
   *   aid      원조국 → 수혜국으로 보급 아이콘 이동(a·b)
   *   contract 특별 계약 수주 — 황금 트로피 반짝임(a)
   *   crown    선두 탈환 — 새 1위로 관이 내려앉는다(a)
   *   upkeep   유지비 부족 — 짧은 붉은 위기 테두리(a)
   *   dev      발전 — 건물 주변 상승하는 성장 링(a)
   */
  fx?: MapFx[];
}

export type MapFxKind = 'aid' | 'contract' | 'crown' | 'upkeep' | 'dev';
export interface MapFx {
  key: number;
  kind: MapFxKind;
  a?: string;
  b?: string;
}

interface Marker {
  player: Player;
  x: number;
  y: number;
  color: string;
  flag: string;
}

function curve(a: [number, number], b: [number, number], bend: number, shift = 0): string {
  const [x1, y1] = a;
  const [x2, y2] = b;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = bend * Math.min(110, len * 0.35) + shift;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${(mx + nx * off).toFixed(1)} ${(my + ny * off).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** 곡선의 중간점(2차 베지어 t=0.5) — 선 이름표를 얹는다 */

/** 곡선 위의 점(t=0..1) — 이름표를 겹치지 않는 자리에 놓기 위해 */
function curvePoint(a: [number, number], b: [number, number], bend: number, t: number): [number, number] {
  const [x1, y1] = a;
  const [x2, y2] = b;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = bend * Math.min(110, len * 0.35);
  const cx = mx + nx * off;
  const cy = my + ny * off;
  const u = 1 - t;
  return [u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2];
}

interface View {
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  s: number;
  hStage: number;
}

/** 픽셀 여백 — 건물(위)·이름 카드(아래)·양옆 카드가 경계와 하단 정보 띠에 가리지 않게 */
const PAD = { x: 56, top: 100, bottom: 112 };

/**
 * v10.0 — 동적 확대 계산.
 * 참전 4개국의 좌표 바운딩 박스가 화면에 최대한 크게 차도록 배율 s(px/지도단위)를 정하고,
 * 건물·카드가 들어갈 픽셀 여백을 붙여 화면 비율에 맞는 viewBox와 지도 높이를 돌려준다.
 * 4개국이 흩어져 있으면 지도 높이를 줄여 바다·극지 여백 없이 꽉 채운다.
 */
function computeView(raw: Marker[], w: number, availH: number, zoom: boolean): { view: View; placed: { id: string; x: number; y: number }[] } {
  if (!zoom || !w || !availH || raw.length === 0) {
    const s = Math.min(w / MAP_W, availH / MAP_H) || 1;
    const vw = w / s;
    const vh = availH / s;
    return {
      view: { vx: (MAP_W - vw) / 2, vy: (MAP_H - vh) / 2, vw, vh, s, hStage: availH },
      placed: raw.map((m) => ({ id: m.player.id, x: m.x, y: m.y })),
    };
  }
  const bboxOf = (pts: { x: number; y: number }[]) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    return { minX, maxX, minY, maxY, bw: Math.max(1, maxX - minX), bh: Math.max(1, maxY - minY) };
  };
  const padTop = w >= 900 ? 122 : PAD.top;
  const padBottom = w >= 900 ? 180 : PAD.bottom;
  const rawBb = bboxOf(raw);
  // 1차 배율 — 겹침 최소 간격을 픽셀 기준으로 정하기 위한 어림값
  const s0 = Math.max(
    0.15,
    Math.min((w - PAD.x * 2) / rawBb.bw, (availH - padTop - padBottom) / rawBb.bh, w / 300),
  );
  const minSep = Math.min(300, Math.max(74, 112 / s0));
  // 2차 — 국가 앵커가 서로 겹치지 않게 밀어 낸다(지도 안으로 제한)
  const pts = raw.map((m) => ({ id: m.player.id, x: m.x, y: m.y }));
  for (let iter = 0; iter < 14; iter += 1) {
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        const a = pts[i];
        const b = pts[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d < minSep) {
          const push = (minSep - d) / 2 + 0.5;
          const ux = dx / d;
          const uy = dy / d;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
    for (const p of pts) {
      p.x = Math.max(24, Math.min(MAP_W - 24, p.x));
      p.y = Math.max(14, Math.min(MAP_H - 14, p.y));
    }
  }
  const bb = bboxOf(pts);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  // 최대 확대 — viewBox 폭이 300 지도단위보다 좁아지지 않게(래스터 해상도·과대 확대 방지)
  const sMax = w / 300;
  let s = Math.min((w - PAD.x * 2) / bb.bw, Math.max(120, availH - padTop - padBottom) / bb.bh, sMax);
  s = Math.max(0.2, s);
  const contentH = bb.bh * s + padTop + padBottom;
  // 위아래로 약간의 지도 문맥(최대 약 48px 안팎)만 남기고 바다는 잘라 낸다
  const contextMax = MAP_H * s + 210;
  // v10.1 — 남는 높이를 채워 지도가 위아래 빈 공간 없이 꽉 차게(도크 2줄로 높이가 줄어도 지도가 주인공)
  const want = Math.max(contentH, Math.min(contextMax, Math.max(availH, contentH * 1.25 + 40)));
  const hStage = Math.max(170, Math.min(availH, want));
  const vw = w / s;
  const vh = hStage / s;
  let vx = cx - vw / 2;
  // v10.1 — 상단 여백을 정확히 padTop으로 고정해 하단은 오버레이 띠(참모·팁·속보) 위에 노드 카드가 머물게 한다
  let vy = contentH <= availH + 1 ? bb.minY - padTop / s : cy - vh / 2;
  if (vw <= MAP_W) vx = Math.max(0, Math.min(MAP_W - vw, vx));
  if (vh <= MAP_H) vy = Math.max(0, Math.min(MAP_H - vh, vy));
  // 가로도 지도 밖으로 못 나가게(세로는 바다 색과 이어지므로 바운딩을 부드럽게)
  if (vw >= MAP_W) vx = cx - vw / 2;
  return { view: { vx, vy, vw, vh, s, hStage }, placed: pts };
}

function Building({ stage, countryId }: { stage: number; countryId: Player['country'] }) {
  const lv = Math.min(5, Math.max(1, stage));
  return (
    <img
      className={`building-img ${lv >= 5 ? 'is-max' : ''}`}
      src={buildingAsset(countryId, lv)}
      height={MAP_BUILDING_H[lv - 1]}
      style={{ ['--bh' as string]: MAP_BUILDING_H[lv - 1] }}
      alt=""
      draggable={false}
      aria-hidden
    />
  );
}

export default function WorldMap({
  state,
  selectedId,
  onSelect,
  onDeselect,
  detailed = false,
  className,
  zoom = true,
  popup,
  overlay,
  tradeFx,
  betrayFx,
  pulse,
  allyFx,
  fx,
}: WorldMapProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [popPos, setPopPos] = useState<{ left: number; top: number } | null>(null);
  /** v10.1 — 지도 위·아래 오버레이(턴 칩·참모·팁·속보) 띠가 차지하는 픽셀 높이 */
  const [ovBand, setOvBand] = useState({ top: 0, bottom: 0 });

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((prev) => (Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1 ? prev : { w: r.width, h: r.height }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const markers = useMemo<Marker[]>(
    () =>
      state.players.map((p) => {
        const def = country(p.country);
        const [x, y] = projectOnMap(def.lon, def.lat);
        return { player: p, x, y, color: def.color, flag: def.flag };
      }),
    [state.players],
  );

  const { view, placed } = useMemo(() => computeView(markers, size.w, size.h, zoom), [markers, size.w, size.h, zoom]);
  const { vx, vy, vw, vh, hStage } = view;

  // v10.1 — 황금 항로 배지가 참모·팁·속보 띠를 가리지 않도록 실제 오버레이 띠 높이를 잰다
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const topEl = stage.querySelector('.v10-map-top') as HTMLElement | null;
    const botEl = stage.querySelector('.v10-map-bottom') as HTMLElement | null;
    const sr = stage.getBoundingClientRect();
    const top = topEl ? Math.max(0, topEl.getBoundingClientRect().bottom - sr.top + 5) : 0;
    const bottom = botEl ? Math.max(0, sr.bottom - botEl.getBoundingClientRect().top + 5) : 0;
    setOvBand((prev) => (Math.abs(prev.top - top) < 1 && Math.abs(prev.bottom - bottom) < 1 ? prev : { top, bottom }));
  }, [overlay, size.w, size.h, hStage]);
  const u = size.w ? vw / size.w : 1; // 1px에 해당하는 지도 단위(선 굵기 보정)
  const pctX = (x: number) => `${((x - vx) / vw) * 100}%`;
  const pctY = (y: number) => `${((y - vy) / vh) * 100}%`;
  const at = (id?: string | null) => (id ? placed.find((m) => m.id === id) : undefined);

  const alliancePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        if (isAllied(state, markers[i].player.id, markers[j].player.id)) out.push({ key: `al-${markers[i].player.id}-${markers[j].player.id}`, a: markers[i], b: markers[j] });
      }
    }
    return out;
  }, [markers, state]);

  /**
   * v11.0 — 단골 교역 항로: 두 나라 사이 누적 실질 교역이 3회 이상이면 상시 항로로 유지한다.
   * 배신이 일어나면 엔진이 그 두 나라의 tradeCounts를 지우므로 항로도 즉시 사라진다(다시 쌓아야 복구).
   */
  const STANDING_TRADE_MIN = 3;
  const standingPairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i].player;
        const b = markers[j].player;
        const n = Math.min(a.tradeCounts?.[b.id] ?? 0, b.tradeCounts?.[a.id] ?? 0);
        if (n >= STANDING_TRADE_MIN) out.push({ key: `st-${a.id}-${b.id}`, a: markers[i], b: markers[j] });
      }
    }
    return out;
  }, [markers]);

  /** 동맹 지속 라운드 — 3라운드 이상이면 은빛 → 금빛 */
  const allyRounds = (a: Player, b: Player) => {
    const since = Math.max(a.allySince?.[b.id] ?? state.round, b.allySince?.[a.id] ?? state.round);
    return Math.max(1, state.round - since + 1);
  };

  const tradePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        if ((a.player.tradedThisRound ?? []).includes(b.player.id) || (b.player.tradedThisRound ?? []).includes(a.player.id)) {
          out.push({ key: `tr-${a.player.id}-${b.player.id}`, a, b });
        }
      }
    }
    return out;
  }, [markers]);

  const hostilePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker; betray: boolean }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        if (isAllied(state, a.player.id, b.player.id)) continue;
        const rel = relationOf(state, a.player.id, b.player.id);
        if (rel.noAllyUntil >= state.round || rel.score <= -2) {
          out.push({ key: `ho-${a.player.id}-${b.player.id}`, a, b, betray: rel.noAllyUntil >= state.round });
        }
      }
    }
    return out;
  }, [markers, state]);

  const golden = useMemo(() => {
    const g = state.goldenRoute;
    if (!g || !g[0] || !g[1]) return null;
    const a = markers.find((m) => m.player.id === g[0]);
    const b = markers.find((m) => m.player.id === g[1]);
    if (!a || !b) return null;
    return { a, b };
  }, [markers, state.goldenRoute]);

  const bidding = bidOpen(state);

  /**
   * v11.0 — 세계 정세별 바다 색온도.
   * 호황·혁명(따뜻하고 맑음) / 불황·유가충격·보호무역(차갑고 어두움) / 그 외 기본.
   */
  const sea =
    state.event?.tone === 'good'
      ? { c0: '#8ad9cf', c1: '#63c4b6', c2: '#45a99c' }
      : state.event?.tone === 'bad'
        ? { c0: '#5c8fa9', c1: '#457a99', c2: '#335d7d' }
        : { c0: '#75bed6', c1: '#5bafcb', c2: '#48a2bf' };

  // 플로팅 팝업 — 선택한 나라(앵커) 옆에 붙이고 화면 경계 안쪽으로 밀어 넣는다
  useLayoutEffect(() => {
    const box = stageRef.current ?? boxRef.current;
    const pp = popRef.current;
    if (!selectedId || !box || !pp || !popup) {
      setPopPos(null);
      return;
    }
    const m = at(selectedId);
    if (!m) {
      setPopPos(null);
      return;
    }
    const r = box.getBoundingClientRect();
    const pr = pp.getBoundingClientRect();
    const ax = ((m.x - vx) / vw) * r.width;
    const ay = ((m.y - vy) / vh) * r.height;
    let left = ax - pr.width / 2;
    left = Math.max(6, Math.min(r.width - pr.width - 6, left));
    // v10.1 — 커진 팝업: 이름 카드 아래 우선, 자리가 없으면 건물 위로 올려 지도 경계를 넘지 않게 보정
    const selP = state.players.find((p) => p.id === selectedId);
    const lv = Math.min(5, Math.max(1, selP?.dev ?? 1));
    const bh = MAP_BUILDING_H[lv - 1] * (r.width >= 900 ? 1.25 : 1);
    const belowTop = ay + 48;
    const aboveTop = ay - 12 - bh - pr.height;
    let top = belowTop + pr.height > r.height - 6 ? aboveTop : belowTop;
    top = Math.max(6, Math.min(r.height - pr.height - 6, top));
    setPopPos({ left, top });
    // selectedId·popup·크기·뷰가 바뀔 때만 다시 잰다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, popup, size.w, size.h, view.vx, view.vy, view.vw, view.vh]);

  const rankIdx = (id: string) => {
    const sorted = [...state.players].sort((a, b) => b.stars - a.stars || a.id.localeCompare(b.id));
    return sorted.findIndex((p) => p.id === id) + 1;
  };
  const meP = state.players.find((p) => p.id === state.myId);
  const meShort = meP ? country(meP.country).short : '';

  const nodeSub = (p: Player): string => {
    const lv = `Lv.${p.dev}`;
    if (p.id === state.myId) return `${lv} · ${rankIdx(p.id)}위`;
    if (isAllied(state, state.myId, p.id)) return `${lv} · ${meShort} 동맹`;
    const rel = relationOf(state, state.myId, p.id);
    if (rel.noAllyUntil >= state.round) return `${lv} · 배신 R${rel.noAllyUntil + 1}`;
    if (p.id === state.activeId) return `${lv} · 차례`;
    return `${lv} · ${rankIdx(p.id)}위`;
  };

  const lineLabels: { key: string; x: number; y: number; cls: string; text: string }[] = [];
  const placedPx: [number, number][] = [];
  const pxPerMap = size.w ? size.w / vw : 1;
  // 화면 픽셀 기준 최소 간격 — 선 이름표가 서로·나라 노드에 겹치지 않게 곡선 위 자리를 골라 옮긴다
  const tooClose = (p: [number, number], minPx: number, others: [number, number][]) =>
    others.some((q) => Math.hypot((p[0] - q[0]) * pxPerMap, (p[1] - q[1]) * pxPerMap) < minPx);
  const nodePts: [number, number][] = placed.map((m) => [m.x, m.y]);
  const TRIES = [0.5, 0.4, 0.6, 0.32, 0.68, 0.24, 0.76, 0.16, 0.84];
  const pickOnCurve = (
    a: Marker,
    b: Marker,
    bend: number,
    minPillPx: number,
    avoidPx: number,
    fallback = false,
  ): [number, number] | null => {
    for (const t of TRIES) {
      const p = curvePoint([a.x, a.y], [b.x, b.y], bend, t);
      if (!tooClose(p, minPillPx, placedPx) && !tooClose(p, avoidPx, nodePts)) {
        placedPx.push(p);
        return p;
      }
    }
    if (fallback) {
      const p = curvePoint([a.x, a.y], [b.x, b.y], bend, 0.5);
      placedPx.push(p);
      return p;
    }
    return null;
  };
  // 황금 항로 핀은 가장 중요한 이름표 — 곡선 위 자리를 골라 잡되, 나라 이름 카드·건물과 겹치면 선 옆으로 띄운다
  const goldenMid = (() => {
    if (!golden) return null;
    const stageW = size.w;
    const stageH = zoom ? hStage : size.h;
    if (!stageW || !stageH) return null;
    const dx = golden.b.x - golden.a.x;
    const dy = golden.b.y - golden.a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // v10.1 — 노드 이름 카드와 그 위 건물 영역까지 피해 배지가 인접 국가를 가리지 않게
    const bScale = stageW >= 900 ? 1.25 : 1;
    const keepOut: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const m of placed) {
      const pl = markers.find((x) => x.player.id === m.id)?.player;
      const lv = Math.min(5, Math.max(1, pl?.dev ?? 1));
      const bh = MAP_BUILDING_H[lv - 1] * bScale;
      const ax = ((m.x - vx) / vw) * stageW;
      const ay = ((m.y - vy) / vh) * stageH;
      const halfB = bh * 0.62 + 6 + (pl?.branchChoice ? 22 : 0);
      keepOut.push({ x1: ax - halfB, y1: ay - 9 - bh - 4, x2: ax + halfB, y2: ay + 2 });
      keepOut.push({ x1: ax - 54, y1: ay + 2, x2: ax + 54, y2: ay + 48 });
    }
    const halfPillW = stageW >= 900 ? 86 : 74;
    const halfPillH = 15;
    // v10.1 — 위·아래 오버레이 띠(턴 칩 / 참모·팁·속보)도 피한다
    if (ovBand.top > 0) keepOut.push({ x1: -9999, y1: -9999, x2: 9999, y2: ovBand.top });
    if (ovBand.bottom > 0) keepOut.push({ x1: -9999, y1: stageH - ovBand.bottom, x2: 9999, y2: 9999 });
    const inStage = (cx: number, cy: number) =>
      cx >= halfPillW + 4 && cx <= stageW - halfPillW - 4 && cy >= halfPillH + 4 && cy <= stageH - halfPillH - 4;
    const clearOfNodes = (cx: number, cy: number) =>
      keepOut.every(
        (r) => cx + halfPillW <= r.x1 || cx - halfPillW >= r.x2 || cy + halfPillH <= r.y1 || cy - halfPillH >= r.y2,
      );
    const overlapArea = (cx: number, cy: number) =>
      keepOut.reduce((s2, r) => {
        const ow = Math.min(cx + halfPillW, r.x2) - Math.max(cx - halfPillW, r.x1);
        const oh = Math.min(cy + halfPillH, r.y2) - Math.max(cy - halfPillH, r.y1);
        return s2 + (ow > 0 && oh > 0 ? ow * oh : 0);
      }, 0);
    let best: { p: [number, number]; cost: number } | null = null;
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
      const base = curvePoint([golden.a.x, golden.a.y], [golden.b.x, golden.b.y], -0.3, t);
      for (const offPx of [0, 40, -40, 64, -64, 88, -88, 112, -112, 138, -138, 166, -166, 194, -194]) {
        const off = offPx / pxPerMap;
        const p: [number, number] = [base[0] + nx * off, base[1] + ny * off];
        const cx = ((p[0] - vx) / vw) * stageW;
        const cy = ((p[1] - vy) / vh) * stageH;
        if (!inStage(cx, cy)) continue;
        if (clearOfNodes(cx, cy)) {
          placedPx.push(p);
          return p;
        }
        const cost = overlapArea(cx, cy);
        if (!best || cost < best.cost) best = { p, cost };
      }
    }
    if (best && best.cost < overlapArea(((golden.a.x + golden.b.x) / 2 - vx) / vw * stageW, ((golden.a.y + golden.b.y) / 2 - vy) / vh * stageH)) {
      placedPx.push(best.p);
      return best.p;
    }
    const fb = curvePoint([golden.a.x, golden.a.y], [golden.b.x, golden.b.y], -0.3, 0.5);
    placedPx.push(fb);
    return fb;
  })();
  /**
   * v11.0 — 동맹 결속 배지 자리 고르기.
   * 곡선 위 자리가 나라 카드에 가리면 선에서 수직으로 띄워 본다(모바일 360px에서도 겹치지 않게).
   * 그래도 없으면 선 가운데에 얹는다 — 배지는 동맹을 알아보는 표식이라 생략하지 않는다.
   */
  const pickBadge = (a: Marker, b: Marker, bend: number): [number, number] => {
    const stageW = size.w;
    const stageH = zoom ? hStage : size.h;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // 나라 카드·건물 영역은 화면 픽셀로 계산해 배지가 그 위에 얹히지 않게 한다
    const boxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const bScale = stageW >= 900 ? 1.25 : 1;
    for (const m of placed) {
      const pl = markers.find((x) => x.player.id === m.id)?.player;
      const lv = Math.min(5, Math.max(1, pl?.dev ?? 1));
      const bh = MAP_BUILDING_H[lv - 1] * bScale;
      const ax = ((m.x - vx) / vw) * stageW;
      const ay = ((m.y - vy) / vh) * stageH;
      const halfB = bh * 0.62 + 6;
      boxes.push({ x1: ax - halfB, y1: ay - 9 - bh - 4, x2: ax + halfB, y2: ay + 2 });
      boxes.push({ x1: ax - 64, y1: ay, x2: ax + 64, y2: ay + 56 });
    }
    if (ovBand.top > 0) boxes.push({ x1: -9999, y1: -9999, x2: 9999, y2: ovBand.top });
    if (ovBand.bottom > 0) boxes.push({ x1: -9999, y1: stageH - ovBand.bottom, x2: 9999, y2: 9999 });
    const halfW = 16;
    const halfH = 16;
    const clearOf = (cx: number, cy: number) =>
      cx >= halfW + 2 &&
      cx <= stageW - halfW - 2 &&
      cy >= halfH + 2 &&
      cy <= stageH - halfH - 2 &&
      boxes.every((r) => cx + halfW <= r.x1 || cx - halfW >= r.x2 || cy + halfH <= r.y1 || cy - halfH >= r.y2);
    if (stageW && stageH) {
      for (const t of TRIES) {
        const base = curvePoint([a.x, a.y], [b.x, b.y], bend, t);
        for (const offPx of [0, 20, -20, 38, -38, 56, -56, 76, -76]) {
          const off = offPx / pxPerMap;
          const p: [number, number] = [base[0] + nx * off, base[1] + ny * off];
          const cx = ((p[0] - vx) / vw) * stageW;
          const cy = ((p[1] - vy) / vh) * stageH;
          if (clearOf(cx, cy)) {
            placedPx.push(p);
            return p;
          }
        }
      }
    }
    const fb = curvePoint([a.x, a.y], [b.x, b.y], bend, 0.5);
    placedPx.push(fb);
    return fb;
  };
  for (const pair of alliancePairs) {
    const p = pickBadge(pair.a, pair.b, 0.14);
    // v11.0 — 동맹 결속 배지: 3라운드 이상 지속하면 은빛 → 금빛
    const long = allyRounds(pair.a.player, pair.b.player) >= 3;
    lineLabels.push({
      key: `lb-${pair.key}`,
      x: p[0],
      y: p[1],
      cls: `is-alliance is-badge ${long ? 'is-gold' : 'is-silver'}`,
      text: '🤝',
    });
  }
  for (const pair of tradePairs) {
    const p = pickOnCurve(pair.a, pair.b, -0.13, 72, 60);
    if (p) lineLabels.push({ key: `lb-${pair.key}`, x: p[0], y: p[1], cls: 'is-trade', text: '교역' });
  }
  for (const pair of hostilePairs) {
    if (!pair.betray) continue;
    const p = pickOnCurve(pair.a, pair.b, 0.22, 72, 60);
    if (p) lineLabels.push({ key: `lb-${pair.key}`, x: p[0], y: p[1], cls: 'is-hostile', text: '배신' });
  }

  return (
    <div ref={boxRef} className={`worldmap ${zoom ? 'is-zoom' : 'is-full'} ${detailed ? 'is-detailed' : ''} ${className ?? ''}`}>
      <div
        ref={stageRef}
        className="worldmap-stage"
        style={{
          ...(zoom && size.w ? { height: `${Math.round(hStage)}px` } : {}),
          ['--sea0' as string]: sea.c0,
          ['--sea1' as string]: sea.c1,
          ['--sea2' as string]: sea.c2,
        }}
        onClick={() => onDeselect?.()}
        role="presentation"
      >
        <svg viewBox={`${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`} className="worldmap-svg" role="img" aria-label="세계지도" preserveAspectRatio="none">
          <defs>
            <linearGradient id="wd-ocean" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={MAP_VB_H}>
              <stop offset="0" className="sea-stop-0" style={{ stopColor: sea.c0 }} />
              <stop offset="0.55" className="sea-stop-1" style={{ stopColor: sea.c1 }} />
              <stop offset="1" className="sea-stop-2" style={{ stopColor: sea.c2 }} />
            </linearGradient>
            {/* v11.0 — 배신 금지 기간의 영토 빗금 패턴 */}
            <pattern id="wd-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="7" stroke="#ff5a4d" strokeWidth="2.2" strokeOpacity="0.5" />
            </pattern>
            <filter id="wd-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="1.4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <rect x={vx - 50} y={vy - 50} width={vw + 100} height={vh + 100} fill="url(#wd-ocean)" />
          {/* 배경 지도(래스터)는 지도 좌표(0..1000 × 0..417) 그대로 — viewBox 확대에 맞춰 함께 잘린다 */}
          <image href="/images/world-map.webp" x="0" y="0" width="1000" height="417" preserveAspectRatio="none" />
          <g transform={`translate(${FIT.ox} ${FIT.oy * K}) scale(${FIT.sx} ${FIT.sy * K})`}>
            {state.players.map((p) => {
              const d = COUNTRY_PATHS[p.country];
              if (!d) return null;
              const def = country(p.country);
              return (
                <path
                  key={p.id}
                  d={d}
                  fill={def.color}
                  fillOpacity={selectedId === p.id ? 0.55 : 0.34}
                  stroke={def.color}
                  strokeWidth={selectedId === p.id ? 2.4 : 1.3}
                  strokeOpacity={0.8}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </g>

          {/* v11.0 — 배신 금지 기간: 해당 영토에 은은한 붉은 사선(빗금) */}
          <g transform={`translate(${FIT.ox} ${FIT.oy * K}) scale(${FIT.sx} ${FIT.sy * K})`} className="hatch-layer" aria-hidden>
            {state.players.map((p) => {
              const d = COUNTRY_PATHS[p.country];
              if (!d) return null;
              if (p.noAllyUntil < state.round) return null;
              return <path key={`h-${p.id}`} d={d} fill="url(#wd-hatch)" stroke="none" className="territory-hatch" />;
            })}
          </g>

          {/* 황금 항로 — 금빛 점선(가장 먼저 그려 다른 선 아래에 깔리게) */}
          {golden && at(golden.a.player.id) && at(golden.b.player.id) && (
            <g className="route-golden-wrap">
              <path
                d={curve([golden.a.x, golden.a.y], [golden.b.x, golden.b.y], -0.3)}
                className="route route-golden"
                style={{ strokeWidth: 3.4 * u, strokeDasharray: `${7.5 * u} ${5.5 * u}` }}
              />
            </g>
          )}

          {hostilePairs.map((pair) => (
            <path
              key={pair.key}
              d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], 0.22)}
              className={`route ${pair.betray ? 'route-betray' : 'route-hostile'}`}
              style={{ strokeWidth: 2.6 * u, strokeDasharray: `${4.5 * u} ${4.5 * u}` }}
            />
          ))}

          {tradePairs.map((pair) => (
            <path
              key={pair.key}
              d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], -0.13)}
              className="route route-trade"
              style={{ strokeWidth: 2.8 * u, strokeDasharray: `${6 * u} ${5 * u}` }}
            />
          ))}

          {/* v11.0 — 단골 교역 항로(누적 3회 이상): 상시 항로 + 오가는 상선 애니메이션 */}
          {standingPairs.map((pair) => {
            if (!at(pair.a.player.id) || !at(pair.b.player.id)) return null;
            const d = curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], -0.09);
            return (
              <g key={pair.key} className="standing-route">
                <path d={d} className="route route-standing" style={{ strokeWidth: 2.2 * u, strokeDasharray: `${2 * u} ${6 * u}` }} />
                <text className="ship is-standing" textAnchor="middle" dy="4" style={{ fontSize: `${13 * u}px` }}>
                  🚢
                  <animateMotion dur="7s" repeatCount="indefinite" path={d} />
                </text>
                <circle r={2.4 * u} className="standing-dot">
                  <animateMotion dur="7s" begin="3.5s" repeatCount="indefinite" path={d} />
                </circle>
              </g>
            );
          })}

          {alliancePairs.map((pair) => {
            const fresh =
              !!allyFx &&
              ((allyFx.a === pair.a.player.id && allyFx.b === pair.b.player.id) ||
                (allyFx.a === pair.b.player.id && allyFx.b === pair.a.player.id));
            return (
              <g key={pair.key}>
                <path
                  d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], 0.14)}
                  pathLength={1}
                  className={`route route-alliance ${fresh ? 'is-new' : ''}`}
                  style={{ strokeWidth: 3.6 * u }}
                />
                {fresh && (
                  <text x={(pair.a.x + pair.b.x) / 2} y={(pair.a.y + pair.b.y) / 2 - 8} textAnchor="middle" className="ally-pop" style={{ fontSize: `${15 * u}px` }}>
                    🤝
                  </text>
                )}
              </g>
            );
          })}

          {tradeFx &&
            (() => {
              const a = at(tradeFx.a);
              const b = at(tradeFx.b);
              if (!a || !b) return null;
              return (
                <g key={tradeFx.key}>
                  <text className="ship" textAnchor="middle" dy="4" style={{ fontSize: `${15 * u}px` }}>
                    🚢
                    <animateMotion dur="0.85s" fill="freeze" path={curve([a.x, a.y], [b.x, b.y], -0.13)} />
                  </text>
                </g>
              );
            })()}

          {betrayFx &&
            (() => {
              const a = at(betrayFx.a);
              const b = at(betrayFx.b);
              if (!a || !b) return null;
              const path = curve([a.x, a.y], [b.x, b.y], 0.22);
              const mid = curvePoint([a.x, a.y], [b.x, b.y], 0.22, 0.5);
              // v11.0 — 배신 순간: 동맹선·단골 항로가 가운데서 끊어지며 사라진다(양끝 → 가운데로 말려 들어감)
              const halfA = `M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${(a.x + mid[0]) / 2} ${(a.y + mid[1]) / 2} ${mid[0].toFixed(1)} ${mid[1].toFixed(1)}`;
              const halfB = `M${b.x.toFixed(1)} ${b.y.toFixed(1)}Q${(b.x + mid[0]) / 2} ${(b.y + mid[1]) / 2} ${mid[0].toFixed(1)} ${mid[1].toFixed(1)}`;
              return (
                <g key={betrayFx.key} className="betray-line">
                  {[halfA, halfB].map((d, i) => (
                    <path
                      key={`cut-${i}`}
                      d={d}
                      pathLength={1}
                      className="route route-betray is-cut"
                      style={{ strokeWidth: 3 * u, strokeDasharray: '1 1' }}
                    />
                  ))}
                  <circle r={5 * u} fill="#ff4d3d">
                    <animateMotion dur="0.55s" fill="freeze" path={path} />
                  </circle>
                  <text x={mid[0]} y={mid[1] - 6} textAnchor="middle" className="betray-x" style={{ fontSize: `${14 * u}px` }}>
                    ✖
                  </text>
                </g>
              );
            })()}

          {(fx ?? [])
            .filter((f) => f.kind === 'aid' && f.a && f.b)
            .map((f) => {
              const a = at(f.a);
              const b = at(f.b);
              if (!a || !b) return null;
              const path = curve([a.x, a.y], [b.x, b.y], -0.16);
              return (
                <g key={`aid-${f.key}`} className="fx-aid">
                  <path d={path} className="route route-aid" style={{ strokeWidth: 2.4 * u }} />
                  <text className="aid-gift" textAnchor="middle" dy="5" style={{ fontSize: `${15 * u}px` }}>
                    🎁
                    <animateMotion dur="0.9s" fill="freeze" path={path} />
                  </text>
                </g>
              );
            })}
        </svg>

        {/* 선 이름표(동맹·교역·배신·황금 항로) — 화면 픽셀 크기 고정 */}
        <div className="worldmap-labels" aria-hidden>
          {lineLabels.map((l) => (
            <span key={l.key} className={`line-pill ${l.cls}`} style={{ left: pctX(l.x), top: pctY(l.y) }}>
              {l.text}
            </span>
          ))}
        </div>

        {/* 나라 노드 — 건물 + 이름 카드가 한 버튼 */}
        <div className="worldmap-markers">
          {placed.map((m) => {
            const player = markers.find((x) => x.player.id === m.id)!.player;
            const branch = player.branchChoice;
            return (
              <div
                key={`b-${player.id}`}
                role="button"
                tabIndex={-1}
                aria-label={`${country(player.country).name} 건물 — 누르면 ${country(player.country).short} 행동`}
                className={`building ${pulse?.[player.id] === 'dev' || pulse?.[player.id] === 'star' ? 'is-fx-dev' : ''} ${
                  branch ? `is-branch-${branch}` : ''
                }`}
                style={{ left: pctX(m.x), top: pctY(m.y) }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(player.id);
                }}
              >
                <Building stage={player.dev} countryId={player.country} />
                {fx?.some((f) => f.kind === 'dev' && f.a === player.id) && <span className="fx-dev-ring" aria-hidden />}
                {branch && (
                  <span className={`bld-branch is-${branch}`}>
                    {branch === 'growth' ? <ResourceIcon k="money" size={13} /> : <ResourceIcon k="star" size={13} />}
                    {branch === 'growth' ? '경제' : '외교'}
                  </span>
                )}
              </div>
            );
          })}

          {placed.map((m) => {
            const player = markers.find((x) => x.player.id === m.id)!.player;
            const def = country(player.country);
            const isMe = player.id === state.myId;
            const isBid = bidding && state.contract.submitted.includes(player.id);
            const short = upkeepGap(state, player).any;
            const isTurn = player.id === state.activeId && state.phase === 'play';
            return (
              <button
                key={player.id}
                type="button"
                className={`mnode ${isMe ? 'is-me' : ''} ${selectedId === player.id ? 'is-selected' : ''} ${isTurn ? 'is-turn' : ''} ${
                  player.branchChoice ? `is-branch-${player.branchChoice}` : ''
                } ${pulse?.[player.id] ? `is-fx-${pulse[player.id]}` : ''}`}
                style={{ left: pctX(m.x), top: pctY(m.y), ['--mc' as string]: def.color }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(player.id);
                }}
                aria-label={`${def.name} 별 ${player.stars} Lv.${player.dev}${isMe ? ' 내 나라' : ''} — 누르면 행동`}
                aria-pressed={selectedId === player.id}
              >
                <span className="mn-card">
                  <span className="mn-top">
                    <b>{def.short}</b>
                    {isMe && <i className="mn-me">나</i>}
                    {isTurn && !isMe && <i className="mn-turn">차례</i>}
                    <em className="mn-star">
                      <ResourceIcon k="star" size={16} /> {player.stars}
                    </em>
                  </span>
                  <span className="mn-sub">{nodeSub(player)}</span>
                  {isMe &&
                    (() => {
                      const specs = state.players
                        .filter((x) => x.id !== player.id && isAllied(state, player.id, x.id))
                        .map((x) => country(x.country).specialty);
                      if (!specs.length) return null;
                      return (
                        <span className="mn-allyspec" aria-hidden>
                          {specs.map((sp, i) => (
                            <span key={`${sp}-${i}`} className="mas-item">
                              <ResourceIcon k={sp} size={11} />+1
                            </span>
                          ))}
                        </span>
                      );
                    })()}

                  {isBid && <span className="mn-badge is-bid">🔒</span>}
                  {short && <span className="mn-badge is-warn">!</span>}
                </span>
              </button>
            );
          })}
        </div>

        {golden &&
          goldenMid &&
          (() => {
            const [mx, my] = goldenMid;
            return (
              <div className="worldmap-labels is-top" aria-hidden>
                <span className="line-pill is-golden" style={{ left: pctX(mx), top: pctY(my) }}>
                  <RichText text="황금 항로 · 제안 💰+1" size={13} />
                </span>
              </div>
            );
          })()}

        <div className="mapfx-layer" aria-hidden>
          {(fx ?? []).map((f) => {
            if (f.kind === 'aid' || f.kind === 'dev') return null;
            const m = at(f.a);
            if (!m) return null;
            const style = { left: pctX(m.x), top: pctY(m.y) };
            if (f.kind === 'contract') {
              return (
                <span key={`ct-${f.key}`} className="mapfx is-contract" style={style}>
                  <UIIcon k="trophy" size={22} />
                </span>
              );
            }
            if (f.kind === 'crown') {
              return (
                <span key={`cr-${f.key}`} className="mapfx is-crown" style={style}>
                  <UIIcon k="crown" size={22} />
                </span>
              );
            }
            return <span key={`up-${f.key}`} className="mapfx is-crisis" style={style} />;
          })}
        </div>

        {overlay && <div className="map-overlay-layer">{overlay}</div>}

        {popup && selectedId && (
          <div
            ref={popRef}
            className="map-pop-anchor"
            style={popPos ? { left: popPos.left, top: popPos.top } : { left: '-9999px', top: '-9999px' }}
            onClick={(e) => e.stopPropagation()}
          >
            {popup}
          </div>
        )}
      </div>
    </div>
  );
}
