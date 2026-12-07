// Авиация — отдельный слой (фаза 5 переработки, решение 2026-12-07; выбор владельца: «не ветка армии»).
// Эскадрильи базируются на аэродроме (постройка в городе) и действуют в радиусе от него:
// поддержка наших боёв, борьба за небо, бомбардировка вражеского города. Числа — здесь, логика — sim/air.ts.
import type { Resource } from './types';

export interface AirGen {
  name: string;
  attack: number;
  defense: number;
  cost: { gold: number; production: number; manpower: number };
  upkeep: number;
  trainTicks: number;
  /** радиус действия от аэродрома (единицы карты; медиана шага между соседними провинциями ≈ 250) */
  radius: number;
  needs?: Resource;
}

const a = (name: string, attack: number, defense: number, gold: number, production: number, upkeep: number, trainTicks: number, radius: number, needs?: Resource): AirGen =>
  ({ name, attack, defense, cost: { gold, production, manpower: 200 }, upkeep, trainTicks, radius, needs });

/** AIR_GENS[поколение-1]; поколение страны (`airGen`) поднимают технологии (поле `airGen`) */
export const AIR_GENS: AirGen[] = [
  a('Аэростаты', 0.5, 0.6, 60, 50, 3, 24, 300),
  a('Бипланы и бомбардировщики', 1.2, 1.0, 110, 100, 6, 30, 650),
  a('Реактивные самолёты', 2.4, 1.8, 200, 180, 11, 36, 1000, 'oil'),
  a('Ударные дроны', 3.4, 2.2, 240, 200, 12, 30, 1400, 'oil'),
];

export type AirMission = 'idle' | 'support' | 'superiority' | 'bomb';
export const AIR_MISSION_RU: Record<AirMission, string> = {
  idle: 'на аэродроме',
  support: 'поддержка войск',
  superiority: 'превосходство в воздухе',
  bomb: 'бомбардировка',
};
export const AIR_MISSION_HINT: Record<AirMission, string> = {
  idle: 'Стоит на аэродроме и восстанавливается. Потрёпанная (ниже 25%) эскадрилья возвращается сюда сама.',
  support: 'Бьёт по врагу в наших боях в радиусе: +к атаке нашей стороны. Страдает от ПВО и вражеских истребителей.',
  superiority: 'Сбивает вражескую авиацию в радиусе: прикрывает наши бои и бомбардировщики, срывает вражескую поддержку.',
  bomb: 'Бомбит вражеский город в радиусе: доход города падает, осада идёт быстрее, войска в городе теряют мораль.',
};

export const AIR = {
  /** как часто считается авиация (тиков) */
  every: 4,
  /** поддержка: прибавка к атаке стороны за единицу атаки эскадрилий; армии больше supportMen — × √(supportMen/люди) */
  supportPer: 0.06,
  supportMen: 20000,
  /** потолок прибавки от поддержки */
  maxSupport: 0.35,
  /** вражеское превосходство в небе урезает нашу поддержку (× (1 − это × доля неба врага)) */
  contestCut: 0.7,
  /** ПВО на земле (противодействие поколения aaGen и выше) урезает поддержку врага и сбивает его самолёты */
  aaGen: 5,
  aaCut: 0.6,
  aaLoss: 0.04,
  /** воздушный бой: доля урона за расчёт */
  damage: 0.08,
  /** бомбардировка: доход города × (1 − bombIncome) при полной силе (bombFull эскадрилий) */
  bombIncome: 0.4,
  bombFull: 3,
  /** бомбардировка ускоряет осаду нашего войска в городе */
  bombSiege: 0.5,
  /** мораль вражеских армий в бомбимом городе: − это за расчёт на эскадрилью */
  bombMorale: 0.02,
  /** авианосец во флоте у берега — как столько эскадрилий поддержки в прибрежном бою */
  carrierWings: 0.5,
  /** перебазирование: тиков на 100 единиц карты */
  rebaseTicksPer100: 1,
  /** восстановление боеспособности на аэродроме за расчёт */
  recover: 0.08,
  /** зенитный огонь над бомбимым городом (доля от damage) */
  flak: 0.35,
  /** ниже этой боеспособности эскадрилья сама возвращается на базу */
  returnAt: 0.25,
};

/** Лучшее поколение, которое можно построить (0 — никакое) */
export function availAirGen(gen: number, resources: Partial<Record<string, number>>): number {
  for (let k = Math.min(gen, AIR_GENS.length); k >= 1; k--) {
    const need = AIR_GENS[k - 1].needs;
    if (!need || (resources[need] ?? 0) > 0) return k;
  }
  return 0;
}

/** Характеристики дробного поколения */
export function airStats(gen: number): AirGen {
  return AIR_GENS[Math.max(1, Math.min(AIR_GENS.length, Math.round(gen))) - 1];
}
