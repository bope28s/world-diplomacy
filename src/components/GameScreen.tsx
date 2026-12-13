import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, Player, SummitChoice } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import { advisorTip, applyAction, endTurn, myPlayer, type Action } from '../engine/game';
import { goalDef } from '../data/goals';
import WorldMap from './WorldMap';
import DomesticSheet from './DomesticSheet';
import CountrySheet from './CountrySheet';
import DiplomacyBoard from './DiplomacyBoard';
import Modal from './Modal';
import ResultScreen from './ResultScreen';
import { sfx } from '../audio/sound';
import { RES_ORDER } from '../lib/format';

interface Props {
  game: GameState;
  setGame: (g: GameState) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
}

export default function GameScreen({ game, setGame, onExit, muted, onToggleMute }: Props) {
  const me = myPlayer(game);
  const [domesticOpen, setDomesticOpen] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [roundModal, setRoundModal] = useState<{ round: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const [summitDismissed, setSummitDismissed] = useState<number | null>(null);
  const [tradeFx, setTradeFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [floats, setFloats] = useState<{ id: number; icon: string; n: number }[]>([]);
  const lastRound = useRef(0);
  const timer = useRef<number | null>(null);
  const prevRes = useRef(me.res);

  useEffect(() => {
    if (game.round !== lastRound.current) {
      const prev = prevRes.current;
      const gained = RES_ORDER.map((r) => ({ r, d: me.res[r] - (prev[r] ?? 0) })).filter((x) => x.d > 0);
      prevRes.current = me.res;
      if (gained.length && game.round > 1) {
        setFloats(gained.map((g, i) => ({ id: Date.now() + i, icon: RESOURCE_LABEL[g.r].icon, n: g.d })));
        window.setTimeout(() => setFloats([]), 1600);
      }
      lastRound.current = game.round;
      if (game.round > 1) setRoundModal({ round: game.round });
      else setShowIntro(true);
    }
    prevRes.current = me.res;
  }, [game.round, me]);

  const lastTier = useRef<'boom' | 'bust' | 'normal'>('normal');
  useEffect(() => {
    const tier = game.stability >= RULES.stability.boomAt ? 'boom' : game.stability <= RULES.stability.bustAt ? 'bust' : 'normal';
    if (tier !== lastTier.current) {
      if (tier === 'boom') sfx.boom();
      if (tier === 'bust') sfx.bust();
      lastTier.current = tier;
    }
  }, [game.stability]);

  useEffect(() => {
    if (game.phase === 'summit') sfx.summit();
  }, [game.phase]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2200);
  };

  const runAction = (a: Action) => {
    const result = applyAction(game, a);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    if (a.type === 'trade' && result.ok) {
      setTradeFx({ key: Date.now(), a: game.myId, b: a.target });
      window.setTimeout(() => setTradeFx(null), 1100);
    }
    setGame(result.state);
    if (result.message) {
      showToast(result.message);
      sfx.success();
    }
  };

  const finishTurn = () => {
    if (game.phase === 'summit') {
      showToast('정상회담 표결을 먼저 마쳐 주세요.');
      return;
    }
    setGame(endTurn(game));
    sfx.event();
  };

  const incoming = useMemo(() => game.proposals.find((p) => p.toId === game.myId), [game.proposals, game.myId]);
  const target: Player | undefined = targetId ? game.players.find((p) => p.id === targetId) : undefined;

  if (game.phase === 'finished') {
    return <ResultScreen game={game} onRestart={onExit} />;
  }

  const event = game.event;
  const recent = game.log.slice(-6).reverse();
  const stability = Math.round(game.stability);
  const stState = stability >= RULES.stability.boomAt ? '호황' : stability <= RULES.stability.bustAt ? '불황' : '보통';
  const summitOpen = game.phase === 'summit' || (!!game.summit?.resolved && summitDismissed !== game.round);
  const phaseIsAction = game.phase === 'action';
  const isMyTurn = game.activeId === game.myId;

  return (
    <div className="game">
      <div className="game-top">
        <div className="round-badge">
          <b>
            R{game.round}
            <span> / {game.maxRounds}</span>
          </b>
          <span>ROUND</span>
        </div>
        {event && (
          <div className="event-chip" title={event.detail}>
            <span>{event.icon}</span>
            <b>{event.title}</b>
          </div>
        )}
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          {muted ? '🔇' : '🔊'}
        </button>
        <button type="button" className="icon-btn" onClick={() => setMenuOpen(true)} aria-label="메뉴">
          ☰
        </button>
      </div>

      <div className="hud">
        <div className="hud-me">
          <span className="hud-flag">{country(me.country).flag}</span>
          <span className="hud-name">
            <b>{country(me.country).name}</b>
            <span>
              {country(me.country).specialty} 특화 · 🏆 {me.prosperity} · 🤝 {Math.round(me.trust)}
            </span>
          </span>
          <span className="ap" aria-label={`행동력 ${me.ap}`}>
            <i className={me.ap >= 1 ? '' : 'used'} />
            <i className={me.ap >= 2 ? '' : 'used'} />
            {me.ap} AP
          </span>
        </div>
        <div className={`stability is-${stState === '호황' ? 'boom' : stState === '불황' ? 'bust' : 'normal'}`}>
          <span>🌍 세계 안정도</span>
          <span className="bar">
            <i style={{ width: `${stability}%` }} />
          </span>
          <b>{stability}</b>
          <span className="st-state">{stState}</span>
        </div>
        {game.forecast && (
          <div className="forecast-line">
            <span>📈 다음 라운드 예보</span>
            <b>
              {RESOURCE_LABEL[game.forecast.resource].icon} {RESOURCE_LABEL[game.forecast.resource].name}{' '}
              {game.forecast.direction === 'up' ? '상승' : '하락'} 예상
            </b>
            <span className="dim">적중률 {Math.round(RULES.forecast.accuracy * 100)}%</span>
          </div>
        )}
      </div>

      {me.advisor && phaseIsAction && (
        <div className="advisor-line">
          <span>🧭</span>
          <span>
            <b>참모</b> · {advisorTip(game, me)}
          </span>
        </div>
      )}

      <div className="map-zone">
        <div className="map-tools">
          <div className="left">
            <button type="button" className="map-pill" onClick={() => setBoardOpen(true)}>
              🗺️ 외교 관계도
            </button>
          </div>
          <button type="button" className="map-pill" onClick={() => setMapOpen(true)}>
            ⤢ 크게 보기
          </button>
        </div>
        <div className="map-frame">
          <WorldMap state={game} onSelect={setTargetId} stability={game.stability} tradeFx={tradeFx} />
        </div>
        <div className="map-legend">
          <span>
            <i className="lg lg-trade" /> 무역
          </span>
          <span>
            <i className="lg lg-alliance" /> 동맹
          </span>
          <span>
            <i className="lg lg-tariff" /> 관세
          </span>
          <span>
            <i className="lg lg-blockade" /> 봉쇄
          </span>
        </div>
      </div>

      <div className="players-strip">
        {game.players.map((p) => {
          const d = country(p.country);
          const isMe = p.id === game.myId;
          return (
            <button
              key={p.id}
              type="button"
              className={`pchip ${isMe ? 'is-me' : ''}`}
              onClick={() => setTargetId(p.id)}
            >
              <span className="pflag">{d.flag}</span>
              <span className="pmeta">
                <b>{d.short}</b>
                <span>
                  🏆{p.prosperity} · 🤝{Math.round(p.trust)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="log-line">{recent[0]?.text ?? '라운드가 시작되었습니다.'}</div>

      <div className="bottom-panel">
        <div className="res-row">
          {RES_ORDER.map((r) => (
            <span key={r} className={`res ${r === 'money' ? 'key' : ''}`}>
              <span>{RESOURCE_LABEL[r].icon}</span>
              <b>{me.res[r]}</b>
            </span>
          ))}
          <span className="res trust">
            <span>🤝</span>
            <b>{Math.round(me.trust)}</b>
          </span>
        </div>

      <div className="action-bar">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!isMyTurn || !phaseIsAction}
          onClick={() => setDomesticOpen(true)}
        >
          <span className="ab-ico">🏭</span>국내 투자
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!isMyTurn || !phaseIsAction}
          onClick={() => setDiplomacyOpen(true)}
        >
          <span className="ab-ico">🤝</span>{isMyTurn ? '외교' : '상대 차례'}
        </button>
        <button type="button" className="btn btn-end" disabled={!isMyTurn || !phaseIsAction} onClick={finishTurn}>
          턴 종료
        </button>
      </div>
      </div>

      {domesticOpen && (
        <DomesticSheet state={game} me={me} onAction={runAction} onClose={() => setDomesticOpen(false)} />
      )}

      {diplomacyOpen && (
        <Modal onClose={() => setDiplomacyOpen(false)} center={false} title="외교">
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>어느 나라와 협상할까요?</h3>
              <p>무역·동맹·관세·봉쇄·원조를 제안할 수 있습니다.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setDiplomacyOpen(false)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="pick-list">
            {game.players
              .filter((p) => p.id !== game.myId)
              .map((p) => {
                const d = country(p.country);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="pick"
                    onClick={() => {
                      sfx.tap();
                      setDiplomacyOpen(false);
                      setTargetId(p.id);
                    }}
                  >
                    <span className="pflag">{d.flag}</span>
                    <span className="pmain">
                      <b>{d.name}</b>
                      <span>
                        🏆{p.prosperity} · 🤝{Math.round(p.trust)} · {d.specialty} 특화
                      </span>
                    </span>
                    <span className="pgo">›</span>
                  </button>
                );
              })}
          </div>
          <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => { setDiplomacyOpen(false); setBoardOpen(true); }}>
            🗺️ 외교 관계도 열기
          </button>
        </Modal>
      )}

      {target && (
        <CountrySheet
          state={game}
          me={me}
          targetId={target.id}
          onAction={runAction}
          onClose={() => setTargetId(null)}
        />
      )}

      {boardOpen && <DiplomacyBoard state={game} onClose={() => setBoardOpen(false)} />}

      {mapOpen && (
        <Modal onClose={() => setMapOpen(false)} title="세계지도">
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>세계지도</h3>
              <p>국가를 눌러 외교를 시작하세요.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setMapOpen(false)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="bigmap">
            <WorldMap
              state={game}
              detailed
              onSelect={(id) => {
                setMapOpen(false);
                setTargetId(id);
              }}
            />
          </div>
        </Modal>
      )}

      {incoming && <ProposalModal state={game} proposalId={incoming.id} onAction={runAction} />}

      {summitOpen && (
        <SummitModal
          state={game}
          onVote={(choice) => runAction({ type: 'summitVote', choice })}
          onClose={() => setSummitDismissed(game.round)}
        />
      )}

      {(roundModal || showIntro) && !summitOpen && !incoming && game.phase !== 'goal' && game.phase !== 'emergency' && game.phase !== 'summit' && (
        <Modal
          onClose={() => {
            setRoundModal(null);
            setShowIntro(false);
          }}
          title="라운드"
        >
          <div className="round-intro">
            <span className="eyebrow">Round {game.round}</span>
            <h3>
              {event?.icon} {event?.title}
            </h3>
            <p>{event?.detail}</p>
            <div className="prices">
              {RES_ORDER.map((r) => (
                <span key={r} className="chip">
                  {RESOURCE_LABEL[r].icon} {game.prices[r].toFixed(2)}
                </span>
              ))}
            </div>
            {recent.length > 0 && (
              <div className="log-box">
                {recent.slice(0, 5).map((l, i) => (
                  <p key={i}>
                    <span className="dim">R{l.round}</span> {l.text}
                  </p>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                setRoundModal(null);
                setShowIntro(false);
              }}
            >
              시작하기
            </button>
          </div>
        </Modal>
      )}

      {menuOpen && (
        <Modal onClose={() => setMenuOpen(false)} title="메뉴">
          <h3>잠시 멈추기</h3>
          <p>진행 상황은 이 기기에 저장됩니다. 나갔다가 이어할 수 있어요.</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setMenuOpen(false)}>
              계속하기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => {
                setMenuOpen(false);
                onExit();
              }}
            >
              홈으로
            </button>
          </div>
        </Modal>
      )}

      {game.phase === 'goal' && (
        <Modal onClose={() => {}} title="비밀 목표">
          <span className="eyebrow">Secret Objective</span>
          <h3 style={{ marginTop: 6 }}>🎯 이번 판의 비밀 목표를 고르세요</h3>
          <p>둘 중 하나를 고릅니다. 다른 나라에는 공개되지 않고, 게임이 끝나면 전원에게 공개되며 달성 시 보너스 점수를 받습니다.</p>
          <div style={{ marginTop: 12 }}>
            {me.goals.map((gid) => {
              const g = goalDef(gid);
              if (!g) return null;
              return (
                <button
                  key={gid}
                  type="button"
                  className="goal-card"
                  onClick={() => {
                    sfx.select();
                    runAction({ type: 'setGoal', goal: g.id });
                  }}
                >
                  <b>{g.label}</b>
                  <span>{g.hint}</span>
                  <span className="gbonus">달성 +{g.bonus}점</span>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {game.phase === 'emergency' && game.emergency && (
        <Modal onClose={() => {}} title="긴급 정상회담">
          <span className="eyebrow">Emergency Summit</span>
          <h3 style={{ marginTop: 6 }}>🚨 세계 경제가 흔들립니다</h3>
          <p>
            안정도가 20 이하로 떨어졌습니다. 4개국 중 3개국이 찬성하면 모든 관세·봉쇄를 풀고, 각국이 자금{' '}
            {RULES.stability.emergencyShare}을 분담해 안정도를 {RULES.stability.emergencyRestore}까지 회복합니다.
          </p>
          {game.emergency.resolved === null ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ flex: 1 }}
                onClick={() => runAction({ type: 'emergencyVote', approve: false })}
              >
                반대
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1.2 }}
                onClick={() => runAction({ type: 'emergencyVote', approve: true })}
              >
                찬성 (구제 동참)
              </button>
            </div>
          ) : (
            <>
              <div className="proposal-box">
                <div className="pb-row">
                  <span>결과</span>
                  <b>{game.emergency.resolved ? '가결 — 관세·봉쇄 해제' : '부결 — 현상 유지'}</b>
                </div>
              </div>
              <p className="tiny-note">표결이 끝나면 자동으로 게임이 이어집니다.</p>
            </>
          )}
        </Modal>
      )}

      {floats.map((f, i) => (
        <div key={f.id} className="float-gain" style={{ right: `${18 + i * 54}px`, bottom: '132px' }}>
          {f.icon} +{f.n}
        </div>
      ))}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function ProposalModal({
  state,
  proposalId,
  onAction,
}: {
  state: GameState;
  proposalId: string;
  onAction: (a: Action) => void;
}) {
  const proposal = state.proposals.find((p) => p.id === proposalId);
  if (!proposal) return null;
  const from = state.players.find((p) => p.id === proposal.fromId);
  if (!from) return null;
  const def = country(from.country);
  return (
    <Modal onClose={() => onAction({ type: 'reject', proposalId })} title="외교 제안">
      <span className="eyebrow">{def.name}의 제안</span>
      <h3 style={{ marginTop: 6 }}>{proposal.kind === 'alliance' ? '🤝 동맹 제안' : '🔁 무역 제안'}</h3>
      <p>{proposal.note}</p>
      {proposal.kind === 'trade' && (
        <div className="proposal-box">
          <div className="pb-row">
            <span>내가 받는 것</span>
            <b>
              {Object.entries(proposal.give).map(([k, v]) => (
                <span key={k}>
                  {RESOURCE_LABEL[k as keyof typeof RESOURCE_LABEL]?.icon} {v}{' '}
                </span>
              ))}
            </b>
          </div>
          <div className="pb-row">
            <span>내가 주는 것</span>
            <b>
              {Object.entries(proposal.want).map(([k, v]) => (
                <span key={k}>
                  {RESOURCE_LABEL[k as keyof typeof RESOURCE_LABEL]?.icon} {v}{' '}
                </span>
              ))}
            </b>
          </div>
        </div>
      )}
      {proposal.kind === 'alliance' && (
        <p className="small muted">
          {RULES.allianceRounds}라운드 동안 관세 면제와 번영도 보너스, 봉쇄 공동 방어를 받습니다.
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ flex: 1 }}
          onClick={() => onAction({ type: 'reject', proposalId })}
        >
          거절
        </button>
        <button
          type="button"
          className="btn btn-primary"
          style={{ flex: 1 }}
          onClick={() => onAction({ type: 'accept', proposalId })}
        >
          수락
        </button>
      </div>
    </Modal>
  );
}

function SummitModal({
  state,
  onVote,
  onClose,
}: {
  state: GameState;
  onVote: (c: SummitChoice) => void;
  onClose: () => void;
}) {
  const summit = state.summit;
  if (!summit) return null;
  const votes = summit.votes ?? {};
  const myVote = votes[state.myId];
  const resolved = summit.resolved;

  return (
    <Modal onClose={resolved ? onClose : () => {}} title="세계 정상회담">
      <span className="eyebrow">Round {RULES.summitRound} · 세계 정상회담</span>
      <h3 style={{ marginTop: 6 }}>🌐 앞으로의 무역 질서를 정합니다</h3>
      <p>4개국의 표로 결정됩니다. 다수결이 이후 라운드의 무역 수익과 관세 효과를 바꿉니다.</p>

      {!resolved ? (
        <>
          <button
            type="button"
            className="option"
            style={{ marginTop: 12 }}
            disabled={!!myVote}
            onClick={() => onVote('free')}
          >
            <span className="oico">🕊️</span>
            <span className="omain">
              <b>자유무역 {myVote === 'free' ? '· 투표함' : ''}</b>
              <span>모든 나라 무역 수익 +{RULES.summit.freeRouteBonus}, 세계 안정도 +{RULES.stability.summitFree}</span>
            </span>
          </button>
          <button type="button" className="option" disabled={!!myVote} onClick={() => onVote('protect')}>
            <span className="oico">🛡️</span>
            <span className="omain">
              <b>보호무역 {myVote === 'protect' ? '· 투표함' : ''}</b>
              <span>관세 효과 +{Math.round(RULES.summit.protectTariffBonus * 100)}%, 무역 수익 −1, 안정도 {RULES.stability.summitProtect}</span>
            </span>
          </button>
          <p className="tiny-note">표가 모이면 자동으로 개표됩니다.</p>
        </>
      ) : (
        <>
          <div className="proposal-box" style={{ marginTop: 12 }}>
            <div className="pb-row">
              <span>결과</span>
              <b>{resolved === 'free' ? '🕊️ 자유무역' : '🛡️ 보호무역'}</b>
            </div>
            <div className="pb-row">
              <span>표</span>
              <b>
                자유 {Object.values(votes).filter((v) => v === 'free').length} · 보호{' '}
                {Object.values(votes).filter((v) => v === 'protect').length}
              </b>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
            회담장 나가기
          </button>
        </>
      )}
    </Modal>
  );
}
