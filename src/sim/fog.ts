// Туман войны (решение владельца 2026-11-20, тема 13). Настройка в лобби, по умолчанию включён.
// Видны армии и флоты: в своих провинциях и соседних, у союзников/вассалов/сюзерена (+соседние),
// в радиусе 1 от своих армий и флотов (2 — у конных армий и в эпоху V+, «разведка»). Союзники делят поле зрения.
// Границы, города и владельцы видны всегда — скрываются только войска.
// ИИ «честный упрощённый»: решает по видимому (ai.ts), а общую силу врага знает (diplo.power — «разведданные»).
// В LAN хост шлёт каждому игроку только то, что он видит (runner.ts / lanServer.ts).
import type { Snapshot } from '../data/types';
import type { Simulation } from './Simulation';
import { MOUNTED, sumMen } from '../data/units';
import { onlySubs } from './naval';
import * as diplo from './diplomacy';

/** Страны, делящие поле зрения с country: она сама, союзники, вассалы, сюзерен */
function sharers(sim: Simulation, country: string): string[] {
  const out = new Set([country, ...diplo.alliesOf(sim, country), ...diplo.vassalsOf(sim, country)]);
  const ov = diplo.overlordOf(sim, country); if (ov) out.add(ov);
  return [...out];
}

const ring = (sim: Simulation, pid: number) => { const p = sim.prov(pid); return p.straits ? p.neighbors.concat(p.straits) : p.neighbors; };

/** Провинции (и морские зоны), которые видит страна. Кэш на тик. */
const cache = new WeakMap<Simulation, { tick: number; map: Map<string, Set<number>> }>();
export function visibility(sim: Simulation, country: string): Set<number> {
  let c = cache.get(sim);
  if (!c || c.tick !== sim.tick) { c = { tick: sim.tick, map: new Map() }; cache.set(sim, c); }
  const hit = c.map.get(country);
  if (hit) return hit;
  const who = new Set(sharers(sim, country));
  const vis = new Set<number>();
  const add = (pid: number, r: number) => {
    vis.add(pid);
    let frontier = [pid];
    for (let d = 0; d < r; d++) {
      const next: number[] = [];
      for (const p of frontier) for (const n of ring(sim, p)) if (!vis.has(n)) { vis.add(n); next.push(n); }
      frontier = next;
    }
  };
  for (const [p, o] of sim.owners) if (who.has(o) || who.has(sim.controllers.get(p) ?? '')) add(p, 1);
  for (const a of sim.armies.values()) {
    if (!who.has(a.owner)) continue;
    const men = sumMen(a.men);
    const scout = sumMen(a.men, MOUNTED) >= men * 0.5 || (sim.countries.get(a.owner)?.era ?? 1) >= 5;
    add(a.province, scout ? 2 : 1);
  }
  for (const f of sim.fleets.values()) if (who.has(f.owner)) add(f.zone, 1);
  c.map.set(country, vis);
  return vis;
}

/** Видна ли страна country армия/флот в провинции pid */
export const sees = (sim: Simulation, country: string, pid: number) => !sim.fog || visibility(sim, country).has(pid);

/** Снимок для игрока: чужие армии, флоты, бои и осады вне видимости убраны */
export function filterSnapshot(sim: Simulation, snap: Snapshot, country: string): Snapshot {
  if (!sim.fog) return snap;
  const vis = visibility(sim, country);
  const who = new Set(sharers(sim, country));
  const armies = snap.armies.filter((a) => who.has(a.owner) || vis.has(a.province));
  const ids = new Set(armies.map((a) => a.id));
  return {
    ...snap,
    armies,
    // подлодки (флот из одних подлодок) видны, только если рядом наши лёгкие корабли (фаза 4)
    fleets: snap.fleets.filter((f) => who.has(f.owner) || (vis.has(f.zone) && (!onlySubs(f) || subsSpotted(sim, who, f.zone)))),
    battles: snap.battles.filter((b) => vis.has(b.province)).map((b) => ({ ...b, attackers: b.attackers.filter((x) => ids.has(x)), defenders: b.defenders.filter((x) => ids.has(x)) })),
    sieges: snap.sieges.filter((s) => who.has(s.country) || vis.has(s.province)),
    training: snap.training.filter((t) => t.country === country),
    shipTraining: snap.shipTraining.filter((t) => t.country === country),
    // авиация: чужие эскадрильи видны, если видна их база; бомбёжки — свои и видимые
    airWings: snap.airWings.filter((w) => who.has(w.owner) || vis.has(w.base)),
    airTraining: snap.airTraining.filter((t) => t.country === country),
    bombed: Object.fromEntries(Object.entries(snap.bombed).filter(([p]) => vis.has(Number(p)) || who.has(sim.owners.get(Number(p)) ?? ''))),
    corps: snap.corps.filter((k) => who.has(k.owner)),
  };
}

/** Видят ли страны who подлодки в зоне: там или в соседней зоне есть их лёгкие корабли */
function subsSpotted(sim: Simulation, who: Set<string>, zone: number): boolean {
  const near = new Set([zone, ...sim.prov(zone).neighbors]);
  for (const f of sim.fleets.values()) if (who.has(f.owner) && f.ships.light > 0.05 && near.has(f.zone)) return true;
  return false;
}

