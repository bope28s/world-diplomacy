import type { GameState, ResourceKey, Strategy } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward, upkeepForRound } from '../data/rules';
import {
  alliesOf,
  devCost,
  economyWorth,
  upkeepGap,
  playerOf,
  productionOf,
  rankInfo,
  relationship,
  REL_ICON,
  tradeDemand,
} from '../engine/game';
import Modal from './Modal';
import CountryFlag from './CountryFlag';

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

const STYLE_LABEL: Record<Strategy, string> = {
  economy: '경제형',
  grow: '발전형',
  rival: '경쟁형',
  diplomacy: '외교형',
  balance: '균형형',
};

const REL_LABEL = { friendly: '우호', neutral: '보통', hostile: '적대' } as const;

/** 받침 유무에 따라 조사를 고른다 (브라질과 / 사우디와) */
function particle(word: string, withFinal: string, withoutFinal: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return withoutFinal;
  return (code - 0xac00) % 28 === 0 ? withoutFinal : withFinal;
}

/** 국가 카드·지도를 눌렀을 때 — 전황·보유 자원·수요·관계를 한 장에서 본다. */
export default function CountrySheet({
  game,
  targetId,
  onClose,
  onTrade,
}: {
  game: GameState;
  targetId: string;
  onClose: () => void;
  onTrade: (id: string) => void;
}) {
  const p = playerOf(game, targetId);
  const d = country(p.country);
  const isMe = p.id === game.myId;
  const info = rankInfo(game, p.id);
  const prod = game.production[p.id] ?? productionOf(game, p);
  const demand = tradeDemand(game, p);
  const up = upkeepGap(game, p);
  const need = upkeepForRound(game.round);
  const rel = isMe ? null : relationship(game, game.myId, p.id);
  const allies = alliesOf(game, p);
  const cost = devCost(game, p);
  const canTrade = !isMe && game.phase === 'play';
  const worth = economyWorth(p.res);
  const worthRank =
    [...game.players].sort((a, b) => economyWorth(b.res) - economyWorth(a.res)).findIndex((x) => x.id === p.id) + 1;

  return (
    <Modal onClose={onClose} title={`${d.name} 전황`} center={false}>
      <div className="sheet-head">
        <div>
          <h3>
            <CountryFlag id={p.country} className="cs-flag" /> {d.name}
            {isMe && <em className="cs-me">내 국가</em>}
            {!isMe && p.isAI && <em className="cs-tag">{STYLE_LABEL[p.style]}</em>}
          </h3>
          <p>
            {d.capital} · 특화 {RESOURCE_LABEL[d.specialty].icon} {d.specialtyLabel} · {d.ability}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <div className="cs-stats">
        <div className="cs-stat">
          <span>★ 별</span>
          <b>{p.stars}</b>
          <em>
            {info.rank}위{info.rank === 1 || info.gap === 0 ? '' : ` · −${info.gap}`}
          </em>
        </div>
        <div className="cs-stat">
          <span>🏭 발전</span>
          <b>
            Lv{p.dev}
            {p.branchChoice && <i className="cs-branch">{p.branchChoice === 'influence' ? ' 🌐' : ' 🏗'}</i>}
          </b>
          <em>
            {p.dev >= RULES.dev.max
              ? '최대'
              : p.dev + 1 === 3
                ? `다음 ⭐+1 · 분기`
                : `다음 ⭐+${devStarReward(p.dev + 1)}`}
          </em>
        </div>
        <div className="cs-stat">
          <span>🏆 수주</span>
          <b>{p.stats.contracts}</b>
          <em>무역 {p.stats.tradeSuccess}</em>
        </div>
        <div className="cs-stat is-econ">
          <span>💠 경제력</span>
          <b>{worth}</b>
          <em>{worthRank}위</em>
        </div>
      </div>
      <p className="cs-econ-note">
        💠 경제력 = 자원 환산(💰1 🌾2 ⚡3 🔬3). 게임 종료 때 1위(동률이면 모두) ⭐+1, 최종 별 동점이면 경제력 우선.
      </p>

      <div className="cs-block">
        <div className="cs-h">
          보유 자원 <em>괄호는 생산 · 환산 {worth}점</em>
        </div>
        <div className="cs-res">
          {ORDER.map((k) => (
            <div key={k} className={`cs-res-i ${(k === 'food' && up.food > 0) || (k === 'money' && up.money > 0) ? 'is-short' : ''}`}>
              <span>{RESOURCE_LABEL[k].icon}</span>
              <b>{p.res[k]}</b>
              <i>({prod[k]})</i>
            </div>
          ))}
        </div>
        <div className={`cs-note ${up.any ? 'is-warn' : ''}`}>
          유지비 🌾{need.food}
          {need.money ? ` + 💰${need.money}` : ''} — 라운드 종료 때 차감
          {up.any
            ? ` · ${[up.food ? `🌾${up.food}` : '', up.money ? `💰${up.money}` : ''].filter(Boolean).join(' ')} 부족해 ⭐−1`
            : ' · 지금이면 충분'}
        </div>
      </div>

      <div className="cs-block">
        <div className="cs-h">무역 수요</div>
        <div className="cs-need">
          <span>
            원하는 자원{' '}
            <b>
              {demand.wants.length
                ? demand.wants.map((k) => `${RESOURCE_LABEL[k].icon}${RESOURCE_LABEL[k].name}`).join(' ')
                : '없음'}
            </b>
          </span>
          <span>
            내놓는 자원{' '}
            <b>
              {demand.sells.length
                ? demand.sells.map((k) => `${RESOURCE_LABEL[k].icon}${RESOURCE_LABEL[k].name}`).join(' ')
                : '없음'}
            </b>
          </span>
        </div>
      </div>

      <div className="cs-block">
        <div className="cs-h">관계 · 동맹</div>
        {isMe ? (
          <div className="cs-rel">
            {allies.length ? (
              allies.map((a) => (
                <span key={a.id} className="cs-rel-main">
                  🤝 <CountryFlag id={a.country} /> {country(a.country).short}와 동맹 (R{p.allySince?.[a.id] ?? game.round} 체결)
                </span>
              ))
            ) : (
              <span className="cs-rel-main">아직 동맹 없음 · 최대 {RULES.alliance.max}개국</span>
            )}
            {(p.retaliationChoices ?? []).length > 0 && (
              <span className="cs-rel-warn">
                ⚔️ {p.retaliationChoices.map((c) => country(playerOf(game, c.betrayerId).country).short).join(' · ')}에 대한 보복
                기회가 남아 있습니다
              </span>
            )}
            {up.any && (
              <span className="cs-rel-warn">
                ⚠️ 유지비 부족 {[up.food ? `🌾${up.food}` : '', up.money ? `💰${up.money}` : ''].filter(Boolean).join(' ')} — 라운드 종료 시 ⭐−1
              </span>
            )}
          </div>
        ) : (
          <div className="cs-rel">
            <span className={`cs-rel-main rel-${rel}`}>
              {rel ? REL_ICON[rel] : ''} {rel ? REL_LABEL[rel] : ''}
            </span>
            {allies.some((a) => a.id === game.myId) && <span className="cs-rel-main">🤝 나와 동맹 중</span>}
            {allies
              .filter((a) => a.id !== game.myId)
              .map((a) => (
                <span key={a.id} className="cs-rel-main">
                  🤝 <CountryFlag id={a.country} /> {country(a.country).short}와 동맹 중
                </span>
              ))}
            {p.noAllyUntil >= game.round && <span className="cs-rel-warn">재동맹 금지 R{p.noAllyUntil}까지</span>}
            {p.retaliationPenalty && p.retaliationPenalty.round === game.round && (
              <span className="cs-rel-warn">⚔️ 보복으로 특화 생산 −{p.retaliationPenalty.amount} (이번 라운드)</span>
            )}
            {up.any && (
              <span className="cs-rel-warn">
                ⚠️ 유지비 부족 {[up.food ? `🌾${up.food}` : '', up.money ? `💰${up.money}` : ''].filter(Boolean).join(' ')} — 라운드 종료 시 ⭐−1
              </span>
            )}
            {p.dev < RULES.dev.max && (
              <span className="cs-rel-dim">
                다음 발전 비용 💰{cost.money} ⚡{cost.energy} 🔬{cost.tech}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="row" style={{ marginTop: 12 }}>
        {canTrade && (
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => onTrade(p.id)}>
            🤝 {d.short}
            {particle(d.short, '과', '와')} 무역
          </button>
        )}
        <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
