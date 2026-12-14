import { useMemo } from 'react';
import type { GameState, Player } from '../types';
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

function Building({ stage, color }: { stage: number; color: string }) {
  return (
    <svg width={32} height={28} viewBox="0 0 32 28" aria-hidden>
      <ellipse cx="16" cy="26" rx="12" ry="1.9" fill="#000" opacity="0.2" />
      <g stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round">
        {stage === 1 && (
          <>
            <rect x="10" y="14" width="13" height="10" rx="1.6" fill={color} />
            <path d="M8 14 L16.5 6.5 L25 14 Z" fill={color} />
            <rect x="14.5" y="18" width="4" height="6" fill="#fff" opacity="0.85" />
          </>
        )}
        {stage === 2 && (
          <>
            <rect x="3" y="15" width="12" height="9" rx="1.4" fill={color} />
            <path d="M2 15 L9 8.5 L16 15 Z" fill={color} />
            <rect x="15" y="10" width="7" height="14" rx="1.4" fill={color} />
            <rect x="23" y="16" width="7" height="8" rx="1.4" fill={color} />
            <rect x="17" y="12.5" width="2.2" height="3" fill="#fff" opacity="0.8" />
            <rect x="6" y="18" width="3" height="3" fill="#fff" opacity="0.8" />
          </>
        )}
        {stage >= 3 && (
          <>
            <rect x="2" y="16" width="28" height="8" rx="1.6" fill={color} />
            <rect x="5" y="6" width="6" height="11" rx="1.4" fill={color} />
            <rect x="13" y="9" width="6" height="8" rx="1.4" fill={color} />
            <rect x="21" y="11" width="6" height="6" rx="1.2" fill={color} />
            <path d="M8 3 L8 6 M8 3 L12 3" stroke={color} strokeWidth="1.6" fill="none" />
            <rect x="6" y="18" width="3" height="2.6" fill="#fff" opacity="0.85" />
            <rect x="14" y="18" width="3" height="2.6" fill="#fff" opacity="0.85" />
            <rect x="22" y="18" width="3" height="2.6" fill="#fff" opacity="0.85" />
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
              <Building stage={m.player.dev >= 4 ? 3 : m.player.dev >= 3 ? 2 : 1} color={m.color} />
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
