// Ассимиляция и бунты (решение 2026-11-24, плейтест 4). Числа — data/unrest.ts. Работает над Simulation.
// 1) Провинция, перешедшая от другой страны (мир, конференция, аннексия), получает ассимиляцию 0 → 1 за ~20 лет
//    (быстрее при высокой легитимности, медленнее в войну и при усталости). Пока < 1: доход урезан, люди ×прогресс,
//    найм — только с половины.
// 2) Бунт: шанс растёт от неассимилированности, усталости, низкой легитимности, войны; гарнизон снижает.
//    Появляется армия мятежников (владелец REBELS — воюет со всеми), она занимает провинцию осадой и может
//    перекинуться на соседние неассимилированные. Удержала провинцию UNREST.breakawayTicks — провинция отпадает:
//    к прежнему хозяину, если он жив, иначе становится ничейной.
import { UNIT_CLASSES, type Army } from '../data/types';
import { REBELS, UNREST, assimIncome } from '../data/unrest';
import type { Simulation } from './Simulation';
import { FRONT, sumMen } from '../data/units';

/** Владелец провинции сменился: начать ассимиляцию (или снять — земля вернулась прежнему хозяину) */
export function onOwnerChange(sim: Simulation, pid: number, prev: string | null, next: string | null) {
  if (prev === next) return;
  const old = sim.assim.get(pid);
  sim.assim.delete(pid);
  sim.rebelHeld.delete(pid);
  if (!next || !prev) return; // освоение ничейной земли — своя сразу
  const from = old?.from ?? prev;
  if (from === next) return; // вернули своё
  sim.assim.set(pid, { country: next, value: 0, from });
}

/** Множители дохода провинции */
export function assimMul(sim: Simulation, pid: number) {
  const e = sim.assim.get(pid);
  return e ? assimIncome(e.value) : { income: 1, manpower: 1 };
}

/** Найм в неассимилированной провинции (null — можно) */
export function recruitAssimBlock(sim: Simulation, pid: number): string | null {
  const e = sim.assim.get(pid);
  if (!e || e.value >= UNREST.recruitAt) return null;
  return `провинция ещё не ассимилирована (${Math.round(e.value * 100)}%, найм — с ${Math.round(UNREST.recruitAt * 100)}%)`;
}

/** Скорость ассимиляции в год для страны */
export function assimRate(sim: Simulation, country: string): number {
  const c = sim.countries.get(country);
  if (!c) return 0;
  let r = (1 / UNREST.assimYears) * (0.5 + c.legitimacy / 100);
  if (sim.enemiesOf(country).length) r *= 0.5;
  if (c.exhaustion > 40) r *= 0.7;
  return r;
}

/** Шанс бунта в год в провинции (для подсказки и симуляции) */
export function revoltChance(sim: Simulation, pid: number): number {
  const e = sim.assim.get(pid);
  if (!e || e.value >= UNREST.calmAt) return 0; // ассимилирована наполовину — уже не бунтует (плейтест 5)
  const c = sim.countries.get(e.country);
  if (!c) return 0;
  let p = UNREST.revoltPerYear * (1 - e.value / UNREST.calmAt);
  p *= 1 + c.exhaustion / 100;
  if (c.legitimacy < 30) p *= 1.6; else if (c.legitimacy < 50) p *= 1.2;
  if (sim.enemiesOf(e.country).length) p *= 1.25;
  // прежний хозяин жив и рядом — люди ждут возвращения
  if (e.from && sim.countries.get(e.from)?.alive && sim.prov(pid).neighbors.some((n) => sim.owners.get(n) === e.from)) p *= 1.2;
  if (sim.armiesAt(pid).some((a) => a.owner === e.country)) p *= UNREST.garrisonMul;
  return Math.min(UNREST.maxPerYear, p);
}

function spawnRebels(sim: Simulation, pid: number, country: string): Army {
  const c = sim.countries.get(country);
  const era = c?.era ?? 1;
  const men = Math.round(((UNREST.menBase + (sim.prov(pid).pop ?? 0) * UNREST.menPerPop) * (1 + UNREST.menPerEra * (era - 1))) / 100) * 100;
  const a = sim.createArmy(REBELS, pid, { inf: Math.round(men * 0.8), cav: Math.round(men * 0.2) });
  // вооружены как страна, против которой восстали (но не лучше её поколения)
  for (const k of UNIT_CLASSES) a.gen[k] = Math.max(1, Math.min(c?.gens[k] ?? 1, sim.recruitGen(country, k) || 1));
  a.name = 'Мятежники';
  a.morale = 0.8;
  return a;
}

/** Раз в UNREST.every тиков: ассимиляция, бунты, распространение и отпадение */
export function unrestStep(sim: Simulation) {
  const k = UNREST.every / sim.ticksPerYear;
  const rates = new Map<string, number>();
  // плейтест 5 («бунты слишком часто и по мелочи»): у страны не больше одного очага сразу —
  // пока на её земле есть мятежники (или бунт только что вспыхнул), новых не будет
  const restless = new Set<string>();
  for (const a of sim.armies.values()) if (a.owner === REBELS) { const o = sim.owners.get(a.province); if (o) restless.add(o); }
  for (const [pid, e] of [...sim.assim].sort((x, y) => x[0] - y[0])) {
    if (sim.owners.get(pid) !== e.country) { sim.assim.delete(pid); continue; }
    if (sim.controllers.has(pid)) continue; // занята (врагом или мятежниками) — не ассимилируется и не бунтует
    let r = rates.get(e.country);
    if (r === undefined) { r = assimRate(sim, e.country); rates.set(e.country, r); }
    e.value = Math.min(1, e.value + r * k);
    if (e.value >= 1) { sim.assim.delete(pid); sim.events.push({ kind: 'assimilated', country: e.country, province: pid }); continue; }
    if (restless.has(e.country)) continue;
    if (sim.rng.next() < revoltChance(sim, pid) * k) {
      restless.add(e.country);
      const a = spawnRebels(sim, pid, e.country);
      sim.events.push({ kind: 'revolt', country: e.country, province: pid, men: sumMen(a.men, FRONT) });
    }
  }
  // страховка (плейтест 5): провинцию держит страна, которая не воюет с хозяином (так бывало после подавления
  // чужих мятежников) — контроль возвращается хозяину. Чинит и старые сохранения.
  for (const [pid, ctl] of [...sim.controllers].sort((x, y) => x[0] - y[0])) {
    const own = sim.owners.get(pid);
    if (ctl === REBELS || !own || ctl === own || sim.atWar(ctl, own)) continue;
    sim.setController(pid, null);
    sim.sieges.delete(pid);
  }
  // мятежники: удержание провинций, отпадение, распространение
  for (const [pid, ctl] of sim.controllers) if (ctl === REBELS && !sim.rebelHeld.has(pid)) sim.rebelHeld.set(pid, sim.tick);
  for (const [pid, since] of [...sim.rebelHeld].sort((x, y) => x[0] - y[0])) {
    if (sim.controllers.get(pid) !== REBELS) { sim.rebelHeld.delete(pid); continue; }
    // коренная земля мятежникам не отходит: ушли оттуда — провинция снова под контролем хозяина
    if (!sim.assim.has(pid)) {
      if (!sim.armiesAt(pid).some((a) => a.owner === REBELS)) { sim.setController(pid, null); sim.rebelHeld.delete(pid); sim.recomputeIncome(); }
      continue;
    }
    if (sim.tick - since < UNREST.breakawayTicks) continue;
    const owner = sim.owners.get(pid) ?? null;
    const from = sim.assim.get(pid)?.from ?? null;
    const to = from && sim.countries.get(from)?.alive ? from : null;
    sim.rebelHeld.delete(pid);
    for (const a of sim.armiesAt(pid)) if (a.owner === REBELS) sim.armies.delete(a.id);
    if (owner) {
      sim.setOwner(pid, to);
      // армии бывшего хозяина на отпавшей земле отходят к своим
      for (const a of sim.armiesAt(pid)) if (!sim.canEnter(a.owner, pid)) sim.withdraw(a);
      sim.events.push({ kind: 'breakaway', country: owner, province: pid, to });
    }
    sim.markRegionsDirty();
    sim.recomputeIncome();
  }
  // мятежники на земле без хозяина (уже отпала) расходуются; в своей удержанной провинции — иногда идут к соседней неассимилированной
  for (const a of [...sim.armies.values()].sort((x, y) => x.id - y.id)) {
    if (a.owner !== REBELS || a.inBattle || a.path.length) continue;
    const owner = sim.owners.get(a.province);
    if (!owner) { sim.armies.delete(a.id); continue; }
    if (sim.controllers.get(a.province) !== REBELS || sim.sieges.get(a.province)?.country === REBELS) continue;
    if (sumMen(a.men, FRONT) < 2000 || !sim.rng.chance(UNREST.spreadChance)) continue;
    const next = sim.prov(a.province).neighbors
      .filter((n) => sim.owners.get(n) === owner && sim.assim.has(n) && sim.controllers.get(n) !== REBELS && !sim.armiesAt(n).length)
      .sort((x, y) => (sim.assim.get(x)!.value - sim.assim.get(y)!.value) || x - y)[0];
    if (next) sim.orderMove(REBELS, a.id, next, false, 30);
  }
}
