// Десант ИИ (sim/landingAI.ts): Египет воюет с Сабой (сухопутной границы нет) — строит транспорты,
// грузит армию и высаживается. npx tsx tools/tests/ailanding.ts
import { newSim, sameAfterReload } from './common';
import { landingEnemy } from '../../src/sim/landingAI';

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}`); if (!cond) fails++; };

const sim = newSim();
for (let i = 0; i < 48; i++) sim.step();
sim.declareWar('egypt', 'saba');
const eg = sim.countries.get('egypt')!;
eg.gold += 2000; eg.production += 800;
sim.createArmy('egypt', sim.capitals.get('egypt')!, { inf: 6000, cav: 2000 });
ok('Саба — заморский враг Египта', landingEnemy(sim, 'egypt') === 'saba');
ok('у Сабы нет заморского врага сильнее её (десант не готовит)', landingEnemy(sim, 'saba') === null);
let landed = 0, firstAt = -1;
for (let t = 0; t < 48 * 4; t++) {
  sim.step();
  for (const e of sim.events) if (e.kind === 'landed' && e.owner === 'egypt') { landed += e.men; if (firstAt < 0) firstAt = t; }
  sim.events = [];
}
console.log(`   высажено ${landed} чел., первая высадка на тике ${firstAt}`);
ok('Египет высадил десант за 4 года', landed >= 1000);
ok('транспорты построены', [...sim.fleets.values()].some((f) => f.owner === 'egypt' && f.ships.transport > 0));
ok('сохранение → продолжение совпадает (мир с десантом)', sameAfterReload(sim, 48));
console.log(fails ? `ПРОВАЛОВ: ${fails}` : 'всё OK');
process.exit(fails ? 1 : 0);
