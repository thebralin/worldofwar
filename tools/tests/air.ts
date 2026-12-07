// Фаза 5 переработки (2026-12-07): авиация — поддержка в бою, борьба за небо, ПВО, бомбардировки,
// потеря базы, сохранения. npx tsx tools/tests/air.ts (npm run test:air)
import { map, newSim, scenario, sameAfterReload } from './common';
import * as air from '../../src/sim/air';
import { forecast } from '../../src/sim/battle';
import { Rng } from '../../src/sim/rng';
import { ZERO_MODS } from '../../src/data/tech';
import { fillClasses } from '../../src/data/units';
import { Simulation } from '../../src/sim/Simulation';
import type { Army, UnitClass } from '../../src/data/types';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const army = (id: number, owner: string, inf: number): Army => ({
  id, owner, province: 1, men: fillClasses({ inf }, 0), morale: 1, exp: 0, gen: fillClasses({}, 1),
  path: [], progress: 0, stepTicks: 0, inBattle: 0, crossed: false, name: 'x',
});

// ---- 1. прибавка от авиации в бою ----
{
  const base = forecast([army(1, 'a', 10000)], [army(2, 'b', 10000)], 4, 'plains', new Rng(3), 200);
  const withAir = forecast([army(1, 'a', 10000)], [army(2, 'b', 10000)], 4, 'plains', new Rng(3), 200, { mods: ZERO_MODS, fort: 0, air: 0.3 });
  console.log(`   равные армии: победа атакующего ${pct(base.winChance)}, с авиацией +30% — ${pct(withAir.winChance)}`);
  ok('поддержка с воздуха повышает шанс победы', withAir.winChance > base.winChance + 0.15);
}

/** Город Карфагена и ближайший к нему город Рима */
function front(sim: Simulation): { target: number; base: number } {
  const romeCities = [...sim.owners].filter(([p, o]) => o === 'rome' && sim.isCity(p)).map(([p]) => p);
  let best = { target: 0, base: 0, d: Infinity };
  for (const [p, o] of sim.owners) {
    if (o !== 'carthage' || !sim.isCity(p)) continue;
    for (const r of romeCities) { const d = air.dist(sim, p, r); if (d < best.d) best = { target: p, base: r, d }; }
  }
  return best;
}

/** Бой в городе Карфагена; Рим с эскадрильями поддержки. Возвращает прибавку Рима после расчёта авиации */
function cover(opts: { romeSup: number; carFig?: number; carAA?: boolean }): { cover: number; sim: Simulation } {
  const sim = newSim(['rome', 'carthage']);
  const { target, base } = front(sim);
  sim.declareWar('rome', 'carthage');
  sim.buildings.set(base, [...(sim.buildings.get(base) ?? []), 'airfield']);
  const capC = sim.capitals.get('carthage')!;
  sim.buildings.set(capC, [...(sim.buildings.get(capC) ?? []), 'airfield']);
  for (const a of [...sim.armies.values()]) if (a.province === target) sim.armies.delete(a.id);
  const ra = sim.createArmy('rome', target, { inf: 30000 }), ca = sim.createArmy('carthage', target, { inf: 30000 });
  ra.gen = fillClasses({}, 4); ca.gen = fillClasses({}, 4);
  if (opts.carAA) { ca.men = fillClasses({ inf: 20000, pike: 10000 } as Partial<Record<UnitClass, number>>, 0); ca.gen.pike = 5; }
  for (let i = 0; i < opts.romeSup; i++) air.createWing(sim, 'rome', base, 4).mission = 'support';
  for (let i = 0; i < (opts.carFig ?? 0); i++) { const w = air.createWing(sim, 'carthage', capC, 4); w.mission = 'superiority'; }
  for (let t = 0; t < 8; t++) { sim.step(); sim.events = []; }
  return { cover: air.airBonus(sim, 'rome', target), sim };
}

// ---- 2. поддержка, истребители врага, ПВО ----
{
  const plain = cover({ romeSup: 3 });
  const contested = cover({ romeSup: 3, carFig: 3 });
  const aa = cover({ romeSup: 3, carAA: true });
  console.log(`   3 эскадрильи поддержки: +${pct(plain.cover)}; против 3 истребителей: +${pct(contested.cover)}; против ПВО: +${pct(aa.cover)}`);
  ok('авиация даёт прибавку в бою', plain.cover > 0.05);
  ok('прибавка ограничена потолком', plain.cover <= 0.35 + 1e-9);
  ok('вражеские истребители урезают поддержку', contested.cover < plain.cover * 0.8);
  ok('ПВО (противодействие V+) урезает поддержку', aa.cover < plain.cover * 0.8);
  const { target } = front(plain.sim);
  const b = plain.sim.sideBonus('rome', target, false);
  ok('бонус доходит до боя (sideBonus.air)', (b.air ?? 0) > 0);
  ok('сохранение → продолжение совпадает (авиация в бою)', sameAfterReload(plain.sim, 48 * 3));
}

// ---- 3. бомбардировка: доход города ниже ----
{
  const sim = newSim(['rome', 'carthage']);
  const { target, base } = front(sim);
  sim.declareWar('rome', 'carthage');
  sim.buildings.set(base, [...(sim.buildings.get(base) ?? []), 'airfield']);
  const before = sim.provinceIncome(target).gold;
  const orders = [0, 1, 2].map(() => air.setMission(sim, 'rome', air.createWing(sim, 'rome', base, 4).id, 'bomb', target));
  ok('приказ бомбить город в радиусе', orders.every(Boolean));
  let event = false;
  for (let t = 0; t < 8; t++) { sim.step(); if (sim.events.some((e) => e.kind === 'bombed' && e.province === target)) event = true; sim.events = []; }
  const after = sim.provinceIncome(target).gold;
  console.log(`   золото бомбимого города: ${before.toFixed(2)} → ${after.toFixed(2)}`);
  ok('город бомбят', sim.bombed.has(target) && event);
  ok('доход бомбимого города падает', after < before * 0.85);
}

// ---- 4. потеря базы: перелёт на другой аэродром или гибель ----
{
  const sim = newSim(['rome']);
  const cities = [...sim.owners].filter(([p, o]) => o === 'rome' && sim.isCity(p)).map(([p]) => p);
  const [b1, b2] = cities;
  sim.buildings.set(b1, [...(sim.buildings.get(b1) ?? []), 'airfield']);
  sim.buildings.set(b2, [...(sim.buildings.get(b2) ?? []), 'airfield']);
  const w = air.createWing(sim, 'rome', b1, 2);
  sim.buildings.set(b1, (sim.buildings.get(b1) ?? []).filter((x) => x !== 'airfield'));
  for (let t = 0; t < 8; t++) { sim.step(); sim.events = []; }
  ok('без аэродрома эскадрилья перелетает на другой', sim.airWings.get(w.id)?.base === b2);
  sim.buildings.set(b2, (sim.buildings.get(b2) ?? []).filter((x) => x !== 'airfield'));
  let lost = false;
  for (let t = 0; t < 8; t++) { sim.step(); if (sim.events.some((e) => e.kind === 'airLost')) lost = true; sim.events = []; }
  ok('без аэродромов эскадрилья потеряна', !sim.airWings.has(w.id) && lost);
}

// ---- 5. технология, постройка аэродрома и эскадрильи ----
{
  const sim = newSim(['rome']);
  const c = sim.countries.get('rome')!;
  const cap = sim.capitals.get('rome')!;
  ok('до технологии аэродром не строится', !!sim.buildBlock('rome', cap, 'airfield'));
  c.era = 4; sim.setResearch('rome', 'balloons'); c.science = 1e9; sim.step(); sim.events = [];
  ok('Воздухоплавание открывает авиацию I', c.airGen === 1);
  c.gold = 1e5; c.production = 1e5;
  ok('аэродром строится', sim.build('rome', cap, 'airfield'));
  for (let t = 0; t < 60 && !sim.buildings.get(cap)?.includes('airfield'); t++) { sim.step(); sim.events = []; }
  ok('аэродром построен', !!sim.buildings.get(cap)?.includes('airfield'));
  ok('эскадрилья заказана', air.buildAir(sim, 'rome', cap));
  for (let t = 0; t < 40; t++) { sim.step(); sim.events = []; }
  const ws = air.wingsOf(sim, 'rome');
  ok('эскадрилья построена', ws.length === 1 && ws[0].gen === 1);
  const up0 = c.upkeep;
  air.disband(sim, 'rome', ws[0].id);
  ok('расформирование снижает содержание', c.upkeep < up0);
}

// ---- 6. старое сохранение без авиации ----
{
  const sim = newSim(['rome']);
  const save = JSON.parse(JSON.stringify(sim.toSave()));
  for (const k of ['airWings', 'airTraining', 'airIds', 'airCounter', 'airCover', 'bombed']) delete save[k];
  for (const c of save.countries) { delete c.airGen; if (c.id === 'rome') c.techs.push('aviation'); }
  const back = Simulation.fromSave(map, scenario, { version: 1, name: 'old', savedAt: '', scenarioId: 'x', year: 0, players: {}, sim: save });
  ok('старое сохранение: поколение авиации по технологиям', back.countries.get('rome')!.airGen === 2);
  for (let i = 0; i < 24; i++) back.step();
  ok('мир из старого сохранения идёт', back.airWings.size === 0);
}

// ---- 7. ИИ в эпоху IV строит авиацию и воюет ею ----
{
  const sim = newSim();
  for (const c of sim.countries.values()) { for (const t of ['balloons', 'aviation']) if (!c.techs.includes(t)) c.techs.push(t); c.airGen = 2; c.gold += 3000; c.production += 1500; }
  sim.recomputeIncome();
  // война объявляется явно: проверяем авиацию на войне, а не то, начнут ли ИИ войну за 4 года
  sim.declareWar('rome', 'carthage');
  let built = 0, missions = 0;
  for (let t = 0; t < 48 * 4; t++) {
    sim.step(); sim.events = [];
    if (t % 24 === 0) missions = Math.max(missions, [...sim.airWings.values()].filter((w) => w.mission !== 'idle').length);
  }
  built = sim.airWings.size;
  const fields = [...sim.buildings.values()].filter((l) => l.includes('airfield')).length;
  console.log(`   ИИ за 4 года: аэродромов ${fields}, эскадрилий ${built}, на заданиях до ${missions}`);
  ok('ИИ строит аэродромы и эскадрильи', fields > 3 && built > 3);
  ok('ИИ посылает авиацию на задания в войну', missions > 0);
  ok('сохранение → продолжение совпадает (мир с авиацией)', sameAfterReload(sim, 48 * 2));
}
