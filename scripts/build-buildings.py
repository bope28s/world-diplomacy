#!/usr/bin/env python3
"""
지도 위 3D 건물 스프라이트 준비(v8.2).

raw/buildings/{특화}-{단계}.png (흰 배경 3D 미니어처) → public/buildings/{특화}-{단계}.webp
  · 네 모서리에서 흰 배경을 flood fill로 지워 투명 PNG로
  · 외곽 1px 깎고 알파를 살짝 부드럽게(하얀 테두리 제거)
  · 내용에 맞춰 크롭한 뒤 높이 200px로 줄여 WebP 저장

사용: python3 scripts/build-buildings.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'raw' / 'buildings'
OUT = ROOT / 'public' / 'buildings'
SENTINEL = (255, 0, 255)
TOL = 30
TARGET_H = 200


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


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    for spec in ['money', 'food', 'energy', 'tech']:
        for stage in (1, 2, 3):
            src = SRC / f'{spec}-{stage}.png'
            if not src.exists():
                print(f'! 없음 {src}')
                continue
            im = trim(cut_background(src))
            scale = TARGET_H / im.height
            im = im.resize((max(1, round(im.width * scale)), TARGET_H), Image.LANCZOS)
            dst = OUT / f'{spec}-{stage}.webp'
            im.save(dst, 'WEBP', quality=92, method=6)
            made.append((dst.name, im.size, dst.stat().st_size))
    for name, size, nbytes in made:
        print(f'{name:18} {size[0]}x{size[1]}  {nbytes // 1024}KB')


if __name__ == '__main__':
    main()
