import { useMemo, useState } from 'react';
import type { CountryId } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE, country } from '../data/countries';
import { createGame } from '../engine/game';
import { RULES } from '../data/rules';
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

  const demo = useMemo(
    () => createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 7 }),
    [],
  );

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
    if (rivals.length >= MATCH_SIZE - 1) {
      setRivals([...rivals.slice(1), id]);
    } else {
      setRivals([...rivals, id]);
    }
  };

  return (
    <div className="home">
      <header className="home-hero">
        <span className="eyebrow">Little Earth · Global Diplomacy</span>
        <h1>
          작은 <span>지구</span>
        </h1>
        <p className="hero-sub">세계 외교 대전</p>
        <p>7개국 중 4개국이 겨루는 10라운드 무역·외교 대전. 군사전 없이 경제와 외교로만 승부합니다.</p>
      </header>

      <div className="hero-map" aria-hidden>
        <WorldMap state={demo} />
      </div>

      <section>
        <div className="section-head">
          <h2>내 나라 선택</h2>
          <span className="hint">후보 7개국</span>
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
                <span className="cc-tag">{c.specialty} 특화</span>
                <span className="cc-perks">{c.perks.join(' · ')}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>대전 상대 3개국</h2>
          <button
            type="button"
            className="btn-quiet small"
            onClick={() => {
              sfx.tap();
              setRivals(pickRivals(selected));
            }}
          >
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
            onClick={() => {
              sfx.tap();
              setSupport(false);
            }}
          >
            <span className="mode-ico">🎯</span>
            <b>일반</b>
            <span>정석 규칙으로 겨루는 기본 난이도</span>
          </button>
          <button
            type="button"
            className={`mode-card ${support ? 'is-on' : ''}`}
            onClick={() => {
              sfx.tap();
              setSupport(true);
            }}
          >
            <span className="mode-ico">🧸</span>
            <b>지원 (초보·어린이)</b>
            <span>시작 자금 130% · 투자비 80% · 매 라운드 자원 +1</span>
          </button>
        </div>
        <label className="toggle-line">
          <input type="checkbox" checked={advisor} onChange={(e) => setAdvisor(e.target.checked)} />
          <span>외교 참모 한 줄 추천 받기</span>
        </label>
      </section>

      <section>
        <div className="section-head">
          <h2>대전 방식</h2>
        </div>
        <div className="mode-row">
          <button
            type="button"
            className={`mode-card ${mode === 'ai' ? 'is-on' : ''}`}
            onClick={() => {
              sfx.tap();
              setMode('ai');
            }}
          >
            <span className="mode-ico">🤖</span>
            <b>1인 AI 대전</b>
            <span>상인형·패권형·실리형 AI와 대결</span>
          </button>
          <button
            type="button"
            className={`mode-card ${mode === 'online' ? 'is-on' : ''}`}
            onClick={() => {
              sfx.tap();
              setMode('online');
            }}
          >
            <span className="mode-ico">🌐</span>
            <b>온라인 대전</b>
            <span>4자리 방 코드 · 2~4인 실시간</span>
          </button>
        </div>
      </section>

      <div className="home-cta">
        {hasSave && onResume && mode === 'ai' && (
          <button
            type="button"
            className="btn btn-ghost btn-block"
            style={{ marginBottom: 8 }}
            onClick={onResume}
          >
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
          {RULES.maxRounds}라운드 · {RULES.apPerTurn}AP · 7개국 중 4개국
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
              <h3>10라운드, 번영도 최고점이 승리</h3>
              <p>매 라운드 글로벌 이벤트와 생산·유지비 정산이 먼저 일어납니다.</p>
            </div>
          </div>
          <ul className="rules-list">
            <li>
              <b>자원</b> — 💰자금 · 🌾식량 · ⚡에너지 · 🔬기술. 🤝신뢰도는 협상의 밑천, 🏆번영도는 승리 점수.
            </li>
            <li>
              <b>행동력 2AP</b> — 내 차례에 두 번 행동합니다. 국내 투자·외교·원조 모두 1AP.
            </li>
            <li>
              <b>국내 투자</b> — 산업 Lv↑(생산 증가), 기술 연구 Lv↑(기술·번영도), 시장 매매(변동 시세).
            </li>
            <li>
              <b>외교</b> — 무역(수량 흥정·항로 개설), 동맹(3라운드·관세 면제·공동 방어), 관세, 해상 봉쇄.
            </li>
            <li>
              <b>세계 안정도</b> — 관세·봉쇄를 남발하면 떨어지고, 동맹·무역·원조로 오릅니다. 35 이하 세계 불황(전원 감점),
              80 이상 세계 호황(전원 가점).
            </li>
            <li>
              <b>위기 원조</b> — 오일 쇼크·기근 같은 위기 라운드에 자원을 나눠 주면 신뢰도와 안정도가 크게 오릅니다.
            </li>
            <li>
              <b>5라운드 정상회담</b> — 전체 투표로 자유무역(무역 수익↑)과 보호무역(관세 효과↑)을 정합니다.
            </li>
            <li>
              <b>칭호</b> — 종합 우승 외에 경제왕·외교왕·기술왕을 뽑습니다.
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
