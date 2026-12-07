// Почему ИИ не объявляет войн: раз в N лет разбор причин по всем странам.
// npx tsx tools/soak/wardiag.ts <сценарий> <зерно> <лет> [шаг=10]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/Simulation';
import { Rng } from '../../src/sim/rng';
import * as diplo from '../../src/sim/diplomacy';
import type { MapData, Scenario } from '../../src/data/types';

const [scenarioId = '1914', seedArg = '1', yearsArg = '60', stepArg = '10'] = process.argv.slice(2);
const root = join(import.meta.dirname, '../..');
const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;
const sim = new Simulation(map, scenario);
sim.players = new Set(['__none']);
sim.rng = new Rng(+seedArg * 7919 + 13);

function diag() {
  const why: Record<string, number> = {};
  const nbWhy: Record<string, number> = {};
  const scores: number[] = [];
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  let alive = 0;
  for (const c of sim.countries.values()) {
    if (!c.alive || c.id === 'rebels') continue;
    alive++;
    if (diplo.overlordOf(sim, c.id)) { inc(why, 'вассал'); continue; }
    if (sim.enemiesOf(c.id).length) { inc(why, 'уже воюет'); continue; }
    if (c.gold < 0) { inc(why, 'долг'); continue; }
    if (c.exhaustion >= 30) { inc(why, 'усталость'); continue; }
    const nbs = diplo.neighborsOf(sim, c.id);
    if (!nbs.size) { inc(why, 'нет соседей'); continue; }
    const my = diplo.power(sim, c.id);
    let any = false, bestScore = 0;
    for (const n of nbs) {
      const nc = sim.countries.get(n);
      if (!nc?.alive) continue;
      const wb = diplo.warBlock(sim, c.id, n);
      if (wb) { inc(nbWhy, wb.startsWith('перемирие') ? 'перемирие' : wb.slice(0, 20)); continue; }
      if (diplo.pact(sim, c.id, n)) { inc(nbWhy, 'пакт'); continue; }
      if (diplo.trading(sim, c.id, n)) { inc(nbWhy, 'торговля'); continue; }
      const op = diplo.opinion(sim, c.id, n, nbs);
      if (op > 15) { inc(nbWhy, 'мнение>15'); continue; }
      let theirs = diplo.power(sim, n);
      for (const a of diplo.alliesOf(sim, n)) theirs += diplo.power(sim, a) * 0.7;
      const ov = diplo.overlordOf(sim, n); if (ov) theirs += diplo.power(sim, ov) * 0.8;
      const score = my / Math.max(1, theirs) - op / 100;
      bestScore = Math.max(bestScore, score);
      if (score >= 1.7) any = true; else inc(nbWhy, 'слабее/равны');
    }
    scores.push(bestScore);
    inc(why, any ? 'МОЖЕТ напасть' : 'нет цели');
  }
  scores.sort((a, b) => a - b);
  const wars = new Set<string>(); for (const c of sim.countries.values()) for (const e of sim.enemiesOf(c.id)) wars.add([c.id, e].sort().join('-'));
  const pacts = [...sim.countries.keys()].reduce((s, a) => s + [...sim.countries.keys()].filter((b) => a < b && diplo.pact(sim, a, b)).length, 0);
  console.log(`год ${Math.floor(sim.tick / sim.ticksPerYear)} эпоха ${sim.worldEra} живых ${alive} пар в войне ${wars.size} пактов ${pacts}`);
  console.log('  страны:', JSON.stringify(why));
  console.log('  соседи:', JSON.stringify(nbWhy));
  console.log('  лучший score медиана/90%:', scores[scores.length >> 1]?.toFixed(2), scores[Math.floor(scores.length * 0.9)]?.toFixed(2));
}
const years = +yearsArg, step = +stepArg;
for (let y = 1; y <= years; y++) {
  for (let t = 0; t < sim.ticksPerYear; t++) sim.step();
  if (y % step === 0) diag();
}
