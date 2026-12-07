// Фаза 4 переработки (2026-12-07): типы кораблей — контры в морском бою, подлодки в тумане, блокада,
// старое сохранение флота. npx tsx tools/tests/ships.ts (npm run test:ships)
import { map, newSim, scenario, sameAfterReload } from './common';
import * as naval from '../../src/sim/naval';
import { filterSnapshot } from '../../src/sim/fog';
import { Simulation } from '../../src/sim/Simulation';
import type { ShipClass } from '../../src/data/ships';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
type Mix = Partial<Record<ShipClass, number>>;

/** Морская зона у берегов Рима (рядом с его прибрежной провинцией) */
function zoneNearRome(sim: Simulation): { zone: number; coast: number } {
  for (const [p, o] of sim.owners) {
    if (o !== 'rome' || !sim.prov(p).coastal) continue;
    const z = sim.prov(p).neighbors.find((n) => naval.isSea(sim, n));
    if (z) return { zone: z, coast: p };
  }
  throw new Error('нет зоны у Рима');
}

/** Бой двух флотов в одной зоне: средняя доля потерянных эскадр флота a и флота b */
function duel(a: Mix, b: Mix, gen = 4, runs = 10): { aLost: number; bLost: number } {
  let al = 0, bl = 0;
  const total = (m: Mix) => Object.values(m).reduce((s, x) => s + (x ?? 0), 0);
  for (let r = 0; r < runs; r++) {
    const sim = newSim();
    for (let i = 0; i < r; i++) sim.rng.next(); // разные броски
    const { zone } = zoneNearRome(sim);
    sim.declareWar('rome', 'carthage');
    const g = { line: gen, light: gen, transport: gen, sub: gen, carrier: gen };
    const fa = naval.createFleet(sim, 'rome', zone, a, g), fb = naval.createFleet(sim, 'carthage', zone, b, g);
    for (let t = 0; t < 60; t++) {
      sim.step(); sim.events = [];
      const A = sim.fleets.get(fa.id), B = sim.fleets.get(fb.id);
      if (!A || !B || A.zone !== zone || B.zone !== zone) break;
    }
    const left = (id: number) => { const f = sim.fleets.get(id); return f ? naval.fleetShips(f) : 0; };
    al += 1 - left(fa.id) / total(a); bl += 1 - left(fb.id) / total(b);
  }
  return { aLost: al / runs, bLost: bl / runs };
}

// ---- 1. контры в морском бою ----
{
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  // лёгкие (6 × 75з) и линейные (4 × 140з) — флоты примерно одной цены
  const light = duel({ light: 6 }, { sub: 6 }), line = duel({ line: 4 }, { sub: 6 });
  console.log(`   против 6 подлодок: 6 лёгких теряют ${pct(light.aLost)} и топят ${pct(light.bLost)}; 4 линейных теряют ${pct(line.aLost)} и топят ${pct(line.bLost)}`);
  ok('лёгкие корабли охотятся на подлодки лучше линейных', light.bLost / Math.max(0.01, light.aLost) > line.bLost / Math.max(0.01, line.aLost));
  const st = duel({ sub: 3 }, { transport: 6 });
  console.log(`   3 подлодки против 6 транспортов: теряют ${pct(st.aLost)}, топят ${pct(st.bLost)}`);
  ok('подлодки топят транспорты почти без потерь (транспорты быстро бегут)', st.bLost > 0.2 && st.aLost < st.bLost / 3);
  const ll = duel({ line: 5 }, { light: 5 });
  console.log(`   5 линейных против 5 лёгких: теряют ${pct(ll.aLost)}, топят ${pct(ll.bLost)}`);
  ok('в линейном бою линейные сильнее лёгких', ll.bLost > ll.aLost * 1.5);
}

// ---- 2. подлодки невидимы в тумане без наших лёгких кораблей рядом ----
{
  const sim = newSim(['rome']);
  sim.fog = true;
  const { zone } = zoneNearRome(sim);
  const subs = naval.createFleet(sim, 'carthage', zone, { sub: 2 }, { sub: 4 });
  const seen = (s: Simulation) => filterSnapshot(s, s.snapshot(), 'rome').fleets.some((f) => f.id === subs.id);
  ok('флот из подлодок у берега Рима не виден', !seen(sim));
  naval.createFleet(sim, 'carthage', zone, { line: 1 }, { line: 4 });
  ok('…но обычный флот там же виден', filterSnapshot(sim, sim.snapshot(), 'rome').fleets.some((f) => f.owner === 'carthage' && f.ships.line > 0));
  naval.createFleet(sim, 'rome', zone, { light: 1 }, { light: 4 });
  ok('с нашими лёгкими кораблями рядом подлодки видны', seen(sim));
}

// ---- 3. блокада подлодками снимается только лёгкими кораблями (правило блокады, без боя) ----
{
  const sim = newSim();
  const { zone, coast } = zoneNearRome(sim);
  sim.declareWar('rome', 'carthage');
  const subs = naval.createFleet(sim, 'carthage', zone, { sub: 1 }, { sub: 4 });
  const line = naval.createFleet(sim, 'rome', zone, { line: 2 }, { line: 4 });
  const light = naval.createFleet(sim, 'rome', zone, { light: 2 }, { light: 4 });
  const trans = naval.createFleet(sim, 'carthage', zone, { transport: 3 }, { transport: 4 });
  ok('подлодки блокируют берег', naval.blockades(sim, 'rome', [subs]));
  ok('одни транспорты врага берег не блокируют', !naval.blockades(sim, 'rome', [trans]));
  ok('наши линейные не снимают блокаду подлодками', naval.blockades(sim, 'rome', [subs, line]));
  ok('наши лёгкие снимают блокаду подлодками', !naval.blockades(sim, 'rome', [subs, light]));
  ok('в игре подлодки у берега дают блокаду', (() => { sim.fleets.delete(line.id); sim.fleets.delete(light.id); for (let i = 0; i < 12; i++) { sim.step(); sim.events = []; } return sim.blockaded.has(coast); })());
}

// ---- 4. старое сохранение флота (число эскадр) ----
{
  const sim = newSim(['rome']);
  const cap = sim.capitals.get('rome')!;
  const a = [...sim.armies.values()].find((x) => x.owner === 'rome')!;
  const f = naval.createFleet(sim, 'rome', cap, { transport: 5 }, {});
  naval.embark(sim, 'rome', a.id, f.id);
  const save = JSON.parse(JSON.stringify(sim.toSave()));
  for (const x of save.fleets) { x.ships = 6; x.gen = 1; }
  for (const t of save.shipTraining ?? []) delete t.cls;
  const back = Simulation.fromSave(map, scenario, { version: 1, name: 'old', savedAt: '', scenarioId: 'x', year: 0, players: {}, sim: save });
  const g = back.fleets.get(f.id)!;
  ok('старый флот стал линейными кораблями', g.ships.line === 6);
  ok('армии на борту старого флота хватает транспортов', naval.capacity(g) >= naval.cargoMen(g));
  for (let i = 0; i < 24; i++) back.step();
  ok('мир со старым флотом идёт', back.fleets.has(f.id));
  ok('сохранение → продолжение совпадает', sameAfterReload(sim));
}
