// Морские десанты ИИ (обкатка 2026-12-08: за тысячи лет ботов не было ни одной высадки — островные страны
// были неуязвимы). Простая схема без отдельного состояния в сохранении — всё выводится из флотов и армий:
//  1) война только с заморскими врагами (нет общей сухопутной линии) и мы не слабее цели;
//  2) порт сбора — столица (если у моря) или ближайший к ней приморский город;
//  3) нет транспортов в порту — строим их там (флоты с транспортами возвращаются в порт);
//  4) свободная армия (не в корпусе) идёт в порт, садится на транспорты, флот плывёт к ближайшему вражескому
//     берегу и высаживает её (дальше армией командует обычный ИИ войны).
import type { Simulation } from './Simulation';
import type { Army, Fleet } from '../data/types';
import * as diplo from './diplomacy';
import { frontLine, corpsOf } from './command';
import { buildShips, capacity, cargoMen, embark, orderFleet } from './naval';
import { REBELS } from '../data/unrest';
import { totalMen } from './battle';

/** Наименьшая армия, которую ИИ везёт десантом */
const MIN_LANDING = 2000;

/** Заморский враг, на которого ИИ готовит десант (null — десант не нужен) */
export function landingEnemy(sim: Simulation, cid: string): string | null {
  const enemies = sim.enemiesOf(cid).filter((e) => e !== REBELS);
  if (!enemies.length) return null;
  // есть сухопутный фронт — армии ведут корпуса, десант не нужен
  if (enemies.some((e) => frontLine(sim, cid, e).length)) return null;
  const my = diplo.power(sim, cid);
  let best: string | null = null, bp = Infinity;
  for (const e of [...enemies].sort()) {
    const p = diplo.power(sim, e);
    if (p <= my && p < bp) { bp = p; best = e; }
  }
  return best;
}

/** Порт сбора десанта */
function assemblyPort(sim: Simulation, cid: string): number | null {
  const cap = sim.capitals.get(cid);
  const ok = (p: number) => sim.owners.get(p) === cid && sim.isCity(p) && sim.prov(p).coastal && !sim.controllers.has(p);
  if (cap != null && ok(cap)) return cap;
  if (cap == null) return null;
  const c = sim.prov(cap);
  let best: number | null = null, bd = Infinity;
  for (const [p] of sim.owners) {
    if (!ok(p)) continue;
    const q = sim.prov(p);
    let dx = Math.abs(q.x - c.x); dx = Math.min(dx, sim.map.width - dx);
    const d = Math.hypot(dx, q.y - c.y);
    if (d < bd || (d === bd && best !== null && p < best)) { bd = d; best = p; }
  }
  return best;
}

/** Цель высадки: ближайшая к порту приморская провинция врага, без его видимых армий; города — в первую очередь */
function landingTargets(sim: Simulation, cid: string, enemy: string, port: number): number[] {
  const o = sim.prov(port);
  const list: { p: number; d: number }[] = [];
  for (const [p] of sim.owners) {
    if (sim.controller(p) !== enemy || !sim.prov(p).coastal) continue;
    if (sim.armiesAt(p).some((a) => a.owner === enemy)) continue;
    const q = sim.prov(p);
    let dx = Math.abs(q.x - o.x); dx = Math.min(dx, sim.map.width - dx);
    list.push({ p, d: Math.hypot(dx, q.y - o.y) * (sim.isCity(p) ? 0.8 : 1) });
  }
  return list.sort((a, b) => a.d - b.d || a.p - b.p).slice(0, 5).map((x) => x.p);
}

/**
 * Шаг десанта ИИ. Возвращает порт, где сейчас собирается десант (флоты с транспортами там ждут —
 * aiNaval не уводит их в море), или null.
 */
export function aiLanding(sim: Simulation, cid: string): number | null {
  const enemy = landingEnemy(sim, cid);
  if (!enemy) return null;
  const port = assemblyPort(sim, cid);
  if (port == null) return null;
  const mine = [...sim.fleets.values()].filter((f) => f.owner === cid);
  const ready = (f: Fleet) => !f.inBattle && !f.path.length && f.zone === port && capacity(f) >= 1;
  let fleet = mine.find(ready) ?? null;
  // транспорты в другом месте — домой, в порт сбора
  for (const f of mine) if (f !== fleet && !f.inBattle && !f.path.length && !f.cargo.length && f.ships.transport > 0 && f.zone !== port) orderFleet(sim, cid, f.id, port);
  if (!fleet) {
    const c = sim.countries.get(cid)!;
    // транспорты уже есть (идут в порт) или строятся — ждём их, а не строим новые (обкатка: транспорты копились десятками)
    const have = mine.reduce((s, f) => s + f.ships.transport, 0) + sim.shipTraining.filter((t) => t.country === cid && t.cls === 'transport').length;
    if (have < 2 && c.gold > 150 && c.income.gold > 0) {
      buildShips(sim, cid, port, 2, 'transport');
      sim.events = sim.events.filter((e) => !(e.kind === 'cannotRecruit' && e.owner === cid));
    }
    return port;
  }
  // свободные армии: не в корпусе, не в бою, не в пути на подавление мятежа
  // и без других приказов (стоит или уже идёт в порт) — иначе десант и подавление мятежа перебивали друг друга
  // каждые 6 тиков, армия ходила туда-сюда (обкатка, раунд 5)
  const rebelDuty = (a: Army) => {
    const p = a.path.length ? a.path[a.path.length - 1] : a.province;
    return sim.owners.get(p) === cid && (sim.controller(p) === REBELS || sim.armiesAt(p).some((o) => o.owner === REBELS));
  };
  const free = [...sim.armies.values()]
    .filter((a) => a.owner === cid && !a.inBattle && !corpsOf(sim, a.id) && totalMen(a) >= MIN_LANDING / 2
      && (!a.path.length || a.path[a.path.length - 1] === port) && !rebelDuty(a))
    .sort((x, y) => totalMen(y) - totalMen(x) || x.id - y.id);
  const room = () => capacity(fleet!) - cargoMen(fleet!);
  // в порту: на борт (слишком большую армию — делим пополам, пока не влезет)
  for (const a0 of free.filter((a) => a.province === port)) {
    let a: Army | null = a0;
    for (let i = 0; i < 4 && a && totalMen(a) > room() + 1; i++) a = sim.split(cid, a.id, 'half') ? a : null;
    if (a && totalMen(a) <= room() + 1 && totalMen(a) >= MIN_LANDING / 2) embark(sim, cid, a.id, fleet.id);
  }
  sim.events = sim.events.filter((e) => !(e.kind === 'cannotRecruit' && e.owner === cid));
  const aboard = cargoMen(fleet);
  const coming = free.some((a) => a.province !== port && a.path[a.path.length - 1] === port);
  if (aboard >= MIN_LANDING && (aboard >= capacity(fleet) * 0.6 || !coming)) {
    for (const t of landingTargets(sim, cid, enemy, port)) if (orderFleet(sim, cid, fleet.id, t)) return null; // отплыли
    return port;
  }
  // нет армии в порту — самая большая свободная армия идёт туда
  if (!coming) {
    const a = free.find((x) => x.province !== port && totalMen(x) >= MIN_LANDING);
    if (a) sim.orderMove(cid, a.id, port, false);
  }
  return port;
}

