import { useMemo, useState } from 'react';
import type { CountryId } from '../types';
import { COUNTRIES, DEFAULT_POOL, country } from '../data/countries';
import { createGame } from '../engine/game';
import WorldMap from './WorldMap';
import Modal from './Modal';
import { sfx } from '../audio/sound';

interface Props {
  onStart: (c: CountryId) => void;
  onResume?: () => void;
  hasSave: boolean;
  muted: boolean;
  onToggleMute: () => void;
}

export default function Home({ onStart, onResume, hasSave, muted, onToggleMute }: Props) {
  const [selected, setSelected] = useState<CountryId>('KR');
  const [mode, setMode] = useState<'ai' | 'online'>('ai');
  const [help, setHelp] = useState(false);

  const demo = useMemo(
    () =>
      createGame({
        myCountry: 'KR',
        aiCountries: ['US', 'DE', 'BR'],
        seed: 7,
      }),
    [],
  );

  const def = country(selected);

  return (
    <div className="home">
      <header className="home-hero">
        <span className="eyebrow">Global Diplomacy</span>
        <h1>
          글로벌 <span>디플로마시</span>
        </h1>
        <p>6개국 중 한 나라를 골라, 10라운드의 무역·외교 대전을 치릅니다.</p>
      </header>

      <div className="hero-map" aria-hidden>
        <WorldMap state={demo} />
      </div>

      <section>
        <div className="section-head">
          <h2>내 나라 선택</h2>
          <span className="hint">4개국이 겨룹니다</span>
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
                onClick={() => {
                  sfx.select();
                  setSelected(id);
                }}
              >
                <span className="cc-check">{selected === id ? '✓' : ''}</span>
                <span className="cc-top">
                  <span className="cc-flag">{c.flag}</span>
                  <span className="cc-name">{c.name}</span>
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
            <span>상인형·패권형·실리형 AI 3개국과 대결</span>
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
            <span>4자리 방 코드로 2~4명, 빈 자리는 AI</span>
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
            onStart(selected);
          }}
        >
          {def.flag} {def.name}(으)로 시작
        </button>
      </div>

      <div className="home-foot">
        <span>10라운드 · 행동력 2AP · 자원 4종</span>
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
              <b>행동력 2AP</b> — 내 차례에 두 번 행동합니다. 국내 투자와 외교 모두 1AP.
            </li>
            <li>
              <b>국내 투자</b> — 산업 Lv↑(라운드 생산 증가), 기술 연구 Lv↑(기술·번영도), 시장 매매(변동 시세).
            </li>
            <li>
              <b>외교</b> — 무역(항로 개설·보너스 자금), 동맹(3라운드·관세 면제·공동 방어), 관세(상대 수익↓·신뢰↓),
              해상 봉쇄(자금·기술 소모, 상대 1라운드 차단).
            </li>
            <li>
              <b>번영도</b> — 라운드마다 산업·연구·신뢰도·동맹·보유 자원을 점수로 환산해 쌓입니다.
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
