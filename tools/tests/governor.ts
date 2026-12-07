// Очередь построек, губернатор, «построить во всех городах» (sim/governor.ts). npx tsx tools/tests/governor.ts
import { newSim, sameAfterReload } from './common';
import { buildAll, queueBlock, queueBuild, setFocus } from '../../src/sim/governor';

const sim = newSim(['rome']);
const rome = sim.countries.get('rome')!;
const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const step = (n: number) => { for (let i = 0; i < n; i++) sim.step(); sim.events = []; };
rome.techs.push('coinage', 'crafts', 'writing', 'camps', 'masonry', 'law');
rome.gold = 5000; rome.production = 5000;
sim.recomputeIncome();
const cap = sim.capitals.get('rome')!;

// ---- очередь ----
ok('рынок — сразу в стройку', queueBuild(sim, 'rome', cap, 'market') && sim.construction.get(cap)?.building === 'market');
ok('мастерские — в очередь', queueBuild(sim, 'rome', cap, 'workshop') && (sim.buildQueue.get(cap)?.items ?? []).includes('workshop'));
ok('библиотека — в очередь', queueBuild(sim, 'rome', cap, 'library'));
ok('рынок второй раз нельзя', !!queueBlock(sim, 'rome', cap, 'market'));
console.log('   мест в столице:', sim.slots(cap), '; очередь:', sim.buildQueue.get(cap)?.items.join(', '));
step(120);
const have = sim.buildings.get(cap) ?? [];
ok('очередь построена по порядку', have.indexOf('market') >= 0 && have.indexOf('workshop') > have.indexOf('market') && have.includes('library'));

// без денег очередь ждёт
rome.gold = 0;
const city2 = [...sim.cities].find((p) => sim.owners.get(p) === 'rome' && p !== cap && !(sim.buildings.get(p) ?? []).length)!;
queueBuild(sim, 'rome', city2, 'market');
step(8);
ok('без денег стройка не начинается', !sim.construction.has(city2) && (sim.buildQueue.get(city2)?.items.length ?? 0) === 1);
rome.gold = 5000;
step(8);
ok('деньги появились — стройка пошла', sim.construction.get(city2)?.building === 'market');

// ---- «во всех городах» ----
const n = buildAll(sim, 'rome', 'barracks');
console.log('   казармы поставлены в городах:', n);
ok('казармы поставлены в несколько городов', n >= 2);

// ---- губернатор ----
step(200);
setFocus(sim, 'rome', 'income');
const built0 = [...sim.buildings.values()].reduce((s, l) => s + l.length, 0);
rome.gold = 20000; rome.production = 20000;
step(300);
const built1 = [...sim.buildings.values()].reduce((s, l) => s + l.length, 0);
console.log('   построек у всех до/после губернатора:', built0, built1);
ok('губернатор строит сам', built1 > built0);
// город с уклоном «Вручную» ничего не строит сам
setFocus(sim, 'rome', 'manual', city2);
const before = (sim.buildings.get(city2) ?? []).length + (sim.construction.has(city2) ? 1 : 0);
step(300);
ok('город «вручную» не строит сам', (sim.buildings.get(city2) ?? []).length + (sim.construction.has(city2) ? 1 : 0) <= before + 1);
ok('сохранение → продолжение совпадает', sameAfterReload(sim));
