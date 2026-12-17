import type { ResourceKey } from '../types';
import ResourceIcon from './ResourceIcon';

/**
 * v10.2 — 문자열 속 자원 이모지(💰🌾⚡🔬)를 게임 자체 SVG 아이콘으로 치환한다.
 *
 * v10.0에서 ResourceIcon을 만들었지만 AI 대사·속보·속보 배너·참모·팁·계약·시트처럼
 * 문자열 안에 박힌 이모지는 기기/OS의 옛 이모지로 그대로 보였다.
 * 화면에 나오는 모든 문자열은 이 컴포넌트를 거쳐 4종 모두 같은 SVG로 그린다.
 * (이모지가 없는 문자열은 예전처럼 순수 텍스트로 렌더한다 — 레이아웃·DOM 변화 0)
 */
export const RES_EMOJI: Record<string, ResourceKey> = {
  '💰': 'money',
  '🌾': 'food',
  '⚡': 'energy',
  '🔬': 'tech',
};

const SPLIT_RE = /([💰🌾⚡🔬])/gu;

/** 단일 문자·짧은 표시(계약 아이콘 등)가 자원 이모지인지 */
export function emojiResource(e: string): ResourceKey | null {
  return RES_EMOJI[e] ?? null;
}

/** 문자열을 텍스트 조각과 자원 토큰으로 나눈다 */
export function splitRich(text: string): Array<{ t: 'text'; v: string } | { t: 'icon'; k: ResourceKey; e: string }> {
  const parts = text.split(SPLIT_RE);
  const out: Array<{ t: 'text'; v: string } | { t: 'icon'; k: ResourceKey; e: string }> = [];
  for (const p of parts) {
    if (!p) continue;
    const k = RES_EMOJI[p];
    if (k) out.push({ t: 'icon', k, e: p });
    else out.push({ t: 'text', v: p });
  }
  return out;
}

/** 화면용 문자열 — 💰🌾⚡🔬 만 SVG ResourceIcon 으로 바꾼다 */
export default function RichText({
  text,
  size = 15,
  className,
}: {
  text: string;
  /** 인라인 아이콘 px — 글자 크기와 맞춘다 */
  size?: number;
  className?: string;
}) {
  if (!text) return null;
  if (!/[💰🌾⚡🔬]/u.test(text)) return <>{text}</>;
  const tokens = splitRich(text);
  return (
    <span className={className ? `rt ${className}` : 'rt'}>
      {tokens.map((tk, i) =>
        tk.t === 'icon' ? (
          <ResourceIcon key={i} k={tk.k} size={size} className="rt-i" />
        ) : (
          <span key={i}>{tk.v}</span>
        ),
      )}
    </span>
  );
}
