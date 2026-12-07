// Города (решение 2026-11-19): уровни 1..5, рост от округи и эпохи, упадок, основание новых городов, разграбление.
// Работает над состоянием Simulation (как diplomacy.ts / naval.ts), чтобы ядро не разрасталось.
import { CITY, CITY_LEVELS, MAX_CITY_LEVEL, foundCostFor, initialCityLevel, plunderGold, yearsPerLevel } from '../data/cities';
import { ECONOMY } from '../data/config';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';

/** Закладка нового города: строится foundTicks тиков */
export interface Founding { province: number; country: string; left: number; total: number; /** автопоселение на освоенной земле (бесплатно, sim/colonies.ts) */ auto?: boolean }

/** Начальные уровни городов сценария (и миграция старых сохранений без уровней) */
export function initLevels(sim: Simulation) {
  const capitals = new Set(sim.capitals.values());
  for (const pid of sim.cities) {
    if (sim.cityLevel.has(pid)) continue;
    sim.cityLevel.set(pid, initialCityLevel(sim.prov(pid).pop ?? 0, capitals.has(pid)));
  }
}

export const levelOf = (sim: Simulation, pid: number) => (sim.isCity(pid) ? sim.cityLevel.get(pid) ?? 1 : 0);
export const levelDef = (sim: Simulation, pid: number) => CITY_LEVELS[Math.max(1, levelOf(sim, pid))];


/** Раз в игровой год: рост и упадок городов */
export function citiesYearly(sim: Simulation) {
  let dirty = false;
  for (const pid of sim.cities) {
    const own = sim.owners.get(pid);
    if (!own) continue;
    const c = sim.countries.get(own);
    if (!c) continue;
    let lvl = sim.cityLevel.get(pid) ?? 1;
    let g = sim.cityGrowth.get(pid) ?? 0;
    const occupied = sim.controllers.has(pid);
    if (occupied || sim.sieges.has(pid)) {
      // осада останавливает рост, оккупация — откатывает
      if (occupied) g -= CITY.occupiedDecline;
    } else {
      const max = CITY.maxLevelByEra[c.era] ?? MAX_CITY_LEVEL;
      if (lvl < max) g += 1 / yearsPerLevel(lvl, sim.regionOf(pid).length, c.era);
      else g = Math.min(g, 0.99);
      if (c.legitimacy < 20 && c.gov !== 'none' && c.gov !== 'council' && c.gov !== 'chief') g -= CITY.unrestDecline;
    }
    if (g >= 1 && lvl < MAX_CITY_LEVEL) { lvl++; g = 0; sim.events.push({ kind: 'cityGrew', country: own, province: pid, level: lvl }); dirty = true; }
    if (g < 0) {
      if (lvl > 1) { lvl--; g = 0.5; sim.events.push({ kind: 'cityDeclined', country: own, province: pid, level: lvl }); dirty = true; }
      else g = 0;
    }
    sim.cityLevel.set(pid, lvl);
    sim.cityGrowth.set(pid, g);
  }
  if (dirty) sim.recomputeIncome();
}

// ---------------- основание городов ----------------
/** Цена основания города для страны */
export function foundCost(sim: Simulation, country: string) {
  let n = 0;
  for (const p of sim.cities) if (sim.owners.get(p) === country) n++;
  return foundCostFor(n);
}

/** Есть ли город (или закладка) ближе minDist шагов: на расстоянии 0..minDist−1 */
function cityNear(sim: Simulation, pid: number): boolean {
  const seen = new Set([pid]); let frontier = [pid];
  for (let d = 0; d < CITY.foundMinDist; d++) {
    const next: number[] = [];
    for (const p of frontier) {
      if (sim.isCity(p) || sim.founding.has(p)) return true;
      for (const n of sim.prov(p).neighbors) if (n <= sim.map.landCount && !seen.has(n)) { seen.add(n); next.push(n); }
    }
    frontier = next;
  }
  return false;
}

/** Почему нельзя основать город (null — можно) */
export function foundBlock(sim: Simulation, country: string, pid: number): string | null {
  const p = sim.prov(pid);
  if (!p || p.sea) return 'город можно основать только на суше';
  if (!sim.hasTech(country, CITY.foundTech)) return 'нужна технология «Градостроительство»';
  if (sim.owners.get(pid) !== country || sim.controllers.has(pid)) return 'это не наша провинция';
  if (sim.colonies.has(pid)) return 'в колонии город не основать — сначала она должна стать своей землёй';
  if (sim.isCity(pid)) return 'здесь уже есть город';
  if (sim.founding.has(pid)) return 'город здесь уже строится';
  if (sim.armiesAt(pid).some((a) => sim.atWar(a.owner, country)) || sim.sieges.has(pid)) return 'в провинции враг';
  if (cityNear(sim, pid)) return `слишком близко к другому городу (до него должно быть не меньше ${CITY.foundMinDist} переходов)`;
  const c = sim.countries.get(country)!;
  const cost = foundCost(sim, country);
  if (c.gold < cost.gold) return `не хватает золота (нужно ${cost.gold})`;
  if (c.production < cost.production) return `не хватает производства (нужно ${cost.production})`;
  if (c.manpower < cost.manpower) return `не хватает людских ресурсов (нужно ${cost.manpower})`;
  return null;
}

export function foundCity(sim: Simulation, country: string, pid: number): boolean {
  const block = foundBlock(sim, country, pid);
  if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
  const c = sim.countries.get(country)!;
  const cost = foundCost(sim, country);
  c.gold -= cost.gold; c.production -= cost.production; c.manpower -= cost.manpower;
  sim.founding.set(pid, { province: pid, country, left: CITY.foundTicks, total: CITY.foundTicks });
  return true;
}

/** Каждый тик: стройка новых городов. Провинцию потеряли — закладка пропадает, во время оккупации — стоит. */
export function runFounding(sim: Simulation) {
  for (const [pid, f] of [...sim.founding]) {
    if (sim.owners.get(pid) !== f.country) { sim.founding.delete(pid); continue; }
    if (sim.controllers.has(pid)) continue;
    if (--f.left > 0) continue;
    sim.founding.delete(pid);
    sim.cities.add(pid);
    sim.cityLevel.set(pid, 1);
    sim.cityGrowth.set(pid, 0);
    sim.markRegionsDirty();
    sim.events.push({ kind: 'cityFounded', country: f.country, province: pid });
    sim.recomputeIncome();
  }
}

// ---------------- разграбление ----------------
/** Почему нельзя разграбить (null — можно). Грабить можно занятый нами вражеский город. */
export function sackBlock(sim: Simulation, country: string, pid: number): string | null {
  if (!sim.isCity(pid)) return 'грабить можно только города';
  const own = sim.owners.get(pid);
  if (!own || own === country) return 'это наш город';
  if (sim.controller(pid) !== country) return 'сначала займите город';
  if (!sim.armiesAt(pid).some((a) => a.owner === country && !a.inBattle)) return 'в городе должна стоять наша армия';
  const last = sim.sacked.get(pid);
  if (last !== undefined && sim.tick - last < CITY.sackCooldownYears * sim.ticksPerYear) return 'город недавно разграблен — грабить нечего';
  return null;
}

/** Сколько золота даст разграбление */
export function plunder(sim: Simulation, pid: number): number {
  const own = sim.owners.get(pid);
  const era = own ? sim.countries.get(own)?.era ?? 1 : 1;
  return plunderGold(sim.prov(pid).pop ?? 0, levelOf(sim, pid), ECONOMY.goldPerPop, ECONOMY.eraYield[era] ?? 1);
}

/** Разграбить: много золота сразу, город теряет уровень, хозяин и соседи злятся */
export function sack(sim: Simulation, country: string, pid: number): boolean {
  const block = sackBlock(sim, country, pid);
  if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
  const own = sim.owners.get(pid)!;
  const gold = plunder(sim, pid);
  const c = sim.countries.get(country)!;
  c.gold += gold;
  const lvl = sim.cityLevel.get(pid) ?? 1;
  sim.cityLevel.set(pid, Math.max(1, lvl - 1));
  sim.cityGrowth.set(pid, 0);
  sim.sacked.set(pid, sim.tick);
  // постройки страдают: последняя постройка разрушена
  const b = sim.buildings.get(pid);
  if (b?.length) b.pop();
  diplo.addRel(sim, country, own, CITY.sackRelOwner);
  diplo.addThreat(sim, country, CITY.sackThreat);
  sim.events.push({ kind: 'citySacked', by: country, from: own, province: pid, gold });
  sim.recomputeIncome();
  return true;
}

// ---------------- ИИ ----------------
/** ИИ: основать город в самой населённой подходящей провинции; иногда грабить занятые города */
export function aiCities(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  // строит и в войну, если враг не занял ни одной нашей провинции
  const losing = [...sim.controllers].some(([p]) => sim.owners.get(p) === cid);
  if (sim.hasTech(cid, CITY.foundTech) && !losing) {
    const cost = foundCost(sim, cid);
    const busy = [...sim.founding.values()].some((f) => f.country === cid);
    if (!busy && c.gold > cost.gold * 2 && c.production > cost.production * 2 && c.manpower > cost.manpower * 3) {
      let best = 0, bestPop = 40; // в совсем пустых землях города не ставим
      for (const [pid, o] of sim.owners) {
        if (o !== cid) continue;
        const pop = sim.prov(pid).pop ?? 0;
        if (pop > bestPop && !foundBlock(sim, cid, pid)) { bestPop = pop; best = pid; }
      }
      if (best) foundCity(sim, cid, best);
    }
  }
  // грабёж: занятые нами вражеские города (жестокие и тираны грабят чаще)
  const cruel = c.ruler && (c.ruler.archetype === 'tyrant' || c.ruler.traits.includes('cruel') || c.ruler.traits.includes('greedy'));
  for (const [pid, ctl] of sim.controllers) {
    if (ctl !== cid || !sim.isCity(pid)) continue;
    if (!sackBlock(sim, cid, pid) && sim.rng.chance(cruel ? 0.6 : 0.25)) sack(sim, cid, pid);
  }
  sim.events = sim.events.filter((e) => !(e.kind === 'cannotRecruit' && e.owner === cid));
}
