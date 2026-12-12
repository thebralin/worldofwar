// Снабжение армий (решение 2026-11-24, плейтест 4). Числа — data/supply.ts.
// Раз в SUPPLY.every тиков: каждая провинция кормит ограниченное число солдат «своей стороны» (мы + союзники,
// вассалы, сюзерен). Армии сверх лимита теряют людей и мораль. Лимит ниже на чужой земле и падает с удалением
// от своих земель. Работает над Simulation (как diplomacy.ts).
import { UNIT_CLASSES, type Army } from '../data/types';
import { invulnerable } from './difficulty';
import { SUPPLY, depthMul, supplyBase } from '../data/supply';
import { totalMen } from './battle';
import * as cities from './cities';
import * as diplo from './diplomacy';
import type { Simulation } from './Simulation';

/** Мы и те, чья земля для нас «своя» по снабжению */
export function sideOf(sim: Simulation, c: string): Set<string> {
  const out = new Set([c, ...diplo.alliesOf(sim, c), ...diplo.vassalsOf(sim, c)]);
  const ov = diplo.overlordOf(sim, c); if (ov) out.add(ov);
  return out;
}

/**
 * Удалённость провинций от своих земель (шагов по суше и проливам): 0 — своя/союзная земля, не занятая врагом.
 * Обход в ширину от всех таких провинций сразу; дальше 12 шагов не считаем (там уже минимум).
 */
export function depthMap(sim: Simulation, country: string): Map<number, number> {
  const side = sideOf(sim, country);
  const depth = new Map<number, number>();
  let frontier: number[] = [];
  for (const [p, o] of sim.owners) {
    if (!side.has(o)) continue;
    const ctl = sim.controller(p);
    if (ctl && !side.has(ctl)) continue; // занята врагом — не опора
    depth.set(p, 0); frontier.push(p);
  }
  frontier.sort((a, b) => a - b);
  for (let d = 1; d <= 12 && frontier.length; d++) {
    const next: number[] = [];
    for (const p of frontier) {
      const pr = sim.prov(p);
      for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) {
        if (n > sim.map.landCount || depth.has(n)) continue;
        depth.set(n, d); next.push(n);
      }
    }
    frontier = next;
  }
  return depth;
}

/** Лимит снабжения провинции для страны (сколько солдат её стороны она прокормит) */
export function supplyLimit(sim: Simulation, country: string, pid: number, depth?: Map<number, number>): number {
  const p = sim.prov(pid);
  if (!p || p.sea) return 0;
  const era = sim.countries.get(country)?.era ?? 1;
  const d = (depth ?? depthMap(sim, country)).get(pid) ?? 13;
  return Math.round(supplyBase(p.pop ?? 0, cities.levelOf(sim, pid), era, p.terrain) * depthMul(d));
}

/** Раз в SUPPLY.every тиков: лимиты, потери и мораль от перегруза */
export function supplyStep(sim: Simulation) {
  // армии по провинциям
  const byProv = new Map<number, Army[]>();
  for (const a of sim.armies.values()) { const l = byProv.get(a.province) ?? []; l.push(a); byProv.set(a.province, l); }
  const depths = new Map<string, Map<number, number>>();
  const sides = new Map<string, Set<string>>();
  const side = (c: string) => { let s = sides.get(c); if (!s) { s = sideOf(sim, c); sides.set(c, s); } return s; };
  let changed = false;
  const dead: Army[] = [];
  for (const a of [...sim.armies.values()].sort((x, y) => x.id - y.id)) {
    let dm = depths.get(a.owner);
    if (!dm) { dm = depthMap(sim, a.owner); depths.set(a.owner, dm); }
    const limit = supplyLimit(sim, a.owner, a.province, dm);
    a.supply = limit;
    if (a.inBattle || limit <= 0 || invulnerable(sim, a.owner)) continue; // песочница: армии людей не тают
    // нагрузка: все армии нашей стороны в этой провинции
    const s = side(a.owner);
    const load = (byProv.get(a.province) ?? []).reduce((t, o) => t + (s.has(o.owner) ? totalMen(o) : 0), 0);
    const over = load / limit - 1;
    if (over <= 0) continue;
    const home = (dm.get(a.province) ?? 13) <= 0; // своя или союзная земля
    const frac = Math.min(home ? SUPPLY.ownMaxLoss : SUPPLY.maxLoss, over * SUPPLY.lossPerOver);
    for (const k of UNIT_CLASSES) a.men[k] = Math.max(0, a.men[k] * (1 - frac));
    if (over >= 1 && !home) a.morale = Math.max(0.05, a.morale - SUPPLY.moraleLoss);
    changed = true;
    if (totalMen(a) < 100) dead.push(a);
  }
  for (const a of dead) sim.destroyArmy(a);
  if (changed) sim.recomputeIncome();
}
