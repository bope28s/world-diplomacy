import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import CountryFlag from './CountryFlag';
import RichText from './RichText';
import { COUNTRY_PATHS, projectLonLat } from '../data/worldGeo';
import { bidOpen, isAllied, rankOf, relationOf, upkeepGap } from '../engine/game';
import { RULES, allianceBonusFor } from '../data/rules';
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

/**
 * v11.1 — 지도 역할 분리: 발전 = 건물, 무역 = 선, 외교 = 색상.
 *  · 단골 항로 기준 누적 3회(1~2회는 얇은 점선, 3회+는 굵은 금빛 실선)
 *  · 동맹 팀 컬러: 내가 낀 동맹은 로열블루, AI끼리 동맹은 푸시아/에메랄드 계열(실선 · 같은 팀 틴트)
 *    v11.1 대비 강화 — AI 1번 색은 한색(틸) 대신 로열블루와 확연히 갈리는 푸시아(#c026d3)로
 */
export const STANDING_TRADE_MIN = 3;
/** v11.1 — 카드 안에 표시하는 동맹국 미니 국기 최대 개수(동맹은 최대 2개) */
export const ALLY_FLAG_MAX = 2;
const TEAM_MINE = '#2563eb';
const TEAM_AI = ['#c026d3', '#059669', '#64748b'];
const TEAM_GOLD = '#ffc72c';

/** '#2563eb' → '37, 99, 235' — CSS rgba(var(--team-rgb), α) 틴트용 */
const hexRgb = (hex: string): string => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
};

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
  /** v11.4 — 지도 프레임 바로 위(바깥)에 붙는 라운드 사건 배너(입찰·세계 정세·정세 기류). 지도 높이 계산에서 그만큼 뺀다 */
  topBanner?: ReactNode;
  /** v11.4 — 라운드 사건 배너가 차지하는 높이(px). 1줄 40 · 2줄(세계 정세+다음 계약) 80 · 없으면 0 */
  topInset?: number;
  tradeFx?: { key: number; a: string; b: string } | null;
  betrayFx?: { key: number; a: string; b: string } | null;
  /** v11.2 — 내가 낀 황금 항로 배지를 누르면 그 상대와의 무역 제안 창을 연다 */
  onGoldenOffer?: (targetId: string) => void;
  /** v11.2 — 지금 내가 행동할 수 있는가(내 차례·대기 없음). 황금 항로 배지 버튼 활성 조건 */
  goldenActionable?: boolean;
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

/**
 * 픽셀 여백 — 건물(위)·이름 카드(아래)·양옆 카드가 경계와 하단 정보 띠에 가리지 않게.
 * v11.1 — 하단 띠(참모·수 읽기·속보)가 나라 카드 아래쪽을 가리지 않도록 아래 여백을 늘렸다.
 * v11.1 피드백 — 오른쪽 끝 나라(한국·호주 등)의 카드 테두리와 건물 배지(경제/외교)가 지도 프레임에
 *   잘리지 않도록 x는 카드 반폭(+3R+ 금빛 링·그림자) 기준으로 잡고, 건물 반폭·배지 돌출은 나라별로 더한다.
 * v11.4 — 좌우 여백 66→72: '나' 배지 + 두 자리 별 점수가 붙은 넓은 카드(3글자 국명 포함 최대 122px,
 *   반폭 61 + 금빛 링·선택 테두리 4.5)까지 지도 프레임 안쪽에 테두리 여유를 둔다.
 */
const PAD = { x: 72, top: 100, bottom: 120 };
/** 건물 이미지 최대 가로 비율(au-5 283×200 → 폭/높이≈1.42)의 절반 */
const BUILDING_HALF_RATIO = 0.72;
/** 건물 오른쪽으로 돌출되는 경제/외교 배지(16px) + 테두리·그림자 여유 */
const BRANCH_BADGE_OVERHANG = 22;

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
  // v11.1 최종 — 카드 세 번째 줄(미니 국기·배신 칩)로 카드가 높아진 만큼 앙커 최소 간격을 넓혀
  //   모바일에서 이웃 카드(중국–사우디 등)가 서로 가리지 않게 한다.
  const minSep = Math.min(300, Math.max(84, 128 / s0));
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
  // v11.1 피드백 — 가장 왼쪽·오른쪽에 놓인 나라 기준으로 건물 반폭과 오른쪽 경제/외교 배지 돌출을 여백에 반영
  const buildingScale = w >= 900 ? 1.25 : 1;
  const buildingHalfPx = (dev: number) =>
    MAP_BUILDING_H[Math.min(5, Math.max(1, Math.round(dev))) - 1] * BUILDING_HALF_RATIO * buildingScale;
  const leftPt = pts.reduce((a, b) => (b.x < a.x ? b : a));
  const rightPt = pts.reduce((a, b) => (b.x > a.x ? b : a));
  const leftP = raw.find((m) => m.player.id === leftPt.id)?.player;
  const rightP = raw.find((m) => m.player.id === rightPt.id)?.player;
  const padLeft = Math.max(PAD.x, leftP ? buildingHalfPx(leftP.dev) + 4 : 0);
  const padRight = Math.max(PAD.x, rightP ? buildingHalfPx(rightP.dev) + (rightP.branchChoice ? BRANCH_BADGE_OVERHANG : 4) : 0);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  // 최대 확대 — viewBox 폭이 300 지도단위보다 좁아지지 않게(래스터 해상도·과대 확대 방지)
  const sMax = w / 300;
  let s = Math.min((w - padLeft - padRight) / bb.bw, Math.max(120, availH - padTop - padBottom) / bb.bh, sMax);
  s = Math.max(0.2, s);
  const contentH = bb.bh * s + padTop + padBottom;
  // 위아래로 약간의 지도 문맥(최대 약 48px 안팎)만 남기고 바다는 잘라 낸다
  const contextMax = MAP_H * s + 210;
  // v10.1 — 남는 높이를 채워 지도가 위아래 빈 공간 없이 꽉 차게(도크 2줄로 높이가 줄어도 지도가 주인공)
  const want = Math.max(contentH, Math.min(contextMax, Math.max(availH, contentH * 1.25 + 40)));
  const hStage = Math.max(170, Math.min(availH, want));
  const vw = w / s;
  const vh = hStage / s;
  // 좌우 여백이 다르므로 패딩까지 포함한 범위의 중심을 맞춘다
  const pcx = cx + (padRight - padLeft) / (2 * s);
  let vx = pcx - vw / 2;
  // v10.1 — 상단 여백을 정확히 padTop으로 고정해 하단은 오버레이 띠(참모·팁·속보) 위에 노드 카드가 머물게 한다
  let vy = contentH <= availH + 1 ? bb.minY - padTop / s : cy - vh / 2;
  // v11.4 — 좌우 클램핑 보정: 지도(0..MAP_W) 안으로 vx를 가두면 오른쪽 끝 나라(한국 등)의 넓은 카드
  //   (나 뱃지 + 별 점수)와 좌우 여백이 프레임 밖으로 잘린다(390px: 한국 카드 오른쪽 −18.8px).
  //   클램핑한 위치가 카드+여백 필요 범위[bb.minX−padLeft/s, bb.maxX+padRight/s]를 모두 담을 때만
  //   클램핑하고, 아니면 여백을 지키도록 바다가 이어지는 쪽으로 그대로 둔다.
  if (vw <= MAP_W) {
    const clamped = Math.max(0, Math.min(MAP_W - vw, vx));
    const needL = bb.minX - padLeft / s;
    const needR = bb.maxX + padRight / s;
    if (clamped <= needL + 0.01 && clamped + vw >= needR - 0.01) vx = clamped;
  }
  if (vh <= MAP_H) vy = Math.max(0, Math.min(MAP_H - vh, vy));
  return { view: { vx, vy, vw, vh, s, hStage }, placed: pts };
}

/**
 * v11.1 최종 — 카드 배신 고립 칩 아이콘: 가운데가 금이 간 붉은 하트(깨진 고리·균열 형태).
 * 작은 크기(13px)에서도 읽히게 두 조각을 뚜렷한 지그재그 틈으로 나눠 stroke/fill을 선명하게 둔다.
 */
function BetrayBreakIcon({ size = 13 }: { size?: number }) {
  return (
    <svg className="betray-break-ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      <path
        d="M10.7 6 8.8 8.8 11.4 11.4 8.4 14.2 11 17 10.7 20.4C5 15.8 1.9 12.1 1.9 8.1 1.9 5.2 3.9 3 6.7 3 8.6 3 10 4.2 10.7 6Z"
        fill="#e5392e"
        stroke="#7f1a14"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M13.3 6 11.4 8.8 14 11.4 11 14.2 13.6 17 13.3 20.4C19 15.8 22.1 12.1 22.1 8.1 22.1 5.2 20.1 3 17.3 3 15.4 3 14 4.2 13.3 6Z"
        fill="#ef4a3e"
        stroke="#7f1a14"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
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
  topBanner,
  topInset = 0,
  tradeFx,
  betrayFx,
  pulse,
  allyFx,
  fx,
  onGoldenOffer,
  goldenActionable = false,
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

  const { view, placed } = useMemo(
    () => computeView(markers, size.w, Math.max(120, size.h - topInset), zoom),
    [markers, size.w, size.h, zoom, topInset],
  );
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
  /** 화면 픽셀 1px에 해당하는 지도 단위 */
  const pxPerMap = size.w ? size.w / vw : 1;
  /** 선은 흔히 휘는 앵커(겹침 방지로 밀어낸 실제 카드 위치)를 쓴다 */
  const pa = (m: Marker): { x: number; y: number } => {
    const p = placed.find((x) => x.id === m.player.id);
    return p ? { x: p.x, y: p.y } : { x: m.x, y: m.y };
  };

  /** v11.1 — AI끼리 동맹 쌍마다 다른 모던 팀 컬러(푸시아 → 에메랄드 → 슬레이트, 내 동맹과 섞이지 않게) */
  const aiPairColors = useMemo(() => {
    const pairs: string[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i].player.id;
        const b = markers[j].player.id;
        if (a === state.myId || b === state.myId) continue;
        if (isAllied(state, a, b)) pairs.push(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    }
    const map = new Map<string, string>();
    [...new Set(pairs)].sort().forEach((k, i) => map.set(k, TEAM_AI[i % TEAM_AI.length]));
    return map;
  }, [markers, state]);

  /** 동맹 지속 라운드 — 3라운드 이상이면 금빛 링으로 깊어진다 */
  const allyRounds = (a: Player, b: Player) => {
    const since = Math.max(a.allySince?.[b.id] ?? state.round, b.allySince?.[a.id] ?? state.round);
    return Math.max(1, state.round - since + 1);
  };

  /**
   * v11.1 — 나라별 동맹 팀 정보(연결선 대신 색상).
   *  · kind 'mine' — 내가 낀 동맹(나 + 내 동맹국 모두 같은 팀 컬러)
   *  · kind 'ai'   — AI끼리 동맹(쌍마다 다른 색)
   *  · long        — 3라운드 이상 지속된 동맹이 하나라도 있으면 금빛 링 포인트
   */
  const teamOf = (id: string): { kind: 'mine' | 'ai'; color: string; long: boolean } | null => {
    const p = markers.find((m) => m.player.id === id)?.player;
    if (!p) return null;
    const allies = (p.allyIds ?? []).filter((aid) => state.players.some((x) => x.id === aid));
    if (!allies.length) return null;
    const mine = id === state.myId || allies.includes(state.myId);
    let color = TEAM_MINE;
    if (!mine) {
      for (const aid of allies) {
        const key = id < aid ? `${id}|${aid}` : `${aid}|${id}`;
        const c = aiPairColors.get(key);
        if (c) {
          color = c;
          break;
        }
      }
    }
    const long = allies.some((aid) => {
      const other = markers.find((m) => m.player.id === aid)?.player;
      return !!other && allyRounds(p, other) >= 3;
    });
    return { kind: mine ? 'mine' : 'ai', color, long };
  };

  /**
   * v11.1 — 누적 교역 항로(routeCounts 기준).
   *  · 1~2회: 얇은 점선 · 3회 이상: 굵고 선명한 금빛 실선(단골 항로)
   *  · 배신하면 엔진이 routeCounts만 지우므로 항로만 사라지고 tradeCounts(비밀임무)는 남는다.
   */
  const routePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker; n: number }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i].player;
        const b = markers[j].player;
        const n = Math.min(a.routeCounts?.[b.id] ?? 0, b.routeCounts?.[a.id] ?? 0);
        if (n >= 1) out.push({ key: `rt-${a.id}-${b.id}`, a: markers[i], b: markers[j], n });
      }
    }
    return out;
  }, [markers]);
  const standingPairs = useMemo(() => routePairs.filter((p) => p.n >= STANDING_TRADE_MIN), [routePairs]);
  const lightPairs = useMemo(() => routePairs.filter((p) => p.n < STANDING_TRADE_MIN), [routePairs]);

  /** 나라를 선택하면 그 나라와 이어진 무역선만 또렸하게, 나머지는 흐리게 */
  const focusCls = (aId: string, bId: string) =>
    !selectedId ? '' : aId === selectedId || bId === selectedId ? ' is-focus' : ' is-dim';

  /**
   * v11.1 — 무역선이 나라 카드에 가리지 않도록 휘는 정도를 고른다.
   * 카드가 크고 가까운 두 나라는 곡선이 카드를 피해 크게 휘어야 하므로, 휨을 픽셀 기준(0~124px)으로 시험한다.
   * base의 부호는 어느 쪽(위/아래)을 먼저 시도할지에만 쓴다.
   */
  const routeCurve = (a: Marker, b: Marker, base: number): string => {
    const A = pa(a);
    const B = pa(b);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (A.x + B.x) / 2;
    const my = (A.y + B.y) / 2;
    const rx = 68 / pxPerMap;
    const ry = 56 / pxPerMap;
    const cy0 = 14 / pxPerMap;
    const sgn0 = base >= 0 ? 1 : -1;
    const evalOff = (offPx: number) => {
      const off = offPx / pxPerMap;
      const cx = mx + nx * off;
      const cy = my + ny * off;
      let cost = Math.abs(offPx) * 0.014;
      for (const m of placed) {
        for (let t = 0.14; t <= 0.9; t += 0.08) {
          const u = 1 - t;
          const sx = u * u * A.x + 2 * u * t * cx + t * t * B.x;
          const sy = u * u * A.y + 2 * u * t * cy + t * t * B.y;
          const e = Math.hypot((sx - m.x) / rx, (sy - (m.y + cy0)) / ry);
          if (e < 1) cost += 1 - e;
        }
      }
      return {
        cost,
        d: `M${A.x.toFixed(1)} ${A.y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${B.x.toFixed(1)} ${B.y.toFixed(1)}`,
      };
    };
    let best = evalOff(0);
    for (const px of [18, 40, 66, 94, 124]) {
      for (const offPx of [sgn0 * px, -sgn0 * px]) {
        const r = evalOff(offPx);
        if (r.cost < best.cost) best = r;
      }
    }
    return best.d;
  };

  /** 배신 영토 빗금 — 외교 고립(배신 직후·보복 응징) 상태 */
  const hatchOf = (p: Player) =>
    p.noAllyUntil >= state.round ||
    (!!state.lastBetrayal &&
      state.lastBetrayal.byId === p.id &&
      state.lastBetrayal.round <= state.round &&
      state.round <= state.lastBetrayal.round + RULES.alliance.noAllyRounds);

  const golden = useMemo(() => {
    const g = state.goldenRoute;
    if (!g || !g[0] || !g[1]) return null;
    const a = markers.find((m) => m.player.id === g[0]);
    const b = markers.find((m) => m.player.id === g[1]);
    if (!a || !b) return null;
    return { a, b };
  }, [markers, state.goldenRoute]);
  const goldenA = golden ? pa(golden.a) : null;
  const goldenB = golden ? pa(golden.b) : null;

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

  /**
   * v11.2 — 순위는 상단 HUD(rankInfo → starRank)와 같은 함수(rankOf)로 계산한다.
   * 예전에는 별만 보고 id 사전순으로 정렬해, 별이 같을 때 경제력·발전·계약 수로 가리는
   * HUD 순위와 지도 카드 순위가 어긋났다.
   */
  /**
   * v11.1 최종 — 동맹·배신 여부는 카드·영토 색과 미니 국기·배신 아이콘 칩으로 드러나고,
   * 차례는 `.mn-turn` 배지가 보여 주므로 부제('.mn-sub')는 모든 나라가 같은 형식으로 통일한다.
   * (나·동맹·배신·AI 차례 불문) 항상 `Lv.4 · 2위` — 레벨과 순위만 보여 준다.
   */
  const nodeSub = (p: Player): string => `Lv.${p.dev} · ${rankOf(state, p.id)}위`;

  /**
   * v11.1 최종 — 배신 고립 중인 나라의 해제 라운드(noAllyUntil+1). 고립이 아니면 0.
   * 배신 직후 표식은 나와의 관계뿐 아니라 외교 고립(제3자 배신 포함)까지 카드에 남긴다.
   */
  const betrayBanOf = (p: Player): number => {
    const rel = p.id === state.myId ? { score: 0, noAllyUntil: 0 } : relationOf(state, state.myId, p.id);
    const banUntil = Math.max(rel.noAllyUntil ?? 0, p.noAllyUntil ?? 0);
    return banUntil >= state.round ? banUntil : 0;
  };

  /**
   * v11.1 최종(1안) — 카드 안 동맹국 미니 국기. 현재 동맹을 맺고 있는 상대국(참전 중인 나라만)을 최대 2개 돌려준다.
   * allyIds 순서를 따르고, 같은 나라는 한 번만 넣는다.
   */
  const alliedPlayersOf = (p: Player): Player[] => {
    const out: Player[] = [];
    for (const aid of p.allyIds ?? []) {
      if (aid === p.id) continue;
      const other = state.players.find((x) => x.id === aid);
      if (!other || out.some((x) => x.id === other.id)) continue;
      out.push(other);
      if (out.length >= ALLY_FLAG_MAX) break;
    }
    return out;
  };

  // v11.2 — 지도 위 황금 항로 배지는 내가 그 두 나라 중 하나일 때만 띄운다(AI끼리는 금빛 점선만)
  const goldenWithMe = !!golden && (golden.a.player.id === state.myId || golden.b.player.id === state.myId);
  const goldenTargetId = golden && goldenWithMe ? (golden.a.player.id === state.myId ? golden.b.player.id : golden.a.player.id) : null;

  // 황금 항로 핀은 가장 중요한 이름표 — 곡선 위 자리를 골라 잡되, 나라 이름 카드·건물과 겹치면 선 옆으로 띄운다
  const goldenMid = (() => {
    if (!golden || !goldenA || !goldenB) return null;
    const stageW = size.w;
    const stageH = zoom ? hStage : size.h;
    if (!stageW || !stageH) return null;
    const dx = goldenB.x - goldenA.x;
    const dy = goldenB.y - goldenA.y;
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
      // v11.2 — 카드 세 번째 줄(동맹 미니 국기·배신 칩·특화 칩)까지 여유 높이를 늘려
      //   브라질 등 다른 나라 카드의 동맹 칩 줄을 배지가 가리지 않게 한다.
      const cardBottom = ay + 2 + (pl?.allyIds?.length || (pl?.noAllyUntil ?? 0) >= state.round ? 74 : 56);
      keepOut.push({ x1: ax - 56, y1: ay + 2, x2: ax + 56, y2: cardBottom });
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
      const base = curvePoint([goldenA.x, goldenA.y], [goldenB.x, goldenB.y], -0.3, t);
      for (const offPx of [0, 40, -40, 64, -64, 88, -88, 112, -112, 138, -138, 166, -166, 194, -194]) {
        const off = offPx / pxPerMap;
        const p: [number, number] = [base[0] + nx * off, base[1] + ny * off];
        const cx = ((p[0] - vx) / vw) * stageW;
        const cy = ((p[1] - vy) / vh) * stageH;
        if (!inStage(cx, cy)) continue;
        if (clearOfNodes(cx, cy)) {
          return p;
        }
        const cost = overlapArea(cx, cy);
        if (!best || cost < best.cost) best = { p, cost };
      }
    }
    if (best && best.cost < overlapArea(((goldenA.x + goldenB.x) / 2 - vx) / vw * stageW, ((goldenA.y + goldenB.y) / 2 - vy) / vh * stageH)) {
      return best.p;
    }
    return curvePoint([goldenA.x, goldenA.y], [goldenB.x, goldenB.y], -0.3, 0.5);
  })();

  return (
    <div ref={boxRef} className={`worldmap ${zoom ? 'is-zoom' : 'is-full'} ${detailed ? 'is-detailed' : ''} ${topBanner ? 'has-top-banner' : ''} ${className ?? ''}`}>
      {topBanner}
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
              <line x1="0" y1="0" x2="0" y2="7" stroke="#ff3b2b" strokeWidth="2.6" strokeOpacity="0.72" />
            </pattern>
          </defs>
          <rect x={vx - 50} y={vy - 50} width={vw + 100} height={vh + 100} fill="url(#wd-ocean)" />
          {/* 배경 지도(래스터)는 지도 좌표(0..1000 × 0..417) 그대로 — viewBox 확대에 맞춰 함께 잘린다 */}
          <image href="/images/world-map.webp" x="0" y="0" width="1000" height="417" preserveAspectRatio="none" />
          <g transform={`translate(${FIT.ox} ${FIT.oy * K}) scale(${FIT.sx} ${FIT.sy * K})`}>
            {state.players.map((p) => {
              const d = COUNTRY_PATHS[p.country];
              if (!d) return null;
              const def = country(p.country);
              const team = teamOf(p.id);
              const sel = selectedId === p.id;
              return (
                <g key={p.id}>
                  {/* v11.1 — 동맹은 선 대신 영토 안쪽 팀 컬러 반투명 틴트 + 실선 외곽선 + 카드 테두리(3R+는 금빛 바깥 링) */}
                  {team && (
                    <path
                      d={d}
                      fill="none"
                      stroke={team.long ? TEAM_GOLD : team.color}
                      strokeWidth={team.long ? 7 : 4.6}
                      strokeOpacity={team.long ? 0.95 : 0.55}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                      className={`territory-ally-ring is-${team.kind} ${team.long ? 'is-long' : ''}`}
                    />
                  )}
                  <path
                    d={d}
                    fill={team ? team.color : def.color}
                    fillOpacity={team ? (sel ? 0.46 : 0.32) : sel ? 0.55 : 0.34}
                    stroke={team ? team.color : def.color}
                    strokeWidth={team ? (team.long ? 3.2 : 2.6) : sel ? 2.4 : 1.3}
                    strokeOpacity={team ? 1 : 0.8}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    className={team ? `territory-ally is-${team.kind}` : undefined}
                  />
                </g>
              );
            })}
          </g>

          {/* v11.0 — 배신 금지 기간: 해당 영토에 은은한 붉은 사선(빗금) — 정적, 애니메이션 없음 */}
          <g transform={`translate(${FIT.ox} ${FIT.oy * K}) scale(${FIT.sx} ${FIT.sy * K})`} className="hatch-layer" aria-hidden>
            {state.players.map((p) => {
              const d = COUNTRY_PATHS[p.country];
              if (!d) return null;
              if (!hatchOf(p)) return null;
              return <path key={`h-${p.id}`} d={d} fill="url(#wd-hatch)" stroke="none" className="territory-hatch" />;
            })}
          </g>

          {tradeFx &&
            (() => {
              const a = at(tradeFx.a);
              const b = at(tradeFx.b);
              const ma = markers.find((m) => m.player.id === tradeFx.a);
              const mb = markers.find((m) => m.player.id === tradeFx.b);
              if (!a || !b || !ma || !mb) return null;
              return (
                <g key={tradeFx.key}>
                  <text className="ship" textAnchor="middle" dy="4" style={{ fontSize: `${15 * u}px` }}>
                    🚢
                    <animateMotion dur="0.85s" fill="freeze" path={routeCurve(ma, mb, 0.14)} />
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
              // v11.0 — 배신 순간에만: 빨간 선이 가운데서 끊어지며 번쩍 사라진다(상시 배신 선은 없다)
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

          {/* v11.1 — 무역선 레이어: 건물 위·카드 아래(z-index 1). 앵커(실제 카드 위치)끼리 잇고 다른 카드를 피해 휜다 */}
          <svg
            className="worldmap-routes"
            viewBox={`${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            {/* 황금 항로 — 금빛 점선(정적) */}
            {golden && goldenA && goldenB && (() => {
              const gd = curve([goldenA.x, goldenA.y], [goldenB.x, goldenB.y], -0.3);
              return (
                <g className={`route-golden-wrap${focusCls(golden.a.player.id, golden.b.player.id)}`}>
                  <path d={gd} className="route route-golden-glow" style={{ strokeWidth: 8 * u }} />
                  <path d={gd} className="route route-golden" style={{ strokeWidth: 3.2 * u, strokeDasharray: `${7.5 * u} ${5.5 * u}` }} />
                </g>
              );
            })()}

            {/* 누적 1~2회 교역: 얇은 점선(정적). 나라 선택 시 그 나라 선만 또렸하게 */}
            {lightPairs.map((pair) => (
              <path
                key={pair.key}
                d={routeCurve(pair.a, pair.b, 0.14)}
                className={`route route-trade${focusCls(pair.a.player.id, pair.b.player.id)}`}
                style={{ strokeWidth: 1.6 * u, strokeDasharray: `${2.4 * u} ${4.8 * u}` }}
              />
            ))}

            {/* 단골 교역 항로(누적 3회+): 굵고 선명한 금빛 실선(정적, 무한 애니메이션·필터 없음) */}
            {standingPairs.map((pair) => {
              if (!at(pair.a.player.id) || !at(pair.b.player.id)) return null;
              const d = routeCurve(pair.a, pair.b, 0.12);
              return (
                <g key={pair.key} className={`standing-route${focusCls(pair.a.player.id, pair.b.player.id)}`}>
                  <path d={d} className="route route-standing-glow" style={{ strokeWidth: 8 * u }} />
                  <path d={d} className="route route-standing" style={{ strokeWidth: 4 * u }} />
                </g>
              );
            })}
          </svg>

          {placed.map((m) => {
            const player = markers.find((x) => x.player.id === m.id)!.player;
            const def = country(player.country);
            const isMe = player.id === state.myId;
            const isBid = bidding && state.contract.submitted.includes(player.id);
            const short = upkeepGap(state, player).any;
            const isTurn = player.id === state.activeId && state.phase === 'play';
            const team = teamOf(player.id);
            const freshAlly = !!allyFx && (allyFx.a === player.id || allyFx.b === player.id);
            return (
              <button
                key={player.id}
                type="button"
                className={`mnode ${isMe ? 'is-me' : ''} ${selectedId === player.id ? 'is-selected' : ''} ${isTurn ? 'is-turn' : ''} ${
                  player.branchChoice ? `is-branch-${player.branchChoice}` : ''
                } ${pulse?.[player.id] ? `is-fx-${pulse[player.id]}` : ''} ${
                  team ? `is-team is-team-${team.kind} ${team.long ? 'is-team-long' : ''}` : ''
                } ${freshAlly ? 'is-team-new' : ''}`}
                style={{
                  left: pctX(m.x),
                  top: pctY(m.y),
                  ['--mc' as string]: def.color,
                  ...(team ? { ['--team' as string]: team.color, ['--team-rgb' as string]: hexRgb(team.color), ['--team-gold' as string]: TEAM_GOLD } : {}),
                }}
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
                  {(() => {
                    // v11.1 최종(1안) — 카드 세 번째 줄: 동맹국 미니 국기(최대 2개) + 배신 고립 아이콘 칩 + (내 카드) 특화 칩.
                    const allies = alliedPlayersOf(player);
                    const ban = betrayBanOf(player);
                    if (!allies.length && !ban) return null;
                    return (
                      <span className="mn-al">
                        {/* 국기·배신 칩 묶음과 특화 칩 묶음 — 동맹 1개면 한 줄, 내 카드에 동맹이 2개면 깔끔하게 두 줄로 접힌다 */}
                        <span className="al-flags">
                          {allies.map((a) => (
                            <span key={`flag-${a.id}`} className="al-flag" data-country={a.country}>
                              <CountryFlag id={a.country} title={`${country(a.country).short} 국기`} />
                            </span>
                          ))}
                          {ban > 0 && (
                            <span
                              className="al-betray"
                              title={`배신 고립 — R${ban + 1}부터 다시 동맹 가능`}
                              aria-label={`배신 고립 — R${ban + 1} 해제`}
                            >
                              <BetrayBreakIcon />
                              <b>R{ban + 1}</b>
                            </span>
                          )}
                        </span>
                        {isMe && allies.length > 0 && (
                          <span className="mn-allyspec" aria-hidden>
                            {allies.map((a) => {
                              // v11.2 — 엔진 productionOf와 같은 슬롯 순서(player.allyIds 인덱스)로 실제 보너스를 계산
                              //   (자금 특화 미국·중국 동맹은 +3, 나머지는 +1)
                              const spec = country(a.country).specialty;
                              const slot = (player.allyIds ?? []).indexOf(a.id);
                              const bonus = allianceBonusFor(spec, Math.max(0, slot));
                              return (
                                <span key={`spec-${a.id}`} className="mas-item">
                                  <ResourceIcon k={spec} size={11} />+{bonus}
                                </span>
                              );
                            })}
                          </span>
                        )}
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
          goldenWithMe &&
          goldenMid &&
          (() => {
            const [mx, my] = goldenMid;
            const target = goldenTargetId ? state.players.find((p) => p.id === goldenTargetId) : null;
            const canTap = !!goldenActionable && !!onGoldenOffer && !!goldenTargetId;
            return (
              <div className="worldmap-labels is-top">
                {canTap ? (
                  <button
                    type="button"
                    className="line-pill is-golden is-action"
                    style={{ left: pctX(mx), top: pctY(my) }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onGoldenOffer?.(goldenTargetId as string);
                    }}
                    aria-label={`황금 항로 — ${target ? country(target.country).short : '상대'}에게 무역 제안 창 열기`}
                  >
                    <RichText text="황금 항로 · 제안 💰+1" size={13} />
                  </button>
                ) : (
                  <span
                    className="line-pill is-golden is-wait"
                    style={{ left: pctX(mx), top: pctY(my) }}
                    aria-label="황금 항로 — 내 차례에 제안 가능"
                  >
                    <RichText text="황금 항로 · 제안 💰+1" size={13} />
                  </span>
                )}
              </div>
            );
          })()}

        <div className="mapfx-layer" aria-hidden>
          {/* v11.1 — 교역 성사 순간: 🚢가 도착한 나라가 반짝인다(단발) */}
          {tradeFx &&
            (() => {
              const b = at(tradeFx.b);
              if (!b) return null;
              return <span key={`ta-${tradeFx.key}`} className="trade-arrive" style={{ left: pctX(b.x), top: pctY(b.y) }} />;
            })()}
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
