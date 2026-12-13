import { useMemo } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { COUNTRY_PATHS, LAND_PATH, MAP_H, MAP_W, projectLonLat } from '../data/worldGeo';
import { relationOf, isAllied, relKey } from '../engine/game';

export interface WorldMapProps {
  state: GameState;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** true면 라벨이 붙은 큰 지도(전체화면) */
  detailed?: boolean;
  tone?: 'bright' | 'dark';
  className?: string;
}

interface Marker {
  player: Player;
  x: number;
  y: number;
  color: string;
  flag: string;
  name: string;
}

function curve(a: [number, number], b: [number, number], bend: number): string {
  const [x1, y1] = a;
  const [x2, y2] = b;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = bend * Math.min(120, len * 0.35);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${(mx + nx * off).toFixed(1)} ${(my + ny * off).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function offsetCurve(a: [number, number], b: [number, number], bend: number, shift: number): string {
  const [x1, y1] = a;
  const [x2, y2] = b;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = bend * Math.min(120, len * 0.35) + shift;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${(mx + nx * off).toFixed(1)} ${(my + ny * off).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export default function WorldMap({
  state,
  selectedId,
  onSelect,
  detailed = false,
  tone = 'bright',
  className,
}: WorldMapProps) {
  const markers = useMemo<Marker[]>(
    () =>
      state.players.map((p) => {
        const def = country(p.country);
        const [x, y] = projectLonLat(def.lon, def.lat);
        return { player: p, x, y, color: def.color, flag: def.flag, name: def.short };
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
        out.push({
          key: relKey(a.player.id, b.player.id),
          a,
          b,
          trade: rel.trade,
          allied,
          tariff: rel.tariff,
          blocked,
        });
      }
    }
    return out;
  }, [markers, state]);

  return (
    <div className={`worldmap tone-${tone} ${detailed ? 'is-detailed' : ''} ${className ?? ''}`}>
      <div className="worldmap-stage">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="worldmap-svg" role="img" aria-label="세계지도">
          <defs>
            <radialGradient id="ocean" cx="50%" cy="38%" r="80%">
              <stop offset="0%" stopColor="var(--sea-1)" />
              <stop offset="65%" stopColor="var(--sea-2)" />
              <stop offset="100%" stopColor="var(--sea-3)" />
            </radialGradient>
            <linearGradient id="landFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--land-1)" />
              <stop offset="100%" stopColor="var(--land-2)" />
            </linearGradient>
            <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3.2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <pattern id="grid" width="55.55" height="55.55" patternUnits="userSpaceOnUse">
              <path d="M55.55 0H0V55.55" fill="none" stroke="var(--grid)" strokeOpacity="0.35" strokeWidth="0.5" />
            </pattern>
          </defs>

          <rect width={MAP_W} height={MAP_H} fill="url(#ocean)" />
          <rect width={MAP_W} height={MAP_H} fill="url(#grid)" opacity="0.7" />
          <path d={LAND_PATH} fill="url(#landFill)" stroke="var(--coast)" strokeWidth="0.6" strokeLinejoin="round" />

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
                strokeWidth={selectedId === p.id ? 1.4 : 0.8}
                strokeOpacity={0.85}
              />
            );
          })}

          {pairs.map((pair) => {
            const a: [number, number] = [pair.a.x, pair.a.y];
            const b: [number, number] = [pair.b.x, pair.b.y];
            return (
              <g key={pair.key}>
                {pair.allied && (
                  <>
                    <path d={offsetCurve(a, b, 0.16, 3)} className="route route-alliance" />
                    <path d={offsetCurve(a, b, 0.16, -3)} className="route route-alliance" />
                  </>
                )}
                {pair.trade && !pair.allied && (
                  <path d={curve(a, b, 0.16)} className="route route-trade" />
                )}
                {pair.tariff > 0 && (
                  <path d={curve(a, b, -0.22)} className={`route route-tariff t${pair.tariff}`} />
                )}
                {pair.blocked && (
                  <path d={curve(a, b, 0.3)} className="route route-blockade" />
                )}
              </g>
            );
          })}
        </svg>

        <div className="worldmap-markers">
          {markers.map((m) => {
            const def = country(m.player.country);
            const isMe = m.player.id === state.myId;
            const left = (m.x / MAP_W) * 100;
            const top = (m.y / MAP_H) * 100;
            return (
              <button
                key={m.player.id}
                type="button"
                className={`marker ${isMe ? 'is-me' : ''} ${selectedId === m.player.id ? 'is-selected' : ''}`}
                style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  ['--mc' as string]: def.color,
                  ['--mdx' as string]: `${def.labelDx ?? 0}px`,
                  ['--mdy' as string]: `${def.labelDy ?? 0}px`,
                }}
                onClick={() => onSelect?.(m.player.id)}
                aria-label={`${def.name} ${m.player.prosperity}점`}
              >
                <span className="marker-dot">
                  <span className="marker-flag">{def.flag}</span>
                </span>
                {detailed && (
                  <span className="marker-tag">
                    <b>{def.short}</b>
                    <em>{def.specialty}</em>
                    <i>🏆 {m.player.prosperity}</i>
                  </span>
                )}
                {!detailed && <span className="marker-score">{m.player.prosperity}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
