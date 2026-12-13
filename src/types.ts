/** 『작은 지구: 세계 외교 대전』 v4 — 1턴 1행동·교차 턴 */

export type CountryId = 'KR' | 'US' | 'CN' | 'DE' | 'BR' | 'SA' | 'ZA';

export type ResourceKey = 'money' | 'food' | 'energy' | 'tech';
export type Resources = Record<ResourceKey, number>;

/** AI 성향 — 경제형 / 발전형 / 경쟁형 / 외교형 (+ 견제형, 시뮬레이션 전용 고립형) */
export type AIStyle = 'economy' | 'grow' | 'rival' | 'diplomacy' | 'control';
export type Strategy = AIStyle | 'isolate';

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
  /** 국가 고유 능력 한 줄 */
  ability: string;
  abilityDetail: string;
  labelDx?: number;
  labelDy?: number;
}

export interface PlayerStats {
  devs: number;
  contracts: number;
  trades: number;
  alliances: number;
  sanctions: number;
  betrayals: number;
}

/** 별 획득 내역 — 이 네 갈래가 전부다 */
export interface StarBreak {
  dev: number;
  contract: number;
  goal: number;
  upkeep: number;
}

export interface SanctionEntry {
  target: string;
  /** 이 라운드 종료까지 유효(포함) */
  until: number;
}

export interface Player {
  id: string;
  country: CountryId;
  name: string;
  isAI: boolean;
  style: Strategy;
  res: Resources;
  /** 계약 입찰로 잠근 자원 */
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
  /** 지원 모드(어린이·초보) */
  support: boolean;
  /** 참모 추천 표시 */
  advisor: boolean;
  goals: string[];
  goal: string | null;
  /** 동시에 1개국과만 동맹 */
  allyId: string | null;
  allyUntil: number;
  /** 이번 라운드 동맹 무료 무역을 썼는가 */
  allyTradeFreeRound: number;
  /** 무역 제재: 게임당 2회 */
  sanctions: SanctionEntry[];
  sanctionUsed: number;
  /** 배신 피해국 무료 보복 제재 라운드 */
  retaliationRound: number;
  retaliationTarget: string | null;
  /** 무역 체결 대금으로 다음 차례를 넘겨야 하는 횟수 */
  turnDebt: number;
  /** 같은 조건 재제안 금지용 */
  rejectedOffers: { key: string; round: number }[];
  /** 이번 라운드에 낸 무역 제안 수(도배 방지) */
  offersThisTurn: number;
  /** 이번 라운드 시장 매수 수량(자원별) — 안전망 한도 */
  marketBought: Partial<Resources>;
  foodShort?: boolean;
}

export interface Relation {
  /** -6..6 — 표시는 우호/보통/적대 3단계 */
  score: number;
  allianceUntil: number;
}

export type LogKind =
  | 'info'
  | 'trade'
  | 'alliance'
  | 'sanction'
  | 'betray'
  | 'dev'
  | 'contract'
  | 'market'
  | 'event'
  | 'star'
  | 'result'
  | 'goal';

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

export interface ContractState {
  id: string;
  round: number;
  title: string;
  icon: string;
  resource: ResourceKey;
  minBid: number;
  reward: number;
  detail: string;
  bids: Record<string, number>;
}

export interface Proposal {
  id: string;
  round: number;
  fromId: string;
  toId: string;
  kind: 'trade' | 'alliance';
  give: Partial<Resources>;
  want: Partial<Resources>;
  /** 최초 제안국 — 체결 시 이 나라의 턴이 소모된다 */
  originId: string;
  /** 역제안 횟수 (최대 2) */
  chain: number;
  note: string;
}

export interface RoundReport {
  round: number;
  contractWinnerId: string | null;
  contractTitle: string;
  contractReward: number;
  /** 이번 계약에 입찰한 나라 수 */
  bidders: number;
  upkeep: Record<string, boolean>;
  starDelta: Record<string, number>;
  lines: string[];
}

export type Phase = 'goal' | 'play' | 'finished';

export type Action =
  | { type: 'dev' }
  | { type: 'contractBid'; qty: number }
  | { type: 'market'; resource: ResourceKey; side: 'buy' | 'sell'; qty: number }
  | { type: 'tradeOffer'; target: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'tradeAccept'; proposalId: string }
  | { type: 'tradeReject'; proposalId: string }
  | { type: 'tradeCounter'; proposalId: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'allianceOffer'; target: string }
  | { type: 'allianceAccept'; proposalId: string }
  | { type: 'allianceReject'; proposalId: string }
  | { type: 'betray'; target: string }
  | { type: 'sanction'; target: string }
  | { type: 'pass' }
  | { type: 'setGoal'; goal: string };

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
  contract: ContractState;
  event: WorldEvent;
  news: NewsItem[];
  log: LogEntry[];
  starLog: { round: number; playerId: string; source: keyof StarBreak; delta: number; note: string }[];
  roundReport: RoundReport | null;
  /** 이번 라운드 8칸 순서(4개국 × 2순환) */
  turnOrder: string[];
  turnIndex: number;
  activeId: string;
  /** 모든 상태 변경마다 +1 — 온라인 동기화 순서 판단 */
  turnSerial: number;
  myId: string;
  winnerIds: string[];
  endedReason?: 'stars' | 'rounds';
  goalResults?: Record<string, boolean>;
  /** 목표 점수 */
  targetStars: number;
}
