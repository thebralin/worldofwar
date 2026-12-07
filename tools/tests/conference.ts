// Мирная конференция (sim/conference.ts). npx tsx tools/tests/conference.ts
import { newSim, sameAfterReload } from './common';
import { act, current, startConference, willCapitulate, CONF } from '../../src/sim/conference';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };

// ---- 1. только ИИ: решается сразу ----
{
  const sim = newSim();
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  // Рим занял несколько провинций Карфагена
  const cart = [...sim.owners].filter(([p, c]) => c === 'carthage' && p !== sim.capitals.get('carthage')).map(([p]) => p).slice(0, 4);
  for (const p of cart) sim.setController(p, 'rome');
  sim.countries.get('carthage')!.exhaustion = 90;
  const before = [...sim.owners.values()].filter((c) => c === 'carthage').length;
  ok('конференция началась', startConference(sim, 'carthage'));
  ok('ИИ закончил сам', sim.conference === null);
  const after = [...sim.owners.values()].filter((c) => c === 'carthage').length;
  console.log('   у Карфагена провинций:', before, '→', after);
  ok('земли поделены', after < before);
  ok('мир со всеми', !sim.atWar('rome', 'carthage') && !sim.atWar('numidia', 'carthage'));
}

// ---- 2. с игроком: пауза, ход игрока ----
{
  const sim = newSim(['rome']);
  sim.paused = false;
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  const cart = [...sim.owners].filter(([p, c]) => c === 'carthage' && p !== sim.capitals.get('carthage')).map(([p]) => p).slice(0, 6);
  for (const p of cart) sim.setController(p, 'rome');
  sim.recomputeIncome();
  ok('конференция с игроком', startConference(sim, 'carthage'));
  ok('игра на паузе', sim.paused);
  ok('первым ходит игрок (больше вклад)', current(sim) === 'rome');
  act(sim, 'rome', { kind: 'take', province: cart[0] });
  ok('провинция взята', sim.conference?.taken[cart[0]] === 'rome');
  ok('ход вернулся игроку после ИИ', !sim.conference || current(sim) === 'rome');
  ok('сохранение посреди конференции не теряет её', sameAfterReload(sim, 0));
  while (sim.conference && current(sim) === 'rome') act(sim, 'rome', { kind: 'pass' });
  ok('конференция завершена', sim.conference === null);
  ok('Рим получил провинцию', sim.owners.get(cart[0]) === 'rome');
}

// ---- 3. плейтест 4: без вклада — без очков; армии в взятых провинциях остаются; перемирие ----
{
  const sim = newSim(['rome']);
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  const cart = [...sim.owners].filter(([p, c]) => c === 'carthage' && p !== sim.capitals.get('carthage')).map(([p]) => p).slice(0, 3);
  for (const p of cart) sim.setController(p, 'rome');
  const army = [...sim.armies.values()].find((a) => a.owner === 'rome')!;
  army.province = cart[0]; army.path = [];
  ok('конференция началась', startConference(sim, 'carthage'));
  ok('Нумидия без вклада не делит', !sim.conference!.parts.includes('numidia') && (sim.conference!.others ?? []).includes('numidia'));
  ok('у Рима очков больше, чем стоит своя оккупация', (sim.conference!.score.rome ?? 0) > 3 * 4);
  act(sim, 'rome', { kind: 'take', province: cart[0] });
  while (sim.conference && current(sim) === 'rome') act(sim, 'rome', { kind: 'pass' });
  ok('армия осталась во взятой провинции', army.province === cart[0]);
  ok('мир и с Нумидией', !sim.atWar('numidia', 'carthage'));
  sim.declareWar('rome', 'carthage');
  ok('перемирие не даёт снова напасть', !sim.atWar('rome', 'carthage'));
}

// ---- 4. автопас: участнику ничего не по карману — ход пропускается сам ----
{
  const sim = newSim(['rome', 'numidia']);
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  const cart = [...sim.owners].filter(([p, c]) => c === 'carthage' && p !== sim.capitals.get('carthage')).map(([p]) => p).slice(0, 3);
  for (const p of cart) sim.setController(p, 'rome');
  sim.warScore.set('numidia>carthage', 1);
  startConference(sim, 'carthage');
  const c = sim.conference!;
  c.score.numidia = 1; // не хватает ни на что
  // Рим берёт свою оккупацию, потом пасует; Нумидия (1 очко) должна пасовать сама
  for (let i = 0; i < 50 && sim.conference && current(sim) === 'rome'; i++) {
    const p = cart.find((x) => !sim.conference!.taken[x]);
    act(sim, 'rome', p !== undefined && sim.conference.score.rome >= 4 + (sim.isCity(p) ? 4 : 0) ? { kind: 'take', province: p } : { kind: 'pass' });
  }
  ok('Нумидия спасовала сама, конференция закончилась', sim.conference === null && c.passed.includes('numidia'));
}

// ---- 5. плейтест 5: ИИ не сдаётся охотно; маленькая страна — только когда занята вся; очков хватает на всё ----
{
  const sim = newSim(['rome']);
  sim.declareWar('rome', 'carthage');
  if (!sim.atWar('numidia', 'carthage')) sim.declareWar('numidia', 'carthage');
  const all = [...sim.owners].filter(([, c]) => c === 'carthage').map(([p]) => p);
  const half = all.slice(0, Math.floor(all.length / 2));
  for (const p of half) sim.setController(p, 'rome');
  sim.countries.get('carthage')!.exhaustion = 90;
  ok('половина земли и усталость 90% — ещё не капитуляция', !willCapitulate(sim, 'carthage', true));
  for (const p of all.slice(0, Math.ceil(all.length * 0.75))) sim.setController(p, 'rome');
  ok('75% земли — капитуляция', all.length <= CONF.smallCountry || willCapitulate(sim, 'carthage', true));
  // маленькая страна: всё, кроме одной провинции — держится
  for (const p of all.slice(CONF.smallCountry)) sim.setOwner(p, 'rome');
  const small = [...sim.owners].filter(([, c]) => c === 'carthage').map(([p]) => p);
  for (const p of small) sim.setController(p, 'rome');
  sim.setController(small[small.length - 1], null);
  ok('маленькая страна с последней провинцией не сдаётся', !willCapitulate(sim, 'carthage', true));
  sim.setController(small[small.length - 1], 'rome');
  ok('маленькая страна, занятая целиком, — сдаётся', willCapitulate(sim, 'carthage', true));
  startConference(sim, 'carthage');
  const c = sim.conference!;
  // Рим один занимал всё — его очков хватает забрать все земли подряд
  for (let i = 0; i < 100 && sim.conference && current(sim) === 'rome'; i++) {
    const p = small.find((x) => !sim.conference!.taken[x]);
    act(sim, 'rome', p !== undefined ? { kind: 'take', province: p } : { kind: 'pass' });
  }
  ok('очков хватило на все провинции', small.every((p) => c.taken[p] === 'rome'));
}
