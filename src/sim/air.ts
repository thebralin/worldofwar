// Авиация (фаза 5 переработки, решение 2026-12-07): эскадрильи на аэродромах, миссии в радиусе от базы.
// Детерминировано: порядок — по вставке в Map, случайность — только sim.rng.
import { AIR, AIR_GENS, airStats, availAirGen, type AirMission } from '../data/air';
import { BRANCHES } from '../data/units';
import { UNIT_CLASSES } from '../data/types';
import type { AirWing, Army, Battle } from '../data/types';
import type { Simulation } from './Simulation';
import { invulnerable } from './difficulty';

export const AIRFIELD = 'airfield';

/** Расстояние между провинциями (карта замкнута по горизонтали) */
export function dist(sim: Simulation, a: number, b: number): number {
  const p = sim.prov(a), q = sim.prov(b);
  let dx = Math.abs(p.x - q.x);
  dx = Math.min(dx, sim.map.width - dx);
  return Math.hypot(dx, p.y - q.y);
}

export function hasAirfield(sim: Simulation, country: string, pid: number): boolean {
  return sim.owners.get(pid) === country && !sim.controllers.has(pid) && !!sim.buildings.get(pid)?.includes(AIRFIELD);
}

export function radius(w: AirWing): number { return airStats(w.gen).radius; }
export function inRange(sim: Simulation, w: AirWing, pid: number): boolean { return dist(sim, w.base, pid) <= radius(w); }

// ---------------- постройка ----------------
export function airBlock(sim: Simulation, country: string, pid: number): string | null {
  const c = sim.countries.get(country);
  if (!c) return 'нет страны';
  if (!c.airGen) return 'авиация ещё не изобретена';
  if (!hasAirfield(sim, country, pid)) return 'в городе нет аэродрома';
  const block = sim.recruitBlock(country, pid);
  if (block) return block;
  const g = availAirGen(c.airGen, c.resources);
  if (!g) return 'не хватает ресурсов';
  const cost = AIR_GENS[g - 1].cost;
  if (c.gold < cost.gold) return 'не хватает золота';
  if (c.production < cost.production) return 'не хватает производства';
  if (c.manpower < cost.manpower) return 'не хватает людских ресурсов';
  return null;
}

export function buildAir(sim: Simulation, country: string, pid: number, count = 1): boolean {
  let ok = false;
  for (let i = 0; i < Math.max(1, Math.min(10, count)); i++) {
    const block = airBlock(sim, country, pid);
    if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); break; }
    const c = sim.countries.get(country)!;
    const gen = availAirGen(c.airGen, c.resources);
    const def = AIR_GENS[gen - 1];
    c.gold -= def.cost.gold; c.production -= def.cost.production; c.manpower -= def.cost.manpower;
    const ticks = Math.max(4, Math.round(def.trainTicks / (1 + sim.mods(country).trainSpeed)));
    sim.airTraining.push({ id: sim.nextAirTrainingId++, country, province: pid, left: ticks, total: ticks, gen });
    ok = true;
  }
  return ok;
}

function wingName(sim: Simulation, owner: string): string {
  const n = (sim.airCounter.get(owner) ?? 0) + 1;
  sim.airCounter.set(owner, n);
  return `${n}-я эскадрилья`;
}

export function createWing(sim: Simulation, owner: string, base: number, gen: number): AirWing {
  const w: AirWing = { id: sim.nextAirId++, owner, base, gen, str: 1, mission: 'idle', target: null, name: wingName(sim, owner), transit: 0 };
  sim.airWings.set(w.id, w);
  return w;
}

function runAirfields(sim: Simulation) {
  if (!sim.airTraining.length) return;
  const keep = [];
  for (const t of sim.airTraining) {
    if (!hasAirfield(sim, t.country, t.province)) { // аэродром захвачен или снесён — обучение прервано (ревью 2026-12-08: молча пропадало)
      sim.events.push({ kind: 'cannotRecruit', owner: t.country, reason: `аэродром потерян — обучение эскадрильи прервано (${sim.prov(t.province).name})` });
      continue;
    }
    if (invulnerable(sim, t.country)) t.left = 1; // песочница: аэродром обучает сразу
    if (--t.left > 0) { keep.push(t); continue; }
    createWing(sim, t.country, t.province, t.gen);
    sim.events.push({ kind: 'airBuilt', owner: t.country, province: t.province });
    sim.recomputeIncome();
  }
  sim.airTraining = keep;
}

// ---------------- приказы ----------------
export function setMission(sim: Simulation, country: string, wingId: number, mission: AirMission, target: number | null = null): boolean {
  const w = sim.airWings.get(wingId);
  if (!w || w.owner !== country) return false;
  if (!(mission in AIR_MISSION_SET)) return false;
  if (mission === 'bomb') {
    if (target == null || !sim.prov(target) || sim.prov(target).sea) return false;
    if (!inRange(sim, w, target)) return false;
  }
  w.mission = mission;
  w.target = mission === 'bomb' ? target : null;
  return true;
}
const AIR_MISSION_SET: Record<AirMission, 1> = { idle: 1, support: 1, superiority: 1, bomb: 1 };

export function rebase(sim: Simulation, country: string, wingId: number, base: number): boolean {
  const w = sim.airWings.get(wingId);
  if (!w || w.owner !== country || w.base === base || !hasAirfield(sim, country, base)) return false;
  w.transit = Math.max(2, Math.round((dist(sim, w.base, base) / 100) * AIR.rebaseTicksPer100));
  w.base = base;
  if (w.target != null && !inRange(sim, w, w.target)) { w.mission = 'idle'; w.target = null; }
  return true;
}

export function disband(sim: Simulation, country: string, wingId: number): boolean {
  const w = sim.airWings.get(wingId);
  if (!w || w.owner !== country) return false;
  sim.airWings.delete(wingId);
  sim.recomputeIncome();
  return true;
}

/** Ближайший свой аэродром (для потерянной базы) */
function nearestAirfield(sim: Simulation, owner: string, from: number): number | null {
  let best: number | null = null, bd = Infinity;
  for (const [pid, list] of sim.buildings) {
    if (!list.includes(AIRFIELD) || !hasAirfield(sim, owner, pid)) continue;
    const d = dist(sim, from, pid);
    if (d < bd || (d === bd && best !== null && pid < best)) { bd = d; best = pid; }
  }
  return best;
}

/** База захвачена или аэродром снесён: перелёт на ближайший свой аэродром, иначе эскадрилья потеряна */
function checkBases(sim: Simulation) {
  for (const w of [...sim.airWings.values()]) {
    if (hasAirfield(sim, w.owner, w.base)) continue;
    const to = nearestAirfield(sim, w.owner, w.base);
    if (to == null) { lose(sim, w); continue; }
    w.transit = Math.max(2, Math.round((dist(sim, w.base, to) / 100) * AIR.rebaseTicksPer100));
    w.base = to;
    w.str = Math.max(0.05, w.str - 0.2); // бросили часть машин
    if (w.target != null && !inRange(sim, w, w.target)) { w.mission = 'idle'; w.target = null; }
  }
}

function lose(sim: Simulation, w: AirWing) {
  sim.airWings.delete(w.id);
  sim.events.push({ kind: 'airLost', owner: w.owner, name: w.name, province: w.base });
  sim.recomputeIncome();
}

// ---------------- расчёт авиации ----------------
const atk = (w: AirWing) => w.str * airStats(w.gen).attack;
const def = (w: AirWing) => w.str * airStats(w.gen).defense;

/** Доля ПВО в армиях стороны: противодействие поколения AIR.aaGen+ (зенитки, ПТРК и ПВО) */
function aaShare(armies: Army[]): number {
  let aa = 0, men = 0;
  for (const a of armies) for (const c of UNIT_CLASSES) {
    men += a.men[c];
    if (BRANCHES[c].traits.includes('antiMounted') && (a.gen[c] ?? 0) >= AIR.aaGen) aa += a.men[c];
  }
  return men > 0 ? Math.min(1, (aa / men) * 4) : 0;
}

/** Поддержка с авианосцев флотов страны в соседних с провинцией морских зонах (в «эскадрильях атаки») */
function carrierSupport(sim: Simulation, owner: string, pid: number): number {
  if (!sim.fleets.size) return 0;
  const near = sim.prov(pid).neighbors;
  let s = 0;
  for (const f of sim.fleets.values()) {
    if (f.owner !== owner || f.inBattle || f.ships.carrier <= 0.01) continue;
    if (f.zone !== pid && !near.includes(f.zone)) continue;
    // авианосец поколения 5 несёт поршневые машины, 6 — реактивные
    s += f.ships.carrier * AIR.carrierWings * airStats(f.gen.carrier - 3).attack;
  }
  return s;
}

function damage(sim: Simulation, ws: AirWing[], frac: number) {
  if (frac <= 0) return;
  for (const w of ws) w.str = Math.max(0, w.str - frac * sim.rng.range(0.8, 1.2));
}

/** Авиация над боем: штурмовики и истребители сторон в радиусе, авианосцы, ПВО */
function overBattle(sim: Simulation, b: Battle, active: AirWing[]) {
  const sides = [b.attackerCountry, b.defenderCountry];
  const armies = [b.attackers, b.defenders].map((ids) => ids.map((id) => sim.armies.get(id)).filter((a): a is Army => !!a));
  const sup = sides.map((c) => active.filter((w) => w.owner === c && w.mission === 'support' && inRange(sim, w, b.province)));
  const fig = sides.map((c) => active.filter((w) => w.owner === c && w.mission === 'superiority' && inRange(sim, w, b.province)));
  const carriers = sides.map((c) => carrierSupport(sim, c, b.province));
  const none = !sup[0].length && !sup[1].length && !fig[0].length && !fig[1].length && !carriers[0] && !carriers[1];
  const figP = fig.map((ws) => ws.reduce((s, w) => s + atk(w), 0));
  return { sides, armies, sup, fig, carriers, none, figP };
}

const activeWings = (sim: Simulation) => [...sim.airWings.values()].filter((w) => w.transit <= 0 && w.str > 0.01);

/**
 * Прибавка сторон от авиации во всех боях — каждый тик, между началом боёв и их расчётом (бои короткие,
 * раз в AIR.every тиков — слишком поздно). Без случайности: только чтение состояния.
 */
export function updateCover(sim: Simulation) {
  // ни эскадрилий, ни авианосцев — считать нечего (ревью 2026-12-08: флоты есть почти всегда, а авианосцы — только в эпохи V–VI)
  if (!sim.airWings.size && ![...sim.fleets.values()].some((f) => f.ships.carrier > 0.01)) { if (sim.airCover.size) sim.airCover = new Map(); return; }
  const cover = new Map<string, number>();
  const active = activeWings(sim);
  for (const b of sim.battles.values()) {
    const o = overBattle(sim, b, active);
    if (o.none) continue;
    const aa = o.armies.map(aaShare);
    for (let i = 0; i < 2; i++) {
      const j = 1 - i;
      const men = o.armies[i].reduce((s, a) => { for (const c of UNIT_CLASSES) s += a.men[c]; return s; }, 0);
      const power = o.sup[i].reduce((s, w) => s + atk(w), 0) + o.carriers[i];
      const sky = o.figP[i] + o.figP[j] > 0 ? o.figP[j] / (o.figP[i] + o.figP[j]) : 0; // небо за врагом
      // большой армии та же авиация помогает меньше, но не пропорционально (корень)
      let bonus = AIR.supportPer * power * Math.sqrt(AIR.supportMen / Math.max(AIR.supportMen, men));
      bonus = Math.min(AIR.maxSupport, bonus) * (1 - AIR.contestCut * sky) * (1 - AIR.aaCut * aa[j]);
      if (bonus > 0.001) cover.set(`${b.province}>${o.sides[i]}`, bonus);
    }
  }
  sim.airCover = cover;
}

/** Раз в AIR.every тиков: потери в небе над боями, бомбардировки, восстановление */
function airCalc(sim: Simulation) {
  const engaged = new Set<number>();
  const active = activeWings(sim);
  // ---- бои: штурмовики теряют от истребителей и ПВО врага, истребители — друг от друга ----
  for (const b of sim.battles.values()) {
    const o = overBattle(sim, b, active);
    if (o.none) continue;
    for (let i = 0; i < 2; i++) {
      const j = 1 - i;
      const aaJ = aaShare(o.armies[j]);
      const supDef = o.sup[i].reduce((s, w) => s + def(w), 0), figDef = o.fig[i].reduce((s, w) => s + def(w), 0);
      if (o.sup[i].length) damage(sim, o.sup[i], AIR.damage * Math.min(2, o.figP[j] / Math.max(0.1, supDef + figDef)) + AIR.aaLoss * aaJ);
      if (o.fig[i].length && o.figP[j] > 0) damage(sim, o.fig[i], AIR.damage * Math.min(2, o.figP[j] / Math.max(0.1, figDef)));
      for (const w of o.sup[i]) engaged.add(w.id);
      for (const w of o.fig[i]) if (o.figP[j] > 0 || o.sup[j].length) engaged.add(w.id);
    }
  }
  // ---- бомбардировки ----
  const bombed = new Map<number, number>();
  const bombers = new Map<number, { owner: string; ws: AirWing[] }>();
  for (const w of active) {
    if (w.mission !== 'bomb' || w.target == null) continue;
    const own = sim.owners.get(w.target);
    if (!own || !sim.atWar(w.owner, own) || !inRange(sim, w, w.target)) { w.mission = 'idle'; w.target = null; continue; }
    const k = w.target;
    if (!bombers.has(k)) bombers.set(k, { owner: own, ws: [] });
    bombers.get(k)!.ws.push(w);
  }
  for (const [pid, { owner, ws }] of bombers) {
    // перехват: истребители хозяина города в радиусе
    const fig = active.filter((w) => w.owner === owner && w.mission === 'superiority' && inRange(sim, w, pid));
    const figP = fig.reduce((s, w) => s + atk(w), 0);
    const bombDef = ws.reduce((s, w) => s + def(w), 0);
    damage(sim, ws, AIR.damage * AIR.flak + AIR.damage * Math.min(2, figP / Math.max(0.1, bombDef)));
    if (fig.length) { damage(sim, fig, AIR.damage * 0.3); for (const w of fig) engaged.add(w.id); }
    for (const w of ws) engaged.add(w.id);
    const power = Math.min(1, ws.reduce((s, w) => s + w.str * (0.5 + 0.5 * w.gen / AIR_GENS.length), 0) / AIR.bombFull) * (figP > 0 ? Math.max(0.3, 1 - figP / Math.max(0.1, bombDef + figP)) : 1);
    if (power < 0.01) continue;
    bombed.set(pid, power);
    for (const a of sim.armiesAt(pid)) if (sim.atWar(a.owner, ws[0].owner)) a.morale = Math.max(0.05, a.morale - AIR.bombMorale * ws.length * power);
    if (!sim.bombed.has(pid)) sim.events.push({ kind: 'bombed', owner, by: ws[0].owner, province: pid });
  }
  // ---- восстановление и гибель ----
  for (const w of [...sim.airWings.values()]) {
    if (w.str < 0.05) { lose(sim, w); continue; }
    if (w.mission !== 'idle' && w.str < AIR.returnAt) { w.mission = 'idle'; w.target = null; } // потрёпанная эскадрилья сама уходит на базу
    if (!engaged.has(w.id) && w.transit <= 0) w.str = Math.min(1, w.str + AIR.recover * (w.mission === 'idle' ? 1 : 0.25));
  }
  const changed = bombed.size !== sim.bombed.size || [...bombed].some(([p, v]) => Math.abs((sim.bombed.get(p) ?? 0) - v) > 0.05);
  sim.bombed = bombed;
  if (changed) sim.recomputeIncome();
}

export function airStep(sim: Simulation) {
  if (!sim.airWings.size && !sim.airTraining.length) {
    if (sim.bombed.size) { sim.bombed = new Map(); sim.recomputeIncome(); }
    return;
  }
  runAirfields(sim);
  for (const w of sim.airWings.values()) if (w.transit > 0) w.transit--;
  if (sim.tick % AIR.every === 0) { checkBases(sim); airCalc(sim); }
}

/** Прибавка к атаке стороны от авиации в бою в провинции */
export function airBonus(sim: Simulation, country: string, pid: number): number {
  return sim.airCover.size ? sim.airCover.get(`${pid}>${country}`) ?? 0 : 0;
}

/** Содержание авиации страны (золота в год) */
export function airUpkeep(sim: Simulation, country: string): number {
  let up = 0;
  for (const w of sim.airWings.values()) if (w.owner === country) up += airStats(w.gen).upkeep;
  return up * (1 + sim.mods(country).upkeep);
}

// ---------------- ИИ ----------------
/** Авиация ИИ: аэродром в столице, эскадрильи по размеру страны, в войну — поддержка, небо и бомбардировки */
export function aiAir(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  if (!c.airGen) return;
  const cap = sim.capitals.get(cid);
  const fields = [...sim.buildings].filter(([p, l]) => l.includes(AIRFIELD) && hasAirfield(sim, cid, p)).map(([p]) => p);
  if (!fields.length) {
    if (cap != null && c.gold > 220 && !sim.buildBlock(cid, cap, AIRFIELD)) sim.build(cid, cap, AIRFIELD);
    return;
  }
  const mine = [...sim.airWings.values()].filter((w) => w.owner === cid);
  const want = Math.min(8, 1 + Math.floor(c.provinces / 8));
  const have = mine.length + sim.airTraining.filter((t) => t.country === cid).length;
  if (have < want && c.gold > 260 && c.production > 140 && c.income.gold > airStats(c.airGen).upkeep) buildAir(sim, cid, sim.rng.pick(fields));
  // долги: распускаем эскадрилью на базе (обкатка 2026-12-08)
  if (c.gold < 0 && c.income.gold < 0) { const w = mine.find((x) => x.mission === 'idle') ?? mine[0]; if (w) disband(sim, cid, w.id); }
  const enemies = sim.enemiesOf(cid);
  for (const w of mine) {
    if (!enemies.length) { if (w.mission !== 'idle') { w.mission = 'idle'; w.target = null; } continue; }
    if (w.str < 0.35) { w.mission = 'idle'; w.target = null; continue; }
    if (w.mission !== 'idle' && w.str < 0.6) continue;
    const r = w.id % 10;
    if (r >= 7) {
      // бомбить ближайший вражеский город в радиусе
      let best: number | null = null, bd = Infinity;
      for (const [p, o] of sim.owners) {
        if (!enemies.includes(o) || !sim.isCity(p)) continue;
        const d = dist(sim, w.base, p);
        if (d <= radius(w) && d < bd) { bd = d; best = p; }
      }
      if (best != null) { setMission(sim, cid, w.id, 'bomb', best); continue; }
    }
    w.mission = r >= 4 && r < 7 ? 'superiority' : 'support';
    w.target = null;
  }
}

/** Сколько эскадрилий у страны (для интерфейса) */
export function wingsOf(sim: Simulation, country: string): AirWing[] {
  return [...sim.airWings.values()].filter((w) => w.owner === country);
}

/** Аэродромы страны */
export function airfieldsOf(sim: Simulation, country: string): number[] {
  return [...sim.buildings].filter(([p, l]) => l.includes(AIRFIELD) && hasAirfield(sim, country, p)).map(([p]) => p);
}
