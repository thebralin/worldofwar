// Нарисованный участок фронта и стрелки наступления (sim/command.ts). npx tsx tools/tests/frontdraw.ts
import { newSim, sameAfterReload } from './common';
import { createCorps, frontLine, setArrow, setOrder } from '../../src/sim/command';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
// пара стран с самой длинной сухопутной линией
const probe = newSim();
let me = '', enemy = '', full: number[] = [];
for (const a of probe.countries.keys()) for (const b of probe.countries.keys()) { if (a === b) continue; const l = frontLine(probe, a, b); if (l.length > full.length) { full = l; me = a; enemy = b; } }
const sim = newSim([me]);
console.log('   мы:', me);
console.log('   враг:', enemy, '; линия:', full.length);
ok('есть сухопутная линия', full.length >= 3);

// армии и корпус
const ids: number[] = [];
for (let i = 0; i < 4; i++) ids.push(sim.createArmy(me, full[i % full.length], { inf: 15000 }).id);
const k = createCorps(sim, me, ids)!;
// участок: два первых по порядку провинции линии (концы)
const ends: [number, number] = [full[0], full[Math.min(2, full.length - 1)]];
ok('приказ «участок фронта» принят', setOrder(sim, me, k.id, { kind: 'front', enemy, advance: false, ends }));
for (let i = 0; i < 8; i++) sim.step();
console.log('   участок:', k.line?.length, 'из', full.length);
ok('участок не длиннее всей линии', (k.line?.length ?? 0) >= 1 && (k.line?.length ?? 0) <= full.length);

// стрелка: от провинции линии в глубь врага на 2 шага
sim.declareWar(me, enemy);
const start = k.line![0];
const n1 = sim.prov(start).neighbors.find((p) => sim.controller(p) === enemy)!;
const n2 = sim.prov(n1).neighbors.find((p) => sim.controller(p) === enemy && p !== start) ?? n1;
setArrow(sim, me, k.id, [start, n1, n2]);
ok('стрелка задана', (k.arrows?.length ?? 0) === 1);
setOrder(sim, me, k.id, { kind: 'front', enemy, advance: true, ends });
for (let i = 0; i < 48 * 3 && k.arrows?.length; i++) sim.step();
console.log('   контроль целей стрелки:', sim.prov(n1).name, sim.controller(n1), ';', sim.prov(n2).name, sim.controller(n2));
ok('по стрелке заняли первую цель', sim.controller(n1) === me);
ok('сохранение → продолжение совпадает', sameAfterReload(sim));
