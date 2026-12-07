// Морской десант: Рим строит флот, грузит легион и высаживается у Карфагена. npx tsx tools/tests/landing.ts
import { newSim, runYears } from './common';
import * as naval from '../../src/sim/naval';

const sim = newSim(['rome']);
runYears(sim, 2);
const cap = sim.capitals.get('rome')!;
const f = naval.createFleet(sim, 'rome', cap, 6, 1);
const a = [...sim.armies.values()].find((x) => x.owner === 'rome')!;
a.province = cap; a.path = [];
console.log('погрузка', naval.embark(sim, 'rome', a.id, f.id), 'на борту', naval.cargoMen(f));
sim.declareWar('rome', 'carthage');
const target = [...sim.owners].find(([p, o]) => o === 'carthage' && sim.prov(p).coastal && sim.isCity(p))![0];
console.log('цель', sim.prov(target).name, 'приказ', sim.fleetMove('rome', f.id, target));
for (let i = 0; i < 400; i++) {
  sim.step();
  for (const e of sim.events) if (e.kind === 'landed' || e.kind === 'fleetDestroyed') console.log('тик', i, JSON.stringify(e));
  sim.events = [];
  const g = sim.fleets.get(f.id);
  if (!g) { console.log('ПРОВАЛ: флот потерян'); process.exit(1); }
  if (!g.cargo.length) { console.log('OK: высадка, армия Рима в', sim.prov(target).name, sim.armiesAt(target).some((x) => x.owner === 'rome')); process.exit(0); }
}
console.log('ПРОВАЛ: не доплыли'); process.exit(1);
