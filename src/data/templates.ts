// Шаблоны дивизий (решение 2026-11-24): числа и готовые заготовки — общие для симуляции и интерфейса.
import type { UnitClass } from './types';

export const TEMPLATE = {
  /** отрядов одного класса в шаблоне — не больше */
  maxUnits: 40,
  /** шаблонов у страны — не больше */
  maxTemplates: 12,
  /** пополнение работает не дальше стольких шагов от своих/союзных земель (sim/supply.ts depthMap) */
  reinforceDepth: 2,
};

/** Людей в одном отряде класса */
export const PER_UNIT: Record<UnitClass, number> = { inf: 1000, cav: 1000, ranged: 500 };

/** Заготовки для первого шаблона (кнопки в редакторе) */
export const TEMPLATE_PRESETS: { name: string; units: Record<UnitClass, number> }[] = [
  { name: 'Пехотная дивизия', units: { inf: 8, cav: 0, ranged: 2 } },
  { name: 'Смешанная дивизия', units: { inf: 6, cav: 2, ranged: 2 } },
  { name: 'Конная дивизия', units: { inf: 0, cav: 6, ranged: 0 } },
  { name: 'Гарнизон', units: { inf: 4, cav: 0, ranged: 0 } },
];
