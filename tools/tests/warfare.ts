// Плейтест 4 (2026-11-24): ширина боя, снабжение, шаблоны дивизий, ассимиляция и бунты.
// npx tsx tools/tests/warfare.ts (npm run test:warfare)
import { newSim, sameAfterReload } from './common';
import { forecast, combatWidth } from '../../src/sim/battle';
import { Rng } from '../../src/sim/rng';
import { supplyLimit, supplyStep } from '../../src/sim/supply';
import { saveTemplate, recruitDivision, reinforceStep } from '../../src/sim/templates';
import { unrestStep } from '../../src/sim/unrest';
import { REBELS } from '../../src/data/unrest';
import type { Army } from '../../src/data/types';
import { fillClasses } from '../../src/data/units';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const army = (id: number, owner: string, inf: number, cav = 0, ranged = 0): Army => ({
  id, owner, province: 1, men: fillClasses({ inf, cav, ranged }, 0), morale: 1, exp: 0, gen: fillClasses({}, 1),
  path: [], progress: 0, stepTicks: 0, inBattle: 0, crossed: false, name: 'x',
});

// ---- 1. ширина боя: 100 тыс. против 40 тыс. уже не разгром «по численности» ----
{
  const w = combatWidth('plains', 1);
  console.log('   ширина боя, равнина, эпоха I:', w, '· горы:', combatWidth('mountains', 1), '· эпоха VI:', combatWidth('plains', 6));
  const big = forecast([army(1, 'a', 100000)], [army(2, 'b', 40000)], 1, 'plains', new Rng(1), 200);
  const small = forecast([army(1, 'a', 20000)], [army(2, 'b', 8000)], 1, 'plains', new Rng(1), 200);
  // потери атакующего относительно потерь обороны: без ширины огромная армия «давит» почти без потерь
  const ratio = (r: { attLeft: number; defLeft: number }, a: number, d: number) => (a - r.attLeft) / Math.max(1, d - r.defLeft);
  const rb = ratio(big, 100000, 40000), rs = ratio(small, 20000, 8000);
  console.log('   2,5:1 — победа:', big.winChance.toFixed(2), small.winChance.toFixed(2), '· потери атакующего к потерям обороны: 100к/40к', rb.toFixed(2), '· 20к/8к', rs.toFixed(2));
  ok('огромная армия теряет относительно больше (резерв не наносит урона)', rb > rs * 1.5);
  // фланг: при равной пехоте конница сверх ширины не нужна, а при более широкой линии помогает
  const withCav = forecast([army(1, 'a', 16000, 8000)], [army(2, 'b', 14000)], 1, 'plains', new Rng(2), 200);
  console.log('   24к (8к конницы) против 14к пехоты:', withCav.winChance.toFixed(2));
  ok('прогноз считается', withCav.winChance >= 0 && withCav.winChance <= 1);
}

// ---- 2. снабжение: огромная армия на чужой земле тает ----
{
  const sim = newSim();
  const cap = sim.capitals.get('rome')!;
  const home = supplyLimit(sim, 'rome', cap);
  // вражеская провинция далеко от Рима
  const far = [...sim.owners].find(([p, o]) => o === 'carthage' && p !== sim.capitals.get('carthage'))![0];
  const away = supplyLimit(sim, 'rome', far);
  console.log('   лимит снабжения: столица Рима', home, '· Карфаген', away);
  ok('на чужой земле лимит ниже', away < home);
  const a = sim.createArmy('rome', far, { inf: 100000 });
  sim.declareWar('rome', 'carthage');
  const before = a.men.inf;
  for (let i = 0; i < 4; i++) supplyStep(sim);
  console.log('   100 тыс. за 4 проверки (≈ год):', Math.round(before), '→', Math.round(a.men.inf), '· мораль', a.morale.toFixed(2));
  ok('армия сверх лимита теряет людей', a.men.inf < before * 0.9);
  ok('и мораль', a.morale < 1);
  const b = sim.createArmy('rome', cap, { inf: Math.max(1000, Math.floor(home / 2)) });
  const bb = b.men.inf;
  supplyStep(sim);
  ok('армия в пределах лимита не теряет', b.men.inf === bb);
}

// ---- 3. шаблоны: найм дивизии и пополнение ----
{
  const sim = newSim(['rome']);
  const c = sim.countries.get('rome')!;
  c.gold = 10000; c.production = 10000; c.manpower = 50000;
  const t = saveTemplate(sim, 'rome', { name: 'Легион', units: { inf: 4, cav: 0, ranged: 0 } })!;
  ok('шаблон создан', !!t && sim.templates.size === 1);
  const cap = sim.capitals.get('rome')!;
  const before = sim.armiesAt(cap).length;
  recruitDivision(sim, 'rome', cap, t.id);
  ok('отряды дивизии в обучении', sim.training.filter((x) => x.div).length === 4);
  for (let i = 0; i < 200 && sim.training.length; i++) { sim.step(); sim.events = []; }
  const div = sim.armiesAt(cap).find((a) => a.template === t.id);
  ok('дивизия собралась в одну армию с шаблоном', !!div && div.men.inf === 4000 && sim.armiesAt(cap).length === before + 1);
  if (div) {
    div.men.inf = 2000;
    reinforceStep(sim);
    ok('пополнение по шаблону', div.men.inf === 3000);
  }
  ok('сохранение с шаблонами — детерминизм', sameAfterReload(sim, 48 * 3));
}

// ---- 4. ассимиляция и бунты ----
{
  const sim = newSim();
  const p = [...sim.owners].find(([pp, o]) => o === 'carthage' && pp !== sim.capitals.get('carthage'))![0];
  sim.setOwner(p, 'rome');
  ok('захваченная провинция не ассимилирована', sim.assim.get(p)?.value === 0 && sim.assim.get(p)?.from === 'carthage');
  const inc = sim.provinceIncome(p);
  sim.assim.get(p)!.value = 1;
  const full = sim.provinceIncome(p);
  sim.assim.get(p)!.value = 0;
  ok('доход урезан', inc.gold < full.gold && inc.manpower === 0);
  // бунт: заставляем
  sim.countries.get('rome')!.legitimacy = 5; sim.countries.get('rome')!.exhaustion = 90;
  let revolt = false;
  // ассимиляцию держим на нуле: с 50% провинция больше не бунтует (плейтест 5)
  for (let i = 0; i < 2000 && !revolt; i++) { sim.assim.get(p)!.value = 0; unrestStep(sim); revolt = [...sim.armies.values()].some((a) => a.owner === REBELS); sim.events = []; }
  ok('при плохой ситуации случается бунт', revolt);
  ok('мятежники воюют со всеми', sim.atWar(REBELS, 'rome') && sim.atWar('egypt', REBELS));
  sim.setOwner(p, 'carthage');
  ok('вернули прежнему хозяину — ассимиляция не нужна', !sim.assim.has(p));
}

// ---- 5. прогон с ИИ: детерминизм ----
{
  const sim = newSim();
  for (let i = 0; i < 48 * 20; i++) { sim.step(); sim.events = []; }
  ok('20 лет мира с ИИ — сохранение → продолжение совпадает', sameAfterReload(sim, 48 * 5));
}
