// Военная усталость: как часто и как сильно устают страны ИИ. npx tsx tools/tests/exhaustion.ts
// Ориентир владельца: война — главное веселье, штрафы (выше 40%) должны быть редкостью для успешных стран.
import { newSim, runYears } from './common';

const sim = newSim();
const years = 100;
let warYears = 0, over40 = 0, over80 = 0, mobYears = 0;
const peak = new Map<string, number>();
for (let y = 0; y < years; y++) {
  runYears(sim, 1);
  for (const c of sim.countries.values()) {
    if (!c.alive) continue;
    if (sim.enemiesOf(c.id).length) warYears++;
    if (c.exhaustion > 40) over40++;
    if (c.exhaustion > 80) over80++;
    if (c.mobilized) mobYears++;
    peak.set(c.id, Math.max(peak.get(c.id) ?? 0, c.exhaustion));
  }
}
console.log(`за ${years} лет: стране-лет в войне ${warYears}, усталость >40%: ${over40}, >80%: ${over80}, мобилизация: ${mobYears}`);
console.log('пиковая усталость:', [...peak].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([c, v]) => `${c} ${Math.round(v)}`).join(', '));
