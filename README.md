# 🌍 글로벌 디플로마시: 세계 무역·외교 대전

6개국 중 한 나라를 골라 10라운드 동안 자원 생산·투자·무역·동맹·관세·해상 봉쇄로 겨루는 본격 전략 웹 보드게임입니다.

- **자원**: 💰 자금 · 🌾 식량 · ⚡ 에너지 · 🔬 기술 (+ 🤝 신뢰도, 🏆 번영도)
- **라운드**: 매 라운드 글로벌 이벤트 1건 + 생산·식량 유지비 정산 → 행동력 2AP로 행동
- **행동**: 산업 투자, 기술 연구, 시장 매매 / 무역 제안, 동맹, 관세, 해상 봉쇄
- **승리**: 10라운드 뒤 총 번영도 최고점

## 구성

- `src/data/worldGeo.ts` — Natural Earth 110m 기반 세계지도 SVG 경로(자동 생성)
- `src/data/countries.ts` — 국가·특산·생산량 (밸런스 표)
- `src/data/rules.ts` — 규칙·비용 상수
- `src/engine/game.ts` — 게임 엔진(생산·행동·AI·정산)
- `src/components/WorldMap.tsx` — 인터랙티브 SVG 세계지도(항로·동맹·관세·봉쇄 표시)

## 개발

```bash
npm install
npm run dev
npm run build      # tsc + vite build
npm run geo        # 세계지도 경로 재생성(raw/*.json 필요)
```

배포: Vercel (정적 Vite 빌드).
