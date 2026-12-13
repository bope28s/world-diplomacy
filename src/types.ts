export type CountryId =
  | 'KR' | 'US' | 'DE' | 'BR' | 'SA' | 'JP'
  | 'CN' | 'FR' | 'GB' | 'AU' | 'IN' | 'RU' | 'CA' | 'MX' | 'ZA' | 'ID' | 'TR' | 'IT' | 'ES' | 'CL' | 'AR' | 'NG' | 'EG' | 'VN' | 'SG' | 'TH' | 'PH' | 'MY';

export type ResourceKey = 'money' | 'food' | 'energy' | 'tech';
export type Resources = Record<ResourceKey, number>;

export type AIStyle = 'trader' | 'hegemon' | 'pragmatist';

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
  /** 라운드마다 들어오는 기본 생산 */
  produce: Resources;
  /** 시작 자원 */
  start: Resources;
  perks: string[];
  /** 지도 라벨을 겹치지 않게 밀어 주는 값(px) */
  labelDx?: number;
  labelDy?: number;
}

export interface PlayerStats {
  /** 다른 나라에 원조한 횟수 */
  aid: number;
  /** 맺은 동맹 수 */
  alliances: number;
  /** 부과한 관세 횟수 */
  tariffs: number;
  /** 해상 봉쇄 횟수 */
  blockades: number;
  /** 성사시킨 무역 건수 */
  trades: number;
}

export interface Player {
  id: string;
  country: CountryId;
  name: string;
  isAI: boolean;
  aiStyle: AIStyle;
  res: Resources;
  trust: number;
  industry: number;
  research: number;
  ap: number;
  prosperity: number;
  /** 라운드 시작 시 확정된 번영도(누적) */
  banked: number;
  stats: PlayerStats;
  /** 지원 난이도(어린이·초보자) */
  support: boolean;
  /** 외교 참모 한 줄 추천 표시 */
  advisor: boolean;
  /** 배정된 비밀 목표 후보 2장 */
  goals: string[];
  /** 선택한 비밀 목표 */
  goal: string | null;
  /** 사용한 해상 봉쇄 횟수(게임당 2회) */
  blockadeCount: number;
  /** 이 라운드까지 재봉쇄 면역 */
  blockadeImmuneUntil: number;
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
  /** 관세를 부과한 쪽(방향 표시) */
  tariffBy?: string;
  /** 봉쇄를 건 쪽(방향 표시) */
  blockadeBy?: string;
}

export type LogKind = 'info' | 'trade' | 'alliance' | 'tariff' | 'blockade' | 'event' | 'invest' | 'result';

export interface LogEntry {
  round: number;
  kind: LogKind;
  text: string;
}

export interface MarketPrice {
  /** 시세 배율(1.0 = 기준가) */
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
  /** 라운드 한정 시세·생산 보정 */
  price?: Partial<MarketPrice>;
  produce?: Partial<Record<ResourceKey, number>>;
  trust?: number;
}

export type Phase = 'goal' | 'action' | 'summit' | 'emergency' | 'roundEnd' | 'finished';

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

export interface Forecast {
  resource: ResourceKey;
  direction: 'up' | 'down';
  forRound: number;
}

export interface Proposal {
  id: string;
  fromId: string;
  toId: string;
  kind: 'trade' | 'alliance';
  /** 상대가 내놓는 자원 */
  give: Partial<Resources>;
  /** 상대가 받는 자원 */
  want: Partial<Resources>;
  round: number;
  note: string;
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
  event: GlobalEvent | null;
  prices: MarketPrice;
  proposals: Proposal[];
  winnerId: string | null;
  startedAt: number;
  /** 세계 안정도 0~100 */
  stability: number;
  /** 5라운드 세계 정상회담 */
  summit: SummitState | null;
  /** 정상회담 결정이 이후 라운드에 미치는 효과 */
  tradeRegime: SummitChoice | null;
  /** 긴급 정상회담(게임당 1회) */
  emergency: EmergencyState | null;
  emergencyUsed: boolean;
  /** 다음 라운드 경제 예보 */
  forecast: Forecast | null;
  forecastHit?: boolean;
  /** 세계 경제 붕괴(전원 패배) */
  collapsed: boolean;
  /** 최종 목표 달성 여부 */
  goalResults?: Record<string, boolean>;
}
