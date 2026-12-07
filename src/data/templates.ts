// Шаблоны дивизий (решение 2026-11-24): числа и готовые заготовки — общие для симуляции и интерфейса.
import type { UnitClass } from './types';
import { fillClasses } from './units';

export const TEMPLATE = {
  /** отрядов одного класса в шаблоне — не больше */
  maxUnits: 40,
  /** шаблонов у страны — не больше */
  maxTemplates: 12,
  /** пополнение работает не дальше стольких шагов от своих/союзных земель (sim/supply.ts depthMap) */
  reinforceDepth: 2,
};

/** Людей в одном отряде класса */
export { PER_UNIT } from './units';

/** Заготовки для первого шаблона (кнопки в редакторе) */
export const TEMPLATE_PRESETS: { name: string; units: Record<UnitClass, number> }[] = [
  { name: 'Пехотная дивизия', units: fillClasses({ inf: 8, ranged: 2 }, 0) },
  { name: 'Смешанная дивизия', units: fillClasses({ inf: 6, cav: 2, ranged: 2 }, 0) },
  { name: 'Конная дивизия', units: fillClasses({ cav: 6 }, 0) },
  { name: 'Гарнизон', units: fillClasses({ inf: 4 }, 0) },
];
