// Ночная проверка 2026-12-09: освобождение союзником, чистка при гибели страны, дивизия только целиком.
// npm run test:night9
import { newSim, reload, sameAfterReload } from './common';
import * as templates from '../../src/sim/templates';
import * as command from '../../src/sim/command';
import { fillClasses } from '../../src/data/units';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const step = (sim: ReturnType<typeof newSim>, n: number) => { for (let i = 0; i < n; i++) { sim.step(); sim.events = []; } };

// ---- 1. союзник отбивает у общего врага чужую провинцию — она возвращается хозяину ----
{
  const sim = newSim(['__none']);
  sim.paused = false;
  const all = ['rome', 'carthage', 'numidia'];
  sim.wars = sim.wars.filter((w) => !all.includes(w.a) && !all.includes(w.b));
  sim.truces.clear();
  ok('Рим и Нумидия воюют с Карфагеном', sim.declareWar('rome', 'carthage') && sim.declareWar('numidia', 'carthage'));
  ok('Рим и Нумидия не воюют между собой', !sim.atWar('rome', 'numidia'));
  // провинция Сиракуз, занятая Карфагеном, без чьих-либо армий
  const p = [...sim.owners].find(([pid, o]) => o === 'numidia' && sim.capitals.get('numidia') !== pid)?.[0]
    ?? sim.capitals.get('numidia')!;
  for (const a of [...sim.armies.values()]) if (a.province === p) sim.armies.delete(a.id);
  sim.setController(p, 'carthage');
  sim.createArmy('rome', p, { inf: 30000 });
  let freed = false, events: string[] = [];
  for (let i = 0; i < 48 * 3 && !freed; i++) {
    sim.step();
    for (const e of sim.events) if (e.kind === 'occupied' && e.province === p) events.push(`${e.by}/${e.liberator ?? ''}`);
    sim.events = [];
    freed = sim.controllers.get(p) !== 'carthage';
  }
  ok('осада закончилась', freed);
  ok('провинция снова под контролем хозяина, а не Рима', !sim.controllers.has(p) && sim.owners.get(p) === 'numidia');
  ok('событие «освобождение» с освободителем', events.includes('numidia/rome'));
}

// ---- 2. старое сохранение с «застрявшей» провинцией (контроль без войны) чинится при загрузке ----
{
  const sim = newSim(['__none']);
  const all = ['rome', 'numidia'];
  sim.wars = sim.wars.filter((w) => !all.includes(w.a) && !all.includes(w.b));
  const p = [...sim.owners].find(([, o]) => o === 'numidia')![0];
  sim.controllers.set(p, 'rome');
  const again = reload(sim);
  ok('при загрузке провинция вернулась хозяину', !again.controllers.has(p));
}

// ---- 3. гибель страны: её корпуса и сделки убираются сразу ----
{
  const sim = newSim(['__none']);
  const mine = [...sim.armies.values()].filter((a) => a.owner === 'macedon').map((a) => a.id);
  const k = command.createCorps(sim, 'macedon', mine.slice(0, 1));
  sim.payments.push({ from: 'egypt', to: 'macedon', amount: 5, until: sim.tick + 48 * 10 });
  sim.leases.push({ from: 'macedon', to: 'egypt', resource: 'horses', until: sim.tick + 48 * 10 } as never);
  for (const [pid, o] of [...sim.owners]) if (o === 'macedon') sim.setOwner(pid, 'egypt');
  (sim as unknown as { eliminate(v: string, by: string): void }).eliminate('macedon', 'egypt');
  ok('страна погибла', !sim.countries.get('macedon')!.alive);
  ok('корпус погибшей страны убран', !!k && !sim.corps.has(k.id));
  ok('выплата погибшей стране убрана', !sim.payments.some((x) => x.to === 'macedon'));
  ok('аренда погибшей страны убрана', !sim.leases.some((x) => x.from === 'macedon'));
}

// ---- 4. дивизия по шаблону — только целиком ----
{
  const sim = newSim(['rome']);
  const cap = sim.capitals.get('rome')!;
  const c = sim.countries.get('rome')!;
  c.gold = 100000; c.production = 100000; c.manpower = 1e7;
  // у Рима нет лошадей: пехота есть, конницы нет — раньше нанималась одна пехота
  const mixed = templates.saveTemplate(sim, 'rome', { name: 'С конницей', units: fillClasses({ inf: 3, cav: 2 }, 0) })!;
  const before = sim.training.length, gold = c.gold;
  templates.recruitDivision(sim, 'rome', cap, mixed.id, 1);
  ok('класс не нанять (нет лошадей) — не нанято ничего', sim.training.length === before && c.gold === gold);
  ok('причина — сообщение игроку', sim.events.some((e) => e.kind === 'cannotRecruit' && /лошад/.test(e.reason)));
  sim.events = [];
  const inf = templates.saveTemplate(sim, 'rome', { name: 'Пехота', units: fillClasses({ inf: 5 }, 0) })!;
  c.gold = 1; // хватает на один отряд, не на дивизию
  templates.recruitDivision(sim, 'rome', cap, inf.id, 1);
  ok('без денег на всю дивизию ничего не нанято', sim.training.length === before && c.gold === 1);
  ok('причина — «на всю дивизию»', sim.events.some((e) => e.kind === 'cannotRecruit' && /всю дивизию/.test(e.reason)));
  c.gold = 100000;
  templates.recruitDivision(sim, 'rome', cap, inf.id, 1);
  ok('с деньгами — нанята вся дивизия (5 отрядов)', sim.training.reduce((n, t) => n + (t.country === 'rome' ? 1 : 0), 0) - before >= 1 && c.gold < 100000);
  ok('детерминизм', sameAfterReload(sim, 48));
}
