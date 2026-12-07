// Корпуса: объединение армий, корпус, мобилизация, фронт с наступлением, осада региона. npx tsx tools/tests/corps.ts
import { newSim, sameAfterReload } from './common';
import * as command from '../../src/sim/command';
import { totalMen } from '../../src/sim/battle';
import { findPath } from '../../src/sim/path';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const sim = newSim(['rome']); // Римом «играет человек» — его ИИ не ведёт
const step = (n: number) => { for (let i = 0; i < n; i++) sim.step(); sim.events = []; };
const rome = sim.countries.get('rome')!;
rome.gold = 20000; rome.production = 20000; rome.manpower = 300000;
const cap = sim.capitals.get('rome')!;
const romeProvs = [...sim.owners].filter(([, c]) => c === 'rome').map(([p]) => p);

// ---- 1. объединение армий из разных провинций ----
const far = romeProvs.find((p) => p !== cap && sim.prov(cap).neighbors.includes(p)) ?? romeProvs[1];
const a1 = sim.createArmy('rome', cap, { inf: 3000 });
const a2 = sim.createArmy('rome', far, { inf: 2000 });
const mainId = [...sim.armies.values()].filter((a) => a.owner === 'rome' && a.province === cap).sort((x, y) => totalMen(y) - totalMen(x))[0].id;
ok('приказ объединить принят', command.mergeArmies(sim, 'rome', [mainId, a1.id, a2.id]));
step(60);
const left = [mainId, a1.id, a2.id].filter((id) => sim.armies.has(id));
ok('армии слились в одну', left.length === 1);
const main = sim.armies.get(left[0])!;
console.log('   армия', main.name, totalMen(main), 'чел. в', sim.prov(main.province).name);

// ---- 2. корпус и мобилизация ----
const k = command.createCorps(sim, 'rome', [main.id])!;
ok('корпус создан', !!k && k.armies.includes(main.id));
const before = totalMen(main);
command.setTemplate(sim, 'rome', k.id, { inf: k.template.inf + 4, cav: k.template.cav, ranged: k.template.ranged }, true);
let queued = 0;
for (let i = 0; i < 150; i++) { sim.step(); sim.events = []; queued = Math.max(queued, sim.training.filter((t) => t.corps === k.id).length); }
const corpsMen = k.armies.map((id) => sim.armies.get(id)).reduce((s, a) => s + (a ? totalMen(a) : 0), 0);
console.log('   корпус:', k.armies.length, 'армий,', Math.round(corpsMen), 'чел.; было', Math.round(before), '; в обучении одновременно до', queued, '; note:', k.note ?? '—');
ok('мобилизация заказала обучение', queued > 0);
ok('мобилизация пополнила корпус', corpsMen >= before + 3000);
command.setTemplate(sim, 'rome', k.id, k.template, false);

// ---- 3. фронт против Карфагена с наступлением ----
sim.declareWar('rome', 'carthage');
// перебросим корпус к Карфагену: поставим армию рядом с его землёй
let border = 0;
for (const [p, c] of sim.owners) if (c === 'carthage' && !sim.isCity(p)) { const n = sim.prov(p).neighbors.find((x) => x <= sim.map.landCount && !sim.owners.has(x)); if (n) { border = n; break; } }
const big = sim.createArmy('rome', border || cap, { inf: 40000, cav: 8000 });
command.corpsAdd(sim, 'rome', k.id, [big.id]);
// ничейная провинция на границе — колонизуем мгновенно, чтобы была «наша» линия
if (border) { sim.setOwner(border, 'rome'); sim.recomputeIncome(); }
const carthBefore = [...sim.owners].filter(([p, c]) => c === 'carthage' && sim.controller(p) === 'carthage').length;
ok('приказ фронта принят', command.setOrder(sim, 'rome', k.id, { kind: 'front', enemy: 'carthage', advance: true }));
step(48 * 3);
const carthAfter = [...sim.owners].filter(([p, c]) => c === 'carthage' && sim.controller(p) === 'carthage').length;
console.log('   Карфаген держит провинций:', carthBefore, '→', carthAfter, '; линия фронта', k.line?.length ?? 0);
ok('фронт продвинулся (Карфаген потерял провинции)', carthAfter < carthBefore || !sim.countries.get('carthage')!.alive);

// ---- 4. осада региона ----
// недостижимый город (дорогу преграждает Нумидия) — корпус сообщает, что пути нет
const blocked = [...sim.cities].find((p) => sim.owners.get(p) === 'carthage' && sim.prov(p).name.includes('Новый'));
if (blocked && sim.atWar('rome', 'carthage') && sim.controller(blocked) === 'carthage') {
  command.setOrder(sim, 'rome', k.id, { kind: 'siege', city: blocked });
  for (const id of k.armies) { const a = sim.armies.get(id); if (a) a.manualUntil = 0; }
  step(12);
  console.log('   недостижимый', sim.prov(blocked).name, '→', k.stuck ?? 'идём');
}
// достижимый город Карфагена: путь по суше есть
const city = [...sim.cities].find((p) => sim.owners.get(p) === 'carthage' && sim.controller(p) === 'carthage'
  && [...sim.armies.values()].some((a) => k.armies.includes(a.id) && findPath(sim.map, a.province, p, (q) => sim.canEnter('rome', q), (x, y) => sim.moveTicks(a, x, y))));
if (city && sim.atWar('rome', 'carthage')) {
  ok('приказ осадить регион принят', command.setOrder(sim, 'rome', k.id, { kind: 'siege', city }));
  step(48 * 3);
  console.log('   город', sim.prov(city).name, '— контроль', sim.controller(city), '; приказ корпуса', k.order.kind);
  ok('город взят (или корпус перешёл к обороне)', sim.controller(city) === 'rome' || k.order.kind === 'defend');
} else console.log('   (город для осады не найден — Карфаген уже пал)');

// ---- 5. детерминизм с корпусами ----
ok('сохранение → продолжение совпадает', sameAfterReload(sim, 48 * 3));
