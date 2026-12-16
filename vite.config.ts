import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      strategies: 'generateSW',
      devOptions: { enabled: false, type: 'module' },
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'manifest.json', 'images/world-map.webp'],
      manifest: false,
      manifestFilename: 'manifest.webmanifest',
      workbox: {
        // v9.5 — 화면(HTML)은 precache에 넣지 않는다.
        //   precache는 '캐시 먼저'라서, 배포 후 새 서비스 워커가 활성화되기 전까지
        //   구버전 index.html(구 번들 주소)이 계속 나왔다. HTML은 아래 NetworkFirst가
        //   네트워크에서 최신을 먼저 받고, 실패(오프라인)할 때만 캐시를 쓴다.
        //   해시가 붙은 assets·이미지·아이콘은 지금처럼 precache(캐시 먼저) 그대로다.
        globPatterns: ['**/*.{js,css,webp,png,svg,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // index.html이 precache에 없으므로 navigateFallback은 끈다
        //   (Vercel의 /join/:code → /index.html rewrite는 그대로 동작한다).
        navigateFallback: undefined,
        cleanupOutdatedCaches: true,
        // v8.5 — 새 서비스 워커가 스스로 skipWaiting/clientsClaim 하지 않는다.
        //   (autoUpdate일 때는 배포가 나가면 플레이 중에도 페이지가 강제로 새로고침됐다)
        //   새 워커는 '대기'하고, src/pwa.ts가 플레이 중이 아닐 때 SKIP_WAITING을 보낸다.
        skipWaiting: false,
        clientsClaim: false,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'wd-html',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2019',
  },
});
