#!/usr/bin/env python3
"""세계지도 SVG 경로 생성기.

world-atlas(TopoJSON, Natural Earth 110m)를 읽어 등장방형(equirectangular)
투영으로 SVG path 문자열을 만든다. 결과는 src/data/worldGeo.ts 로 저장한다.

    python3 scripts/build-world-geo.py
"""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = 1000.0
LAT_TOP = 84.0
LAT_BOTTOM = -56.0
H = W * (LAT_TOP - LAT_BOTTOM) / 360.0
TOL = 0.45  # 픽셀 단위 단순화 허용 오차

# 후보국(ISO 3166-1 numeric) — 사용자가 나라 구성을 바꿔도 바로 쓸 수 있게 넉넉히 담는다.
CANDIDATES = {
    "410": "KR", "840": "US", "276": "DE", "076": "BR", "682": "SA", "392": "JP",
    "156": "CN", "250": "FR", "826": "GB", "036": "AU", "356": "IN", "643": "RU",
    "124": "CA", "484": "MX", "710": "ZA", "360": "ID", "792": "TR", "380": "IT",
    "724": "ES", "152": "CL", "032": "AR", "566": "NG", "818": "EG", "704": "VN",
    "702": "SG", "764": "TH", "608": "PH", "458": "MY",
}


def decode_arcs(topo):
    scale = topo["transform"]["scale"]
    trans = topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * scale[0] + trans[0], y * scale[1] + trans[1]))
        arcs.append(pts)
    return arcs


def ring_points(arc_indexes, arcs):
    pts = []
    for i in arc_indexes:
        arc = arcs[i] if i >= 0 else list(reversed(arcs[~i]))
        if pts and pts[-1] == arc[0]:
            pts.extend(arc[1:])
        else:
            pts.extend(arc)
    return pts


def rings_of(geometry, arcs):
    """GeoJSON과 같은 rings 리스트(외곽선/구멍)를 돌려준다."""
    typ = geometry["type"]
    if typ == "Polygon":
        return [ring_points(r, arcs) for r in geometry["arcs"]]
    out = []
    for poly in geometry["arcs"]:
        out.extend(ring_points(r, arcs) for r in poly)
    return out


def project(lon, lat):
    lat = max(LAT_BOTTOM, min(LAT_TOP, lat))
    x = (lon + 180.0) / 360.0 * W
    y = (LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM) * H
    return x, y


def unroll(points):
    """날짜변경선(±180)을 넘는 링을 끊지 않고 이어 붙인다.

    경도가 180도 이상 튀면 ±360을 더해 연속 좌표로 만든다. 이렇게 만든 경로는
    화면 밖으로 나갈 수 있으므로 렌더링할 때 좌우로 한 번씩 더 그려 준다.
    """
    out = [points[0]]
    shift = 0.0
    for lon, lat in points[1:]:
        prev_lon = out[-1][0]
        adj = lon + shift
        while adj - prev_lon > 180:
            shift -= 360
            adj = lon + shift
        while adj - prev_lon < -180:
            shift += 360
            adj = lon + shift
        out.append((adj, lat))
    return out


def perp(p, a, b):
    if a == b:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        lo, hi = stack.pop()
        worst, idx = 0.0, -1
        for i in range(lo + 1, hi):
            d = perp(pts[i], pts[lo], pts[hi])
            if d > worst:
                worst, idx = d, i
        if worst > tol and idx > 0:
            keep[idx] = True
            stack.append((lo, idx))
            stack.append((idx, hi))
    return [p for p, k in zip(pts, keep) if k]


def ring_path(points, tol=TOL):
    """링을 선보기(±180)에서 잘라 조각별 폐합 경로를 만든다.

    날짜변경선을 넘는 섬·대륙은 지도 가장자리에 붙은 여러 조각으로 나뉜다.
    """
    proj = [project(lon, lat) for lon, lat in points]
    if proj[0] != proj[-1]:
        proj.append(proj[0])

    pieces = []
    current = [proj[0]]
    for prev, cur in zip(proj, proj[1:]):
        dx = cur[0] - prev[0]
        if dx > W / 2:  # 오른쪽 끝에서 왼쪽 끝으로 넘어감
            current.append((W, prev[1]))
            pieces.append(current)
            current = [(0.0, cur[1]), cur]
        elif dx < -W / 2:  # 왼쪽 끝에서 오른쪽 끝으로 넘어감
            current.append((0.0, prev[1]))
            pieces.append(current)
            current = [(W, cur[1]), cur]
        else:
            current.append(cur)
    pieces.append(current)

    out = []
    for piece in pieces:
        simp = simplify(piece, tol)
        if len(simp) < 3:
            continue
        if simp[0] != simp[-1]:
            simp.append(simp[0])
        d = "M" + f"{simp[0][0]:.1f} {simp[0][1]:.1f}"
        for x, y in simp[1:-1]:
            d += f"L{x:.1f} {y:.1f}"
        d += "Z"
        out.append(d)
    return "".join(out)


def geometry_path(geometry, arcs, min_area=6.0):
    paths = []
    for ring in rings_of(geometry, arcs):
        proj = [project(lon, lat) for lon, lat in ring]
        area = 0.0
        for i in range(len(proj) - 1):
            area += proj[i][0] * proj[i + 1][1] - proj[i + 1][0] * proj[i][1]
        area = abs(area) / 2
        if area < min_area:
            continue
        d = ring_path(ring)
        if d:
            paths.append(d)
    return paths


def main():
    land = json.load(open(os.path.join(ROOT, "raw/land-110m.json"), encoding="utf-8"))
    land_arcs = decode_arcs(land)
    land_paths = []
    for geom in land["objects"]["land"]["geometries"]:
        for ring in rings_of(geom, land_arcs):
            lats = [p[1] for p in ring]
            if sum(lats) / len(lats) < -60:  # 남극은 그리지 않는다
                continue
            d = ring_path(ring)
            if d:
                land_paths.append(d)

    countries = json.load(open(os.path.join(ROOT, "raw/countries-110m.json"), encoding="utf-8"))
    c_arcs = decode_arcs(countries)
    out = {}
    for geom in countries["objects"]["countries"]["geometries"]:
        code = str(geom.get("id"))
        if code not in CANDIDATES:
            continue
        paths = geometry_path(geom, c_arcs)
        if paths:
            out[CANDIDATES[code]] = paths

    ts = [
        "// 자동 생성 파일 — scripts/build-world-geo.py 로 다시 만든다.",
        "// 원본: Natural Earth 110m (world-atlas), 등장방형 투영.",
        f"export const MAP_W = {W:g};",
        f"export const MAP_H = {round(H, 1):g};",
        f"export const LAT_TOP = {LAT_TOP:g};",
        f"export const LAT_BOTTOM = {LAT_BOTTOM:g};",
        "",
        "export const LAND_PATHS: string[] = [",
    ]
    ts += [f"  {json.dumps(d)}," for d in land_paths]
    ts.append("];")
    ts.append("")
    ts.append("export const COUNTRY_PATHS: Record<string, string[]> = {")
    for k, paths in out.items():
        ts.append(f"  {k}: [")
        ts += [f"    {json.dumps(d)}," for d in paths]
        ts.append("  ],")
    ts.append("};")
    ts.append("")
    ts.append("export function projectLonLat(lon: number, lat: number): [number, number] {")
    ts.append("  const clamped = Math.max(LAT_BOTTOM, Math.min(LAT_TOP, lat));")
    ts.append("  return [((lon + 180) / 360) * MAP_W, ((LAT_TOP - clamped) / (LAT_TOP - LAT_BOTTOM)) * MAP_H];")
    ts.append("}")
    ts.append("")

    dst = os.path.join(ROOT, "src/data/worldGeo.ts")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    open(dst, "w", encoding="utf-8").write("\n".join(ts))
    print("land paths:", len(land_paths), "countries:", len(out), "bytes:", os.path.getsize(dst))

    # 미리보기 SVG
    prev = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:g} {H:.1f}" width="1200">',
            f'<rect width="{W:g}" height="{H:.1f}" fill="#0b1730"/>']
    for shift in (-W, 0, W):
        prev.append(f'<g transform="translate({shift:g} 0)">')
        for d in land_paths:
            prev.append(f'<path d="{d}" fill="#1c3557" stroke="#2c4f7c" stroke-width="0.6"/>')
        prev.append("</g>")
    colors = ["#ff6b6b", "#4dd4ac", "#ffd166", "#8ecae6", "#c77dff", "#ff9f1c"]
    for i, (k, paths) in enumerate(out.items()):
        prev.append(f'<g transform="translate(0 0)">')
        for d in paths:
            prev.append(f'<path d="{d}" fill="{colors[i % 6]}" fill-opacity="0.55" stroke="{colors[i % 6]}" stroke-width="1"/>')
        prev.append("</g>")
    prev.append("</svg>")
    open(os.path.join(ROOT, "raw/preview.svg"), "w", encoding="utf-8").write("\n".join(prev))


if __name__ == "__main__":
    main()
