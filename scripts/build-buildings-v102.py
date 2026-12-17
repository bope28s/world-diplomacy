#!/usr/bin/env python3
"""
지도 위 8개국 5단계 3D 건물 스프라이트 준비(v10.2).

기존 v9.3 24장(3단계)을 최대한 살리고 중간 단계 16장만 새로 만들어
8개국 × 5단계 = 40장 `public/buildings/{국가}-{1..5}.webp` 를 만든다.

한국(kr)은 5단계 모두 raw/buildings-v103-v2/kr-{1..5}.png 를 쓴다(v10.4 정식).

원본 매핑(한국 외 7개국)
  Lv.1 ← raw/buildings-v93/{cc}-1.png   (기존 1단계)
  Lv.2 ← raw/buildings-v10/{cc}-2.png   (신규 중간 단계)
  Lv.3 ← raw/buildings-v93/{cc}-2.png   (기존 2단계 → Lv.3)
  Lv.4 ← raw/buildings-v10/{cc}-4.png   (신규 중간 단계)
  Lv.5 ← raw/buildings-v93/{cc}-3.png   (기존 3단계 → Lv.5)

처리(기존 v9.3과 동일): 흰 배경 flood fill 제거 · 외곽 1px 깎기 · 알파 번짐
  · 내용 크롭 · 가로 1.72 이하로 투명 여백 · 높이 200px · WebP q90

사용: python3 scripts/build-buildings-v102.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC93 = ROOT / 'raw' / 'buildings-v93'
SRC10 = ROOT / 'raw' / 'buildings-v10'
# v10.3~v10.4 — 한국 5단계 새 디자인 원본(v2: 6각 대지·단계별 색감 구분)
#   v10.3의 1차 시안(raw/buildings-v103)을 대체한다. 재빌드해도 이 경로를 쓴다.
SRC103 = ROOT / 'raw' / 'buildings-v103-v2'
OUT = ROOT / 'public' / 'buildings'
SENTINEL = (255, 0, 255)
TOL = 30
TARGET_H = 200
MAX_ASPECT = 1.72
COUNTRIES = ['kr', 'us', 'cn', 'de', 'br', 'sa', 'za', 'au']


def source_for(cid: str, stage: int) -> Path:
    # v10.3 — 한국은 Lv.1~5를 새로 그렸다(단계마다 색감·재질·구조가 확연히 다르게)
    if cid == 'kr':
        return SRC103 / f'kr-{stage}.png'
    if stage == 1:
        return SRC93 / f'{cid}-1.png'
    if stage == 2:
        return SRC10 / f'{cid}-2.png'
    if stage == 3:
        return SRC93 / f'{cid}-2.png'
    if stage == 4:
        return SRC10 / f'{cid}-4.png'
    return SRC93 / f'{cid}-3.png'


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
    a = a.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    out = im.copy()
    out.putalpha(a)
    return out


def trim(im: Image.Image, pad: int = 6) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    l, t, r, b = bbox
    l = max(0, l - 6)
    t = max(0, t - 6)
    r = min(im.width, r + 6)
    b = min(im.height, b + 6)
    return im.crop((l, t, r, b))


def square_up(im: Image.Image) -> Image.Image:
    """가로로 넓은 컷은 투명 여백을 덧대 비율을 MAX_ASPECT 이하로."""
    if im.width / im.height <= MAX_ASPECT:
        return im
    target_w = int(round(im.height * MAX_ASPECT))
    canvas = Image.new('RGBA', (target_w, im.height), (0, 0, 0, 0))
    canvas.paste(im, ((target_w - im.width) // 2, 0), im)
    return canvas


def sheet(out_images: list[tuple[str, Image.Image]], dst: Path, cell: int = 190) -> None:
    """8행(국가) × 5열(단계) 검수용 시트 — 짙은 배경 위에 올려 투명 여백 확인."""
    cols, rows = 5, 8
    pad = 10
    W = cols * (cell + pad) + pad
    H = rows * (cell + pad) + pad
    canvas = Image.new('RGB', (W, H), (18, 28, 44))
    for idx, (_, im) in enumerate(out_images):
        r, c = divmod(idx, cols)
        th = im.copy()
        th.thumbnail((cell, cell), Image.LANCZOS)
        x = pad + c * (cell + pad) + (cell - th.width) // 2
        y = pad + r * (cell + pad) + (cell - th.height) // 2
        canvas.paste(th, (x, y), th)
    canvas.save(dst)


def sheet_row(out_images: list[tuple[str, Image.Image]], dst: Path, cell: int = 220) -> None:
    """한 줄 비교 시트(가로 5칸) — 한국 Lv.1~5 차이 검수용."""
    pad = 12
    W = len(out_images) * (cell + pad) + pad
    H = cell + pad * 2
    canvas = Image.new('RGB', (W, H), (18, 28, 44))
    for idx, (_, im) in enumerate(out_images):
        th = im.copy()
        th.thumbnail((cell, cell), Image.LANCZOS)
        x = pad + idx * (cell + pad) + (cell - th.width) // 2
        y = pad + (cell - th.height) // 2
        canvas.paste(th, (x, y), th)
    canvas.save(dst)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    total = 0
    sheet_items = []
    for cid in COUNTRIES:
        for stage in (1, 2, 3, 4, 5):
            src = source_for(cid, stage)
            if not src.exists():
                raise SystemExit(f'! 없음 {src}')
            im = square_up(trim(cut_background(src)))
            scale = TARGET_H / im.height
            im = im.resize((max(1, round(im.width * scale)), TARGET_H), Image.LANCZOS)
            dst = OUT / f'{cid}-{stage}.webp'
            im.save(dst, 'WEBP', quality=90, method=6)
            n = dst.stat().st_size
            total += n
            made.append((dst.name, im.size, n))
            sheet_items.append((dst.name, im))
    for name, size, nbytes in made:
        print(f'{name:16} {size[0]}x{size[1]}  {nbytes / 1024:.1f}KB')
    print(f'\n{len(made)}장 · 합계 {total / 1024:.0f}KB · 평균 {total / max(1, len(made)) / 1024:.1f}KB')
    sheet(sheet_items, ROOT / 'raw' / 'buildings-v10' / '_sheet-v102.png')
    sheet(sheet_items, ROOT / 'raw' / 'buildings-v10' / '_sheet-v102.webp')
    # v10.3~v10.4 — 한국 5단계 비교 컷(가로 한 줄, 단계별 차이 확인용)
    kr_items = [(n, im) for n, im in sheet_items if n.startswith('kr-')]
    if len(kr_items) == 5:
        sheet_row(kr_items, SRC103 / '_sheet-kr.png')
        sheet_row(kr_items, SRC103 / '_sheet-kr.webp')


if __name__ == '__main__':
    main()
