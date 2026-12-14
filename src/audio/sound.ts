/**
 * 보드게임 톤 효과음 — 배경음악 없음.
 * 따뜻한 sine/triangle 기반의 차임·목재·마림바 느낌만 쓴다.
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

export const sfx = {
  tap() {
    if (!throttle('tap')) return;
    woody(523.25, 0.1, 0.028);
  },
  select() {
    if (!throttle('select')) return;
    woody(659.25, 0.14, 0.04);
    chime(987.77, 0.2, 0.022, 0.05);
  },
  coin() {
    if (!throttle('coin')) return;
    woody(783.99, 0.12, 0.04);
    chime(1174.66, 0.18, 0.025, 0.06);
  },
  success() {
    if (!throttle('success')) return;
    chime(523.25, 0.22, 0.04);
    chime(659.25, 0.22, 0.036, 0.08);
    chime(783.99, 0.3, 0.032, 0.16);
  },
  fail() {
    if (!throttle('fail')) return;
    woody(311.13, 0.2, 0.03, 0, 'sine');
    woody(246.94, 0.22, 0.024, 0.09, 'sine');
  },
  /** 내 차례 시작 — 부드러운 2음 차임 */
  turn() {
    if (!throttle('turn')) return;
    chime(587.33, 0.28, 0.03);
    chime(880, 0.34, 0.028, 0.11);
  },
  /** 라운드 시작 등 주요 전환 */
  event() {
    if (!throttle('event')) return;
    chime(392, 0.26, 0.034);
    chime(523.25, 0.3, 0.03, 0.1);
  },
  /** 호황 진입 */
  boom() {
    if (!throttle('boom')) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(f, 0.34, 0.03, i * 0.09));
  },
  /** 불황 진입 */
  bust() {
    if (!throttle('bust')) return;
    [392, 349.23, 293.66].forEach((f, i) => woody(f, 0.3, 0.032, i * 0.12, 'sine'));
  },
  /** 정상회담 개회 */
  summit() {
    if (!throttle('summit')) return;
    chime(440, 0.3, 0.034);
    chime(554.37, 0.3, 0.032, 0.12);
    chime(659.25, 0.36, 0.03, 0.24);
  },
  /** 🏭 발전 — 짧게 올라가는 2음 */
  dev() {
    if (!throttle('dev')) return;
    woody(587.33, 0.14, 0.038);
    chime(880, 0.26, 0.03, 0.07);
  },
  /** 🤝 무역 성사 — 경쾌한 3음 */
  trade() {
    if (!throttle('trade')) return;
    woody(659.25, 0.12, 0.036);
    woody(783.99, 0.13, 0.033, 0.07);
    chime(1046.5, 0.24, 0.026, 0.12);
  },
  /** 🎁 원조 — 따뜻한 2음 */
  aid() {
    if (!throttle('aid')) return;
    chime(523.25, 0.3, 0.034);
    chime(698.46, 0.36, 0.03, 0.1);
  },
  /** 🌐 동맹 체결 — 화음 */
  alliance() {
    if (!throttle('alliance')) return;
    chime(523.25, 0.42, 0.03);
    chime(659.25, 0.42, 0.028, 0.01);
    chime(783.99, 0.46, 0.026, 0.02);
  },
  /** ⚔️ 배신 — 낮게 깔리는 경고음 */
  betray() {
    if (!throttle('betray')) return;
    woody(146.83, 0.34, 0.046, 0, 'sine');
    woody(155.56, 0.34, 0.032, 0.01, 'triangle');
    woody(110, 0.4, 0.03, 0.16, 'sine');
  },
  /** 🛒 시장 — 짧은 코인음(150ms 안 중복 없음) */
  market() {
    if (!throttle('market')) return;
    woody(987.77, 0.09, 0.034);
    chime(1318.51, 0.14, 0.02, 0.04);
  },
  /** 🏆 입찰 순차 공개 — 한 줄씩 짧은 목탁음 */
  tick() {
    if (!throttle('tick')) return;
    woody(689.46, 0.08, 0.03);
  },
  /** 최종 결과 단계 전환 — 짧은 상승 차임 */
  reveal() {
    if (!throttle('reveal')) return;
    chime(659.25, 0.2, 0.028);
  },
  /** 최종 결과 — 우승(1위) */
  champion() {
    if (!throttle('champion')) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(f, 0.44, 0.042, i * 0.13));
    chime(1318.51, 0.5, 0.03, 0.54);
  },
  /** 최종 결과 — 비우승(2~4위). 아쉽지만 따뜻하게 마무리 */
  lose() {
    if (!throttle('lose')) return;
    [523.25, 440, 392].forEach((f, i) => woody(f, 0.3, 0.03, i * 0.13, 'sine'));
    chime(587.33, 0.4, 0.024, 0.4);
  },
  /** 비밀 목표 달성 */
  goal() {
    if (!throttle('goal')) return;
    [659.25, 783.99, 987.77].forEach((f, i) => chime(f, 0.3, 0.036, i * 0.1));
  },
  win() {
    if (!throttle('win')) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(f, 0.4, 0.045, i * 0.15));
  },
};
