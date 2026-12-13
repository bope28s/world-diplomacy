// 세계지도 SVG 경로 생성 (d3-geo, 날짜변경선 자동 절단)
//   node scripts/build-geo.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { geoEquirectangular, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';

const W = 1000;
const H = Math.round((W * (84 + 56)) / 360); // 위도 84°N ~ 56°S
const LAT_TOP = 84;
const LAT_BOTTOM = -56;

const CANDIDATES = {
  '410': 'KR', '840': 'US', '276': 'DE', '076': 'BR', '682': 'SA', '392': 'JP',
  '156': 'CN', '250': 'FR', '826': 'GB', '036': 'AU', '356': 'IN', '643': 'RU',
  '124': 'CA', '484': 'MX', '710': 'ZA', '360': 'ID', '792': 'TR', '380': 'IT',
  '724': 'ES', '152': 'CL', '032': 'AR', '566': 'NG', '818': 'EG', '704': 'VN',
  '702': 'SG', '764': 'TH', '608': 'PH', '458': 'MY',
};

const projection = geoEquirectangular()
  // 등장방형: 경도 -180~180, 위도 84~-56 을 정확히 화면에 맞춘다.
  .reflectY(false)
  .center([0, (LAT_TOP + LAT_BOTTOM) / 2])
  .scale(W / (2 * Math.PI))
  .translate([W / 2, H / 2]);

const path = geoPath(projection);

const land = JSON.parse(readFileSync('raw/land-110m.json', 'utf8'));
const landFeature = feature(land, land.objects.land);
const landPath = path(landFeature) ?? '';

const countries = JSON.parse(readFileSync('raw/countries-110m.json', 'utf8'));
const byIso = {};
for (const geom of countries.objects.countries.geometries) {
  const iso = CANDIDATES[String(geom.id)];
  if (!iso) continue;
  const feat = feature(countries, { type: 'GeometryCollection', geometries: [geom] });
  const d = path(feat);
  if (d) byIso[iso] = d;
}

// 남극은 위도 -56 아래로 잘려 나가므로 따로 지우지 않아도 된다.
const ts = `// 자동 생성 파일 — scripts/build-geo.mjs 로 다시 만든다.
// 원본: Natural Earth 110m (world-atlas), 등장방형 투영, d3-geo 절단.
export const MAP_W = ${W};
export const MAP_H = ${H};
export const LAT_TOP = ${LAT_TOP};
export const LAT_BOTTOM = ${LAT_BOTTOM};

export const LAND_PATH = ${JSON.stringify(landPath)};

export const COUNTRY_PATHS: Record<string, string> = {
${Object.entries(byIso)
  .map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
  .join('\n')}
};

export function projectLonLat(lon: number, lat: number): [number, number] {
  const clamped = Math.max(LAT_BOTTOM, Math.min(LAT_TOP, lat));
  return [((lon + 180) / 360) * MAP_W, ((LAT_TOP - clamped) / (LAT_TOP - LAT_BOTTOM)) * MAP_H];
}
`;

writeFileSync('src/data/worldGeo.ts', ts);
console.log('land chars', landPath.length, 'countries', Object.keys(byIso).length);
