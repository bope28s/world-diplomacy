import { useMemo, useState } from 'react';
import type { CountryId } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE, country } from '../data/countries';
import { createGame } from '../engine/game';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import WorldMap from './WorldMap';
import Modal from './Modal';
import { sfx } from '../audio/sound';

interface Props {
  onStart: (my: CountryId, rivals: CountryId[], support: boolean, advisor: boolean) => void;
  onOnline: () => void;
  onResume?: () => void;
  hasSave: boolean;
  muted: boolean;
  onToggleMute: () => void;
}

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
        <span className="eyebrow">Little Earth · Turn-based Diplomacy</span>
        <h1>
          작은 <span>지구</span>
        </h1>
        <p className="hero-sub">세계 외교 대전</p>
        <p>
          한 턴에 <b>한 가지 행동</b>. 매 턴 자동으로 다음 나라로 넘어갑니다. <b>⭐20</b>을 먼저 모으면 즉시 승리 —
          무역으로 허기를 채우고, 계약으로 판을 뒤집으세요.
        </p>
      </header>

      <div className="hero-map" aria-hidden>
        <WorldMap state={demo} />
      </div>

      <section>
        <div className="section-head">
          <h2>내 나라 선택</h2>
          <span className="hint">후보 7개국 · 고유 능력 1개</span>
        </div>
        <div className="country-grid">
          {DEFAULT_POOL.map((id) => {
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
                  <span className="cc-flag">{c.flag}</span>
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
        <p className="tiny-note">
          {def.flag} {def.name} — {def.abilityDetail}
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
                <span>{c.flag}</span>
                <b>{c.short}</b>
              </button>
            );
          })}
        </div>
        <p className="tiny-note">
          {def.flag} {def.name} + {rivals.map((r) => COUNTRIES[r].flag).join(' ')} — {total}개국 대전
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
          {mode === 'online' ? '🌐 온라인 대전 시작' : `${def.flag} ${def.name}(으)로 시작`}
        </button>
      </div>

      <div className="home-foot">
        <span>
          {RULES.maxRounds}라운드 · 1턴 1행동 · ⭐{RULES.targetStars} 승리 · 7개국 중 4개국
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

      {help && (
        <Modal onClose={() => setHelp(false)} title="게임 규칙">
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>한 턴 한 행동, ⭐20을 먼저</h3>
              <p>라운드마다 4개국이 두 번씩 돌아옵니다. 최대 10라운드.</p>
            </div>
          </div>
          <ul className="rules-list">
            <li>
              <b>교차 턴</b> — 1턴 1행동. 내 행동이 끝나면 자동으로 다음 나라. 라운드당 국가별 2회(1차·2차 순환),
              시작 나라는 매 라운드 바뀝니다. 아무 행동도 못 하면 <b>패스</b>만 누르세요.
            </li>
            <li>
              <b>승리</b> — ⭐20에 먼저 닿으면 그 라운드 종료 시 즉시 승리. 아니면 10라운드 뒤 비밀 목표(+3)까지
              합산해 최고점. 동점은 공동 우승. 별은 ① 발전 +2 ② 계약 +3~5 ③ 비밀 목표 +3 ④ 식량 유지 실패 −1.
            </li>
            <li>
              <b>6가지 행동 (모두 턴 소모)</b> — 무역(체결 시 최초 제안국만) · 발전 · 계약 입찰(첫 입찰·증액만) ·
              동맹 · 제재 · 시장. <b>무역 제안·역제안·검토는 턴을 쓰지 않습니다.</b> 시장은 자원별 라운드당 1개까지입니다.
            </li>
            <li>
              <b>국가 발전</b> — Lv.1→5. 비용은 💰4→10 · ⚡1→4 · 🔬1→4. 즉시 ⭐+2, 다음 라운드부터 특화 자원 생산 +1.
            </li>
            <li>
              <b>국제 계약</b> — 라운드마다 1건, 최소 입찰 식량·에너지·기술 4개 / 자금 8. 최다 1개국만 수주, 탈락국
              환불. 동률은 별 낮은 나라 → 순환 우선. 입찰분은 라운드 끝까지 잠깁니다.
            </li>
            <li>
              <b>유지비</b> — 라운드 종료 때 식량 3. 부족하면 ⭐−1, 2개 이상 부족하면 ⭐−2. 에너지·기술 유지비는 없습니다.
            </li>
            <li>
              <b>동맹·배신·제재</b> — 동맹은 1개국과 3라운드(첫 무역 턴 무료·제재 완화). 배신하면 적대(😠)가 되고
              상대는 다음 라운드 무료 보복 제재. 제재는 게임당 2회, 상대 시장 매수 +50%·직접 거래 차단.
            </li>
            <li>
              <b>지원 모드</b> — 시작 자금 +30% · 매 라운드 식량 +1 · 발전 자금 20% 할인 · 추천 안내.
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
