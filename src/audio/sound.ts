let ctx: AudioContext | null = null;
let muted = false;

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
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur = 0.12, type: OscillatorType = 'sine', gain = 0.05, delay = 0) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  tap() {
    tone(520, 0.06, 'triangle', 0.035);
  },
  select() {
    tone(660, 0.09, 'sine', 0.04);
    tone(880, 0.08, 'sine', 0.03, 0.05);
  },
  coin() {
    tone(880, 0.08, 'square', 0.03);
    tone(1180, 0.1, 'square', 0.025, 0.06);
  },
  success() {
    tone(523, 0.1, 'sine', 0.05);
    tone(659, 0.1, 'sine', 0.05, 0.09);
    tone(784, 0.16, 'sine', 0.05, 0.18);
  },
  fail() {
    tone(220, 0.16, 'sawtooth', 0.03);
    tone(170, 0.18, 'sawtooth', 0.03, 0.1);
  },
  event() {
    tone(392, 0.12, 'triangle', 0.04);
    tone(523, 0.14, 'triangle', 0.04, 0.1);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'sine', 0.055, i * 0.13));
  },
};
