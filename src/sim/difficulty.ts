// Сложность и песочница (просьба владельца 2026-12-12: «сложности от новичка до бога, пока хватит 3 режима»;
// «песочница — всё открыто, ты бессмертный, деньги бесконечные — полезно для проверок»).
// Сложность меняет только ИИ-страны (доход, люди, наука, охота нападать на людей) и немного — доход игроков.
// Песочница касается только стран людей. Работает над Simulation (как diplomacy.ts), детерминированно.
import type { Simulation } from './Simulation';
import { TECHS, MAX_ERA } from '../data/tech';
import { RESOURCE_ERA } from '../data/config';
import type { Resource } from '../data/types';

export type Difficulty = 'novice' | 'normal' | 'god';
export const DIFFICULTIES: Difficulty[] = ['novice', 'normal', 'god'];

export interface DifficultyDef {
  name: string;
  hint: string;
  /** множители дохода ИИ-стран: золото и производство, люди, наука */
  aiIncome: number; aiManpower: number; aiScience: number;
  /** множитель золота и производства стран людей */
  playerIncome: number;
  /** охота ИИ нападать на страну человека: множитель «выгоды» войны (больше — нападает на более сильного) */
  aiWarVsPlayer: number;
  /** первые годы ИИ не объявляет войну людям */
  graceYears: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  novice: {
    name: 'Новичок', hint: 'Соседи слабее и миролюбивее, первые 15 лет не нападают. Доход +15%.',
    aiIncome: 0.8, aiManpower: 0.85, aiScience: 0.85, playerIncome: 1.15, aiWarVsPlayer: 0.6, graceYears: 15,
  },
  normal: {
    name: 'Полководец', hint: 'Обычная игра: у ИИ те же правила, что у вас.',
    aiIncome: 1, aiManpower: 1, aiScience: 1, playerIncome: 1, aiWarVsPlayer: 1, graceYears: 0,
  },
  god: {
    name: 'Бог войны', hint: 'ИИ богаче (+30% дохода и людей, +20% науки) и охотнее нападает на вас.',
    aiIncome: 1.3, aiManpower: 1.3, aiScience: 1.2, playerIncome: 1, aiWarVsPlayer: 1.5, graceYears: 0,
  },
};

export const isDifficulty = (v: unknown): v is Difficulty => typeof v === 'string' && (DIFFICULTIES as string[]).includes(v);

/** Есть ли в партии люди (в тестах и обкатке все страны под ИИ — сложность ни на что не влияет) */
const hasHumans = (sim: Simulation) => [...sim.players].some((p) => sim.countries.has(p));

/** Применить сложность к доходу (вызывается в конце recomputeIncome) */
export function applyIncome(sim: Simulation) {
  const d = DIFFICULTY[sim.difficulty];
  if (sim.difficulty === 'normal' || !hasHumans(sim)) return;
  for (const c of sim.countries.values()) {
    if (sim.players.has(c.id)) {
      if (c.income.gold > 0) c.income.gold *= d.playerIncome;
      c.income.production *= d.playerIncome;
    } else {
      if (c.income.gold > 0) c.income.gold *= d.aiIncome;
      c.income.production *= d.aiIncome;
      c.income.manpower *= d.aiManpower;
      c.income.science *= d.aiScience;
    }
  }
}

/** Множитель «выгоды» войны ИИ против цели (ai.ts) */
export function warScoreMul(sim: Simulation, target: string): number {
  return sim.players.has(target) ? DIFFICULTY[sim.difficulty].aiWarVsPlayer : 1;
}
/** ИИ пока не нападает на людей (первые годы на «Новичке») */
export function aiGrace(sim: Simulation, target: string): boolean {
  return sim.players.has(target) && sim.tick < DIFFICULTY[sim.difficulty].graceYears * sim.ticksPerYear;
}

// ---------------- песочница ----------------

/** Страна под защитой песочницы: её не взять, армии не теряют людей */
export const invulnerable = (sim: Simulation, cid: string | null | undefined) => !!cid && sim.sandbox && sim.players.has(cid);

/** Запас песочницы: столько золота, производства и людей держится всегда */
export const SANDBOX_STOCK = 1_000_000;

/** Каждый тик: песочница доливает казну и открывает все технологии странам людей */
export function sandboxStep(sim: Simulation) {
  if (!sim.sandbox) return;
  for (const cid of sim.players) {
    const c = sim.countries.get(cid);
    if (!c?.alive) continue;
    c.gold = Math.max(c.gold, SANDBOX_STOCK);
    c.production = Math.max(c.production, SANDBOX_STOCK);
    c.manpower = Math.max(c.manpower, SANDBOX_STOCK);
    if (c.techs.length < TECHS.length) sim.grantAllTechs(cid);
    if (c.era < MAX_ERA) c.era = MAX_ERA;
  }
}

/** Песочница: у стран людей есть все стратегические ресурсы (recomputeResources) */
export function sandboxResources(sim: Simulation) {
  if (!sim.sandbox) return;
  for (const cid of sim.players) {
    const c = sim.countries.get(cid);
    if (!c) continue;
    for (const r of Object.keys(RESOURCE_ERA) as Resource[]) c.resources[r] = Math.max(c.resources[r] ?? 0, 9);
  }
}
