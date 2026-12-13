import { useMemo } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { COUNTRY_PATHS, projectLonLat } from '../data/worldGeo';
import { contractLeader, isAllied, relKey, relationOf, upkeepLines } from '../engine/game';

/**
 * 일러스트 배경(public/images/world-map.webp)과 벡터 좌표계를 맞춘 보정값.
 * scripts/calibrate-map.py 로 원본 대륙 윤곽과 이미지의 겹침(IoU)을 최대화해 구했다.
 */
export const MAP_BG_W = 1600;
export const MAP_BG_H = 667;
export const MAP_VB_H = 417; // 1000 × 417 (배경과 같은 2.4:1)
const FIT = { sx: 0.98, sy: 0.98, ox: -50, oy: 20 };
const K = MAP_VB_H / 389;

/** 경도·위도 → 배경 이미지 위 좌표(0~1000, 0~417) */
export function projectOnMap(lon: number, lat: number): [number, number] {
  const [x, y] = projectLonLat(lon, lat);
  return [x * FIT.sx + FIT.ox, (y * FIT.sy + FIT.oy) * K];
}

export interface WorldMapProps {
  state: GameState;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  detailed?: boolean;
  tone?: 'bright' | 'dark';
  className?: string;
  stability?: number;
  tradeFx?: { key: number; a: string; b: string } | null;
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
    <svg width={30} height={26} viewBox="0 0 30 26" aria-hidden>
      <defs>
        <linearGradient id={`bg-${stage}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.08" />
        </linearGradient>
      </defs>
      <ellipse cx="15" cy="24.4" rx="11" ry="1.8" fill={(color as string) ?? '#000'} opacity="0.22" />
      <g stroke="#ffffff" strokeWidth="1.1" strokeLinejoin="round">
        {stage === 1 && (
          <>
            <rect x="9" y="13" width="13" height="10" rx="1.6" fill={color} />
            <path d="M7 13 L15.5 6 L24 13 Z" fill={color} />
            <rect x="9" y="13" width="13" height="10" rx="1.6" fill={`url(#bg-${stage})`} stroke="none" />
            <rect x="13.5" y="17" width="4" height="6" fill="#fff" opacity="0.85" />
          </>
        )}
        {stage === 2 && (
          <>
            <rect x="3" y="14" width="11" height="9" rx="1.4" fill={color} />
            <path d="M2 14 L8.5 8 L15 14 Z" fill={color} />
            <rect x="14" y="10" width="7" height="13" rx="1.4" fill={color} />
            <rect x="22" y="15" width="6" height="8" rx="1.4" fill={color} />
            <rect x="3" y="14" width="18" height="9" rx="1.4" fill={`url(#bg-${stage})`} stroke="none" />
            <rect x="16.5" y="12.5" width="2" height="3" fill="#fff" opacity="0.8" />
            <rect x="6" y="17" width="3" height="3" fill="#fff" opacity="0.8" />
          </>
        )}
        {stage === 3 && (
          <>
            <rect x="2" y="15" width="26" height="8" rx="1.6" fill={color} />
            <rect x="4" y="5" width="6" height="11" rx="1.4" fill={color} />
            <rect x="12" y="8" width="6" height="8" rx="1.4" fill={color} />
            <path d="M9 2 L9 5 M9 2 L13 2" stroke={color} strokeWidth="1.6" fill="none" />
            <rect x="20" y="10" width="6" height="6" rx="1.2" fill={color} />
            <rect x="2" y="15" width="26" height="8" rx="1.6" fill={`url(#bg-${stage})`} stroke="none" />
            <rect x="6" y="17" width="3" height="2.6" fill="#fff" opacity="0.85" />
            <rect x="13.5" y="17" width="3" height="2.6" fill="#fff" opacity="0.85" />
            <rect x="21.5" y="17" width="3" height="2.6" fill="#fff" opacity="0.85" />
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
  tone = 'bright',
  className,
  stability,
  tradeFx,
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

  const pairs = useMemo(() => {
    const out: {
      key: string;
      a: Marker;
      b: Marker;
      trade: boolean;
      allied: boolean;
      tariff: number;
      blocked: boolean;
    }[] = [];
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        const rel = relationOf(state, a.player.id, b.player.id);
        const allied = isAllied(state, a.player.id, b.player.id);
        const blocked = rel.blockedUntil >= state.round;
        if (!rel.trade && !allied && !rel.tariff && !blocked) continue;
        out.push({ key: relKey(a.player.id, b.player.id), a, b, trade: rel.trade, allied, tariff: rel.tariff, blocked });
      }
    }
    return out;
  }, [markers, state]);

  // 가까운 마커가 겹치지 않도록 살짝 밀어 낸다(지도 좌표 1000×417 기준).
  const laidOut = useMemo(() => {
    const pts = markers.map((m) => ({ ...m, ox: 0, oy: 0 }));
    const MIN = 78;
    for (let iter = 0; iter < 6; iter += 1) {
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
    return pts;
  }, [markers]);

  const lead = contractLeader(state);
  const stageOf = (p: Player) => {
    const lv = Math.max(p.industry, p.research);
    return lv >= 4 ? 3 : lv >= 3 ? 2 : 1;
  };

  return (
    <div className={`worldmap tone-${tone} ${detailed ? 'is-detailed' : ''} ${className ?? ''}`}>
      <div
        className={`worldmap-stage ${stability !== undefined && stability >= 80 ? 'boom' : stability !== undefined && stability <= 35 ? 'bust' : ''}`}
      >
        <div
          className="map-bg"
          style={{ backgroundImage: `url('/images/world-map.webp')` }}
          aria-hidden
        />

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
                  fillOpacity={selectedId === p.id ? 0.5 : 0.26}
                  stroke={def.color}
                  strokeWidth={selectedId === p.id ? 1.4 : 0.7}
                  strokeOpacity={0.7}
                />
              );
            })}
          </g>

          {pairs.map((pair) => {
            const a: [number, number] = [pair.a.x, pair.a.y];
            const b: [number, number] = [pair.b.x, pair.b.y];
            return (
              <g key={pair.key}>
                {pair.allied && (
                  <>
                    <path d={curve(a, b, 0.16, 3)} className="route route-alliance" />
                    <path d={curve(a, b, 0.16, -3)} className="route route-alliance" />
                  </>
                )}
                {pair.trade && !pair.allied && <path d={curve(a, b, 0.16)} className="route route-trade" />}
                {pair.tariff > 0 && <path d={curve(a, b, -0.22)} className={`route route-tariff t${pair.tariff}`} />}
                {pair.blocked && <path d={curve(a, b, 0.3)} className="route route-blockade" />}
              </g>
            );
          })}

          {tradeFx &&
            (() => {
              const a = laidOut.find((m) => m.player.id === tradeFx.a);
              const b = laidOut.find((m) => m.player.id === tradeFx.b);
              if (!a || !b) return null;
              return (
                <g key={tradeFx.key}>
                  <text className="ship" textAnchor="middle" dy="4">
                    🚢
                    <animateMotion dur="0.9s" fill="freeze" path={curve([a.x, a.y], [b.x, b.y], 0.16)} />
                  </text>
                </g>
              );
            })()}
        </svg>

        {stability !== undefined && (stability >= 80 || stability <= 35) && (
          <div className={`map-tint ${stability >= 80 ? 'boom' : 'bust'}`} aria-hidden />
        )}

        <div className="worldmap-markers">
          {laidOut.map((m) => (
            <div
              key={`b-${m.player.id}`}
              className="building"
              style={{
                left: `${((m.x + m.ox) / 1000) * 100}%`,
                top: `${((m.y + m.oy) / MAP_VB_H) * 100}%`,
              }}
              aria-hidden
            >
              <Building stage={stageOf(m.player)} color={m.color} />
            </div>
          ))}

          {laidOut.map((m) => {
            const def = country(m.player.country);
            const isMe = m.player.id === state.myId;
            const isLead = lead?.id === m.player.id;
            const lacking = upkeepLines(state, m.player).some((l) => l.short > 0);
            return (
              <button
                key={m.player.id}
                type="button"
                className={`marker ${isMe ? 'is-me' : ''} ${selectedId === m.player.id ? 'is-selected' : ''} ${isLead ? 'is-contract-lead' : ''}`}
                style={{
                  left: `${((m.x + m.ox) / 1000) * 100}%`,
                  top: `${((m.y + m.oy) / MAP_VB_H) * 100}%`,
                  ['--mc' as string]: def.color,
                  ['--mdx' as string]: `${detailed ? (def.labelDx ?? 0) : 0}px`,
                  ['--mdy' as string]: `${detailed ? (def.labelDy ?? 0) : 0}px`,
                }}
                onClick={() => onSelect?.(m.player.id)}
                aria-label={`${def.name} 별 ${m.player.stars}`}
              >
                <span className="marker-dot">
                  <span className="marker-flag">{def.flag}</span>
                  {isLead && <span className="marker-contract">📜</span>}
                  {lacking && <span className="marker-warn">!</span>}
                </span>
                {detailed ? (
                  <span className="marker-tag">
                    <b>{def.short}</b>
                    <em>{def.specialty}</em>
                    <i>⭐ {m.player.stars}</i>
                  </span>
                ) : (
                  <span className="marker-score">⭐{m.player.stars}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
