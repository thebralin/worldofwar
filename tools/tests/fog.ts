// Туман войны (sim/fog.ts). npx tsx tools/tests/fog.ts
import { newSim, runYears, sameAfterReload } from './common';
import { filterSnapshot, visibility } from '../../src/sim/fog';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const sim = newSim(['rome']);
sim.fog = true;
const snap = sim.snapshot();
const f = filterSnapshot(sim, snap, 'rome');
console.log('   армий всего:', snap.armies.length, '; видно Риму:', f.armies.length, '; провинций в поле зрения:', visibility(sim, 'rome').size);
ok('свои армии видны', f.armies.filter((a) => a.owner === 'rome').length === snap.armies.filter((a) => a.owner === 'rome').length);
ok('армии Цинь не видны', !f.armies.some((a) => a.owner === 'qin'));
ok('без тумана видно всё', filterSnapshot({ ...sim, fog: false } as typeof sim, snap, 'rome').armies.length === snap.armies.length);
// ИИ с туманом живёт и остаётся детерминированным
const t0 = Date.now();
runYears(sim, 20);
console.log('   20 лет с туманом:', Date.now() - t0, 'мс');
ok('сохранение → продолжение совпадает (туман)', sameAfterReload(sim));
