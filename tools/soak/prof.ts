// Профиль тиков поздней партии: какие шаги симуляции самые дорогие.
// npx tsx tools/soak/prof.ts <сценарий> <зерно> <лет-разгона> <тиков-замера>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/Simulation';
import { Rng } from '../../src/sim/rng';
import type { MapData, Scenario } from '../../src/data/types';

const [scenarioId = '1914', seedArg = '1', warmArg = '100', ticksArg = '480'] = process.argv.slice(2);
const root = join(import.meta.dirname, '../..');
const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;
const sim = new Simulation(map, scenario);
sim.players = new Set(['__none']);
sim.rng = new Rng(+seedArg * 7919 + 13);
for (let i = 0; i < +warmArg * sim.ticksPerYear; i++) sim.step();
const times: number[] = [];
for (let i = 0; i < +ticksArg; i++) { const t = performance.now(); sim.step(); times.push(performance.now() - t); }
times.sort((a, b) => a - b);
const q = (f: number) => times[Math.floor(times.length * f)].toFixed(1);
console.log(`год ${Math.floor(sim.tick / sim.ticksPerYear)}: тик мс медиана ${q(0.5)}, 90% ${q(0.9)}, 99% ${q(0.99)}, макс ${times[times.length - 1].toFixed(1)}; армий ${sim.armies.size}, боёв ${sim.battles.size}`);
