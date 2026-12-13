import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import { applyAction, endTurn, myPlayer, type Action } from '../engine/game';
import WorldMap from './WorldMap';
import DomesticSheet from './DomesticSheet';
import CountrySheet from './CountrySheet';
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
  const [toast, setToast] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [roundModal, setRoundModal] = useState<{ round: number; prevRound: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [showIntro, setShowIntro] = useState(true);
  const lastRound = useRef(0);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (game.round !== lastRound.current) {
      lastRound.current = game.round;
      if (game.round > 1) setRoundModal({ round: game.round, prevRound: game.round - 1 });
      else setShowIntro(true);
    }
  }, [game.round]);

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
    setGame(result.state);
    if (result.message) showToast(result.message);
    if (result.message) sfx.success();
  };

  const finishTurn = () => {
    const finished = endTurn(game);
    setGame(finished);
    sfx.event();
  };

  const proposals = useMemo(
    () => game.proposals.filter((p) => p.toId === game.myId || p.fromId === game.myId),
    [game.proposals, game.myId],
  );
  const incoming = proposals.find((p) => p.toId === game.myId);
  const target: Player | undefined = targetId ? game.players.find((p) => p.id === targetId) : undefined;

  if (game.phase === 'finished') {
    return <ResultScreen game={game} onRestart={onExit} />;
  }

  const event = game.event;
  const recent = game.log.slice(-6).reverse();

  return (
    <div className="game">
      <div className="game-top">
        <div className="round-badge">
          <b>
            R{game.round}
            <span className="dim"> / {game.maxRounds}</span>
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
        <div className="res-row">
          {RES_ORDER.map((r) => (
            <span key={r} className="res">
              <span>{RESOURCE_LABEL[r].icon}</span>
              <b>{me.res[r]}</b>
            </span>
          ))}
        </div>
      </div>

      <div className="map-zone">
        <div className="map-tools">
          <button type="button" className="btn-quiet small" onClick={() => setMapOpen(true)}>
            ⤢ 크게 보기
          </button>
        </div>
        <WorldMap state={game} onSelect={setTargetId} />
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

      <div className="action-bar">
        <button type="button" className="btn btn-ghost" onClick={() => setDomesticOpen(true)}>
          🏭 국내 투자
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setDiplomacyOpen(true)}>
          🤝 외교
        </button>
        <button type="button" className="btn btn-end" onClick={finishTurn}>
          턴 종료
        </button>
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
              <p>국가를 고르면 무역·동맹·관세·봉쇄를 제안할 수 있습니다.</p>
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
            <WorldMap state={game} detailed onSelect={(id) => { setMapOpen(false); setTargetId(id); }} />
          </div>
        </Modal>
      )}

      {incoming && (
        <ProposalModal
          state={game}
          proposalId={incoming.id}
          onAction={(a) => {
            runAction(a);
          }}
        />
      )}

      {(roundModal || showIntro) && (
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
      <h3 style={{ marginTop: 6 }}>
        {proposal.kind === 'alliance' ? '🤝 동맹 제안' : '🔁 무역 제안'}
      </h3>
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
