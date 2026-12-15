import { useMemo } from 'react';
import type { GameState, Player, ResourceKey } from '../types';
import { country } from '../data/countries';
import CountryFlag from './CountryFlag';
import ResourceIcon from './ResourceIcon';
import { COUNTRY_PATHS, projectLonLat } from '../data/worldGeo';
import { bidOpen, isAllied, relationOf, upkeepGap } from '../engine/game';

export const MAP_BG_W = 1600;
export const MAP_BG_H = 667;
export const MAP_VB_H = 417;
const FIT = { sx: 0.98, sy: 0.98, ox: -50, oy: 20 };
const K = MAP_VB_H / 389;

export function projectOnMap(lon: number, lat: number): [number, number] {
  const [x, y] = projectLonLat(lon, lat);
  return [x * FIT.sx + FIT.ox, (y * FIT.sy + FIT.oy) * K];
}

export interface WorldMapProps {
  state: GameState;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  detailed?: boolean;
  className?: string;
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

/**
 * 지도 위 특화 산업 건물 — 3D 아이소메트릭 미니어처 이미지(v8.2, 크기 v8.3).
 * 나라 특화 자원마다 다른 모델(금융가·농장·발전소·연구소)이고, 발전 단계에 따라
 * 초기(농가·지점)·중기(사일로·발전 설비)·완성(캠퍼스·스카이라인) 세 가지 모델로 자란다.
 * 같은 모델 안에서도 높이가 Lv.1 25px → Lv.5 38px로 커지고(17→27px의 약 1.4~1.5배), Lv.5에는 금빛 빛무리를 준다.
 * 360px 폭에서도 국기·국가명·별 배지와 겹치지 않게 지도 마커 위쪽에만 그린다(CSS의 translate).
 * 위쪽 경계(독일 27.2% 지점)에 닿지 않도록 모바일 지도 높이를 함께 올렸다(index.css의 `.bd-map` 높이 규칙).
 */
export const BUILDING_H = [25, 29, 32, 35, 38];

/** 발전 Lv.(1~5) → 이미지 단계(1 초기 · 2 중기 · 3 완성) */
export function buildingStage(lv: number): 1 | 2 | 3 {
  if (lv >= 5) return 3;
  if (lv >= 3) return 2;
  return 1;
}

export function buildingAsset(specialty: ResourceKey, lv: number): string {
  return `/buildings/${specialty}-${buildingStage(lv)}.webp`;
}

function Building({ stage, specialty }: { stage: number; specialty: ResourceKey }) {
  const lv = Math.min(5, Math.max(1, stage));
  return (
    <img
      className={`building-img ${lv >= 5 ? 'is-max' : ''}`}
      src={buildingAsset(specialty, lv)}
      height={BUILDING_H[lv - 1]}
      style={{ ['--bh' as string]: BUILDING_H[lv - 1] }}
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
  detailed = false,
  className,
  tradeFx,
  betrayFx,
  pulse,
  allyFx,
  fx,
}: WorldMapProps) {
  const markers = useMemo<Marker[]>(
    () =>
      state.players.map((p) => {
        const def = country(p.country);
        const [x, y] = projectOnMap(def.lon, def.lat);
        return { player: p, x, y, color: def.color, flag: def.flag };
      }),
    [state.players],
  );

  const alliancePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        if (isAllied(state, a.player.id, b.player.id)) {
          out.push({ key: `al-${a.player.id}-${b.player.id}`, a, b });
        }
      }
    }
    return out;
  }, [markers, state]);

  const hostilePairs = useMemo(() => {
    const out: { key: string; a: Marker; b: Marker }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        if (isAllied(state, a.player.id, b.player.id)) continue;
        if (relationOf(state, a.player.id, b.player.id).score <= -2) {
          out.push({ key: `ho-${a.player.id}-${b.player.id}`, a, b });
        }
      }
    }
    return out;
  }, [markers, state]);

  const laidOut = useMemo(() => {
    const pts = markers.map((m) => ({ ...m, ox: 0, oy: 0 }));
    const MIN = 108;
    for (let iter = 0; iter < 8; iter += 1) {
      for (let i = 0; i < pts.length; i += 1) {
        for (let j = i + 1; j < pts.length; j += 1) {
          const a = pts[i];
          const b = pts[j];
          const ax = a.x + a.ox;
          const ay = a.y + a.oy;
          const bx = b.x + b.ox;
          const by = b.y + b.oy;
          const dx = bx - ax;
          const dy = by - ay;
          const d = Math.hypot(dx, dy) || 0.001;
          if (d < MIN) {
            const push = (MIN - d) / 2 + 1;
            const ux = dx / d;
            const uy = dy / d;
            a.ox -= ux * push;
            a.oy -= uy * push;
            b.ox += ux * push;
            b.oy += uy * push;
          }
        }
      }
    }
    for (const m of pts) {
      m.ox = Math.max(-m.x + 26, Math.min(1000 - m.x - 26, m.ox));
      m.oy = Math.max(-m.y + 20, Math.min(417 - m.y - 20, m.oy));
    }
    return pts;
  }, [markers]);

  const bidding = bidOpen(state);

  return (
    <div className={`worldmap ${detailed ? 'is-detailed' : ''} ${className ?? ''}`}>
      <div className="worldmap-stage">
        <div className="map-bg" style={{ backgroundImage: `url('/images/world-map.webp')` }} aria-hidden />
        <svg viewBox={`0 0 1000 ${MAP_VB_H}`} className="worldmap-svg" role="img" aria-label="세계지도">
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
                  fillOpacity={selectedId === p.id ? 0.55 : 0.3}
                  stroke={def.color}
                  strokeWidth={selectedId === p.id ? 1.5 : 0.8}
                  strokeOpacity={0.75}
                />
              );
            })}
          </g>

          {alliancePairs.map((pair) => {
            const fresh =
              !!allyFx &&
              ((allyFx.a === pair.a.player.id && allyFx.b === pair.b.player.id) ||
                (allyFx.a === pair.b.player.id && allyFx.b === pair.a.player.id));
            return (
              <g key={pair.key}>
                <path
                  d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], 0.16, 3)}
                  pathLength={1}
                  className={`route route-alliance ${fresh ? 'is-new' : ''}`}
                />
                <path
                  d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], 0.16, -3)}
                  pathLength={1}
                  className={`route route-alliance ${fresh ? 'is-new' : ''}`}
                />
                {fresh && (
                  <text
                    x={(pair.a.x + pair.b.x) / 2}
                    y={(pair.a.y + pair.b.y) / 2 - 8}
                    textAnchor="middle"
                    className="ally-pop"
                  >
                    🤝
                  </text>
                )}
              </g>
            );
          })}
          {hostilePairs.map((pair) => (
            <path
              key={pair.key}
              d={curve([pair.a.x, pair.a.y], [pair.b.x, pair.b.y], -0.24)}
              className="route route-hostile"
            />
          ))}

          {tradeFx &&
            (() => {
              const a = laidOut.find((m) => m.player.id === tradeFx.a);
              const b = laidOut.find((m) => m.player.id === tradeFx.b);
              if (!a || !b) return null;
              return (
                <g key={tradeFx.key}>
                  <text className="ship" textAnchor="middle" dy="4">
                    🚢
                    <animateMotion dur="0.85s" fill="freeze" path={curve([a.x, a.y], [b.x, b.y], 0.16)} />
                  </text>
                </g>
              );
            })()}

          {betrayFx &&
            (() => {
              const a = laidOut.find((m) => m.player.id === betrayFx.a);
              const b = laidOut.find((m) => m.player.id === betrayFx.b);
              if (!a || !b) return null;
              const path = curve([a.x, a.y], [b.x, b.y], 0.2);
              return (
                <g key={betrayFx.key} className="betray-line">
                  <path d={path} className="route route-betray" />
                  <circle r="5" fill="#ff4d3d">
                    <animateMotion dur="0.55s" fill="freeze" path={path} />
                  </circle>
                  <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} textAnchor="middle" className="betray-x">
                    ✖
                  </text>
                </g>
              );
            })()}

          {/* v9.1 — 원조: 지원국에서 수혜국으로 보급 아이콘이 건너간다(0.9초, 비차단) */}
          {(fx ?? [])
            .filter((f) => f.kind === 'aid' && f.a && f.b)
            .map((f) => {
              const a = laidOut.find((m) => m.player.id === f.a);
              const b = laidOut.find((m) => m.player.id === f.b);
              if (!a || !b) return null;
              const path = curve([a.x, a.y], [b.x, b.y], -0.16);
              return (
                <g key={`aid-${f.key}`} className="fx-aid">
                  <path d={path} className="route route-aid" />
                  <text className="aid-gift" textAnchor="middle" dy="5">
                    🎁
                    <animateMotion dur="0.9s" fill="freeze" path={path} />
                  </text>
                </g>
              );
            })}
        </svg>

        <div className="worldmap-markers">
          {laidOut.map((m) => (
            <div
              key={`b-${m.player.id}`}
              className={`building ${pulse?.[m.player.id] === 'dev' || pulse?.[m.player.id] === 'star' ? 'is-fx-dev' : ''}`}
              style={{
                left: `${((m.x + m.ox) / 1000) * 100}%`,
                top: `${((m.y + m.oy) / MAP_VB_H) * 100}%`,
              }}
              aria-hidden
            >
              <Building stage={m.player.dev} specialty={country(m.player.country).specialty} />
              {fx?.some((f) => f.kind === 'dev' && f.a === m.player.id) && <span className="fx-dev-ring" aria-hidden />}
            </div>
          ))}

          {laidOut.map((m) => {
            const def = country(m.player.country);
            const isMe = m.player.id === state.myId;
            const isBid = bidding && state.contract.submitted.includes(m.player.id);
            const short = upkeepGap(state, m.player).any;
            const rel = m.player.id === state.myId ? null : relationOf(state, state.myId, m.player.id);
            return (
              <button
                key={m.player.id}
                type="button"
                className={`marker ${isMe ? 'is-me' : ''} ${selectedId === m.player.id ? 'is-selected' : ''} ${
                  pulse?.[m.player.id] ? `is-fx-${pulse[m.player.id]}` : ''
                }`}
                style={{
                  left: `${((m.x + m.ox) / 1000) * 100}%`,
                  top: `${((m.y + m.oy) / MAP_VB_H) * 100}%`,
                  ['--mc' as string]: def.color,
                }}
                onClick={() => onSelect?.(m.player.id)}
                aria-label={`${def.name} 별 ${m.player.stars}`}
              >
                <span className="marker-dot">
                  <span className="marker-flag">
                    <CountryFlag id={m.player.country} title={`${def.short} 국기`} />
                  </span>
                  {isBid && <span className="marker-contract">🔒</span>}
                  {short && <span className="marker-warn">!</span>}
                </span>
                <span className="marker-score">
                  <ResourceIcon k="star" size={10} />
                  {m.player.stars}
                  {rel && rel.score >= 2 ? ' 😊' : rel && rel.score <= -2 ? ' 😠' : ''}
                  {(m.player.allyIds ?? []).length ? ' 🤝' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* v9.1 — 계약 수주·선두 탈환·유지비 위기: 마커 위에 겹치는 짧은 연출(누르기를 받지 않는다) */}
        <div className="mapfx-layer" aria-hidden>
          {(fx ?? []).map((f) => {
            if (f.kind === 'aid' || f.kind === 'dev') return null;
            const m = laidOut.find((x) => x.player.id === f.a);
            if (!m) return null;
            const style = {
              left: `${((m.x + m.ox) / 1000) * 100}%`,
              top: `${((m.y + m.oy) / MAP_VB_H) * 100}%`,
            };
            if (f.kind === 'contract') {
              return (
                <span key={`ct-${f.key}`} className="mapfx is-contract" style={style}>
                  <i>🏆</i>
                </span>
              );
            }
            if (f.kind === 'crown') {
              return (
                <span key={`cr-${f.key}`} className="mapfx is-crown" style={style}>
                  👑
                </span>
              );
            }
            return <span key={`up-${f.key}`} className="mapfx is-crisis" style={style} />;
          })}
        </div>
      </div>
    </div>
  );
}
