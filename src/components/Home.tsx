import { useMemo, useState } from 'react';
import type { CountryId } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE, country } from '../data/countries';
import { createGame } from '../engine/game';
import { RULES } from '../data/rules';
import WorldMap from './WorldMap';
import Modal from './Modal';
import CountryFlag from './CountryFlag';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import { sfx } from '../audio/sound';
import { clearSetup, loadSetup, saveSetup } from '../lib/settings';
import { clearMatches, formatMatchDate, loadMatches, type MatchRecord } from '../lib/matchLog';

interface Props {
  onStart: (my: CountryId, rivals: CountryId[], support: boolean, advisor: boolean) => void;
  onOnline: () => void;
  onResume?: () => void;
  hasSave: boolean;
  muted: boolean;
  onToggleMute: () => void;
}

const ORDER = ['money', 'food', 'energy', 'tech'] as const;

function pickRivals(mine: CountryId, count = MATCH_SIZE - 1): CountryId[] {
  const rest = DEFAULT_POOL.filter((c) => c !== mine);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return rest.slice(0, count);
}

/**
 * v9.3 — 타이틀 화면.
 * 설정 폼처럼 보이던 첫인상을 보드게임 표지처럼 바꿨다:
 *  · 세계지도 위에 얹힌 금빛 타이틀과 8개국 국기 띠
 *  · 대전 방식(1인 AI / 온라인)을 맨 위에 큰 카드 두 장으로
 *  · 나라 고르기는 국기 카드 8장 한 줄 + 고른 나라의 능력·생산·시작 자원 카드
 *  · 상대 3개국은 같은 줄에서 눌러 바꾸고, '다시 뽑기'로 한 번에
 *  · 시작 버튼은 화면 아래 고정 도크 (기존과 같은 자리·같은 클래스)
 * 기능(지원 모드·규칙 보기·이어하기·음소거)은 그대로다.
 */
export default function Home({ onStart, onOnline, onResume, hasSave, muted, onToggleMute }: Props) {
  // v9.4 — 지난번에 고른 나라·상대·난이도·방식을 되살린다(없으면 기본값)
  const [last] = useState(() => loadSetup());
  const [selected, setSelected] = useState<CountryId>(last?.country ?? 'KR');
  const [rivals, setRivals] = useState<CountryId[]>(() =>
    last && last.rivals.length === MATCH_SIZE - 1 ? last.rivals : pickRivals(last?.country ?? 'KR'),
  );
  const [mode, setMode] = useState<'ai' | 'online'>(last?.mode ?? 'ai');
  const [help, setHelp] = useState(false);
  const [support, setSupport] = useState(last?.support ?? false);
  /** 최근 20경기 모달 */
  const [matches, setMatches] = useState<MatchRecord[] | null>(null);

  /** 지난 설정 초기화 — 처음 상태(한국·무작위 상대·일반·AI)로 */
  const resetSetup = () => {
    sfx.tap();
    clearSetup();
    setSelected('KR');
    setRivals(pickRivals('KR'));
    setSupport(false);
    setMode('ai');
  };

  const demo = useMemo(() => createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 7 }), []);
  const def = country(selected);
  const total = rivals.length + 1;

  const chooseMine = (id: CountryId) => {
    sfx.select();
    setSelected(id);
    const nextRivals = rivals.filter((r) => r !== id);
    while (nextRivals.length < MATCH_SIZE - 1) {
      const candidates = DEFAULT_POOL.filter((c) => c !== id && !nextRivals.includes(c));
      if (!candidates.length) break;
      nextRivals.push(candidates[Math.floor(Math.random() * candidates.length)]);
    }
    setRivals(nextRivals);
  };

  const toggleRival = (id: CountryId) => {
    sfx.tap();
    if (id === selected) return;
    if (rivals.includes(id)) {
      if (rivals.length <= 1) return;
      setRivals(rivals.filter((r) => r !== id));
      return;
    }
    if (rivals.length >= MATCH_SIZE - 1) setRivals([...rivals.slice(1), id]);
    else setRivals([...rivals, id]);
  };

  return (
    <div className="home home-title">
      <header className="home-hero is-board">
        <div className="hero-art" aria-hidden>
          <WorldMap state={demo} className="hero-map" />
        </div>
        <div className="hero-inner">
          <span className="eyebrow">WORLD DIPLOMACY · 10-ROUND BOARD GAME</span>
          <h1>
            <span className="hero-seal" aria-hidden>
              <UIIcon k="diplomacy" size={26} />
            </span>
            세계 <span>외교 대전</span>
          </h1>
          <p className="hero-sub">4개국 무역·동맹·배신 보드게임</p>
          <div className="hero-flags" aria-hidden>
            {DEFAULT_POOL.map((id) => (
              <span key={id} className="hf">
                <CountryFlag id={id} title={`${COUNTRIES[id].short} 국기`} />
              </span>
            ))}
          </div>
          <p className="hero-line">
            한 턴에 <b>한 가지 행동</b> · {RULES.maxRounds}라운드 완주 · <b>최다 별</b> 승리
          </p>
        </div>
      </header>

      <section className="home-modes">
        <div className="section-head">
          <h2>대전 방식</h2>
          <span className="hint">{RULES.maxRounds}라운드 · 1턴 1행동</span>
        </div>
        <div className="mode-row">
          <button type="button" className={`mode-card ${mode === 'ai' ? 'is-on' : ''}`} onClick={() => { sfx.tap(); setMode('ai'); }}>
            <span className="mode-ico">
              <UIIcon k="compass" size={26} />
            </span>
            <b>1인 AI 대전</b>
            <span>경제형·발전형·경쟁형·외교형 AI 3개국</span>
          </button>
          <button
            type="button"
            className={`mode-card ${mode === 'online' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setMode('online'); }}
          >
            <span className="mode-ico">
              <UIIcon k="diplomacy" size={26} />
            </span>
            <b>온라인 대전</b>
            <span>4자리 방 코드 · 2~4인 교차 턴</span>
          </button>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>내 나라</h2>
          <span className="hint">8개국 · 4개국이 겨룹니다</span>
        </div>
        <div className="country-grid is-pick">
          {DEFAULT_POOL.map((id) => {
            const c = COUNTRIES[id];
            return (
              <button
                key={id}
                type="button"
                className={`country-card is-mini ${selected === id ? 'is-selected' : ''}`}
                style={{ ['--cc' as string]: c.color }}
                onClick={() => chooseMine(id)}
                aria-pressed={selected === id}
                aria-label={`${c.name} 선택`}
              >
                <span className="cc-check">{selected === id ? '✓' : ''}</span>
                <span className="cc-flag">
                  <CountryFlag id={id} title={`${c.short} 국기`} />
                </span>
                <span className="cc-name">{c.short}</span>
                <span className="cc-spec">
                  <ResourceIcon k={c.specialty} size={11} />
                </span>
              </button>
            );
          })}
        </div>

        <div className="country-detail" style={{ ['--cc' as string]: def.color }}>
          <div className="cd-head">
            <span className="cd-flag">
              <CountryFlag id={selected} title={`${def.short} 국기`} />
            </span>
            <div>
              <b>{def.name}</b>
              <em>{def.tagline}</em>
            </div>
            <span className="cd-spec">
              <ResourceIcon k={def.specialty} size={13} /> {def.specialtyLabel}
            </span>
          </div>
          <p className="cd-ability">
            <b>{def.ability}</b> — {def.abilityDetail}
          </p>
          <div className="cd-produce">
            <span className="cd-prod-h">생산</span>
            {ORDER.map((k) => (
              <span key={k} className="hk-item">
                <ResourceIcon k={k} size={12} />
                {def.produce[k]}
              </span>
            ))}
            <span className="cd-prod-h">시작</span>
            {ORDER.map((k) => (
              <span key={`s-${k}`} className="hk-item is-start">
                <ResourceIcon k={k} size={12} />
                {def.start[k]}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>대전 상대 3개국</h2>
          <button type="button" className="btn-quiet small" onClick={() => { sfx.tap(); setRivals(pickRivals(selected)); }}>
            ⟳ 다시 뽑기
          </button>
        </div>
        <div className="rival-row">
          {DEFAULT_POOL.filter((c) => c !== selected).map((id) => {
            const c = COUNTRIES[id];
            const on = rivals.includes(id);
            return (
              <button
                key={id}
                type="button"
                className={`rival ${on ? 'is-on' : ''}`}
                style={{ ['--cc' as string]: c.color }}
                onClick={() => toggleRival(id)}
                aria-pressed={on}
              >
                <span>
                  <CountryFlag id={id} title={`${c.short} 국기`} />
                </span>
                <b>{c.short}</b>
                {on && <i>{rivals.indexOf(id) + 1}</i>}
              </button>
            );
          })}
        </div>
        <p className="tiny-note">
          <CountryFlag id={selected} /> {def.name} +{' '}
          {rivals.map((r) => (
            <CountryFlag key={r} id={r} title={`${COUNTRIES[r].short} 국기`} />
          ))}{' '}
          — {total}개국 대전 · 나라를 눌러 상대를 바꿉니다
        </p>
      </section>

      <section>
        <div className="section-head">
          <h2>난이도</h2>
          <span className="hint">참모 안내는 게임 중 메뉴에서</span>
        </div>
        <div className="support-row">
          <button type="button" className={`support-card ${!support ? 'is-on' : ''}`} onClick={() => { sfx.tap(); setSupport(false); }}>
            <UIIcon k="trophy" size={18} />
            <b>일반</b>
            <em>정석 규칙으로 겨루는 기본 난이도</em>
          </button>
          <button type="button" className={`support-card ${support ? 'is-on' : ''}`} onClick={() => { sfx.tap(); setSupport(true); }}>
            <UIIcon k="aid" size={18} />
            <b>지원 (초보·어린이)</b>
            <em>시작 자금 +30% · 식량 +1 · 발전비 20% 할인</em>
          </button>
        </div>
      </section>

      <div className="home-foot">
        <span>v9.4 · {RULES.maxRounds}라운드 완주 · 1턴 1행동 · 최다 별 승리</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn-quiet" onClick={onToggleMute} aria-label="소리 전환">
            <UIIcon k={muted ? 'mute' : 'sound'} size={16} title={muted ? '소리 꺼짐' : '소리 켜짐'} />
          </button>
          <button type="button" className="btn-quiet" onClick={() => setMatches(loadMatches())}>
            최근 경기
          </button>
          <button type="button" className="btn-quiet" onClick={() => setHelp(true)}>
            규칙
          </button>
        </div>
      </div>
      {last && (
        <p className="home-last">
          지난 설정을 불러왔어요 — {COUNTRIES[last.country].short} · 상대 {last.rivals.length}개국 ·{' '}
          {last.support ? '지원' : '일반'} · {last.mode === 'online' ? '온라인' : '1인 AI'}{' '}
          <button type="button" onClick={resetSetup}>
            초기화
          </button>
        </p>
      )}

      {/* 하단 불투명 도크 — 스크롤되는 카드·안내 문구가 시작 버튼 뒤로 비치지 않는다 */}
      <div className="home-cta">
        {hasSave && onResume && mode === 'ai' && (
          <button type="button" className="btn btn-ghost btn-block" style={{ marginBottom: 8 }} onClick={onResume}>
            ⟳ 진행 중인 게임 이어하기
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            sfx.success();
            // v9.4 — 이번 선택을 다음에도 되살린다
            saveSetup({ mode, country: selected, rivals, support });
            if (mode === 'online') onOnline();
            else onStart(selected, rivals, support, true);
          }}
        >
          {mode === 'online' ? (
            <>
              <UIIcon k="diplomacy" size={17} /> 온라인 대전 시작
            </>
          ) : (
            <>
              <CountryFlag id={selected} className="cta-flag" /> {def.name}(으)로 시작
            </>
          )}
        </button>
      </div>

      {matches && (
        <Modal onClose={() => setMatches(null)} title="최근 20경기">
          <div className="sheet-head">
            <div>
              <h3>최근 20경기</h3>
              <p>이 기기에 남은 기록입니다 — 날짜·방식·국가·순위·칭호.</p>
            </div>
          </div>
          {matches.length ? (
            <div className="match-list">
              {matches.map((m) => (
                <div key={m.id} className="match-row">
                  <span className="mr-top">
                    <span className="mr-date">{formatMatchDate(m.at)}</span>
                    <span className={`mr-mode ${m.mode === 'online' ? 'is-online' : ''}`}>
                      {m.mode === 'online' ? '온라인' : 'AI'}
                    </span>
                    <CountryFlag id={m.country} title={`${COUNTRIES[m.country].short} 국기`} />
                    <b>{COUNTRIES[m.country].short}</b>
                    <span className="mr-rank">
                      {m.rank}위/{m.players}
                    </span>
                    <span className="mr-stars">
                      <ResourceIcon k="star" size={11} />
                      {m.stars}
                    </span>
                  </span>
                  <span className="mr-title">{m.title}</span>
                  <em className="mr-basis">{m.basis}</em>
                </div>
              ))}
            </div>
          ) : (
            <p className="hint-line">아직 기록이 없습니다 — 한 판을 끝내면 여기에 쌓입니다.</p>
          )}
          <div className="sheet-cta is-row">
            {matches.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  clearMatches();
                  setMatches([]);
                }}
              >
                기록 지우기
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setMatches(null)}>
              닫기
            </button>
          </div>
        </Modal>
      )}

      {help && (        <Modal onClose={() => setHelp(false)} title="게임 규칙">
          <div className="sheet-head">
            <div>
              <h3>네 가지 행동, 10라운드 최다 별</h3>
              <p>라운드마다 4개국이 두 번씩 돌아옵니다. 항상 10라운드까지 갑니다.</p>
            </div>
          </div>
          <ul className="rules-list">
            <li>
              <b>턴</b> — 한 턴에 행동 <b>1개</b>(발전·무역·시장·입찰·동맹·원조·패스). 제안은 성공 여부와 무관하게 1턴, 받은 제안에
              응답하는 것만 턴 무료. 4개국이 라운드마다 두 번씩 돌아오고 <b>항상 10라운드 완주</b>.
            </li>
            <li>
              <b>🎯 비밀임무 4장 중 1장</b> — 평화 유지국 ⭐1(무배신+동맹 2) · 다자 협력국 ⭐2(모든 상대와 각 3회 교역+원조 1회) ·{' '}
              <b>균형 발전국 ⭐2</b>(발전 Lv.4 + 종료 시 4종 자원 각 2개) · 산업 강국 ⭐3(Lv.5+계약 1회+특화 8개). 나에게만
              공개되고, <b>🎯</b> 버튼으로 진행을 봅니다.
            </li>
            <li>
              <b>승리</b> — 마지막에 임무와 공개상 3종(경제·무역·원조 1위 각 ⭐+1)까지 더해 <b>최다 별</b>. 별이 같으면 경제력이 높은
              나라가 단독 우승. 별은 발전 ⭐+1/+1/+2/+2 · 신규 교역 +2 · 특별 계약 +3 · 첫 동맹 +1 · 원조 제공 +1(2회) · 유지비
              실패 −1 · 배신 2번째부터 −1 · 임무 +1~3 · 공개상 +1.
            </li>
            <li>
              <b>🏭 발전</b> — Lv.1→5, 비용 💰5/8/11/16 · ⚡2/3/4/6 · 🔬2/3/4/5. 시작 자원만으로는 1턴 발전이 안 되니 무역·시장으로
              재료를 모읍니다. 다음 라운드부터 특화 생산 +1. <b>Lv.3에서 전략 분기</b> — 🏗 경제 성장형(⭐+1·생산 +1) 또는 🌐 국제
              영향력형(⭐+2·생산 없음)을 직접 고릅니다(한 번만).
            </li>
            <li>
              <b>🤝 무역</b> — 새 나라와 처음 실질 교환하면 <b>양국 ⭐+2</b>(3개국까지). 시장은 같은 탭에서 고정가(사기 🌾4 ⚡5 🔬5 /
              팔기 2·3·3), 한 턴에 사기 <b>또는</b> 팔기 한쪽, 라운드 한도 🌾{RULES.market.limit.food} ⚡{RULES.market.limit.energy}{' '}
              🔬{RULES.market.limit.tech}.
            </li>
            <li>
              <b>🏆 입찰</b> — 3·6·9라운드만. 1회 <b>비공개 입찰</b>, 증액·취소 불가, 라운드 끝에 동시 공개. 최다 제출국만 ⭐+3과
              자원 소비, 나머지는 반환. 동률은 수량 → 별이 적은 나라 순.
            </li>
            <li>
              <b>🌍 동맹·배신</b> — 동맹 <b>최대 2개국</b>, 배신 전까지 영구(동맹을 비우는 길은 배신뿐). 체결 즉시·매 라운드 상대 특화 +1(자금 특화 +3),{' '}
              <b>1·2번째 동맹이 같은 값</b>, 첫 동맹은 양국 ⭐+1. 배신은 상대 특화를 탈취(💰8 🌾4 ⚡4 🔬3)하고 2라운드 재동맹
              금지, <b>2번째부터 ⭐−1</b>. 피해국은 1턴을 써서 보복(배신국 특화 생산 −2·2라운드 전 세계 동맹 금지). 10라운드에는
              배신 불가.
            </li>
            <li>
              <b>🎁 원조</b> — <b>동맹국끼리만</b>. 주는 쪽 ⭐+1(제공 2회·요청 2회). 4자원을 섞어 보낼 수 있고{' '}
              <b>환산 가치 {RULES.aid.minValue} 이상</b>이면 됩니다(🌾4·⚡3·🔬3·💰7). 같은 나라와는 마지막 원조에서{' '}
              {RULES.aid.cooldownRounds}라운드 뒤 다시.
            </li>
            <li>
              <b>유지비</b> — 라운드 끝에 정산. R1~2 🌾2 → R3 💰1🌾2 → R5 💰2🌾2🔬1 → R6 ⚡1 추가 → R7 🌾3 → R8 💰3 → R9 ⚡2🔬3 →
              <b>R10 💰3 🌾3 ⚡4 🔬4</b>. 하나라도 모자라면 그 자원은 0이 되고 <b>⭐−1</b>(부족 항목이 여럿이어도 −1).
            </li>
            <li>
              <b>세계 이벤트</b> — 2·5·8라운드에 10종 중 하나(호황·불황·에너지/기술 혁명·보호무역·대풍년·기후 재해·유가 충격·금리
              인상·관광 특수). 그 라운드의 최선 행동이 바뀝니다.
            </li>
            <li>
              <b>나라별 고유 능력(v8.0)</b> — 🇰🇷 기술 2개 이상 수출 무역 💰+1 · 🇺🇸 시장 구매 −1 · 🇨🇳 발전 자금 −1 ·{' '}
              🇩🇪 Lv.2+ 유지비 🔬−1 · 🇧🇷 식량 판매 +1·기후 재해 면제 · 🇸🇦 에너지 계약 수주 💰+3 · 🇦🇺 원조 제공 성사 💰+3 ·{' '}
              🇿🇦 발전 시 ⚡/🔬 선택.
            </li>
            <li>
              <b>지원 모드</b> — 시작 자금 +30% · 매 라운드 식량 +1 · 발전 자금 20% 할인.
            </li>
          </ul>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setHelp(false)}>
            닫기
          </button>
        </Modal>
      )}
    </div>
  );
}
