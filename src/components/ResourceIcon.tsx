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
 *  · tech   기술 — 오션 블루 반도체 칩(핀·회로)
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
    // v9.4 — 플라스크(❌ 14px에서 약병으로 보임) → 반도체 칩.
    //   네 면의 핀 + 밝은 회로판 + 금빛 코어로 14px에서도 '칩'으로 읽힌다.
    return (
      <>
        <g stroke="#2F6F9E" strokeWidth="1.6" strokeLinecap="round">
          <path d="M8.3 2.9v2.3M12 2.9v2.3M15.7 2.9v2.3M8.3 18.8v2.3M12 18.8v2.3M15.7 18.8v2.3M2.9 8.3h2.3M2.9 12h2.3M2.9 15.7h2.3M18.8 8.3h2.3M18.8 12h2.3M18.8 15.7h2.3" />
        </g>
        <rect x="5.2" y="5.2" width="13.6" height="13.6" rx="2.8" fill="#5AA9E0" stroke="#2F6F9E" strokeWidth="1.6" />
        <rect x="8.2" y="8.2" width="7.6" height="7.6" rx="1.6" fill="#DCEFFC" stroke="#2F6F9E" strokeWidth="1.1" />
        <path d="M12 8.4v2.2M12 13.4v2.2M8.4 12h2.2M13.4 12h2.2" stroke="#6FA9CE" strokeWidth="1.1" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.7" fill="#F6C94E" stroke="#C08F31" strokeWidth="0.8" />
      </>
    );
  }
  if (k === 'star') {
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
  return null;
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

/* ───────────── v9.3 — 자원이 아닌 UI 아이콘까지 같은 SVG 체계로 ───────────── */

/**
 * v9.3 — 남아 있던 이모지(🏭🤝🌐🎁🧭🏅🏆👑🎯🔊🔇)를 같은 24×24 SVG 체계로.
 * 자원 아이콘과 같은 몸통·테두리 규칙(중간 밝기 몸통 + 진한 테두리)을 써서
 * 다크 보드와 아이보리 시트 양쪽에서 같은 무게로 보인다.
 */
export type UiIconKind =
  | 'dev'
  | 'trade'
  | 'diplomacy'
  | 'aid'
  | 'compass'
  | 'medal'
  | 'trophy'
  | 'crown'
  | 'goal'
  | 'sound'
  | 'mute';

const UI_NAME: Record<UiIconKind, string> = {
  dev: '발전',
  trade: '무역',
  diplomacy: '외교',
  aid: '원조',
  compass: '참모',
  medal: '공개상',
  trophy: '특별 계약',
  crown: '선두',
  goal: '비밀임무',
  sound: '소리 켜짐',
  mute: '소리 꺼짐',
};

function UiBody({ k }: { k: UiIconKind }) {
  if (k === 'dev') {
    // 공장 — 톱니 지붕 + 굴뚝 두 개(발전 단계가 오르는 느낌으로 금빛)
    return (
      <>
        <path d="M3.4 19.6V10.2l4.6 2.6V10l4.6 2.6V8.4l7.9 4.4v6.8z" fill="#F6C94E" stroke="#A9761D" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M5.4 19.4v-2.6h2.8v2.6M10.6 19.4v-2.6h2.8v2.6" stroke="#8A5D14" strokeWidth="1.1" />
        <path d="M15.9 8V4.2h2.1V9.7" fill="#E7B23B" stroke="#A9761D" strokeWidth="1.2" strokeLinejoin="round" />
        <circle cx="6.8" cy="6.6" r="1.5" fill="#FFE9A8" stroke="#C08F31" strokeWidth="0.9" />
      </>
    );
  }
  if (k === 'trade') {
    // 교환 — 위아래로 도는 두 화살표(수출·수입)
    return (
      <>
        <path d="M4.1 9.3h12.6l-2.6-2.8" fill="none" stroke="#3FA97A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M19.9 14.7H7.3l2.6 2.8" fill="none" stroke="#2F8A61" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="9.4" fill="none" stroke="#4CB985" strokeWidth="1.1" opacity="0.5" />
      </>
    );
  }
  if (k === 'diplomacy') {
    // 외교 — 지구본(경선·위선)과 궤도 점
    return (
      <>
        <circle cx="12" cy="12" r="8.6" fill="#DCEBFA" stroke="#3D7FB8" strokeWidth="1.5" />
        <path d="M12 3.4c2.9 2.4 2.9 14.8 0 17.2M12 3.4c-2.9 2.4-2.9 14.8 0 17.2" fill="none" stroke="#5A97CB" strokeWidth="1.1" />
        <path d="M3.6 12h16.8M4.7 8.2h14.6M4.7 15.8h14.6" fill="none" stroke="#5A97CB" strokeWidth="1" />
        <circle cx="18.4" cy="5.9" r="1.7" fill="#F6C94E" stroke="#C08F31" strokeWidth="0.8" />
      </>
    );
  }
  if (k === 'aid') {
    // 원조 — 리본을 맨 선물 상자
    return (
      <>
        <rect x="3.9" y="10.2" width="16.2" height="9.6" rx="1.8" fill="#F0857A" stroke="#B25048" strokeWidth="1.4" />
        <rect x="3.2" y="6.5" width="17.6" height="4.3" rx="1.4" fill="#F7A79D" stroke="#B25048" strokeWidth="1.3" />
        <path d="M12 6.5v13.3" stroke="#F6C94E" strokeWidth="2.1" />
        <path d="M12 6.2c-1.6-2.7-4.5-2.5-4.4-.7.1 1.4 2.4 1.6 4.4.7zm0 0c1.6-2.7 4.5-2.5 4.4-.7-.1 1.4-2.4 1.6-4.4.7z" fill="#F6C94E" stroke="#B9853A" strokeWidth="1" strokeLinejoin="round" />
      </>
    );
  }
  if (k === 'compass') {
    // 참모 — 나침반
    return (
      <>
        <circle cx="12" cy="12" r="8.8" fill="#EAF2FB" stroke="#3D7FB8" strokeWidth="1.6" />
        <path d="M15.6 8.4l-2.2 5.1-5 2.1 2.2-5.1z" fill="#F0857A" stroke="#B25048" strokeWidth="1" strokeLinejoin="round" />
        <path d="M12 2.2v1.6M12 20.2v1.6M2.2 12h1.6M20.2 12h1.6" stroke="#3D7FB8" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.2" fill="#3D7FB8" />
      </>
    );
  }
  if (k === 'medal') {
    // 공개상 — 리본을 단 메달
    return (
      <>
        <path d="M8.2 2.8h3.2l1.4 5.2h-3.2zM15.8 2.8h-3.2l-1.4 5.2h3.2z" fill="#5A97CB" stroke="#2F6C9E" strokeWidth="1" strokeLinejoin="round" />
        <circle cx="12" cy="15.1" r="5.9" fill="#F6C94E" stroke="#A9761D" strokeWidth="1.6" />
        <circle cx="12" cy="15.1" r="3.5" fill="#FFE9A8" stroke="#D9A63A" strokeWidth="1" />
        <path d="M12 12.7l.9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z" fill="#D9A63A" />
      </>
    );
  }
  if (k === 'trophy') {
    // 특별 계약 — 트로피
    return (
      <>
        <path d="M7 4h10v4.4a5 5 0 0 1-10 0z" fill="#F6C94E" stroke="#A9761D" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M7 5.4H4.3v1.7A3.4 3.4 0 0 0 7.6 10.4M17 5.4h2.7v1.7a3.4 3.4 0 0 1-3.3 3.3" fill="none" stroke="#C08F31" strokeWidth="1.2" />
        <path d="M12 13.4v3.4M8.6 20.4h6.8M9.8 16.8h4.4" fill="none" stroke="#A9761D" strokeWidth="1.7" strokeLinecap="round" />
      </>
    );
  }
  if (k === 'crown') {
    return (
      <>
        <path d="M3.4 7.2l4.1 3.1L12 4l4.5 6.3 4.1-3.1-2 11H5.4z" fill="#F6C94E" stroke="#A9761D" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="3.4" cy="6.6" r="1.3" fill="#FFE9A8" stroke="#C08F31" strokeWidth="0.8" />
        <circle cx="20.6" cy="6.6" r="1.3" fill="#FFE9A8" stroke="#C08F31" strokeWidth="0.8" />
        <circle cx="12" cy="4" r="1.4" fill="#FFE9A8" stroke="#C08F31" strokeWidth="0.8" />
      </>
    );
  }
  if (k === 'goal') {
    // 비밀임무 — 과녁
    return (
      <>
        <circle cx="12" cy="12" r="9" fill="#F0857A" stroke="#B25048" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="6.1" fill="#FFFAF2" stroke="#B25048" strokeWidth="1.2" />
        <circle cx="12" cy="12" r="3.2" fill="#F0857A" stroke="#B25048" strokeWidth="1.1" />
        <circle cx="12" cy="12" r="1" fill="#B25048" />
      </>
    );
  }
  if (k === 'sound') {
    return (
      <>
        <path d="M4.2 9.2h3.4l4.4-4v13.6l-4.4-4H4.2z" fill="#DCEBFA" stroke="#2F5F86" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M15.2 8.7a4.7 4.7 0 0 1 0 6.6M17.6 6.2a8 8 0 0 1 0 11.6" fill="none" stroke="#2F5F86" strokeWidth="1.5" strokeLinecap="round" />
      </>
    );
  }
  // mute
  return (
    <>
      <path d="M4.2 9.2h3.4l4.4-4v13.6l-4.4-4H4.2z" fill="#DCEBFA" stroke="#2F5F86" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M15.4 9.4l4.6 5.2M20 9.4l-4.6 5.2" stroke="#B25048" strokeWidth="1.7" strokeLinecap="round" />
    </>
  );
}

/** 자원이 아닌 UI 아이콘 — 자원 아이콘과 같은 크기·정렬 규칙 */
export function UIIcon({
  k,
  size = 14,
  title,
  className,
}: {
  k: UiIconKind;
  size?: number;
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
      <UiBody k={k} />
    </svg>
  );
}

export function uiIconName(k: UiIconKind): string {
  return UI_NAME[k];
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
