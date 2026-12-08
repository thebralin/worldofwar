// «Случайный игрок» (обкатка 2026-12-08): ИИ не пользуется командами игрока, поэтому они обкатываются отдельно.
// Две страны отдаются «игрокам», которые каждые несколько тиков шлют случайные команды через тот же SimRunner,
// что в воркере и на LAN-сервере (тот же разбор команд + снимок и туман войны после каждой). Остальные страны — ИИ.
// Ловит: исключения, NaN/отрицательные числа, армии вне суши, расхождение «сохранение → загрузка».
// npx tsx tools/soak/fuzz.ts <сценарий> <зерно> <лет> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SimRunner } from '../../src/sim/runner';
import { Simulation } from '../../src/sim/Simulation';
import { Rng } from '../../src/sim/rng';
import * as fog from '../../src/sim/fog';
import * as conference from '../../src/sim/conference';
import { BUILDINGS } from '../../src/data/buildings';
import { TECHS } from '../../src/data/tech';
import { GOV } from '../../src/data/rulers';
import { UNIT_CLASSES, type MapData, type Scenario, type ToSim } from '../../src/data/types';

const [scenarioId = '264bc', seedArg = '1', yearsArg = '50', out = 'fuzz.json'] = process.argv.slice(2);
const seed = +seedArg, years = +yearsArg;
const root = join(import.meta.dirname, '../..');
const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;

const runner = new SimRunner(() => {}, 0, (sim, snap) => { for (const p of sim.players) fog.filterSnapshot(sim, snap, p); });
runner.init(map, scenario);
runner.stop();
const sim = runner.sim!;
sim.rng = new Rng(seed * 7919 + 13);
class FRng extends Rng { int(a: number, b: number) { return a + Math.floor(this.next() * (b - a + 1)); } }
const R = new FRng(seed * 104729 + 7); // свой генератор у «игроков» — ход мира от него не зависит
const alive = () => [...sim.countries.values()].filter((c) => c.alive && c.id !== 'rebels').map((c) => c.id);
// игроки: одна из крупных стран и одна случайная
const big = alive().sort((a, b) => sim.countries.get(b)!.provinces - sim.countries.get(a)!.provinces || (a < b ? -1 : 1));
const P1 = big[R.int(0, 4)];
let P2 = R.pick(alive());
if (P2 === P1) P2 = big[5];
runner.handle({ type: 'setPlayers', players: [P1, P2] });
runner.handle({ type: 'setFog', on: true });
sim.paused = false;

// ---------- случайные команды ----------
const L = map.landCount;
const pick = <T,>(a: T[]): T | undefined => (a.length ? a[R.int(0, a.length - 1)] : undefined);
const mineOf = <T extends { owner: string }>(it: Iterable<T>, c: string) => [...it].filter((x) => x.owner === c);
function near(p: number, steps: number): number {
  let cur = p;
  for (let i = 0; i < steps; i++) { const n = sim.prov(cur).neighbors.filter((x) => x <= L); if (!n.length) break; cur = pick(n)!; }
  return cur;
}
/** провинция-цель: чаще рядом с армией, иногда где угодно, изредка мусор (море, несуществующая) */
function target(from: number): number {
  const r = R.next();
  if (r < 0.65) return near(from, R.int(1, 7));
  if (r < 0.93) return R.int(1, L);
  return R.pick([L + 1, sim.map.provinces.length, 0, -1, 999999]);
}
const ownedProv = (c: string) => { const l: number[] = []; for (const [p, o] of sim.owners) if (o === c) l.push(p); return l; };
const ownedCities = (c: string) => [...sim.cities].filter((p) => sim.owners.get(p) === c);
const neighborsOf = (c: string) => { const s = new Set<string>(); for (const p of ownedProv(c)) for (const n of sim.prov(p).neighbors) { const o = sim.owners.get(n); if (o && o !== c) s.add(o); } return [...s].sort(); };
const otherCountry = (c: string) => (R.chance(0.7) ? pick(neighborsOf(c)) : pick(alive().filter((x) => x !== c))) ?? 'rome';
const armyId = (c: string) => (R.chance(0.95) ? pick(mineOf(sim.armies.values(), c))?.id : pick([...sim.armies.keys()])) ?? 999999;
const armyIds = (c: string) => { const m = mineOf(sim.armies.values(), c).map((a) => a.id); return m.filter(() => R.chance(0.5)); };

type Gen = (c: string) => ToSim | null;
const GENS: Record<string, [number, Gen]> = {
  move: [14, (c) => { const a = sim.armies.get(armyId(c)); return a ? { type: 'move', country: c, army: a.id, target: target(a.province) } : null; }],
  moveMany: [4, (c) => { const ids = armyIds(c); const a = sim.armies.get(ids[0]); return a ? { type: 'moveMany', country: c, armies: ids, target: target(a.province) } : null; }],
  stop: [2, (c) => ({ type: 'stop', country: c, army: armyId(c) })],
  stopMany: [1, (c) => ({ type: 'stopMany', country: c, armies: armyIds(c) })],
  split: [3, (c) => ({ type: 'split', country: c, army: armyId(c), mode: R.chance(0.5) ? 'half' : R.pick(UNIT_CLASSES) })],
  merge: [2, (c) => { const a = sim.armies.get(armyId(c)); return a ? { type: 'merge', country: c, province: a.province } : null; }],
  mergeArmies: [2, (c) => ({ type: 'mergeArmies', country: c, armies: armyIds(c) })],
  disband: [1, (c) => ({ type: 'disband', country: c, army: armyId(c) })],
  upgrade: [2, (c) => ({ type: 'upgrade', country: c, army: armyId(c) })],
  leadArmy: [1, (c) => ({ type: 'leadArmy', country: c, army: armyId(c) })],
  recruit: [10, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'recruit', country: c, province: p, unit: R.pick(UNIT_CLASSES), count: R.int(1, 6) } : null; }],
  cancelTraining: [1, (c) => ({ type: 'cancelTraining', country: c, ids: sim.training.filter((t) => t.country === c && R.chance(0.5)).map((t) => t.id) })],
  saveTemplate: [1, (c) => { const u = Object.fromEntries(UNIT_CLASSES.map((k) => [k, R.int(0, 4)])) as Record<(typeof UNIT_CLASSES)[number], number>; return { type: 'saveTemplate', country: c, template: { name: 'шаблон', units: u } }; }],
  recruitDivision: [2, (c) => { const p = pick(ownedCities(c)); const t = pick([...sim.templates.values()].filter((x) => x.owner === c)); return p && t ? { type: 'recruitDivision', country: c, province: p, template: t.id, count: R.int(1, 2) } : null; }],
  setArmyTemplate: [1, (c) => { const t = pick([...sim.templates.values()].filter((x) => x.owner === c)); return { type: 'setArmyTemplate', country: c, army: armyId(c), template: t && R.chance(0.8) ? t.id : null }; }],
  build: [6, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'build', country: c, province: p, building: R.pick(BUILDINGS).id } : null; }],
  cancelBuild: [1, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'cancelBuild', country: c, province: p } : null; }],
  queueBuild: [2, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'queueBuild', country: c, province: p, building: R.pick(BUILDINGS).id } : null; }],
  unqueueBuild: [1, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'unqueueBuild', country: c, province: p, index: R.int(-1, 3) } : null; }],
  buildAll: [1, (c) => ({ type: 'buildAll', country: c, building: R.pick(BUILDINGS).id })],
  setFocus: [1, (c) => ({ type: 'setFocus', country: c, focus: R.pick(['manual', 'income', 'science', 'army', 'balanced', null] as const), province: R.chance(0.5) ? pick(ownedCities(c)) : undefined })],
  research: [3, (c) => ({ type: 'research', country: c, tech: R.chance(0.9) ? R.pick(TECHS).id : null })],
  declareWar: [2, (c) => ({ type: 'declareWar', country: c, target: otherCountry(c) })],
  offerPeace: [3, (c) => { const e = pick(sim.enemiesOf(c)); return e ? { type: 'offerPeace', country: c, target: e, takeOccupied: R.chance(0.5), vassal: R.chance(0.15) } : null; }],
  joinWar: [1, (c) => { const ally = otherCountry(c); const e = pick(sim.enemiesOf(ally)); return e ? { type: 'joinWar', country: c, ally, enemy: e } : null; }],
  diplo: [4, (c) => ({ type: 'diplo', country: c, target: otherCountry(c), action: R.pick(['gift', 'pact', 'alliance', 'trade', 'vassalize', 'cancelPact', 'cancelAlliance', 'cancelTrade', 'cancelAccess', 'releaseVassal'] as const) })],
  answerProposal: [3, (c) => { const k = pick([...sim.pendingProposals].filter((x) => x.split('>')[1] === c)); if (!k) return null; const [from, , p] = k.split('>'); return { type: 'answerProposal', country: c, from, proposal: p as 'pact', accept: R.chance(0.6) }; }],
  answerPeace: [3, (c) => { const k = pick([...sim.pendingPeace.keys()].filter((x) => x.endsWith('>' + c))); return k ? { type: 'answerPeace', country: c, from: k.split('>')[0], accept: R.chance(0.6) } : null; }],
  proposeDeal: [2, (c) => {
    const to = otherCountry(c), mine = ownedProv(c), theirs = ownedProv(to);
    const item = (own: number[]) => R.pick([{ kind: 'gold', amount: R.int(1, 300) }, { kind: 'goldYearly', amount: R.int(1, 30), years: R.int(1, 10) }, { kind: 'province', province: pick(own) ?? 1 }, { kind: 'resource', resource: R.pick(['iron', 'horses', 'oil'] as const), years: R.int(1, 10) }] as const);
    return { type: 'proposeDeal', country: c, deal: { from: c, to, give: R.chance(0.6) ? [item(mine)] : [], take: R.chance(0.6) ? [item(theirs)] : [], treaties: R.chance(0.3) ? [R.pick(['pact', 'trade', 'alliance', 'access'] as const)] : [] } };
  }],
  answerDeal: [2, (c) => { const d = pick([...sim.pendingDeals.entries()].filter(([, x]) => x.to === c)); return d ? { type: 'answerDeal', country: c, id: d[0], accept: R.chance(0.5) } : null; }],
  buildShips: [3, (c) => { const p = pick(ownedCities(c).filter((x) => sim.prov(x).coastal)); return p ? { type: 'buildShips', country: c, province: p, count: R.int(1, 3), cls: R.pick(['line', 'light', 'transport', 'sub', 'carrier'] as const) } : null; }],
  fleetMove: [4, (c) => { const f = pick(mineOf(sim.fleets.values(), c)); return f ? { type: 'fleetMove', country: c, fleet: f.id, target: R.chance(0.7) ? R.int(L + 1, sim.map.provinces.length) : R.int(1, L) } : null; }],
  fleetStop: [1, (c) => { const f = pick(mineOf(sim.fleets.values(), c)); return f ? { type: 'fleetStop', country: c, fleet: f.id } : null; }],
  embark: [3, (c) => { const f = pick(mineOf(sim.fleets.values(), c)); return f ? { type: 'embark', country: c, army: armyId(c), fleet: f.id } : null; }],
  unload: [2, (c) => { const f = pick(mineOf(sim.fleets.values(), c)); return f ? { type: 'unload', country: c, fleet: f.id } : null; }],
  disbandFleet: [1, (c) => { const f = pick(mineOf(sim.fleets.values(), c)); return f ? { type: 'disbandFleet', country: c, fleet: f.id } : null; }],
  buildAir: [2, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'buildAir', country: c, province: p, count: R.int(1, 3) } : null; }],
  airMission: [3, (c) => { const w = pick(mineOf(sim.airWings.values(), c)); return w ? { type: 'airMission', country: c, wing: w.id, mission: R.pick(['idle', 'support', 'superiority', 'bomb'] as const), target: R.chance(0.8) ? R.int(1, L) : null } : null; }],
  airRebase: [1, (c) => { const w = pick(mineOf(sim.airWings.values(), c)); const p = pick(ownedCities(c)); return w && p ? { type: 'airRebase', country: c, wing: w.id, base: p } : null; }],
  disbandAir: [1, (c) => { const w = pick(mineOf(sim.airWings.values(), c)); return w ? { type: 'disbandAir', country: c, wing: w.id } : null; }],
  heirFocus: [1, (c) => ({ type: 'heirFocus', country: c, focus: R.pick(['military', 'economy', 'diplomacy', 'science'] as const) })],
  setGov: [1, (c) => ({ type: 'setGov', country: c, gov: R.pick(Object.keys(GOV)) as 'monarchy' })],
  elect: [1, (c) => ({ type: 'elect', country: c, index: R.int(-1, 3) })],
  bolster: [1, (c) => ({ type: 'bolster', country: c })],
  foundCity: [2, (c) => { const p = pick(ownedProv(c)); return p ? { type: 'foundCity', country: c, province: p } : null; }],
  sack: [1, (c) => { const a = sim.armies.get(armyId(c)); return a ? { type: 'sack', country: c, province: a.province } : null; }],
  settle: [2, (c) => { const p = pick(ownedProv(c)); return p ? { type: 'settle', country: c, provinces: [near(p, R.int(1, 3)), R.int(1, L)] } : null; }],
  unsettle: [1, (c) => ({ type: 'unsettle', country: c, provinces: [R.int(1, L)] })],
  recruitColonial: [1, (c) => { const p = pick(ownedCities(c)); return p ? { type: 'recruitColonial', country: c, province: p, count: R.int(1, 3) } : null; }],
  setMobilized: [1, (c) => ({ type: 'setMobilized', country: c, on: R.chance(0.5) })],
  createCorps: [3, (c) => ({ type: 'createCorps', country: c, armies: armyIds(c) })],
  corpsAdd: [2, (c) => { const k = pick(mineOf(sim.corps.values(), c)); return k ? { type: 'corpsAdd', country: c, corps: k.id, armies: armyIds(c) } : null; }],
  corpsRemove: [1, (c) => ({ type: 'corpsRemove', country: c, armies: armyIds(c) })],
  disbandCorps: [1, (c) => { const k = pick(mineOf(sim.corps.values(), c)); return k ? { type: 'disbandCorps', country: c, corps: k.id } : null; }],
  corpsOrder: [5, (c) => {
    const k = pick(mineOf(sim.corps.values(), c)); if (!k) return null;
    const a = sim.armies.get(k.armies[0] ?? -1); const from = a?.province ?? pick(ownedProv(c)) ?? 1;
    const enemy = pick(sim.enemiesOf(c)) ?? otherCountry(c);
    const order = R.pick([{ kind: 'none' }, { kind: 'defend', center: near(from, 2), area: [] }, { kind: 'attack', target: target(from) }, { kind: 'siege', city: pick([...sim.cities]) ?? 1 }, { kind: 'front', enemy, advance: R.chance(0.6) }] as const);
    return { type: 'corpsOrder', country: c, corps: k.id, order: order as never };
  }],
  corpsArrow: [2, (c) => { const k = pick(mineOf(sim.corps.values(), c)); if (!k) return null; const s = sim.armies.get(k.armies[0] ?? -1)?.province ?? 1; const ch = [s]; for (let i = 0; i < R.int(1, 5); i++) ch.push(near(ch[ch.length - 1], 1)); return { type: 'corpsArrow', country: c, corps: k.id, chain: ch }; }],
  corpsTemplate: [1, (c) => { const k = pick(mineOf(sim.corps.values(), c)); if (!k) return null; const t = Object.fromEntries(UNIT_CLASSES.map((x) => [x, R.int(0, 6)])) as Record<(typeof UNIT_CLASSES)[number], number>; return { type: 'corpsTemplate', country: c, corps: k.id, template: t, mobilize: R.chance(0.5) }; }],
  renameCorps: [1, (c) => { const k = pick(mineOf(sim.corps.values(), c)); return k ? { type: 'renameCorps', country: c, corps: k.id, name: R.pick(['', 'Северный', 'x'.repeat(200)]) } : null; }],
  forecast: [2, (c) => { const a = sim.armies.get(armyId(c)); return a ? { type: 'forecast', requestId: 1, country: c, army: a.id, target: near(a.province, 1) } : null; }],
  diploPreview: [1, (c) => ({ type: 'diploPreview', requestId: 1, country: c, target: otherCountry(c) })],
  dealPreview: [1, (c) => ({ type: 'dealPreview', requestId: 1, country: c, deal: { from: c, to: otherCountry(c), give: [{ kind: 'gold', amount: R.int(1, 100) }], take: [], treaties: [] } })],
};
const NAMES = Object.keys(GENS).sort();
const TOTAL = NAMES.reduce((s, k) => s + GENS[k][0], 0);
function randomCmd(c: string): ToSim | null {
  let r = R.next() * TOTAL;
  for (const k of NAMES) { r -= GENS[k][0]; if (r <= 0) return GENS[k][1](c); }
  return null;
}

// ---------- проверки ----------
const issues: Record<string, { count: number; first: number; example: string }> = {};
function issue(kind: string, example: string) {
  const x = issues[kind] ?? (issues[kind] = { count: 0, first: sim.tick, example });
  x.count++;
}
const bad = (v: number) => !Number.isFinite(v);
function check() {
  for (const c of sim.countries.values()) {
    for (const k of ['gold', 'production', 'manpower', 'exhaustion'] as const) if (bad(c[k] as number)) issue(`NaN у страны (${k})`, `${c.id} ${k}=${c[k]}`);
    if (c.manpower < -1e-6) issue('отрицательные людские ресурсы', `${c.id} ${c.manpower}`);
  }
  for (const a of sim.armies.values()) {
    for (const k of UNIT_CLASSES) { const v = a.men[k]; if (bad(v) || v < -1e-6) { issue('люди армии NaN/отрицательные', `${a.owner} ${a.name} ${k}=${v}`); break; } }
    if (bad(a.morale) || bad(a.progress)) issue('мораль/прогресс армии NaN', `${a.owner} ${a.name}`);
    if (!sim.countries.get(a.owner)?.alive && a.owner !== 'rebels') issue('армия мёртвой страны', `${a.owner} ${a.name}`);
    const aboard = [...sim.fleets.values()].some((f) => f.cargo.some((x) => x.id === a.id));
    if (!aboard && (a.province < 1 || a.province > L)) issue('армия не на суше', `${a.owner} ${a.name} в ${a.province}`);
    if (a.path.some((p) => !Number.isInteger(p) || p < 1 || p > sim.map.provinces.length)) issue('мусор в пути армии', `${a.owner} ${a.name} ${a.path.join('>')}`);
  }
  for (const f of sim.fleets.values()) for (const [k, v] of Object.entries(f.ships)) if (bad(v) || v < -1e-6) issue('корабли NaN/отрицательные', `${f.owner} ${k}=${v}`);
  // корпуса чистятся от погибших армий раз в CORPS.thinkEvery тиков — тревога, только если ссылка висит две проверки подряд
  const stale = new Set<string>();
  for (const k of sim.corps.values()) for (const id of k.armies) {
    const a = sim.armies.get(id), aboard = [...sim.fleets.values()].some((f) => f.cargo.some((x) => x.id === id));
    if (!a && !aboard) { stale.add(`${k.id}:${id}`); if (staleBefore.has(`${k.id}:${id}`)) issue('корпус со ссылкой на пропавшую армию', `${k.owner} ${k.name} #${id}`); }
    else if (a && a.owner !== k.owner) issue('чужая армия в корпусе', `${k.owner} ${k.name} ← ${a.owner}`);
  }
  staleBefore = stale;
}
let staleBefore = new Set<string>();
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}
let reloadChecks = 0, reloadFails = 0;
function reloadCheck() {
  const save = { version: 1 as const, name: 'fuzz', savedAt: '', scenarioId, year: 0, players: { a: P1, b: P2 }, sim: JSON.parse(JSON.stringify(sim.toSave())) };
  const a = Simulation.fromSave(map, scenario, save), b = Simulation.fromSave(map, scenario, JSON.parse(JSON.stringify(save)));
  for (const s of [a, b]) { s.players = new Set([P1, P2]); s.paused = false; }
  for (let i = 0; i < 24; i++) { a.step(); b.step(); a.events = []; b.events = []; }
  reloadChecks++;
  if (stable(a.toSave()) !== stable(b.toSave())) { reloadFails++; issue('сохранение → загрузка расходится', `тик ${sim.tick}`); }
}

// ---------- партия ----------
const counts: Record<string, number> = {};
const recent: string[] = [];
let crash: string | null = null;
const t0 = performance.now();
outer: for (let y = 0; y < years; y++) {
  for (let i = 0; i < 48; i++) {
    try {
      for (const c of [P1, P2]) {
        if (!sim.countries.get(c)?.alive) continue;
        // «игрок» на конференции: случайный ход (иначе мир ждёт его на паузе)
        if (sim.conference && conference.current(sim) === c) {
          const act = R.pick([{ kind: 'pass' }, { kind: 'reparations' }, { kind: 'vassal' }, { kind: 'take', province: pick(ownedProv(sim.conference.loser)) ?? 1 }] as const);
          recent.push(`${sim.tick} ${c} conferenceAct ${JSON.stringify(act)}`);
          runner.handle({ type: 'conferenceAct', country: c, act });
          if (sim.conference && conference.current(sim) === c) runner.handle({ type: 'conferenceAct', country: c, act: { kind: 'pass' } });
        }
        if (i % 3) continue;
        for (let n = R.int(1, 3); n > 0; n--) {
          const m = randomCmd(c);
          if (!m) continue;
          counts[m.type] = (counts[m.type] ?? 0) + 1;
          recent.push(`${sim.tick} ${JSON.stringify(m).slice(0, 300)}`);
          if (recent.length > 30) recent.shift();
          runner.handle(m);
        }
      }
      sim.paused = false; // команды игрока могли поставить паузу (конференция) — обкатка идёт дальше
      sim.step();
      sim.events = [];
      if (sim.tick % 12 === 0) check();
    } catch (e) {
      crash = `тик ${sim.tick}: ${(e as Error).stack?.split('\n').slice(0, 6).join(' | ')}\nпоследние команды:\n${recent.join('\n')}`;
      break outer;
    }
  }
  if (y % 10 === 5) { try { reloadCheck(); } catch (e) { crash = `проверка загрузки, тик ${sim.tick}: ${(e as Error).stack?.split('\n').slice(0, 6).join(' | ')}`; break; } }
  if (alive().length <= 1) break;
}
const res = {
  scenario: scenarioId, seed, years, ranYears: Math.floor(sim.tick / 48) - 0, players: [P1, P2].map((c) => ({ id: c, alive: !!sim.countries.get(c)?.alive, provinces: sim.countries.get(c)?.provinces ?? 0 })),
  wallMs: Math.round(performance.now() - t0), commands: counts, totalCommands: Object.values(counts).reduce((s, x) => s + x, 0), crash, issues, reloadChecks, reloadFails,
};
writeFileSync(out, JSON.stringify(res, null, 1));
console.log(`fuzz ${scenarioId} #${seed}: ${res.ranYears} лет, игроки ${P1}, ${P2}; команд ${res.totalCommands}; ${crash ? 'ПАДЕНИЕ' : 'без падений'}; проблем ${Object.keys(issues).length}; загрузка ≠ ${reloadFails}/${reloadChecks}`);
