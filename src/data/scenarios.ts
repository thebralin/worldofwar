// Список сценариев и применение сценария к карте. Чистый модуль: работает и в браузере, и на LAN-хосте (Node), и в тестах.
// Сами сценарии — public/map/scenarios/<id>.json (генерируются: 264bc — tools/mapgen/generate.py, остальные — tools/mapgen/scenarios.ts).
import type { MapData, Scenario } from './types';

export interface ScenarioInfo { id: string; name: string; desc: string }

export const SCENARIOS: ScenarioInfo[] = [
  { id: '264bc', name: 'Античность · 264 г. до н.э.', desc: 'Эпоха I. Рим и Карфаген накануне Пунических войн, держава Селевкидов, Маурьи, царства Китая.' },
  { id: '1100', name: 'Средневековье · 1100 г.', desc: 'Эпоха II. Крестоносцы в Святой земле, Византия и сельджуки, империя Сун, Русь и половцы.' },
  { id: '1914', name: 'Мировые войны · 1914 г.', desc: 'Эпоха V. Антанта против Центральных держав, колониальные империи, США и Япония.' },
];
export const DEFAULT_SCENARIO = '264bc';
export const isScenarioId = (id: unknown): id is string => typeof id === 'string' && SCENARIOS.some((s) => s.id === id);

/** Морские зоны в данных называются «Море N» — даём имя по самому крупному берегу рядом: «Воды у Сицилии» */
export function nameSeas(map: MapData) {
  for (const p of map.provinces) {
    if (!p.sea || !/^Море \d+$/.test(p.name)) continue;
    const shore = p.neighbors.map((n) => map.provinces[n - 1]).filter((q) => q && !q.sea).sort((a, b) => b.area - a.area)[0];
    const near = shore ? shore : p.neighbors.map((n) => map.provinces[n - 1]).find((q) => q?.sea && !/^Море \d+$/.test(q.name));
    if (shore) p.name = `Воды у ${shore.name}`;
    else if (near) p.name = `Открытое море (${near.name.replace(/^Воды у /, 'у ')})`;
    else p.name = 'Открытое море';
  }
}

/** Исходные имена и города карты (до сценария) — чтобы при смене сценария вернуть карту как была */
export type MapBase = { name: string; city?: boolean }[];
export const mapBase = (map: MapData): MapBase => map.provinces.map((p) => ({ name: p.name, city: p.city }));

/**
 * Применить сценарий к карте: имена городов сценария и признак «город», затем имена морей.
 * base — исходные имена (mapBase до первого применения); без него карта считается нетронутой.
 */
export function applyScenario(map: MapData, sc: Scenario, base?: MapBase) {
  if (base) map.provinces.forEach((p, i) => { p.name = base[i].name; if (base[i].city) p.city = true; else delete p.city; });
  for (const [pid, name] of Object.entries(sc.places ?? {})) {
    const p = map.provinces[Number(pid) - 1];
    if (p && !p.sea) { p.name = name; p.city = true; }
  }
  nameSeas(map);
}
