import type { GameState, ResourceKey, Strategy } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL, devStarReward, upkeepFailStar } from '../data/rules';
import {
  alliesOf,
  devCost,
  economyWorth,
  upkeepFor,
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
import { buildingAsset, buildingStage } from '../lib/buildings';
import ResourceIcon from './ResourceIcon';
import RichText from './RichText';

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

const STYLE_LABEL: Record<Strategy, string> = {
  economy: '경제형',
  grow: '발전형',
  rival: '경쟁형',
  diplomacy: '외교형',
  balance: '균형형',
};

const REL_LABEL = { friendly: '우호', neutral: '보통', hostile: '적대' } as const;

/** 발전 단계 → 건물 그림 단계 이름 (v10.2: Lv.1~5 단계마다 다른 건물) */
const STAGE_NAME: Record<1 | 2 | 3 | 4 | 5, string> = { 1: '기초', 2: '성장', 3: '확장', 4: '고도화', 5: '완성' };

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
  // v8.1 — 그 나라의 유지비(독일 Lv.2+ 기술 −1)·4종 전체를 그대로 보여 준다
  const need = upkeepFor(game, p);
  const needText = ORDER.filter((k) => need[k] > 0)
    .map((k) => `${RESOURCE_LABEL[k].icon}${need[k]}`)
    .join(' ');
  const lackText = ORDER.filter((k) => up[k] > 0)
    .map((k) => `${RESOURCE_LABEL[k].icon}${up[k]}`)
    .join(' ');
  /** v11.3 — 부족 자원 수에 따른 실제 별 감점(1~2종 ⭐−1 · 3종 이상 ⭐−2) */
  const starPenText = `⭐−${Math.abs(upkeepFailStar(up.short.length))}`;
  const rel = isMe ? null : relationship(game, game.myId, p.id);
  const allies = alliesOf(game, p);
  const cost = devCost(game, p);
  const canTrade = !isMe && game.phase === 'play';
  const worth = economyWorth(p.res);
  const worthRank =
    [...game.players].sort((a, b) => economyWorth(b.res) - economyWorth(a.res)).findIndex((x) => x.id === p.id) + 1;
  // v9.4 — 지금 발전 단계의 3D 건물과 다음 단계 변화 미리보기
  const stageNow = buildingStage(p.dev);
  const atMax = p.dev >= RULES.dev.max;
  const nextLv = Math.min(RULES.dev.max, p.dev + 1);
  const stageNext = buildingStage(nextLv);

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
            {d.capital} · {d.specialtyLabel} · {d.ability}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      {/* v9.4 — 국가 상세 상단: 지금 건물(3D)과 다음 단계 변화 */}
      <div className="cs-building" aria-label={`${d.name} 발전 단계 건물`}>
        <div className="csb-cell">
          <span className="csb-tag">Lv.{p.dev} 지금</span>
          <img src={buildingAsset(p.country, p.dev)} alt={`${d.short} Lv.${p.dev} 건물`} loading="eager" />
          <em>{STAGE_NAME[stageNow]} 단계</em>
        </div>
        {!atMax ? (
          <>
            <span className="csb-arrow" aria-hidden>
              →
            </span>
            <div className="csb-cell is-next">
              <span className="csb-tag">Lv.{nextLv} 다음</span>
              <img src={buildingAsset(p.country, nextLv)} alt={`${d.short} Lv.${nextLv} 건물`} loading="eager" />
              <em>{stageNext > stageNow ? `${STAGE_NAME[stageNext]} 단계로` : '규모 확대'}</em>
            </div>
          </>
        ) : (
          <div className="csb-done">
            <b>건물 완성</b>
            <span>Lv.{RULES.dev.max} · 더 키울 수 없습니다</span>
          </div>
        )}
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
        <RichText text="환산 💰1 🌾2 ⚡3 🔬3 · 1위 ⭐+1 · 동점 시 우선" size={14} />
      </p>

      <div className="cs-block">
        <div className="cs-h">
          보유 <em>생산 · 환산 {worth}</em>
        </div>
        <div className="cs-res">
          {ORDER.map((k) => (
            <div key={k} className={`cs-res-i ${up[k] > 0 ? 'is-short' : ''}`}>
              <span>
                <ResourceIcon k={k} size={18} />
              </span>
              <b>{p.res[k]}</b>
              <i>({prod[k]})</i>
            </div>
          ))}
        </div>
        <div className={`cs-note ${up.any ? 'is-warn' : ''}`}>
          유지비 <RichText text={needText} size={14} />
          {up.any ? (
            <>
              {' '}
              · 부족 <RichText text={lackText} size={14} /> {starPenText}
            </>
          ) : (
            ' · 충분'
          )}
        </div>
      </div>

      <div className="cs-block">
        <div className="cs-h">무역 수요</div>
        <div className="cs-need">
          <span>
            원하는 자원{' '}
            <b>
              {demand.wants.length ? (
                <RichText
                  text={demand.wants.map((k) => `${RESOURCE_LABEL[k].icon}${RESOURCE_LABEL[k].name}`).join(' ')}
                  size={14}
                />
              ) : (
                '없음'
              )}
            </b>
          </span>
          <span>
            내놓는 자원{' '}
            <b>
              {demand.sells.length ? (
                <RichText
                  text={demand.sells.map((k) => `${RESOURCE_LABEL[k].icon}${RESOURCE_LABEL[k].name}`).join(' ')}
                  size={14}
                />
              ) : (
                '없음'
              )}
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
                  🤝 <CountryFlag id={a.country} /> {country(a.country).short} 동맹 · R{p.allySince?.[a.id] ?? game.round}
                </span>
              ))
            ) : (
              <span className="cs-rel-main">동맹 없음 · 최대 {RULES.alliance.max}국</span>
            )}
            {(p.retaliationChoices ?? []).length > 0 && (
              <span className="cs-rel-warn">
                ⚔️ 보복 기회: {p.retaliationChoices.map((c) => country(playerOf(game, c.betrayerId).country).short).join(' · ')}
              </span>
            )}
            {up.any && (
              <span className="cs-rel-warn">
                ⚠️ 유지비 부족 <RichText text={lackText} size={14} /> · {starPenText}
              </span>
            )}
          </div>
        ) : (
          <div className="cs-rel">
            <span className={`cs-rel-main rel-${rel}`}>
              {rel ? REL_ICON[rel] : ''} {rel ? REL_LABEL[rel] : ''}
            </span>
            {allies.some((a) => a.id === game.myId) && <span className="cs-rel-main">🤝 나와 동맹</span>}
            {allies
              .filter((a) => a.id !== game.myId)
              .map((a) => (
                <span key={a.id} className="cs-rel-main">
                  🤝 <CountryFlag id={a.country} /> {country(a.country).short} 동맹
                </span>
              ))}
            {p.noAllyUntil >= game.round && <span className="cs-rel-warn">재동맹 금지 R{p.noAllyUntil}까지</span>}
            {p.retaliationPenalty && p.retaliationPenalty.round === game.round && (
              <span className="cs-rel-warn">⚔️ 보복: 특화 −{p.retaliationPenalty.amount} (이번 R)</span>
            )}
            {up.any && (
              <span className="cs-rel-warn">
                ⚠️ 유지비 부족 <RichText text={lackText} size={14} /> · {starPenText}
              </span>
            )}
            {p.dev < RULES.dev.max && (
              <span className="cs-rel-dim">
                <RichText text={`다음 발전 💰${cost.money} ⚡${cost.energy} 🔬${cost.tech}`} size={13} />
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
