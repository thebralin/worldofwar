// «Умный редкий игрок» (ночь 2026-12-09): редкие механики, до которых ИИ и случайный игрок почти не доходят.
// Три страны под «игроками», которые делают только осмысленные действия (проверяют *Block-функции, как интерфейс):
// десант (транспорты → погрузка → высадка), авиация над боями, сделки с проверкой переводов, освоение и дальние колонии,
// основание и разграбление городов, правитель во главе армии, выборы, форма правления, шаблоны и дивизии,
// мобилизация, наместник, корпуса (фронт, стрелки, шаблон), вассалы, вступление в войну, конференция,
// загрузка сохранения через команду 'load'. После действий — проверки смысла, раз в 12 тиков — целостность мира.
// npx tsx tools/soak/rare.ts <сценарий> <зерно> <лет> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SimRunner } from '../../src/sim/runner';
import { Simulation } from '../../src/sim/Simulation';
import { Rng } from '../../src/sim/rng';
import * as fog from '../../src/sim/fog';
import * as conference from '../../src/sim/conference';
import * as colonies from '../../src/sim/colonies';
import * as cities from '../../src/sim/cities';
import * as naval from '../../src/sim/naval';
import * as air from '../../src/sim/air';
import * as deals from '../../src/sim/deals';
import * as diplo from '../../src/sim/diplomacy';
import * as governor from '../../src/sim/governor';
import * as command from '../../src/sim/command';
import * as templates from '../../src/sim/templates';
import { BUILDINGS } from '../../src/data/buildings';
import { branchBlock } from '../../src/data/units';
import { GOV, type GovForm } from '../../src/data/rulers';
import { UNIT_CLASSES, type MapData, type SaveGame, type Scenario, type ToSim, type DealItem } from '../../src/data/types';

const [scenarioId = '264bc', seedArg = '1', yearsArg = '60', out = 'rare.json'] = process.argv.slice(2);
const seed = +seedArg, years = +yearsArg;
const root = join(import.meta.dirname, '../..');
const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;

let runner = new SimRunner(() => {}, 0, (s, snap) => { for (const p of s.players) fog.filterSnapshot(s, snap, p); });
runner.init(map, scenario);
runner.stop();
let sim = runner.sim!;
sim.rng = new Rng(seed * 7919 + 13);
class FRng extends Rng { int(a: number, b: number) { return a + Math.floor(this.next() * (b - a + 1)); } }
const R = new FRng(seed * 15485863 + 11);
const L = map.landCount;
const alive = () => [...sim.countries.values()].filter((c) => c.alive && c.id !== 'rebels').map((c) => c.id);
const big = alive().sort((a, b) => sim.countries.get(b)!.provinces - sim.countries.get(a)!.provinces || (a < b ? -1 : 1));
const coastalCountries = big.filter((c) => [...sim.cities].some((p) => sim.owners.get(p) === c && sim.prov(p).coastal));
const PLAYERS = [...new Set([big[R.int(0, 3)], coastalCountries[R.int(0, Math.min(8, coastalCountries.length - 1))], big[R.int(4, Math.min(20, big.length - 1))]])];
runner.handle({ type: 'setPlayers', players: PLAYERS });
runner.handle({ type: 'setFog', on: true });
sim.paused = false;

// ---------- учёт ----------
const tried: Record<string, number> = {}, done: Record<string, number> = {};
const issues: Record<string, { count: number; first: number; example: string }> = {};
const recent: string[] = [];
function issue(kind: string, example: string) {
  const x = issues[kind] ?? (issues[kind] = { count: 0, first: sim.tick, example: example.slice(0, 400) });
  x.count++;
  if (x.count === 1) { try { writeFileSync(`${out}.${Object.keys(issues).length}.save.json`, JSON.stringify({ kind, example, tick: sim.tick, players: PLAYERS, recent, sim: sim.toSave() })); } catch { /* не важно */ } }
}
// мимолётное состояние (игра чистит его через несколько тиков) — проблема, только если держится две проверки подряд
let seenPrev = new Set<string>(), seenNow = new Set<string>();
function lasting(kind: string, key: string, example: string) {
  const k = `${kind}|${key}`;
  seenNow.add(k);
  if (seenPrev.has(k)) issue(kind, example);
}
function cmd(m: ToSim) {
  recent.push(`${sim.tick} ${JSON.stringify(m).slice(0, 240)}`);
  if (recent.length > 40) recent.shift();
  const r = runner.handle(m);
  if (TRACE) dupCheck(`после команды ${m.type}`);
  return r;
}
const ok = (name: string, success: boolean) => { tried[name] = (tried[name] ?? 0) + 1; if (success) done[name] = (done[name] ?? 0) + 1; return success; };
const pick = <T,>(a: T[]): T | undefined => (a.length ? a[R.int(0, a.length - 1)] : undefined);
const owned = (c: string) => { const l: number[] = []; for (const [p, o] of sim.owners) if (o === c) l.push(p); return l; };
const myCities = (c: string) => [...sim.cities].filter((p) => sim.owners.get(p) === c && !sim.controllers.has(p));
const myArmies = (c: string) => [...sim.armies.values()].filter((a) => a.owner === c);
const idle = (c: string) => myArmies(c).filter((a) => !a.inBattle && !a.path.length && !command.corpsOf(sim, a.id));
const men = (a: { men: Record<string, number> }) => Object.values(a.men).reduce((s, x) => s + x, 0);
const isSea = (p: number) => p > L;
const nb = (c: string) => [...diplo.neighborsOf(sim, c)].filter((x) => x !== 'rebels' && sim.countries.get(x)?.alive).sort();
const gold = (c: string) => sim.countries.get(c)!.gold;

// ---------- действия «игрока» ----------
type Act = (c: string) => void;
const ACTS: Record<string, [number, Act]> = {
  // экономика, чтобы страна жила: наука, найм, стройка
  research: [3, (c) => { const s = sim.countries.get(c)!; if (s.research) return; const t = sim.availableTechs(c).sort()[0]; if (t) ok('наука', (cmd({ type: 'research', country: c, tech: t }), sim.countries.get(c)!.research === t)); }],
  recruit: [4, (c) => { const p = pick(myCities(c).filter((x) => !sim.recruitBlock(c, x))); if (!p) return; const n = sim.training.length; cmd({ type: 'recruit', country: c, province: p, unit: R.pick(UNIT_CLASSES), count: R.int(1, 3) }); ok('найм', sim.training.length > n); }],
  build: [3, (c) => {
    const p = pick(myCities(c)); if (!p) return;
    const b = pick(BUILDINGS.filter((x) => !sim.buildBlock(c, p, x.id))); if (!b) return;
    const g = gold(c); cmd({ type: 'build', country: c, province: p, building: b.id });
    ok('стройка', [...sim.construction.values()].some((k) => k.province === p && k.building === b.id) && gold(c) <= g);
  }],
  // десант: транспорты, погрузка, высадка на чужой берег (или в свой порт)
  transports: [2, (c) => {
    if ([...sim.fleets.values()].some((f) => f.owner === c && f.ships.transport >= 1) || sim.shipTraining.some((t) => t.country === c && t.cls === 'transport')) return;
    const p = pick(myCities(c).filter((x) => sim.prov(x).coastal && !naval.shipBlock(sim, c, x, 'transport'))); if (!p) return;
    const n = sim.shipTraining.length; cmd({ type: 'buildShips', country: c, province: p, count: 2, cls: 'transport' }); ok('транспорты', sim.shipTraining.length > n);
  }],
  embark: [4, (c) => {
    const fl = [...sim.fleets.values()].filter((f) => f.owner === c && naval.capacity(f) >= 1000 && !f.path.length && !f.inBattle && !f.cargo.length);
    for (const f of fl) {
      const a = idle(c).find((x) => (x.province === f.zone || (isSea(f.zone) && sim.prov(f.zone).neighbors.includes(x.province))) && men(x) <= naval.capacity(f));
      if (!a) {
        // армию — к порту флота
        const b = pick(idle(c).filter((x) => men(x) <= naval.capacity(f)));
        if (b && !isSea(f.zone)) { cmd({ type: 'move', country: c, army: b.id, target: f.zone }); ok('армия к порту', true); }
        else if (b && isSea(f.zone)) { const port = sim.prov(f.zone).neighbors.find((p) => p <= L && sim.owners.get(p) === c); if (port) cmd({ type: 'fleetMove', country: c, fleet: f.id, target: port }); }
        continue;
      }
      cmd({ type: 'embark', country: c, army: a.id, fleet: f.id });
      const aboard = f.cargo.some((x) => x.id === a.id);
      if (ok('погрузка', aboard) && sim.armies.has(a.id)) issue('армия и на борту, и на суше', `${c} ${a.name}`);
      return;
    }
  }],
  landing: [4, (c) => {
    const f = pick([...sim.fleets.values()].filter((x) => x.owner === c && x.cargo.length && !x.path.length && !x.inBattle)); if (!f) return;
    const enemies = new Set(sim.enemiesOf(c));
    const coast = (p: number) => sim.prov(p).coastal && sim.canEnter(c, p);
    // цель: берег врага, иначе ничейный берег (дальняя колония), иначе свой порт
    const all = [...Array(L).keys()].map((i) => i + 1).filter(coast);
    const tgt = pick(all.filter((p) => enemies.has(sim.owners.get(p) ?? ''))) ?? pick(all.filter((p) => !sim.owners.has(p))) ?? pick(myCities(c).filter((p) => sim.prov(p).coastal));
    if (!tgt) return;
    const cargo = f.cargo.map((a) => a.id);
    cmd({ type: 'fleetMove', country: c, fleet: f.id, target: tgt });
    if (ok('высадка: приказ', f.landAt === tgt || !f.cargo.length)) pendingLandings.push({ fleet: f.id, target: tgt, armies: cargo, at: sim.tick });
  }],
  // авиация
  buildAir: [2, (c) => { if (sim.countries.get(c)!.airGen < 1 || air.wingsOf(sim, c).length > 6) return; const p = pick(myCities(c).filter((x) => !air.airBlock(sim, c, x))); if (!p) return; const n = sim.airTraining.length; cmd({ type: 'buildAir', country: c, province: p, count: 1 }); ok('авиация: постройка', sim.airTraining.length > n); }],
  airMission: [4, (c) => {
    const w = pick(air.wingsOf(sim, c).filter((x) => !x.transit)); if (!w) return;
    const myBattle = [...sim.battles.values()].find((b) => (b.attackers.some((id) => sim.armies.get(id)?.owner === c) || b.defenders.some((id) => sim.armies.get(id)?.owner === c)) && air.inRange(sim, w, b.province));
    const enemyCity = [...sim.cities].find((p) => sim.atWar(c, sim.owners.get(p) ?? null) && air.inRange(sim, w, p));
    if (myBattle) { cmd({ type: 'airMission', country: c, wing: w.id, mission: 'support', target: myBattle.province }); ok('авиация: поддержка боя', w.mission === 'support'); }
    else if (enemyCity) { cmd({ type: 'airMission', country: c, wing: w.id, mission: 'bomb', target: enemyCity }); ok('авиация: бомбардировка', w.mission === 'bomb' && w.target === enemyCity); }
    else { const base = pick(air.airfieldsOf(sim, c).filter((p) => p !== w.base)); if (base) { cmd({ type: 'airRebase', country: c, wing: w.id, base }); ok('авиация: перебазирование', w.base === base || w.transit > 0); } }
  }],
  // сделки: только те, на которые ИИ согласится; проверяем, что золото и провинции переходят как обещано
  deal: [3, (c) => {
    const to = pick(nb(c).filter((x) => !PLAYERS.includes(x) && !sim.atWar(c, x))); if (!to) return;
    const res = Object.keys(sim.countries.get(to)!.resources).filter((r) => sim.countries.get(to)!.resources[r] > 0 && !sim.countries.get(c)!.resources[r]);
    const give: DealItem[] = [{ kind: 'gold', amount: R.int(50, 400) }];
    const take: DealItem[] = res.length && R.chance(0.6) ? [{ kind: 'resource', resource: R.pick(res) as never, years: R.int(2, 8) }] : [];
    if (R.chance(0.3)) give.push({ kind: 'goldYearly', amount: R.int(5, 30), years: R.int(2, 6) });
    const treaties = R.chance(0.4) ? [R.pick(['pact', 'trade', 'access'] as const)] : [];
    const d = { from: c, to, give, take, treaties };
    const pv = deals.previewDeal(sim, d);
    if (pv.verdict === 'no' || gold(c) < (give[0] as { amount: number }).amount) return;
    const g1 = gold(c), g2 = gold(to), np = sim.payments.length, nl = sim.leases.length;
    cmd({ type: 'proposeDeal', country: c, deal: d });
    const accepted = gold(c) < g1 - 1;
    if (ok('сделка', accepted)) {
      const amt = (give[0] as { amount: number }).amount;
      if (Math.abs((g1 - gold(c)) - amt) > 1 || Math.abs((gold(to) - g2) - amt) > 1) issue('сделка: золото перешло не так', `${c}→${to} ${amt}: ${g1}→${gold(c)}, ${g2}→${gold(to)}`);
      if (give.length > 1 && sim.payments.length <= np) issue('сделка: нет ежегодной выплаты', `${c}→${to}`);
      if (take.length && sim.leases.length <= nl) issue('сделка: нет аренды ресурса', `${c}←${to}`);
    }
  }],
  dealProvince: [1, (c) => {
    // обмен провинции на золото с соседом (редко соглашаются)
    const to = pick(nb(c).filter((x) => !PLAYERS.includes(x) && !sim.atWar(c, x))); if (!to) return;
    const mine = owned(c).filter((p) => sim.capitals.get(c) !== p && sim.prov(p).neighbors.some((n) => sim.owners.get(n) === to));
    const p = pick(mine); if (!p) return;
    const d = { from: c, to, give: [{ kind: 'province', province: p } as DealItem], take: [{ kind: 'gold', amount: R.int(10, 200) } as DealItem], treaties: [] };
    if (deals.previewDeal(sim, d).verdict === 'no') return;
    cmd({ type: 'proposeDeal', country: c, deal: d });
    if (ok('сделка: провинция', sim.owners.get(p) === to)) {
      if (sim.armiesAt(p).some((a) => a.owner === c && !sim.canEnter(c, p))) issue('сделка: наша армия осталась в отданной провинции без права прохода', `${c}→${to} ${p}`);
    }
  }],
  // освоение и колонии
  settle: [3, (c) => {
    const free: number[] = [];
    for (const p of owned(c)) for (const n of sim.prov(p).neighbors) if (n <= L && !sim.owners.has(n) && !colonies.settleBlock(sim, c, n)) free.push(n);
    const p = pick(free); if (!p) return;
    cmd({ type: 'settle', country: c, provinces: [p] }); ok('освоение: в очередь', (sim.settleQueue.get(c) ?? []).includes(p));
    if (R.chance(0.1)) { cmd({ type: 'unsettle', country: c, provinces: [p] }); ok('освоение: убрать', !(sim.settleQueue.get(c) ?? []).includes(p)); }
  }],
  farColony: [2, (c) => {
    // армия идёт на ничейную землю не рядом с нашей (с технологией колонизации)
    const a = pick(idle(c)); if (!a) return;
    const free = [...Array(L).keys()].map((i) => i + 1).filter((p) => !sim.owners.has(p) && colonies.colonizeKind(sim, c, p) === 'far' && !colonies.colonizeBlock(sim, c, p));
    const t = free.sort((x, y) => Math.abs(x - a.province) - Math.abs(y - a.province))[0]; if (!t) return;
    cmd({ type: 'move', country: c, army: a.id, target: t }); ok('дальняя колония: поход', a.path.length > 0);
  }],
  colonial: [2, (c) => { const p = pick(owned(c).filter((x) => !colonies.colonialBlock(sim, c, x))); if (!p) return; const n = sim.training.length; cmd({ type: 'recruitColonial', country: c, province: p, count: 1 }); ok('колониальная пехота', sim.training.length > n); }],
  // города
  foundCity: [2, (c) => { const p = pick(owned(c).filter((x) => !cities.foundBlock(sim, c, x))); if (!p) return; const g = gold(c); cmd({ type: 'foundCity', country: c, province: p }); if (ok('основание города', sim.founding.has(p))) { if (gold(c) >= g) issue('основание города бесплатно', `${c} ${p}`); foundings.push({ c, p, at: sim.tick }); } }],
  sack: [3, (c) => { for (const a of myArmies(c)) { if (!cities.sackBlock(sim, c, a.province)) { const g = gold(c); cmd({ type: 'sack', country: c, province: a.province }); if (ok('разграбление', gold(c) > g) && !sim.sacked.has(a.province)) issue('разграбление не запомнено', `${c} ${a.province}`); return; } } }],
  // правитель
  ruler: [2, (c) => {
    const s = sim.countries.get(c)!;
    if (s.ruler && !s.ruler.army) { const a = myArmies(c).sort((x, y) => men(y) - men(x))[0]; if (a) { cmd({ type: 'leadArmy', country: c, army: a.id }); ok('правитель ведёт армию', s.ruler?.army === a.id); } }
    if (s.heir && R.chance(0.3)) { const f = R.pick(['military', 'economy', 'diplomacy', 'science'] as const); cmd({ type: 'heirFocus', country: c, focus: f }); ok('воспитание наследника', s.heir?.focus === f); }
    if (R.chance(0.2)) { const forms = s.techs.includes('constitution') ? (['monarchy', 'republic', 'dictatorship'] as GovForm[]).filter((g) => g !== s.gov && (g !== 'monarchy' || s.techs.includes('heredity'))) : []; /* как окно «Власть» */ const g = pick(forms); if (g) { cmd({ type: 'setGov', country: c, gov: g }); ok('смена формы правления', s.gov === g); } }
    if (R.chance(0.2)) { const before = s.legitimacy; cmd({ type: 'bolster', country: c }); ok('укрепить власть', s.legitimacy > before); }
  }],
  // шаблоны и дивизии
  templates: [2, (c) => {
    const tpl = () => [...sim.templates.values()].filter((t) => t.owner === c);
    if (!tpl().length || R.chance(0.1)) { const gens = sim.countries.get(c)!.gens; const u = Object.fromEntries(UNIT_CLASSES.map((k) => [k, branchBlock(k, gens) ? 0 : k === 'inf' ? R.int(2, 4) : R.int(0, 2)])) as never; /* как редактор: только доступные ветки */ cmd({ type: 'saveTemplate', country: c, template: { name: `Дивизия ${R.int(1, 99)}`, units: u } }); ok('шаблон: сохранить', tpl().length > 0); return; }
    const t = pick(tpl())!;
    if (R.chance(0.5)) {
      const p = pick(myCities(c).filter((x) => !sim.recruitBlock(c, x)));
      if (p) {
        const why = templates.divisionBlock(sim, c, p, t);
        if (why) ok(`дивизия: отказ — ${why.replace(/[0-9]+/g, 'N').slice(0, 50)}`, true);
        const n = sim.training.length, g = gold(c);
        const want = UNIT_CLASSES.reduce((s, k) => s + t.units[k], 0);
        cmd({ type: 'recruitDivision', country: c, province: p, template: t.id, count: 1 });
        const got = sim.training.length - n;
        if (ok('дивизия: найм', got > 0) && got !== want) issue('дивизия нанята не целиком', `${c} ${got}/${want}`);
        if (!got && gold(c) < g - 0.01) issue('дивизия не нанята, а золото ушло', `${c}`);
      }
    }
    else { const a = pick(myArmies(c)); if (a) { cmd({ type: 'setArmyTemplate', country: c, army: a.id, template: t.id }); ok('армия по шаблону', a.template === t.id); } }
    if (R.chance(0.03)) { cmd({ type: 'deleteTemplate', country: c, id: t.id }); ok('шаблон: удалить', !tpl().some((x) => x.id === t.id)); }
  }],
  mobilize: [1, (c) => { const on = sim.enemiesOf(c).length > 0; if (sim.countries.get(c)!.mobilized === on) return; cmd({ type: 'setMobilized', country: c, on }); ok('мобилизация', sim.countries.get(c)!.mobilized === on); }],
  governor: [2, (c) => {
    const p = pick(myCities(c)); if (!p) return;
    const f = R.pick(['income', 'science', 'army', 'balanced', 'manual'] as const);
    cmd({ type: 'setFocus', country: c, focus: f, province: R.chance(0.5) ? p : undefined }); ok('наместник: уклон', true);
    const b = pick(BUILDINGS.filter((x) => !governor.queueBlock(sim, c, p, x.id)));
    if (b) { cmd({ type: 'queueBuild', country: c, province: p, building: b.id }); ok('очередь стройки', (sim.buildQueue.get(p)?.items ?? []).includes(b.id) || sim.construction.get(p)?.building === b.id); }
    if (R.chance(0.2)) { cmd({ type: 'buildAll', country: c, building: R.pick(BUILDINGS).id }); ok('строить везде', true); }
  }],
  // корпуса
  corps: [3, (c) => {
    const free = idle(c);
    const mine = [...sim.corps.values()].filter((k) => k.owner === c);
    if (free.length >= 3 && mine.length < 3) { const n = sim.corps.size; cmd({ type: 'createCorps', country: c, armies: free.slice(0, R.int(2, 5)).map((a) => a.id) }); ok('корпус: создать', sim.corps.size > n); return; }
    const k = pick(mine); if (!k) return;
    const enemy = pick(sim.enemiesOf(c).filter((e) => command.frontLine(sim, c, e).length));
    const r = R.next();
    if (enemy && r < 0.4) { cmd({ type: 'corpsOrder', country: c, corps: k.id, order: { kind: 'front', enemy, advance: R.chance(0.6) } }); ok('корпус: фронт', k.order.kind === 'front'); }
    else if (enemy && r < 0.6) {
      const line = command.frontLine(sim, c, enemy); const s = pick(line)!;
      const ch = [s]; for (let i = 0; i < R.int(2, 6); i++) { const n = sim.prov(ch[ch.length - 1]).neighbors.filter((x) => x <= L && !ch.includes(x) && sim.owners.get(x) === enemy); if (!n.length) break; ch.push(R.pick(n)); }
      if (ch.length > 1) { if (k.order.kind !== 'front' || k.order.enemy !== enemy) cmd({ type: 'corpsOrder', country: c, corps: k.id, order: { kind: 'front', enemy, advance: true } }); /* как Ctrl+ПКМ: фронт ставится сам */ cmd({ type: 'corpsArrow', country: c, corps: k.id, chain: ch }); ok('корпус: стрелка', (k.arrows ?? []).length > 0); }
    } else if (r < 0.75) { const city = pick([...sim.cities].filter((p) => enemy && sim.owners.get(p) === enemy)); if (city) { cmd({ type: 'corpsOrder', country: c, corps: k.id, order: { kind: 'siege', city } }); ok('корпус: осада региона', k.order.kind === 'siege'); } }
    else if (r < 0.85) { const t = Object.fromEntries(UNIT_CLASSES.map((x) => [x, x === 'inf' ? R.int(4, 10) : R.int(0, 4)])) as never; cmd({ type: 'corpsTemplate', country: c, corps: k.id, template: t, mobilize: R.chance(0.5) }); ok('корпус: шаблон', true); }
    else if (r < 0.95) { const cap = sim.capitals.get(c); if (cap) { cmd({ type: 'corpsOrder', country: c, corps: k.id, order: { kind: 'defend', center: cap, area: [] } }); ok('корпус: оборона', k.order.kind === 'defend'); } }
    else { cmd({ type: 'disbandCorps', country: c, corps: k.id }); ok('корпус: распустить', !sim.corps.has(k.id)); }
  }],
  // дипломатия: война со слабым соседом, мир, вассал, вступление в войну союзника
  war: [1, (c) => {
    if (sim.enemiesOf(c).length) return;
    const t = pick(nb(c).filter((x) => !diplo.warBlock(sim, c, x) && diplo.power(sim, x) < diplo.power(sim, c) * 0.6)); if (!t) return;
    cmd({ type: 'declareWar', country: c, target: t }); ok('объявить войну', sim.atWar(c, t));
  }],
  peace: [2, (c) => {
    for (const e of sim.enemiesOf(c)) {
      const w = sim.wars.find((x) => (x.a === c && x.b === e) || (x.a === e && x.b === c));
      if (!w || sim.tick - (w.since ?? 0) < 48 * 3) continue;
      const before = sim.wars.length;
      const occ = owned(e).some((p) => sim.controllers.get(p) === c);
      cmd({ type: 'offerPeace', country: c, target: e, takeOccupied: occ, vassal: occ && R.chance(0.2) });
      ok('мир: предложить', sim.wars.length < before || !!sim.conference);
      return;
    }
  }],
  vassal: [1, (c) => { const t = pick(nb(c).filter((x) => !PLAYERS.includes(x) && diplo.evaluate(sim, c, x, 'vassalize').accept)); if (!t) return; cmd({ type: 'diplo', country: c, target: t, action: 'vassalize' }); ok('вассал', !!diplo.findTreaty(sim, 'vassal', c, t)); }],
  release: [1, (c) => { const v = sim.treaties.find((t) => t.kind === 'vassal' && t.a === c); if (!v || R.chance(0.7)) return; cmd({ type: 'diplo', country: c, target: v.b, action: 'releaseVassal' }); ok('отпустить вассала', !diplo.findTreaty(sim, 'vassal', c, v.b)); }],
  joinWar: [1, (c) => {
    for (const t of sim.treaties.filter((x) => x.kind === 'alliance' && (x.a === c || x.b === c))) {
      const ally = t.a === c ? t.b : t.a;
      const e = pick(sim.enemiesOf(ally).filter((x) => !diplo.joinBlock(sim, c, ally, x)));
      if (e) { cmd({ type: 'joinWar', country: c, ally, enemy: e }); ok('вступить в войну союзника', sim.atWar(c, e)); return; }
    }
    const t = pick(nb(c).filter((x) => diplo.evaluate(sim, c, x, 'alliance').accept));
    if (t) { cmd({ type: 'diplo', country: c, target: t, action: 'alliance' }); ok('союз', !!diplo.findTreaty(sim, 'alliance', c, t)); }
  }],
  upgrade: [2, (c) => { const a = pick(myArmies(c).filter((x) => !sim.upgradeBlock(c, x.id))); if (!a) return; const g = gold(c); cmd({ type: 'upgrade', country: c, army: a.id }); ok('перевооружение', gold(c) < g); }],
  splitMerge: [2, (c) => {
    const a = pick(idle(c).filter((x) => men(x) >= 4000)); if (!a) return;
    const n = myArmies(c).length, total = men(a);
    cmd({ type: 'split', country: c, army: a.id, mode: 'half' });
    if (ok('разделить армию', myArmies(c).length === n + 1)) {
      const parts = sim.armiesAt(a.province).filter((x) => x.owner === c && !x.inBattle);
      const sum = parts.reduce((s, x) => s + men(x), 0); // до слияния: объекты армий меняются на месте
      cmd({ type: 'mergeArmies', country: c, armies: parts.map((x) => x.id) });
      const after = sim.armiesAt(a.province).filter((x) => x.owner === c && !x.inBattle);
      if (ok('объединить армии', after.length === 1) && Math.abs(men(after[0]) - sum) > 1) issue('объединение потеряло людей', `${c} ${total}: ${sum} → ${men(after[0])}`);
    }
  }],
  cancel: [1, (c) => {
    const t = pick(sim.training.filter((x) => x.country === c));
    if (t) { const g = gold(c); cmd({ type: 'cancelTraining', country: c, ids: [t.id] }); if (ok('отмена найма', !sim.training.some((x) => x.id === t.id)) && gold(c) < g) issue('отмена найма отняла золото', `${c}`); }
    const k = pick([...sim.construction.values()].filter((x) => sim.owners.get(x.province) === c));
    if (k && R.chance(0.3)) { cmd({ type: 'cancelBuild', country: c, province: k.province }); ok('отмена стройки', !sim.construction.has(k.province)); }
  }],
};
const ACT_NAMES = Object.keys(ACTS).sort();
const ACT_TOTAL = ACT_NAMES.reduce((s, k) => s + ACTS[k][0], 0);

const pendingLandings: { fleet: number; target: number; armies: number[]; at: number }[] = [];
const foundings: { c: string; p: number; at: number }[] = [];

/** ответы «игрока»: предложения ИИ, мир, сделки, выборы, конференция */
function answers(c: string) {
  for (const k of [...sim.pendingProposals].filter((x) => x.split('>')[1] === c)) { const [from, , p] = k.split('>'); cmd({ type: 'answerProposal', country: c, from, proposal: p as 'pact', accept: R.chance(0.6) }); ok('ответ на предложение', !sim.pendingProposals.has(k)); }
  for (const k of [...sim.pendingPeace.keys()].filter((x) => x.endsWith('>' + c))) { const from = k.split('>')[0]; const acc = R.chance(0.7); cmd({ type: 'answerPeace', country: c, from, accept: acc }); if (ok('ответ на мир', !sim.pendingPeace.has(k)) && acc && sim.atWar(c, from) && !sim.conference) issue('принятый мир не заключён', `${from}>${c}`); }
  for (const [id, d] of [...sim.pendingDeals.entries()].filter(([, x]) => x.to === c)) { cmd({ type: 'answerDeal', country: c, id, accept: R.chance(0.5) }); ok('ответ на сделку', !sim.pendingDeals.has(id)); }
  const el = sim.elections.find((e) => e.country === c);
  if (el) { const before = sim.countries.get(c)!.ruler?.name; const i = R.int(0, el.candidates.length - 1); const name = el.candidates[i].name; cmd({ type: 'elect', country: c, index: i }); if (ok('выборы', !sim.elections.some((e) => e.country === c)) && sim.countries.get(c)!.ruler?.name !== name) issue('выбран не тот кандидат', `${c}: ${before} → ${sim.countries.get(c)!.ruler?.name}, ждали ${name}`); }
  if (sim.conference && conference.current(sim) === c) {
    const conf = sim.conference;
    const loserLand = owned(conf.loser).filter((p) => !conf.taken[p]);
    const acts = [{ kind: 'vassal' }, { kind: 'reparations' }, ...loserLand.slice(0, 40).map((p) => ({ kind: 'take', province: p }))].filter((a) => !conference.actBlock(sim, c, a as never));
    const a = (R.chance(0.85) ? pick(acts) : undefined) ?? { kind: 'pass' };
    const turn = conf.turn, passed = conf.passed.length;
    cmd({ type: 'conferenceAct', country: c, act: a as never });
    ok(`конференция: ${a.kind}`, !sim.conference || sim.conference.turn !== turn || sim.conference.passed.length !== passed || a.kind !== 'pass');
    if (sim.conference && conference.current(sim) === c && a.kind === 'pass') issue('конференция: «пас» не передал ход', `${c}`);
  }
}

// ---------- проверки целостности и смысла ----------
let staleCorps = new Set<string>();
function check() {
  seenPrev = seenNow; seenNow = new Set();
  const isAlive = (c: string) => c === 'rebels' || !!sim.countries.get(c)?.alive;
  for (const [p, o] of sim.owners) if (!isAlive(o)) { issue('провинция у мёртвой страны', `${p} ${o}`); break; }
  for (const c of sim.countries.values()) {
    if (!c.alive || c.id === 'rebels') continue;
    const cap = sim.capitals.get(c.id);
    if (cap && sim.owners.get(cap) !== c.id) issue('столица не своя', `${c.id} ${cap} у ${sim.owners.get(cap)}`);
    for (const k of ['gold', 'production', 'manpower', 'science', 'exhaustion', 'legitimacy'] as const) if (!Number.isFinite(c[k] as number)) issue(`NaN у страны (${k})`, `${c.id}`);
    if (c.ruler?.army && !sim.armies.has(c.ruler.army) && ![...sim.fleets.values()].some((f) => f.cargo.some((a) => a.id === c.ruler!.army))) issue('правитель ведёт несуществующую армию', `${c.id} #${c.ruler.army}`);
  }
  for (const [p, ctl] of sim.controllers) { const o = sim.owners.get(p); if (o && ctl !== 'rebels' && o !== 'rebels' && !sim.atWar(ctl, o)) issue('занятая провинция без войны', `${p}: ${o} занята ${ctl}`); }
  const ids = new Set<number>();
  for (const a of sim.armies.values()) {
    if (!isAlive(a.owner)) issue('армия мёртвой страны', `${a.owner} ${a.name}`);
    if (a.province < 1 || a.province > L) issue('армия не на суше', `${a.owner} ${a.name} ${a.province}`);
    for (const k of UNIT_CLASSES) if (!Number.isFinite(a.men[k]) || a.men[k] < -1e-6) { issue('люди армии NaN/отрицательные', `${a.owner} ${a.name}`); break; }
    ids.add(a.id);
  }
  for (const f of sim.fleets.values()) {
    if (!isAlive(f.owner)) issue('флот мёртвой страны', `${f.owner} ${f.name}`);
    const cap = naval.capacity(f), load = f.cargo.reduce((s, a) => s + men(a), 0);
    if (load > cap + 1001) issue('груз больше вместимости транспортов', `${f.owner} ${f.name} ${Math.round(load)}/${Math.round(cap)}`);
    for (const a of f.cargo) { if (ids.has(a.id)) issue('армия и на борту, и на суше', `${f.owner} ${a.name}`); ids.add(a.id); }
    if (!isSea(f.zone) && !naval.canDock(sim, f.owner, f.zone) && !f.path.length) lasting('флот стоит в чужом порту', `${f.id}`, `${f.owner} ${f.name} в ${f.zone} (${sim.owners.get(f.zone)})`);
  }
  for (const w of sim.airWings.values()) {
    if (!isAlive(w.owner)) issue('авиакрыло мёртвой страны', `${w.owner} ${w.name}`);
    if (!w.transit && (sim.owners.get(w.base) !== w.owner || sim.controllers.has(w.base))) lasting('авиакрыло на чужой базе', `${w.id}`, `${w.owner} ${w.name} база ${w.base} у ${sim.owners.get(w.base)}/${sim.controllers.get(w.base) ?? '—'}`);
  }
  const inCorps = new Map<number, number>();
  const stale = new Set<string>();
  for (const k of sim.corps.values()) {
    if (!isAlive(k.owner)) issue('корпус мёртвой страны', `${k.owner} ${k.name}`);
    for (const id of k.armies) {
      if (inCorps.has(id)) issue('армия в двух корпусах', `#${id}`);
      inCorps.set(id, k.id);
      if (!ids.has(id)) { stale.add(`${k.id}:${id}`); if (staleCorps.has(`${k.id}:${id}`)) issue('корпус со ссылкой на пропавшую армию', `${k.owner} ${k.name} #${id}`); }
    }
  }
  staleCorps = stale;
  for (const t of sim.training) if (sim.owners.get(t.province) !== t.country) lasting('найм в чужой провинции', `${t.id}`, `${t.country} ${t.province} у ${sim.owners.get(t.province)}`);
  for (const t of sim.shipTraining) if (sim.owners.get(t.province) !== t.country) issue('верфь в чужой провинции', `${t.country} ${t.province}`);
  for (const t of sim.airTraining) if (sim.owners.get(t.province) !== t.country) issue('аэродромный найм в чужой провинции', `${t.country} ${t.province}`);
  for (const k of sim.construction.values()) if (!sim.owners.has(k.province)) issue('стройка на ничьей земле', `${k.province}`);
  for (const f of sim.founding.values()) if (sim.owners.get(f.province) !== f.country) lasting('основание города в чужой провинции', `${f.province}`, `${f.country} ${f.province} у ${sim.owners.get(f.province)}`);
  for (const [p, e] of sim.buildQueue) if (sim.owners.get(p) !== e.country && e.items.length) lasting('очередь стройки в чужом городе', `${p}`, `${e.country} ${p}`);
  for (const p of sim.payments) if (!isAlive(p.from) || !isAlive(p.to)) issue('выплата мёртвой стране', JSON.stringify(p));
  for (const l of sim.leases) if (!isAlive(l.from) || !isAlive(l.to)) issue('аренда у мёртвой страны', JSON.stringify(l));
  for (const t of sim.treaties) {
    if (!isAlive(t.a) || !isAlive(t.b)) issue('договор с мёртвой страной', `${t.kind} ${t.a}-${t.b}`);
    if ((t.kind === 'vassal' || t.kind === 'alliance') && sim.atWar(t.a, t.b)) issue(`${t.kind === 'vassal' ? 'вассал' : 'союзник'} воюет с партнёром`, `${t.a}-${t.b}`);
  }
  for (const d of sim.pendingDeals.values()) if (!isAlive(d.from) || !isAlive(d.to)) issue('сделка с мёртвой страной ждёт ответа', `${d.from}>${d.to}`);
  for (const w of sim.wars) if (!isAlive(w.a) || !isAlive(w.b)) issue('война с мёртвой страной', `${w.a}-${w.b}`);
  if (sim.conference) {
    if (!isAlive(sim.conference.loser)) issue('конференция по мёртвой стране', sim.conference.loser);
    confAge = confAge || sim.tick;
    if (sim.tick - confAge > 48 * 2) issue('конференция идёт дольше 2 лет', `${sim.conference.loser} ход ${sim.conference.parts[sim.conference.turn]}`);
  } else confAge = 0;
  // высадки: армия должна оказаться на берегу (или флот ещё в пути / в бою / погиб)
  for (let i = pendingLandings.length - 1; i >= 0; i--) {
    const l = pendingLandings[i], f = sim.fleets.get(l.fleet);
    if (!f || !f.cargo.length) { pendingLandings.splice(i, 1); ok('высадка: на берегу', !f || l.armies.some((id) => sim.armies.has(id))); continue; }
    if (sim.tick - l.at > 48 * 2 && !f.path.length && !f.inBattle) { if (f.landAt) issue('десант стоит на борту 2+ года', `${f.owner} ${f.name} цель ${l.target} landAt ${f.landAt}`); pendingLandings.splice(i, 1); }
  }
  for (let i = foundings.length - 1; i >= 0; i--) {
    const x = foundings[i];
    if (sim.cities.has(x.p)) { ok('город основан', true); foundings.splice(i, 1); }
    else if (!sim.founding.has(x.p)) { foundings.splice(i, 1); if (sim.owners.get(x.p) === x.c) issue('основание города пропало без причины', `${x.c} ${x.p}`); }
  }
}
let confAge = 0;

function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}
let reloadChecks = 0, reloadFails = 0;
/** загрузка тем же путём, что в игре: runner.handle('save') → runner.handle('load') */
function reloadViaRunner() {
  const reply = runner.handle({ type: 'save', requestId: 1, name: 'rare' });
  if (!reply || reply.type !== 'saved') { issue('save через runner не ответил', String(reply?.type)); return; }
  // каждой копии — своё чистое сохранение: fromSave берёт объекты как есть, и шаги одной копии меняли бы другую
  const raw = JSON.stringify(reply.save);
  const fresh = () => JSON.parse(raw) as SaveGame;
  const save = fresh();
  const twin = Simulation.fromSave(map, scenario, fresh());
  const r2 = new SimRunner(() => {}, 0, (s, snap) => { for (const p of s.players) fog.filterSnapshot(s, snap, p); });
  r2.init(map, scenario); r2.stop();
  r2.handle({ type: 'load', save });
  r2.stop();
  const loaded = r2.sim!;
  for (const s of [loaded, twin]) { s.players = new Set(PLAYERS); s.paused = false; }
  for (let i = 0; i < 24; i++) { loaded.step(); twin.step(); loaded.events = []; twin.events = []; }
  reloadChecks++;
  if (stable(loaded.toSave()) !== stable(twin.toSave())) { reloadFails++; issue('загрузка через runner расходится', `тик ${sim.tick}`); }
  // дальше играем загруженной копией — проверяем, что после загрузки всё продолжает работать
  if (R.chance(0.5)) {
    const s2 = Simulation.fromSave(map, scenario, fresh());
    s2.players = new Set(PLAYERS); s2.paused = false; s2.fog = sim.fog;
    runner = new SimRunner(() => {}, 0, (s, snap) => { for (const p of s.players) fog.filterSnapshot(s, snap, p); });
    runner.sim = s2; sim = s2;
    ok('игра после загрузки', true);
  }
}

// RARE_TRACE=1 — после каждой команды и шага: армия одновременно на борту и на суше (поиск раздвоения)
const TRACE = process.env.RARE_TRACE === '1';
let dupSeen = false;
function dupCheck(where: string) {
  if (dupSeen) return;
  for (const f of sim.fleets.values()) for (const a of f.cargo) if (sim.armies.has(a.id)) {
    dupSeen = true;
    console.log(`РАЗДВОЕНИЕ ${where}, тик ${sim.tick}: ${a.owner} ${a.name} (#${a.id}) во флоте ${f.name} и на суше в ${sim.armies.get(a.id)!.province}; тот же объект: ${sim.armies.get(a.id) === a}`);
    console.log(recent.slice(-8).join('\n'));
  }
}

// ---------- партия ----------
let crash: string | null = null;
const t0 = performance.now();
outer: for (let y = 0; y < years; y++) {
  for (let i = 0; i < 48; i++) {
    try {
      for (const c of PLAYERS) {
        if (!sim.countries.get(c)?.alive) continue;
        answers(c);
        if (TRACE) dupCheck(`после ответов (${c})`);
        if (i % 4) continue;
        for (let n = R.int(1, 3); n > 0; n--) {
          let r = R.next() * ACT_TOTAL;
          for (const k of ACT_NAMES) { r -= ACTS[k][0]; if (r <= 0) { ACTS[k][1](c); if (TRACE) dupCheck(`после действия ${k} (${c})`); break; } }
        }
      }
      sim.paused = false;
      if (TRACE) dupCheck('до шага');
      sim.step();
      if (TRACE) dupCheck('после шага');
      if (i % 6 === 0) runner.flush(true); // снимок с туманом для каждого игрока
      if (TRACE) dupCheck('после снимка');
      sim.events = [];
      if (sim.tick % 12 === 0) check();
      if (TRACE) dupCheck('после проверок');
    } catch (e) {
      crash = `тик ${sim.tick}: ${(e as Error).stack?.split('\n').slice(0, 7).join(' | ')}\nпоследние команды:\n${recent.join('\n')}`;
      try { writeFileSync(`${out}.crash.save.json`, JSON.stringify({ crash, players: PLAYERS, sim: sim.toSave() })); } catch { /* не важно */ }
      break outer;
    }
  }
  if (y % 7 === 3) { try { reloadViaRunner(); } catch (e) { crash = `загрузка, тик ${sim.tick}: ${(e as Error).stack?.split('\n').slice(0, 7).join(' | ')}`; break; } }
  if (PLAYERS.every((c) => !sim.countries.get(c)?.alive)) break;
}
const res = {
  scenario: scenarioId, seed, years, ranYears: Math.floor(sim.tick / 48), players: PLAYERS.map((c) => ({ id: c, alive: !!sim.countries.get(c)?.alive, provinces: sim.countries.get(c)?.provinces ?? 0, era: sim.countries.get(c)?.era })),
  wallMs: Math.round(performance.now() - t0), tried, done, crash, issues, reloadChecks, reloadFails,
};
writeFileSync(out, JSON.stringify(res, null, 1));
const doneN = Object.values(done).reduce((s, x) => s + x, 0);
console.log(`rare ${scenarioId} #${seed}: ${res.ranYears} лет, игроки ${PLAYERS.join(', ')}; удачных действий ${doneN}; ${crash ? 'ПАДЕНИЕ' : 'без падений'}; проблем ${Object.keys(issues).length}; загрузка ≠ ${reloadFails}/${reloadChecks}`);
