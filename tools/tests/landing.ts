// Морской десант: Рим строит флот, грузит легион и высаживается у Карфагена. npx tsx tools/tests/landing.ts
import { newSim, runYears } from './common';
import * as naval from '../../src/sim/naval';

const sim = newSim(['rome']);
runYears(sim, 2);
const cap = sim.capitals.get('rome')!;
const a = [...sim.armies.values()].find((x) => x.owner === 'rome')!;
a.province = cap; a.path = [];
// без транспортов армия не садится (фаза 4: армии везут только транспорты)
const warOnly = naval.createFleet(sim, 'rome', cap, { line: 3 }, {});
if (naval.embark(sim, 'rome', a.id, warOnly.id)) { console.log('ПРОВАЛ: армия села на линейные корабли'); process.exit(1); }
sim.fleets.delete(warOnly.id);
const f = naval.createFleet(sim, 'rome', cap, { line: 2, transport: 5 }, {});
const ok = naval.embark(sim, 'rome', a.id, f.id);
console.log('погрузка', ok, 'на борту', naval.cargoMen(f), 'из', naval.capacity(f));
if (!ok) { console.log('ПРОВАЛ: не погрузились на транспорты'); process.exit(1); }
sim.declareWar('rome', 'carthage');
const target = [...sim.owners].find(([p, o]) => o === 'carthage' && sim.prov(p).coastal && sim.isCity(p))![0];
console.log('цель', sim.prov(target).name, 'приказ', sim.fleetMove('rome', f.id, target));
for (let i = 0; i < 400; i++) {
  sim.step();
  for (const e of sim.events) if (e.kind === 'landed' || e.kind === 'fleetDestroyed') console.log('тик', i, JSON.stringify(e));
  sim.events = [];
  const g = sim.fleets.get(f.id);
  if (!g) { console.log('ПРОВАЛ: флот потерян'); process.exit(1); }
  if (!g.cargo.length) {
    const there = sim.armiesAt(target).some((x) => x.owner === 'rome');
    console.log(there ? 'OK: высадка, армия Рима в' : 'ПРОВАЛ: высадка, армии нет в', sim.prov(target).name);
    process.exit(there ? 0 : 1);
  }
}
console.log('ПРОВАЛ: не доплыли'); process.exit(1);
