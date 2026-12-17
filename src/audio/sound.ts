/**
 * v9.2 — 통일된 보드게임 효과음(배경음 없음).
 *
 * 한 벌의 신스 음색만 쓴다: 짧은 목재 어택 + 사인 차임 + 저역 경고.
 *  · 자원 획득·시장 — 동전 한 닢(827Hz + 1,175Hz)
 *  · 발전 — 올라가는 3음(C5→E5→G5)          · 계약 수주 — 트로피 팡파르
 *  · 무역 성사 — 경쾌한 3음                  · 선두 탈환 — 관 모티프
 *  · 동맹 — 세 음 화음                        · 배신 — 긴장 저음
 *  · 라운드 전환 — 두 음 차임                 · 우승 — 시상식 팡파르
 *
 * 음소거면 ac()가 null을 돌려 아무 소리도 만들지 않고, AudioContext는
 * 사용자 제스처(unlock) 뒤에만 만든다(모바일 자동재생 차단 회피).
 * 같은 소리는 150ms 안에 다시 울리지 않는다.
 */
let ctx: AudioContext | null = null;
let muted = false;
const lastPlayed: Record<string, number> = {};

export function setMuted(v: boolean) {
  muted = v;
  try {
    localStorage.setItem('wd.muted', v ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (v && ctx && ctx.state === 'running') void ctx.suspend();
}

export function isMuted() {
  return muted;
}

export function loadMuted() {
  try {
    muted = localStorage.getItem('wd.muted') === '1';
  } catch {
    /* ignore */
  }
  return muted;
}

/** 첫 사용자 제스처에서 한 번 불러 준다 — 그 뒤로는 효과음이 바로 난다 */
export function unlock() {
  if (muted) return;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 마림바/목재 느낌: 짧은 어택 + 부드러운 감쇠 */
function woody(freq: number, dur = 0.16, gain = 0.05, delay = 0, type: OscillatorType = 'triangle') {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const body = c.createGain();
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2200, t0);
  filter.frequency.exponentialRampToValueAtTime(900, t0 + dur);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  body.gain.setValueAtTime(0.0001, t0);
  body.gain.exponentialRampToValueAtTime(gain, t0 + 0.014);
  body.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(filter).connect(body).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

/** 부드러운 차임(사인) — 겹치면 화음이 되도록 살짝 길게 */
function chime(freq: number, dur = 0.24, gain = 0.035, delay = 0) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

/** 중복 재생 방지(150ms) */
function throttle(key: string): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (lastPlayed[key] && now - lastPlayed[key] < 150) return false;
  lastPlayed[key] = now;
  return true;
}

/** 음이름 → 주파수(12평균율, A4=440) — 음색 정의를 한곳에서 읽기 쉽게 */
function hz(note: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(note);
  if (!m) return 440;
  const base: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const semi = base[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const oct = Number(m[3]);
  return 440 * Math.pow(2, (semi - 9) / 12 + (oct - 4));
}

export const sfx = {
  tap() {
    if (!throttle('tap')) return;
    woody(hz('C5'), 0.1, 0.028);
  },
  select() {
    if (!throttle('select')) return;
    woody(hz('E5'), 0.14, 0.04);
    chime(hz('B5'), 0.2, 0.022, 0.05);
  },
  /** 자원 획득·수집 · 시장 — 동전 한 닢 */
  coin() {
    if (!throttle('coin')) return;
    woody(hz('G5'), 0.12, 0.04);
    chime(hz('D6'), 0.18, 0.025, 0.06);
  },
  success() {
    if (!throttle('success')) return;
    chime(hz('C5'), 0.22, 0.04);
    chime(hz('E5'), 0.22, 0.036, 0.08);
    chime(hz('G5'), 0.3, 0.032, 0.16);
  },
  fail() {
    if (!throttle('fail')) return;
    woody(hz('Eb4'), 0.2, 0.03, 0, 'sine');
    woody(hz('B3'), 0.22, 0.024, 0.09, 'sine');
  },
  /** 내 차례 시작 — 부드러운 2음 차임 */
  turn() {
    if (!throttle('turn')) return;
    chime(hz('D5'), 0.28, 0.03);
    chime(hz('A5'), 0.34, 0.028, 0.11);
  },
  /** 라운드 시작 등 주요 전환 */
  event() {
    if (!throttle('event')) return;
    chime(hz('G4'), 0.26, 0.034);
    chime(hz('C5'), 0.3, 0.03, 0.1);
  },
  /** 호황 진입 */
  boom() {
    if (!throttle('boom')) return;
    ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => chime(hz(n), 0.34, 0.03, i * 0.09));
  },
  /** 불황 진입 */
  bust() {
    if (!throttle('bust')) return;
    ['G4', 'F4', 'D4'].forEach((n, i) => woody(hz(n), 0.3, 0.032, i * 0.12, 'sine'));
  },
  /** 정상회담 개회 */
  summit() {
    if (!throttle('summit')) return;
    chime(hz('A4'), 0.3, 0.034);
    chime(hz('C#5'), 0.3, 0.032, 0.12);
    chime(hz('E5'), 0.36, 0.03, 0.24);
  },
  /** 국가 발전 — 올라가는 3음(상승 음계) */
  dev() {
    if (!throttle('dev')) return;
    woody(hz('C5'), 0.13, 0.036);
    chime(hz('E5'), 0.2, 0.03, 0.07);
    chime(hz('G5'), 0.28, 0.028, 0.14);
  },
  /** 무역 성사 — 경쾌한 3음 */
  trade() {
    if (!throttle('trade')) return;
    woody(hz('E5'), 0.12, 0.036);
    woody(hz('G5'), 0.13, 0.033, 0.07);
    chime(hz('C6'), 0.24, 0.026, 0.12);
  },
  /** 원조 — 따뜻한 3음(v11.0 보강, 보급이 건너가는 느낌) */
  aid() {
    if (!throttle('aid')) return;
    chime(hz('C5'), 0.3, 0.034);
    chime(hz('F5'), 0.36, 0.03, 0.1);
    chime(hz('A5'), 0.4, 0.022, 0.2);
  },
  /** 세계 위기(불황·유가 충격·보호무역·유지비 부족) — 낮게 깔리는 경고음(배경음 없음) */
  crisis() {
    if (!throttle('crisis')) return;
    woody(hz('D3'), 0.42, 0.042, 0, 'sine');
    woody(hz('A2'), 0.5, 0.03, 0.14, 'triangle');
    chime(hz('F3'), 0.46, 0.018, 0.26);
  },
  /** 동맹 체결 — 세 음 화음 */
  alliance() {
    if (!throttle('alliance')) return;
    chime(hz('C5'), 0.42, 0.03);
    chime(hz('E5'), 0.42, 0.028, 0.01);
    chime(hz('G5'), 0.46, 0.026, 0.02);
  },
  /** 배신 — 낮게 깔리는 긴장 저음 */
  betray() {
    if (!throttle('betray')) return;
    woody(hz('D3'), 0.34, 0.046, 0, 'sine');
    woody(hz('Eb3'), 0.34, 0.032, 0.01, 'triangle');
    woody(hz('A2'), 0.4, 0.03, 0.16, 'sine');
  },
  /** 시장 — 짧은 코인음(150ms 안 중복 없음) */
  market() {
    if (!throttle('market')) return;
    woody(hz('B5'), 0.09, 0.034);
    chime(hz('E6'), 0.14, 0.02, 0.04);
  },
  /** 특별 계약 수주 — 트로피 팡파르(짧은 4음 + 반짝임) */
  contract() {
    if (!throttle('contract')) return;
    ['G4', 'C5', 'E5', 'G5'].forEach((n, i) => woody(hz(n), 0.16, 0.034, i * 0.07));
    chime(hz('C6'), 0.34, 0.024, 0.3);
  },
  /** 선두 탈환 — 관이 내려앉는 모티프 */
  leader() {
    if (!throttle('leader')) return;
    woody(hz('C5'), 0.12, 0.034);
    woody(hz('G5'), 0.14, 0.032, 0.08);
    chime(hz('C6'), 0.3, 0.026, 0.18);
  },
  /** 입찰 순차 공개 — 한 줄씩 짧은 목탁음 */
  tick() {
    if (!throttle('tick')) return;
    woody(hz('F5'), 0.08, 0.03);
  },
  /** 최종 결과 단계 전환 — 짧은 상승 차임 */
  reveal() {
    if (!throttle('reveal')) return;
    chime(hz('E5'), 0.2, 0.028);
  },
  /** 최종 우승 — 시상식 팡파르(C–E–G–C + 높은 반짝임) */
  champion() {
    if (!throttle('champion')) return;
    ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => chime(hz(n), 0.44, 0.042, i * 0.13));
    chime(hz('E6'), 0.5, 0.026, 0.54);
  },
  /** 최종 비우승(2~4위). 아쉽지만 따뜻하게 마무리 */
  lose() {
    if (!throttle('lose')) return;
    ['C5', 'A4', 'G4'].forEach((n, i) => woody(hz(n), 0.3, 0.03, i * 0.13, 'sine'));
    chime(hz('D5'), 0.4, 0.024, 0.4);
  },
  /** 비밀 목표 달성 */
  goal() {
    if (!throttle('goal')) return;
    ['E5', 'G5', 'B5'].forEach((n, i) => chime(hz(n), 0.3, 0.036, i * 0.1));
  },
  win() {
    if (!throttle('win')) return;
    ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => chime(hz(n), 0.4, 0.045, i * 0.15));
  },
};
