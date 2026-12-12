// Ночь на 12-е (2026-12-12): коалиции, очки конференции, сложность, песочница, очередь науки, десант, ядерный удар.
// npm run test:night12
import { newSim, reload, sameAfterReload, scenario } from './common';
import * as diplo from '../../src/sim/diplomacy';
import * as conference from '../../src/sim/conference';
import * as airborne from '../../src/sim/airborne';
import * as nuclear from '../../src/sim/nuclear';
import { TECHS } from '../../src/data/tech';

const ok = (name: string, v: boolean, extra = '') => { console.log(v ? 'OK  ' : 'FAIL', name, extra); if (!v) process.exitCode = 1; };
const step = (sim: ReturnType<typeof newSim>, n: number) => { for (let i = 0; i < n; i++) { sim.step(); sim.events = []; } };
const isEra5 = scenario.era >= 5;

// ---- 1. коалиции: не больше 5 участников, страна — не больше чем в одной ----
if (!isEra5) {
  const sim = newSim(['__none']);
  sim.paused = false;
  // все страны боятся Рима и Карфагена
  for (const t of ['rome', 'carthage']) {
    sim.countries.get(t)!.threat = 60;
    for (const c of sim.countries.keys()) if (c !== t) diplo.addRel(sim, c, t, -80);
  }
  step(sim, 48);
  const sizes = [...sim.coalitions.values()].map((m) => m.size);
  const all = [...sim.coalitions.values()].flatMap((m) => [...m]);
  ok('коалиция не больше 5 стран', sizes.every((n) => n <= diplo.DIPLO.coalitionMax), JSON.stringify(sizes));
  ok('страна — не больше чем в одной коалиции', new Set(all).size === all.length);
  ok('коалиции вообще складываются', sizes.length > 0);
}

// ---- 2. конференция: очков — по занятому, а не на полстраны ----
if (!isEra5) {
  const sim = newSim(['rome']);
  sim.paused = false;
  sim.wars = []; sim.truces.clear();
  sim.declareWar('rome', 'carthage'); sim.declareWar('numidia', 'carthage');
  const land = [...sim.owners].filter(([, o]) => o === 'carthage').map(([p]) => p);
  // Рим занял две провинции (не столицу)
  const two = land.filter((p) => sim.capitals.get('carthage') !== p).slice(0, 2);
  for (const p of two) sim.setController(p, 'rome');
  conference.startConference(sim, 'carthage');
  const c = sim.conference!;
  ok('конференция началась', !!c);
  // сколько провинций Рим может забрать на свои очки (по самой дешёвой цене — своей оккупации)
  let pts = c?.score.rome ?? 0, n = 0;
  const costs = land.map((p) => conference.provinceCost(sim, c, 'rome', p)).sort((a, b) => a - b);
  for (const x of costs) { if (pts < x) break; pts -= x; n++; }
  ok('Рим может забрать занятое', n >= 2, `очков ${c?.score.rome}, провинций ${n} из ${land.length}`);
  ok('…но не полстраны', n < land.length / 2, `${n} из ${land.length}`);
}

// ---- 3. сложность: доход ИИ на «Боге» выше, на «Новичке» ниже; люди — без изменений ----
if (!isEra5) {
  const inc = (d: 'novice' | 'normal' | 'god') => {
    const sim = newSim(['rome']);
    sim.difficulty = d; sim.recomputeIncome();
    return { ai: sim.countries.get('carthage')!.income.production, me: sim.countries.get('rome')!.income.production };
  };
  const nv = inc('novice'), nm = inc('normal'), gd = inc('god');
  ok('«Бог войны»: ИИ производит больше', gd.ai > nm.ai * 1.2);
  ok('«Новичок»: ИИ производит меньше, игрок — больше', nv.ai < nm.ai && nv.me > nm.me);
  const sim = newSim(['rome']); sim.difficulty = 'god';
  ok('сложность переживает сохранение', reload(sim).difficulty === 'god');
}

// ---- 4. песочница: технологии, казна, землю не взять ----
if (!isEra5) {
  const sim = newSim(['rome']);
  sim.paused = false; sim.sandbox = true;
  step(sim, 2);
  const r = sim.countries.get('rome')!;
  ok('песочница: все технологии', r.techs.length === TECHS.length);
  ok('песочница: казна полная', r.gold >= 1_000_000);
  sim.wars = []; sim.truces.clear();
  sim.declareWar('carthage', 'rome');
  const p = [...sim.owners].find(([pid, o]) => o === 'rome' && sim.capitals.get('rome') !== pid)![0];
  for (const a of [...sim.armies.values()]) if (a.province === p) sim.armies.delete(a.id);
  sim.createArmy('carthage', p, { inf: 40000 });
  step(sim, 48 * 2);
  ok('песочница: провинцию игрока не взять осадой', !sim.controllers.has(p));
  ok('песочница переживает сохранение', reload(sim).sandbox === true);
}

// ---- 5. очередь науки ----
if (!isEra5) {
  const sim = newSim(['rome']);
  sim.paused = false;
  const c = sim.countries.get('rome')!;
  const avail = sim.availableTechs('rome');
  // путь: две доступные технологии подряд
  sim.setResearchQueue('rome', [avail[0], avail[1]]);
  ok('очередь: первая пошла в работу', c.research === avail[0]);
  c.science = 1e6;
  step(sim, 2);
  ok('очередь: после первой — вторая', c.techs.includes(avail[0]) && (c.research === avail[1] || c.techs.includes(avail[1])));
  // технология с неизученной предпосылкой ждёт в очереди
  const locked = TECHS.find((t) => t.era <= c.era && !c.techs.includes(t.id) && (t.req ?? []).some((r) => !c.techs.includes(r)));
  if (locked) {
    c.science = 0; c.research = null;
    sim.setResearchQueue('rome', [locked.id]);
    ok('очередь: недоступная ждёт', c.research === null && (c.researchQueue ?? []).includes(locked.id));
  }
  ok('очередь переживает сохранение', JSON.stringify(reload(sim).countries.get('rome')!.researchQueue) === JSON.stringify(c.researchQueue));
}

// ---- 6. десант и 7. ядерный удар (сценарий с авиацией: 1914) ----
if (isEra5) {
  const sim = newSim(['__none']);
  sim.paused = false;
  const me = 'germany', foe = 'france';
  sim.wars = []; sim.truces.clear();
  ok('Германия и Франция воюют', sim.declareWar(me, foe));
  const g = sim.countries.get(me)!;
  g.techs.push('aviation', 'airborne'); g.airGen = 2; g.gens = { ...g.gens, para: 1 };
  const cap = sim.capitals.get(me)!;
  sim.buildings.set(cap, [...(sim.buildings.get(cap) ?? []), 'airfield']);
  const para = sim.createArmy(me, cap, { para: 10000 });
  const mixed = sim.createArmy(me, cap, { para: 5000, inf: 5000 });
  const target = [...sim.owners].filter(([p, o]) => o === foe).map(([p]) => p)
    .find((p) => !airborne.dropBlock(sim, me, para.id, p))!;
  ok('цель для десанта нашлась', !!target);
  ok('смешанная армия не прыгает', !!airborne.dropBlock(sim, me, mixed.id, target));
  ok('десант выброшен', airborne.airDrop(sim, me, para.id, target));
  ok('армия в цели, потери небольшие', para.province === target && para.men.para > 9000 && para.men.para < 10000);
  ok('второй раз сразу нельзя', !!airborne.dropBlock(sim, me, para.id, cap));
  sim.events = [];

  // ядерный удар по французской армии
  g.techs.push('nuclear'); g.gold = 5000; g.production = 5000;
  ok('боеголовка заказана', nuclear.buildNuke(sim, me));
  step(sim, 48);
  ok('боеголовка готова через год', (g.nukes ?? 0) === 1);
  const fp = [...sim.owners].filter(([, o]) => o === foe).map(([p]) => p).find((p) => sim.isCity(p) && p !== target)!;
  const victim = sim.createArmy(foe, fp, { inf: 50000 });
  const relBefore = diplo.opinion(sim, 'uk', me);
  ok('удар нанесён', nuclear.strike(sim, me, fp));
  ok('армия в эпицентре почти погибла', !sim.armies.has(victim.id) || victim.men.inf < 15000, String(Math.round(victim.men.inf)));
  ok('земля заражена', nuclear.falloutMul(sim, fp) < 0.5);
  ok('мир отвернулся', diplo.opinion(sim, 'uk', me) < relBefore);
  ok('без боеголовок второй удар нельзя', !!nuclear.nukeBlock(sim, me, fp));
  const b = reload(sim);
  ok('заражение переживает сохранение', nuclear.falloutMul(b, fp) < 0.5);
  ok('детерминизм после загрузки (десант, ядерка)', sameAfterReload(sim, 48 * 2));
} else console.log('(десант и ядерный удар — в сценарии 1914, второй прогон test:night12)');
