import { useMemo } from 'react';
import type { GameState, Player, ResourceKey } from '../types';
import { country } from '../data/countries';
import CountryFlag from './CountryFlag';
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
 * 지도 위 특화 산업 건물 — 발전 Lv.1~5에 따라 단계별로 자라난다(v8.0).
 * 나라 특화 자원마다 실루엣이 다르고(금융가·농장·발전소·연구소), 단계가 오르면
 * 부속 건물·탑·연기·안테나가 더해진다. 360px 폭에서도 국기·국가명·별 배지와 겹치지 않게
 * 지도 마커 위쪽에만 그린다(아래 CSS의 translate 참고).
 */
function Building({ stage, color, specialty }: { stage: number; color: string; specialty: ResourceKey }) {
  const lv = Math.min(5, Math.max(1, stage));
  const width = 22 + lv * 3.6; // Lv1 26px → Lv5 40px — 단계 차이가 한눈에 보이게 (모바일은 CSS에서 축소)
  // 어두운 외곽선 + 국가색 — 밝은 지도 위에서도 실루엣이 또렷하게 읽힌다
  const body = { fill: color, stroke: '#132a3d', strokeWidth: 1.3, strokeLinejoin: 'round' as const };
  const win = (x: number, y: number, w = 1.8, h = 2.4) => <rect key={`w${x}-${y}`} x={x} y={y} width={w} height={h} fill="#fff" opacity={0.82} />;

  return (
    <svg width={width} height={Math.round((width * 34) / 44)} viewBox="0 0 44 34" aria-hidden>
      <ellipse cx="22" cy="31" rx="16" ry="2" fill="#000" opacity="0.18" />
      <g {...body}>
        {specialty === 'money' && (
          <>
            {/* 금융가 — 중앙 탑이 자라고 좌우에 부속 건물이 붙는다 */}
            {lv >= 3 && <rect x="18.5" y={lv >= 4 ? 6 : 10} width="7" height="14" rx="1" />}
            {lv >= 5 && (
              <>
                <rect x="6" y="18" width="6" height="8" rx="1" />
                <rect x="32" y="18" width="6" height="8" rx="1" />
              </>
            )}
            <path d="M7 22 L22 13.5 L37 22 Z" />
            <rect x="9" y="22" width="26" height="7" rx="1" />
            {lv >= 3 ? win(20.8, 9) : null}
            {lv >= 4 ? [win(20.8, 13), win(20.8, 17)].map((x) => x) : null}
            {lv >= 2 && [13, 19.5, 26].map((x) => <rect key={`c${x}`} x={x} y="23" width="2" height="6" fill="#fff" opacity="0.75" />)}
            {lv >= 5 && <path d="M22 6 L22 2.5" stroke="#fff" strokeWidth="1.2" fill="none" />}
          </>
        )}
        {specialty === 'food' && (
          <>
            {/* 농장 — 곳간과 사일로, 단계가 오르면 사일로가 늘고 이랑이 생긴다 */}
            <rect x="7" y={lv >= 2 ? 19 : 20} width="14" height="11" rx="1" />
            <path d="M5 20 L14 12.5 L23 20 Z" />
            {win(11, 24, 2.4, 4)}
            {lv >= 2 && <rect x="23.5" y={lv >= 4 ? 11 : 15} width="7" height={lv >= 4 ? 15 : 11} rx="3" />}
            {lv >= 3 && <rect x="32" y="18" width="6" height="12" rx="2.6" />}
            {lv >= 4 && win(25, 14, 1.6, 2)}
            {lv >= 5 && (
              <g fill="none" stroke="#fff" strokeWidth="1.1" opacity="0.85">
                <path d="M3 29.5 L3 27" />
                <path d="M6 29.5 L6 27.5" />
                <path d="M9 29.5 L9 27" />
              </g>
            )}
          </>
        )}
        {specialty === 'energy' && (
          <>
            {/* 발전소 — 굴뚝과 연기, 단계가 오르면 설비가 늘어난다 */}
            <rect x={lv >= 3 ? 5 : 7} y="22" width={lv >= 3 ? 26 : 20} height="8" rx="1" />
            <rect x="11" y={lv >= 2 ? 11 : 13} width="4" height="11" rx="0.8" />
            {lv >= 2 && <rect x="18" y="14" width="4" height="8" rx="0.8" />}
            {lv >= 3 && <circle cx="30" cy="19" r="4.6" />}
            {lv >= 4 && (
              <g fill="#fff" opacity="0.55">
                <circle cx="13" cy="8.5" r="1.6" />
                <circle cx="16" cy="6" r="1.2" />
                <circle cx="20" cy="11" r="1.4" />
              </g>
            )}
            {lv >= 5 && (
              <>
                <rect x="24" y="12" width="3.4" height="10" rx="0.8" />
                <path d="M36 22 L36 10" stroke="#fff" strokeWidth="1.2" fill="none" />
              </>
            )}
            {lv >= 3 && win(9, 24, 2, 2.4)}
            {lv >= 3 && win(25, 24, 2, 2.4)}
          </>
        )}
        {specialty === 'tech' && (
          <>
            {/* 연구소 — 돔과 안테나, 단계가 오르면 위성 접시와 고층 탑이 붙는다 */}
            {lv >= 4 && <rect x="16" y={5} width="4.5" height="16" rx="1" />}
            <rect x={lv >= 3 ? 8 : 10} y="21" width={lv >= 3 ? 18 : 16} height="9" rx="1" />
            <path d="M11.5 21 A6.5 6.5 0 0 1 24.5 21" />
            {lv >= 2 && <path d="M18 14.5 L18 8" stroke="#fff" strokeWidth="1.2" fill="none" />}
            {lv >= 3 && <rect x="27" y="23" width="9" height="7" rx="1" />}
            {lv >= 4 && <ellipse cx="31.5" cy="19.5" rx="4.6" ry="2.4" transform="rotate(-18 31.5 19.5)" />}
            {lv >= 5 && (
              <g fill="none" stroke="#fff" strokeWidth="1.1" opacity="0.85">
                <path d="M20.5 5.5 A7 7 0 0 1 24 4" />
                <path d="M22 3.2 A9 9 0 0 1 25.5 2" />
              </g>
            )}
            {win(13, 24, 2, 2.4)}
            {lv >= 3 && win(30, 25, 2, 2.2)}
          </>
        )}
      </g>
    </svg>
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
              <Building stage={m.player.dev} color={m.color} specialty={country(m.player.country).specialty} />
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
                  ⭐{m.player.stars}
                  {rel && rel.score >= 2 ? ' 😊' : rel && rel.score <= -2 ? ' 😠' : ''}
                  {(m.player.allyIds ?? []).length ? ' 🤝' : ''}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
