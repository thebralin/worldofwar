// ИИ предлагает мир игроку (обкатка 2026-12-08: с игроком, который не предлагал мир сам, войны шли 60–140 лет).
// npx tsx tools/tests/aipeace.ts
import { newSim, sameAfterReload } from './common';

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}`); if (!cond) fails++; };

const sim = newSim(['rome']);
for (let i = 0; i < 48; i++) sim.step();
// затяжная война без фронта: сильный Рим (на него больше никто не нападает) и заморская Саба
sim.createArmy('rome', sim.capitals.get('rome')!, { inf: 60000 });
sim.declareWar('saba', 'rome');
let offerAt = -1, offers = 0, firstFrom = '';
for (let t = 0; t < 48 * 15 && sim.atWar('saba', 'rome') && offerAt < 0; t++) {
  sim.step();
  for (const e of sim.events) if (e.kind === 'peaceOffer' && e.to === 'rome') { offers++; if (offerAt < 0) { offerAt = t; firstFrom = e.from; } }
  sim.events = [];
}
console.log(`   первое предложение мира на ${Math.round(offerAt / 48 * 10) / 10} г. войны от ${firstFrom}, всего ${offers}`);
ok('ИИ предложил игроку мир за 15 лет войны', offerAt >= 0);
ok('не раньше 5 лет войны', offerAt < 0 || offerAt >= 48 * 4);
ok('предложение ждёт ответа', [...sim.pendingPeace.keys()].some((k) => k.endsWith('>rome')));
// без ответа предложение висит год, потом снимается с отказом (2026-12-08: раньше висело вечно, и ИИ больше не предлагал)
const key = [...sim.pendingPeace.keys()].find((k) => k.endsWith('>rome'));
if (key) {
  const from = key.split('>')[0];
  let expired = false, again = false;
  for (let t = 0; t < 48 * 12 && sim.atWar(from, 'rome'); t++) {
    sim.step();
    for (const e of sim.events) {
      if (e.kind === 'peaceRejected' && e.from === from && e.to === 'rome') expired = true;
      if (e.kind === 'peaceOffer' && e.from === from && e.to === 'rome' && expired) again = true;
    }
    sim.events = [];
    if (again) break;
  }
  ok('без ответа предложение снято через год (отказ)', expired);
  ok('после этого ИИ предлагает мир снова', again);
  if (again) { sim.answerPeace('rome', from, true); ok('игрок принял — мир', !sim.atWar(from, 'rome')); }
}
ok('сохранение → продолжение совпадает', sameAfterReload(sim, 48));
console.log(fails ? `ПРОВАЛОВ: ${fails}` : 'всё OK');
process.exit(fails ? 1 : 0);
