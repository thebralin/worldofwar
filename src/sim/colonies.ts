// Колонизация (решения 2026-11-19 и 2026-11-20).
// 1) Освоение: ничейная провинция рядом со своими землями (или рядом с тем, что уже стоит в очереди) осваивается
//    БЕЗ ВОЙСК — страна ставит провинции в очередь, одновременно осваивается settleSlots() штук, цена списывается
//    по тикам. Рядом со своей обычной землёй — становится своей землёй; рядом только с колониями — колонией.
// 2) Колония на дальних землях (не граничит с нашими) — по-прежнему армией, с технологией «Колонизация».
// 3) Колония становится своей землёй: при связи с метрополией по суше — через integrateLinked лет,
//    без связи — через integrateFar лет и только с технологией integrateTech.
// 4) Автопоселения: освоенная провинция далеко от наших городов со временем бесплатно становится Поселением.
// 5) Колониальная пехота: найм в колонии без города, отряд 600 чел. (сила ×0,6), дешевле.
import { COLONIZE, colonizeCost, settleSlots } from '../data/colonies';
import { CITY } from '../data/cities';
import { GENERATIONS } from '../data/units';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';

/** expand — освоение рядом со своей землёй; colony — освоение рядом с колонией; far — дальняя колония армией */
export type ColonizeKind = 'expand' | 'colony' | 'far';

/** Соседи по суше и проливам */
const links = (sim: Simulation, pid: number) => { const p = sim.prov(pid); return p.straits ? p.neighbors.concat(p.straits) : p.neighbors; };

/** Как страна может освоить ничейную провинцию (null — никак) */
export function colonizeKind(sim: Simulation, country: string, pid: number): ColonizeKind | null {
  let nearColony = false;
  for (const n of links(sim, pid)) {
    if (sim.owners.get(n) !== country) continue;
    if (!sim.colonies.has(n)) return 'expand';
    nearColony = true;
  }
  if (nearColony) return 'colony';
  return sim.hasTech(country, COLONIZE.colonyTech) ? 'far' : null;
}

const isFree = (sim: Simulation, pid: number) => pid > 0 && pid <= sim.map.landCount && !sim.owners.has(pid);

// ---------------- дальняя колония армией ----------------
/** Почему армия не закладывает колонию (null — идёт) */
export function colonizeBlock(sim: Simulation, country: string, pid: number): string | null {
  const kind = colonizeKind(sim, country, pid);
  if (!kind) return 'далеко от наших земель — нужна технология «Колонизация»';
  if (kind !== 'far') return 'рядом с нашими землями — осваивается без войск: «Осваивать» в панели провинции';
  const c = sim.countries.get(country)!;
  const cost = colonizeCost(c.provinces, true);
  if (c.gold < cost.gold) return `нужно ${cost.gold} золота`;
  if (c.manpower < cost.manpower) return `нужно ${cost.manpower} людских ресурсов`;
  return null;
}

/** Длительность закладки дальней колонии в тиках (без местности) */
export const colonizeTicks = () => COLONIZE.ticks * COLONIZE.colonyTicksMul;

/** Армия заложила дальнюю колонию: платим и забираем землю */
export function finishColonize(sim: Simulation, country: string, pid: number) {
  const c = sim.countries.get(country)!;
  const cost = colonizeCost(c.provinces, true);
  c.gold -= cost.gold; c.manpower -= cost.manpower;
  sim.setOwner(pid, country);
  sim.colonies.add(pid);
  sim.colonyYears.set(pid, 0);
  diplo.addThreat(sim, country, COLONIZE.colonyThreat);
  sim.events.push({ kind: 'colonized', province: pid, by: country, colony: true });
}

// ---------------- освоение без войск (очередь) ----------------
/** Может ли провинция стоять в очереди страны: ничейная суша рядом с нашей землёй или с провинцией из очереди */
function queueable(sim: Simulation, country: string, pid: number, queued: Set<number>): boolean {
  if (!isFree(sim, pid)) return false;
  return links(sim, pid).some((n) => sim.owners.get(n) === country || queued.has(n));
}

/** Почему нельзя поставить в очередь (null — можно) */
export function settleBlock(sim: Simulation, country: string, pid: number): string | null {
  if (!isFree(sim, pid)) return 'осваивать можно только ничейную сушу';
  const q = sim.settleQueue.get(country) ?? [];
  if (q.includes(pid)) return 'уже в очереди освоения';
  if (q.length >= COLONIZE.maxQueue) return `в очереди уже ${COLONIZE.maxQueue} провинций`;
  if (!queueable(sim, country, pid, new Set(q))) return 'далеко от наших земель: осваивать можно соседние ничейные земли, дальние — колонией (армией, с технологией «Колонизация»)';
  return null;
}

/** Поставить провинции в очередь освоения (в порядке «ближе к нашим — раньше») */
export function queueSettle(sim: Simulation, country: string, pids: number[]) {
  const q = sim.settleQueue.get(country) ?? [];
  let added = true;
  const rest = [...new Set(pids)].filter((p) => !q.includes(p));
  // несколько проходов: провинция за другой выбранной становится доступной, когда та уже в очереди
  while (added && rest.length) {
    added = false;
    for (let i = 0; i < rest.length; i++) {
      if (settleBlock(sim, country, rest[i])) continue;
      q.push(rest[i]); rest.splice(i, 1); i--; added = true;
    }
  }
  if (q.length) sim.settleQueue.set(country, q);
}

/** Убрать провинции из очереди (прогресс теряется, потраченное не возвращается) */
export function unqueueSettle(sim: Simulation, country: string, pids: number[]) {
  const q = sim.settleQueue.get(country);
  if (!q) return;
  const left = q.filter((p) => !pids.includes(p));
  for (const p of pids) sim.settleProgress.delete(p);
  if (left.length) sim.settleQueue.set(country, left); else sim.settleQueue.delete(country);
}

/** Каждый тик: идёт освоение из очередей */
export function settleStep(sim: Simulation) {
  for (const [cid, q] of [...sim.settleQueue]) {
    const c = sim.countries.get(cid);
    if (!c?.alive) { sim.settleQueue.delete(cid); continue; }
    // занятые кем-то провинции выбывают; недостижимые (соседняя ещё не освоена) — ждут
    for (let i = q.length - 1; i >= 0; i--) if (!isFree(sim, q[i])) { sim.settleProgress.delete(q[i]); q.splice(i, 1); }
    if (!q.length) { sim.settleQueue.delete(cid); continue; }
    const slots = settleSlots(c.techs);
    let active = 0;
    sim.settleNote.delete(cid);
    for (const pid of [...q]) {
      if (active >= slots) break;
      const kind = colonizeKind(sim, cid, pid);
      if (kind !== 'expand' && kind !== 'colony') continue; // ждёт, пока освоят соседнюю
      // в провинции вражеская армия — освоение стоит
      if (sim.armiesAt(pid).some((a) => sim.atWar(a.owner, cid))) { active++; continue; }
      active++;
      const cost = colonizeCost(c.provinces, false);
      const g = cost.gold / COLONIZE.ticks, m = cost.manpower / COLONIZE.ticks;
      if (c.gold < g || c.manpower < m) { sim.settleNote.set(cid, c.gold < g ? 'не хватает золота' : 'не хватает людских ресурсов'); continue; }
      c.gold -= g; c.manpower -= m;
      const done = (sim.settleProgress.get(pid) ?? 0) + 1;
      if (done < COLONIZE.ticks) { sim.settleProgress.set(pid, done); continue; }
      sim.settleProgress.delete(pid);
      q.splice(q.indexOf(pid), 1);
      finishSettle(sim, cid, pid, kind);
    }
    if (!q.length) sim.settleQueue.delete(cid);
  }
}

function finishSettle(sim: Simulation, country: string, pid: number, kind: 'expand' | 'colony') {
  sim.setOwner(pid, country);
  if (kind === 'colony') { sim.colonies.add(pid); sim.colonyYears.set(pid, 0); }
  diplo.addThreat(sim, country, kind === 'colony' ? COLONIZE.colonyThreat : diplo.DIPLO.threatColonize);
  sim.events.push({ kind: 'colonized', province: pid, by: country, colony: kind === 'colony' });
  if (kind === 'expand') autoSettlement(sim, country, pid);
  sim.recomputeIncome();
}

// ---------------- автопоселения ----------------
/** Освоенная земля далеко от наших городов — со временем там бесплатно появляется Поселение */
export function autoSettlement(sim: Simulation, country: string, pid: number) {
  if (sim.isCity(pid) || sim.founding.has(pid) || sim.colonies.has(pid)) return;
  const seen = new Set([pid]); let frontier = [pid];
  for (let d = 0; d < COLONIZE.settleDist; d++) {
    const next: number[] = [];
    for (const p of frontier) {
      const city = sim.isCity(p) || sim.founding.has(p);
      // свой город ближе settleDist — поселение не нужно; чужой город вплотную — нельзя (как при основании)
      if (city && (sim.owners.get(p) === country || sim.founding.get(p)?.country === country)) return;
      if (city && d < CITY.foundMinDist) return;
      for (const n of sim.prov(p).neighbors) if (n <= sim.map.landCount && !seen.has(n)) { seen.add(n); next.push(n); }
    }
    frontier = next;
  }
  sim.founding.set(pid, { province: pid, country, left: COLONIZE.settleTicks, total: COLONIZE.settleTicks, auto: true });
}

// ---------------- колония → своя земля ----------------
/** Раз в игровой год: колонии стареют и становятся своей землёй */
export function coloniesYearly(sim: Simulation) {
  if (!sim.colonies.size) return;
  // какие колонии связаны с метрополией по суше: обход от обычной своей земли через свои провинции
  const linked = new Set<number>();
  const byOwner = new Map<string, number[]>();
  for (const p of sim.colonies) { const o = sim.owners.get(p); if (o) { const l = byOwner.get(o) ?? []; l.push(p); byOwner.set(o, l); } }
  for (const [cid] of byOwner) {
    let frontier: number[] = [];
    const seen = new Set<number>();
    for (const [p, o] of sim.owners) if (o === cid && !sim.colonies.has(p)) { seen.add(p); frontier.push(p); }
    while (frontier.length) {
      const next: number[] = [];
      for (const p of frontier) for (const n of sim.prov(p).neighbors) {
        if (seen.has(n) || sim.owners.get(n) !== cid) continue;
        seen.add(n); next.push(n);
        if (sim.colonies.has(n)) linked.add(n);
      }
      frontier = next;
    }
  }
  let changed = false;
  for (const p of [...sim.colonies].sort((a, b) => a - b)) {
    const own = sim.owners.get(p);
    if (!own) { sim.colonies.delete(p); sim.colonyYears.delete(p); continue; }
    const y = (sim.colonyYears.get(p) ?? 0) + 1;
    sim.colonyYears.set(p, y);
    const ok = linked.has(p) ? y >= COLONIZE.integrateLinked : y >= COLONIZE.integrateFar && sim.hasTech(own, COLONIZE.integrateTech);
    if (!ok) continue;
    sim.colonies.delete(p); sim.colonyYears.delete(p);
    sim.events.push({ kind: 'colonyIntegrated', country: own, province: p });
    autoSettlement(sim, own, p);
    changed = true;
  }
  if (changed) { sim.markRegionsDirty(); sim.recomputeIncome(); }
}

/** Сколько лет колонии осталось до превращения в свою землю (для интерфейса считается там же по снимку) */
export function colonyYearsLeft(years: number, linked: boolean): number {
  return Math.max(0, (linked ? COLONIZE.integrateLinked : COLONIZE.integrateFar) - years);
}

// ---------------- колониальная пехота ----------------
/** Почему нельзя нанять колониальную пехоту (null — можно) */
export function colonialBlock(sim: Simulation, country: string, pid: number): string | null {
  if (sim.owners.get(pid) !== country || !sim.colonies.has(pid)) return 'колониальная пехота нанимается только в наших колониях';
  if (sim.controllers.has(pid)) return 'колония занята врагом';
  if (sim.armiesAt(pid).some((a) => sim.atWar(a.owner, country))) return 'в колонии вражеская армия';
  return null;
}

/** Цена одного отряда колониальной пехоты */
export function colonialCost(sim: Simulation, country: string) {
  const base = sim.unitCost(country, 'inf');
  return { gold: Math.round(base.gold * COLONIZE.colonialCost), production: Math.round(base.production * COLONIZE.colonialCost), manpower: COLONIZE.colonialMen };
}

export function recruitColonial(sim: Simulation, country: string, pid: number, count = 1): boolean {
  const c = sim.countries.get(country);
  if (!c) return false;
  const block = colonialBlock(sim, country, pid);
  if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
  let ok = false;
  for (let i = 0; i < Math.max(1, Math.min(20, count)); i++) {
    const cost = colonialCost(sim, country);
    const lack = c.gold < cost.gold ? 'золота' : c.production < cost.production ? 'производства' : c.manpower < cost.manpower ? 'людских ресурсов' : null;
    if (lack) { sim.events.push({ kind: 'notEnough', owner: country, what: lack }); break; }
    c.gold -= cost.gold; c.production -= cost.production; c.manpower -= cost.manpower;
    const gen = Math.max(1, sim.recruitGen(country, 'inf'));
    // колониальные отряды обучаются вдвое быстрее обычной пехоты: ополчение на месте
    const ticks = Math.max(3, Math.round(GENERATIONS.inf[gen - 1].trainTicks / 2 / (1 + sim.mods(country).trainSpeed)));
    sim.training.push({ id: sim.nextTrainingId++, country, province: pid, unit: 'inf', left: ticks, total: ticks, gen, exp: 0, colonial: true });
    sim.events.push({ kind: 'trainingStarted', owner: country, province: pid, unit: 'inf', ticks });
    ok = true;
  }
  return ok;
}

// ---------------- ИИ ----------------
/** ИИ осваивает соседние ничейные земли через очередь (по населению, если есть лишние деньги) */
export function aiSettle(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  const q = sim.settleQueue.get(cid) ?? [];
  const slots = settleSlots(c.techs);
  if (q.length >= slots) return;
  const cost = colonizeCost(c.provinces, false);
  if (c.gold < cost.gold * 3 || c.manpower < cost.manpower * 4 || sim.enemiesOf(cid).length) return;
  let best = 0, bestScore = -1;
  const queued = new Set(q);
  for (const [p, o] of sim.owners) {
    if (o !== cid) continue;
    for (const n of links(sim, p)) {
      if (queued.has(n) || !isFree(sim, n)) continue;
      const score = (sim.prov(n).pop ?? 0) + (sim.prov(n).resource ? 30 : 0);
      if (score > bestScore || (score === bestScore && n < best)) { bestScore = score; best = n; }
    }
  }
  if (best) queueSettle(sim, cid, [best]);
}
