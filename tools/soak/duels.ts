// Баланс веток: дуэли армий равной цены (золото + производство) против «стандартной» армии эпохи.
// npx tsx tools/soak/duels.ts [бюджет-в-отрядах-пехоты=20]
import { forecast } from '../../src/sim/battle';
import { Rng } from '../../src/sim/rng';
import { GENERATIONS, PER_UNIT, fillClasses } from '../../src/data/units';
import type { Army, Terrain, UnitClass } from '../../src/data/types';

const unitsBudget = +(process.argv[2] ?? 20);
/** Поколение ветки в эпоху (null — ветки в эту эпоху нет) */
function genAt(c: UnitClass, era: number): number | null {
  if (c === 'archer') return era <= 2 ? era : null;
  if (c === 'mountain') return era >= 4 ? era - 3 : null;
  return era;
}
const cost = (c: UnitClass, era: number) => { const g = GENERATIONS[c][genAt(c, era)! - 1]; return g.cost.gold + g.cost.production; };

/** Армия по долям бюджета */
function army(id: number, era: number, shares: Partial<Record<UnitClass, number>>): Army {
  const budget = unitsBudget * cost('inf', era);
  const men: Partial<Record<UnitClass, number>> = {};
  const gen: Partial<Record<UnitClass, number>> = {};
  for (const [c, s] of Object.entries(shares) as [UnitClass, number][]) {
    men[c] = Math.round((budget * s) / cost(c, era)) * PER_UNIT[c];
    gen[c] = genAt(c, era)!;
  }
  return { id, owner: id === 1 ? 'a' : 'b', province: 1, men: fillClasses(men, 0), gen: fillClasses(gen, 1), morale: 1, exp: 0, path: [], progress: 0, stepTicks: 0, inBattle: 0, crossed: false, name: 'x' };
}

const STANDARD: Partial<Record<UnitClass, number>> = { inf: 0.6, cav: 0.2, ranged: 0.2 };
const COMPS: { name: string; shares: Partial<Record<UnitClass, number>>; eras?: number[] }[] = [
  { name: 'стандарт (60 пех/20 кон/20 дал)', shares: STANDARD },
  { name: 'вся пехота', shares: { inf: 1 } },
  { name: 'вся конница/броня', shares: { cav: 1 } },
  { name: 'всё противодействие', shares: { pike: 1 } },
  { name: '70 пех + 30 дал', shares: { inf: 0.7, ranged: 0.3 } },
  { name: '50 пех + 50 кон', shares: { inf: 0.5, cav: 0.5 } },
  { name: '50 пех + 50 коп', shares: { inf: 0.5, pike: 0.5 } },
  { name: '70 пех + 30 луч', shares: { inf: 0.7, archer: 0.3 }, eras: [1, 2] },
  { name: 'вся горная', shares: { mountain: 1 }, eras: [4, 5, 6] },
  { name: '40 пех/20 кон/20 дал/20 коп', shares: { inf: 0.4, cav: 0.2, ranged: 0.2, pike: 0.2 } },
];
const TERRAINS: Terrain[] = ['plains', 'hills', 'mountains'];
const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);

console.log(`Дуэли армий одинаковой цены (${unitsBudget} отрядов пехоты эпохи) против стандартной армии. В ячейке: победы как нападающий / как обороняющийся.`);
for (let era = 1; era <= 6; era++) {
  console.log(`\nЭпоха ${era}            ${TERRAINS.map((t) => t.padEnd(16)).join('')}`);
  for (const comp of COMPS) {
    if (comp.eras && !comp.eras.includes(era)) continue;
    const cells = TERRAINS.map((t) => {
      const a = forecast([army(1, era, comp.shares)], [army(2, era, STANDARD)], era, t, new Rng(era * 100 + 1), 120);
      const d = forecast([army(2, era, STANDARD)], [army(1, era, comp.shares)], era, t, new Rng(era * 100 + 2), 120);
      return `${pct(a.winChance)} / ${pct(1 - d.winChance)}`.padEnd(16);
    });
    console.log(`  ${comp.name.padEnd(30)} ${cells.join('')}`);
  }
}
