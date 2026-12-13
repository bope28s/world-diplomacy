export type CountryId =
  | 'KR' | 'US' | 'DE' | 'BR' | 'SA' | 'JP'
  | 'CN' | 'FR' | 'GB' | 'AU' | 'IN' | 'RU' | 'CA' | 'MX' | 'ZA' | 'ID' | 'TR' | 'IT' | 'ES' | 'CL' | 'AR' | 'NG' | 'EG' | 'VN' | 'SG' | 'TH' | 'PH' | 'MY';

export type ResourceKey = 'money' | 'food' | 'energy' | 'tech';
export type Resources = Record<ResourceKey, number>;

/** AI(과 시뮬레이션) 전략 */
export type Strategy = 'self' | 'trade' | 'contract' | 'grow' | 'attack' | 'balance';
export type AIStyle = Strategy;

export interface CountryDef {
  id: CountryId;
  name: string;
  short: string;
  flag: string;
  capital: string;
  lon: number;
  lat: number;
  color: string;
  specialty: string;
  tagline: string;
  blurb: string;
  /** 라운드마다 들어오는 기본 생산 (일괄 +1 없음) */
  produce: Resources;
  /** 시작 자원 */
  start: Resources;
  /** 결핍 자원 (화면 표시용) */
  lacks: ResourceKey[];
  /** 국가별 보정 — 국민 규모·산업 기반 */
  mods?: { foodUpkeep?: number; energyUpkeep?: number; researchMoney?: number; industryMoney?: number };
  perks: string[];
  /** 지도 라벨을 겹치지 않게 밀어 주는 값(px) */
  labelDx?: number;
  labelDy?: number;
}

export interface PlayerStats {
  aid: number;
  alliances: number;
  tariffs: number;
  blockades: number;
  trades: number;
  betrayals: number;
  contracts: number;
}

/** 별 획득 내역 — 이 다섯 갈래가 전부다 */
export interface StarBreak {
  upkeep: number;
  industry: number;
  research: number;
  contract: number;
  goal: number;
}

export interface Player {
  id: string;
  country: CountryId;
  name: string;
  isAI: boolean;
  strategy: Strategy;
  res: Resources;
  /** 계약 입찰로 잠긴 자원 (res에서 이미 빠져 있음) */
  locked: Resources;
  trust: number;
  industry: number;
  research: number;
  ap: number;
  stars: number;
  starBreak: StarBreak;
  stats: PlayerStats;
  /** 지원 난이도(어린이·초보자) */
  support: boolean;
  /** 외교 참모 한 줄 추천 표시 */
  advisor: boolean;
  goals: string[];
  goal: string | null;
  /** 동시에 한 나라와만 동맹 */
  allyId: string | null;
  /** 배신 사용 여부(게임당 1회) */
  betrayalUsed: boolean;
  /** 이 라운드에 무료 보복 관세 1회 */
  retaliateRound: number;
  blockadeCount: number;
  blockadeImmuneUntil: number;
  /** 이번 라운드 행동을 마쳤는가 */
  done: boolean;
  lastUpkeepOk?: boolean;
}

export interface StarEntry {
  round: number;
  source: keyof StarBreak;
  delta: number;
  note: string;
}

export interface Relation {
  /** 무역 항로가 열려 있는가 */
  trade: boolean;
  /** 이 라운드까지 동맹(포함) */
  allianceUntil: number;
  /** 관세 단계 0~2 */
  tariff: number;
  /** 이 라운드까지 해상 봉쇄 */
  blockedUntil: number;
  /** 국가 간 신뢰도 0~100 (초기 50) */
  trust: number;
  /** 같은 라운드에 무역 보너스를 이미 받은 라운드 */
  lastBonusRound: number;
  /** 관세를 부과한 쪽 */
  tariffBy?: string;
  /** 봉쇄를 건 쪽 */
  blockadeBy?: string;
}

export type LogKind =
  | 'info' | 'trade' | 'alliance' | 'tariff' | 'blockade' | 'event' | 'invest' | 'result' | 'star' | 'contract' | 'betray';

export interface LogEntry {
  round: number;
  kind: LogKind;
  text: string;
}

export interface NewsItem {
  id: string;
  round: number;
  text: string;
  tone: 'good' | 'bad' | 'warn' | 'plain';
}

export interface MarketPrice {
  money: number;
  food: number;
  energy: number;
  tech: number;
}

export interface GlobalEvent {
  id: string;
  title: string;
  icon: string;
  detail: string;
  /** 위기 이벤트 — 원조가 특별한 효과를 낸다 */
  crisis?: boolean;
  price?: Partial<MarketPrice>;
  produce?: Partial<Record<ResourceKey, number>>;
  trust?: number;
}

export type Phase = 'goal' | 'action' | 'summit' | 'emergency' | 'finished';

export type SummitChoice = 'free' | 'protect';

export interface SummitState {
  round: number;
  votes: Record<string, SummitChoice>;
  resolved: SummitChoice | null;
}

export interface EmergencyState {
  votes: Record<string, boolean>;
  resolved: boolean | null;
}

export interface Proposal {
  id: string;
  fromId: string;
  toId: string;
  kind: 'trade' | 'alliance';
  /** 제안자가 내놓는 자원 */
  give: Partial<Resources>;
  /** 제안자가 받는 자원 */
  want: Partial<Resources>;
  round: number;
  note: string;
  /** 최초 제안국 — 무역 성사 시 AP를 내는 쪽 */
  originId: string;
  /** 최초 제안국의 AP를 이미 냈는가 */
  feePaid: boolean;
  /** 역제안 횟수 (2회까지만) */
  chain: number;
  /** 역제안인가 */
  counter?: boolean;
}

/** 매 라운드 열리는 국제 특별 계약 */
export interface ContractState {
  id: string;
  round: number;
  title: string;
  icon: string;
  resource: ResourceKey;
  reward: number;
  detail: string;
  bids: Record<string, number>;
}

export interface RoundReport {
  round: number;
  upkeep: Record<string, boolean>;
  upkeepNeed: Record<string, Resources>;
  contractWinnerId: string | null;
  contractTitle: string;
  contractIcon: string;
  contractReward: number;
  starDelta: Record<string, number>;
  /** 그 라운드에 일어난 주요 사건 (전원 공통) */
  lines: string[];
}

export interface GameState {
  version: number;
  seed: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  players: Player[];
  relations: Record<string, Relation>;
  activeId: string;
  /** 나(사람) 플레이어 */
  myId: string;
  log: LogEntry[];
  news: NewsItem[];
  starLog: StarEntry[];
  event: GlobalEvent | null;
  prices: MarketPrice;
  proposals: Proposal[];
  contract: ContractState | null;
  winnerId: string | null;
  startedAt: number;
  /** 세계 안정도 0~100 */
  stability: number;
  /** 5라운드 세계 정상회담 */
  summit: SummitState | null;
  summitDone: boolean;
  /** 정상회담 결정이 이후 라운드에 미치는 효과 */
  tradeRegime: SummitChoice | null;
  /** 긴급 정상회담(게임당 1회) */
  emergency: EmergencyState | null;
  emergencyUsed: boolean;
  /** 세계 경제 붕괴(전원 패배) */
  collapsed: boolean;
  /** 최종 목표 달성 여부 */
  goalResults?: Record<string, boolean>;
  /** 지난 라운드 정산 요약 */
  roundReport: RoundReport | null;
}
