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
        <p>
          자원은 모자라고, 매 라운드 국제 계약 하나가 걸려 있습니다. 10라운드 뒤 <b>성장 별(⭐)</b>이 가장 많은 나라가
          이깁니다 — 무역으로 살아남고, 계약으로 판을 뒤집으세요.
        </p>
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
            <span>시작 자금 130% · 투자비 80% · 매 라운드 식량 +1</span>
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
          {RULES.maxRounds}라운드 · {RULES.apPerTurn}AP · ⭐ 승부 · 7개국 중 4개국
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
              <b>승리 = 성장 별(⭐)</b> — 별이 오르는 길은 다섯 가지뿐입니다. ① 유지비 충족 +1 (부족 −1) ② 산업
              레벨업 +2 ③ 기술 레벨업 +2 ④ 국제 계약 수주 +3~5 ⑤ 비밀 목표 +5.
            </li>
            <li>
              <b>자원은 모자랍니다</b> — 나라마다 특화 생산만 있고, 매 라운드 <b>라운드가 끝날 때</b> 식량 2~3 ·
              에너지 1~2 · 기술 1을 국민에게 써야 합니다. 부족하면 ⭐-1. 그래서 무역이 필요합니다.
            </li>
            <li>
              <b>행동력 3AP</b> — 무역 제안은 0AP(성사될 때 최초 제안국만 1AP), 계약 입찰 참여 1AP(수정은 0AP),
              투자·연구·시장·동맹·관세·원조 1AP, 해상 봉쇄 2AP.
            </li>
            <li>
              <b>국제 특별 계약</b> — 라운드마다 1건. 가장 많이 입찰한 1개국만 수주하고, 탈락국은 전량 환불. 단
              입찰한 자원은 라운드가 끝날 때까지 잠겨 유지비에 쓸 수 없습니다.
            </li>
            <li>
              <b>협상과 배신</b> — AI는 거절만 하지 않고 "기술 1개 더 얹으면 수락" 식으로 역제안합니다. 동맹은 한
              나라와만 가능하고, 배신하면 자금을 약탈하는 대신 신뢰도 −30 · 안정도 −8, 상대에게 다음 라운드 무료
              보복 관세가 생깁니다(게임당 1회).
            </li>
            <li>
              <b>세계 안정도</b> — 관세·봉쇄 남발로 떨어지고 동맹·무역·원조로 오릅니다. 5라운드 정상회담에서
              자유무역/보호무역을 정합니다.
            </li>
            <li>
              <b>지원 모드(초보·어린이)</b> — 시작 자금 130% · 투자비 80% · 매 라운드 식량 +1, 그리고 참모의 한 줄
              조언이 붙습니다.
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
