// Постройки в городах (GDD §3). Строятся только в городах и столицах, одна стройка за раз.
// Постройки поздних эпох — улучшения прежних: занимают то же место (Библиотека → Университет → НИИ).
import { techMods } from './tech';
import { citySlots } from './cities';

export interface BuildingDef {
  id: string;
  name: string;
  desc: string;
  cost: { gold: number; production: number };
  ticks: number; // 48 тиков = игровой год
  coastal?: boolean;
  /** улучшение постройки (заменяет её, место не занимает) */
  upgradeOf?: string;
  gold?: number;       // множитель золота города (+0.5 = +50%)
  production?: number;
  science?: number;
  trainSpeed?: number; // обучение войск в этом городе быстрее
  recruitExp?: number; // опыт новобранцев (звёзды)
  siege?: number;      // осада города дольше (×)
  defense?: number;    // оборона войск в городе
}

export const BUILDINGS: BuildingDef[] = [
  { id: 'market', name: 'Рынок', desc: '+50% золота города', cost: { gold: 80, production: 40 }, ticks: 24, gold: 0.5 },
  { id: 'workshop', name: 'Мастерские', desc: '+50% производства города', cost: { gold: 60, production: 60 }, ticks: 24, production: 0.5 },
  { id: 'library', name: 'Библиотека', desc: '+100% науки города', cost: { gold: 90, production: 40 }, ticks: 30, science: 1.0 },
  { id: 'barracks', name: 'Казармы', desc: 'Обучение войск на 40% быстрее, новобранцы с опытом ★½', cost: { gold: 70, production: 70 }, ticks: 24, trainSpeed: 0.4, recruitExp: 0.5 },
  { id: 'walls', name: 'Стены', desc: 'Осада города вдвое дольше, +20% обороны войск в городе', cost: { gold: 60, production: 90 }, ticks: 36, siege: 2, defense: 0.2 },
  { id: 'airfield', name: 'Аэродром', desc: 'База авиации: строит эскадрильи, они действуют в радиусе от города', cost: { gold: 140, production: 140 }, ticks: 30 },
  { id: 'harbor', name: 'Гавань', desc: '+40% золота (только прибрежный город)', cost: { gold: 90, production: 50 }, ticks: 30, coastal: true, gold: 0.4 },
  // улучшения
  { id: 'exchange', upgradeOf: 'market', name: 'Биржа', desc: '+100% золота города', cost: { gold: 220, production: 120 }, ticks: 36, gold: 1.0 },
  { id: 'factory', upgradeOf: 'workshop', name: 'Фабрика', desc: '+120% производства города', cost: { gold: 260, production: 200 }, ticks: 40, production: 1.2 },
  { id: 'port', upgradeOf: 'harbor', name: 'Морской порт', desc: '+90% золота (прибрежный город)', cost: { gold: 260, production: 160 }, ticks: 40, coastal: true, gold: 0.9 },
  { id: 'university', upgradeOf: 'library', name: 'Университет', desc: '+200% науки города', cost: { gold: 240, production: 120 }, ticks: 40, science: 2.0 },
  { id: 'institute', upgradeOf: 'university', name: 'НИИ', desc: '+350% науки города', cost: { gold: 600, production: 400 }, ticks: 48, science: 3.5 },
  { id: 'academy', upgradeOf: 'barracks', name: 'Военная академия', desc: 'Обучение на 70% быстрее, новобранцы с опытом ★1', cost: { gold: 220, production: 200 }, ticks: 36, trainSpeed: 0.7, recruitExp: 1 },
  { id: 'fortress', upgradeOf: 'walls', name: 'Крепость', desc: 'Осада в 2,5 раза дольше, +30% обороны войск в городе', cost: { gold: 200, production: 260 }, ticks: 40, siege: 2.5, defense: 0.3 },
  { id: 'fortline', upgradeOf: 'fortress', name: 'Укрепрайон', desc: 'Осада втрое дольше, +45% обороны войск в городе', cost: { gold: 500, production: 600 }, ticks: 48, siege: 3, defense: 0.45 },
];

export const BUILDING_BY_ID = new Map(BUILDINGS.map((b) => [b.id, b]));
/** Сколько мест под постройки в городе уровня level страны с такими технологиями (data/cities.ts) */
export function slotsFor(level: number, isCapital: boolean, techs: string[]): number {
  const m = techMods(techs);
  return citySlots(level, isCapital, m.capitalSlots, m.citySlots);
}

/** Стратегические ресурсы. Что нужно для найма поколений — в GENERATIONS (поле needs). */
export const RESOURCE_RULES = {
  /** железо: +10% атаки пехоты */
  ironInfAttack: 0.1,
  /** 3+ провинции с лошадьми: +10% атаки конницы */
  horsesCavAttack: 0.1,
  /** медь: пехота дешевле на 20% золота */
  copperInfDiscount: 0.2,
  /** селитра (с эпохи III): +15% атаки пехоты и дальнего удара */
  saltpeterAttack: 0.15,
  /** уголь (с эпохи IV): +20% производства */
  coalProduction: 0.2,
  /** каучук (с эпохи V): техника (броня и дальний удар V+) на 25% дешевле */
  rubberDiscount: 0.25,
};
