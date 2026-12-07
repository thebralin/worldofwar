// Города: уровни, рост, основание новых, разграбление (решение владельца 2026-11-19).
// Числа предварительные — подбираются на плейтестах.

export interface CityLevelDef {
  name: string;
  /** множитель дохода города (вместо прежнего общего ×2,5) */
  income: number;
  /** мест под постройки (столица +1) */
  slots: number;
  /** множитель длительности осады */
  siege: number;
  /** множитель людских ресурсов города */
  manpower: number;
  /** сколько отрядов обучается одновременно (остальные ждут очереди) */
  training: number;
}

/** CITY_LEVELS[уровень], уровни 1..5 */
export const CITY_LEVELS: CityLevelDef[] = [
  { name: '', income: 0, slots: 0, siege: 1, manpower: 1, training: 0 },
  // доход подобран так, чтобы в среднем по сценарию был как прежний общий ×2,5
  { name: 'Поселение', income: 2, slots: 1, siege: 0.7, manpower: 0.8, training: 2 },
  { name: 'Городок', income: 2.5, slots: 2, siege: 1, manpower: 1, training: 4 },
  { name: 'Город', income: 3, slots: 3, siege: 1.3, manpower: 1.2, training: 6 },
  { name: 'Крупный город', income: 3.5, slots: 4, siege: 1.6, manpower: 1.4, training: 10 },
  { name: 'Мегаполис', income: 4, slots: 5, siege: 2, manpower: 1.6, training: 15 },
];
export const MAX_CITY_LEVEL = 5;

export const CITY = {
  /** предел размера по эпохе страны: мегаполисы — с Индустриальной */
  maxLevelByEra: [0, 4, 4, 4, 5, 5, 5] as number[],
  /** базовое число игровых лет на уровень при округе ~4 провинции (Поселение → Городок) */
  baseYears: 50,
  /** вклад каждой сельской провинции округи в скорость роста (до 10 провинций) */
  regionWeight: 0.1,
  regionCap: 10,
  /** чем выше уровень, тем медленнее рост: × (1 + levelSlow × (уровень − 1)) */
  levelSlow: 0.5,
  /** в поздних эпохах города растут быстрее: × (1 + eraFast × (эпоха − 1)) */
  eraFast: 0.15,
  /** упадок за игровой год под оккупацией (доля уровня) */
  occupiedDecline: 0.5,
  /** упадок за год в смуту */
  unrestDecline: 0.2,
  // ---- основание ----
  foundTech: 'city_planning',
  foundGold: 120,
  /** + золота за каждый уже имеющийся город страны */
  foundGoldPerCity: 15,
  foundProduction: 60,
  foundManpower: 1000,
  foundTicks: 96,
  /** не ближе стольких шагов к любому другому городу (2 — соседние нельзя; 3 на нашей карте почти не оставляло мест) */
  foundMinDist: 2,
  // ---- разграбление ----
  /** золото за разграбление: доход города за столько лет + plunderPerLevel × уровень */
  plunderYears: 3,
  plunderPerLevel: 40,
  /** после разграбления город нельзя грабить снова столько игровых лет */
  sackCooldownYears: 10,
  /** отношения: хозяин города к грабителю, остальные соседи */
  sackRelOwner: -30,
  sackThreat: 3,
};

/** Начальный уровень города в сценарии: по населению провинции, столицы крупнее */
export function initialCityLevel(pop: number, capital: boolean): number {
  if (capital) return pop >= 150 ? 4 : 3;
  return pop >= 150 ? 3 : pop >= 60 ? 2 : 1;
}

/** Сколько игровых лет нужно на следующий уровень: чем больше округа и позднее эпоха — тем быстрее */
export function yearsPerLevel(level: number, regionSize: number, era: number): number {
  const region = 0.6 + CITY.regionWeight * Math.min(CITY.regionCap, regionSize);
  return (CITY.baseYears / region) * (1 + CITY.levelSlow * (level - 1)) / (1 + CITY.eraFast * (era - 1));
}

/** Цена основания города страной, у которой уже ownCities городов */
export function foundCostFor(ownCities: number) {
  return { gold: CITY.foundGold + CITY.foundGoldPerCity * ownCities, production: CITY.foundProduction, manpower: CITY.foundManpower };
}

/** Золото за разграбление города: население (тыс.), уровень, ставка золота и множитель эпохи хозяина */
export function plunderGold(pop: number, level: number, goldPerPop: number, eraYield: number): number {
  const yearly = pop * goldPerPop * eraYield * CITY_LEVELS[Math.max(1, level)].income;
  return Math.round(yearly * CITY.plunderYears + CITY.plunderPerLevel * level);
}

/** Места под постройки в городе уровня level (столица +1, технологии добавляют) */
export function citySlots(level: number, capital: boolean, capitalSlots: number, citySlots: number): number {
  const base = CITY_LEVELS[Math.max(1, Math.min(MAX_CITY_LEVEL, level))].slots;
  return base + (capital ? 1 + capitalSlots : 0) + citySlots;
}
