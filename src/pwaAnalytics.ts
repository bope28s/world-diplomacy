/**
 * PWA 설치·실행 GA4 추적 (세계 외교 대전 · WORLD DIPLOMACY)
 *
 * - `appinstalled`: 홈 화면에 앱을 설치했을 때 `pwa_install` 이벤트 1회
 * - display-mode: standalone(또는 iOS navigator.standalone)으로 열렸을 때
 *   세션당 1회 `pwa_launch_standalone` 이벤트
 *
 * GA4 속성(측정 ID G-W0SB0LXMVP)은 게임별로 따로 있지 않고 하나를 함께 쓰므로,
 * 게임 구분은 이벤트가 전송된 페이지의 hostName(GA4 기본 제공 디멘션)으로 한다.
 * (app_name·game 파라미터도 함께 보내 둔다)
 *
 * 분석 스크립트가 없거나 막혀 있어도 게임에는 아무 영향이 없도록 전부 방어적으로 처리한다.
 */

const GAME_KEY = 'diplomacy';
const APP_NAME = '세계 외교 대전';
const LAUNCH_FLAG = 'wd.pwaLaunchSent.v1';

type GtagFn = (command: 'event', name: string, params?: Record<string, unknown>) => void;

function sendPwaEvent(name: string): void {
  try {
    const gtag = (window as unknown as { gtag?: GtagFn }).gtag;
    if (typeof gtag === 'function') {
      gtag('event', name, { app_name: APP_NAME, game: GAME_KEY });
    }
  } catch {
    /* 추적 실패는 게임에 영향을 주지 않는다 */
  }
}

export function initPwaAnalytics(): void {
  try {
    window.addEventListener('appinstalled', () => {
      sendPwaEvent('pwa_install');
    });
  } catch {
    /* ignore */
  }

  try {
    const inStandalone =
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches) ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!inStandalone) return;

    let alreadySent = false;
    try {
      alreadySent = window.sessionStorage.getItem(LAUNCH_FLAG) === '1';
    } catch {
      /* 저장소를 막은 브라우저면 그냥 보낸다 */
    }
    if (alreadySent) return;
    try {
      window.sessionStorage.setItem(LAUNCH_FLAG, '1');
    } catch {
      /* ignore */
    }
    sendPwaEvent('pwa_launch_standalone');
  } catch {
    /* ignore */
  }
}
