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

export type Phase = 'action' | 'summit' | 'roundEnd' | 'finished';

export type SummitChoice = 'free' | 'protect';

export interface SummitState {
  round: number;
  votes: Record<string, SummitChoice>;
  resolved: SummitChoice | null;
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
}
