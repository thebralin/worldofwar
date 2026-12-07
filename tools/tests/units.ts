// Фаза 3 переработки войск (2026-12-07): ветки «Противодействие», «Лучники», «Горные войска», контры в бою,
// уход лучников в пехоту, миграция старых сохранений. npx tsx tools/tests/units.ts (npm run test:units)
import { map, newSim, scenario, sameAfterReload } from './common';
import { Simulation } from '../../src/sim/Simulation';
import { forecast, factors } from '../../src/sim/battle';
import { Rng } from '../../src/sim/rng';
import { UNIT_CLASSES, type Army, type UnitClass } from '../../src/data/types';
import { BRANCHES, branchBlock, fillClasses } from '../../src/data/units';
import { gensFromTechs, TECHS } from '../../src/data/tech';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const army = (id: number, owner: string, men: Partial<Record<UnitClass, number>>, gen: Partial<Record<UnitClass, number>> = {}): Army => ({
  id, owner, province: 1, men: fillClasses(men, 0), morale: 1, exp: 0, gen: fillClasses(gen, 1),
  path: [], progress: 0, stepTicks: 0, inBattle: 0, crossed: false, name: 'x',
});
const win = (att: Army[], def: Army[], terrain: Parameters<typeof forecast>[3] = 'plains', era = 1) => forecast(att, def, era, terrain, new Rng(7), 300).winChance;

// ---- 1. таблица веток согласована ----
{
  ok('у каждой ветки есть строка BRANCHES в том же порядке', UNIT_CLASSES.every((c, i) => Object.keys(BRANCHES)[i] === c && BRANCHES[c].id === c));
  ok('у каждой ветки есть поколения и веса ИИ по 6 эпохам', UNIT_CLASSES.every((c) => BRANCHES[c].gens.length > 0 && BRANCHES[c].ai.length === 7));
}

// ---- 2. копейщики контрят конницу ----
{
  const cav = () => [army(1, 'a', { cav: 12000 })];
  const vsInf = win(cav(), [army(2, 'b', { inf: 12000 })]);
  const vsPike = win(cav(), [army(2, 'b', { pike: 12000 })]);
  console.log(`   12к конницы атакуют на равнине: против пехоты победа ${vsInf.toFixed(2)}, против копейщиков ${vsPike.toFixed(2)}`);
  ok('против копейщиков конница побеждает заметно реже, чем против пехоты', vsPike < vsInf - 0.25);
  // а против пехоты копейщики хуже пехоты
  const infVsInf = win([army(1, 'a', { inf: 12000 })], [army(2, 'b', { inf: 12000 })]);
  const pikeVsInf = win([army(1, 'a', { pike: 12000 })], [army(2, 'b', { inf: 12000 })]);
  console.log(`   атака на 12к пехоты: пехотой ${infVsInf.toFixed(2)}, копейщиками ${pikeVsInf.toFixed(2)}`);
  ok('против пехоты копейщики не лучше пехоты', pikeVsInf <= infVsInf);
  const f = factors([army(1, 'a', { cav: 12000 })], [army(2, 'b', { pike: 12000 })], 1, 'plains');
  ok('прогноз показывает контры врага', f.some((x) => x.label.startsWith('Контры врага') && x.value < 0));
}

// ---- 3. горные войска сильнее в горах ----
{
  const g = { mountain: 1, inf: 4 };
  // горные стрелки I ≈ пехота IV по силе; в горах они должны атаковать заметно лучше такой же пехоты
  const mtn = win([army(1, 'a', { mountain: 12000 }, g)], [army(2, 'b', { inf: 12000 }, g)], 'mountains', 4);
  const foot = win([army(1, 'a', { inf: 12000 }, g)], [army(2, 'b', { inf: 12000 }, g)], 'mountains', 4);
  console.log(`   атака на 12к пехоты IV в горах: горными стрелками ${mtn.toFixed(2)}, пехотой IV ${foot.toFixed(2)}`);
  ok('в горах горные войска атакуют лучше обычной пехоты', mtn > foot + 0.15);
}

// ---- 4. поколения по технологиям, закрытые и устаревшие ветки ----
{
  const start = gensFromTechs([]);
  ok('в начале: копейщики и лучники открыты, горные закрыты', start.pike === 1 && start.archer === 1 && start.mountain === 0);
  ok('горные войска без технологии не нанять', branchBlock('mountain', start) !== null);
  const upTo = (era: number) => TECHS.filter((t) => t.era <= era).map((t) => t.id);
  const e3 = gensFromTechs(upTo(3));
  ok('с порохом лучники устаревают', branchBlock('archer', e3) !== null && e3.pike === 3);
  const noMountain = gensFromTechs(upTo(6).filter((id) => id !== 'mountain_troops'));
  ok('без «Горных войск» поздние технологии горных не открывают', noMountain.mountain === 0);
  const all = gensFromTechs(upTo(6));
  ok('все технологии: ПТРК (VI) и горный спецназ (III)', all.pike === 6 && all.mountain === 3);
}

// ---- 5. в игре: найм, уход лучников в пехоту при перевооружении, сохранение ----
{
  const sim = newSim();
  const rome = sim.countries.get('rome')!;
  const cap = sim.capitals.get('rome')!;
  rome.gold = 1e5; rome.production = 1e5; rome.manpower = 1e5;
  ok('Рим нанимает копейщиков', sim.recruit('rome', cap, 'pike', 1));
  ok('Рим нанимает лучников', sim.recruit('rome', cap, 'archer', 1));
  ok('Рим не нанимает горных (нет технологии)', !sim.recruit('rome', cap, 'mountain', 1));
  for (let i = 0; i < 48; i++) sim.step();
  const a = [...sim.armies.values()].find((x) => x.owner === 'rome' && x.province === cap && x.men.archer > 0);
  ok('лучники обучились и стоят в столице', !!a);
  if (a) {
    // Рим узнаёт порох (и всё до него)
    for (const t of TECHS) if (t.era <= 3 && !rome.techs.includes(t.id)) rome.techs.push(t.id);
    rome.gens = gensFromTechs(rome.techs);
    rome.resources.iron = 1;
    ok('после пороха лучников не нанять', !sim.recruit('rome', cap, 'archer', 1));
    const archers = a.men.archer, inf = a.men.inf;
    ok('перевооружение проходит', sim.upgrade('rome', a.id));
    ok('лучники перешли в пехоту III', a.men.archer === 0 && Math.abs(a.men.inf - inf - archers) < 1e-6 && a.gen.inf >= 3);
  }
  ok('сохранение → продолжение совпадает', sameAfterReload(sim));
}

// ---- 6. старое сохранение (три класса) загружается ----
{
  const sim = newSim();
  const save = JSON.parse(JSON.stringify(sim.toSave()));
  for (const c of save.countries) c.gens = { inf: c.gens.inf, cav: c.gens.cav, ranged: c.gens.ranged };
  for (const a of save.armies) { a.men = { inf: a.men.inf, cav: a.men.cav, ranged: a.men.ranged }; a.gen = { inf: a.gen.inf, cav: a.gen.cav, ranged: a.gen.ranged }; }
  const back = Simulation.fromSave(map, scenario, { version: 1, name: 'old', savedAt: '', scenarioId: 'antiquity', year: 0, players: {}, sim: save });
  back.players = new Set(sim.players);
  const a = [...back.armies.values()][0];
  const c = back.countries.get('rome')!;
  ok('у армий из старого сохранения есть все ветки (нули)', UNIT_CLASSES.every((k) => typeof a.men[k] === 'number' && typeof a.gen[k] === 'number'));
  ok('у стран из старого сохранения — поколения новых веток', c.gens.pike === 1 && c.gens.mountain === 0);
  for (let i = 0; i < 24; i++) back.step();
  ok('мир из старого сохранения идёт без NaN', [...back.armies.values()].every((x) => UNIT_CLASSES.every((k) => Number.isFinite(x.men[k]))));
}
