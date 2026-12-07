// Реки поверх готовой карты (решение 2026-11-20, тема 6). Провинции и их номера НЕ меняются.
// Берём осевые линии рек Natural Earth 50m (tools/mapgen/data/ne_50m_rivers_lake_centerlines.geojson),
// проецируем так же, как generate.py (Миллер), и считаем «речными» те пары соседних провинций,
// у которых отрезок между центрами пересекает реку: атака через такую границу — через реку.
// Результат дописывается в public/map/map.json полем rivers: { pairs: [a,b,a,b,…], lines: [[x,y,x,y,…], …] }.
// Запуск: npm run mapgen:rivers (после npm run mapgen — обязательно повторить).
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { MapData } from '../../src/data/types';

const root = process.cwd();
const mapPath = join(root, 'public/map/map.json');
const map = JSON.parse(readFileSync(mapPath, 'utf8')) as MapData;
const geo = JSON.parse(readFileSync(join(root, 'tools/mapgen/data/ne_50m_rivers_lake_centerlines.geojson'), 'utf8')) as {
  features: { properties: { featurecla: string; name: string; scalerank: number }; geometry: { type: string; coordinates: number[][] | number[][][] } }[];
};

// ---- проекция, как в generate.py ----
const W = map.width;
const miller = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI / 180)));
const YT = miller(map.latTop);
const SCALE = W / (2 * Math.PI);
const px = (lon: number, lat: number): [number, number] => [((lon + 180) / 360) * W, (YT - miller(lat)) * SCALE];

/** наибольший scalerank реки (1 — крупнейшие … 6 — мелкие) */
const MAX_RANK = 5;

// ---- линии рек ----
const lines: number[][] = [];
for (const f of geo.features) {
  // только крупные и средние реки: с мелкими (ранг 6) через реку шла каждая четвёртая граница
  if (f.properties.featurecla !== 'River' || f.properties.scalerank > MAX_RANK) continue;
  const parts = f.geometry.type === 'MultiLineString' ? (f.geometry.coordinates as number[][][]) : [f.geometry.coordinates as number[][]];
  for (const part of parts) {
    let cur: number[] = [];
    let lx = NaN, ly = NaN;
    for (const [lon, lat] of part) {
      if (lat > map.latTop || lat < map.latBottom) { if (cur.length >= 4) lines.push(cur); cur = []; continue; }
      const [x, y] = px(lon, lat);
      // разрыв на шве карты (переход через 180°) — новая линия
      if (cur.length && Math.abs(x - lx) > W / 2) { if (cur.length >= 4) lines.push(cur); cur = []; }
      // прореживание: точки ближе 2 px не нужны
      if (cur.length && Math.hypot(x - lx, y - ly) < 2) continue;
      cur.push(Math.round(x * 2) / 2, Math.round(y * 2) / 2); lx = x; ly = y;
    }
    if (cur.length >= 4) lines.push(cur);
  }
}

// ---- сетка отрезков для быстрого поиска пересечений ----
const CELL = 32;
const grid = new Map<number, number[]>(); // ячейка → [индекс линии, индекс точки, …]
const key = (cx: number, cy: number) => cy * 100000 + cx;
lines.forEach((l, li) => {
  for (let i = 0; i + 3 < l.length; i += 2) {
    const x0 = Math.min(l[i], l[i + 2]), x1 = Math.max(l[i], l[i + 2]), y0 = Math.min(l[i + 1], l[i + 3]), y1 = Math.max(l[i + 1], l[i + 3]);
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      const k = key(cx, cy); const g = grid.get(k) ?? []; g.push(li, i); grid.set(k, g);
    }
  }
});

/** Пересекаются ли отрезки (ax,ay)-(bx,by) и (cx,cy)-(dx,dy) */
function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (d === 0) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function crossesRiver(ax: number, ay: number, bx: number, by: number): boolean {
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
  const seen = new Set<number>();
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
    const g = grid.get(key(cx, cy));
    if (!g) continue;
    for (let j = 0; j < g.length; j += 2) {
      const li = g[j], i = g[j + 1], id = li * 1e6 + i;
      if (seen.has(id)) continue;
      seen.add(id);
      const l = lines[li];
      if (cross(ax, ay, bx, by, l[i], l[i + 1], l[i + 2], l[i + 3])) return true;
    }
  }
  return false;
}

// ---- пары соседних провинций через реку ----
const pairs: number[] = [];
for (const p of map.provinces) {
  if (p.sea) continue;
  for (const n of p.neighbors) {
    if (n <= p.id || n > map.landCount) continue;
    const q = map.provinces[n - 1];
    let bx = q.x;
    if (bx - p.x > W / 2) bx -= W; else if (p.x - bx > W / 2) bx += W;
    if (crossesRiver(p.x, p.y, bx, q.y)) pairs.push(p.id, n);
  }
}

let adj = 0;
for (const p of map.provinces) if (!p.sea) adj += p.neighbors.filter((n) => n > p.id && n <= map.landCount).length;
(map as MapData & { rivers?: unknown }).rivers = { pairs, lines };
writeFileSync(mapPath, JSON.stringify(map));
console.log(`линий рек: ${lines.length}, точек: ${lines.reduce((s, l) => s + l.length / 2, 0)}; речных границ: ${pairs.length / 2} из ${adj} сухопутных`);
