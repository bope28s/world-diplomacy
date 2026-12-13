import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, Player, ResourceKey, RoundReport, SummitChoice } from '../types';
import { country } from '../data/countries';
import { RULES, RESOURCE_LABEL } from '../data/rules';
import {
  applyAction,
  contractLeader,
  myPlayer,
  needOf,
  rankInfo,
  starRank,
  upkeepLines,
  type Action,
} from '../engine/game';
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

type Sheet =
  | null
  | 'star'
  | 'contract'
  | 'news'
  | 'invest'
  | 'diplomacy'
  | 'board'
  | 'map'
  | 'menu';

export default function GameScreen({ game, setGame, onExit, muted, onToggleMute }: Props) {
  const me = myPlayer(game);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [briefed, setBriefed] = useState(() => (game.round === 1 ? 0 : game.round));
  const [summitOpen, setSummitOpen] = useState(false);
  const [summitSeen, setSummitSeen] = useState(0);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [autoOfferRound, setAutoOfferRound] = useState(0);
  const [tradeFx, setTradeFx] = useState<{ key: number; a: string; b: string } | null>(null);
  const [floats, setFloats] = useState<{ id: number; icon: string; n: number }[]>([]);
  const timer = useRef<number | null>(null);
  const lastRound = useRef(game.round);
  const prevStars = useRef(me.stars);
  const prevRes = useRef(me.res);

  const showToast = (msg: string) => {
    setToast(msg);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2200);
  };

  // 라운드가 바뀌면 브리핑 + 자원/별 변화 연출
  useEffect(() => {
    if (game.round !== lastRound.current) {
      const gained = RES_ORDER.map((r) => ({ r, d: me.res[r] - (prevRes.current[r] ?? 0) })).filter((x) => x.d > 0);
      if (gained.length && game.round > 1) {
        setFloats(gained.map((g, i) => ({ id: Date.now() + i, icon: RESOURCE_LABEL[g.r].icon, n: g.d })));
        window.setTimeout(() => setFloats([]), 1600);
      }
      lastRound.current = game.round;
    }
    if (me.stars !== prevStars.current) {
      const d = me.stars - prevStars.current;
      if (d !== 0) {
        setFloats([{ id: Date.now(), icon: '⭐', n: d }]);
        window.setTimeout(() => setFloats([]), 1500);
      }
      prevStars.current = me.stars;
    }
    prevRes.current = me.res;
  }, [game.round, me]);

  useEffect(() => {
    if (game.phase === 'summit' && game.summit && summitSeen !== game.summit.round) {
      setSummitOpen(true);
      sfx.summit();
    }
  }, [game.phase, game.summit, summitSeen]);

  useEffect(() => {
    if (game.phase === 'emergency') setEmergencyOpen(true);
  }, [game.phase]);

  const offers = useMemo(() => game.proposals.filter((p) => p.toId === game.myId), [game.proposals, game.myId]);
  const incoming = offers[0];
  useEffect(() => {
    if (incoming && autoOfferRound !== game.round) {
      setAutoOfferRound(game.round);
      setProposalId(incoming.id);
      setSheet(null);
      setTargetId(null);
    }
  }, [incoming, game.round, autoOfferRound]);

  const runAction = (a: Action) => {
    const result = applyAction(game, a, game.myId);
    if (!result.ok) {
      sfx.fail();
      showToast(result.message);
      return;
    }
    if (a.type === 'trade') {
      setTradeFx({ key: Date.now(), a: game.myId, b: a.target });
      window.setTimeout(() => setTradeFx(null), 1100);
    }
    setGame(result.state);
    if (result.message) {
      showToast(result.message);
      if (!/거절|부족|역제안/.test(result.message)) sfx.success();
    }
  };

  if (game.phase === 'finished') {
    return <ResultScreen game={game} onRestart={onExit} />;
  }

  const event = game.event;
  const stability = Math.round(game.stability);
  const stState = stability >= RULES.stability.boomAt ? '호황' : stability <= RULES.stability.bustAt ? '불황' : '보통';
  const info = rankInfo(game, game.myId);
  const need = needOf(me);
  const lines = upkeepLines(game, me);
  const short = lines.filter((l) => l.short > 0);
  const contract = game.contract;
  const lead = contractLeader(game);
  const myBid = contract?.bids[game.myId] ?? 0;
  const leadPlayer = lead ? game.players.find((p) => p.id === lead.id) : undefined;
  const latestNews = game.news[game.news.length - 1];
  const isAction = game.phase === 'action';
  const humans = game.players.filter((p) => !p.isAI);
  const isOnline = humans.length > 1;
  const isMyTurn = !isOnline || game.activeId === game.myId;
  const activeHuman = game.players.find((p) => p.id === game.activeId);
  const report = game.roundReport;
  const showBriefing =
    !me.done &&
    game.round !== briefed &&
    game.phase !== 'goal' &&
    game.phase !== 'summit' &&
    game.phase !== 'emergency' &&
    !summitOpen &&
    !emergencyOpen;
  const summitVisible = !!game.summit && (game.phase === 'summit' || summitOpen);
  const topModal: 'goal' | 'summit' | 'emergency' | 'briefing' | 'proposal' | 'sheet' | null =
    game.phase === 'goal'
      ? 'goal'
      : summitVisible
        ? 'summit'
        : game.phase === 'emergency' && game.emergency
          ? 'emergency'
          : showBriefing
            ? 'briefing'
            : proposalId && incoming?.id === proposalId
              ? 'proposal'
              : sheet || targetId
                ? 'sheet'
                : null;
  const rankText = info.rank === 1 ? '1위!' : `${info.rank}위 · 1위 −${info.gap}`;

  return (
    <div className="gx">
      <header className="gx-top">
        <div className="gx-round">
          <b>R{game.round}</b>
          <span>/{game.maxRounds}</span>
        </div>
        <button type="button" className="gx-star" onClick={() => setSheet('star')} aria-label="내 별 내역">
          <span className="gs-ico">⭐</span>
          <span className="gs-num">{me.stars}</span>
          <em className={info.rank === 1 ? 'is-first' : ''}>{rankText}</em>
        </button>
        <div className="gx-ap" aria-label={`행동력 ${me.ap}`}>
          {[1, 2, 3].map((i) => (
            <i key={i} className={me.ap >= i ? 'on' : ''} />
          ))}
          <span>{me.ap}AP</span>
        </div>
        <button type="button" className="icon-btn" onClick={onToggleMute} aria-label="소리 전환">
          {muted ? '🔇' : '🔊'}
        </button>
        <button type="button" className="icon-btn" onClick={() => setSheet('menu')} aria-label="메뉴">
          ☰
        </button>
      </header>

      <div className="gx-status">
        {event && (
          <span className="gx-event" title={event.detail}>
            {event.icon} <b>{event.title}</b>
          </span>
        )}
        <span className={`gx-stab is-${stState === '호황' ? 'boom' : stState === '불황' ? 'bust' : 'normal'}`}>
          🌍 <i className="bar">
            <i style={{ width: `${stability}%` }} />
          </i>
          <b>{stability}</b>
          <em>{stState}</em>
        </span>
        {game.tradeRegime && <span className="gx-regime">{game.tradeRegime === 'free' ? '🕊️ 자유무역' : '🛡️ 보호무역'}</span>}
      </div>

      {contract && (
        <button type="button" className={`gx-contract ${myBid > 0 && lead?.id === game.myId ? 'is-leading' : ''}`} onClick={() => setSheet('contract')}>
          <span className="gc-ico">{contract.icon}</span>
          <span className="gc-body">
            <b>{contract.title}</b>
            <span>
              {RESOURCE_LABEL[contract.resource].icon} 최다 입찰 1국 · 수주 <em>⭐+{contract.reward}</em>
            </span>
          </span>
          <span className="gc-lead">
            {lead && leadPlayer ? (
              <>
                <b>
                  {country(leadPlayer.country).flag} {country(leadPlayer.country).short} {lead.qty}개
                </b>
                {myBid > 0 ? <em>내 {myBid}개</em> : <em>입찰 참여 →</em>}
              </>
            ) : (
              <em>아직 입찰 없음 · 내가 첫 입찰?</em>
            )}
          </span>
        </button>
      )}

      <button type="button" className="gx-news" onClick={() => setSheet('news')}>
        <span className="gn-live">📡 외교 속보</span>
        <span className="gn-text">{latestNews?.text ?? '아직 속보가 없습니다.'}</span>
        <span className="gn-more">›</span>
      </button>

      {short.length ? (
        <div className="gx-upkeep is-bad">
          ⚠️{' '}
          {lines
            .filter((l) => l.need > 0)
            .map((l) => `${RESOURCE_LABEL[l.key].name} ${l.have}/${l.need}`)
            .join(' · ')}{' '}
          → <b>{short.map((l) => `${RESOURCE_LABEL[l.key].name} ${l.short}개`).join('·')} 부족</b>
          <span>이대로면 ⭐-1 · 무역/시장으로 채우세요</span>
        </div>
      ) : (
        <div className="gx-upkeep is-ok">
          ✅ 유지비 확보 ({RESOURCE_LABEL.food.name} {me.res.food}/{need.food} · {RESOURCE_LABEL.energy.name}{' '}
          {me.res.energy}/{need.energy}) — 정산 시 ⭐+1
        </div>
      )}

      <div className="gx-map">
        <div className="gx-map-tools">
          <button type="button" className="map-pill" onClick={() => setSheet('board')}>
            🗺️ 외교 관계도
          </button>
          <button type="button" className="map-pill" onClick={() => setSheet('map')}>
            ⤢ 크게 보기
          </button>
        </div>
        <div className="gx-map-frame">
          <WorldMap state={game} onSelect={setTargetId} stability={game.stability} tradeFx={tradeFx} />
        </div>
        <div className="gx-legend">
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

      <div className="gx-intel">
        {contract && (
          <div className="intel-card">
            <div className="ic-head">
              <b>
                {contract.icon} {contract.title} 입찰 현황
              </b>
              <span>1위만 ⭐+{contract.reward}</span>
            </div>
            <div className="ic-rows">
              {game.players
                .slice()
                .sort((a, b) => (contract.bids[b.id] ?? 0) - (contract.bids[a.id] ?? 0))
                .map((p) => {
                  const q = contract.bids[p.id] ?? 0;
                  const max = Math.max(1, ...Object.values(contract.bids));
                  return (
                    <div key={p.id} className={`ic-row ${p.id === game.myId ? 'is-me' : ''} ${q > 0 && lead?.id === p.id ? 'is-lead' : ''}`}>
                      <span className="ic-flag">{country(p.country).flag}</span>
                      <span className="ic-name">{country(p.country).short}</span>
                      <span className="ic-bar">
                        <i style={{ width: `${(q / max) * 100}%` }} />
                      </span>
                      <b>{q > 0 ? `${q}개` : '—'}</b>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
        <div className="intel-feed">
          <div className="if-head">📜 이번 판 외교 피드</div>
          {game.log
            .filter((l) => ['trade', 'alliance', 'tariff', 'blockade', 'betray', 'contract', 'event', 'result'].includes(l.kind))
            .slice(-4)
            .reverse()
            .map((l, i) => (
              <div key={i} className={`if-row kind-${l.kind}`}>
                <span className="dim">R{l.round}</span>
                <span>{l.text}</span>
              </div>
            ))}
        </div>
      </div>

      <div className="gx-players">
        {starRank(game).map((p) => {
          const d = country(p.country);
          const isMe = p.id === game.myId;
          const pShort = upkeepLines(game, p).filter((l) => l.short > 0).length;
          return (
            <button
              key={p.id}
              type="button"
              className={`gchip ${isMe ? 'is-me' : ''} ${p.id === info.leaderId ? 'is-leader' : ''}`}
              onClick={() => setTargetId(p.id)}
            >
              <span className="gcf">{d.flag}</span>
              <span className="gcm">
                <b>
                  {d.short}
                  {pShort > 0 && <i title="유지비 부족">⚠️</i>}
                </b>
                <span>⭐{p.stars} · Lv{p.industry}/{p.research}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="gx-bottom">
        {offers.length > 0 && !summitVisible && game.phase === 'action' && (
          <button type="button" className="gx-offer-bar" onClick={() => setProposalId(offers[0].id)}>
            📨 외교 제안 {offers.length}건 도착 — 눌러서 확인
          </button>
        )}
        <div className="gx-res-row">
          {RES_ORDER.map((r) => {
            const line = lines.find((l) => l.key === r);
            const after = line && line.need > 0 ? me.res[r] - line.need : me.res[r];
            const isShort = line ? line.short > 0 : false;
            return (
              <button
                key={r}
                type="button"
                className={`gres ${r === 'money' ? 'is-money' : ''} ${isShort ? 'is-short' : ''}`}
                onClick={() => setSheet('invest')}
              >
                <span className="gr-ico">{RESOURCE_LABEL[r].icon}</span>
                <b>{me.res[r]}</b>
                {line && line.need > 0 && <em className={after < 0 ? 'bad' : ''}>{after >= 0 ? `→${after}` : `${after}`}</em>}
                {me.locked[r] > 0 && <i className="gr-lock">🔒{me.locked[r]}</i>}
              </button>
            );
          })}
        </div>
        <div className="gx-actions">
          <button
            type="button"
            className="gact"
            disabled={!isAction || me.done || !isMyTurn}
            onClick={() => {
              sfx.tap();
              setSheet('diplomacy');
            }}
          >
            <span>🔁</span>무역
          </button>
          <button
            type="button"
            className="gact"
            disabled={!isAction || me.done || !isMyTurn}
            onClick={() => {
              sfx.tap();
              setSheet('contract');
            }}
          >
            <span>📜</span>입찰
            {myBid > 0 && <i className="gact-dot" />}
          </button>
          <button
            type="button"
            className="gact"
            disabled={!isAction || me.done || !isMyTurn}
            onClick={() => setSheet('invest')}
          >
            <span>🏭</span>투자
          </button>
          <button
            type="button"
            className="gact"
            disabled={!isAction || me.done || !isMyTurn || me.ap < 1 || me.research >= RULES.research.max}
            onClick={() => runAction({ type: 'research' })}
          >
            <span>🔬</span>연구
          </button>
          <button
            type="button"
            className="gact"
            disabled={!isAction || me.done || !isMyTurn}
            onClick={() => {
              sfx.tap();
              setSheet('diplomacy');
            }}
          >
            <span>🤝</span>외교
          </button>
          <button type="button" className="gact gact-end" disabled={!isAction || me.done || !isMyTurn} onClick={() => runAction({ type: 'endTurn' })}>
            <span>⏭</span>
            {me.done
              ? isOnline
                ? '턴 종료함'
                : '정산 중'
              : !isMyTurn
                ? `${activeHuman ? country(activeHuman.country).short : ''} 차례`
                : '턴 종료'}
          </button>
        </div>
      </div>

      {topModal === 'sheet' && sheet === 'star' && <StarSheet game={game} me={me} onClose={() => setSheet(null)} />}
      {topModal === 'sheet' && sheet === 'contract' && contract && <ContractSheet game={game} me={me} onBid={runAction} onClose={() => setSheet(null)} />}
      {topModal === 'sheet' && sheet === 'news' && <NewsSheet game={game} onClose={() => setSheet(null)} />}
      {topModal === 'sheet' && sheet === 'invest' && <DomesticSheet state={game} me={me} onAction={runAction} onClose={() => setSheet(null)} />}
      {topModal === 'sheet' && sheet === 'diplomacy' && (
        <DiplomacyPicker game={game} onPick={(id) => { setSheet(null); setTargetId(id); }} onBoard={() => setSheet('board')} onClose={() => setSheet(null)} />
      )}
      {topModal === 'sheet' && sheet === 'board' && <DiplomacyBoard state={game} onClose={() => setSheet(null)} />}
      {topModal === 'sheet' && sheet === 'map' && (
        <Modal onClose={() => setSheet(null)} title="세계지도">
          <div className="sheet-grip" />
          <div className="sheet-head">
            <div>
              <h3>세계지도</h3>
              <p>나라를 누르면 바로 외교 액션이 열립니다.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSheet(null)} aria-label="닫기">
              ✕
            </button>
          </div>
          <div className="bigmap">
            <WorldMap
              state={game}
              detailed
              onSelect={(id) => {
                setSheet(null);
                setTargetId(id);
              }}
            />
          </div>
        </Modal>
      )}
      {topModal === 'sheet' && sheet === 'menu' && (
        <Modal onClose={() => setSheet(null)} title="메뉴">
          <h3>잠시 멈추기</h3>
          <p>진행 상황은 이 기기에 저장됩니다. 나갔다가 이어할 수 있어요.</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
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

      {topModal === 'sheet' && targetId && (
        <CountrySheet state={game} me={me} targetId={targetId} onAction={runAction} onClose={() => setTargetId(null)} />
      )}

      {topModal === 'proposal' && incoming && (
        <ProposalModal
          game={game}
          me={me}
          proposalId={proposalId ?? incoming.id}
          onAction={runAction}
          onClose={() => setProposalId(null)}
        />
      )}

      {topModal === 'summit' && game.summit && (
        <SummitModal
          game={game}
          onVote={(choice) => runAction({ type: 'summitVote', choice })}
          onClose={() => {
            setSummitSeen(game.summit?.round ?? game.round);
            setSummitOpen(false);
          }}
        />
      )}

      {topModal === 'emergency' && game.emergency && (
        <EmergencyModal
          game={game}
          onVote={(approve) => runAction({ type: 'emergencyVote', approve })}
          onClose={() => setEmergencyOpen(false)}
        />
      )}

      {topModal === 'goal' && (
        <Modal onClose={() => {}} title="비밀 목표">
          <span className="eyebrow">Secret Objective</span>
          <h3 style={{ marginTop: 6 }}>🎯 이번 판의 비밀 목표를 고르세요</h3>
          <p>둘 중 하나를 고릅니다. 다른 나라에는 공개되지 않고, 10라운드가 끝나면 공개되며 달성 시 ⭐+5를 받습니다.</p>
          {me.goal && (
            <div className="goal-wait">
              🕐 목표 선택 완료 — 다른 참가자가 고르기를 기다리는 중입니다…
            </div>
          )}
          <div style={{ marginTop: 12, display: me.goal ? 'none' : 'block' }}>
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
                  <span className="gbonus">달성 ⭐+{g.bonus}</span>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {topModal === 'briefing' && (
        <BriefingModal
          game={game}
          me={me}
          report={report}
          onClose={() => setBriefed(game.round)}
        />
      )}

      {floats.map((f, i) => (
        <div key={f.id} className="float-gain" style={{ right: `${18 + i * 58}px` }}>
          {f.icon} {f.n > 0 ? '+' : ''}
          {f.n}
        </div>
      ))}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* ───────── 별 내역 ───────── */

function StarSheet({ game, me, onClose }: { game: GameState; me: Player; onClose: () => void }) {
  const info = rankInfo(game, game.myId);
  const rows: { key: keyof Player['starBreak']; label: string; hint: string }[] = [
    { key: 'upkeep', label: '국민 생활', hint: '라운드 종료 시 유지비 충족 +1 / 부족 −1' },
    { key: 'industry', label: '산업 투자', hint: '레벨업 1회당 +2' },
    { key: 'research', label: '기술 연구', hint: '레벨업 1회당 +2' },
    { key: 'contract', label: '국제 계약', hint: '수주 시 +3~5' },
    { key: 'goal', label: '비밀 목표', hint: '달성 시 +5' },
  ];
  return (
    <Modal onClose={onClose} title="성장 별 내역">
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>⭐ {me.stars} — {info.rank}위</h3>
          <p>
            {info.rank === 1
              ? '지금 1위예요. 견제가 시작됩니다.'
              : `1위와 ⭐${info.gap}개 차 · 남은 라운드에 계약 ${Math.ceil(info.gap / 4)}번이면 뒤집습니다.`}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="star-break">
        {rows.map((r) => (
          <div key={r.key} className="sb-row">
            <span className="sb-label">
              <b>{r.label}</b>
              <em>{r.hint}</em>
            </span>
            <span className={`sb-val ${me.starBreak[r.key] < 0 ? 'is-minus' : ''}`}>
              {me.starBreak[r.key] > 0 ? '+' : ''}
              {me.starBreak[r.key]}
            </span>
          </div>
        ))}
        <div className="sb-row sb-total">
          <span className="sb-label">
            <b>합계</b>
          </span>
          <span className="sb-val">⭐{me.stars}</span>
        </div>
      </div>
      <p className="star-note">
        별은 이 다섯 갈래로만 오릅니다. 무역·동맹·관세는 별을 위한 <b>수단</b>이고, 그 자체로는 점수가 되지 않습니다.
      </p>
      <div className="star-log">
        {game.starLog
          .slice(-14)
          .reverse()
          .map((e, i) => (
            <div key={i} className="sl-row">
              <span className="dim">R{e.round}</span>
              <span>{e.note}</span>
              <b className={e.delta < 0 ? 'is-minus' : ''}>
                {e.delta > 0 ? '+' : ''}
                {e.delta}
              </b>
            </div>
          ))}
      </div>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        닫기
      </button>
    </Modal>
  );
}

/* ───────── 계약 입찰 ───────── */

function ContractSheet({
  game,
  me,
  onBid,
  onClose,
}: {
  game: GameState;
  me: Player;
  onBid: (a: Action) => void;
  onClose: () => void;
}) {
  const c = game.contract;
  if (!c) return null;
  const myBid = c.bids[game.myId] ?? 0;
  const maxBid = me.res[c.resource] + myBid;
  const [qty, setQty] = useState(Math.min(maxBid, Math.max(myBid, 1)));
  const lead = contractLeader(game);
  const leadingMe = lead?.id === game.myId;
  const leader = lead ? game.players.find((p) => p.id === lead.id) : undefined;
  const first = myBid === 0;
  const resource = c.resource;
  const otherBids = Object.entries(c.bids)
    .filter(([id, q]) => q > 0 && id !== game.myId)
    .sort((a, b) => b[1] - a[1]);

  return (
    <Modal onClose={onClose} title={c.title} center={false}>
      <div className="sheet-grip" />
      <div className="sheet-head">
        <span style={{ fontSize: 32, lineHeight: 1 }}>{c.icon}</span>
        <div>
          <h3>{c.title}</h3>
          <p>
            {RESOURCE_LABEL[resource].icon} {RESOURCE_LABEL[resource].name} 최다 입찰 1개국 수주 · 보상 <b>⭐+{c.reward}</b>
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>

      <p className="tiny-note">{c.detail}</p>

      <div className="bid-board">
        <div className="bb-head">
          <span>현재 입찰</span>
          <b>
            {leader && lead ? `${country(leader.country).flag} ${country(leader.country).short} ${lead.qty}개` : '없음'}
          </b>
        </div>
        <div className="bb-self">
          <span>내 입찰</span>
          <b className={leadingMe ? 'is-lead' : ''}>
            {myBid > 0 ? `${myBid}개` : '참여 안 함'} {leadingMe && '· 선두!'}
          </b>
        </div>
        {otherBids.map(([id, q]) => {
          const p = game.players.find((x) => x.id === id);
          if (!p) return null;
          return (
            <div key={id} className="bb-row">
              <span>
                {country(p.country).flag} {country(p.country).short}
              </span>
              <b>{q}개</b>
            </div>
          );
        })}
      </div>

      <div className="field" style={{ marginTop: 12 }}>
        <label>
          입찰 수량 — {RESOURCE_LABEL[resource].icon} {qty}개 (보유 {me.res[resource] + myBid}
          {myBid > 0 ? ` · 잠김 ${myBid}` : ''})
        </label>
        <div className="bid-controls">
          <button type="button" onClick={() => setQty(Math.max(0, qty - 1))}>
            −
          </button>
          <input
            value={qty}
            inputMode="numeric"
            onChange={(e) => setQty(Math.max(0, Math.min(99, Number(e.target.value) || 0)))}
          />
          <button type="button" onClick={() => setQty(Math.min(maxBid, qty + 1))}>
            +
          </button>
        </div>
        <div className="bid-quick">
          {[1, 2, 3, 5].map((n) => (
            <button key={n} type="button" disabled={n > maxBid} onClick={() => setQty(n)}>
              {n}
            </button>
          ))}
          <button type="button" disabled={maxBid === 0} onClick={() => setQty(maxBid)}>
            최대
          </button>
        </div>
      </div>

      <div className={`bid-warn ${qty >= needOf(me)[resource] ? 'is-ok' : ''}`}>
        입찰한 {RESOURCE_LABEL[resource].name}은 라운드가 끝날 때까지 잠깁니다(유지비에 못 씀).
        {qty >= needOf(me)[resource] && resource !== 'money' && ' ⚠️ 유지비가 부족해질 수 있어요!'}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn btn-primary"
          style={{ flex: 1.6 }}
          disabled={me.done || (first && me.ap < 1 && qty > 0) || qty > maxBid}
          onClick={() => {
            sfx.coin();
            onBid({ type: 'bid', qty });
            onClose();
          }}
        >
          {myBid > 0 ? (qty === myBid ? `그대로 (0AP)` : `수정 입찰 (0AP)`) : `입찰 참여 (1AP)`}
        </button>
      </div>
      <p className="tiny-note" style={{ marginTop: 6 }}>
        탈락하면 잠근 자원은 전량 환불됩니다. 동률이면 순위가 낮은 나라가 우선입니다. 1위를 뺏으려면 상대 입찰보다 1개 더!
      </p>
    </Modal>
  );
}

/* ───────── 속보 ───────── */

function NewsSheet({ game, onClose }: { game: GameState; onClose: () => void }) {
  return (
    <Modal onClose={onClose} title="외교 속보">
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>📡 외교 속보</h3>
          <p>실제로 일어난 계약·동맹·배신·관세만 올라옵니다.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="news-list">
        {[...game.news].reverse().map((n) => (
          <div key={n.id} className={`news-row tone-${n.tone}`}>
            <span className="dim">R{n.round}</span>
            <span>{n.text}</span>
          </div>
        ))}
        {!game.news.length && <p className="tiny-note">아직 속보가 없습니다.</p>}
      </div>
    </Modal>
  );
}

/* ───────── 라운드 브리핑 ───────── */

function BriefingModal({
  game,
  me,
  report,
  onClose,
}: {
  game: GameState;
  me: Player;
  report: RoundReport | null;
  onClose: () => void;
}) {
  const c = game.contract;
  const lines = upkeepLines(game, me);
  const short = lines.filter((l) => l.short > 0);
  const winner = report?.contractWinnerId ? game.players.find((p) => p.id === report.contractWinnerId) : undefined;
  return (
    <Modal onClose={onClose} title="라운드 브리핑">
      <div className="round-intro">
        <span className="eyebrow">Round {game.round}</span>
        <h3>
          {game.event?.icon} {game.event?.title}
        </h3>
        <p>{game.event?.detail}</p>

        {report && (
          <div className="report-box">
            <div className="rep-row">
              <span>지난 R{report.round} 정산</span>
              <b className={report.starDelta[me.id] >= 0 ? 'is-up' : 'is-down'}>
                내 별 {report.starDelta[me.id] > 0 ? '+' : ''}
                {report.starDelta[me.id] ?? 0}
              </b>
            </div>
            <div className="rep-row">
              <span>
                {report.contractIcon} {report.contractTitle}
              </span>
              <b>{winner ? `${country(winner.country).flag} ${country(winner.country).short} 수주` : '유찰'}</b>
            </div>
            {report.upkeep[me.id] === false && <div className="rep-warn">⚠️ 유지비 부족으로 ⭐-1</div>}
            {report.lines.filter((l) => !l.includes(country(me.country).short)).length > 0 && (
              <p className="rep-lines">{report.lines.join(' · ')}</p>
            )}
          </div>
        )}

        {c && (
          <div className="brief-contract">
            <span className="bc-ico">{c.icon}</span>
            <span>
              <b>이번 라운드 계약 — {c.title}</b>
              <em>
                {RESOURCE_LABEL[c.resource].icon} 최다 입찰국 수주 ⭐+{c.reward}
              </em>
            </span>
          </div>
        )}

        <div className={`brief-upkeep ${short.length ? 'is-bad' : 'is-ok'}`}>
          {short.length
            ? `⚠️ ${lines.filter((l) => l.need > 0).map((l) => `${RESOURCE_LABEL[l.key].icon}${l.have}/${l.need}`).join(' ')} — ${short.map((l) => `${RESOURCE_LABEL[l.key].name} ${l.short}개`).join('·')} 부족 (미확보 시 ⭐-1)`
            : '✅ 유지비 확보 — 이번 라운드를 버티면 ⭐+1'}
        </div>

        <div className="brief-tip">💡 3AP: 무역 제안 0AP(성사 시 1AP) · 입찰 참여 1AP(수정 0AP) · 봉쇄 2AP</div>

        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          시작하기
        </button>
      </div>
    </Modal>
  );
}

/* ───────── 정상회담 ───────── */

function SummitModal({
  game,
  onVote,
  onClose,
}: {
  game: GameState;
  onVote: (c: SummitChoice) => void;
  onClose: () => void;
}) {
  const summit = game.summit;
  if (!summit) return null;
  const votes = summit.votes ?? {};
  const myVote = votes[game.myId];
  const resolved = summit.resolved;
  return (
    <Modal onClose={resolved ? onClose : () => {}} title="세계 정상회담">
      <span className="eyebrow">Round {RULES.summitRound} · 세계 정상회담</span>
      <h3 style={{ marginTop: 6 }}>🌐 앞으로의 무역 질서를 정합니다</h3>
      <p>4개국의 표로 결정됩니다. 다수결이 이후 라운드의 무역 수익과 관세 효과를 바꿉니다.</p>

      {!resolved ? (
        <>
          <button type="button" className="option" style={{ marginTop: 12 }} disabled={!!myVote} onClick={() => onVote('free')}>
            <span className="oico">🕊️</span>
            <span className="omain">
              <b>자유무역 {myVote === 'free' ? '· 투표함' : ''}</b>
              <span>모든 항로 수익 +{RULES.summit.freeRouteBonus}, 세계 안정도 +{RULES.stability.summitFree}</span>
            </span>
          </button>
          <button type="button" className="option" disabled={!!myVote} onClick={() => onVote('protect')}>
            <span className="oico">🛡️</span>
            <span className="omain">
              <b>보호무역 {myVote === 'protect' ? '· 투표함' : ''}</b>
              <span>관세 효과 +{Math.round(RULES.summit.protectTariffBonus * 100)}%, 항로 수익 −1, 안정도 {RULES.stability.summitProtect}</span>
            </span>
          </button>
          <p className="tiny-note">표가 모이면 자동으로 개표됩니다.</p>
        </>
      ) : (
        <>
          <div className="proposal-box" style={{ marginTop: 12 }}>
            <div className="pb-row">
              <span>결과</span>
              <b>{resolved === 'free' ? '🕊️ 자유무역' : '🛡️ 보호무역'} 체제</b>
            </div>
            <div className="pb-row">
              <span>표</span>
              <b>
                자유 {Object.values(votes).filter((v) => v === 'free').length} · 보호{' '}
                {Object.values(votes).filter((v) => v === 'protect').length}
              </b>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={onClose}>
            회담장 나가기
          </button>
        </>
      )}
    </Modal>
  );
}

function EmergencyModal({
  game,
  onVote,
  onClose,
}: {
  game: GameState;
  onVote: (approve: boolean) => void;
  onClose: () => void;
}) {
  const em = game.emergency;
  if (!em) return null;
  return (
    <Modal onClose={em.resolved === null ? () => {} : onClose} title="긴급 정상회담">
      <span className="eyebrow">Emergency Summit</span>
      <h3 style={{ marginTop: 6 }}>🚨 세계 경제가 흔들립니다</h3>
      <p>
        안정도가 {RULES.stability.emergencyAt} 이하로 떨어졌습니다. 과반이 찬성하면 모든 관세·봉쇄를 풀고, 각국이 자금{' '}
        {RULES.stability.emergencyShare}을 분담해 안정도를 {RULES.stability.emergencyRestore} 회복합니다.
      </p>
      {em.resolved === null ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => onVote(false)}>
            반대
          </button>
          <button type="button" className="btn btn-primary" style={{ flex: 1.2 }} onClick={() => onVote(true)}>
            찬성 (구제 동참)
          </button>
        </div>
      ) : (
        <>
          <div className="proposal-box">
            <div className="pb-row">
              <span>결과</span>
              <b>{em.resolved ? '가결 — 관세·봉쇄 해제' : '부결 — 현상 유지'}</b>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={onClose}>
            닫기
          </button>
        </>
      )}
    </Modal>
  );
}

/* ───────── 외교 상대 선택 ───────── */

function DiplomacyPicker({
  game,
  onPick,
  onBoard,
  onClose,
}: {
  game: GameState;
  onPick: (id: string) => void;
  onBoard: () => void;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} center={false} title="외교">
      <div className="sheet-grip" />
      <div className="sheet-head">
        <div>
          <h3>어느 나라와 협상할까요?</h3>
          <p>무역·동맹·관세·봉쇄·원조, 그리고 동맹 배신까지.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="pick-list">
        {game.players
          .filter((p) => p.id !== game.myId)
          .sort((a, b) => b.stars - a.stars)
          .map((p) => {
            const d = country(p.country);
            const lacks = upkeepLines(game, p).filter((l) => l.short > 0);
            return (
              <button
                key={p.id}
                type="button"
                className="pick"
                onClick={() => {
                  sfx.tap();
                  onPick(p.id);
                }}
              >
                <span className="pflag">{d.flag}</span>
                <span className="pmain">
                  <b>
                    {d.name} <span className="dim">⭐{p.stars}</span>
                  </b>
                  <span>
                    {lacks.length ? `필요 ${lacks.map((l) => RESOURCE_LABEL[l.key].name).join('·')}` : '유지비 여유'} · 특화 {d.specialty}
                  </span>
                </span>
                <span className="pgo">›</span>
              </button>
            );
          })}
      </div>
      <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={onBoard}>
        🗺️ 외교 관계도 열기
      </button>
    </Modal>
  );
}

/* ───────── 제안(수락·거절·역제안) ───────── */

function ProposalModal({
  game,
  me,
  proposalId,
  onAction,
  onClose,
}: {
  game: GameState;
  me: Player;
  proposalId: string;
  onAction: (a: Action) => void;
  onClose: () => void;
}) {
  const proposal = game.proposals.find((p) => p.id === proposalId);
  const [mode, setMode] = useState<'view' | 'counter'>('view');
  const [giveRes, setGiveRes] = useState<ResourceKey>('money');
  const [giveQty, setGiveQty] = useState(1);
  const [wantRes, setWantRes] = useState<ResourceKey>('food');
  const [wantQty, setWantQty] = useState(1);
  if (!proposal) return null;
  const from = game.players.find((p) => p.id === proposal.fromId);
  if (!from) return null;
  const def = country(from.country);
  const val = (r: Partial<Record<ResourceKey, number>>) =>
    RES_ORDER.reduce((sum, k) => sum + (r[k] ?? 0) * (game.prices[k] ?? 1), 0);
  const tradeDiff = val(proposal.give) - val(proposal.want);

  const resText = (r: Record<string, number | undefined>) =>
    Object.entries(r)
      .filter(([, v]) => v)
      .map(([k, v]) => `${RESOURCE_LABEL[k]?.icon ?? ''}${v}`)
      .join(' ');

  return (
    <Modal onClose={() => { onAction({ type: 'reject', proposalId }); onClose(); }} title="외교 제안">
      <span className="eyebrow">
        {def.flag} {def.name}의 {proposal.counter ? '역제안' : '제안'}
      </span>
      <h3 style={{ marginTop: 6 }}>{proposal.kind === 'alliance' ? '🤝 동맹 제안' : '🔁 무역 제안'}</h3>
      <p>{proposal.note}</p>

      {proposal.kind === 'trade' && mode === 'view' && (
        <div className="proposal-box">
          <div className="pb-row">
            <span>내가 받는 것</span>
            <b>{resText(proposal.give) || '없음'}</b>
          </div>
          <div className="pb-row">
            <span>내가 주는 것</span>
            <b>{resText(proposal.want) || '없음'}</b>
          </div>
          <div className="pb-row">
            <span>성사 비용</span>
            <b>{proposal.feePaid ? '상대가 지불' : '내 1AP'}</b>
          </div>
          <div className="pb-row">
            <span>시세 평가</span>
            <b className={tradeDiff >= 0 ? 'is-up' : 'is-down'}>{tradeDiff >= 0 ? `+${tradeDiff.toFixed(1)} 이득` : `${tradeDiff.toFixed(1)} 손해`}</b>
          </div>
        </div>
      )}

      {proposal.kind === 'trade' && mode === 'counter' && (
        <div className="trade-form">
          <div className="field">
            <label>
              내가 줄 것 — {RESOURCE_LABEL[giveRes].icon} {giveQty}개 (보유 {me.res[giveRes]})
            </label>
            <div className="slider-row">
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.min(20, me.res[giveRes]))}
                value={giveQty}
                onChange={(e) => setGiveQty(Number(e.target.value))}
              />
              <select className="select" value={giveRes} onChange={(e) => setGiveRes(e.target.value as ResourceKey)}>
                {RES_ORDER.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name} ({me.res[r]})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label>
              내가 받을 것 — {RESOURCE_LABEL[wantRes].icon} {wantQty}개
            </label>
            <div className="slider-row">
              <input
                type="range"
                min={0}
                max={20}
                value={wantQty}
                onChange={(e) => setWantQty(Number(e.target.value))}
              />
              <select className="select" value={wantRes} onChange={(e) => setWantRes(e.target.value as ResourceKey)}>
                {RES_ORDER.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABEL[r].icon} {RESOURCE_LABEL[r].name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {proposal.kind === 'alliance' && (
        <p className="small muted">
          {RULES.allianceRounds}라운드 동맹 · 관세 면제 · 봉쇄 공동 방어. 단 동시에 한 나라와만 동맹할 수 있습니다.
        </p>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-ghost btn-nowrap"
          style={{ flex: 1 }}
          onClick={() => {
            onAction({ type: 'reject', proposalId });
            onClose();
          }}
        >
          거절
        </button>
        {proposal.kind === 'trade' && mode === 'view' && (
          <button
            type="button"
            className="btn btn-ghost btn-nowrap"
            style={{ flex: 1 }}
            onClick={() => {
              setMode('counter');
              setGiveRes((Object.keys(proposal.want)[0] as ResourceKey | undefined) ?? 'money');
              setGiveQty(Math.max(1, Object.values(proposal.want)[0] ?? 1));
              setWantRes((Object.keys(proposal.give)[0] as ResourceKey | undefined) ?? 'food');
              setWantQty(Math.max(1, Object.values(proposal.give)[0] ?? 1));
            }}
          >
            역제안
          </button>
        )}
        {mode === 'counter' ? (
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1.3 }}
            disabled={giveQty > me.res[giveRes] || me.ap < 1}
            onClick={() => {
              onAction({
                type: 'counter',
                proposalId,
                give: { [giveRes]: giveQty },
                want: { [wantRes]: wantQty },
              });
              onClose();
            }}
          >
            역제안 보내기
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1.3 }}
            onClick={() => {
              onAction({ type: 'accept', proposalId });
              onClose();
            }}
          >
            수락
          </button>
        )}
      </div>
    </Modal>
  );
}
