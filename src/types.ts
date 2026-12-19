/** 『세계 외교 대전』(WORLD DIPLOMACY) v6.4 — 4대 행동(발전·무역·외교·원조) · 점진적 유지비 · 이벤트 대기열 */

export type CountryId = 'KR' | 'US' | 'CN' | 'DE' | 'BR' | 'SA' | 'ZA' | 'AU';

export type ResourceKey = 'money' | 'food' | 'energy' | 'tech';
export type Resources = Record<ResourceKey, number>;

/** AI 성향 — 경제형 / 발전형 / 경쟁형 / 외교형 (+ 시뮬레이션 전용 균형형) */
export type Strategy = 'economy' | 'grow' | 'rival' | 'diplomacy' | 'balance';
export type AIStyle = Strategy;

/**
 * v11.2 — 3단계 난이도(대칭 핸디캡).
 *  · easy   쉬움 — 시작 자금 +30% · 매 라운드 식량 +1 · 발전 자금 −20% (= 기존 '지원 모드')
 *  · normal 보통 — 기본 규칙
 *  · hard   어려움 — 시작 자금 −30% · 초기 식량 −1 · 발전 자금 +20%
 * 예전 세이브·방의 `support: true`는 easy로 호환한다.
 */
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface CountryDef {
  id: CountryId;
  name: string;
  short: string;
  flag: string;
  capital: string;
  lon: number;
  lat: number;
  color: string;
  /** 발전 보너스가 붙는 특화 자원 */
  specialty: ResourceKey;
  specialtyLabel: string;
  tagline: string;
  produce: Resources;
  start: Resources;
  /** 발전 시 다음 라운드부터 오르는 특화 생산량 (기본 1, 독일 2) */
  devQty?: number;
  /** 국가 고유 능력 한 줄 */
  ability: string;
  abilityDetail: string;
  labelDx?: number;
  labelDy?: number;
}

export interface PlayerStats {
  devs: number;
  trades: number;
  tradeOffers: number;
  tradeSuccess: number;
  contracts: number;
  alliances: number;
  betrayals: number;
  bids: number;
}

/**
 * v11.0 — 외교 기억의 종류. 실제로 일어난 사건만 기록하고 유효 라운드가 지나면 지운다.
 *  · tradeCrisis  유지비 위기를 해결해 준 무역 → 3라운드간 수락 기준 완화
 *  · aidCrisis    위기 상황에서 받은 원조 → 4라운드간 수락 기준 완화 + 우선 검토
 *  · steadyTrade  지속적인 상호 이익 거래 → 3라운드간 교역 대상 우선순위 상승
 *  · betrayal     동맹 배신 → 5라운드간 수락 기준 강화
 */
export type DipMemoryKind = 'tradeCrisis' | 'aidCrisis' | 'steadyTrade' | 'betrayal';

export interface DiploMemory {
  kind: DipMemoryKind;
  /** 기억의 대상 나라 */
  otherId: string;
  /** 기록한 라운드 */
  round: number;
  /** 이 라운드까지 유효(포함) */
  until: number;
}

/** 별 획득 내역 — 발전·교역·계약·유지비·목표·경제 + v5.3 동맹·배신 */
export interface StarBreak {
  dev: number;
  trade: number;
  contract: number;
  upkeep: number;
  goal: number;
  /** 종료 시 자원 환산 가치(경제력) 1위 +1 */
  economy: number;
  /** 게임 첫 동맹 체결 +1 (게임당 1회) */
  alliance: number;
  /** 🎁 원조 — 내가 준 원조가 성사될 때마다 +1 (최대 2) */
  aid: number;
  /** 2번째 배신부터 국제 신뢰도 하락 (배신마다 −1) */
  betray: number;
  /** v7.1 비교안 전용 — 무역 1위 공개상 (⭐+2 단독 / +1 공동) */
  tradeAward?: number;
  /** v7.1 비교안 전용 — 원조 1위 공개상 (⭐+2 단독 / +1 공동) */
  aidAward?: number;
}

export interface Player {
  id: string;
  country: CountryId;
  name: string;
  isAI: boolean;
  /**
   * v8.4 방장 AI 대행 — 원래 사람 좌석인데 방장이 잠시 AI에게 맡긴 상태.
   * 켜지면 isAI = true와 함께 서고, 본인이 다시 접속하면 둘 다 false로 돌아간다.
   */
  aiStandIn?: boolean;
  style: Strategy;
  res: Resources;
  /** 입찰로 잠근 자원 — 배신 탈취에서 보호된다 */
  locked: Resources;
  /** 국가 발전 Lv.1~5 */
  dev: number;
  /** 다음 라운드부터 적용될 생산 보너스 */
  pendingBonus: Partial<Resources>;
  /** 이미 적용된 생산 보너스 */
  prodBonus: Resources;
  stars: number;
  starBreak: StarBreak;
  stats: PlayerStats;
  /** v11.2 — 난이도. 예전 세이브는 없으면 support로 판정한다(easy/normal) */
  difficulty?: Difficulty;
  /** v11.2 이전 이름 — 지원 모드(어린이·초보). difficulty === 'easy'와 같다 */
  support: boolean;
  /** 참모 추천 표시 */
  advisor: boolean;
  /** 신규 교역 상대 — 최초 실질 교환 1회 +2별 */
  partners: string[];
  /** 비밀 목표 후보 2개와 선택 */
  goals: string[];
  goal: string | null;
  /** 동맹 상대 — 최대 2개국(v6.3), 배신 전까지 영구. v8.2에서 '평화 해제'를 없앴다 */
  allyIds: string[];
  /** 동맹별 체결 라운드 — 다음 라운드 생산부터 특화 보너스 */
  allySince: Record<string, number>;
  /** 🎁 원조 제공 성공 횟수 — 최대 2회(⭐+2) */
  aidGiven: number;
  /** 🎁 원조 요청 성공 횟수 — 최대 2회 */
  aidTaken: number;
  /** 같은 나라와 원조를 주고받은 이력 — 방향 무관. v7.3부터 3라운드 뒤 재원조 가능 */
  aidPairs: string[];
  /** v7.3 원조 기록 — 상대별 마지막 원조 성사 라운드 (재원조 쿨타임 판정) */
  aidLastRound?: Record<string, number>;
  /** 게임 중 배신 횟수 — 2번째부터 ⭐−1 */
  betrayCount: number;
  /** 첫 동맹 ⭐+1을 이미 받았는지 (게임당 1회) */
  firstAllianceDone: boolean;
  /** 이 라운드까지 재동맹 금지(배신 직후 2라운드) */
  noAllyUntil: number;
  /**
   * 배신 피해국의 보복 결정 대기 — 동맹이 2개일 때 연속으로 배신당해도 대상이 지워지지 않도록
   * 목록으로 쌓는다. 보복 단행은 자기 차례 1턴을 쓴다.
   */
  retaliationChoices: { betrayerId: string; round: number }[];
  /** 실질 교역한 상대 전부 — 무역왕 목표(모든 상대국과 교역) 판정용 */
  tradePartners: string[];
  /** 상대별 실질 교역 누적 횟수 — 비밀임무 '다자 협력국' 판정 전용(v11.1: 배신해도 지우지 않는다) */
  tradeCounts?: Record<string, number>;
  /**
   * v11.1 — 지도 단골 항로 표시용 누적 교역 횟수.
   * 실질 교역 성사 때마다 tradeCounts와 함께 +1, 배신 시에는 이 값만 지운다(단골 항로만 끊김).
   */
  routeCounts?: Record<string, number>;
  /** 한 번이라도 동맹한 나라 전부 — 외교왕 목표(서로 다른 3개국) 판정용 */
  alliedEver: string[];
  /** 체결 즉시 보상을 이미 받은 나라 쌍 — 배신 뒤 재체결로 중복 획득 금지 */
  alliancePaidPairs: string[];
  /** 보복으로 배신국 특화 생산이 줄어드는 라운드 */
  retaliationPenalty: { round: number; resource: ResourceKey; amount: number } | null;
  /** 라운드당 자원별 시장 매수 수량 */
  marketBought: Partial<Resources>;
  /** 라운드당 자원별 시장 매도 수량 — v7.1 매도 한도 판정용 */
  marketSold?: Partial<Resources>;
  /** 이번 라운드에 이미 거래한 상대 — 같은 라운드 반복 제안 방지 */
  tradedThisRound: string[];
  /** 직전 턴에 한 주요 행동 — 국가 카드에 '직전 🏭 발전'처럼 표시 */
  lastAction?: string;
  /** v8.0 Lv.3 전략 분기 선택 — growth(생산 +1) / influence(별 +1) */
  branchChoice?: 'growth' | 'influence';
  /** 같은 조건 재제안 금지용 */
  rejectedOffers: { key: string; round: number }[];
  foodShort?: boolean;
  /** v11.0 — 외교 기억(사건별 유효 라운드). 협상 수락 기준·교역 우선순위에만 쓰인다 */
  memory?: DiploMemory[];
}

export interface Relation {
  /** -6..6 — 표시는 우호/보통/적대 3단계 */
  score: number;
  /** 이 라운드까지 두 나라 재동맹 금지 */
  noAllyUntil: number;
}

/**
 * 공통 이벤트 대기열 — 사건마다 고유 ID(seq)를 붙여 발생 순서대로 화면에 하나씩 보여 준다.
 * 팝업 중복·연속 사건 누락·라운드 전환으로 인한 알림 누락을 막는 단일 통로다.
 */
export type GameEventKind =
  /** 상대의 제안 — 수락·거절 팝업(DealSheet)이 담당 */
  | 'proposal'
  /** 내가 한 제안(또는 내가 수락)이 성사 — 자원 변화 포함 자동 배너 */
  | 'tradeDone'
  /** 내 제안이 거절됨 — 거절 사유 팝업 */
  | 'tradeRefused'
  /** 다른 국가끼리 동맹 체결 — 짧은 자동 배너 */
  | 'allianceOther'
  /** 내가 동맹을 맺음 — 자동 배너 */
  | 'allianceDone'
  /** 내가 배신당함 — 피해 내역 확인 팝업 */
  | 'betrayed'
  /** 원조 성사 — 자동 배너 */
  | 'aidDone'
  /** 3·6·9R 입찰 공고 — 별도 팝업 */
  | 'bidOpen'
  /** 라운드 종료 입찰 결과 — 별도 팝업 */
  | 'bidResult'
  /** 유지비 부족 — 자원·별 감소 안내 */
  | 'upkeepShort';

export interface GameEvent {
  id: string;
  /** 발생 순서 — 대기열 정렬·중복 방지 키 */
  seq: number;
  round: number;
  kind: GameEventKind;
  /** 이 사건을 팝업·배너로 볼 사람. 'all'이면 모두에게 공개 배너 */
  audience: string;
  /** 목록·로그용 한 줄 */
  text: string;
  data?: {
    fromId?: string;
    byId?: string;
    toId?: string;
    aId?: string;
    bId?: string;
    kind?: 'trade' | 'alliance' | 'aid';
    aidKind?: 'offer' | 'request';
    give?: Partial<Resources>;
    want?: Partial<Resources>;
    reason?: string;
    resource?: ResourceKey;
    amount?: number;
    /** 유지비 부족 자원 목록과 감소 별 */
    short?: ResourceKey[];
    star?: number;
    /** 입찰 정보 */
    title?: string;
    icon?: string;
    minBid?: number;
    reward?: number;
    winnerId?: string | null;
    bids?: { id: string; country: CountryId; qty: number }[];
    /** 최초 교역 별을 받았는지 */
    fresh?: boolean;
    /** v10.0 황금 항로 무역 — 양국 💰+1 */
    golden?: boolean;
    /** v11.0 — 이 판정에 실제로 작동한 외교 기억(대사 근거). 없으면 대사에서 언급하지 않는다 */
    memory?: DipMemoryKind;
  };
}

export type LogKind =
  | 'info'
  | 'trade'
  | 'alliance'
  | 'betray'
  | 'dev'
  | 'contract'
  | 'market'
  | 'event'
  | 'star'
  | 'result';

export interface LogEntry {
  round: number;
  kind: LogKind;
  text: string;
}

export interface NewsItem {
  id: string;
  round: number;
  icon: string;
  text: string;
  tone: 'good' | 'bad' | 'warn' | 'plain';
  /** 속보 1줄 우선순위 — 2 이상(배신·동맹·계약 수주·선두 변경)은 일반 소식에 덮이지 않는다 */
  priority?: number;
  /** 무역 체결 — 품목·수량은 당사자에게만 보여 준다(제3자에겐 비밀 협상) */
  trade?: { aId: string; bId: string; terms: string };
  /** 화면 연출용 — 무역 성사·원조 완료·타국 동맹 체결 배너 */
  flash?: { kind: 'trade' | 'aid' | 'alliance'; aId: string; bId: string };
}

/**
 * v11.0 — 정세 연동 집계. R2·R5·R8 이벤트 추첨 창(직전 이벤트 이후)의 실제 행동을 센다.
 * 특화 자원별 칸은 '그 특화국이 한 행동'을 센다(예: 기술국 발전 → tech.dev).
 */
export interface FlowSpec {
  dev: number;
  trade: number;
  aid: number;
  alliance: number;
}

export interface FlowStats {
  /** 실질 교역 성사 횟수 */
  trades: number;
  /** 유지비 미달 횟수 */
  upkeepFails: number;
  /** 배신 횟수 */
  betrayals: number;
  /** 특화 자원별 행동 집계 — energy(SA·ZA) · tech(KR·DE) · food(BR·AU) · money(US·CN) */
  spec: Record<ResourceKey, FlowSpec>;
}

export interface WorldEvent {
  id: string;
  title: string;
  icon: string;
  detail: string;
  tone: 'good' | 'bad' | 'plain';
  /** 이번 라운드 모든 나라 생산 증감 */
  produce?: Partial<Record<ResourceKey, number>>;
  /** 시장 매수 가격 증감(정수) */
  buyMod?: Partial<Record<ResourceKey, number>>;
  /** 시장 매도 가격 증감(정수) */
  sellMod?: Partial<Record<ResourceKey, number>>;
  /** 발전 자금 비용 배율 */
  devCostRate?: number;
  /** 무역 체결 시 양국 추가 자금 */
  tradeBonus?: number;
  /** 기후 재해 면제국 */
  climateImmune?: CountryId;
}

/** 3·6·9라운드에만 열리는 비공개 특별 계약 */
export interface ContractState {
  id: string;
  /** 입찰이 열리는 라운드(3·6·9) */
  round: number;
  title: string;
  icon: string;
  resource: ResourceKey;
  minBid: number;
  reward: number;
  detail: string;
  /** 비공개 입찰 — 라운드 종료 때 공개 */
  bids: Record<string, number>;
  /** 입찰을 마친 나라 */
  submitted: string[];
  /** 라운드 종료 정산 완료 */
  resolved: boolean;
}

export interface Proposal {
  id: string;
  round: number;
  fromId: string;
  toId: string;
  kind: 'trade' | 'alliance';
  give: Partial<Resources>;
  want: Partial<Resources>;
  /** 최초 제안국 — 응답은 턴을 쓰지 않는다 */
  originId: string;
  /** 역제안 횟수 (최대 1) */
  chain: number;
  note: string;
}

/** AI가 나에게 건 즉시 협상 — 응답(수락·역제안 1회·거절)은 턴을 쓰지 않는다 */
export interface PendingDeal {
  /** 이 협상의 최초 제안자 — 역제안·수락을 거쳐도 황금 항로 보너스·통계가 이 나라에 남는다(v11.2) */
  originId?: string;
  fromId: string;
  toId: string;
  /** aid = 🎁 원조(제공 또는 요청) — 응답은 턴 무료, 역제안 없음 */
  kind: 'trade' | 'alliance' | 'aid';
  /** aid 전용 — 원조 제안 종류(내 자원을 주는 쪽/받는 쪽) */
  aidKind?: 'offer' | 'request';
  /** 제안국이 주는 것 */
  give: Partial<Resources>;
  /** 제안국이 받는 것 */
  want: Partial<Resources>;
  /** 0=최초 제안, 1=역제안 */
  chain: number;
  note: string;
  /** 응답자에게 남은 역제안 횟수 */
  counterLeft: number;
}

/** 공개 경쟁상 결과 — 단독 1위 ⭐+2 · 동률(공동 1위) 각 ⭐+1 */
export interface AwardResult {
  /** 수상국 id */
  ids: string[];
  /** 수상국이 받은 별 (2 또는 1) */
  star: number;
  /** 공동 1위인가 */
  tie: boolean;
  /** 국가별 지표값 (경제력 환산·교역 횟수·원조 성사 횟수) */
  metric: Record<string, number>;
}

export interface RoundReport {  round: number;
  contractWinnerId: string | null;
  contractTitle: string;
  contractIcon?: string;
  contractReward: number;
  contractBidTotal: number;
  contractBidders: number;
  /** 정산과 함께 공개되는 참가국별 제출 수량 — 입찰 결과 모달용 */
  contractBids?: { id: string; country: CountryId; qty: number }[];
  contractResource?: ResourceKey;
  upkeep: Record<string, boolean>;
  starDelta: Record<string, number>;
  lines: string[];
}

export type Phase = 'goal' | 'play' | 'finished';

/** v9.1 — 라운드 종료 시점의 국가별 총 별 스냅샷 (결과 화면 ⭐ 추이 차트) */
export interface StarPoint {
  round: number;
  /** playerId → 총 별 */
  stars: Record<string, number>;
}

/** v9.1 — '당신이 만든 세계의 역사' 타임라인 한 줄 (실제로 일어난 사건만) */
export interface HistoryBeat {
  /** 중복 방지 키 (`betray-R5-ai-1-ai-2` 등) */
  key: string;
  round: number;
  icon: string;
  text: string;
  tone: 'good' | 'bad' | 'plain';
}

export type Action =
  | { type: 'setGoal'; goal: string }
  | { type: 'dev'; bonusPick?: 'energy' | 'tech'; branch?: 'growth' | 'influence' }
  | { type: 'tradeOffer'; target: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'market'; buys: Partial<Resources>; sells: Partial<Resources> }
  | { type: 'bid'; qty: number }
  | { type: 'allianceOffer'; target: string }
  | { type: 'aidOffer'; target: string; give: Partial<Resources> }
  | { type: 'aidRequest'; target: string; want: Partial<Resources> }
  | { type: 'betray'; target: string }
  | { type: 'retaliate'; yes: boolean; target?: string }
  | { type: 'tradeAccept'; proposalId: string }
  | { type: 'tradeReject'; proposalId: string }
  | { type: 'tradeCounter'; proposalId: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'allianceAccept'; proposalId: string }
  | { type: 'allianceReject'; proposalId: string }
  | { type: 'dealAccept' }
  | { type: 'dealReject' }
  | { type: 'dealCounter'; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'pass' };

export interface ActionResult {
  ok: boolean;
  state: GameState;
  message: string;
}

export interface GameState {
  version: number;
  seed: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  players: Player[];
  relations: Record<string, Relation>;
  proposals: Proposal[];
  /** AI가 나에게 건 즉시 협상 — 응답 전에는 다른 행동을 할 수 없다 */
  pendingDeal: PendingDeal | null;
  /** 직전 선두 — 선두가 바뀌면 중요 속보 */
  leaderId: string;
  /** 이번(또는 다음) 특별 계약 — bids는 비공개 */
  contract: ContractState;
  event: WorldEvent | null;
  /** v11.2 — 직전 정세 이벤트 id. 이벤트가 없는 라운드(R3·R4·R6·R7)에도 남아
   *  다음 추첨(R2→R5→R8)에서 직전과 같은 이벤트가 연속으로 나오지 않게 한다. */
  lastEventId?: string;
  news: NewsItem[];
  log: LogEntry[];
  starLog: { round: number; playerId: string; source: keyof StarBreak; delta: number; note: string }[];
  roundReport: RoundReport | null;
  /** 이번 라운드 8칸 순서(4개국 × 2순환) */
  turnOrder: string[];
  /** 1라운드 선공 자리 — 게임마다 무작위 */
  startSeat: number;
  turnIndex: number;
  activeId: string;
  /** 모든 상태 변경마다 +1 — 온라인 동기화 순서 판단 */
  turnSerial: number;
  myId: string;
  winnerIds: string[];
  endedReason?: 'stars' | 'rounds';
  /** 비밀 목표 달성 여부(게임 종료 시 공개) */
  goalResults?: Record<string, boolean>;
  /** 종료 시 별이 같아 경제력으로 우승이 갈린 경우 */
  tiebreak?: { reason: 'economy'; ids: string[] } | null;
  /** 종료 시 각국 경제력(자원 환산 가치) */
  economyFinal?: Record<string, number>;
  /** v7.1 공개 경쟁상 3종 결과 — 수상국·별·지표값 */
  awards?: Record<'economy' | 'trade' | 'aid', AwardResult>;
  /** 이번 라운드 각국 생산량(표시용) */
  production: Record<string, Resources>;
  /** 공통 이벤트 대기열 — 발생 순서대로 하나씩 처리한다 */
  events: GameEvent[];
  eventSeq: number;
  /** v9.1 — 라운드별 총 별 스냅샷(결과 화면 추이 차트). 예전 세이브는 비어 있다 */
  starHistory?: StarPoint[];
  /** v9.1 — 핵심 사건 기록(첫 동맹·계약·배신·선두 탈환·유지비·최종) */
  history?: HistoryBeat[];
  /** v10.0 — 이번 라운드 황금 항로(이 두 나라가 실질 교역을 성사하면 양국 💰+1) */
  goldenRoute?: [string, string];
  /** 지도 붉은선 연출용 — 마지막 배신(탈취 내역 포함) */
  lastBetrayal: {
    byId: string;
    toId: string;
    round: number;
    serial: number;
    resource: ResourceKey;
    amount: number;
  } | null;
  /** v11.0 — 정세 연동 누적 집계(게임 전체) */
  flow?: FlowStats;
  /** v11.0 — 마지막 이벤트 추첨 시점의 집계 스냅샷(추첨 창의 시작점) */
  flowBase?: FlowStats;
  /**
   * v11.0 — 최근 AI 판정에서 실제로 작동한 외교 기억.
   * 협상 대사는 이 값이 같은 상대·같은 라운드일 때만 기억을 말한다(일어나지 않은 일 금지).
   */
  memoryUse?: { aiId: string; otherId: string; kind: DipMemoryKind; round: number; serial: number } | null;
}
