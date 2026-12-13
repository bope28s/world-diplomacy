import type { ResourceKey } from '../types';

export interface ContractDef {
  id: string;
  title: string;
  icon: string;
  resource: ResourceKey;
  detail: string;
}

/** 라운드마다 하나씩 열리는 국제 특별 계약 풀 */
export const CONTRACT_POOL: ContractDef[] = [
  {
    id: 'world-food',
    title: '세계 식량 공급',
    icon: '🌾',
    resource: 'food',
    detail: '굶주린 지역에 식량을 공급합니다. 가장 많이 내놓은 나라가 수주합니다.',
  },
  {
    id: 'energy-grid',
    title: '에너지 인프라',
    icon: '⚡',
    resource: 'energy',
    detail: '대륙을 잇는 송전망을 깝니다. 에너지를 가장 많이 투입한 나라가 수주합니다.',
  },
  {
    id: 'ai-project',
    title: '첨단 AI 프로젝트',
    icon: '🔬',
    resource: 'tech',
    detail: '세계 공동 AI 연구단을 꾸립니다. 기술을 가장 많이 낸 나라가 수주합니다.',
  },
  {
    id: 'disaster-relief',
    title: '재난 복구 사업',
    icon: '🌪️',
    resource: 'energy',
    detail: '대규모 재해 복구에 에너지를 쏟습니다. 최다 투입국이 수주합니다.',
  },
  {
    id: 'grain-reserve',
    title: '곡물 비축 사업',
    icon: '🚜',
    resource: 'food',
    detail: '세계 곡물 비축고를 세웁니다. 식량 최다 투입국이 수주합니다.',
  },
  {
    id: 'space-dev',
    title: '우주 개발 프로젝트',
    icon: '🚀',
    resource: 'tech',
    detail: '달 궤도 정거장을 짓습니다. 기술 최다 투입국이 수주합니다.',
  },
  {
    id: 'finance-fund',
    title: '글로벌 금융 펀드',
    icon: '🏦',
    resource: 'money',
    detail: '세계 금융 안전망을 만듭니다. 자금을 가장 많이 출자한 나라가 수주합니다.',
  },
  {
    id: 'health-drive',
    title: '세계 보건 지원',
    icon: '💉',
    resource: 'money',
    detail: '백신과 의료 인력을 보냅니다. 자금 최다 출자국이 수주합니다.',
  },
  {
    id: 'rail-road',
    title: '대륙 철도 건설',
    icon: '🚄',
    resource: 'energy',
    detail: '대륙을 가로지르는 철도를 깝니다. 에너지 최다 투입국이 수주합니다.',
  },
  {
    id: 'tourism-boom',
    title: '관광 르네상스',
    icon: '🎡',
    resource: 'money',
    detail: '세계 관광 캠페인을 엽니다. 자금 최다 출자국이 수주합니다.',
  },
  {
    id: 'chip-alliance',
    title: '반도체 동맹',
    icon: '💠',
    resource: 'tech',
    detail: '세계 반도체 공급망을 묶습니다. 기술 최다 투입국이 수주합니다.',
  },
  {
    id: 'green-deal',
    title: '그린 뉴딜',
    icon: '🌱',
    resource: 'energy',
    detail: '재생에너지 전환 사업입니다. 에너지 최다 투입국이 수주합니다.',
  },
];

export function contractDef(id: string): ContractDef | undefined {
  return CONTRACT_POOL.find((c) => c.id === id);
}
