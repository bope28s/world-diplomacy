import type { ResourceKey } from '../types';

/**
 * v9.2 — 게임 자체 SVG 아이콘.
 *
 * 이모지(💰🌾⚡🔬⭐)는 기기·OS마다 모양과 크기가 달라 같은 화면에서도
 * 제각각으로 보였다. 자원 바·행동 버튼·미리보기·시트·결과 화면·지도 배지가
 * 모두 같은 그림을 쓰도록 한 벌의 SVG로 그린다.
 *
 *  · money  자금 — 아이보리 지폐 + 금빛 테두리(금화가 아니라 지폐라 식량·에너지와 헷갈리지 않는다)
 *  · food   식량 — 세이지 그린 줄기 + 밀 이삭
 *  · energy 에너지 — 골드 번개
 *  · tech   기술 — 오션 블루 플라스크
 *  · star   별 — 승점
 *
 * 색은 다크 보드(#0a1523)와 아이보리 시트(#fdf8ee) 양쪽에서 모두 읽히도록
 * 중간 밝기 몸통 + 진한 테두리를 쓴다. 장식용일 때는 aria-hidden,
 * 홀로 쓰일 때는 title로 이름을 붙인다.
 */
export type IconKind = ResourceKey | 'star';

const NAME: Record<IconKind, string> = {
  money: '자금',
  food: '식량',
  energy: '에너지',
  tech: '기술',
  star: '별',
};

function Body({ k }: { k: IconKind }) {
  if (k === 'money') {
    return (
      <>
        {/* 금화 — 작은 크기에서도 '동전'으로 읽히게 테두리를 두껍게 */}
        <circle cx="12" cy="12" r="9.4" fill="#F3C24F" stroke="#A9761D" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="6.1" fill="#FFE39B" stroke="#D9A63A" strokeWidth="1.2" />
        <path d="M9.4 9.8a3.6 3.6 0 0 1 5.2 0" stroke="#E0A93A" strokeWidth="1.2" strokeLinecap="round" fill="none" />
      </>
    );
  }
  if (k === 'food') {
    return (
      <>
        {/* 줄기 */}
        <path d="M12 21.2V7.4" stroke="#5FA97C" strokeWidth="2" strokeLinecap="round" />
        {/* 밀 이삭 — 좌우 세 쌍 + 끝 알 */}
        <g fill="#EAC06A" stroke="#B9853A" strokeWidth="0.9">
          <ellipse cx="9.1" cy="9.3" rx="2.3" ry="1.5" transform="rotate(-36 9.1 9.3)" />
          <ellipse cx="14.9" cy="9.3" rx="2.3" ry="1.5" transform="rotate(36 14.9 9.3)" />
          <ellipse cx="9.3" cy="13.1" rx="2.3" ry="1.5" transform="rotate(-32 9.3 13.1)" />
          <ellipse cx="14.7" cy="13.1" rx="2.3" ry="1.5" transform="rotate(32 14.7 13.1)" />
          <ellipse cx="9.7" cy="16.8" rx="2.1" ry="1.4" transform="rotate(-28 9.7 16.8)" />
          <ellipse cx="14.3" cy="16.8" rx="2.1" ry="1.4" transform="rotate(28 14.3 16.8)" />
          <ellipse cx="12" cy="5.6" rx="1.8" ry="2.6" />
        </g>
      </>
    );
  }
  if (k === 'energy') {
    return (
      <path
        d="M13.6 2.2 5.1 13.8h5.2L9.4 21.8 18.9 9.6h-5.4z"
        fill="#F6C84A"
        stroke="#C08F31"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    );
  }
  if (k === 'tech') {
    return (
      <>
        {/* 플라스크 — 목·몸통·바닥 액체 */}
        <path
          d="M9.3 3.4h5.4M10.6 3.4v4.3L5.9 17.3a2.7 2.7 0 0 0 2.4 3.9h7.4a2.7 2.7 0 0 0 2.4-3.9L13.4 7.7V3.4"
          fill="#EAF4FC"
          stroke="#3D7FB8"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path d="M7.6 16.6h8.8l1.5 3.1H6.1z" fill="#4C9FDB" />
        <circle cx="10.4" cy="12.4" r="0.9" fill="#4C9FDB" />
        <circle cx="13.3" cy="14.4" r="0.6" fill="#8CC4EA" />
      </>
    );
  }
  return (
    <>
      <path
        d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z"
        fill="#F7C94D"
        stroke="#C08F31"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M12 6.1l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7z" fill="#FFE9A8" opacity="0.85" />
    </>
  );
}

export default function ResourceIcon({
  k,
  size = 14,
  title,
  className,
}: {
  k: IconKind;
  /** px — 글자 옆에 쓸 때는 생략(14px)하고 CSS로 맞춘다 */
  size?: number;
  /** 홀로 쓰일 때 읽어 줄 이름. 없으면 장식으로 본다 */
  title?: string;
  className?: string;
}) {
  return (
    <svg
      className={`ri${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      data-icon={k}
      role={title ? 'img' : undefined}
      aria-label={title ?? undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <Body k={k} />
    </svg>
  );
}

export function iconName(k: IconKind): string {
  return NAME[k];
}

const RES_KEYS: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

/**
 * 자원 묶음을 아이콘 + 수량으로 — `resToText()`의 화면용 짝.
 * (문자열이 필요한 토스트·복사·로그는 계속 resToText를 쓴다)
 */
export function ResText({
  r,
  size = 12,
  empty = '없음',
}: {
  r: Partial<Record<ResourceKey, number>>;
  size?: number;
  empty?: string;
}) {
  const keys = RES_KEYS.filter((k) => (r[k] ?? 0) > 0);
  if (!keys.length) return <>{empty}</>;
  return (
    <>
      {keys.map((k, i) => (
        <span key={k} className="rtext">
          {i > 0 ? ' ' : ''}
          <ResourceIcon k={k} size={size} />
          {r[k]}
        </span>
      ))}
    </>
  );
}
