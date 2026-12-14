/** 『세계 외교 대전』(WORLD DIPLOMACY) v6.3 — 4대 행동(발전·무역·외교·원조) · 10라운드 완주 · 다중 동맹 */

export type CountryId = 'KR' | 'US' | 'CN' | 'DE' | 'BR' | 'SA' | 'ZA' | 'AU';

export type ResourceKey = 'money' | 'food' | 'energy' | 'tech';
export type Resources = Record<ResourceKey, number>;

/** AI 성향 — 경제형 / 발전형 / 경쟁형 / 외교형 (+ 시뮬레이션 전용 균형형) */
export type Strategy = 'economy' | 'grow' | 'rival' | 'diplomacy' | 'balance';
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
}

export interface Player {
  id: string;
  country: CountryId;
  name: string;
  isAI: boolean;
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
  /** 지원 모드(어린이·초보) */
  support: boolean;
  /** 참모 추천 표시 */
  advisor: boolean;
  /** 신규 교역 상대 — 최초 실질 교환 1회 +2별 */
  partners: string[];
  /** 비밀 목표 후보 2개와 선택 */
  goals: string[];
  goal: string | null;
  /** 동맹 상대 — 최대 2개국(v6.3), 배신·해제 전까지 영구 */
  allyIds: string[];
  /** 동맹별 체결 라운드 — 다음 라운드 생산부터 특화 보너스 */
  allySince: Record<string, number>;
  /** 🎁 원조 제공 성공 횟수 — 최대 2회(⭐+2) */
  aidGiven: number;
  /** 🎁 원조 요청 성공 횟수 — 최대 2회 */
  aidTaken: number;
  /** 같은 나라와 원조를 주고받은 이력 — 방향 무관 게임당 1회 */
  aidPairs: string[];
  /** 게임 중 배신 횟수 — 2번째부터 ⭐−1 */
  betrayCount: number;
  /** 첫 동맹 ⭐+1을 이미 받았는지 (게임당 1회) */
  firstAllianceDone: boolean;
  /** 이 라운드까지 재동맹 금지(배신 직후 2라운드) */
  noAllyUntil: number;
  /** 배신 피해국의 보복 결정 대기 — 보복 단행은 자기 차례 1턴을 쓴다 */
  retaliationChoice: { betrayerId: string; round: number } | null;
  /** 보복으로 배신국 특화 생산이 줄어드는 라운드 */
  retaliationPenalty: { round: number; resource: ResourceKey; amount: number } | null;
  /** 라운드당 자원별 시장 매수 수량 */
  marketBought: Partial<Resources>;
  /** 이번 라운드에 이미 거래한 상대 — 같은 라운드 반복 제안 방지 */
  tradedThisRound: string[];
  /** 직전 턴에 한 주요 행동 — 국가 카드에 '직전 🏭 발전'처럼 표시 */
  lastAction?: string;
  /** 같은 조건 재제안 금지용 */
  rejectedOffers: { key: string; round: number }[];
  foodShort?: boolean;
}

export interface Relation {
  /** -6..6 — 표시는 우호/보통/적대 3단계 */
  score: number;
  /** 이 라운드까지 두 나라 재동맹 금지 */
  noAllyUntil: number;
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

export interface RoundReport {
  round: number;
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

export type Action =
  | { type: 'setGoal'; goal: string }
  | { type: 'dev'; bonusPick?: 'energy' | 'tech' }
  | { type: 'tradeOffer'; target: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'market'; buys: Partial<Resources>; sells: Partial<Resources> }
  | { type: 'bid'; qty: number }
  | { type: 'allianceOffer'; target: string }
  | { type: 'allianceRelease'; target?: string }
  | { type: 'aidOffer'; target: string; give: Partial<Resources> }
  | { type: 'aidRequest'; target: string; want: Partial<Resources> }
  | { type: 'betray'; target: string }
  | { type: 'retaliate'; yes: boolean }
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
  /** 이번 라운드 각국 생산량(표시용) */
  production: Record<string, Resources>;
  /** 지도 붉은선 연출용 — 마지막 배신(탈취 내역 포함) */
  lastBetrayal: {
    byId: string;
    toId: string;
    round: number;
    serial: number;
    resource: ResourceKey;
    amount: number;
  } | null;
}
