// Боевая модель. Чистые функции — используются и в бою, и в прогнозе (Монте-Карло).
import { ANTI_MOUNTED, BRANCHES, COMBAT, FRONT, MOUNTAIN, MOUNTED, SUPPORT, genStats, perClass, sumMen } from '../data/units';
import { ZERO_MODS, type Mods } from '../data/tech';
import { UNIT_CLASSES, type Army, type ForecastFactor, type Terrain, type UnitClass } from '../data/types';
import type { Rng } from './rng';

export const totalMen = (a: Army) => sumMen(a.men);
/** Люди ветвей classes во всех армиях */
// порядок сложения как в прежнем коде ((s + inf) + cav …) — иначе результаты боёв разошлись бы на округлении
const menIn = (armies: Army[], classes: readonly UnitClass[]) => armies.reduce((s, a) => { for (const c of classes) s += a.men[c]; return s; }, 0);

/** Смешанная армия: есть подвижные войска и вторая линия, а пешей первой линии не меньше половины */
export function isMixed(armies: Army[]): boolean {
  const by = perClass(() => 0);
  for (const a of armies) for (const c of UNIT_CLASSES) by[c] += a.men[c];
  return sumMen(by, MOUNTED) > 0 && sumMen(by, SUPPORT) > 0 && sumMen(by, FOOT_FRONT) >= sumMen(by) * 0.5;
}
/** Пешая первая линия (основа армии для «смешанности») */
const FOOT_FRONT = FRONT.filter((c) => !MOUNTED.includes(c));

const MOUNTED_SET = new Set(MOUNTED), ANTI_SET = new Set(ANTI_MOUNTED), MOUNTAIN_SET = new Set(MOUNTAIN);

/** Состав врага, от которого зависят контры: доли конницы/брони и противодействия */
interface EnemyMix { mounted: number; anti: number }
const NO_MIX: EnemyMix = { mounted: 0, anti: 0 };
function mixOf(armies: Army[]): EnemyMix {
  const all = menIn(armies, UNIT_CLASSES);
  return all > 0 ? { mounted: menIn(armies, MOUNTED) / all, anti: menIn(armies, ANTI_MOUNTED) / all } : NO_MIX;
}
/** Множитель атаки ветки c против врага с составом mix в местности terrain (контры, горные войска) */
function counterMul(c: UnitClass, mix: EnemyMix, terrain: Terrain): number {
  let m = 1;
  if (ANTI_SET.has(c) && mix.mounted > 0) m *= 1 + COMBAT.antiMountedBonus * mix.mounted;
  if (MOUNTED_SET.has(c) && mix.anti > 0) m *= 1 - COMBAT.mountedBlunt * Math.min(1, mix.anti * COMBAT.antiMountedShareMul);
  if (MOUNTAIN_SET.has(c) && COMBAT.mountainTerrain.includes(terrain)) m *= 1 + COMBAT.mountainAttack;
  return m;
}
/** Доля потерь ветки: вторая линия стоит позади и теряет вдвое меньше */
const LOSS_W = perClass((c) => (BRANCHES[c].line === 'support' ? 0.5 : 1));

interface SideStats { offense: number; defense: number; men: number }

/** Бонусы стороны в бою: модификаторы страны (технологии, ресурсы) и укрепления */
/** air — прибавка к атаке от авиации (sim/air.ts), нет поля — нет авиации */
export interface SideBonus { mods: Mods; fort: number; air?: number }
export const NO_BONUS: SideBonus = { mods: ZERO_MODS, fort: 0 };

/**
 * Ширина боя (решение 2026-11-24, плейтест 4): сколько людей первой линии (пехота + конница) может сражаться
 * одновременно в провинции. Остальные — резерв: урона не наносят, но принимают потери и держат мораль.
 * Дальний удар стоит во второй линии: места не занимает, но тоже ограничен (COMBAT.rangedWidth от ширины).
 */
export function combatWidth(terrain: Terrain, era: number): number {
  const base = COMBAT.widthByEra[Math.max(1, Math.min(COMBAT.widthByEra.length - 1, era))];
  return Math.round(base * (COMBAT.widthTerrain[terrain] ?? 1));
}

/** Люди первой линии стороны (пехота + конница) */
const frontMen = (armies: Army[]) => menIn(armies, FRONT);

function sideStats(armies: Army[], era: number, terrain: Terrain, defending: boolean, luck: number, bonus: SideBonus, enemyFront = 0, enemy: EnemyMix = NO_MIX): SideStats {
  const md = bonus.mods;
  const mixed = isMixed(armies) ? 1 + COMBAT.mixedBonus : 1;
  const open = COMBAT.openTerrain.includes(terrain);
  // доли первой и второй линии, которые реально сражаются
  const width = combatWidth(terrain, era);
  const front = frontMen(armies);
  const ranged = menIn(armies, SUPPORT);
  const frontShare = front > width ? width / front : 1;
  const rangedShare = ranged > width * COMBAT.rangedWidth ? (width * COMBAT.rangedWidth) / ranged : 1;
  // фланг: наша сражающаяся линия шире вражеской — конница заходит с флангов
  const engaged = Math.min(front, width);
  const flank = enemyFront > 0 && engaged > Math.min(enemyFront, width) * COMBAT.flankRatio ? 1 + COMBAT.flankBonus : 1;
  let offense = 0, defW = 0, men = 0;
  for (const a of armies) {
    // lead — правитель во главе; river — атака через реку (только у нападающих)
    const exp = (1 + COMBAT.expBonus * a.exp) * (a.crossed ? 1 - COMBAT.straitPenalty : 1) * (!defending && a.river ? 1 - COMBAT.riverPenalty : 1) * (1 + (a.lead ?? 0));
    const morale = 0.5 + 0.5 * a.morale;
    for (const c of UNIT_CLASSES) {
      const b = BRANCHES[c];
      const g = genStats(c, a.gen?.[c] ?? 1);
      const m = a.men[c];
      let atk = g.attack * (1 + md[b.atkMod]);
      if (MOUNTED_SET.has(c) && open) atk *= 1 + COMBAT.cavOpenBonus;
      if (MOUNTED_SET.has(c)) atk *= flank;
      if (m > 0 && enemy !== NO_MIX) atk *= counterMul(c, enemy, terrain);
      offense += m * (b.line === 'support' ? rangedShare : frontShare) * atk * exp * morale;
      defW += m * g.defense * (1 + (b.defMod ? md[b.defMod] : 0));
      men += m;
    }
  }
  offense *= mixed * luck * (1 + (bonus.air ?? 0));
  let defense = (men > 0 ? defW / men : 1) * (1 + md.defense);
  if (defending) defense *= COMBAT.terrainDefense[terrain] * (1 + bonus.fort);
  return { offense, defense, men };
}

function applyLosses(armies: Army[], loss: number) {
  const total = armies.reduce((s, a) => { for (const c of UNIT_CLASSES) s += a.men[c] * LOSS_W[c]; return s; }, 0);
  if (total <= 0) return;
  for (const a of armies) {
    for (const c of UNIT_CLASSES) {
      const w = LOSS_W[c];
      const l = (loss * a.men[c] * w) / total;
      a.men[c] = Math.max(0, a.men[c] - l);
    }
  }
}

export interface RoundResult { attLoss: number; defLoss: number; done: boolean; attackerWon: boolean }

/** Один тик боя. Меняет армии на месте. */
export function battleRound(att: Army[], def: Army[], era: number, terrain: Terrain, rng: Rng, tick: number, luckA = 1, luckD = 1,
  bA: SideBonus = NO_BONUS, bD: SideBonus = NO_BONUS): RoundResult {
  const A = sideStats(att, era, terrain, false, luckA, bA, frontMen(def), mixOf(def));
  const D = sideStats(def, era, terrain, true, luckD, bD, frontMen(att), mixOf(att));
  const toDef = (A.offense * COMBAT.damagePerTick * rng.range(0.8, 1.2)) / D.defense;
  const toAtt = (D.offense * COMBAT.damagePerTick * rng.range(0.8, 1.2)) / A.defense;
  const dl = Math.min(D.men, toDef), al = Math.min(A.men, toAtt);
  applyLosses(def, dl);
  applyLosses(att, al);
  const mDrop = (men: number, loss: number) => (men > 0 ? (loss / men) * 2.5 : 1) + 0.03;
  const am = mDrop(A.men, al), dm = mDrop(D.men, dl);
  for (const a of att) a.morale = Math.max(0, a.morale - am);
  for (const a of def) a.morale = Math.max(0, a.morale - dm);
  const attBroken = att.every((a) => a.morale <= 0.02 || totalMen(a) < 50);
  const defBroken = def.every((a) => a.morale <= 0.02 || totalMen(a) < 50);
  if (defBroken && !attBroken) return { attLoss: al, defLoss: dl, done: true, attackerWon: true };
  if (attBroken) return { attLoss: al, defLoss: dl, done: true, attackerWon: false };
  if (tick >= COMBAT.maxTicks) return { attLoss: al, defLoss: dl, done: true, attackerWon: false };
  return { attLoss: al, defLoss: dl, done: false, attackerWon: false };
}

const clone = (a: Army): Army => ({ ...a, men: { ...a.men }, gen: { ...a.gen }, path: [] });

/** «Удача» стороны на весь бой: погода, командиры, случай — даёт разброс исходов */
export const rollLuck = (rng: Rng) => rng.range(COMBAT.luckMin, COMBAT.luckMax);

/** Прогноз: прогоняем бой много раз на копиях армий. */
export function forecast(att: Army[], def: Army[], era: number, terrain: Terrain, rng: Rng, runs = 60, bA: SideBonus = NO_BONUS, bD: SideBonus = NO_BONUS) {
  let wins = 0, attLeft = 0, defLeft = 0;
  for (let r = 0; r < runs; r++) {
    const a = att.map(clone), d = def.map(clone);
    const la = rollLuck(rng), ld = rollLuck(rng);
    for (let t = 1; t <= COMBAT.maxTicks; t++) {
      const res = battleRound(a, d, era, terrain, rng, t, la, ld, bA, bD);
      if (res.done) { if (res.attackerWon) wins++; break; }
    }
    attLeft += a.reduce((s, x) => s + totalMen(x), 0);
    defLeft += d.reduce((s, x) => s + totalMen(x), 0);
  }
  return { winChance: wins / runs, attLeft: attLeft / runs, defLeft: defLeft / runs };
}

/** Понятные игроку факторы боя, в процентах. */
export function factors(att: Army[], def: Army[], era: number, terrain: Terrain, bA: SideBonus = NO_BONUS, bD: SideBonus = NO_BONUS): ForecastFactor[] {
  const f: ForecastFactor[] = [];
  // поколения: средняя сила одного человека (атака+защита) с учётом технологий
  const power = (arr: Army[], b: SideBonus) => {
    let p = 0, m = 0;
    for (const a of arr) for (const c of UNIT_CLASSES) {
      const g = genStats(c, a.gen?.[c] ?? 1);
      const ta = 1 + b.mods[BRANCHES[c].atkMod];
      p += a.men[c] * (g.attack * ta + g.defense * (1 + b.mods.defense)); m += a.men[c];
    }
    return m ? p / m : 1;
  };
  const tv = Math.round((power(att, bA) / power(def, bD) - 1) * 100);
  if (Math.abs(tv) >= 3) f.push({ label: 'Поколения и технологии', value: tv });
  if (bD.fort > 0) f.push({ label: 'Стены', value: -Math.round(bD.fort * 100) });
  if (bA.air) f.push({ label: 'Авиация', value: Math.round(bA.air * 100) });
  if (bD.air) f.push({ label: 'Авиация врага', value: -Math.round(bD.air * 100) });
  const am = att.reduce((s, a) => s + totalMen(a), 0), dm = def.reduce((s, a) => s + totalMen(a), 0);
  const ratio = dm > 0 ? am / dm : 2;
  f.push({ label: 'Численность', value: Math.round(Math.max(-90, Math.min(90, (ratio - 1) * 100))) });
  // ширина боя: лишние люди стоят в резерве — поправка к «численности»
  const width = combatWidth(terrain, era);
  const eff = (arr: Army[]) => Math.min(frontMen(arr), width) + Math.min(menIn(arr, SUPPORT), width * COMBAT.rangedWidth);
  const ea = eff(att), ed = eff(def);
  if (am > 0 && dm > 0 && ea > 0 && ed > 0) {
    const wv = Math.round(((ea / ed) / (am / dm) - 1) * 100);
    if (Math.abs(wv) >= 3) f.push({ label: `Ширина боя (${Math.round(width / 1000)} тыс., лишние — в резерве)`, value: Math.max(-90, wv) });
  }
  const fa = Math.min(frontMen(att), width), fd = Math.min(frontMen(def), width);
  const ca = menIn(att, MOUNTED), cd = menIn(def, MOUNTED);
  if (fa > fd * COMBAT.flankRatio && ca > 0) f.push({ label: 'Конница заходит с фланга', value: Math.round(COMBAT.flankBonus * 100 * ca / Math.max(1, am)) });
  if (fd > fa * COMBAT.flankRatio && cd > 0) f.push({ label: 'Конница врага заходит с фланга', value: -Math.round(COMBAT.flankBonus * 100 * cd / Math.max(1, dm)) });
  // контры и горные войска: насколько они меняют атаку стороны (в % от всей атаки)
  const counterPct = (arr: Army[], enemy: Army[], b: SideBonus) => {
    const mix = mixOf(enemy);
    let base = 0, with_ = 0;
    for (const a of arr) for (const c of UNIT_CLASSES) {
      if (!a.men[c]) continue;
      const v = a.men[c] * genStats(c, a.gen?.[c] ?? 1).attack * (1 + b.mods[BRANCHES[c].atkMod]);
      base += v; with_ += v * counterMul(c, mix, terrain);
    }
    return base > 0 ? Math.round((with_ / base - 1) * 100) : 0;
  };
  const cpa = counterPct(att, def, bA), cpd = counterPct(def, att, bD);
  if (Math.abs(cpa) >= 2) f.push({ label: 'Контры: копья/ПТ ↔ конница, горные в горах', value: cpa });
  if (Math.abs(cpd) >= 2) f.push({ label: 'Контры врага', value: -cpd });
  const ma = isMixed(att), md = isMixed(def);
  if (ma) f.push({ label: 'Смешанная армия', value: Math.round(COMBAT.mixedBonus * 100) });
  if (md) f.push({ label: 'Смешанная армия врага', value: -Math.round(COMBAT.mixedBonus * 100) });
  if (att.some((a) => a.crossed)) f.push({ label: 'Переправа через пролив', value: -Math.round(COMBAT.straitPenalty * 100) });
  if (att.some((a) => a.river)) f.push({ label: 'Атака через реку', value: -Math.round(COMBAT.riverPenalty * 100) });
  const td = COMBAT.terrainDefense[terrain];
  if (td > 1) f.push({ label: `Местность врага`, value: -Math.round((td - 1) * 100) });
  if (COMBAT.openTerrain.includes(terrain)) {
    const v = Math.round((ca / Math.max(1, am) - cd / Math.max(1, dm)) * COMBAT.cavOpenBonus * 100);
    if (Math.abs(v) >= 2) f.push({ label: 'Конница на равнине', value: v });
  }
  const avgExp = (arr: Army[]) => arr.reduce((s, a) => s + a.exp * totalMen(a), 0) / Math.max(1, arr.reduce((s, a) => s + totalMen(a), 0));
  const ev = Math.round((avgExp(att) - avgExp(def)) * COMBAT.expBonus * 100);
  if (ev !== 0) f.push({ label: 'Опыт', value: ev });
  const mor = (arr: Army[]) => arr.reduce((s, a) => s + a.morale * totalMen(a), 0) / Math.max(1, arr.reduce((s, a) => s + totalMen(a), 0));
  const mv = Math.round((mor(att) - mor(def)) * 50);
  if (Math.abs(mv) >= 3) f.push({ label: 'Мораль', value: mv });
  return f;
}

export function unitCount(a: Army, c: UnitClass) { return Math.round(a.men[c] / 1000 * 10) / 10; }
