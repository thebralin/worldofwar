// Гибкие сделки (sim/deals.ts). npx tsx tools/tests/deals.ts
import { newSim, sameAfterReload } from './common';
import { previewDeal, proposeDeal } from '../../src/sim/deals';
import * as diplo from '../../src/sim/diplomacy';

const sim = newSim(['rome']);
const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const step = (n: number) => { for (let i = 0; i < n; i++) sim.step(); sim.events = []; };
const rome = sim.countries.get('rome')!;
rome.gold = 5000;
// сосед Рима под ИИ
const nb = [...diplo.neighborsOf(sim, 'rome')].sort()[0];
const other = sim.countries.get(nb)!;
console.log('сосед:', nb);

// много золота за пакт — согласятся
const big = previewDeal(sim, { from: 'rome', to: nb, give: [{ kind: 'gold', amount: 2000 }], take: [], treaties: ['pact'] });
console.log('   2000 золота + пакт:', big.verdict, big.value);
ok('щедрая сделка — согласятся', big.verdict === 'yes');
// просим провинцию у самой столицы за 1 золото — откажут
const capN = sim.prov(sim.capitals.get(nb)!).neighbors.find((p) => sim.owners.get(p) === nb) ?? [...sim.owners].find(([p, c]) => c === nb && p !== sim.capitals.get(nb))![0];
const greedy = previewDeal(sim, { from: 'rome', to: nb, give: [{ kind: 'gold', amount: 1 }], take: [{ kind: 'province', province: capN }], treaties: [] });
console.log('   1 золото за провинцию у столицы:', greedy.verdict, greedy.value);
ok('жадная сделка — откажут', greedy.verdict === 'no');
ok('столицу не отдают', previewDeal(sim, { from: 'rome', to: nb, give: [], take: [{ kind: 'province', province: sim.capitals.get(nb)! }], treaties: [] }).value === -999);

// исполнение: золото ежегодно + право прохода
const gold0 = other.gold;
const done = proposeDeal(sim, { from: 'rome', to: nb, give: [{ kind: 'gold', amount: 1500 }, { kind: 'goldYearly', amount: 10, years: 3 }], take: [], treaties: ['access'] });
ok('сделка заключена', done && other.gold >= gold0 + 1500 - 1);
ok('право прохода действует', diplo.findTreaty(sim, 'access', 'rome', nb) !== undefined && [...sim.owners].some(([p, c]) => c === nb && sim.canEnter('rome', p)));
ok('ежегодная выплата в доходе', sim.payments.length === 1);
step(48 * 4);
ok('выплата закончилась через 3 года', sim.payments.length === 0);
ok('сохранение → продолжение совпадает', sameAfterReload(sim));
