/**
 * 버튼 문구 — '왜 못 누르는지'를 버튼 안에서 바로 읽히게 한다(v8.2).
 * 화면과 단위 테스트가 같은 함수를 쓰도록 순수 함수로 둔다.
 */

/** 동맹 제안 버튼 — 동맹 중 / 재동맹 금지 / 상대 자리 없음 / 내 자리 꽉 참 / 동맹 제안 */
export function allyOfferLabel(opts: {
  mine: boolean;
  /** 이 라운드까지 재동맹 금지(배신 직후) — 0이면 제한 없음 */
  blockedUntil: number;
  round: number;
  /** 상대의 동맹 자리가 이미 찼다 */
  taken: boolean;
  /** 내 동맹 자리가 이미 찼다 */
  slotsFull: boolean;
}): string {
  const { mine, blockedUntil, round, taken, slotsFull } = opts;
  if (mine) return '동맹 중';
  if (blockedUntil >= round) return `R${blockedUntil + 1}부터 가능`;
  if (taken) return '상대 자리 없음';
  if (slotsFull) return '내 자리 꽉 참';
  return '동맹 제안';
}

/** 동맹 제안 버튼을 누를 수 있는가 — 문구와 같은 기준을 쓴다 */
export function canOfferAlly(opts: {
  myTurn: boolean;
  mine: boolean;
  blockedUntil: number;
  round: number;
  taken: boolean;
  slotsFull: boolean;
}): boolean {
  return opts.myTurn && !opts.mine && opts.blockedUntil < opts.round && !opts.taken && !opts.slotsFull;
}

/**
 * 비공개 입찰 버튼 — 자기 차례가 아니면 문구도 '내 차례에 입찰 가능'으로 바뀐다.
 * v11.1 — 최소 입찰 수량에도 못 미치면 왜 못 누르는지 버튼 안에 숫자로 보여 준다.
 */
export function bidButtonLabel(myTurn: boolean, qty: number, poor = false, need?: number): string {
  if (poor) return `자원 부족 · ${need ?? 0} 필요`;
  return myTurn ? `${qty}개 비공개 입찰 (턴 소모)` : '내 차례에 입찰 가능';
}
