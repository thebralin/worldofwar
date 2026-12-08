// Власть (2026-12-08): «Укрепить власть», легитимность диктатуры не уходит в ноль навсегда, ИИ выходит из смуты.
// npx tsx tools/tests/government.ts
import { newSim, sameAfterReload } from './common';
import { RULER, legitimacyTrend, bolsterCost } from '../../src/data/rulers';
import { updateGov } from '../../src/sim/rulers';

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}`); if (!cond) fails++; };

const sim = newSim(['rome']);
for (let i = 0; i < 4; i++) sim.step();
const crownIt = (cid: string) => { const c = sim.countries.get(cid)!; for (const t of ['statehood', 'chiefdom', 'heredity']) if (!c.techs.includes(t)) c.techs.push(t); updateGov(sim, c); return c; };

// 1. формула легитимности
const ruler = { archetype: 'merchant' as const, traits: [] as string[], since: 0 };
const tr = (gov: 'dictatorship' | 'monarchy' | 'republic', L: number) => legitimacyTrend({ gov, legitimacy: L, ruler }, 48 * 20, 48).total;
ok('диктатура выше порога теряет легитимность', tr('dictatorship', 60) < 0);
ok(`диктатура ниже ${RULER.dictatorFloor} — уже не теряет`, tr('dictatorship', 30) > 0);
ok('в смуте легитимность растёт быстрее («смута выдыхается»)', tr('dictatorship', 10) > tr('dictatorship', 30));
const tyrant = legitimacyTrend({ gov: 'dictatorship', legitimacy: 10, ruler: { archetype: 'tyrant', traits: ['cruel'], since: 0 } }, 0, 48);
console.log(`   тиран-жестокий диктатор в смуте: ${tyrant.total}/год (${tyrant.parts.map((p) => p.name + ' ' + p.v).join(', ')})`);

// 2. «Укрепить власть» игрока
const rome = crownIt('rome');
ok('у Рима после «Наследственной власти» есть правитель', !!rome.ruler && rome.gov === 'monarchy');
rome.legitimacy = 10; rome.gold = 5000;
const cost = bolsterCost(rome);
sim.events = [];
ok('укрепить власть — получилось', sim.bolster('rome'));
ok(`легитимность 10 → ${10 + RULER.bolster.legit}`, Math.abs(rome.legitimacy - (10 + RULER.bolster.legit)) < 1e-9);
ok(`списано ${cost} золота`, Math.abs(rome.gold - (5000 - cost)) < 1e-9);
ok('событие bolstered', sim.events.some((e) => e.kind === 'bolstered' && e.country === 'rome'));
ok('второй раз сразу — нельзя', !sim.bolster('rome'));
for (let i = 0; i < 48 * RULER.bolster.years; i++) sim.step();
sim.events = [];
rome.gold = 0; rome.legitimacy = 40;
ok('без золота — нельзя', !sim.bolster('rome') && sim.events.some((e) => e.kind === 'notEnough' && e.owner === 'rome'));
rome.gold = 1e6;
ok(`через ${RULER.bolster.years} лет — снова можно`, sim.bolster('rome'));
ok('чужой стране без правителя — нельзя', !sim.bolster('gauls') || !!sim.countries.get('gauls')!.ruler);

// 3. ИИ в смуте укрепляет власть сам
const ai = crownIt('carthage');
ai.legitimacy = 5; ai.gold = 1e5;
let bolstered = false;
for (let i = 0; i < 48 * 2; i++) { sim.step(); if (sim.events.some((e) => e.kind === 'bolstered' && e.country === 'carthage')) bolstered = true; sim.events = []; }
ok('ИИ в смуте при деньгах укрепил власть', bolstered);
ok(`ИИ вышел из смуты (легитимность ${Math.round(ai.legitimacy)})`, ai.legitimacy >= RULER.unrest);

// 4. земля отпала не завоеванием (мятежники вернули столицу прежнему хозяину) — обкатка, раунд 20
const landOf = (cid: string) => [...sim.owners].filter(([, o]) => o === cid).map(([p]) => p);
const capOf = (cid: string) => sim.capitals.get(cid)!;
const a1 = 'illyria', a1cap = capOf(a1);
ok(`у ${a1} больше одной провинции`, landOf(a1).length > 1);
sim.setOwner(a1cap, 'macedon');
for (let i = 0; i < 12; i++) sim.step();
ok(`столица ${a1} перенесена на свою землю`, sim.owners.get(capOf(a1)) === a1 && capOf(a1) !== a1cap && sim.countries.get(a1)!.alive);
const a2 = [...sim.countries.values()].find((c) => c.alive && c.id !== 'rome' && c.id !== 'carthage' && c.id !== a1 && landOf(c.id).length > 0 && !sim.players.has(c.id))!.id;
console.log(`   без земли остаётся: ${a2} (${landOf(a2).length} пров.)`);
sim.events = [];
for (const p of landOf(a2)) sim.setOwner(p, 'thrace');
let gone = false;
for (let i = 0; i < 12; i++) { sim.step(); if (sim.events.some((e) => e.kind === 'eliminated' && e.country === a2)) gone = true; sim.events = []; }
ok(`${a2} без земли — перестали существовать (событие)`, gone && !sim.countries.get(a2)!.alive);
ok(`у ${a2} не осталось армий`, ![...sim.armies.values()].some((a) => a.owner === a2));

ok('сохранение → продолжение совпадает', sameAfterReload(sim, 48 * 2));
console.log(fails ? `ПРОВАЛОВ: ${fails}` : 'всё OK');
process.exit(fails ? 1 : 0);
