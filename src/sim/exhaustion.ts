// Военная усталость и мобилизация (решение владельца 2026-11-20, тема 2).
// Главное условие владельца: НЕ перенерфить войну — это основное веселье игры. Поэтому:
// - до EXH.freeBelow (40%) штрафов нет вовсе, дальше они растут плавно;
// - победы (выигранные бои, захваты) снижают усталость: успешная война почти не утомляет;
// - оборонительная война утомляет вдвое медленнее;
// - смута — только если усталость выше 80% держится EXH.unrestYears лет подряд.
// Мобилизация — режим страны: найм дешевле и быстрее, людей больше, но доход ниже и усталость растёт быстрее.
// Работает над состоянием Simulation (как diplomacy.ts), чтобы ядро не разрасталось.
import type { CountryState } from '../data/types';
import type { Mods } from '../data/tech';
import type { Simulation } from './Simulation';
import { totalMen } from './battle';

export const EXH = {
  /** до этого уровня штрафов нет */
  freeBelow: 40,
  /** «опасная черта»: выше неё долго — легитимность падает быстро */
  danger: 80,
  unrestYears: 2,
  // ---- рост (в год) ----
  /** просто идёт война (наступательная) */
  warPerYear: 2,
  /** оборонительная война — множитель роста */
  defensiveMul: 0.5,
  /** за каждые 100% своей армии, потерянные в боях */
  lossPer100: 12,
  /** проигранный бой / выигранный бой */
  battleLost: 1,
  battleWon: -1.5,
  /** занятая врагом доля своих провинций — в год (×доля): 25% земли занято → +10 в год */
  occupiedPerYear: 30,
  /** захват вражеской провинции */
  capture: -0.6,
  // ---- спад (в год) ----
  peaceDecay: 10,
  /** в войне, если наши дела идут хорошо (мы занимаем больше, чем враг у нас) */
  winningDecay: 2,
  // ---- штрафы выше freeBelow (при 100%) ----
  goldPenalty: 0.25,
  legitPerYear: 8,
  dangerLegitPerYear: 12,
  // ---- мобилизация ----
  mob: { costMul: 0.8, trainSpeed: 0.5, manpower: 0.5, income: 0.15, gainMul: 1.5, warFlat: 1.5, peaceFlat: 1 },
};

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function initCountry(c: CountryState) {
  c.exhaustion ??= 0; c.exhaustHigh ??= 0; c.mobilized ??= false;
}

/** Доля штрафа 0..1: 0 до freeBelow, 1 при 100% */
export function penaltyShare(exhaustion: number): number {
  return Math.max(0, (exhaustion - EXH.freeBelow) / (100 - EXH.freeBelow));
}

/** Множитель золота и производства провинций страны (усталость и мобилизация) */
export function incomeMul(c: CountryState): number {
  return (1 - EXH.goldPenalty * penaltyShare(c.exhaustion)) * (c.mobilized ? 1 - EXH.mob.income : 1);
}

/** Модификаторы мобилизации (добавляются в Simulation.mods) */
export function applyMods(m: Mods, c: CountryState) {
  if (!c.mobilized) return;
  m.trainSpeed += EXH.mob.trainSpeed;
  m.manpower += EXH.mob.manpower;
}

/** Множитель цены найма (мобилизация дешевле) */
export const recruitCostMul = (c: CountryState | undefined) => (c?.mobilized ? EXH.mob.costMul : 1);

/** Добавить усталость: рост усиливается мобилизацией, спад — нет */
function add(c: CountryState | undefined, v: number) {
  if (!c) return;
  c.exhaustion = clamp(c.exhaustion + (v > 0 && c.mobilized ? v * EXH.mob.gainMul : v));
}

/** Итог боя: потери и победа/поражение */
export function onBattle(sim: Simulation, winner: string, loser: string, winnerLoss: number, loserLoss: number) {
  const menOf = (cid: string) => { let s = 0; for (const a of sim.armies.values()) if (a.owner === cid) s += totalMen(a); return s; };
  for (const [cid, loss, won] of [[winner, winnerLoss, true], [loser, loserLoss, false]] as const) {
    const c = sim.countries.get(cid);
    if (!c) continue;
    const army = menOf(cid) + loss; // сколько было до боя (примерно)
    add(c, EXH.lossPer100 * (loss / Math.max(1000, army)) * (defensiveOnly(sim, cid) ? EXH.defensiveMul : 1));
    add(c, won ? EXH.battleWon : EXH.battleLost);
  }
}

/** Заняли вражескую провинцию — немного легче */
export function onCapture(sim: Simulation, country: string) { add(sim.countries.get(country), EXH.capture); }

/** Страна сейчас только обороняется (во всех её войнах она — обороняющаяся сторона) */
function defensiveOnly(sim: Simulation, cid: string): boolean {
  let any = false;
  for (const w of sim.wars) {
    if (w.a !== cid && w.b !== cid) continue;
    any = true;
    if ((w.defender ?? w.b) !== cid) return false;
  }
  return any;
}

/** Раз в 12 тиков (четверть игрового года): война, оккупация, спад */
export function exhaustionStep(sim: Simulation) {
  const part = 12 / sim.ticksPerYear;
  // доля своих провинций, занятых врагом, и сколько мы занимаем у врагов
  const own = new Map<string, number>(), lost = new Map<string, number>(), taken = new Map<string, number>();
  for (const [p, o] of sim.owners) {
    own.set(o, (own.get(o) ?? 0) + 1);
    const ctl = sim.controllers.get(p);
    if (ctl) { lost.set(o, (lost.get(o) ?? 0) + 1); taken.set(ctl, (taken.get(ctl) ?? 0) + 1); }
  }
  let incomeDirty = false;
  for (const c of sim.countries.values()) {
    if (!c.alive) continue;
    const before = Math.floor(c.exhaustion / 5);
    const atWar = sim.enemiesOf(c.id).length > 0;
    if (atWar) {
      const mul = defensiveOnly(sim, c.id) ? EXH.defensiveMul : 1;
      add(c, (EXH.warPerYear * mul + (c.mobilized ? EXH.mob.warFlat : 0)) * part);
      const share = (lost.get(c.id) ?? 0) / Math.max(1, own.get(c.id) ?? 1);
      add(c, EXH.occupiedPerYear * share * part);
      if ((taken.get(c.id) ?? 0) > (lost.get(c.id) ?? 0)) add(c, -EXH.winningDecay * part);
    } else {
      add(c, -EXH.peaceDecay * part);
      if (c.mobilized) add(c, EXH.mob.peaceFlat * part);
    }
    if (Math.floor(c.exhaustion / 5) !== before && (c.exhaustion > EXH.freeBelow || before * 5 >= EXH.freeBelow)) incomeDirty = true;
  }
  if (incomeDirty) sim.recomputeIncome();
}

/** Раз в игровой год: легитимность и смута при высокой усталости */
export function exhaustionYearly(sim: Simulation) {
  for (const c of sim.countries.values()) {
    if (!c.alive) continue;
    const pen = penaltyShare(c.exhaustion);
    if (pen > 0) c.legitimacy = Math.max(0, c.legitimacy - EXH.legitPerYear * pen);
    c.exhaustHigh = c.exhaustion >= EXH.danger ? c.exhaustHigh + 1 : 0;
    // долго за опасной чертой — легитимность падает быстро, и при низкой начинается смута (sim/rulers.ts)
    if (c.exhaustHigh >= EXH.unrestYears) c.legitimacy = Math.max(0, c.legitimacy - EXH.dangerLegitPerYear);
  }
}

/** Включить/выключить мобилизацию */
export function setMobilized(sim: Simulation, country: string, on: boolean) {
  const c = sim.countries.get(country);
  if (!c || c.mobilized === on) return;
  c.mobilized = on;
  sim.recomputeIncome();
}

/** ИИ: мобилизуется в тяжёлой войне, демобилизуется в мире или при сильной усталости */
export function aiMobilize(sim: Simulation, cid: string, myPower: number, theirPower: number) {
  const c = sim.countries.get(cid)!;
  const atWar = sim.enemiesOf(cid).length > 0;
  if (!c.mobilized && atWar && c.exhaustion < 35 && theirPower > myPower * 1.1) setMobilized(sim, cid, true);
  else if (c.mobilized && (!atWar || c.exhaustion > 55 || theirPower < myPower * 0.7)) setMobilized(sim, cid, false);
}
