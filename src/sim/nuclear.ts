// Ядерное оружие (просьба владельца 2026-12-12: «ядерная бомба с анимациями»).
// Технология «Ядерное оружие» (эпоха V) → страна производит боеголовки (в столице, год, дорого; запас — до NUKE.maxStock).
// Удар — по любой провинции страны, с которой идёт война: армии в ней почти гибнут, у соседей — тяжёлые потери,
// город теряет уровни и часть построек, земля «заражена» (доход и люди падают на годы). Мир отворачивается:
// отношения со всеми хуже, угроза растёт (коалиции). Есть ответный удар: у жертвы есть боеголовки — ИИ бьёт в ответ.
// ИИ сам применяет бомбу редко: в ответ на удар или когда сам на грани (занята столица и усталость высокая).
// Работает над Simulation (как naval.ts), детерминированно: случайность — только sim.rng.
import type { Simulation } from './Simulation';
import { UNIT_CLASSES } from '../data/types';
import * as diplo from './diplomacy';
import { totalMen } from './battle';
import { invulnerable } from './difficulty';

export const NUCLEAR_TECH = 'nuclear';

export const NUKE = {
  /** цена боеголовки и срок производства (лет) */
  cost: { gold: 600, production: 600 },
  buildYears: 1,
  maxStock: 5,
  /** потери армий: в цели и в соседних провинциях */
  lossCenter: 0.85, lossRing: 0.35,
  /** уровней города долой и доля построек, которые рушатся */
  cityLevels: 2, buildingLoss: 0.5,
  /** заражение: доход и люди × incomeMul на столько лет (у соседей — половина срока и вдвое слабее) */
  falloutYears: 10, falloutMul: 0.2,
  /** мировая реакция: отношения со всеми, угроза ударившего, усталость жертвы */
  worldRel: -30, victimRel: -80, threat: 40, victimExhaustion: 15,
  /** ИИ на грани: усталость от этой величины и занята столица — шанс удара в год */
  aiDesperateExhaustion: 80, aiDesperateChance: 0.25,
};

export const hasNukeTech = (sim: Simulation, cid: string) => !!sim.countries.get(cid)?.techs.includes(NUCLEAR_TECH);

/** Почему нельзя начать производство боеголовки; null — можно */
export function buildNukeBlock(sim: Simulation, cid: string): string | null {
  const c = sim.countries.get(cid);
  if (!c?.alive) return 'нет страны';
  if (!hasNukeTech(sim, cid)) return 'нужна технология «Ядерное оружие»';
  if ((c.nukeBuild ?? 0) > 0) return 'боеголовка уже производится';
  if ((c.nukes ?? 0) >= NUKE.maxStock) return `запас полон (${NUKE.maxStock})`;
  if (c.gold < NUKE.cost.gold) return 'не хватает золота';
  if (c.production < NUKE.cost.production) return 'не хватает производства';
  return null;
}

export function buildNuke(sim: Simulation, cid: string): boolean {
  if (buildNukeBlock(sim, cid)) return false;
  const c = sim.countries.get(cid)!;
  c.gold -= NUKE.cost.gold; c.production -= NUKE.cost.production;
  c.nukeBuild = invulnerable(sim, cid) ? 1 : NUKE.buildYears * sim.ticksPerYear; // песочница — сразу
  return true;
}

/** Почему нельзя ударить по провинции; null — можно */
export function nukeBlock(sim: Simulation, cid: string, target: number): string | null {
  const c = sim.countries.get(cid);
  if (!c?.alive) return 'нет страны';
  if (!(c.nukes ?? 0)) return 'нет боеголовок';
  const p = sim.prov(target);
  if (!p || p.sea || target > sim.map.landCount) return 'целью может быть только суша';
  const ctl = sim.controller(target), own = sim.owners.get(target) ?? null;
  // бить можно по земле врага и по своей/союзной земле, занятой врагом (своё не бомбим, чужих мирных — тоже)
  const enemyHere = (!!ctl && sim.atWar(cid, ctl)) || sim.armiesAt(target).some((a) => sim.atWar(cid, a.owner));
  if (!enemyHere) return 'удар — только по врагу: его земле или его армиям';
  if (own === cid && !sim.armiesAt(target).some((a) => sim.atWar(cid, a.owner))) return 'это наша земля';
  return null;
}

/** Ядерный удар */
export function strike(sim: Simulation, cid: string, target: number): boolean {
  if (nukeBlock(sim, cid, target)) return false;
  const c = sim.countries.get(cid)!;
  c.nukes = (c.nukes ?? 0) - 1;
  const p = sim.prov(target);
  const victim = sim.controller(target) ?? sim.owners.get(target) ?? null;
  const ring = p.neighbors.filter((n) => n <= sim.map.landCount);
  let killed = 0;
  // армии: в цели почти все, у соседей — треть (свои тоже: бомбе всё равно; песочница — не страдает)
  const hit = (pid: number, frac: number) => {
    for (const a of [...sim.armiesAt(pid)]) {
      if (invulnerable(sim, a.owner)) continue;
      const before = totalMen(a);
      for (const k of UNIT_CLASSES) a.men[k] = Math.max(0, a.men[k] * (1 - frac * sim.rng.range(0.9, 1.05)));
      a.morale = Math.min(a.morale, 0.1);
      killed += before - totalMen(a);
      if (totalMen(a) < 100) sim.destroyArmy(a);
    }
  };
  hit(target, NUKE.lossCenter);
  for (const n of ring) hit(n, NUKE.lossRing);
  // город: уровни и постройки
  const protectedLand = invulnerable(sim, sim.owners.get(target));
  if (!protectedLand && sim.isCity(target)) {
    const lvl = sim.cityLevel.get(target) ?? 1;
    sim.cityLevel.set(target, Math.max(1, lvl - NUKE.cityLevels));
    const list = sim.buildings.get(target) ?? [];
    const keep = list.filter(() => !sim.rng.chance(NUKE.buildingLoss));
    if (keep.length) sim.buildings.set(target, keep); else sim.buildings.delete(target);
    sim.construction.delete(target);
  }
  // заражение: [до какого тика, сила 0..1]; у соседей — вдвое слабее и вдвое короче
  const yr = sim.ticksPerYear;
  const taint = (pid: number, years: number, power: number) => {
    if (invulnerable(sim, sim.owners.get(pid))) return;
    const cur = sim.fallout.get(pid);
    const until = sim.tick + Math.round(years * yr);
    sim.fallout.set(pid, [Math.max(until, cur?.[0] ?? 0), Math.max(power, cur?.[1] ?? 0)]);
  };
  if (!protectedLand) taint(target, NUKE.falloutYears, 1);
  for (const n of ring) taint(n, NUKE.falloutYears / 2, 0.5);
  // мировая реакция
  for (const o of sim.countries.values()) if (o.alive && o.id !== cid) diplo.addRel(sim, cid, o.id, o.id === victim ? NUKE.victimRel : NUKE.worldRel);
  c.threat += NUKE.threat;
  const vc = victim ? sim.countries.get(victim) : undefined;
  if (vc) vc.exhaustion = Math.min(100, vc.exhaustion + NUKE.victimExhaustion);
  sim.events.push({ kind: 'nuke', by: cid, province: target, victim, killed: Math.round(killed), from: sim.capitals.get(cid) ?? target });
  sim.invalidateOpinions();
  sim.recomputeIncome();
  // ответный удар: у жертвы-ИИ есть боеголовка — бьёт по городу ударившего
  if (vc && victim && !sim.players.has(victim) && (vc.nukes ?? 0) > 0) retaliate(sim, victim, cid);
  return true;
}

/** Множитель дохода провинции от заражения (1 — чисто) */
export function falloutMul(sim: Simulation, pid: number): number {
  const v = sim.fallout.get(pid);
  if (!v || v[0] <= sim.tick) return 1;
  return 1 - (1 - NUKE.falloutMul) * v[1];
}

/** Ответ: по самому крупному городу врага, который не занят нами */
function retaliate(sim: Simulation, cid: string, enemy: string) {
  let best = 0, bl = -1;
  for (const pid of sim.cities) {
    if (sim.controller(pid) !== enemy) continue;
    const l = sim.cityLevel.get(pid) ?? 1;
    if (l > bl) { bl = l; best = pid; }
  }
  if (best) strike(sim, cid, best);
}

/** Каждый тик: производство боеголовок; раз в год — чистка заражения и отчаянные удары ИИ */
export function nuclearStep(sim: Simulation) {
  for (const c of sim.countries.values()) {
    if (!c.alive || !(c.nukeBuild ?? 0)) continue;
    c.nukeBuild!--;
    if (c.nukeBuild! <= 0) {
      c.nukeBuild = 0; c.nukes = (c.nukes ?? 0) + 1;
      sim.events.push({ kind: 'nukeReady', country: c.id, stock: c.nukes });
    }
  }
  if (sim.tick % sim.ticksPerYear !== 7) return;
  let changed = false;
  for (const [pid, v] of [...sim.fallout]) if (v[0] <= sim.tick) { sim.fallout.delete(pid); changed = true; }
  if (changed) sim.recomputeIncome();
  // ИИ: производит боеголовки, если технология есть и есть лишние деньги; применяет — только в отчаянии
  for (const c of sim.countries.values()) {
    if (!c.alive || sim.players.has(c.id) || !hasNukeTech(sim, c.id)) continue;
    if ((c.nukes ?? 0) < 2 && c.gold > NUKE.cost.gold * 3 && !buildNukeBlock(sim, c.id)) buildNuke(sim, c.id);
    if (!(c.nukes ?? 0)) continue;
    const cap = sim.capitals.get(c.id);
    const capLost = cap !== undefined && sim.controllers.has(cap);
    if (!capLost || c.exhaustion < NUKE.aiDesperateExhaustion || !sim.rng.chance(NUKE.aiDesperateChance)) continue;
    // по самой большой вражеской армии на своей земле
    let best = 0, bm = 0;
    for (const a of sim.armies.values()) {
      if (!sim.atWar(c.id, a.owner) || sim.owners.get(a.province) !== c.id) continue;
      const m = sim.armiesAt(a.province).filter((x) => sim.atWar(c.id, x.owner)).reduce((s, x) => s + totalMen(x), 0);
      if (m > bm) { bm = m; best = a.province; }
    }
    if (best) strike(sim, c.id, best);
  }
}
