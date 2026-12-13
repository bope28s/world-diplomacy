import { useEffect, useRef, useState } from 'react';
import type { Action, GameState, Player } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import {
  applyAction,
  contractLeader,
  devCost,
  foodGap,
  myPlayer,
  playerOf,
  rankInfo,
  starRank,
} from '../engine/game';
import { goalDef } from '../data/goals';
import WorldMap from './WorldMap';
import Modal from './Modal';
import ResultScreen from './ResultScreen';
import { AllianceSheet, ContractSheet, DevSheet, MarketSheet, SanctionSheet, TradeSheet } from './ActionSheets';
import { sfx } from '../audio/sound';

interface Props {
  game: GameState;
  setGame: (g: GameState) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  online?: { code: string; mine: boolean };
}

type Sheet = null | 'trade' | 'dev' | 'contract' | 'alliance' | 'sanction' | 'market' | 'news' | 'star' | 'menu';

const RES_ORDER = ['money', 'food', 'energy', 'tech'] as const;

export default function GameScreen({ game, setGame, onExit, muted, onToggleMute, online }: Props) {
  const me = myPlayer(game);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tradeTarget, setTradeTarget] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tradeFx, setTradeFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [starFloat, setStarFloat] = useState<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSeen, setReportSeen] = useState(0);
  const timer = useRef<number | null>(null);
  const prevStars = useRef(me.stars);
  const prevRound = useRef(game.round);
  const prevSerial = useRef(game.turnSerial);

  const showToast = (msg: string) => {
    setToast(msg);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2400);
  };

  useEffect(() => {
    if (me.stars !== prevStars.current) {
      const d = me.stars - prevStars.current;
      if (d !== 0) {
        setStarFloat(d);
        window.setTimeout(() => setStarFloat(null), 1600);
      }
      prevStars.current = me.stars;
    }
  }, [me.stars]);

  useEffect(() => {
    if (game.round !== prevRound.current) {
      prevRound.current = game.round;
      setReportOpen(false);
      sfx.event();
    }
  }, [game.round]);

  // 다른 나라의 무역이 성사되면 지도에 배가 지나간다
  useEffect(() => {
    if (game.turnSerial === prevSerial.current) return;
    prevSerial.current = game.turnSerial;
    const latest = game.news[game.news.length - 1];
    if (!latest || latest.tone !== 'good') return;
    const match = game.players.filter((p) => latest.text.includes(country(p.country).short));
    if (latest.text.includes('↔') && match.length >= 2) {
      setTradeFx({ key: Date.now(), a: match[0].id, b: match[1].id });
      window.setTimeout(() => setTradeFx(null), 1000);
    }
  }, [game.news, game.players, game.turnSerial]);

  if (game.phase === 'finished') {
    return <ResultScreen game={game} onRestart={onExit} />;
  }

  const info = rankInfo(game, game.myId);
  const myTurn = game.activeId === game.myId && game.phase === 'play';
  const active = game.players.find((p) => p.id === game.activeId);
  const gap = foodGap(game, me);
  const lead = contractLeader(game);
  const myBid = game.contract.bids[game.myId] ?? 0;
  const incoming = game.proposals.filter((p) => p.toId === game.myId);
  const actionNo = Math.floor(game.turnIndex / Math.max(1, game.players.length)) + 1;
  const latestNews = game.news[game.news.length - 1];
  const report = game.roundReport;
  const showReport = !!report && report.round < game.round && reportSeen !== report.round;
  const humans = game.players.filter((p) => !p.isAI);
  const isOnline = humans.length > 1;
  const event = game.event;

  const run = (a: Action) => {
    const result = applyAction(game, a, game.myId);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    const turnChanged = result.state.activeId !== game.activeId || result.state.round !== game.round;
    setGame(result.state);
    if (result.message) {
      showToast(result.message);
      if (!/거절|부족|막혔|없습니다/.test(result.message)) sfx.success();
    }
    if ((a.type === 'tradeOffer' || a.type === 'tradeAccept' || a.type === 'tradeCounter') && result.state.players.some((p) => p.id !== game.myId)) {
      const partner =
        a.type === 'tradeOffer' ? a.target : game.proposals.find((p) => p.id === (a as { proposalId: string }).proposalId)?.fromId;
      if (partner) {
        setTradeFx({ key: Date.now(), a: game.myId, b: partner });
        window.setTimeout(() => setTradeFx(null), 1000);
      }
    }
    if (a.type === 'dev' || a.type === 'contractBid' || a.type === 'market' || a.type === 'sanction' || a.type === 'betray' || a.type === 'allianceOffer') {
      setSheet(null);
    }
    if (turnChanged && sheet === 'trade') setSheet(null);
  };

  const openTrade = (target?: string) => {
    setTradeTarget(target ?? null);
    setSheet('trade');
  };

  return (
    <div className="bd">
      <header className="bd-top">
        <div className="bd-id">
          <span>{country(me.country).flag}</span>
          <b>{country(me.country).short}</b>
          <em>내 나라</em>
        </div>
        <div className="bd-round">
          <b>R{game.round}</b>
          <span>/{game.maxRounds}</span>
        </div>
        <button type="button" className="bd-stars" onClick={() => setSheet('star')} aria-label="내 별 내역">
          <b>⭐ {me.stars}</b>
          <span>/{game.targetStars}</span>
          <em>{info.rank === 1 ? '1위' : `${info.rank}위 · 선두 −${info.gap}`}</em>
        </button>
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          {muted ? '🔇' : '🔊'}
        </button>
        <button type="button" className="icon-btn" onClick={() => setSheet('menu')} aria-label="메뉴">
          ☰
        </button>
      </header>

      <div className="bd-rank">
        {starRank(game).map((p, i) => {
          const d = country(p.country);
          const isMe = p.id === game.myId;
          const isActive = p.id === game.activeId;
          return (
            <div
              key={p.id}
              className={`bc ${isMe ? 'is-me' : ''} ${isActive ? 'is-active' : ''} ${i === 0 ? 'is-first' : ''}`}
              style={{ ['--cc' as string]: d.color }}
            >
              <span className="bc-n">{i === 0 ? '👑' : i + 1}</span>
              <span className="bc-flag">{d.flag}</span>
              <span className="bc-main2">
                <b>{d.short}</b>
                <span>⭐{p.stars} · Lv{p.dev}</span>
              </span>
              {isActive && <i className="bc-turn">{isMe ? '내 차례' : '차례'}</i>}
              {foodGap(game, p) > 0 && <i className="bc-warn">!</i>}
            </div>
          );
        })}
      </div>

      <button type="button" className="bd-contract" onClick={() => setSheet('contract')}>
        <span className="bc-ico">{game.contract.icon}</span>
        <span className="bc-main">
          <b>{game.contract.title}</b>
          <span>
            {RESOURCE_LABEL[game.contract.resource].icon} 최소 {game.contract.minBid}개 · 수주 <em>⭐+{game.contract.reward}</em>
          </span>
        </span>
        <span className="bc-lead">
          {lead ? (
            <>
              <b>
                {country(playerOf(game, lead.id).country).flag} {country(playerOf(game, lead.id).country).short} {lead.qty}
              </b>
              <em>{lead.id === game.myId ? '내가 선두' : myBid ? `내 ${myBid}개` : '입찰 참여 →'}</em>
            </>
          ) : (
            <em>첫 입찰을 노려라</em>
          )}
        </span>
      </button>

      <button type="button" className="bd-news" onClick={() => setSheet('news')}>
        <span className="bn-live">📡 속보</span>
        {event && <span className="bn-ev">{event.icon}</span>}
        <span className="bn-text">{latestNews ? latestNews.text : '아직 속보가 없습니다.'}</span>
      </button>

      {showReport && report && (
        <div className={`bd-report ${reportOpen ? 'is-open' : ''}`}>
          <button
            type="button"
            className="br-head"
            onClick={() => {
              setReportOpen((v) => !v);
              setReportSeen(report.round);
            }}
          >
            <span>📋 R{report.round} 정산</span>
            <b>{report.lines[0] ?? '특이사항 없음'}</b>
            <em>
              내 ⭐{report.starDelta[game.myId] >= 0 ? '+' : ''}
              {report.starDelta[game.myId] ?? 0}
            </em>
          </button>
          {reportOpen && (
            <div className="br-lines">
              {report.lines.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bd-res">
        {RES_ORDER.map((k) => (
          <div key={k} className={`brs ${k === 'food' && gap > 0 ? 'is-short' : ''} ${k === 'money' ? 'is-money' : ''}`}>
            <span>{RESOURCE_LABEL[k].icon}</span>
            <b>{me.res[k]}</b>
            {me.locked[k] > 0 && <i className="lock">🔒{me.locked[k]}</i>}
            {k === 'food' && gap > 0 && <em className="short">−{gap}</em>}
          </div>
        ))}
        <div className="brs-dev">
          <span>🏭</span>
          <b>Lv{me.dev}</b>
        </div>
      </div>

      <div className="bd-map">
        <WorldMap state={game} onSelect={(id) => openTrade(id)} tradeFx={tradeFx} />
        <div className="bd-legend">
          <span>
            <i className="blg lg-ally" /> 동맹
          </span>
          <span>
            <i className="blg lg-sanction" /> 제재
          </span>
          <span className="lg-hint">나라를 누르면 무역</span>
        </div>
      </div>

      <div className="bd-feed">
        <div className="bf-brief">
          {event && (
            <div className="bf-ev">
              {event.icon} <b>{event.title}</b> {event.detail}
            </div>
          )}
          <div className="bf-ct">
            {game.contract.icon} <b>{game.contract.title}</b> {game.contract.detail}
          </div>
        </div>
        <div className="bf-order">
          <div className="bfo-head">
            이번 라운드 순서 <em>1차 · 2차 순환</em>
          </div>
          {[0, 1].map((cycle) => (
            <div key={cycle} className="bfo-grid">
              {game.turnOrder.slice(cycle * game.players.length, (cycle + 1) * game.players.length).map((id, i) => {
                const idx = cycle * game.players.length + i;
                const p = playerOf(game, id);
                const state = idx === game.turnIndex ? 'now' : idx < game.turnIndex ? 'done' : '';
                return (
                  <span key={`${id}-${idx}`} className={`bfo-cell is-${state} ${id === game.myId ? 'is-me' : ''}`}>
                    <i>{country(p.country).flag}</i>
                    <b>{country(p.country).short}</b>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <div className="bf-board">
          <div className="bfo-head">전황</div>
          {starRank(game).map((p) => {
            const d = country(p.country);
            const ally = p.allyId && p.allyUntil >= game.round ? p.allyId : null;
            return (
              <div key={p.id} className={`bfb-row ${p.id === game.myId ? 'is-me' : ''}`}>
                <span className="bfb-flag">{d.flag}</span>
                <b>{d.short}</b>
                <em>⭐{p.stars}</em>
                <em>Lv{p.dev}</em>
                <em className={foodGap(game, p) > 0 ? 'bad' : ''}>🌾{p.res.food}</em>
                <em>{ally ? `🤝${country(playerOf(game, ally).country).short}` : ''}</em>
              </div>
            );
          })}
        </div>
        <div className="bf-head">📜 외교 피드</div>
        {game.log
          .filter((l) => ['trade', 'alliance', 'sanction', 'betray', 'dev', 'contract', 'event', 'result', 'market'].includes(l.kind))
          .slice(-4)
          .reverse()
          .map((l, i) => (
            <div key={i} className={`bf-row kind-${l.kind}`}>
              <span className="bf-r">R{l.round}</span>
              <span className="bf-t">{l.text}</span>
            </div>
          ))}
      </div>

      {me.advisor && game.phase === 'play' && <div className="bd-advisor">🧭 {advisorText(game, me, myTurn)}</div>}

      <div className={`bd-turn ${myTurn ? 'is-mine' : ''}`}>
        <div className="bt-text">
          {myTurn ? (
            <>
              <b>내 차례</b>
              <span>
                이번 라운드 <em>{actionNo}/2</em>번째 행동
              </span>
            </>
          ) : (
            <>
              <b>{active ? `${country(active.country).flag} ${country(active.country).short}` : ''} 차례</b>
              <span>{active?.isAI ? 'AI가 판단 중…' : '상대 입력을 기다립니다'}</span>
            </>
          )}
        </div>
        <div className={`bt-food ${gap > 0 ? 'is-short' : ''}`}>
          🌾 {me.res.food}/3 {gap > 0 ? `· ${gap}개 부족 · 미확보 시 ⭐−${gap >= 2 ? 2 : 1}` : '· 유지비 확보'}
        </div>
        {incoming.length > 0 && (
          <button type="button" className="bt-offer" onClick={() => openTrade()}>
            📨 제안 {incoming.length}
          </button>
        )}
        {myTurn && (
          <button type="button" className="bt-pass" onClick={() => run({ type: 'pass' })}>
            패스
          </button>
        )}
      </div>

      <div className="bd-actions">
        <button type="button" className="bact act-trade" disabled={game.phase !== 'play'} onClick={() => openTrade()}>
          <span className="bact-ico">🤝</span>
          <b>무역</b>
          <em>{incoming.length ? `제안 ${incoming.length}건` : '턴 무료'}</em>
        </button>
        <button
          type="button"
          className="bact act-dev"
          disabled={!myTurn || me.dev >= RULES.dev.max || devCost(game, me).money > me.res.money || devCost(game, me).energy > me.res.energy || devCost(game, me).tech > me.res.tech}
          onClick={() => setSheet('dev')}
        >
          <span className="bact-ico">🏭</span>
          <b>발전</b>
          <em>{me.dev >= RULES.dev.max ? 'Lv.5 MAX' : '★ +2'}</em>
        </button>
        <button type="button" className="bact act-contract" disabled={!myTurn} onClick={() => setSheet('contract')}>
          <span className="bact-ico">{game.contract.icon}</span>
          <b>계약</b>
          <em>★ +{game.contract.reward}</em>
        </button>
        <button type="button" className="bact act-ally" disabled={!myTurn} onClick={() => setSheet('alliance')}>
          <span className="bact-ico">🌐</span>
          <b>동맹</b>
          <em>{me.allyId && me.allyUntil >= game.round ? '동맹 유지' : '협력 강화'}</em>
        </button>
        <button type="button" className="bact act-sanction" disabled={!myTurn || me.sanctionUsed >= RULES.sanction.maxPerGame} onClick={() => setSheet('sanction')}>
          <span className="bact-ico">🚫</span>
          <b>제재</b>
          <em>
            {me.retaliationRound === game.round
              ? '보복 무료'
              : `${RULES.sanction.maxPerGame - me.sanctionUsed}회 · 상대 견제`}
          </em>
        </button>
        <button type="button" className="bact act-market" disabled={!myTurn} onClick={() => setSheet('market')}>
          <span className="bact-ico">🛒</span>
          <b>시장</b>
          <em>즉시 거래</em>
        </button>
      </div>

      {online && (
        <div className="bd-online">
          방 {online.code} · {online.mine ? '내 차례' : '상대 차례 대기'}
          {isOnline ? ` · ${humans.length}인` : ''}
        </div>
      )}

      {sheet === 'trade' && <TradeSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} initialTarget={tradeTarget} />}
      {sheet === 'dev' && <DevSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'contract' && <ContractSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'alliance' && <AllianceSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'sanction' && <SanctionSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'market' && <MarketSheet game={game} me={me} myTurn={myTurn} onAction={run} onClose={() => setSheet(null)} />}
      {sheet === 'news' && (
        <Modal onClose={() => setSheet(null)} title="외교 속보" center={false}>
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>📡 외교 속보</h3>
              <p>세계 이벤트와 나라들의 움직임.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="news-list">
            {[...game.news].reverse().map((n) => (
              <div key={n.id} className={`news-row tone-${n.tone}`}>
                <span className="nr-round">R{n.round}</span>
                <span className="nr-icon">{n.icon}</span>
                <span>{n.text}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {sheet === 'star' && (
        <Modal onClose={() => setSheet(null)} title="성장 별" center={false}>
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>⭐ {me.stars} / {game.targetStars}</h3>
              <p>
                {info.rank === 1
                  ? '지금 선두입니다. 모두가 나를 견제합니다.'
                  : `선두와 ${info.gap}별 차 · 남은 라운드 ${game.maxRounds - game.round + 1}회.`}
              </p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="star-break">
            {[
              { k: 'dev' as const, label: '국가 발전', hint: '발전 1회 +2' },
              { k: 'contract' as const, label: '국제 계약', hint: '수주 +3~5' },
              { k: 'goal' as const, label: '비밀 목표', hint: '달성 +3' },
              { k: 'upkeep' as const, label: '식량 유지', hint: '부족 −1 · 2개↑ −2' },
            ].map((r) => (
              <div key={r.k} className="sb-row">
                <span>
                  <b>{r.label}</b>
                  <em>{r.hint}</em>
                </span>
                <strong className={me.starBreak[r.k] < 0 ? 'minus' : ''}>
                  {me.starBreak[r.k] > 0 ? '+' : ''}
                  {me.starBreak[r.k]}
                </strong>
              </div>
            ))}
            <div className="sb-row total">
              <span>
                <b>목표</b>
                <em>20별 또는 10라운드 최고점</em>
              </span>
              <strong>⭐{me.stars}/{game.targetStars}</strong>
            </div>
          </div>
          <div className="star-log">
            {game.starLog
              .filter((e) => e.playerId === game.myId)
              .slice(-12)
              .reverse()
              .map((e, i) => (
                <div key={i} className="sl-row">
                  <span>R{e.round}</span>
                  <span>{e.note}</span>
                  <b className={e.delta < 0 ? 'minus' : ''}>{e.delta > 0 ? '+' : ''}{e.delta}</b>
                </div>
              ))}
          </div>
        </Modal>
      )}
      {sheet === 'menu' && (
        <Modal onClose={() => setSheet(null)} title="메뉴">
          <h3>잠시 멈추기</h3>
          <p>진행 상황은 이 기기에 저장됩니다. 나갔다가 이어할 수 있어요.</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setSheet(null)}>
              계속하기
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => {
                setSheet(null);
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
          <h3 style={{ marginTop: 6 }}>🎯 비밀 목표를 고르세요</h3>
          <p>둘 중 하나. 다른 나라에 공개되지 않고, 게임이 끝날 때 달성하면 ⭐+3.</p>
          {me.goal ? (
            <div className="goal-wait">🕐 선택 완료 — 다른 참가자를 기다리는 중입니다…</div>
          ) : (
            <div className="goal-list">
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
                      run({ type: 'setGoal', goal: g.id });
                    }}
                  >
                    <b>{g.label}</b>
                    <span>{g.hint}</span>
                    <em>달성 ⭐+{g.bonus}</em>
                  </button>
                );
              })}
            </div>
          )}
        </Modal>
      )}

      {starFloat !== null && (
        <div className={`star-float ${starFloat < 0 ? 'is-minus' : ''}`}>
          ⭐ {starFloat > 0 ? '+' : ''}
          {starFloat}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function advisorText(game: GameState, me: Player, myTurn: boolean): string {
  const gap = foodGap(game, me);
  if (gap > 0) return `식량 ${gap}개 부족 — 무역/시장으로 채우세요. 이대로면 ⭐−${gap >= 2 ? 2 : 1}.`;
  if (!myTurn) return '상대 차례. 받은 제안을 검토해 두세요(검토는 턴을 쓰지 않습니다).';
  const lead = contractLeader(game);
  if (lead && lead.id !== me.id) {
    return `${game.contract.title} 선두는 ${country(playerOf(game, lead.id).country).short} ${lead.qty}개. ${lead.qty + 1}개면 ⭐+${game.contract.reward}.`;
  }
  if (me.dev < RULES.dev.max) return '발전 ⭐+2 + 다음 라운드 생산 +1. 계약과 저울질해 보세요.';
  return '동맹은 첫 무역 턴을 무료로 만듭니다. 외교로 판을 여세요.';
}
