// Сохранение «богатой» партии для проверки интерфейса: мир ИИ N лет, игрок — самая крупная живая страна (или заданная).
// SCENARIO=1914 npx tsx tools/soak/mksave.ts <зерно> <лет> <out.json> [страна]
import { writeFileSync } from 'node:fs';
import { Rng } from '../../src/sim/rng';
import { newSim, runYears, scenario } from '../tests/common';
const [seed = '1', years = '150', out = 'rich.json', who] = process.argv.slice(2);
const sim = newSim(['__none']);
sim.rng = new Rng(+seed * 7919 + 13);
sim.paused = false;
runYears(sim, +years);
const alive = [...sim.countries.values()].filter((c) => c.alive && c.id !== 'rebels').sort((a, b) => b.provinces - a.provinces);
const player = who && sim.countries.get(who)?.alive ? who : alive[0].id;
sim.players = new Set([player]);
const save = { version: 1, name: `Проверка: ${scenario.id}, ${years} лет, ${player}`, savedAt: new Date().toISOString(), scenarioId: scenario.id, year: 0, players: { '': player }, sim: sim.toSave() };
writeFileSync(out, JSON.stringify(save));
const c = sim.countries.get(player)!;
console.log(player, 'провинций', c.provinces, 'эпоха', c.era, 'форма', c.gov, 'войн', sim.enemiesOf(player).length, 'флотов', [...sim.fleets.values()].filter((f) => f.owner === player).length, 'крыльев', [...sim.airWings.values()].filter((f) => f.owner === player).length, 'корпусов', [...sim.corps.values()].filter((f) => f.owner === player).length);
