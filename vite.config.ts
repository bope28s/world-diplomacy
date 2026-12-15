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
        globPatterns: ['**/*.{js,css,html,webp,png,svg,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // v8.5 — 새 서비스 워커가 스스로 skipWaiting/clientsClaim 하지 않는다.
        //   (autoUpdate일 때는 배포가 나가면 플레이 중에도 페이지가 강제로 새로고침됐다)
        //   새 워커는 '대기'하고, 앱을 다시 열거나 홈으로 돌아올 때 반영된다.
        skipWaiting: false,
        clientsClaim: false,
      },
    }),
  ],
  build: {
    target: 'es2019',
  },
});
