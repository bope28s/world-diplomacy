import { useMemo, useState } from 'react';
import type { CountryId } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE, country } from '../data/countries';
import { createGame } from '../engine/game';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import WorldMap from './WorldMap';
import Modal from './Modal';
import CountryFlag from './CountryFlag';
import { sfx } from '../audio/sound';

interface Props {
  onStart: (my: CountryId, rivals: CountryId[], support: boolean, advisor: boolean) => void;
  onOnline: () => void;
  onResume?: () => void;
  hasSave: boolean;
  muted: boolean;
  onToggleMute: () => void;
}

/** 특화 자원별 4그룹 — 💰 자금 · 🌾 식량 · ⚡ 에너지 · 🔬 기술 */
const SPECIALTY_GROUPS = (['money', 'food', 'energy', 'tech'] as const).map((key) => ({
  key,
  icon: RESOURCE_LABEL[key].icon,
  label: RESOURCE_LABEL[key].name,
  ids: DEFAULT_POOL.filter((id) => COUNTRIES[id].specialty === key),
}));

function pickRivals(mine: CountryId, count = MATCH_SIZE - 1): CountryId[] {
  const rest = DEFAULT_POOL.filter((c) => c !== mine);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return rest.slice(0, count);
}

export default function Home({ onStart, onOnline, onResume, hasSave, muted, onToggleMute }: Props) {
  const [selected, setSelected] = useState<CountryId>('KR');
  const [rivals, setRivals] = useState<CountryId[]>(() => pickRivals('KR'));
  const [mode, setMode] = useState<'ai' | 'online'>('ai');
  const [help, setHelp] = useState(false);
  const [support, setSupport] = useState(false);
  const [advisor, setAdvisor] = useState(true);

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
    if (rivals.includes(id)) {
      if (rivals.length <= 1) return;
      setRivals(rivals.filter((r) => r !== id));
      return;
    }
    if (rivals.length >= MATCH_SIZE - 1) setRivals([...rivals.slice(1), id]);
    else setRivals([...rivals, id]);
  };

  return (
    <div className="home">
      <header className="home-hero">
        <span className="eyebrow">WORLD DIPLOMACY · 10-ROUND STRATEGY</span>
        <h1>
          세계 <span>외교 대전</span>
        </h1>
        <p className="hero-sub">4개국 무역·동맹·배신 보드게임</p>
        <p>
          한 턴에 <b>한 가지 행동</b>. 매 턴 자동으로 다음 나라로 넘어갑니다. <b>{RULES.maxRounds}라운드를 꼭 끝까지 완주</b>하고
          <b>최다 별</b>이 승리 — 무역으로 허기를 채우고, 원조로 별을 사고, 계약으로 판을 뒤집으세요.
        </p>
      </header>

      <div className="hero-map" aria-hidden>
        <WorldMap state={demo} />
      </div>

      <section>
        <div className="section-head">
          <h2>내 나라 선택</h2>
          <span className="hint">특화 자원 4그룹 · 후보 {DEFAULT_POOL.length}개국</span>
        </div>
        <div className="country-groups">
          {SPECIALTY_GROUPS.map((g) => (
            <div key={g.key} className="cg">
              <div className="cg-head">
                <b>
                  {g.icon} {g.label}
                </b>
                <em>{g.ids.length}개국</em>
              </div>
              <div className="country-grid">
                {g.ids.map((id) => {
                  const c = COUNTRIES[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`country-card ${selected === id ? 'is-selected' : ''}`}
                      style={{ ['--cc' as string]: c.color }}
                      onClick={() => chooseMine(id)}
                    >
                      <span className="cc-check">{selected === id ? '✓' : ''}</span>
                      <span className="cc-top">
                        <span className="cc-flag">
                          <CountryFlag id={id} title={`${c.short} 국기`} />
                        </span>
                        <span className="cc-name">{c.short}</span>
                      </span>
                      <span className="cc-ability">{c.ability}</span>
                      <span className="cc-produce">
                        {(['money', 'food', 'energy', 'tech'] as const)
                          .map((k) => `${RESOURCE_LABEL[k].icon}${c.produce[k]}`)
                          .join(' ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <p className="tiny-note">
          <CountryFlag id={selected} /> {def.name} — {def.abilityDetail}
        </p>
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
              >
                <span>
                  <CountryFlag id={id} title={`${c.short} 국기`} />
                </span>
                <b>{c.short}</b>
              </button>
            );
          })}
        </div>
        <p className="tiny-note">
          <CountryFlag id={selected} /> {def.name} +{' '}
          {rivals.map((r) => (
            <CountryFlag key={r} id={r} title={`${COUNTRIES[r].short} 국기`} />
          ))}{' '}
          — {total}개국 대전
        </p>
      </section>

      <section>
        <div className="section-head">
          <h2>난이도·도움말</h2>
        </div>
        <div className="mode-row">
          <button
            type="button"
            className={`mode-card ${!support ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setSupport(false); }}
          >
            <span className="mode-ico">🎯</span>
            <b>일반</b>
            <span>정석 규칙으로 겨루는 기본 난이도</span>
          </button>
          <button
            type="button"
            className={`mode-card ${support ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setSupport(true); }}
          >
            <span className="mode-ico">🧸</span>
            <b>지원 (초보·어린이)</b>
            <span>시작 자금 +30% · 식량 +1 · 발전비 20% 할인 · 참모 안내</span>
          </button>
        </div>
        <label className="toggle-line">
          <input type="checkbox" checked={advisor} onChange={(e) => setAdvisor(e.target.checked)} />
          <span>행동 추천(기회비용 포함) 받기</span>
        </label>
      </section>

      <section>
        <div className="section-head">
          <h2>대전 방식</h2>
        </div>
        <div className="mode-row">
          <button type="button" className={`mode-card ${mode === 'ai' ? 'is-on' : ''}`} onClick={() => { sfx.tap(); setMode('ai'); }}>
            <span className="mode-ico">🤖</span>
            <b>1인 AI 대전</b>
            <span>경제형·발전형·경쟁형·외교형 AI</span>
          </button>
          <button
            type="button"
            className={`mode-card ${mode === 'online' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setMode('online'); }}
          >
            <span className="mode-ico">🌐</span>
            <b>온라인 대전</b>
            <span>4자리 방 코드 · 2~4인 교차 턴</span>
          </button>
        </div>
      </section>

      <div className="home-foot">
        <span>
          v7.3 · {RULES.maxRounds}라운드 완주 · 1턴 1행동 · 최다 별 승리
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn-quiet" onClick={onToggleMute} aria-label="소리 전환">
            {muted ? '🔇' : '🔊'}
          </button>
          <button type="button" className="btn-quiet" onClick={() => setHelp(true)}>
            규칙
          </button>
        </div>
      </div>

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
            if (mode === 'online') onOnline();
            else onStart(selected, rivals, support, advisor);
          }}
        >
          {mode === 'online' ? (
            '🌐 온라인 대전 시작'
          ) : (
            <>
              <CountryFlag id={selected} className="cta-flag" /> {def.name}(으)로 시작
            </>
          )}
        </button>
      </div>

      {help && (
        <Modal onClose={() => setHelp(false)} title="게임 규칙">
          <div className="sheet-head">
            <div>
              <h3>네 가지 행동, 10라운드 최다 별</h3>
              <p>라운드마다 4개국이 두 번씩 돌아옵니다. 항상 10라운드까지 갑니다.</p>
            </div>
          </div>
          <ul className="rules-list">
            <li>
              <b>결정 중심 턴</b> — 발전·무역 제안·시장 거래·입찰·동맹 제안·해제·배신·패스는 성공 여부와 무관하게 <b>즉시 1턴</b>을
              씁니다. 받은 제안 응답(수락·거절·역제안 1회)과 정보 확인만 턴 무료.
            </li>
            <li>
              <b>🎯 비밀임무 4장</b> — 게임을 시작하면 모든 나라에 같은 4장이 주어지고 <b>1장을 고릅니다</b>(비공개, 한 번 고르면 변경 불가).
              <b>평화주의자 ⭐1</b>(배신 없이 최종 동맹 2개국) · <b>다자 협력국 ⭐2</b>(모든 상대국과 각 3회 이상 교역 + 원조 제공 1회) ·
              <b>균형 발전국 ⭐2</b>(발전 Lv.4 + 종료 시 4종 자원 모두 3개 이상) · <b>산업 강국 ⭐3</b>(발전 Lv.5 + 계약 1회 이상 +
              특화 자원 8개 이상). 게임이 끝날 때 달성하면 카드의 보상을 받습니다. AI도 자기 성향에 맞는 임무를 고릅니다.
            </li>
            <li>
              <b>승리</b> — <b>조기 종료 없이 항상 10라운드 완주</b>. 마지막에 비밀임무(⭐+1~3)와 공개상 3종까지 합산해
              <b>최다 별</b>이 승리. 최종 별이 같으면 <b>경제력이 높은 나라가 단독 우승</b>, 경제력까지 같을 때만 공동 우승.
              별은 ① 발전 +1/+1/+2/+2(합계 6) ② 신규 교역 +2 ③ 특별 계약 +3 ④ 첫 동맹 +1 ⑤ 🎁 원조 제공 +1(최대 2회)
              ⑥ 배신 2번째부터 −1 ⑦ 유지비 실패 −1(R6부터 4자원) ⑧ 비밀임무 +1~3 ⑨ 공개상 3종(경제·무역·원조 1위) 각 +1.
              상단 <b>🎯</b>로 내 임무 진행을 언제든 확인합니다.
            </li>
            <li>
              <b>💠 경제력</b> — 보유 자원을 시장 매도가로 환산(💰1 🌾2 ⚡3 🔬3). 게임이 끝날 때 합계 1위(동률이면 해당
              국가 모두) ⭐+1. 최종 별 동점이면 이 경제력이 높은 나라가 우승합니다.
            </li>
            <li>
              <b>🏭 발전</b> — Lv.1→5 계단식 난이도. 비용 💰5/8/11/16 · ⚡2/3/4/6 · 🔬2/3/4/5. 시작 자원만으로는
              <b>1턴 발전이 안 되므로</b> 무역·동맹·원조로 재료를 먼저 모아야 합니다. 즉시 별은 Lv.2 +1 · Lv.3 +1 · Lv.4 +2 ·
              Lv.5 +2(합계 최대 ⭐6), 다음 라운드부터 특화 자원 생산 +1.
            </li>
            <li>
              <b>🤝 무역</b> — 새 나라와 최초로 실질 교환하면 <b>양국 ⭐+2</b>(최대 3개국). 누구에게든 제안하면 상대에게
              <b>그 자리에서 협상 창</b>이 뜨고 <b>수락·거절·역제안 1회</b>로 끝납니다(응답은 턴 무료, 응답을 받아야 제안국의
              턴이 넘어감). 국제시장은 같은 메뉴 탭에서 고정가(사기 🌾4 ⚡5 🔬5 / 팔기 2·3·3),
              <b>한 턴에 사기 또는 팔기 한쪽만</b>, 여러 자원을 함께 거래해도 1턴. 라운드 매수·매도 한도는 모두
              🌾{RULES.market.limit.food} · ⚡{RULES.market.limit.energy} · 🔬{RULES.market.limit.tech}개.
            </li>
            <li>
              <b>🏆 입찰</b> — <b>3·6·9라운드에만</b>. 라운드가 시작되면 <b>입찰 공고 팝업</b>이 뜨고, 하단 4버튼 대신 지도 위에
              전용 버튼이 나타납니다. 국가당 1회 <b>비공개 입찰</b>, 증액·취소 불가. 라운드 종료 때 동시 공개, 최다 제출국만 ⭐+3과 자원
              소비, 나머지는 반환. 최소 🌾4 ⚡4 🔬4 💰8. 동률은 ① 수량 → ② 현재 별이 적은 나라 → ③ 턴 순서.
            </li>
            <li>
              <b>🌍 동맹·배신</b> — <b>최대 2개국</b>, <b>배신·해제 전까지 영구</b>. 첫 동맹은 체결 즉시 <b>서로 상대 특화 자원 +1</b>
              (<b>자금 특화인 미국·중국은 +3</b>), 다음 라운드부터 매 라운드 같은 값. <b>두 번째 동맹도 매 라운드 생산 보너스는 같고</b>
              체결 즉시만 절반(자금 2·나머지 1)이며, <b>체결 즉시 보상은 같은 나라와 최초 1회</b>입니다. <b>첫 동맹은 양국 ⭐+1</b>(게임당 1회). AI는 동맹끼리 엮인 삼각 구도를 피하고
              고립국·약자와 손을 잡습니다. 누구에게든 제안하면 즉시 협상 창으로 수락/거절을 받습니다.
              <b>배신</b>은 게임 중 횟수 제한이 없고 상대 특화를 상한까지 탈취(💰자금 <b>8</b> · 🌾식량 <b>4</b> · ⚡에너지{' '}
              <b>4</b> · 🔬기술 <b>3</b>)한 뒤 적대 😠, 2라운드 그 나라와 재동맹 금지(다른 나라와는 가능).{' '}
              <b>1번째 배신은 감점 없음, 2번째부터 매번 ⭐−1</b>. 피해국은 자기 다음 차례에 1턴을 써서 보복하면(자원 되찾기
              없음) 다음 라운드 배신국 특화 생산 −2 · <b>2라운드 전 세계 동맹 금지</b>로 외교 고립시킵니다. 평화 해제는 탈취
              없이 1턴. <b>마지막(10) 라운드에는 배신할 수 없습니다.</b>
            </li>
            <li>
              <b>🎁 원조</b> — 제4의 행동. <b>동맹국끼리만</b> 주고받습니다(미동맹국·배신 직후 2라운드 안의 나라와는 불가).
              <b>원조 제안</b>(내 자원을 주고 나 ⭐+1)과 <b>원조 요청</b>(상대에게 자원을 받고 상대 ⭐+1) 두 가지.
              <b>💰/🌾/⚡/🔬 네 자원을 섞어 한 번에</b> 보낼 수 있고(합계 가치 7 이상·2개 이상, 예: 🌾4 · ⚡3 · 🔬3 · 💰7),
              빠른 선택 버튼은 그 자원만 채우므로 다른 자원에 담아 둔 수량은 그대로 남습니다.
              제공 성공 최대 2회(⭐+2), 요청 성공 최대 2회. <b>같은 나라와는 마지막 원조에서 3라운드가 지나야</b> 다시 주고받을 수
              있습니다(R2에 원조 → R5부터). 제안은 1턴, 응답은 턴 무료.
              AI는 내가 얻는 실질 이익(유지비 방지·발전 가능성)이 자기 이익보다 크면 선두의 원조도 받아들입니다.
            </li>
            <li>
              <b>유지비</b> — 라운드 종료 때 정산합니다. <b>R1~2 🌾2 → R3 🌾2·💰1 → R4 🌾2·💰2 → R5 🌾2·💰2·🔬1 →
              R6 🌾2·💰2·🔬1·⚡1 → R7 🌾3·💰2·🔬1·⚡1 → R8 🌾3·💰3·🔬1·⚡1 → R9 🌾3·💰3·🔬3·⚡2 → R10 🌾3·💰3·🔬4·⚡4</b>.
              하나라도 부족하면 그 자원은 0으로 차감되고 이번 라운드 <b>⭐−1</b>(부족 항목이 여러 개여도 −1). 자원 바를 누르면
              자원별 보유·생산·이번/다음 라운드 유지비를 볼 수 있습니다.
            </li>
            <li>
              <b>세계 이벤트</b> — <b>2·5·8라운드</b>에만, 이벤트당 효과 1개(대풍년·오일쇼크·금리인상 등). 팝업 없이 속보로만.
            </li>
            <li>
              <b>지원 모드</b> — 시작 자금 +30% · 매 라운드 식량 +1 · 발전 자금 20% 할인 · 무역 유리/보통/불리 안내.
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
