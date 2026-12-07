// Города без микроменеджмента (решение владельца 2026-11-20, тема 10):
// (а) очередь до QUEUE_MAX построек в городе — золото списывается при старте каждой, без денег очередь ждёт;
// (б) губернатор: уклон страны (Вручную / Доход / Наука / Армия / Сбалансированно) + переопределение в городе.
//     Когда очередь пуста, город сам выбирает постройку по уклону и тратит не больше SPEND доли казны;
// (в) «Построить во всех городах» — поставить постройку в очередь везде, где можно.
// Работает над состоянием Simulation (как diplomacy.ts), чтобы ядро не разрасталось. ИИ строит по-своему (ai.ts → develop).
import { BUILDING_BY_ID } from '../data/buildings';
import { TECHS } from '../data/tech';
import type { CityFocus } from '../data/types';
import type { Simulation } from './Simulation';

export const QUEUE_MAX = 5;
/** губернатор тратит на одну постройку не больше этой доли золота (и половины производства) */
export const SPEND = 0.3;

/** Порядок предпочтений губернатора: сначала улучшения (место не занимают), потом новые постройки */
export const FOCUS_ORDER: Record<Exclude<CityFocus, 'manual'>, string[]> = {
  income: ['exchange', 'port', 'factory', 'market', 'harbor', 'workshop'],
  science: ['institute', 'university', 'library', 'exchange', 'market', 'workshop'],
  army: ['academy', 'fortline', 'fortress', 'barracks', 'walls', 'factory', 'workshop'],
  balanced: ['exchange', 'factory', 'university', 'institute', 'port', 'academy', 'market', 'workshop', 'library', 'harbor', 'barracks', 'walls', 'fortress'],
};
export const FOCUS_RU: Record<CityFocus, string> = { manual: 'Вручную', income: 'Доход', science: 'Наука', army: 'Армия', balanced: 'Сбалансированно' };

/** Уклон города: свой или общий страны */
export function focusOf(sim: Simulation, country: string, pid: number): CityFocus {
  const own = sim.cityFocus.get(pid);
  return (own && own.country === country ? own.focus : undefined) ?? sim.govFocus.get(country) ?? 'manual';
}

/** Все постройки цепочки «ниже» (library ← university ← institute) */
function chainBelow(id: string): string[] {
  const out: string[] = [];
  for (let x = BUILDING_BY_ID.get(id)?.upgradeOf; x; x = BUILDING_BY_ID.get(x)?.upgradeOf) out.push(x);
  return out;
}

/**
 * Можно ли поставить постройку в очередь города (null — можно). Деньги и идущая стройка не мешают —
 * проверяются при старте. Учитываются уже стоящие в очереди: улучшение — после базовой, места — с запасом очереди.
 */
export function queueBlock(sim: Simulation, country: string, pid: number, id: string): string | null {
  const b = BUILDING_BY_ID.get(id);
  if (!b) return 'нет такой постройки';
  if (sim.owners.get(pid) !== country || sim.controllers.has(pid)) return 'это не наш город';
  if (!sim.isCity(pid)) return 'строить можно только в городах';
  const tech = TECHS.find((t) => t.building === id); // аэродром открывают две технологии — хватит любой
  if (tech && !TECHS.some((t) => t.building === id && sim.hasTech(country, t.id))) return `нужна технология «${tech.name}»`;
  if (b.coastal && !sim.prov(pid).coastal) return 'только в прибрежном городе';
  const have = sim.buildings.get(pid) ?? [];
  const cur = sim.construction.get(pid)?.building;
  const q = sim.buildQueue.get(pid)?.items ?? [];
  const planned = [...have, ...(cur ? [cur] : []), ...q];
  if (planned.includes(id) || planned.some((h) => chainBelow(h).includes(id))) return 'уже построено или в очереди';
  if (q.length >= QUEUE_MAX) return `в очереди уже ${QUEUE_MAX} построек`;
  if (b.upgradeOf) { if (!planned.includes(b.upgradeOf)) return `сначала нужна постройка «${BUILDING_BY_ID.get(b.upgradeOf)?.name}»`; }
  else {
    const used = planned.filter((x) => !BUILDING_BY_ID.get(x)?.upgradeOf).length;
    if (used >= sim.slots(pid)) return 'нет свободных мест';
  }
  return null;
}

/** Поставить в очередь (если стройки нет и хватает денег — начнётся сразу) */
export function queueBuild(sim: Simulation, country: string, pid: number, id: string): boolean {
  const block = queueBlock(sim, country, pid, id);
  if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
  const e = sim.buildQueue.get(pid);
  if (e && e.country === country) e.items.push(id); else sim.buildQueue.set(pid, { country, items: [id] });
  startNext(sim, pid);
  return true;
}

export function unqueueBuild(sim: Simulation, country: string, pid: number, index: number) {
  const e = sim.buildQueue.get(pid);
  if (!e || e.country !== country) return;
  const [gone] = e.items.splice(index, 1);
  // вместе с постройкой уходят её улучшения, стоящие дальше в очереди
  if (gone) e.items = e.items.filter((x) => !chainBelow(x).includes(gone));
  if (!e.items.length) sim.buildQueue.delete(pid);
}

/** «Построить во всех городах»: поставить в очередь везде, где можно; вернуть, во скольких городах */
export function buildAll(sim: Simulation, country: string, id: string): number {
  let n = 0;
  for (const pid of [...sim.cities].sort((a, b) => a - b)) {
    if (sim.owners.get(pid) !== country || queueBlock(sim, country, pid, id)) continue;
    const e = sim.buildQueue.get(pid);
    if (e && e.country === country) e.items.push(id); else sim.buildQueue.set(pid, { country, items: [id] });
    startNext(sim, pid);
    n++;
  }
  if (!n) sim.events.push({ kind: 'cannotRecruit', owner: country, reason: 'ни в одном городе это сейчас не построить' });
  return n;
}

export function setFocus(sim: Simulation, country: string, focus: CityFocus, pid?: number) {
  if (pid === undefined) { if (focus === 'manual') sim.govFocus.delete(country); else sim.govFocus.set(country, focus); return; }
  if (sim.owners.get(pid) !== country) return;
  // уклон, совпадающий с общим, — это «как у страны»: переопределение снимаем
  if (focus === (sim.govFocus.get(country) ?? 'manual')) sim.cityFocus.delete(pid); else sim.cityFocus.set(pid, { country, focus });
}
/** Вернуть городу общий уклон страны */
export function clearCityFocus(sim: Simulation, country: string, pid: number) { if (sim.owners.get(pid) === country) sim.cityFocus.delete(pid); }

/** Начать следующую постройку из очереди, если город свободен и хватает денег */
function startNext(sim: Simulation, pid: number): boolean {
  const e = sim.buildQueue.get(pid);
  if (!e || sim.construction.has(pid)) return false;
  while (e.items.length) {
    const id = e.items[0];
    const block = sim.buildBlock(e.country, pid, id);
    if (!block) { e.items.shift(); sim.build(e.country, pid, id); break; }
    if (block === 'не хватает золота' || block === 'не хватает производства') return false; // ждём денег
    e.items.shift(); // стало невозможно (потеряли технологию, место) — убираем
  }
  if (!e.items.length) sim.buildQueue.delete(pid);
  return true;
}

/** Губернатор выбирает постройку по уклону, если хватает с запасом (не больше SPEND казны) */
function governorPick(sim: Simulation, country: string, pid: number): string | null {
  const focus = focusOf(sim, country, pid);
  if (focus === 'manual') return null;
  const c = sim.countries.get(country)!;
  for (const id of FOCUS_ORDER[focus]) {
    const b = BUILDING_BY_ID.get(id)!;
    if (b.cost.gold > c.gold * SPEND || b.cost.production > c.production * 0.5) continue;
    if (!sim.buildBlock(country, pid, id)) return id;
  }
  return null;
}

/** Раз в 4 тика: очереди строек и губернаторы (только у игроков — ИИ строит сам) */
export function governorStep(sim: Simulation) {
  for (const [pid, e] of [...sim.buildQueue]) {
    if (sim.owners.get(pid) !== e.country || !sim.isCity(pid)) { sim.buildQueue.delete(pid); continue; }
    if (!sim.controllers.has(pid)) startNext(sim, pid);
  }
  // город сменил хозяина — его уклон больше не действует
  for (const [pid, f] of [...sim.cityFocus]) if (sim.owners.get(pid) !== f.country || !sim.isCity(pid)) sim.cityFocus.delete(pid);
  // губернаторы: свободные города без очереди. За один проход — не больше одной постройки на страну,
  // чтобы десяток городов не опустошил казну в один тик
  const started = new Set<string>();
  for (const pid of [...sim.cities].sort((a, b) => a - b)) {
    const own = sim.owners.get(pid);
    if (!own || started.has(own) || !sim.players.has(own) || sim.construction.has(pid) || sim.buildQueue.has(pid) || sim.controllers.has(pid)) continue;
    const id = governorPick(sim, own, pid);
    if (id && sim.build(own, pid, id)) started.add(own);
  }
}
