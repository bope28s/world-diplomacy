/**
 * v8.1 UI 검증용 상태 생성.
 *  · tmp-v81-de.json     — R9, 내 나라 독일 Lv.2 (이번·다음 라운드 유지비 🔬 −1 확인)
 *  · tmp-v81-za.json     — R5, 내 나라 남아공 Lv.2 (다음 발전이 Lv.3 → 성장형에서 ⚡/🔬 선택)
 *  · tmp-v81-aid.json    — R5, 내 나라 한국 + 동맹 1개국, 남의 원조 협상 대기(pendingDeal)
 *  · tmp-v81-aidopen.json — R5, 내 나라 한국 + 동맹국, 내 차례(원조 시트 보유량 확인)
 *  · tmp-v81-last.json   — R10 마지막 턴(패스 한 번으로 결과 화면 — 미달성 문구 확인)
 */
import fs from 'node:fs';
import { createGame, finishGame, startRound } from '../src/engine/game';
import type { GameState } from '../src/types';

function build(round: number, myCountry: 'KR' | 'DE' | 'ZA', aiCountries: ('KR' | 'DE' | 'ZA' | 'US' | 'CN' | 'BR' | 'SA' | 'AU')[]): GameState {
  const g = createGame({ myCountry, aiCountries, seed: 20261215 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const started = startRound(g, round);
  for (const p of started.players) p.res = { money: 30, food: 14, energy: 14, tech: 14 };
  started.activeId = started.myId;
  started.turnIndex = started.turnOrder.indexOf(started.myId);
  started.events = [];
  started.event = null;
  started.pendingDeal = null;
  return started;
}

/* 1) 독일 Lv.2 — R9: 공통 R9 🔬3 → 독일 🔬2, 다음 라운드(R10) 공통 🔬4 → 독일 🔬3 */
const de = build(9, 'DE', ['KR', 'US', 'AU']);
const deMe = de.players.find((p) => p.id === de.myId)!;
deMe.dev = 2;
deMe.stars = 8;
for (const p of de.players) if (p.id !== deMe.id) p.dev = 3;
fs.writeFileSync('scripts/tmp-v81-de.json', JSON.stringify(de));
console.log('tmp-v81-de.json | R', de.round, '| 내 나라', deMe.country, 'Lv', deMe.dev);

/* 2) 남아공 Lv.2 — R5: 다음 발전이 Lv.3 */
const za = build(5, 'ZA', ['KR', 'US', 'DE']);
const zaMe = za.players.find((p) => p.id === za.myId)!;
zaMe.dev = 2;
zaMe.stars = 6;
fs.writeFileSync('scripts/tmp-v81-za.json', JSON.stringify(za));
console.log('tmp-v81-za.json | R', za.round, '| 내 나라', zaMe.country, 'Lv', zaMe.dev);

/* 3) 원조 협상 대기 — 남의 원조 요청 응답을 기다리는 상태 */
const aid = build(5, 'KR', ['DE', 'US', 'ZA']);
const aidMe = aid.players.find((p) => p.id === aid.myId)!;
const others = aid.players.filter((p) => p.id !== aidMe.id);
const from = others[0];
const to = others[1];
from.allyIds = [...(from.allyIds ?? []), to.id];
to.allyIds = [...(to.allyIds ?? []), from.id];
from.allySince = { ...(from.allySince ?? {}), [to.id]: 4 };
to.allySince = { ...(to.allySince ?? {}), [from.id]: 4 };
aidMe.advisor = true;
aid.pendingDeal = {
  fromId: from.id,
  toId: to.id,
  kind: 'aid',
  aidKind: 'request',
  give: {},
  want: { energy: 3 },
  chain: 0,
  note: '원조를 요청합니다.',
  counterLeft: 0,
};
// 내 차례가 아니어야 '응답 대기' 문구가 뜬다 — 활성은 제안국
aid.activeId = from.id;
aid.turnIndex = aid.turnOrder.indexOf(from.id);
fs.writeFileSync('scripts/tmp-v81-aid.json', JSON.stringify(aid));
console.log('tmp-v81-aid.json | pendingDeal aid', from.id, '→', to.id);

/* 3b) 원조 시트 확인용 — 동맹국과 내 차례, 협상 대기 없음 */
const aidOpen = build(5, 'KR', ['DE', 'US', 'ZA']);
const aoMe = aidOpen.players.find((p) => p.id === aidOpen.myId)!;
const aoAlly = aidOpen.players.find((p) => p.id !== aoMe.id)!;
aoMe.allyIds = [aoAlly.id];
aoAlly.allyIds = [aoMe.id];
aoMe.allySince = { [aoAlly.id]: 4 };
aoAlly.allySince = { [aoMe.id]: 4 };
aoMe.res = { money: 30, food: 14, energy: 14, tech: 14 };
aoAlly.res = { money: 7, food: 5, energy: 9, tech: 6 };
fs.writeFileSync('scripts/tmp-v81-aidopen.json', JSON.stringify(aidOpen));
console.log('tmp-v81-aidopen.json | 동맹', aoAlly.id, '| 상대 보유', JSON.stringify(aoAlly.res));

/* 5) 마지막 턴 — 패스 한 번으로 10라운드가 끝나 결과 화면으로 넘어간다 */
const last = build(10, 'KR', ['DE', 'US', 'ZA']);
for (const p of last.players) {
  p.goal = 'peacemaker';
  p.betrayCount = 2; // 평화 유지국 미달성
  p.res = { money: 30, food: 20, energy: 20, tech: 20 };
}
const lastMe = last.players.find((p) => p.id === last.myId)!;
const lastIdx = last.turnOrder.map((id, i) => (id === lastMe.id ? i : -1)).filter((i) => i >= 0).pop() ?? 0;
last.turnIndex = lastIdx;
last.activeId = lastMe.id;
fs.writeFileSync('scripts/tmp-v81-last.json', JSON.stringify(last));
console.log('tmp-v81-last.json | R', last.round, '| 마지막 칸', lastIdx, '/', last.turnOrder.length - 1);

/* 4) 종료 화면 — 임무 미달성 */
const done = createGame({ myCountry: 'KR', aiCountries: ['DE', 'US', 'AU'], seed: 424242 });
done.phase = 'play';
for (const p of done.players) {
  p.goal = p.goals[0] ?? 'peacemaker';
  p.betrayCount = 2; // 평화 유지국는 배신으로 미달성
}
const fin = finishGame(done, 'rounds');
fs.writeFileSync('scripts/tmp-v81-result.json', JSON.stringify(fin));
console.log('tmp-v81-result.json |', fin.phase, '| 목표', Object.values(fin.goalResults ?? {}).join(','));
