// Правители (GDD §7): форма правления из технологий, правитель с архетипом и чертами, старение и смерть,
// наследник и воспитание, легитимность и смута, выборы в республике, наследие, «великие правители».
import { ARCHETYPES, FOCUS, GOV, GREATS, RULER, TRAITS, bolsterCost, bolsterWait, cultureOf, deathChance, hasPerson, legitimacyTrend, rulerMods, type Archetype, type GovForm, type HeirFocus } from '../data/rulers';
import type { Mods } from '../data/tech';
import type { CountryState, Ruler } from '../data/types';
import type { Simulation } from './Simulation';
import { sumMen } from '../data/units';

const ARCH_LIST = Object.keys(ARCHETYPES) as Archetype[];
const FOCUS_LIST = Object.keys(FOCUS) as HeirFocus[];
/** Несовместимые черты */
const CLASH: Record<string, string> = { brave: 'coward', coward: 'brave', strong: 'sickly', sickly: 'strong', builder: 'lazy', lazy: 'builder', greedy: 'spendthrift', spendthrift: 'greedy' };

export function initCountry(c: CountryState) {
  c.shipGen ??= 1; c.gov ??= 'none'; c.ruler ??= null; c.heir ??= null; c.legitimacy ??= 50;
  c.legacy ??= { military: 0, economy: 0, science: 0 };
  // миграция старых сохранений: у вождя раньше был живой правитель
  if (!hasPerson(c.gov)) { c.ruler = null; c.heir = null; }
}

/** Форма правления, которую дают технологии (республику и диктатуру выбирают сами) */
function govFromTechs(c: CountryState): GovForm {
  if (c.gov === 'republic' || c.gov === 'dictatorship') return c.gov;
  if (c.techs.includes('heredity')) return 'monarchy';
  if (c.techs.includes('chiefdom')) return 'chief';
  if (c.techs.includes('statehood')) return 'council';
  return 'none';
}
export { hasPerson };

function randomTraits(sim: Simulation, n: number, must?: string): string[] {
  const keys = Object.keys(TRAITS);
  const out: string[] = must ? [must] : [];
  for (let guard = 0; out.length < n && guard < 30; guard++) {
    const t = sim.rng.pick(keys);
    const good = TRAITS[t].good;
    if (out.includes(t) || out.some((x) => CLASH[x] === t)) continue;
    if (!good && (sim.rng.chance(0.55) || out.filter((x) => !TRAITS[x].good).length >= 1)) continue; // плохая черта — не больше одной
    out.push(t);
  }
  return out;
}

export function makeRuler(sim: Simulation, cid: string, dynasty: string | null, minAge = 25, maxAge = 50): Ruler {
  const cu = cultureOf(cid);
  const c = sim.countries.get(cid)!;
  return {
    name: sim.rng.pick(cu.first), dynasty, archetype: sim.rng.pick(ARCH_LIST), traits: randomTraits(sim, sim.rng.chance(0.5) ? 2 : 3),
    age: Math.floor(sim.rng.range(minAge, maxAge)), since: sim.tick, great: false, army: 0, startProvinces: c.provinces, startTechs: c.techs.length,
  };
}

function tryGreat(sim: Simulation, cid: string): Ruler | null {
  const c = sim.countries.get(cid)!;
  // eras — эпохи, в которые правитель уместен (Клемансо не появится во Франции 1100 г.)
  const list = (GREATS[cid] ?? []).filter((g) => !sim.greatsUsed.has(g.name) && (!g.eras || (c.era >= g.eras[0] && c.era <= g.eras[1])));
  if (!list.length || !sim.rng.chance(RULER.greatChance)) return null;
  const g = sim.rng.pick(list);
  sim.greatsUsed.add(g.name);
  return { name: g.name, dynasty: c.ruler?.dynasty ?? null, archetype: g.archetype, traits: [...g.traits], age: Math.floor(sim.rng.range(25, 40)), since: sim.tick, great: true, army: 0, startProvinces: c.provinces, startTechs: c.techs.length };
}

/** Наследие: итоги правления дают постоянный бонус стране */
function addLegacy(c: CountryState, r: Ruler, tick: number, year: number) {
  const reign = (tick - r.since) / year;
  if (c.provinces - r.startProvinces >= 10) c.legacy.military = Math.min(0.1, c.legacy.military + 0.02);
  if (c.techs.length - r.startTechs >= 6) c.legacy.science = Math.min(0.1, c.legacy.science + 0.02);
  if (reign >= 25 && c.legitimacy >= 60) c.legacy.economy = Math.min(0.1, c.legacy.economy + 0.02);
}

function crown(sim: Simulation, c: CountryState, r: Ruler, how: 'heir' | 'chosen' | 'elected' | 'first') {
  c.ruler = r;
  sim.events.push({ kind: 'newRuler', country: c.id, name: rulerTitle(r), great: r.great, how });
}

export const rulerTitle = (r: Ruler) => (r.dynasty && !r.great ? `${r.name} из рода ${r.dynasty}` : r.name);

/** Смена правителя после смерти */
function succession(sim: Simulation, c: CountryState) {
  const old = c.ruler;
  if (old) addLegacy(c, old, sim.tick, sim.ticksPerYear);
  c.ruler = null;
  const great = tryGreat(sim, c.id);
  if (c.gov === 'monarchy') {
    if (c.heir) {
      const h = c.heir; c.heir = null;
      const f = FOCUS[h.focus];
      const educated = h.education >= 0.7;
      const r: Ruler = great ?? {
        name: h.name, dynasty: old?.dynasty ?? null, archetype: educated ? f.archetype : sim.rng.pick(ARCH_LIST),
        traits: h.education >= 0.9 ? randomTraits(sim, 2, f.trait) : h.traits, age: Math.max(16, h.age), since: sim.tick, great: false, army: 0,
        startProvinces: c.provinces, startTechs: c.techs.length,
      };
      c.legitimacy = clamp(c.legitimacy + RULER.successionHeir);
      crown(sim, c, r, 'heir');
    } else {
      // династия пресеклась
      c.legitimacy = clamp(c.legitimacy + RULER.successionNoHeir);
      crown(sim, c, great ?? makeRuler(sim, c.id, sim.rng.pick(cultureOf(c.id).dyn)), 'chosen');
    }
  } else if (c.gov === 'republic') {
    crown(sim, c, great ?? makeRuler(sim, c.id, null, 40, 60), 'elected');
    c.nextElection = sim.tick + RULER.electionYears * sim.ticksPerYear;
  } else {
    c.legitimacy = clamp(c.legitimacy + (c.gov === 'dictatorship' ? -20 : -10));
    crown(sim, c, great ?? makeRuler(sim, c.id, null), 'chosen');
  }
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));

/** Пересчитать форму правления (после технологии или смены формы) */
export function updateGov(sim: Simulation, c: CountryState) {
  const g = govFromTechs(c);
  if (g === c.gov && (hasPerson(g) ? c.ruler : !c.ruler)) return;
  const changed = g !== c.gov;
  c.gov = g;
  if (changed) sim.events.push({ kind: 'govChanged', country: c.id, gov: g });
  if (!hasPerson(g)) {
    const led = c.ruler?.army ? sim.armies.get(c.ruler.army) : undefined;
    if (led) led.lead = 0;
    c.ruler = null; c.heir = null; return;
  }
  if (!c.ruler) crown(sim, c, tryGreat(sim, c.id) ?? makeRuler(sim, c.id, g === 'monarchy' ? sim.rng.pick(cultureOf(c.id).dyn) : null), 'first');
  if (g === 'monarchy' && !c.ruler!.dynasty) c.ruler!.dynasty = sim.rng.pick(cultureOf(c.id).dyn);
}

/** Модификаторы от правления: совет, правитель, наследие, форма правления, смута */
export function govMods(c: CountryState): Partial<Mods> {
  const m: Partial<Mods> = {};
  const add = (x: Partial<Mods>) => { for (const [k, v] of Object.entries(x)) m[k as keyof Mods] = (m[k as keyof Mods] ?? 0) + (v as number); };
  if (c.gov === 'council') add(RULER.council);
  if (c.gov === 'chief') add(RULER.chief);
  if (c.ruler && hasPerson(c.gov)) add(rulerMods(c.ruler.archetype, c.ruler.traits));
  if (c.gov === 'republic') add({ gold: 0.1 });
  if (c.gov === 'dictatorship') add({ manpower: 0.15, trainSpeed: 0.15 });
  const L = c.legacy;
  if (L) add({ infAttack: L.military, cavAttack: L.military, rangedAttack: L.military, gold: L.economy, production: L.economy, science: L.science });
  if (hasPerson(c.gov) && c.legitimacy < RULER.unrest) add({ gold: -0.25, production: -0.25, morale: -0.2 });
  return m;
}
export function applyGovMods(m: Mods, c: CountryState) {
  for (const [k, v] of Object.entries(govMods(c))) m[k as keyof Mods] += v as number;
}

/** Поправка к мнению других стран о стране c (архетип и черты её правителя) */
export function rulerOpinion(c: CountryState | undefined): number {
  const r = c?.ruler;
  if (!r || !hasPerson(c!.gov)) return 0;
  return (ARCHETYPES[r.archetype].opinion ?? 0) + r.traits.reduce((s, t) => s + (TRAITS[t]?.opinion ?? 0), 0);
}

/** Бонус армии, которую правитель ведёт лично */
export const leadBonus = (r: Ruler) => RULER.leadBase + r.traits.reduce((s, t) => s + (TRAITS[t]?.lead ?? 0), 0);

// ---------------- каждый тик ----------------
export function rulersStep(sim: Simulation) {
  for (const c of sim.countries.values()) {
    const r = c.ruler;
    if (!r || !r.army) continue;
    const a = sim.armies.get(r.army) ?? [...sim.fleets.values()].flatMap((f) => f.cargo).find((x) => x.id === r.army);
    if (!a || a.owner !== c.id) { r.army = 0; continue; } // армию слили или распустили — правитель вернулся в столицу
    a.lead = leadBonus(r);
  }
  // выборы игрока: не выбрал вовремя — побеждает первый кандидат
  for (const e of [...sim.elections]) if (sim.tick >= e.deadline) elect(sim, e.country, 0);
}

/** Армия разбита или уничтожена: правитель во главе может погибнуть */
export function onArmyLost(sim: Simulation, armyId: number, destroyed: boolean) {
  for (const c of sim.countries.values()) {
    const r = c.ruler;
    if (!r || r.army !== armyId) continue;
    const p = destroyed ? RULER.destroyedDeath : RULER.battleDeath;
    const brave = r.traits.includes('brave') ? 1.5 : r.traits.includes('coward') ? 0.3 : 1;
    if (destroyed) r.army = 0;
    if (sim.rng.chance(p * brave)) {
      sim.events.push({ kind: 'rulerDied', country: c.id, name: rulerTitle(r), age: r.age, cause: 'battle' });
      succession(sim, c);
      sim.recomputeIncome();
    }
  }
}

// ---------------- раз в год ----------------
export function rulersYearly(sim: Simulation) {
  let dirty = false;
  for (const c of sim.countries.values()) {
    if (!c.alive) continue;
    updateGov(sim, c);
    if (!hasPerson(c.gov)) continue;
    const r = c.ruler!;
    const wasUnrest = c.legitimacy < RULER.unrest;
    // старение и смерть
    const p = deathChance(r);
    r.age++;
    if (sim.rng.chance(p)) {
      sim.events.push({ kind: 'rulerDied', country: c.id, name: rulerTitle(r), age: r.age, cause: 'age' });
      succession(sim, c);
      dirty = true;
    }
    // наследник
    if (c.gov === 'monarchy') {
      if (c.heir) {
        c.heir.age++;
        c.heir.education = Math.min(1, c.heir.education + (c.heir.age >= 6 && c.heir.age <= 20 ? 0.09 : 0.02));
      } else if (c.ruler && c.ruler.age >= 18 && c.ruler.age <= 60 && sim.rng.chance(0.25)) {
        c.heir = { name: sim.rng.pick(cultureOf(c.id).first), age: 0, focus: sim.rng.pick(FOCUS_LIST), education: 0, traits: randomTraits(sim, 2) };
      }
    }
    // легитимность
    c.legitimacy = clamp(c.legitimacy + legitimacyTrend(c, sim.tick, sim.ticksPerYear).total);
    const unrest = c.legitimacy < RULER.unrest;
    if (unrest !== wasUnrest) dirty = true;
    // смута: отпадает дальняя провинция
    if (unrest && sim.rng.chance(0.3)) {
      const cap = sim.capitals.get(c.id)!;
      const cp = sim.prov(cap);
      let far = 0, fd = -1;
      for (const [pid, o] of sim.owners) {
        if (o !== c.id || pid === cap || sim.isCity(pid) || sim.controllers.has(pid)) continue;
        const q = sim.prov(pid); const dd = Math.hypot(q.x - cp.x, q.y - cp.y);
        if (dd > fd) { fd = dd; far = pid; }
      }
      if (far) { sim.setOwner(far, null); sim.events.push({ kind: 'unrest', country: c.id, province: far }); dirty = true; }
    }
    // республика: выборы
    if (c.gov === 'republic' && sim.tick >= (c.nextElection ?? 0) && !sim.elections.some((e) => e.country === c.id)) startElection(sim, c);
    // ИИ: форма правления и личное командование
    if (!sim.players.has(c.id)) aiGovern(sim, c);
  }
  if (dirty) sim.recomputeIncome();
}

function startElection(sim: Simulation, c: CountryState) {
  const candidates = [0, 1, 2].map(() => makeRuler(sim, c.id, null, 38, 62));
  if (sim.players.has(c.id)) {
    sim.elections.push({ country: c.id, candidates, deadline: sim.tick + sim.ticksPerYear });
    sim.events.push({ kind: 'election', country: c.id });
  } else {
    sim.elections.push({ country: c.id, candidates, deadline: sim.tick });
    elect(sim, c.id, Math.floor(sim.rng.next() * 3));
  }
}

export function elect(sim: Simulation, country: string, index: number) {
  const e = sim.elections.find((x) => x.country === country);
  const c = sim.countries.get(country);
  sim.elections = sim.elections.filter((x) => x.country !== country);
  if (!e || !c || c.gov !== 'republic') return;
  if (c.ruler) addLegacy(c, c.ruler, sim.tick, sim.ticksPerYear);
  const r = e.candidates[Math.max(0, Math.min(2, index))];
  r.since = sim.tick; r.startProvinces = c.provinces; r.startTechs = c.techs.length;
  crown(sim, c, r, 'elected');
  c.nextElection = sim.tick + RULER.electionYears * sim.ticksPerYear;
  sim.recomputeIncome();
}

// ---------------- команды игрока ----------------
export function leadArmy(sim: Simulation, country: string, armyId: number): boolean {
  const c = sim.countries.get(country);
  if (!c?.ruler || !hasPerson(c.gov)) return false;
  const old = c.ruler.army && sim.armies.get(c.ruler.army);
  if (old) old.lead = 0;
  if (!armyId) { c.ruler.army = 0; return true; }
  const a = sim.armies.get(armyId);
  if (!a || a.owner !== country) return false;
  c.ruler.army = armyId; a.lead = leadBonus(c.ruler);
  return true;
}

export function setHeirFocus(sim: Simulation, country: string, focus: HeirFocus) {
  const c = sim.countries.get(country);
  if (c?.heir && FOCUS[focus]) { if (c.heir.focus !== focus) c.heir.education *= 0.7; c.heir.focus = focus; }
}

export function setGov(sim: Simulation, country: string, gov: GovForm): boolean {
  const c = sim.countries.get(country);
  if (!c || !c.techs.includes('constitution') || c.gov === gov) return false;
  if (gov !== 'republic' && gov !== 'dictatorship' && gov !== 'monarchy') return false;
  if (gov === 'monarchy' && !c.techs.includes('heredity')) return false;
  c.legitimacy = clamp(c.legitimacy - 20);
  c.gov = gov; c.heir = null;
  sim.events.push({ kind: 'govChanged', country, gov });
  if (!c.ruler) updateGov(sim, c);
  if (gov === 'monarchy' && c.ruler && !c.ruler.dynasty) c.ruler.dynasty = sim.rng.pick(cultureOf(c.id).dyn);
  if (gov === 'republic') { c.nextElection = sim.tick; startElection(sim, c); }
  sim.recomputeIncome();
  return true;
}

/** «Укрепить власть»: золото → +легитимность, не чаще раза в RULER.bolster.years лет */
export function bolster(sim: Simulation, country: string): boolean {
  const c = sim.countries.get(country);
  if (!c?.alive || !c.ruler || !hasPerson(c.gov) || c.legitimacy >= 100 || bolsterWait(c, sim.tick, sim.ticksPerYear) > 0) return false;
  const cost = bolsterCost(c);
  if (c.gold < cost) { sim.events.push({ kind: 'notEnough', owner: country, what: `золота (нужно ${cost})` }); return false; }
  const wasUnrest = c.legitimacy < RULER.unrest;
  c.gold -= cost;
  c.legitimacy = clamp(c.legitimacy + RULER.bolster.legit);
  c.bolsterAt = sim.tick;
  sim.events.push({ kind: 'bolstered', country, gold: cost });
  if (wasUnrest && c.legitimacy >= RULER.unrest) sim.recomputeIncome();
  return true;
}

/** ИИ: после «Конституции» иногда меняет форму правления; правитель-воин ведёт главную армию; в смуте — укрепляет власть */
function aiGovern(sim: Simulation, c: CountryState) {
  if (c.ruler && c.legitimacy < 30 && c.gold >= 2 * bolsterCost(c)) bolster(sim, c.id);
  if (c.techs.includes('constitution') && (c.gov === 'monarchy' || c.gov === 'chief') && sim.rng.chance(0.15)) {
    const roll = sim.rng.next();
    if (roll < 0.5) setGov(sim, c.id, 'republic'); else if (roll < 0.7) setGov(sim, c.id, 'dictatorship');
  }
  const r = c.ruler;
  if (!r) return;
  const warrior = r.archetype === 'conqueror' || r.traits.includes('general') || r.traits.includes('brave');
  if (warrior && sim.enemiesOf(c.id).length) {
    if (!r.army || !sim.armies.has(r.army)) {
      let best = 0, men = 0;
      for (const a of sim.armies.values()) if (a.owner === c.id) { const m = sumMen(a.men); if (m > men) { men = m; best = a.id; } }
      if (best) leadArmy(sim, c.id, best);
    }
  } else if (r.army) leadArmy(sim, c.id, 0);
}

/** Описание формы правления (для интерфейса) */
export const govName = (g: GovForm) => GOV[g].name;
