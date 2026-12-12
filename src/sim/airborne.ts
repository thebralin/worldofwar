// Воздушный десант (просьба владельца 2026-12-12: «десантные войска»).
// Армия только из десанта (ветка para), стоящая в своём городе с аэродромом, выбрасывается в любую провинцию суши
// в радиусе авиации страны (радиус лучшего поколения самолётов). Прилетает сразу, теряет немного людей и мораль;
// вражеское превосходство в небе над целью — потери больше. После выброски — перерыв (AIRBORNE.cooldownYears).
// Работает над Simulation (как naval.ts), детерминированно: случайность — только sim.rng.
import type { Army } from '../data/types';
import type { Simulation } from './Simulation';
import { AIR_GENS } from '../data/air';
import { UNIT_CLASSES } from '../data/types';
import { sumMen } from '../data/units';
import { dist, hasAirfield, inRange } from './air';
import { totalMen } from './battle';

export const AIRBORNE = {
  /** потери при выброске (доля людей) и мораль после неё */
  loss: 0.03,
  morale: 0.75,
  /** над целью вражеские истребители (миссия «превосходство») — потери больше */
  contestedLoss: 0.2,
  /** перерыв между выбросками, лет */
  cooldownYears: 1,
  /** доля десанта в армии, чтобы она могла выброситься (остальные — тоже прыгают, но армия должна быть «десантной») */
  share: 0.999,
};

/** Радиус выброски — радиус лучшего поколения авиации страны (без авиации — 0) */
export function dropRadius(sim: Simulation, country: string): number {
  const g = sim.countries.get(country)?.airGen ?? 0;
  return g > 0 ? AIR_GENS[Math.min(g, AIR_GENS.length) - 1].radius : 0;
}

/** Армия «десантная»: все люди — в ветке para */
export function isAirborne(a: Army): boolean {
  const men = totalMen(a);
  return men > 0 && a.men.para / men >= AIRBORNE.share;
}

/** Почему армия не может выброситься сейчас (без цели); null — может */
export function dropReady(sim: Simulation, country: string, a: Army | undefined): string | null {
  if (!a || a.owner !== country) return 'это не наша армия';
  if (!isAirborne(a)) return a.men.para > 0 ? 'в армии есть не только десант — отделите остальных' : 'выбрасываться может только десант';
  if (a.inBattle) return 'армия в бою';
  if (a.path.length) return 'армия на марше';
  if (!hasAirfield(sim, country, a.province)) return 'нужен свой город с аэродромом';
  if (!dropRadius(sim, country)) return 'нет авиации';
  if ((a.dropUntil ?? 0) > sim.tick) return 'самолёты ещё не готовы к новой выброске';
  return null;
}

/** Почему нельзя выбросить армию в эту провинцию; null — можно */
export function dropBlock(sim: Simulation, country: string, armyId: number, target: number): string | null {
  const a = sim.armies.get(armyId);
  const r = dropReady(sim, country, a);
  if (r) return r;
  const p = sim.prov(target);
  if (!p || p.sea || target > sim.map.landCount) return 'десант высаживается только на сушу';
  if (target === a!.province) return 'армия уже здесь';
  if (dist(sim, a!.province, target) > dropRadius(sim, country)) return 'слишком далеко — вне радиуса авиации';
  if (!sim.canEnter(country, target)) return 'туда нельзя — нет войны с хозяином земли';
  return null;
}

/** Выбросить десант: армия сразу в целевой провинции (дальше бой/осада — как обычно) */
export function airDrop(sim: Simulation, country: string, armyId: number, target: number): boolean {
  if (dropBlock(sim, country, armyId, target)) return false;
  const a = sim.armies.get(armyId)!;
  const from = a.province;
  // вражеские истребители над целью — потери больше
  const contested = [...sim.airWings.values()].some((w) => w.mission === 'superiority' && w.transit <= 0 && sim.atWar(w.owner, country) && inRange(sim, w, target));
  const loss = (contested ? AIRBORNE.contestedLoss : AIRBORNE.loss) * sim.rng.range(0.7, 1.3);
  const before = totalMen(a);
  for (const k of UNIT_CLASSES) a.men[k] = Math.max(0, a.men[k] * (1 - loss));
  a.morale = Math.min(a.morale, AIRBORNE.morale);
  a.province = target; a.path = []; a.progress = 0;
  a.crossed = false; delete a.river;
  a.dropUntil = sim.tick + AIRBORNE.cooldownYears * sim.ticksPerYear;
  sim.events.push({ kind: 'airDrop', owner: country, from, to: target, men: Math.round(sumMen(a.men)), lost: Math.round(before - totalMen(a)), contested });
  return true;
}

/**
 * ИИ (раз в квартал, только воюющие): десантная армия на аэродроме выбрасывается на вражеский город без армий
 * в радиусе — ближайший к своим (чтобы до него дошли основные силы).
 */
export function aiAirborne(sim: Simulation, country: string) {
  const enemies = sim.enemiesOf(country);
  if (!enemies.length) return;
  for (const a of sim.armies.values()) {
    if (a.owner !== country || dropReady(sim, country, a)) continue;
    const R = dropRadius(sim, country);
    let best = 0, bd = Infinity;
    for (const pid of sim.cities) {
      const ctl = sim.controller(pid);
      if (!ctl || !enemies.includes(ctl)) continue;
      const d = dist(sim, a.province, pid);
      if (d > R || d >= bd) continue;
      // пустой город и рядом нет сильного врага
      if (sim.armiesAt(pid).length) continue;
      if (sim.prov(pid).neighbors.some((n) => sim.armiesAt(n).some((x) => sim.atWar(x.owner, country) && totalMen(x) > totalMen(a)))) continue;
      best = pid; bd = d;
    }
    if (best) airDrop(sim, country, a.id, best);
  }
}
