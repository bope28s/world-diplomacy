import { useId } from 'react';
import type { ResourceKey } from '../types';

/**
 * v10.0 — 게임 자체 SVG 아이콘(입체 그라데이션).
 *
 * 이모지(💰🌾⚡🔬⭐)는 기기·OS마다 모양과 크기가 달라 같은 화면에서도
 * 제각각으로 보였다. 자원 바·행동 버튼·미리보기·시트·결과 화면·지도 배지가
 * 모두 같은 그림을 쓰도록 한 벌의 SVG로 그린다.
 *
 *  · money  자금 — 금화(₩ 엠보싱) · 방사형 금빛 그라데이션 + 두툼한 테두리
 *  · food   식량 — 굵직한 황금 이삭 + 초록 잎
 *  · energy 에너지 — 주황·금빛 번개
 *  · tech   기술 — 깔끔한 8각 톱니바퀴(파랑 그라데이션 · 가운데 구멍)
 *  · star   별 — 승점
 *
 * 각 아이콘은 <defs> 그라데이션을 자기 안에 두고(useId로 고유 id) 밝은 보드와
 * 아이보리 시트 양쪽에서 같은 입체감으로 읽힌다. 장식용일 때는 aria-hidden,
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

/** 8각 톱니바퀴 — 둥근 이빨 + 가운데 구멍(evenodd로 구멍을 뚫는다) */
function gearPath(): string {
  const N = 8;
  const OR = 10.1;
  const RR = 7.35;
  const HOLE = 3.15;
  const step = (Math.PI * 2) / N;
  const a0 = -Math.PI / 2;
  const topHalf = step * 0.17;
  const baseHalf = step * 0.29;
  const pt = (r: number, a: number) => `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
  let d = '';
  for (let i = 0; i < N; i += 1) {
    const c = a0 + i * step;
    const p1 = pt(RR, c - baseHalf);
    const p2 = pt(OR, c - topHalf);
    const p3 = pt(OR, c + topHalf);
    const p4 = pt(RR, c + baseHalf);
    const n1 = pt(RR, c + step - baseHalf);
    if (i === 0) d += `M${p1}`;
    else d += `L${p1}`;
    d += `L${p2}A${OR} ${OR} 0 0 1 ${p3}L${p4}`;
    d += `A${RR} ${RR} 0 0 1 ${n1}`;
  }
  d += 'Z';
  // 가운데 구멍(반대 방향 원) — fill-rule evenodd
  d += `M${pt(HOLE, 0)}A${HOLE} ${HOLE} 0 1 0 ${pt(HOLE, Math.PI)}A${HOLE} ${HOLE} 0 1 0 ${pt(HOLE, 0)}Z`;
  return d;
}

const GEAR_D = gearPath();

function Body({ k, uid }: { k: IconKind; uid: string }) {
  const g = (name: string) => `${uid}-${name}`;
  if (k === 'money') {
    return (
      <>
        <defs>
          <radialGradient id={g('m-rim')} cx="34%" cy="26%" r="82%">
            <stop offset="0" stopColor="#FFF4B8" />
            <stop offset="0.45" stopColor="#FFD452" />
            <stop offset="1" stopColor="#D08F14" />
          </radialGradient>
          <radialGradient id={g('m-in')} cx="36%" cy="30%" r="78%">
            <stop offset="0" stopColor="#FFF6C8" />
            <stop offset="0.6" stopColor="#FAD45C" />
            <stop offset="1" stopColor="#EFB02E" />
          </radialGradient>
        </defs>
        {/* 두툼한 금화 테두리 + 안쪽 판 */}
        <circle cx="12" cy="12" r="10.1" fill={`url(#${g('m-rim')})`} stroke="#8A5A0C" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="7.7" fill={`url(#${g('m-in')})`} stroke="#C18A1A" strokeWidth="1.05" />
        {/* ₩ 엠보싱 */}
        <g fill="none" stroke="#7E5209" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.1 9.5 10.05 15.2 12 10.2 13.95 15.2 15.9 9.5" />
          <path d="M8.5 11.7h7" />
          <path d="M8.7 13.5h6.6" />
        </g>
        {/* 입체 하이라이트 */}
        <path d="M4.9 9.2a7.9 7.9 0 0 1 5-5" fill="none" stroke="#FFFBE2" strokeWidth="1.15" strokeLinecap="round" opacity="0.8" />
        <circle cx="6.6" cy="6.6" r="0.85" fill="#FFFDEB" opacity="0.9" />
      </>
    );
  }
  if (k === 'food') {
    const grains: [number, number, number][] = [
      [15.9, 5.7, 2.0],
      [12.5, 8.3, 1.9],
      [15.2, 10.2, 1.9],
      [10.3, 11.1, 1.9],
      [13.0, 13.0, 1.9],
      [8.3, 13.9, 1.8],
      [10.9, 15.9, 1.8],
      [9.0, 17.6, 1.55],
    ];
    return (
      <>
        <defs>
          <radialGradient id={g('f-grain')} cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#FFF2A8" />
            <stop offset="0.55" stopColor="#F8CC54" />
            <stop offset="1" stopColor="#D4921E" />
          </radialGradient>
          <linearGradient id={g('f-leaf')} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#2C8442" />
            <stop offset="0.55" stopColor="#54B458" />
            <stop offset="1" stopColor="#9BE07A" />
          </linearGradient>
          <linearGradient id={g('f-leaf2')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8ED873" />
            <stop offset="1" stopColor="#3A9548" />
          </linearGradient>
        </defs>
        {/* 초록 잎 두 장 */}
        <path d="M3.2 20.8c.2-3.9 2.7-6.7 6.8-7.2-.2 3.7-2.7 6.5-6.8 7.2z" fill={`url(#${g('f-leaf')})`} stroke="#236E36" strokeWidth="0.95" strokeLinejoin="round" />
        <path d="M20.8 18.4c-1.9-.5-3.6-1.8-4.7-3.9 2.3.2 4.1 1.4 4.7 3.9z" fill={`url(#${g('f-leaf2')})`} stroke="#236E36" strokeWidth="0.9" strokeLinejoin="round" />
        {/* 줄기 */}
        <path d="M7 20.6C9.7 16.9 12.2 12.4 14.2 7.2" fill="none" stroke="#A9761F" strokeWidth="1.8" strokeLinecap="round" />
        {/* 굵직한 황금 이삭 */}
        <g>
          {grains.map(([cx, cy, r], i) => (
            <g key={i}>
              <circle cx={cx} cy={cy} r={r} fill={`url(#${g('f-grain')})`} stroke="#A46812" strokeWidth="0.8" />
              <circle cx={cx - r * 0.32} cy={cy - r * 0.34} r={r * 0.3} fill="#FFFBE0" opacity="0.8" />
            </g>
          ))}
        </g>
      </>
    );
  }
  if (k === 'energy') {
    return (
      <>
        <defs>
          <linearGradient id={g('e-bolt')} x1="0.2" y1="0" x2="0.8" y2="1">
            <stop offset="0" stopColor="#FFF27A" />
            <stop offset="0.45" stopColor="#FFAE24" />
            <stop offset="1" stopColor="#EE541C" />
          </linearGradient>
        </defs>
        <path
          d="M14.4 1.9 4.6 13.9h5.9L8.6 22.3 19.7 9.4h-6.2z"
          fill={`url(#${g('e-bolt')})`}
          stroke="#A63F0C"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path d="M13.4 4.6 7 12.8h4.2l-1 5.4" fill="none" stroke="#FFFBD2" strokeWidth="0.95" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
      </>
    );
  }
  if (k === 'tech') {
    return (
      <>
        <defs>
          <linearGradient id={g('t-gear')} x1="0.12" y1="0.08" x2="0.88" y2="0.95">
            <stop offset="0" stopColor="#93C8FF" />
            <stop offset="0.42" stopColor="#4C90F2" />
            <stop offset="1" stopColor="#1D4DB4" />
          </linearGradient>
          <linearGradient id={g('t-rim')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2E6BD8" />
            <stop offset="1" stopColor="#12317F" />
          </linearGradient>
        </defs>
        {/* 8각 톱니바퀴 — 가운데 구멍은 evenodd */}
        <path d={GEAR_D} fill={`url(#${g('t-gear')})`} stroke={`url(#${g('t-rim')})`} strokeWidth="1.15" strokeLinejoin="round" fillRule="evenodd" />
        {/* 테두리 안쪽 비스듬한 하이라이트 + 구멍 둘레 그늘 */}
        <path d="M4.6 8.6a8.1 8.1 0 0 1 5.3-4.3" fill="none" stroke="#D6EAFF" strokeWidth="1.15" strokeLinecap="round" opacity="0.75" />
        <circle cx="12" cy="12" r="4.35" fill="none" stroke="#173E95" strokeWidth="0.9" opacity="0.55" />
        <circle cx="12" cy="12" r="3.15" fill="none" stroke="#D9ECFF" strokeWidth="0.85" opacity="0.6" />
      </>
    );
  }
  if (k === 'star') {
    return (
      <>
        <defs>
          <linearGradient id={g('s-fill')} x1="0.15" y1="0.05" x2="0.85" y2="0.95">
            <stop offset="0" stopColor="#FFF6B0" />
            <stop offset="0.5" stopColor="#F9CE52" />
            <stop offset="1" stopColor="#DD971C" />
          </linearGradient>
        </defs>
        <path
          d="M12 2.2l3 6.05 6.7.98-4.85 4.72 1.15 6.68L12 17.5l-6 3.13 1.15-6.68L2.3 9.23l6.7-.98z"
          fill={`url(#${g('s-fill')})`}
          stroke="#A9761D"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path d="M12 5.7l1.75 3.55 3.9.57-2.85 2.75.7 3.9L12 14.6z" fill="#FFF7C8" opacity="0.75" />
      </>
    );
  }
  return null;
}

export default function ResourceIcon({
  k,
  size = 18,
  title,
  className,
}: {
  k: IconKind;
  /** px — 글자 옆에 쓸 때는 생략(18px)하고 CSS로 맞춘다 */
  size?: number;
  /** 홀로 쓰일 때 읽어 줄 이름. 없으면 장식으로 본다 */
  title?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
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
      <Body k={k} uid={uid} />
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
  | 'turn'
  | 'betray'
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
  turn: '턴 넘김',
  betray: '배신',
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
  if (k === 'turn') {
    // 턴 넘김 — 앞으로 보내는 두 겹 화살표
    return (
      <>
        <path d="M4.2 6.6l5.4 5.4-5.4 5.4" fill="none" stroke="#8FC7F0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12.4 6.6l5.4 5.4-5.4 5.4" fill="none" stroke="#F6C94E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M19.6 5.6v12.8" stroke="#DCEBFA" strokeWidth="2" strokeLinecap="round" />
      </>
    );
  }
  if (k === 'betray') {
    // v10.2 배신 — 붉은 칼날에 금빛 손잡이(동맹 파기)
    return (
      <>
        <path d="M19.4 4.6l-9.8 9.8-2.6-2.6 9.8-9.8 2.6 2.6z" fill="#E07B6E" stroke="#9B3F36" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M6.4 11.4l4.4 4.4" stroke="#F6C94E" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M9.2 13.8l-4.3 4.3" stroke="#C08F31" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M14.4 9.6l-2.6-2.6" stroke="#FFD9D2" strokeWidth="0.9" strokeLinecap="round" opacity="0.7" />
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
  size = 16,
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
  size = 15,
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
