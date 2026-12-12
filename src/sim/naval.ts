// Флот: верфи, движение по морским зонам, морские бои, перевозка армий и высадка, блокада.
// Функции работают над состоянием Simulation (как diplomacy.ts).
import { MOVE } from '../data/units';
import { NAVAL, SHIP_CLASSES, SHIP_TYPES, availShipGen, emptyShips, perShip, shipStats, sumShips, type ShipClass } from '../data/ships';
import { BUILDING_BY_ID } from '../data/buildings';
import { UNIT_CLASSES, type Army, type Fleet } from '../data/types';
import { totalMen } from './battle';
import { findPath } from './path';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';
import { invulnerable } from './difficulty';

export const isSea = (sim: Simulation, id: number) => id > sim.map.landCount;
const seaNeighbors = (sim: Simulation, id: number) => sim.prov(id).neighbors.filter((n) => isSea(sim, n));
export const cargoMen = (f: Fleet) => f.cargo.reduce((s, a) => s + totalMen(a), 0);
/** Вместимость: армии везут только транспорты (фаза 4) */
export const capacity = (f: Fleet) => f.ships.transport * shipStats(f.gen.transport, 'transport').capacity;
/** Всего эскадр */
export const fleetShips = (f: Fleet) => sumShips(f.ships);
/** Боевые корабли (без транспортов) */
const WARSHIPS = SHIP_CLASSES.filter((c) => c !== 'transport');
export const warships = (f: Fleet) => sumShips(f.ships, WARSHIPS);
/** Флот из одних подлодок — невидим без вражеских лёгких кораблей рядом */
export const onlySubs = (f: Fleet) => f.ships.sub > 0 && sumShips(f.ships) - f.ships.sub < 1e-9;
/** Самый медленный тип во флоте задаёт скорость */
const speedMul = (f: Fleet) => { let m = 0; for (const c of SHIP_CLASSES) if (f.ships[c] > 0.01) m = Math.max(m, SHIP_TYPES[c].moveMul); return m || 1; };

/** Может ли флот войти в порт (провинцию суши) */
export function canDock(sim: Simulation, country: string, pid: number): boolean {
  if (isSea(sim, pid)) return true;
  const p = sim.prov(pid);
  if (!p?.coastal) return false;
  const ctl = sim.controller(pid);
  return ctl === country || (!!ctl && diplo.friendly(sim, country, ctl));
}

function fleetTicks(sim: Simulation, from: number, to: number, mul = 1): number {
  const a = sim.prov(from), b = sim.prov(to);
  let dx = Math.abs(a.x - b.x); dx = Math.min(dx, sim.map.width - dx);
  return Math.max(2, Math.round((Math.hypot(dx, a.y - b.y) / 30) * MOVE.ticksPer30px * NAVAL.moveMul * mul));
}

/** Путь флота: по морским зонам; суша — только как начало или конечный порт */
function navalPath(sim: Simulation, country: string, from: number, to: number): number[] | null {
  if (from === to) return [];
  if (!isSea(sim, to) && !canDock(sim, country, to)) return null;
  const links = (p: number) => sim.prov(p).neighbors.filter((n) => isSea(sim, n) || n === to);
  return findPath(sim.map, from, to, () => true, (a, b) => fleetTicks(sim, a, b), links);
}

/** Ближайший свой (или союзный) порт — путь до него */
function pathHome(sim: Simulation, f: Fleet): number[] | null {
  let best: number[] | null = null;
  const cap = sim.capitals.get(f.owner);
  const ports = [...sim.owners].filter(([p, o]) => (o === f.owner || diplo.friendly(sim, f.owner, o)) && sim.prov(p).coastal && canDock(sim, f.owner, p)).map(([p]) => p);
  // сначала кандидаты поближе по прямой
  const pz = sim.prov(f.zone);
  ports.sort((a, b) => Math.hypot(sim.prov(a).x - pz.x, sim.prov(a).y - pz.y) - Math.hypot(sim.prov(b).x - pz.x, sim.prov(b).y - pz.y) || (a === cap ? -1 : 0));
  for (const p of ports.slice(0, 6)) {
    const path = navalPath(sim, f.owner, f.zone, p);
    if (path && (!best || path.length < best.length)) best = path;
  }
  return best;
}

export function createFleet(sim: Simulation, owner: string, zone: number, ships: Partial<Record<ShipClass, number>>, gen: Partial<Record<ShipClass, number>>): Fleet {
  const n = (sim.fleetCounter.get(owner) ?? 0) + 1;
  sim.fleetCounter.set(owner, n);
  const f: Fleet = { id: sim.nextFleetId++, owner, zone, ships: perShip((c) => ships[c] ?? 0), gen: perShip((c) => gen[c] ?? 1), morale: 1, exp: 0, path: [], progress: 0, stepTicks: 0, inBattle: false, name: `${n}-й флот`, cargo: [], landAt: 0 };
  sim.fleets.set(f.id, f);
  return f;
}

// ---------------- верфи ----------------
export function shipBlock(sim: Simulation, country: string, pid: number, cls: ShipClass = 'line'): string | null {
  const c = sim.countries.get(country);
  if (!c) return 'нет страны';
  if (sim.owners.get(pid) !== country || sim.controllers.has(pid)) return 'это не наш город';
  if (!sim.isCity(pid)) return 'корабли строят только в городах';
  if (!sim.prov(pid).coastal) return 'город не у моря';
  const block = sim.recruitBlock(country, pid);
  if (block) return block;
  const g = availShipGen(c.shipGen, c.resources, cls);
  if (!g) return SHIP_TYPES[cls].gens.slice(0, c.shipGen).some((x) => x) ? 'не хватает ресурсов' : `${SHIP_TYPES[cls].short}: ещё не изобретены`;
  const cost = SHIP_TYPES[cls].gens[g - 1]!.cost;
  if (c.gold < cost.gold) return 'не хватает золота';
  if (c.production < cost.production) return 'не хватает производства';
  if (c.manpower < cost.manpower) return 'не хватает людских ресурсов';
  return null;
}

export function buildShips(sim: Simulation, country: string, pid: number, count = 1, cls: ShipClass = 'line'): boolean {
  let ok = false;
  if (!SHIP_CLASSES.includes(cls)) return false;
  for (let i = 0; i < Math.max(1, Math.min(20, count)); i++) {
    const block = shipBlock(sim, country, pid, cls);
    if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); break; }
    const c = sim.countries.get(country)!;
    const gen = availShipGen(c.shipGen, c.resources, cls);
    const def = SHIP_TYPES[cls].gens[gen - 1]!;
    c.gold -= def.cost.gold; c.production -= def.cost.production; c.manpower -= def.cost.manpower;
    let speed = sim.mods(country).trainSpeed;
    for (const b of sim.buildings.get(pid) ?? []) if (b === 'harbor' || b === 'port' || BUILDING_BY_ID.get(b)?.upgradeOf === 'harbor') speed += 0.5; // гавань ускоряет верфь
    const ticks = Math.max(4, Math.round(def.trainTicks / (1 + speed)));
    sim.shipTraining.push({ id: sim.nextShipTrainingId++, country, province: pid, left: ticks, total: ticks, gen, cls });
    ok = true;
  }
  return ok;
}

function runShipyards(sim: Simulation) {
  if (!sim.shipTraining.length) return;
  const keep = [];
  for (const t of sim.shipTraining) {
    if (sim.owners.get(t.province) !== t.country || sim.controllers.has(t.province)) continue; // верфь захвачена
    if (invulnerable(sim, t.country)) t.left = 1; // песочница: верфь строит сразу
    if (--t.left > 0) { keep.push(t); continue; }
    const here = [...sim.fleets.values()].find((f) => f.owner === t.country && f.zone === t.province && !f.path.length && !f.inBattle);
    const k = t.cls ?? 'line';
    if (here) { here.gen[k] = (here.gen[k] * here.ships[k] + t.gen) / (here.ships[k] + 1); here.ships[k] += 1; }
    else createFleet(sim, t.country, t.province, { [k]: 1 }, { [k]: t.gen });
    sim.events.push({ kind: 'shipsBuilt', owner: t.country, province: t.province });
    sim.recomputeIncome();
  }
  sim.shipTraining = keep;
}

// ---------------- приказы ----------------
/** Приказ флоту: морская зона — идти; свой порт — войти (и высадить армии); чужой берег — высадка с борта */
export function orderFleet(sim: Simulation, country: string, fleetId: number, target: number): boolean {
  const f = sim.fleets.get(fleetId);
  if (!f || f.owner !== country || f.inBattle) return false;
  f.landAt = 0;
  if (isSea(sim, target) || canDock(sim, country, target)) {
    const path = navalPath(sim, country, f.zone, target);
    if (!path) return false;
    setPath(sim, f, path);
    if (!isSea(sim, target) && f.cargo.length) f.landAt = target; // в своём порту — сразу на берег
    return true;
  }
  // высадка на чужой/ничейный берег: нужна армия на борту
  const p = sim.prov(target);
  if (!p || !p.coastal || !f.cargo.length) return false;
  if (!sim.canEnter(country, target)) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: 'высаживаться можно только на землю врага, ничейную или союзную' }); return false; }
  let best: number[] | null = null;
  for (const z of seaNeighbors(sim, target)) {
    const path = z === f.zone ? [] : navalPath(sim, country, f.zone, z);
    if (path && (!best || path.length < best.length)) best = path;
  }
  if (!best) return false;
  setPath(sim, f, best);
  f.landAt = target;
  if (!best.length) land(sim, f, target);
  return true;
}

function setPath(sim: Simulation, f: Fleet, path: number[]) {
  f.path = path; f.progress = 0;
  f.stepTicks = path.length ? fleetTicks(sim, f.zone, path[0], speedMul(f)) : 0;
}

/** Погрузить армию: она в порту с флотом или на берегу у его морской зоны */
export function embark(sim: Simulation, country: string, armyId: number, fleetId: number): boolean {
  const a = sim.armies.get(armyId), f = sim.fleets.get(fleetId);
  if (!a || !f || a.owner !== country || f.owner !== country || a.inBattle || f.inBattle || f.path.length) return false;
  const near = a.province === f.zone || (isSea(sim, f.zone) && sim.prov(f.zone).neighbors.includes(a.province));
  const why = !near ? 'армия должна стоять в порту с флотом или на берегу рядом с ним'
    : capacity(f) < 1 ? 'армии везут только транспорты — постройте их на верфи'
    : cargoMen(f) + totalMen(a) > capacity(f) + 1 ? `не хватает места: транспорты флота берут ${Math.round(capacity(f)).toLocaleString('ru-RU')} чел.` : null;
  if (why) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: why }); return false; }
  a.path = []; a.progress = 0;
  sim.armies.delete(a.id);
  f.cargo.push(a);
  return true;
}

/** Высадить армии с флота на берег (провинция рядом с зоной флота или его порт) */
export function land(sim: Simulation, f: Fleet, pid: number): boolean {
  const ok = f.zone === pid || sim.prov(f.zone).neighbors.includes(pid);
  if (!ok || !f.cargo.length || !sim.canEnter(f.owner, pid)) return false;
  let men = 0;
  for (const a of f.cargo) {
    a.province = pid; a.path = []; a.progress = 0;
    a.crossed = !isSea(sim, pid) && f.zone !== pid; // высадка с моря — штраф в первом бою
    men += totalMen(a);
    sim.armies.set(a.id, a);
  }
  f.cargo = []; f.landAt = 0;
  sim.events.push({ kind: 'landed', owner: f.owner, province: pid, men });
  sim.recomputeIncome();
  return true;
}

/** Команда «Высадить»: в порту — на берег порта */
export function unload(sim: Simulation, country: string, fleetId: number): boolean {
  const f = sim.fleets.get(fleetId);
  if (!f || f.owner !== country || f.inBattle || isSea(sim, f.zone)) return false;
  return land(sim, f, f.zone);
}

/** Расформировать флот: только пустой (без армий на борту) и не в бою. Корабли просто списываются. */
export function disbandFleet(sim: Simulation, country: string, fleetId: number): boolean {
  const f = sim.fleets.get(fleetId);
  if (!f || f.owner !== country || f.inBattle) return false;
  if (f.cargo.length) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: 'на борту армии — сначала высадите их' }); return false; }
  sim.fleets.delete(f.id);
  sim.recomputeIncome();
  return true;
}

/**
 * Высадка не удалась (пока флот шёл, заключили мир, берег стал чужим, порт заняли): цель снимается, армии остаются
 * на борту, владельцу — сообщение. Раньше флот так и стоял с целью «Высадка» и молчал (ночная проверка 2026-12-09).
 */
function landingFailed(sim: Simulation, f: Fleet) {
  if (!f.landAt) return;
  const name = sim.prov(f.landAt)?.name ?? '';
  f.landAt = 0;
  if (f.cargo.length) sim.events.push({ kind: 'cannotRecruit', owner: f.owner, reason: `${f.name}: высадка в ${name} невозможна (туда больше нельзя входить) — армии остались на борту` });
}

// ---------------- тик ----------------
function moveFleets(sim: Simulation) {
  for (const f of sim.fleets.values()) {
    // порт заняли враги — флот выходит в море
    if (!isSea(sim, f.zone) && !canDock(sim, f.owner, f.zone)) {
      const out = seaNeighbors(sim, f.zone)[0];
      if (out) { f.zone = out; f.path = []; f.progress = 0; }
    }
    if (f.inBattle || !f.path.length) continue;
    f.progress += 1 / Math.max(1, f.stepTicks);
    if (f.progress < 1) continue;
    const next = f.path[0];
    if (!isSea(sim, next) && !canDock(sim, f.owner, next)) { f.path = []; f.progress = 0; landingFailed(sim, f); continue; }
    f.zone = next; f.path.shift(); f.progress = 0;
    if (f.path.length) f.stepTicks = fleetTicks(sim, f.zone, f.path[0], speedMul(f));
    else if (f.landAt && !land(sim, f, f.landAt)) landingFailed(sim, f);
  }
}

/** Состав стороны: доли типов среди всех её эскадр */
function mixOf(fs: Fleet[]): Record<ShipClass, number> {
  const by = emptyShips();
  for (const f of fs) for (const c of SHIP_CLASSES) by[c] += f.ships[c];
  const t = sumShips(by);
  return perShip((c) => (t > 0 ? by[c] / t : 0));
}

/** Сила стороны в морском бою: атака по типам (контры: лёгкие ↔ подлодки ↔ транспорты), средняя защита */
function strength(sim: Simulation, fs: Fleet[], luck: number, foe: Record<ShipClass, number>) {
  let atk = 0, defW = 0, ships = 0;
  for (const f of fs) {
    const m = sim.mods(f.owner);
    const k = (0.5 + 0.5 * f.morale) * (1 + 0.1 * f.exp) * (1 + m.defense * 0.5);
    for (const c of SHIP_CLASSES) {
      const n = f.ships[c];
      if (n <= 0) continue;
      const st = shipStats(f.gen[c], c);
      let a = st.attack;
      if (c === 'light') a *= 1 + NAVAL.antiSub * foe.sub;
      if (c === 'sub') a *= 1 + NAVAL.subVsTransport * foe.transport;
      atk += n * a * k;
      defW += n * st.defense; ships += n;
    }
  }
  return { atk: atk * luck, def: ships > 0 ? defW / ships : 1, ships };
}

/** Потери стороны: делятся по типам с учётом того, насколько тип подставляется (транспорты — больше, подлодки — меньше) */
function hit(sim: Simulation, fs: Fleet[], lost: number, losses: Map<number, number>, foe: Record<ShipClass, number>) {
  const expo = perShip((c) => SHIP_TYPES[c].exposure * (c === 'sub' ? 1 + NAVAL.subHunted * foe.light : 1));
  let total = 0;
  for (const f of fs) for (const c of SHIP_CLASSES) total += f.ships[c] * expo[c];
  if (total <= 0) return;
  for (const f of fs) {
    const before = fleetShips(f), tBefore = f.ships.transport;
    let l = 0;
    for (const c of SHIP_CLASSES) {
      const d = Math.min(f.ships[c], (lost * f.ships[c] * expo[c]) / total);
      f.ships[c] -= d; l += d;
    }
    const frac = before > 0 ? l / before : 1;
    // солдаты тонут вместе с транспортами
    const tFrac = tBefore > 0 ? (tBefore - f.ships.transport) / tBefore : 0;
    if (tFrac > 0) for (const a of f.cargo) for (const k of UNIT_CLASSES) a.men[k] *= 1 - tFrac;
    f.morale = Math.max(0, f.morale - (2.5 * frac + 0.03));
    losses.set(f.id, (losses.get(f.id) ?? 0) + l);
  }
}

function navalBattles(sim: Simulation) {
  const byZone = new Map<number, Fleet[]>();
  for (const f of sim.fleets.values()) {
    f.inBattle = false;
    if (!isSea(sim, f.zone)) continue;
    if (f.path.length && f.morale < NAVAL.retreatMorale) continue; // отступающие уходят и в бой не вступают
    (byZone.get(f.zone) ?? byZone.set(f.zone, []).get(f.zone)!).push(f);
  }
  for (const [zone, fs] of byZone) {
    if (fs.length < 2) continue;
    const x = fs[0].owner;
    const A = fs.filter((f) => f.owner === x || (diplo.friendly(sim, x, f.owner) && !sim.atWar(x, f.owner)));
    const B = fs.filter((f) => sim.atWar(x, f.owner));
    if (!B.length) continue;
    // в бою флот стоит; приказ (путь, высадка) сохраняется и продолжится после боя
    for (const f of [...A, ...B]) f.inBattle = true;
    const ma = mixOf(A), mb = mixOf(B);
    const sa = strength(sim, A, sim.rng.range(0.8, 1.2), mb), sb = strength(sim, B, sim.rng.range(0.8, 1.2), ma);
    hit(sim, B, (NAVAL.damagePerTick * sa.atk) / sb.def, sim.navalLosses, ma);
    hit(sim, A, (NAVAL.damagePerTick * sb.atk) / sa.def, sim.navalLosses, mb);
    for (const [side, foes] of [[A, B], [B, A]] as [Fleet[], Fleet[]][]) {
      for (const f of side) {
        const sunk = fleetShips(f) < 0.05, flee = f.morale < NAVAL.retreatMorale;
        if (!sunk && !flee) continue;
        const winner = foes[0].owner;
        const lost = sim.navalLosses.get(f.id) ?? 0;
        if (sunk || lost >= 0.05) {
          sim.events.push({ kind: 'navalBattle', zone, winner, loser: f.owner, sunk: Math.round(lost * 10) / 10 });
          sim.navalLosses.delete(f.id);
          for (const w of foes) w.exp = Math.min(3, w.exp + 0.15);
        }
        if (sunk) { destroyFleet(sim, f); continue; }
        // отступление: в свой порт, а если некуда — в соседнюю зону без врагов
        f.inBattle = false; f.landAt = 0;
        const home = pathHome(sim, f);
        const calm = seaNeighbors(sim, zone).find((z) => ![...sim.fleets.values()].some((e) => e.zone === z && sim.atWar(e.owner, f.owner)));
        if (home) setPath(sim, f, home); else if (calm) setPath(sim, f, [calm]);
      }
    }
  }
}

export function destroyFleet(sim: Simulation, f: Fleet) {
  const men = cargoMen(f);
  sim.events.push({ kind: 'fleetDestroyed', owner: f.owner, zone: f.zone, men: Math.round(men) });
  for (const a of f.cargo) sim.onArmyLost(a.id, true);
  sim.fleets.delete(f.id);
  sim.recomputeIncome();
}

function recover(sim: Simulation) {
  for (const f of sim.fleets.values()) {
    if (f.inBattle) continue;
    f.morale = Math.min(1, f.morale + (isSea(sim, f.zone) ? 0.01 : 0.05));
  }
}

/**
 * Блокируют ли флоты fs (в одной морской зоне) берег страны owner: боевые корабли врага (транспорты — нет);
 * свой или союзный флот снимает блокаду, но подлодки врага — только если у нас есть лёгкие корабли (фаза 4)
 */
export function blockades(sim: Simulation, owner: string, fs: Fleet[]): boolean {
  const foes = fs.filter((f) => sim.atWar(f.owner, owner) && warships(f) > 0.05);
  if (!foes.length) return false;
  // снимает блокаду только боевой флот: одни транспорты в зоне её не снимают (ревью 2026-12-08)
  const ours = fs.filter((f) => (f.owner === owner || diplo.friendly(sim, owner, f.owner)) && warships(f) > 0.05);
  return !ours.length || (foes.every(onlySubs) && !ours.some((f) => f.ships.light > 0.05));
}

/** Блокада: вражеский флот у берега, а нашего (или союзного) там нет — доход прибрежной провинции падает */
function updateBlockades(sim: Simulation) {
  const next = new Set<number>();
  const at = new Map<number, Fleet[]>();
  for (const f of sim.fleets.values()) if (isSea(sim, f.zone)) (at.get(f.zone) ?? at.set(f.zone, []).get(f.zone)!).push(f);
  if (at.size) {
    for (const [pid, owner] of sim.owners) {
      const p = sim.prov(pid);
      if (!p.coastal || sim.controllers.has(pid)) continue;
      for (const z of p.neighbors) {
        const fs = at.get(z);
        if (!fs) continue;
        if (blockades(sim, owner, fs)) { next.add(pid); break; }
      }
    }
  }
  const changed = next.size !== sim.blockaded.size || [...next].some((p) => !sim.blockaded.has(p));
  sim.blockaded = next;
  if (changed) sim.recomputeIncome();
}

export function navalStep(sim: Simulation) {
  if (!sim.fleets.size && !sim.shipTraining.length) { if (sim.blockaded.size) updateBlockades(sim); return; }
  runShipyards(sim);
  moveFleets(sim);
  navalBattles(sim);
  recover(sim);
  if (sim.tick % NAVAL.blockadeEvery === 0) updateBlockades(sim);
}

/** Содержание флота и армий на борту (золота в год) */
export function fleetUpkeep(sim: Simulation, country: string, armyUpkeep: (a: Army) => number): number {
  let up = 0;
  for (const f of sim.fleets.values()) {
    if (f.owner !== country) continue;
    for (const c of SHIP_CLASSES) if (f.ships[c] > 0) up += f.ships[c] * shipStats(f.gen[c], c).upkeep;
    for (const a of f.cargo) up += armyUpkeep(a);
  }
  return up * (1 + sim.mods(country).upkeep);
}

/** Сила флотов страны (для оценок ИИ) */
export function fleetPower(f: Fleet): number {
  let p = 0;
  for (const c of SHIP_CLASSES) if (f.ships[c] > 0) p += f.ships[c] * shipStats(f.gen[c], c).attack;
  return p * (0.5 + 0.5 * f.morale);
}
/** Слить флот g во флот f (тот же порт) */
export function mergeFleets(f: Fleet, g: Fleet) {
  for (const c of SHIP_CLASSES) {
    const n = f.ships[c] + g.ships[c];
    if (n > 0) f.gen[c] = (f.gen[c] * f.ships[c] + g.gen[c] * g.ships[c]) / n;
    f.ships[c] = n;
  }
  f.cargo.push(...g.cargo);
}

// ---------------- ИИ ----------------
/** Флот ИИ: строит корабли, в войну охотится на слабые флоты врага и блокирует его берег, в мир стоит в порту */
export function aiNaval(sim: Simulation, cid: string, landingPort: number | null = null) {
  const c = sim.countries.get(cid)!;
  const coastal = [...sim.owners].filter(([p, o]) => o === cid && sim.isCity(p) && sim.prov(p).coastal && !sim.controllers.has(p)).map(([p]) => p);
  if (!coastal.length) return;
  const mine = [...sim.fleets.values()].filter((f) => f.owner === cid);
  const ships = mine.reduce((s, f) => s + fleetShips(f), 0) + sim.shipTraining.filter((t) => t.country === cid).length;
  const enemies = sim.enemiesOf(cid);
  const want = Math.min(10, 1 + Math.floor(coastal.length / 3) + (enemies.length ? 2 : 0));
  if (ships < want && sim.rng.chance(0.3)) {
    // тип — по весам эпохи (SHIP_TYPES[…].ai); если у врагов подлодки — больше лёгких кораблей
    let foeSubs = 0, foeAll = 0;
    for (const e of sim.fleets.values()) if (enemies.includes(e.owner)) { foeSubs += e.ships.sub; foeAll += fleetShips(e); }
    const subShare = foeAll > 0 ? foeSubs / foeAll : 0;
    const w = SHIP_CLASSES.map((k) => (availShipGen(c.shipGen, c.resources, k) ? (SHIP_TYPES[k].ai[c.era] ?? 0) * (k === 'light' ? 1 + 3 * subShare : 1) : 0));
    const sum = w.reduce((a, x) => a + x, 0);
    let roll = sim.rng.next() * sum, cls: ShipClass | null = null;
    for (let i = 0; i < SHIP_CLASSES.length; i++) { roll -= w[i]; if (w[i] > 0 && roll < 0) { cls = SHIP_CLASSES[i]; break; } }
    const gen = cls ? availShipGen(c.shipGen, c.resources, cls) : 0;
    if (cls && gen && c.gold > SHIP_TYPES[cls].gens[gen - 1]!.cost.gold * 4 && c.income.gold > SHIP_TYPES[cls].gens[gen - 1]!.upkeep) {
      const cap = sim.capitals.get(cid)!;
      buildShips(sim, cid, coastal.includes(cap) ? cap : coastal[0], 1, cls);
      sim.events = sim.events.filter((e) => !(e.kind === 'cannotRecruit' && e.owner === cid));
    }
  }
  // одинокие флоты в одном порту — объединить
  for (const f of mine) {
    if (f.path.length || f.inBattle || isSea(sim, f.zone) || !sim.fleets.has(f.id)) continue;
    for (const g of mine) {
      if (g === f || g.zone !== f.zone || g.path.length || g.inBattle || !sim.fleets.has(g.id)) continue;
      mergeFleets(f, g);
      sim.fleets.delete(g.id);
    }
  }
  for (const f of [...sim.fleets.values()].filter((x) => x.owner === cid)) {
    if (f.path.length || f.inBattle) continue;
    // флот с транспортами ждёт десант в порту сбора (sim/landingAI.ts); пустые транспорты после высадки — домой
    if (landingPort !== null && f.zone === landingPort && f.ships.transport > 0) continue;
    if (landingPort !== null && f.ships.transport > 0 && !f.cargo.length && isSea(sim, f.zone)) { const home = pathHome(sim, f); if (home) setPath(sim, f, home); continue; }
    if (f.morale < 0.6 || !enemies.length || warships(f) < 1e-9) { // одни транспорты в бой не ходят
      if (isSea(sim, f.zone)) { const home = pathHome(sim, f); if (home) setPath(sim, f, home); }
      continue;
    }
    // цель: ближайший слабый вражеский флот, иначе блокада ближайшего вражеского порта
    const my = fleetPower(f);
    let target: number | null = null, bestD = Infinity;
    const pz = sim.prov(f.zone);
    const dist = (z: number) => { const q = sim.prov(z); let dx = Math.abs(q.x - pz.x); dx = Math.min(dx, sim.map.width - dx); return Math.hypot(dx, q.y - pz.y); };
    for (const e of sim.fleets.values()) {
      if (!enemies.includes(e.owner) || !isSea(sim, e.zone) || fleetPower(e) > my * 0.8) continue;
      const d = dist(e.zone);
      if (d < bestD && d < 900) { bestD = d; target = e.zone; }
    }
    if (target === null) {
      for (const [p, o] of sim.owners) {
        if (!enemies.includes(o) || !sim.isCity(p) || !sim.prov(p).coastal) continue;
        const z = seaNeighbors(sim, p)[0];
        if (!z) continue;
        const d = dist(z);
        if (d < bestD && d < 1200) { bestD = d; target = z; }
      }
    }
    if (target !== null && target !== f.zone) { const path = navalPath(sim, cid, f.zone, target); if (path) setPath(sim, f, path); }
  }
}
