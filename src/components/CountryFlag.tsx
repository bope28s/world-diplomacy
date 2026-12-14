import { useId, type ReactNode } from 'react';
import type { CountryId } from '../types';

/**
 * 인라인 SVG 국기 (v7.3).
 *
 * 왜: Windows Chrome/Edge에는 유니코드 국기 이모지(🇰🇷 🇺🇸)를 그리는 폰트가 없어
 *     `KR` `US` 같은 지역 코드 글자로 보인다. 화면에 나라 이름이 나오는 곳은
 *     전부 이 컴포넌트로 바꿔 어느 OS에서도 같은 컬러 국기가 보이게 한다.
 *
 * 크기는 CSS가 정한다 — `.cflag { width: 1.42em; height: .95em }` 이므로
 * 부모의 font-size만 맞추면 기존 이모지 크기와 같은 자리를 차지한다.
 */

const STAR = 'M0-1L.2245-.309.951-.309.363.118.588.809 0 .382-.588.809-.363.118-.951-.309-.2245-.309Z';

/** 태극기 — 국기 원도(viewBox 144×96)를 30×20으로 줄여 그대로 옮겼다 */
function Taegeukgi() {
  return (
    <>
      <rect width="30" height="20" fill="#fff" />
      <g transform="translate(15 10) scale(0.2083333)">
        <g stroke="#000" strokeWidth="4">
          <path transform="rotate(33.69006752598)" d="M-50-12v24m6 0v-24m6 0v24m76 0V1m0-2v-11m6 0v11m0 2v11m6 0V1m0-2v-11" />
          <path transform="rotate(-33.69006752598)" d="M-50-12v24m6 0V1m0-2v-11m6 0v24m76 0V1m0-2v-11m6 0v24m6 0V1m0-2v-11" />
        </g>
        <g transform="rotate(33.69006752598)">
          <path fill="#cd2e3a" d="M12 0a18 18 0 11-36 0 24 24 0 1148 0" />
          <path fill="#0047a0" d="M-24 0a24 24 0 1048 0A12 12 0 100 0a12 12 0 11-24 0" />
        </g>
      </g>
    </>
  );
}

/** 남아공 — 국기 원도(viewBox 90×60)를 30×20으로 줄였다. clipPath id는 인스턴스마다 달라야 한다 */
function SouthAfrica() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <>
      <defs>
        <clipPath id={`${uid}t`}>
          <path d="m0 0 15 10L0 20z" />
        </clipPath>
        <clipPath id={`${uid}f`}>
          <path d="m0 0h30v20H0z" />
        </clipPath>
      </defs>
      <path fill="#E03C31" d="m0 0h30v10H15z" />
      <path fill="#001489" d="m0 20h30v-10H15z" />
      <g clipPath={`url(#${uid}f)`} fill="none">
        <path stroke="#FFF" strokeWidth="6.667" d="m30 10H15L0 0v20l15-10" />
        <path fill="#000" stroke="#ffb81c" strokeWidth="6.667" clipPath={`url(#${uid}t)`} d="m0 0 15 10L0 20z" />
        <path stroke="#007749" strokeWidth="4" d="m0 0 15 10h15M0 20l15-10" />
      </g>
    </>
  );
}

const FLAGS: Record<CountryId, ReactNode> = {
  KR: <Taegeukgi />,
  US: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {[0, 2, 4, 6, 8, 10, 12].map((i) => (
        <rect key={i} x="0" y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
      ))}
      <rect width="12.6" height={(7 * 20) / 13} fill="#3c3b6e" />
      {[0, 1, 2, 3, 4].map((row) =>
        Array.from({ length: row % 2 === 0 ? 3 : 2 }).map((_, col) => (
          <circle
            key={`${row}-${col}`}
            cx={1.9 + col * (row % 2 === 0 ? 4.4 : 4.4) + (row % 2 === 0 ? 0 : 2.2)}
            cy={1.55 + row * 2.1}
            r="0.62"
            fill="#fff"
          />
        )),
      )}
    </>
  ),
  CN: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <g transform="translate(6.2 6) scale(3.4)">
        <path d={STAR} fill="#ffde00" />
      </g>
      {[
        [11.4, 2.6],
        [13.6, 4.8],
        [13.6, 7.6],
        [11.4, 9.6],
      ].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(1.25) rotate(18)`}>
          <path d={STAR} fill="#ffde00" />
        </g>
      ))}
    </>
  ),
  DE: (
    <>
      <rect width="30" height="6.667" fill="#000" />
      <rect y="6.667" width="30" height="6.667" fill="#dd0000" />
      <rect y="13.333" width="30" height="6.667" fill="#ffce00" />
    </>
  ),
  BR: (
    <>
      <rect width="30" height="20" fill="#009c3b" />
      <path d="M15 1.5 28.2 10 15 18.5 1.8 10Z" fill="#ffdf00" />
      <circle cx="15" cy="10" r="3.7" fill="#002776" />
      <path d="M11.6 8.5A8 8 0 0 0 18.4 11.5" stroke="#fff" strokeWidth="1.1" fill="none" />
      <circle cx="13.4" cy="8.6" r="0.42" fill="#fff" />
      <circle cx="15" cy="9.2" r="0.42" fill="#fff" />
      <circle cx="16.6" cy="9.9" r="0.42" fill="#fff" />
    </>
  ),
  SA: (
    <>
      <rect width="30" height="20" fill="#006c35" />
      <path
        d="M7.6 10.6c1.5-1.3 3-1.3 4.5 0 1.5-1.3 3-1.3 4.5 0 1.5-1.3 3-1.3 4.5 0"
        stroke="#fff"
        strokeWidth="0.85"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M9 7.8c1.3-1 2.6-1 3.9 0M14.6 7.8c1.3-1 2.6-1 3.9 0" stroke="#fff" strokeWidth="0.7" fill="none" strokeLinecap="round" />
      <rect x="7.2" y="13.9" width="13.6" height="0.9" fill="#fff" rx="0.35" />
      <path d="M20.8 13.3l2.6 1.5-2.6 1.5z" fill="#fff" />
      <rect x="5.4" y="13.5" width="1.5" height="1.7" fill="#fff" rx="0.4" />
    </>
  ),
  ZA: <SouthAfrica />,
  AU: (
    <>
      <rect width="30" height="20" fill="#00247d" />
      {/* 유니언 잭(캔턴) — 작은 크기에서 알아볼 정도로만 */}
      <g>
        <path d="M0 0l15 10M15 0L0 10" stroke="#fff" strokeWidth="1.9" />
        <path d="M0 0l15 10M15 0L0 10" stroke="#c8102e" strokeWidth="0.9" />
        <path d="M7.5 0v10M0 5h15" stroke="#fff" strokeWidth="3" />
        <path d="M7.5 0v10M0 5h15" stroke="#c8102e" strokeWidth="1.7" />
      </g>
      <g transform="translate(7.5 15.2) scale(1.75)">
        <path d={STAR} fill="#fff" />
      </g>
      <g transform="translate(21.8 4.6) scale(0.95)">
        <path d={STAR} fill="#fff" />
      </g>
      <g transform="translate(26.4 8.6) scale(0.8)">
        <path d={STAR} fill="#fff" />
      </g>
      <g transform="translate(21.8 13.4) scale(0.95)">
        <path d={STAR} fill="#fff" />
      </g>
      <g transform="translate(17.4 8.6) scale(0.8)">
        <path d={STAR} fill="#fff" />
      </g>
      <g transform="translate(24.2 8.6) scale(0.55)">
        <path d={STAR} fill="#fff" />
      </g>
    </>
  ),
};

export default function CountryFlag({
  id,
  className,
  title,
}: {
  id: CountryId;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 30 20"
      className={`cflag${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={title ?? `${id} 국기`}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {FLAGS[id]}
    </svg>
  );
}

/**
 * 엔진이 만드는 속보·기록 문장에는 국기 이모지가 섞여 있다(`🇰🇷한국 → 🇺🇸미국 …`).
 * Windows에서는 그 자리가 `KR` 글자로 보이므로, 화면에 찍을 때만 이모지를 걷어 낸다.
 * (나라 이름은 문장에 이미 있으므로 정보가 사라지지 않는다)
 */
const FLAG_EMOJI = /[\u{1F1E6}-\u{1F1FF}]{2}\s?/gu;

export function cleanFlags(text: string): string {
  return text.replace(FLAG_EMOJI, '').replace(/\s{2,}/g, ' ').trim();
}
