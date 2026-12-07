// Снабжение армий (решение 2026-11-24, плейтест 4): числа и общая формула — для симуляции и интерфейса.
// Провинция «кормит» ограниченное число солдат. Армии сверх лимита теряют людей и мораль.
// На чужой земле лимит ниже и падает с удалением от своих (и союзных) земель — глубокий прорыв одной огромной армией дорог.
import type { Terrain } from './types';

export const SUPPLY = {
  /** базовый лимит провинции, человек */
  base: 6000,
  /** за 1 тыс. населения провинции */
  perPop: 80,
  /** за уровень города */
  perCityLevel: 4000,
  /** рост лимита с эпохой: ×(1 + perEra × (эпоха − 1)) */
  perEra: 0.25,
  /** местность: в горах, пустыне и тундре прокормиться трудно */
  terrain: { plains: 1, steppe: 0.8, desert: 0.5, forest: 0.8, hills: 0.8, mountains: 0.5, jungle: 0.6, tundra: 0.5, sea: 0 } as Record<Terrain, number>,
  /** на земле, которая не наша и не союзная (вражеская, занятая, ничейная) */
  foreign: 0.7,
  /** своя/союзная земля кормит вдвое больше (плейтест 5: армии гибли от снабжения у себя дома) */
  own: 2,
  /** и потери на своей земле не больше 1% за проверку */
  ownMaxLoss: 0.01,
  /** за каждый шаг от своих/союзных земель: −15% (не ниже minDepthMul) */
  perDepth: 0.15,
  minDepthMul: 0.25,
  /** проверка раз в столько тиков */
  every: 12,
  /** потери за проверку: доля людей × (армия / лимит − 1) × lossPerOver, не больше maxLoss */
  lossPerOver: 0.01,
  maxLoss: 0.04,
  /** потеря морали за проверку при перегрузе вдвое и больше */
  moraleLoss: 0.05,
};

/** Лимит провинции без учёта того, чья она (для подсказки в интерфейсе) */
export function supplyBase(pop: number, cityLevel: number, era: number, terrain: Terrain): number {
  return (SUPPLY.base + pop * SUPPLY.perPop + cityLevel * SUPPLY.perCityLevel) * (1 + SUPPLY.perEra * (Math.max(1, era) - 1)) * (SUPPLY.terrain[terrain] ?? 1);
}

/** Множитель удалённости: depth — шагов от своих/союзных земель (0 — на своей земле) */
export function depthMul(depth: number): number {
  if (depth <= 0) return SUPPLY.own;
  return SUPPLY.foreign * Math.max(SUPPLY.minDepthMul, 1 - SUPPLY.perDepth * (depth - 1));
}
