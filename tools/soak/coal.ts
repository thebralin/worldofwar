// Замер дипломатии ИИ: сколько коалиций и союзов, их размер (просьба 2026-12-12: «боты со всем миром делают союзы»).
// SCENARIO=1914 YEARS=100 npx tsx tools/soak/coal.ts
import { newSim, runYears } from '../tests/common';
import { alliesOf } from '../../src/sim/diplomacy';

const years = Number(process.env.YEARS || 100);
const sim = newSim(['__none']);
sim.paused = false;
let coalEvents = 0;
for (let y = 10; y <= years; y += 10) {
  runYears(sim, 10, (e) => { if (e.kind === 'coalition') coalEvents++; });
  const alive = [...sim.countries.values()].filter((c) => c.alive).length;
  const coal = [...sim.coalitions.entries()].map(([t, m]) => `${t}:${m.size}`);
  const inCoal = new Set<string>(); for (const m of sim.coalitions.values()) for (const x of m) inCoal.add(x);
  const allied = [...sim.countries.keys()].filter((c) => sim.countries.get(c)!.alive && alliesOf(sim, c).length > 0).length;
  const alliances = sim.treaties.filter((t) => t.kind === 'alliance').length;
  const wars = sim.wars.length;
  console.log(`год +${y}: живых ${alive}, коалиций ${coal.length} [${coal.join(' ')}], в коалициях ${inCoal.size} стран, союзов ${alliances} (стран с союзом ${allied}), войн ${wars}, событий «коалиция» ${coalEvents}`);
}
