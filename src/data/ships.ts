// Флот (GDD §6): типы кораблей (фаза 4, 2026-12-07) и их поколения по уровню флота страны. 1 эскадра = единица флота.
import type { Resource } from './types';

export interface ShipGen {
  name: string;
  attack: number;
  defense: number;
  cost: { gold: number; production: number; manpower: number };
  upkeep: number;      // золота в игровой год за эскадру
  trainTicks: number;  // постройка на верфи
  /** сколько человек перевозит одна эскадра */
  capacity: number;
  /** без ресурса строится предыдущее поколение */
  needs?: Resource;
}

const s = (name: string, attack: number, defense: number, gold: number, production: number, upkeep: number, trainTicks: number, capacity: number, needs?: Resource): ShipGen =>
  ({ name, attack, defense, cost: { gold, production, manpower: 300 }, upkeep, trainTicks, capacity, needs });

/** Типы кораблей (фаза 4 переработки, решение 2026-12-07). Флот — состав по типам, как армия по веткам. */
export type ShipClass = 'line' | 'light' | 'transport' | 'sub' | 'carrier';
export const SHIP_CLASSES: ShipClass[] = ['line', 'light', 'transport', 'sub', 'carrier'];

export interface ShipTypeDef {
  id: ShipClass;
  name: string;
  short: string;
  icon: string;
  hint: string;
  /** поколения по уровню флота страны (shipGen 1..6); null — тип ещё не существует */
  gens: (ShipGen | null)[];
  /** множитель времени перехода (лёгкие быстрее, транспорты медленнее); флот идёт со скоростью самого медленного */
  moveMul: number;
  /** насколько корабль подставляется под удар (доля потерь): транспорты — лёгкая добыча, подлодки — трудная цель */
  exposure: number;
  /** доля в постройке ИИ по эпохам (индекс = эпоха 1..6) */
  ai: number[];
}

/** Ничего не везёт */
const s0 = (name: string, attack: number, defense: number, gold: number, production: number, upkeep: number, trainTicks: number, needs?: Resource) =>
  s(name, attack, defense, gold, production, upkeep, trainTicks, 0, needs);

export const SHIP_TYPES: Record<ShipClass, ShipTypeDef> = {
  line: {
    id: 'line', name: 'Линейные корабли', short: 'Линейные', icon: 'anchor', moveMul: 1, exposure: 1, ai: [0, 0.75, 0.7, 0.6, 0.45, 0.4, 0.4],
    hint: 'Основа флота: главный удар и стойкость в морском бою, блокада берега. Армий не возят.',
    gens: [
      s0('Триремы', 1.0, 1.0, 40, 40, 4, 24),
      s0('Галеры', 1.4, 1.4, 60, 60, 5.5, 30),
      s0('Галеоны', 2.0, 1.9, 90, 90, 7, 36, 'wood'),
      s0('Броненосцы', 2.8, 2.8, 140, 140, 10, 40, 'iron'),
      s0('Линкоры', 4.0, 4.0, 220, 220, 15, 48, 'oil'),
      s0('Ракетные крейсеры', 5.5, 5.5, 300, 300, 20, 48, 'oil'),
    ],
  },
  light: {
    id: 'light', name: 'Лёгкие корабли', short: 'Лёгкие', icon: 'sail', moveMul: 0.75, exposure: 1, ai: [0, 0.15, 0.2, 0.25, 0.25, 0.25, 0.25],
    hint: 'Быстрые и дешёвые: разведка, охота на подлодки (втрое сильнее против них, видят их в тумане), догоняют транспорты. В линейном бою слабее.',
    gens: [
      s0('Либурны', 0.6, 0.55, 22, 20, 2, 16),
      s0('Дромоны', 0.85, 0.75, 32, 30, 3, 20),
      s0('Фрегаты', 1.2, 1.05, 50, 45, 4, 24, 'wood'),
      s0('Крейсеры', 1.7, 1.5, 75, 70, 5.5, 28, 'iron'),
      s0('Эсминцы', 2.4, 2.1, 110, 100, 8, 32),
      s0('Фрегаты УРО', 3.3, 2.9, 150, 140, 10, 32),
    ],
  },
  transport: {
    id: 'transport', name: 'Транспорты', short: 'Транспорты', icon: 'cargo', moveMul: 1.1, exposure: 1.4, ai: [0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
    hint: 'Только они перевозят армии. В бою почти беззащитны — водите их с охраной.',
    gens: [
      s('Грузовые суда', 0.1, 0.5, 25, 25, 2, 16, 2000),
      s('Когги', 0.12, 0.6, 32, 32, 2.5, 18, 2500),
      s('Флейты', 0.15, 0.75, 45, 45, 3, 22, 3000),
      s('Пароходы', 0.2, 0.9, 65, 65, 4, 24, 4000),
      s('Транспорты', 0.25, 1.1, 90, 90, 5, 26, 5000),
      s('Десантные корабли', 0.4, 1.4, 120, 120, 6, 28, 6000),
    ],
  },
  sub: {
    id: 'sub', name: 'Подводные лодки', short: 'Подлодки', icon: 'sub', moveMul: 1, exposure: 0.5, ai: [0, 0, 0, 0, 0.15, 0.15, 0.15],
    hint: 'С индустриальной эпохи. Невидимы в тумане без вражеских лёгких кораблей рядом, трудная цель, топят транспорты (вдвое сильнее против них), блокируют берег — снять такую блокаду могут только лёгкие корабли. Лёгкие корабли — их гибель.',
    gens: [null, null, null,
      s0('Подводные лодки', 1.6, 1.0, 80, 80, 5, 30, 'iron'),
      s0('Подлодки', 2.6, 1.6, 120, 120, 8, 34),
      s0('Атомные подлодки', 3.8, 2.4, 200, 200, 13, 40),
    ],
  },
  carrier: {
    id: 'carrier', name: 'Авианосцы', short: 'Авианосцы', icon: 'carrier', moveMul: 1, exposure: 1.1, ai: [0, 0, 0, 0, 0, 0.05, 0.08],
    hint: 'С эпохи мировых войн: палубная авиация бьёт сильнее любого линкора, но сам корабль уязвим. Дорогой, нужна нефть.',
    gens: [null, null, null, null,
      s0('Авианосцы', 5.0, 3.2, 320, 300, 22, 56, 'oil'),
      s0('Атомные авианосцы', 7.0, 4.4, 420, 400, 28, 56, 'oil'),
    ],
  },
};

/** Самое старшее поколение типа (для пустых записей) */
export const shipGenDef = (cls: ShipClass, gen: number): ShipGen | null => SHIP_TYPES[cls].gens[Math.max(1, Math.min(6, Math.round(gen))) - 1] ?? null;
/** Тип существует при таком уровне флота */
export const shipTypeOpen = (cls: ShipClass, shipGen: number) => SHIP_TYPES[cls].gens.slice(0, Math.max(0, shipGen)).some((g) => g);

/** Совместимость: SHIP_GENS[поколение-1] — линейные корабли (подписи уровня флота в технологиях и интерфейсе) */
export const SHIP_GENS: ShipGen[] = SHIP_TYPES.line.gens as ShipGen[];

export function perShip<T>(fn: (c: ShipClass) => T): Record<ShipClass, T> {
  const r = {} as Record<ShipClass, T>;
  for (const c of SHIP_CLASSES) r[c] = fn(c);
  return r;
}
export const emptyShips = (): Record<ShipClass, number> => perShip(() => 0);
export function sumShips(r: Record<ShipClass, number>, classes: readonly ShipClass[] = SHIP_CLASSES): number {
  let t = 0;
  for (const c of classes) t += r[c] ?? 0;
  return t;
}

export const NAVAL = {
  /** доля урона за тик морского боя */
  damagePerTick: 0.06,
  /** ниже этой морали флот отступает в ближайший свой порт */
  retreatMorale: 0.25,
  /** корабли быстрее армий: множитель тиков перехода */
  moveMul: 0.6,
  /** лёгкие корабли против подлодок: атака × (1 + это × доля подлодок у врага) */
  antiSub: 2,
  /** подлодки против транспортов: атака × (1 + это × доля транспортов у врага) */
  subVsTransport: 1,
  /** у кого лёгкие корабли — подлодки врага подставляются сильнее: exposure × (1 + это × доля лёгких) */
  subHunted: 2,
  /** блокада: доход золота прибрежного города ×(1 − blockade) */
  blockade: 0.5,
  /** как часто пересчитывать блокады (тиков) */
  blockadeEvery: 12,
};

/** Лучшее поколение типа cls, которое можно построить при уровне флота gen и ресурсах (0 — никакое) */
export function availShipGen(gen: number, resources: Partial<Record<string, number>>, cls: ShipClass = 'line'): number {
  const list = SHIP_TYPES[cls].gens;
  for (let k = Math.min(gen, list.length); k >= 1; k--) {
    const g = list[k - 1];
    if (!g) return 0; // раньше этого поколения тип не существовал
    if (!g.needs || (resources[g.needs] ?? 0) > 0) return k;
  }
  return 0;
}

/** Характеристики дробного поколения типа (смешанная эскадра) */
export function shipStats(gen: number, cls: ShipClass = 'line'): { attack: number; defense: number; upkeep: number; capacity: number } {
  const list = SHIP_TYPES[cls].gens;
  const first = list.findIndex((x) => x) + 1;
  const g = Math.max(first, Math.min(list.length, gen));
  const lo = list[Math.floor(g) - 1]!, hi = list[Math.ceil(g) - 1]!;
  const t = g - Math.floor(g);
  const mix = (a: number, b: number) => a + (b - a) * t;
  return { attack: mix(lo.attack, hi.attack), defense: mix(lo.defense, hi.defense), upkeep: mix(lo.upkeep, hi.upkeep), capacity: mix(lo.capacity, hi.capacity) };
}
