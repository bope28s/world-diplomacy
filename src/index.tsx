import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerPwaUpdate } from './pwa';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// PWA: v8.5 — 플레이 중에는 새 버전이 페이지를 강제 새로고침하지 않는다(다음 실행/홈 복귀 때 반영).
registerPwaUpdate();
