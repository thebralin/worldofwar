// Шаблоны дивизий (решение 2026-11-24, плейтест 4, по мотивам HOI4). Работает над Simulation.
// Шаблон — рецепт: сколько отрядов пехоты, конницы и дальнего удара. В городе дивизия нанимается одной командой:
// все её отряды обучаются как обычно и собираются в одну армию с этим шаблоном. Армия с шаблоном сама
// пополняется до него (за деньги, по отряду класса за проверку), пока стоит на своей земле или рядом.
// Отдельный найм отрядов остаётся.
import { UNIT_CLASSES, type DivTemplate, type UnitClass } from '../data/types';
import { TEMPLATE, PER_UNIT } from '../data/templates';
import { emptyMen, foldRetired, perClass, sumMen } from '../data/units';
import { depthMap } from './supply';
import { recruitCostMul } from './exhaustion';
import type { Simulation } from './Simulation';

const clampUnits = (u: Record<UnitClass, number>): Record<UnitClass, number> => {
  const out = emptyMen();
  for (const c of UNIT_CLASSES) out[c] = Math.max(0, Math.min(TEMPLATE.maxUnits, Math.round(Number(u?.[c]) || 0)));
  return out;
};

/** Создать (id нет) или изменить шаблон */
export function saveTemplate(sim: Simulation, country: string, t: { id?: number; name: string; units: Record<UnitClass, number> }): DivTemplate | null {
  const units = clampUnits(t.units);
  if (sumMen(units) === 0) { fail(sim, country, 'в шаблоне нет ни одного отряда'); return null; }
  const name = String(t.name ?? '').trim().slice(0, 40) || 'Дивизия';
  if (t.id) {
    const old = sim.templates.get(t.id);
    if (!old || old.owner !== country) return null;
    old.name = name; old.units = units;
    return old;
  }
  if ([...sim.templates.values()].filter((x) => x.owner === country).length >= TEMPLATE.maxTemplates) { fail(sim, country, `шаблонов не больше ${TEMPLATE.maxTemplates}`); return null; }
  const nt: DivTemplate = { id: sim.nextTemplateId++, owner: country, name, units };
  sim.templates.set(nt.id, nt);
  return nt;
}

export function deleteTemplate(sim: Simulation, country: string, id: number) {
  const t = sim.templates.get(id);
  if (!t || t.owner !== country) return;
  sim.templates.delete(id);
  for (const a of sim.armies.values()) if (a.template === id) a.template = undefined;
  sim.training = sim.training.map((x) => (x.template === id ? { ...x, template: undefined } : x));
}

/**
 * Почему дивизию по шаблону сейчас не нанять (null — можно): город, ресурсы на каждый класс, цена всей дивизии.
 * Проверяется до оплаты — иначе часть отрядов оплачивалась, а дивизия оставалась недоделанной (ночная проверка 2026-12-09).
 */
export function divisionBlock(sim: Simulation, country: string, pid: number, t: DivTemplate): string | null {
  const block = sim.recruitBlock(country, pid);
  if (block) return block;
  for (const c of UNIT_CLASSES) if (t.units[c] > 0) { const need = sim.unitResourceNeed(country, c); if (need) return need; }
  const k = sim.countries.get(country);
  if (!k) return 'нет страны';
  const cost = divisionCost(sim, country, t), mul = recruitCostMul(k);
  if (k.gold < cost.gold * mul) return 'не хватает золота на всю дивизию';
  if (k.production < cost.production * mul) return 'не хватает производства на всю дивизию';
  if (k.manpower < cost.manpower) return 'не хватает людских ресурсов на всю дивизию';
  return null;
}

/** Нанять дивизии по шаблону: отряды ставятся в обучение, по готовности собираются в одну армию.
 *  Нанимается только целая дивизия: не хватает на неё — не тратим ничего. */
export function recruitDivision(sim: Simulation, country: string, pid: number, id: number, count = 1) {
  const t = sim.templates.get(id);
  if (!t || t.owner !== country) return;
  for (let n = 0; n < Math.max(1, Math.min(10, count)); n++) {
    const why = divisionBlock(sim, country, pid, t);
    if (why) { if (n === 0) sim.events.push({ kind: 'cannotRecruit', owner: country, reason: why }); return; }
    const div = sim.nextDivId++;
    for (const c of UNIT_CLASSES) if (t.units[c] > 0) sim.recruit(country, pid, c, t.units[c], { div, template: id });
  }
}

/** Армии назначить шаблон пополнения (null — снять) */
export function setArmyTemplate(sim: Simulation, country: string, armyId: number, id: number | null) {
  const a = sim.armies.get(armyId);
  if (!a || a.owner !== country) return;
  if (id === null) { a.template = undefined; return; }
  const t = sim.templates.get(id);
  if (t && t.owner === country) a.template = id;
}

/** Цена дивизии по шаблону (для интерфейса и проверок): сумма цен отрядов */
export function divisionCost(sim: Simulation, country: string, t: DivTemplate) {
  const out = { gold: 0, production: 0, manpower: 0 };
  for (const c of UNIT_CLASSES) {
    const k = sim.unitCost(country, c);
    out.gold += k.gold * t.units[c]; out.production += k.production * t.units[c]; out.manpower += k.manpower * t.units[c];
  }
  return out;
}

/**
 * Раз в 12 тиков: пополнение армий с шаблоном. Не в бою, не дальше TEMPLATE.reinforceDepth шагов от своих земель.
 * За проверку — не больше одного отряда каждого класса; платим обычную цену отряда.
 */
export function reinforceStep(sim: Simulation) {
  const depths = new Map<string, Map<number, number>>();
  let changed = false;
  for (const a of [...sim.armies.values()].sort((x, y) => x.id - y.id)) {
    if (!a.template || a.inBattle) continue;
    const t = sim.templates.get(a.template);
    const c = sim.countries.get(a.owner);
    if (!t || !c?.alive) { a.template = undefined; continue; }
    let dm = depths.get(a.owner);
    if (!dm) { dm = depthMap(sim, a.owner); depths.set(a.owner, dm); }
    if ((dm.get(a.province) ?? 99) > TEMPLATE.reinforceDepth) continue;
    // устаревшие ветки шаблона (лучники после пороха) пополняются преемником (пехотой)
    const want = foldRetired(t.units, c.gens), have = foldRetired(perClass((k) => a.men[k] / PER_UNIT[k]), c.gens);
    for (const k of UNIT_CLASSES) {
      const missing = want[k] - have[k];
      if (missing < 0.1) continue;
      const add = Math.min(1, missing);
      const gen = sim.recruitGen(a.owner, k);
      if (!gen) continue; // нет ресурса (лошадей, дерева) — не пополняем этот класс
      const cost = sim.unitCost(a.owner, k);
      const need = { gold: cost.gold * add, production: cost.production * add, manpower: cost.manpower * add };
      if (c.gold < need.gold || c.production < need.production || c.manpower < need.manpower) continue;
      c.gold -= need.gold; c.production -= need.production; c.manpower -= need.manpower;
      const men = add * PER_UNIT[k], before = sumMen(a.men), cls = a.men[k];
      a.gen[k] = cls + men > 0 ? (a.gen[k] * cls + gen * men) / (cls + men) : gen;
      a.men[k] += men;
      a.exp = (a.exp * before) / (before + men); // новобранцы снижают опыт
      changed = true;
    }
  }
  if (changed) sim.recomputeIncome();
}

function fail(sim: Simulation, country: string, reason: string) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason }); }
