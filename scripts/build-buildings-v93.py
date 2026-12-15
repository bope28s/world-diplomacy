#!/usr/bin/env python3
"""
지도 위 8개국 고유 3D 건물 스프라이트 준비(v9.3).

raw/buildings-v93/{국가}-{단계}.png (흰 배경 3D 미니어처) → public/buildings/{국가}-{단계}.webp
  · 네 모서리에서 흰 배경을 flood fill로 지워 투명 PNG로
  · 외곽 1px 깎고 알파를 살짝 부드럽게(흰 테두리 제거)
  · 내용에 맞춰 크롭한 뒤 높이 200px로 줄여 WebP 저장(quality 90, method 6)
  · 폭이 너무 넓은 컷은 좌우 여백을 투명으로 덧대 비율을 1.72 이하로 눌러
    지도에서 옆 나라 건물·국기와 겹치는 면적을 줄인다.

8개국 × 3단계 = 24장. 같은 파일 이름의 기존 4특화 12장(money/food/energy/tech-*)은
그대로 두어 v8.x 화면·문서와 비교할 수 있게 한다.

사용: python3 scripts/build-buildings-v93.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'raw' / 'buildings-v93'
OUT = ROOT / 'public' / 'buildings'
SENTINEL = (255, 0, 255)
TOL = 30
TARGET_H = 200
MAX_ASPECT = 1.72


def cut_background(src: Path) -> Image.Image:
    im = Image.open(src).convert('RGBA')
    w, h = im.size
    flat = im.convert('RGB')
    draw = ImageDraw.Draw(flat)
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        try:
            ImageDraw.floodfill(flat, corner, SENTINEL, thresh=TOL)
        except Exception:
            pass
    arr = np.array(flat)
    bg = (arr[:, :, 0] == SENTINEL[0]) & (arr[:, :, 1] == SENTINEL[1]) & (arr[:, :, 2] == SENTINEL[2])
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    a = Image.fromarray(alpha, 'L')
    # 외곽 1px 깎고(흰 테두리) 살짝 번지게
    a = a.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    out = im.copy()
    out.putalpha(a)
    return out


def trim(im: Image.Image, pad: int = 6) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(im.width, r + pad)
    b = min(im.height, b + pad)
    return im.crop((l, t, r, b))


def square_up(im: Image.Image) -> Image.Image:
    """가로로 넓은 컷은 투명 여백을 덧대 비율을 MAX_ASPECT 이하로."""
    if im.width / im.height <= MAX_ASPECT:
        return im
    target_w = int(round(im.height * MAX_ASPECT))
    canvas = Image.new('RGBA', (target_w, im.height), (0, 0, 0, 0))
    canvas.paste(im, ((target_w - im.width) // 2, 0), im)
    return canvas


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    total = 0
    for cid in ['kr', 'us', 'cn', 'de', 'br', 'sa', 'za', 'au']:
        for stage in (1, 2, 3):
            src = SRC / f'{cid}-{stage}.png'
            if not src.exists():
                print(f'! 없음 {src}')
                continue
            im = square_up(trim(cut_background(src)))
            scale = TARGET_H / im.height
            im = im.resize((max(1, round(im.width * scale)), TARGET_H), Image.LANCZOS)
            dst = OUT / f'{cid}-{stage}.webp'
            im.save(dst, 'WEBP', quality=90, method=6)
            n = dst.stat().st_size
            total += n
            made.append((dst.name, im.size, n))
    for name, size, nbytes in made:
        print(f'{name:14} {size[0]}x{size[1]}  {nbytes / 1024:.1f}KB')
    print(f'\n{len(made)}장 · 합계 {total / 1024:.0f}KB · 평균 {total / max(1, len(made)) / 1024:.1f}KB')


if __name__ == '__main__':
    main()
