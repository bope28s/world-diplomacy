import { useMemo, useState } from 'react';
import type { CountryId, Difficulty } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE, country } from '../data/countries';
import { createGame } from '../engine/game';
import { DIFFICULTY_LABEL, RULES, parseDifficulty } from '../data/rules';
import WorldMap from './WorldMap';
import Modal from './Modal';
import CountryFlag from './CountryFlag';
import ResourceIcon, { UIIcon } from './ResourceIcon';
import RichText from './RichText';
import { sfx } from '../audio/sound';
import { clearSetup, loadSetup, saveSetup } from '../lib/settings';
import { clearMatches, formatMatchDate, loadMatches, type MatchRecord } from '../lib/matchLog';

interface Props {
  onStart: (my: CountryId, rivals: CountryId[], difficulty: Difficulty, advisor: boolean) => void;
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
  // v11.2 — 3단계 난이도. 예전 설정에 difficulty가 없으면 support ? easy : normal
  const [difficulty, setDifficulty] = useState<Difficulty>(() => parseDifficulty(last?.difficulty) ?? (last?.support ? 'easy' : 'normal'));
  /** 최근 20경기 모달 */
  const [matches, setMatches] = useState<MatchRecord[] | null>(null);

  /** 지난 설정 초기화 — 처음 상태(한국·무작위 상대·일반·AI)로 */
  const resetSetup = () => {
    sfx.tap();
    clearSetup();
    setSelected('KR');
    setRivals(pickRivals('KR'));
    setDifficulty('normal');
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
          <WorldMap state={demo} className="hero-map" zoom={false} />
        </div>
        <div className="hero-inner">
          <span className="eyebrow">WORLD DIPLOMACY</span>
          <h1>
            <span className="hero-seal" aria-hidden>
              <UIIcon k="diplomacy" size={28} />
            </span>
            세계 <span>외교 대전</span>
          </h1>
          <p className="hero-sub">4개국 무역·동맹·배신</p>
          <div className="hero-flags" aria-hidden>
            {DEFAULT_POOL.map((id) => (
              <span key={id} className="hf">
                <CountryFlag id={id} title={`${COUNTRIES[id].short} 국기`} />
              </span>
            ))}
          </div>
          <p className="hero-line">
            1턴 1행동 · {RULES.maxRounds}라운드 · <b>최다 별</b> 승리
          </p>
        </div>
      </header>

      <section className="home-modes">
        <div className="section-head">
          <h2>대전 방식</h2>
          <span className="hint">1턴 1행동</span>
        </div>
        <div className="mode-row">
          <button type="button" className={`mode-card ${mode === 'ai' ? 'is-on' : ''}`} onClick={() => { sfx.tap(); setMode('ai'); }}>
            <span className="mode-ico">
              <UIIcon k="compass" size={28} />
            </span>
            <b>1인 AI 대전</b>
            <span>AI 3개국</span>
          </button>
          <button
            type="button"
            className={`mode-card ${mode === 'online' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setMode('online'); }}
          >
            <span className="mode-ico">
              <UIIcon k="diplomacy" size={28} />
            </span>
            <b>온라인 대전</b>
            <span>방 코드 · 2~4인</span>
          </button>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>내 나라</h2>
          <span className="hint">8개국 중 4개국</span>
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
                  <ResourceIcon k={c.specialty} size={14} />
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
              <ResourceIcon k={def.specialty} size={16} /> {def.specialtyLabel}
            </span>
          </div>
          <p className="cd-ability">
            <b>{def.ability}</b>
            {/* v10.3 — 고유 능력을 한눈에 알아보게 한 줄 설명을 함께 보여 준다(자원 표시는 SVG 아이콘) */}
            <span className="cd-ability-detail">
              <RichText text={def.abilityDetail} size={12} />
            </span>
          </p>
          <div className="cd-produce">
            <span className="cd-prod-h">생산</span>
            {ORDER.map((k) => (
              <span key={k} className="hk-item">
                <ResourceIcon k={k} size={15} />
                {def.produce[k]}
              </span>
            ))}
            <span className="cd-prod-h">시작</span>
            {ORDER.map((k) => (
              <span key={`s-${k}`} className="hk-item is-start">
                <ResourceIcon k={k} size={15} />
                {def.start[k]}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>상대 3개국</h2>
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
          <CountryFlag id={selected} /> {def.short} +{' '}
          {rivals.map((r) => (
            <CountryFlag key={r} id={r} title={`${COUNTRIES[r].short} 국기`} />
          ))}{' '}
          · {total}개국 · 눌러서 변경
        </p>
      </section>

      <section>
        <div className="section-head">
          <h2>난이도</h2>
        </div>
        <div className="support-row is-three" role="radiogroup" aria-label="난이도 선택">
          <button
            type="button"
            role="radio"
            aria-checked={difficulty === 'easy'}
            data-diff="easy"
            className={`support-card ${difficulty === 'easy' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setDifficulty('easy'); }}
          >
            <UIIcon k="aid" size={18} />
            <b>쉬움</b>
            <i className="sc-sub">초보·어린이</i>
            <em>자금 +30% · 매 R 식량 +1 · 발전비 −20%</em>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={difficulty === 'normal'}
            data-diff="normal"
            className={`support-card ${difficulty === 'normal' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setDifficulty('normal'); }}
          >
            <UIIcon k="trophy" size={18} />
            <b>보통</b>
            <em>기본 규칙</em>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={difficulty === 'hard'}
            data-diff="hard"
            className={`support-card ${difficulty === 'hard' ? 'is-on' : ''}`}
            onClick={() => { sfx.tap(); setDifficulty('hard'); }}
          >
            <UIIcon k="goal" size={18} />
            <b>어려움</b>
            <i className="sc-sub">고수 도전</i>
            <em>시작 자금 −30% · 초기 식량 −1 · 발전비 +20%</em>
          </button>
        </div>
      </section>

      <div className="home-foot">
        <span>v11.4 · {RULES.maxRounds}라운드 · 1턴 1행동 · 최다 별</span>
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
          지난 설정: {COUNTRIES[last.country].short} · {last.rivals.length}개국 ·{' '}
          {DIFFICULTY_LABEL[parseDifficulty(last.difficulty) ?? (last.support ? 'easy' : 'normal')]} ·{' '}
          {last.mode === 'online' ? '온라인' : 'AI'}{' '}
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
            saveSetup({ mode, country: selected, rivals, difficulty, support: difficulty === 'easy' });
            if (mode === 'online') onOnline();
            else onStart(selected, rivals, difficulty, true);
          }}
        >
          {mode === 'online' ? (
            <>
              <UIIcon k="diplomacy" size={19} /> 온라인 대전 시작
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
              <p>이 기기 기록</p>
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
                      <ResourceIcon k="star" size={14} />
                      {m.stars}
                    </span>
                  </span>
                  <span className="mr-title">{m.title}</span>
                  <em className="mr-basis">{m.basis}</em>
                </div>
              ))}
            </div>
          ) : (
            <p className="hint-line">아직 기록이 없습니다</p>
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

      {help && (
        <Modal onClose={() => setHelp(false)} title="게임 규칙">
          <div className="sheet-head">
            <div>
              <h3>1턴 1행동 · 10라운드 · 최다 별</h3>
              <p>4개국이 라운드마다 2번씩</p>
            </div>
          </div>
          <ul className="rules-list">
            <li>
              <b>턴</b> — 1턴 1행동 · 4개국×2 · 항상 10R
            </li>
            <li>
              <b>🎯 임무</b> — 4장 중 1장 · 종료 때 공개 · ⭐1~3
            </li>
            <li>
              <b>승리</b> — 최다 별 · 동점 경제력 · 공개상 ⭐+1
            </li>
            <li>
              <b>🏭 발전</b> — <RichText text="💰5/8/11/16 ⚡2/3/4/6 🔬2/3/4/5 · Lv.3 분기(경제/외교)" size={14} />
            </li>
            <li>
              <b>🤝 무역</b> — 신규 ⭐+2(3국) · 한도 <RichText text="🌾4 ⚡3 🔬3" size={14} />
            </li>
            <li>
              <b>✨ 황금 항로</b> — 매 R 1쌍 · 제안 성사 <RichText text="💰+1" size={14} />
            </li>
            <li>
              <b>🏆 입찰</b> — R3·6·9 · 비공개 1회 · 최다 ⭐+3
            </li>
            <li>
              <b>🌍 동맹</b> — 2국 · 매 R 특화 +1 · 배신 2회째 ⭐−1
            </li>
            <li>
              <b>🎁 원조</b> — 동맹끼리 ⭐+1(2회) · 가치 7↑ · 3R 쿨
            </li>
            <li>
              <b>유지비</b> — R10 <RichText text="💰3 🌾3 ⚡4 🔬4" size={14} /> · 부족 1~2종 ⭐−1 · 3종+ ⭐−2
            </li>
            <li>
              <b>🎲 이벤트</b> — R2·5·8 · R마다 판 바뀜
            </li>
            <li>
              <b>난이도</b> — <RichText text="쉬움 💰+30% 🌾+1 · 발전 −20% / 어려움 💰−30% 🌾−1 · 발전 +20%" size={14} />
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
