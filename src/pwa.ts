/**
 * PWA 갱신 제어 — v8.5.
 *
 * v8.4까지는 `vite-plugin-pwa`의 autoUpdate(skipWaiting + clientsClaim)로 새 서비스 워커가 곧바로
 * 페이지를 새로고침했다. 그래서 **판을 두는 중에 배포가 나가면 화면이 스스로 다시 떠** 진행 중인
 * 온라인 대전이 끊기곤 했다.
 *
 * v8.5의 규칙:
 *  · sw.js는 스스로 skipWaiting/clientsClaim 하지 않는다 → 새 워커는 '대기'하고 화면은 그대로 둔다.
 *  · 대기 중인 새 워커는 **플레이 중이 아닐 때(홈)** 활성화한다. 활성화해도 지금 화면은 그대로이고
 *    (clientsClaim 없음), 다음에 앱을 다시 열 때 새 번들이 반영된다.
 *  · 어떤 이유로 화면이 새 워커로 넘어가더라도(controllerchange) 플레이 중에는 새로고침하지 않는다.
 *    플레이가 끝나 홈으로 돌아온 뒤 한 번만 새로고침한다.
 */

let playing = false;
/** 대기 중인 새 서비스 워커 */
let waiting: ServiceWorker | null = null;
/** 플레이 중이라 미뤄 둔 활성화 */
let deferred = false;
let reloaded = false;

/** 화면이 게임 중인가(플레이·결과 화면 포함) */
export function isPlaying(): boolean {
  return playing;
}

/**
 * 대기 중인 새 워커를 지금 활성화한다.
 * 플레이 중이면 손대지 않고 미뤄 두었다가(setPlaying(false)) 홈으로 돌아오면 활성화한다.
 * @returns 이번 호출로 활성화했는가
 */
export function applyUpdateWhenIdle(): boolean {
  if (playing) {
    deferred = true;
    return false;
  }
  if (!waiting) return false;
  try {
    waiting.postMessage({ type: 'SKIP_WAITING' });
  } catch {
    /* 이미 사라진 워커 — 다음 실행 때 자연히 반영 된다 */
  }
  waiting = null;
  deferred = false;
  return true;
}

/** 플레이 시작/종료를 알린다 — 플레이 중 미뤄 둔 갱신은 홈으로 돌아오면 적용한다 */
export function setPlaying(v: boolean): void {
  playing = v;
  if (!v && deferred) applyUpdateWhenIdle();
}

function reloadOnce() {
  if (reloaded) return;
  reloaded = true;
  window.setTimeout(() => window.location.reload(), 400);
}

/** 서비스 워커 등록 — 플레이 중 강제 새로고침 없이 다음 실행/홈 복귀 때 반영한다 */
export function registerPwaUpdate(): void {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    // 이미 워커가 맡고 있던 화면인가 — 첫 설치 때는 새로고침할 이유가 없다
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // 지난 실행에서 설치만 되고 대기 중인 워커가 있으면 홈에서 활성화한다
        if (reg.waiting) {
          waiting = reg.waiting;
          applyUpdateWhenIdle();
        }
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          if (!next) return;
          next.addEventListener('statechange', () => {
            if (next.state !== 'installed') return;
            if (!navigator.serviceWorker.controller) return; // 첫 설치 — 바로 활성화된다
            waiting = reg.waiting ?? next;
            if (!applyUpdateWhenIdle()) {
              // 플레이 중 — 화면을 건드리지 않고 다음 기회로 미룬다
              console.info('[pwa] 새 버전 준비됨 — 플레이가 끝나면 반영합니다');
            }
          });
        });
        // 새 버전이 있는지 확인만 한다(대기 중인 워커는 건드리지 않는다)
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
        window.addEventListener('pageshow', () => reg.update().catch(() => {}));
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      if (playing) {
        // 플레이 중 — 지금 새로고침하지 않고, 홈으로 돌아오면 적용한다
        deferred = true;
        return;
      }
      reloadOnce();
    });
  });
}
