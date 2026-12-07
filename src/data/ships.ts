// Флот (GDD §6): поколения кораблей по эпохам. 1 эскадра = единица флота.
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

/** SHIP_GENS[поколение-1] */
export const SHIP_GENS: ShipGen[] = [
  s('Триремы', 1.0, 1.0, 40, 40, 4, 24, 2000),
  s('Галеры', 1.4, 1.4, 60, 60, 5.5, 30, 2000),
  s('Галеоны', 2.0, 1.9, 90, 90, 7, 36, 3000, 'wood'),
  s('Броненосцы', 2.8, 2.8, 140, 140, 10, 40, 3000, 'iron'),
  s('Линкоры', 4.0, 4.0, 220, 220, 15, 48, 4000, 'oil'),
  s('Ракетный флот', 5.5, 5.5, 300, 300, 20, 48, 5000, 'oil'),
];

export const NAVAL = {
  /** доля урона за тик морского боя */
  damagePerTick: 0.06,
  /** ниже этой морали флот отступает в ближайший свой порт */
  retreatMorale: 0.25,
  /** корабли быстрее армий: множитель тиков перехода */
  moveMul: 0.6,
  /** блокада: доход золота прибрежного города ×(1 − blockade) */
  blockade: 0.5,
  /** как часто пересчитывать блокады (тиков) */
  blockadeEvery: 12,
};

/** Лучшее поколение кораблей, которое можно построить с такими ресурсами (0 — никакое) */
export function availShipGen(gen: number, resources: Partial<Record<string, number>>): number {
  for (let k = Math.min(gen, SHIP_GENS.length); k >= 1; k--) {
    const need = SHIP_GENS[k - 1].needs;
    if (!need || (resources[need] ?? 0) > 0) return k;
  }
  return 0;
}

/** Характеристики дробного поколения (смешанный флот) */
export function shipStats(gen: number): { attack: number; defense: number; upkeep: number; capacity: number } {
  const g = Math.max(1, Math.min(SHIP_GENS.length, gen));
  const lo = SHIP_GENS[Math.floor(g) - 1], hi = SHIP_GENS[Math.ceil(g) - 1];
  const t = g - Math.floor(g);
  const mix = (a: number, b: number) => a + (b - a) * t;
  return { attack: mix(lo.attack, hi.attack), defense: mix(lo.defense, hi.defense), upkeep: mix(lo.upkeep, hi.upkeep), capacity: mix(lo.capacity, hi.capacity) };
}
