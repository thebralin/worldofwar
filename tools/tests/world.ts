// Прогон мира без игрока: войны, дипломатия, флот, правители, эпохи. npx tsx tools/tests/world.ts [лет=150]
import { newSim, runYears, sameAfterReload } from './common';

const years = +(process.argv[2] ?? 150);
const sim = newSim();
const counts: Record<string, number> = {};
const firstEra: Record<number, number> = {};
const t0 = performance.now();
let worldEra = sim.worldEra;
runYears(sim, years, (e, y) => {
  counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  if (e.kind === 'battle' && e.rout) counts.rout = (counts.rout ?? 0) + 1;
  if (e.kind === 'battle' && e.pursuit) counts.pursuitMen = (counts.pursuitMen ?? 0) + e.pursuit;
  if (e.kind === 'battle') counts.battleLoserMen = (counts.battleLoserMen ?? 0) + e.loserLoss;
  // календарь: в какой год (игровой и календарный) мир входит в новую эпоху
  if (sim.worldEra !== worldEra) { worldEra = sim.worldEra; console.log(y, 'эпоха мира', worldEra, 'дата', sim.snapshot().year); }
  if (e.kind === 'eraUp' && firstEra[e.era] === undefined) firstEra[e.era] = y;
  if (e.kind === 'newRuler' && e.great) console.log(y, 'великий правитель', e.country, e.name);
  if (e.kind === 'eliminated') console.log(y, 'пала', e.country, 'от', e.by);
});
console.log(`время ${(performance.now() - t0).toFixed(0)} мс на ${years} лет`);
console.log('события', JSON.stringify(counts));
console.log('первыми в эпоху (год)', JSON.stringify(firstEra));
console.log('в конце: эпоха мира', sim.worldEra, 'дата', sim.snapshot().year, 'скорость календаря', sim.calRate);
const alive = [...sim.countries.values()].filter((c) => c.alive);
const gov: Record<string, number> = {}; for (const c of alive) gov[c.gov] = (gov[c.gov] ?? 0) + 1;
console.log('живых', alive.length, 'правление', JSON.stringify(gov), 'флотов', sim.fleets.size, 'блокад', sim.blockaded.size);
console.log('крупнейшие', alive.sort((a, b) => b.provinces - a.provinces).slice(0, 6).map((c) => `${c.id}:${c.provinces}п э${c.era}`).join(' '));
const lv: Record<number, number> = {};
for (const p of sim.cities) { const l = sim.cityLevel.get(p) ?? 1; lv[l] = (lv[l] ?? 0) + 1; }
console.log('города', sim.cities.size, 'по уровням', JSON.stringify(lv), 'закладок', sim.founding.size, 'колоний', sim.colonies.size);
console.log('сохранение → продолжение совпадает:', sameAfterReload(sim));
