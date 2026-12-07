// Правки по плейтесту 5 (2026-11-27): мятежная земля, снабжение дома, мобилизация без «бегунов по 1к»,
// наступление после взятия цели, конференция отдаёт занятое. npm run test:fixes5
import { newSim, sameAfterReload } from './common';
import * as command from '../../src/sim/command';
import { startConference, act, current } from '../../src/sim/conference';
import { supplyStep } from '../../src/sim/supply';
import { unrestStep } from '../../src/sim/unrest';
import { totalMen } from '../../src/sim/battle';
import { REBELS } from '../../src/data/unrest';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const step = (sim: ReturnType<typeof newSim>, n: number) => { for (let i = 0; i < n; i++) { sim.step(); sim.events = []; } };

// ---- 1. землю, которую держат мятежники, чужая страна не забирает ----
{
  const sim = newSim(['rome']);
  const p = [...sim.owners].find(([pp, o]) => o === 'rome' && pp !== sim.capitals.get('rome'))![0];
  sim.setController(p, REBELS);
  const other = [...sim.countries.keys()].find((c) => c !== 'rome' && c !== REBELS && !sim.atWar(c, 'rome'))!;
  ok('чужая страна не может войти на нашу мятежную землю', !sim.canEnter(other, p));
  ok('хозяин может', sim.canEnter('rome', p));
  // старое сохранение: провинцию держит страна, не воюющая с хозяином — страховка возвращает её
  sim.setController(p, other);
  unrestStep(sim);
  ok('страховка вернула контроль хозяину', sim.controller(p) === 'rome');
}

// ---- 2. снабжение на своей земле мягче ----
{
  const sim = newSim(['rome']);
  const cap = sim.capitals.get('rome')!;
  const a = sim.createArmy('rome', cap, { inf: 200000 });
  const before = totalMen(a);
  supplyStep(sim);
  const lost = 1 - totalMen(a) / before;
  console.log('   200 тыс. в столице: потери за проверку', (lost * 100).toFixed(2) + '%');
  ok('дома потери не больше 1% за проверку', lost <= 0.0101);
}

// ---- 3. мобилизация: отряды собираются в городе, а не бегут по одному ----
{
  const sim = newSim(['rome']);
  const rome = sim.countries.get('rome')!;
  rome.gold = 50000; rome.production = 50000; rome.manpower = 300000;
  const cap = sim.capitals.get('rome')!;
  const far = [...sim.owners].filter(([p, o]) => o === 'rome' && p !== cap && !sim.isCity(p)).map(([p]) => p).pop()!;
  const main = sim.createArmy('rome', far, { inf: 10000 });
  const k = command.createCorps(sim, 'rome', [main.id])!;
  command.setTemplate(sim, 'rome', k.id, { inf: 19, cav: 0, ranged: 0 }, true);
  let smallWalking = 0;
  for (let i = 0; i < 200; i++) {
    sim.step(); sim.events = [];
    for (const id of k.armies) { const a = sim.armies.get(id); if (a && a.path.length && totalMen(a) <= 1000) smallWalking++; }
  }
  const men = k.armies.reduce((s, id) => s + (sim.armies.get(id) ? totalMen(sim.armies.get(id)!) : 0), 0);
  console.log('   корпус:', k.armies.length, 'армий,', Math.round(men), 'чел.; тиков, когда шли армии по 1к:', smallWalking);
  ok('пополнение пришло', men > 10000 + 3000);
  ok('армии по 1000 не бегают', smallWalking === 0);
}

// ---- 4. наступление: цель взята — корпус наступает дальше, а не встаёт в оборону ----
{
  const sim = newSim(['rome']);
  sim.declareWar('rome', 'carthage');
  const target = [...sim.owners].find(([p, o]) => o === 'carthage' && p !== sim.capitals.get('carthage'))![0];
  const a = sim.createArmy('rome', target, { inf: 30000 });
  const k = command.createCorps(sim, 'rome', [a.id])!;
  command.setOrder(sim, 'rome', k.id, { kind: 'attack', target });
  sim.setController(target, 'rome');
  step(sim, 8);
  ok('после взятия цели — фронт «наступать» против Карфагена', k.order.kind === 'front' && k.order.enemy === 'carthage' && k.order.advance);
  // мир — наступление на землю бывшего врага снимается, надпись «нет пути» не висит
  const t2 = [...sim.owners].find(([p, o]) => o === 'carthage' && sim.controller(p) === 'carthage')![0];
  command.setOrder(sim, 'rome', k.id, { kind: 'attack', target: t2 });
  sim.makePeace('rome', 'carthage', []);
  step(sim, 8);
  ok('после мира приказ наступления снят', k.order.kind === 'none' && !k.stuck);
}

// ---- 5. конференция: занятое победителем, но не взятое за очки, всё равно отходит ему ----
{
  const sim = newSim(['rome']);
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  const all = [...sim.owners].filter(([, c]) => c === 'carthage').map(([p]) => p);
  const occ = all.slice(0, 6);
  for (const p of occ) sim.setController(p, 'rome');
  startConference(sim, 'carthage');
  while (sim.conference && current(sim) === 'rome') act(sim, 'rome', { kind: 'pass' }); // ничего не берём сами
  ok('занятые нами провинции отошли нам', occ.every((p) => sim.owners.get(p) === 'rome'));
  ok('детерминизм', sameAfterReload(sim, 48 * 2));
}
