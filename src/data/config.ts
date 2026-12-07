// Настройки баланса и справочники. Числа предварительные — подбираются на плейтестах.
import type { Resource, Terrain } from './types';

/** Тиков в секунду реального времени для скоростей 1..5 */
export const SPEED_TPS = [0, 1, 2, 4, 8, 16];

/** Игровой год: доходы, обучение, стройки и дипломатия считаются от него и не зависят от календаря */
export const GAME_YEAR = 48;

/**
 * Календарь (вариант «б», решение 2026-11-19): сколько календарных лет проходит за игровой год в эпоху мира.
 * В ранних эпохах время сжато сильнее, чтобы даты примерно шли за историей. Эпоха мира — та, которой достигли хотя бы 3 страны.
 * Значения × 32 должны давать целое (CAL_UNIT / GAME_YEAR), в том числе после ×2 и ÷2.
 */
export const CAL_RATE: Record<number, number> = { 1: 12, 2: 10, 3: 3, 4: 1.5, 5: 0.5, 6: 0.5 };
/** Историческое начало эпохи — по нему календарь ускоряется/замедляется */
export const ERA_START_YEAR: Record<number, number> = { 2: 500, 3: 1450, 4: 1750, 5: 1900, 6: 1950 };

export const ERA_NAMES: Record<number, string> = {
  1: 'Античность', 2: 'Средневековье', 3: 'Порох', 4: 'Индустриальная', 5: 'Мировые войны', 6: 'Современность',
};

export const SEASONS = ['весна', 'лето', 'осень', 'зима'];

export const TERRAIN_RU: Record<Terrain, string> = {
  plains: 'равнина', forest: 'лес', hills: 'холмы', mountains: 'горы', desert: 'пустыня',
  tundra: 'тундра', jungle: 'джунгли', steppe: 'степь', sea: 'море',
};

export const RESOURCE_RU: Record<Resource, string> = {
  iron: 'железо', horses: 'лошади', wood: 'лес', copper: 'медь', coal: 'уголь',
  oil: 'нефть', rubber: 'каучук', saltpeter: 'селитра',
};

/** С какой эпохи ресурс виден и полезен */
export const RESOURCE_ERA: Record<Resource, number> = {
  iron: 1, horses: 1, wood: 1, copper: 1, saltpeter: 3, coal: 4, rubber: 5, oil: 5,
};

/** Экономика: доход за игровой год с 1 тыс. населения */
export const ECONOMY = {
  goldPerPop: 0.05,
  productionPerPop: 0.02,
  sciencePerPop: 0.01,
  manpowerPerPop: 4, // человек в год
  capitalBonus: 1.5,
  /** города дают основной доход (множитель — по уровню города, data/cities.ts); сельская округа — мало */
  ruralMul: 0.5,
  /** людские ресурсы с сельской округи */
  ruralManpowerMul: 0.7,
  /** доля людей, возвращаемых при расформировании */
  disbandReturn: 0.5,
  /** производительность растёт с эпохой страны: золото, производство и наука ×eraYield[эпоха] */
  eraYield: [0, 1, 1.3, 1.7, 2.2, 2.8, 3.5],
  terrainMul: { plains: 1.1, forest: 0.9, hills: 0.95, mountains: 0.7, desert: 0.6, tundra: 0.5, jungle: 0.7, steppe: 0.85, sea: 0 } as Record<Terrain, number>,
};
