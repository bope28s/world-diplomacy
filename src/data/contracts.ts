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
    detail: '식량 최다 투입국 수주',
  },
  {
    id: 'energy-grid',
    title: '에너지 인프라',
    icon: '⚡',
    resource: 'energy',
    detail: '에너지 최다 투입국 수주',
  },
  {
    id: 'ai-project',
    title: '첨단 AI 프로젝트',
    icon: '🔬',
    resource: 'tech',
    detail: '기술 최다 투입국 수주',
  },
  {
    id: 'disaster-relief',
    title: '재난 복구 사업',
    icon: '🌪️',
    resource: 'energy',
    detail: '에너지 최다 투입국 수주',
  },
  {
    id: 'grain-reserve',
    title: '곡물 비축 사업',
    icon: '🚜',
    resource: 'food',
    detail: '식량 최다 투입국 수주',
  },
  {
    id: 'space-dev',
    title: '우주 개발 프로젝트',
    icon: '🚀',
    resource: 'tech',
    detail: '기술 최다 투입국 수주',
  },
  {
    id: 'finance-fund',
    title: '글로벌 금융 펀드',
    icon: '🏦',
    resource: 'money',
    detail: '자금 최다 출자국 수주',
  },
  {
    id: 'health-drive',
    title: '세계 보건 지원',
    icon: '💉',
    resource: 'money',
    detail: '자금 최다 출자국 수주',
  },
  {
    id: 'rail-road',
    title: '대륙 철도 건설',
    icon: '🚄',
    resource: 'energy',
    detail: '에너지 최다 투입국 수주',
  },
  {
    id: 'tourism-boom',
    title: '관광 르네상스',
    icon: '🎡',
    resource: 'money',
    detail: '자금 최다 출자국 수주',
  },
  {
    id: 'chip-alliance',
    title: '반도체 동맹',
    icon: '💠',
    resource: 'tech',
    detail: '기술 최다 투입국 수주',
  },
  {
    id: 'green-deal',
    title: '그린 뉴딜',
    icon: '🌱',
    resource: 'energy',
    detail: '에너지 최다 투입국 수주',
  },
];

export function contractDef(id: string): ContractDef | undefined {
  return CONTRACT_POOL.find((c) => c.id === id);
}
