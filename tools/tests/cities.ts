// Города и колонизация: основание города, разграбление, расширение и колония. npx tsx tools/tests/cities.ts
import { newSim } from './common';
import { foundBlock, foundCity, sack, sackBlock } from '../../src/sim/cities';
import { queueSettle, recruitColonial } from '../../src/sim/colonies';

const sim = newSim(['rome', 'gauls']);
const rome = sim.countries.get('rome')!;
rome.gold = 50000; rome.production = 50000; rome.manpower = 500000;
const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
// тест о городах и колониях, а не о войне: Рим и Галлию не трогают (иначе исход зависит от случайностей мира)
// (кроме войны Рима с Карфагеном — её объявляет раздел о разграблении)
const mine = (c: string) => c === 'rome' || c === 'gauls';
const peace = () => { sim.wars = sim.wars.filter((w) => (!mine(w.a) && !mine(w.b)) || [w.a, w.b].sort().join() === 'carthage,rome'); };
const step = (n: number) => { for (let i = 0; i < n; i++) { peace(); sim.step(); } sim.events = []; };

// ---- 1. основание города (у Рима почти все провинции — города, берём Галлию) ----
const gauls = sim.countries.get('gauls')!;
gauls.gold = 5000; gauls.production = 5000; gauls.manpower = 50000; gauls.techs.push('city_planning');
const romeProvs = [...sim.owners].filter(([, c]) => c === 'rome').map(([p]) => p);
const spot = [...sim.owners].filter(([, c]) => c === 'gauls').map(([p]) => p).find((p) => !foundBlock(sim, 'gauls', p));
console.log('место для города:', spot && sim.prov(spot).name);
ok('есть место для города', !!spot);
if (spot) {
  ok('закладка принята', foundCity(sim, 'gauls', spot));
  ok('рядом второй не заложить', !!foundBlock(sim, 'gauls', sim.prov(spot).neighbors.find((n) => sim.owners.get(n) === 'gauls') ?? spot));
  step(100);
  ok('город основан и это Поселение', sim.isCity(spot) && sim.cityLevel.get(spot) === 1);
}

// ---- 2. разграбление: занимаем город Карфагена силой ----
sim.declareWar('rome', 'carthage');
const cart = [...sim.cities].find((p) => sim.owners.get(p) === 'carthage' && sim.capitals.get('carthage') !== p)!;
const a = sim.createArmy('rome', cart, { inf: 30000 });
for (const x of [...sim.armies.values()]) if (x.owner === 'carthage' && x.province === cart) sim.armies.delete(x.id);
step(80);
console.log('контроль', sim.prov(cart).name, sim.controller(cart));
const lvl0 = sim.cityLevel.get(cart)!;
const gold0 = rome.gold;
console.log('грабёж:', sackBlock(sim, 'rome', cart) ?? 'можно');
ok('разграблен', sack(sim, 'rome', cart));
ok('уровень упал', (sim.cityLevel.get(cart) ?? 0) === Math.max(1, lvl0 - 1));
ok('золото получено', rome.gold > gold0);
ok('повторно грабить нельзя', !!sackBlock(sim, 'rome', cart));
sim.armies.delete(a.id);

// ---- 3. расширение и колония ----
const neutral = (p: number) => !sim.owners.has(p) && !sim.prov(p).sea;
// расширение: ничейная провинция рядом с нашей
let near = 0;
for (const p of romeProvs) for (const n of sim.prov(p).neighbors) if (n <= sim.map.landCount && neutral(n)) near = n;
// колония: ничейная провинция, у которой все соседи ничейные
let far = 0;
for (let p = 1; p <= sim.map.landCount && !far; p++) if (neutral(p) && sim.prov(p).neighbors.every((n) => n > sim.map.landCount || neutral(n))) far = p;
console.log('расширение →', near && sim.prov(near).name, '; колония →', far && sim.prov(far).name);
if (near) {
  // освоение без войск: очередь (решение 2026-11-20)
  const nb = sim.createArmy('rome', near, { inf: 2000 });
  step(40);
  ok('армия соседнюю землю не осваивает', !sim.owners.has(near));
  sim.armies.delete(nb.id);
  const gold1 = rome.gold;
  queueSettle(sim, 'rome', [near]);
  ok('провинция в очереди', (sim.settleQueue.get('rome') ?? []).includes(near));
  step(10);
  // за 10 тиков пришёл доход — плата должна быть видна на его фоне
  ok('плата списывается постепенно', rome.gold < gold1 + rome.income.gold * 10 / sim.ticksPerYear && sim.owners.get(near) === undefined);
  step(30);
  ok('расширение: провинция наша и не колония', sim.owners.get(near) === 'rome' && !sim.colonies.has(near));
  ok('очередь пуста', !sim.settleQueue.has('rome'));
}
// цепочка: провинция за ничейной соседней — тоже в очередь, освоится второй
{
  let a1 = 0, a2 = 0;
  for (const [p, o] of sim.owners) {
    if (o !== 'rome' || a2) continue;
    for (const n of sim.prov(p).neighbors) {
      if (n > sim.map.landCount || !neutral(n)) continue;
      const n2 = sim.prov(n).neighbors.find((m) => m <= sim.map.landCount && neutral(m) && !sim.prov(m).neighbors.some((x) => sim.owners.get(x) === 'rome'));
      if (n2) { a1 = n; a2 = n2; break; }
    }
  }
  if (a1) {
    queueSettle(sim, 'rome', [a2, a1]);
    ok('цепочка поставлена в очередь', (sim.settleQueue.get('rome') ?? []).length === 2);
    step(60);
    ok('цепочка освоена', sim.owners.get(a1) === 'rome' && sim.owners.get(a2) === 'rome');
    // автопоселение: дальняя от городов освоенная земля получает закладку
    const auto = [...sim.founding.values()].filter((f) => f.auto && f.country === 'rome');
    console.log('автопоселений:', auto.length);
  }
}
if (far) {
  const b = sim.createArmy('rome', far, { inf: 2000 });
  step(80);
  ok('без технологии колонии нет', !sim.owners.has(far) && !!sim.sieges.get(far)?.note);
  rome.techs.push('colonization');
  step(80);
  ok('с технологией — колония', sim.owners.get(far) === 'rome' && sim.colonies.has(far));
  ok('колония не даёт людей', sim.provinceIncome(far).manpower === 0);
  // колониальная пехота (армию-основателя убираем: в далёкой колонии мало снабжения, она бы таяла и путала счёт)
  sim.armies.delete(b.id);
  const men0 = [...sim.armies.values()].filter((x) => x.owner === 'rome' && x.province === far).reduce((s, x) => s + x.men.inf, 0);
  ok('колониальная пехота нанята', recruitColonial(sim, 'rome', far, 2));
  step(40);
  const men1 = [...sim.armies.values()].filter((x) => x.owner === 'rome' && x.province === far).reduce((s, x) => s + x.men.inf, 0);
  ok('колониальные отряды по 600 чел.', men1 - men0 === 1200);
  // колония без связи по суше: 80 лет и «Пароходы»
  sim.colonyYears.set(far, 79);
  step(48);
  ok('без «Пароходов» колонией и остаётся', sim.colonies.has(far));
  rome.techs.push('steamships');
  step(48);
  ok('с «Пароходами» через 80 лет — своя земля', !sim.colonies.has(far) && sim.owners.get(far) === 'rome');
  void b;
}
