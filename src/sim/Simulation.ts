// Ядро симуляции. Чистый TypeScript без DOM — работает в Web Worker,
// а позже и на хосте сетевой игры. Детерминированное: одинаковые команды → одинаковый результат.
import { CAL_RATE, ECONOMY, ERA_START_YEAR, GAME_YEAR } from '../data/config';
import * as nuclear from './nuclear';
import * as airborne from './airborne';
import * as difficulty from './difficulty';
import type { Difficulty } from './difficulty';
import { BRANCHES, GENERATIONS, MEN_PER_UNIT, MOUNTAIN, MOUNTED, MOVE, NOT_MOUNTED, PER_UNIT, PURSUIT, SIEGE, SIEGE_CLASSES, availGen, branchBlock, branchRetired, calcUpgradeCost, fillClasses, genStats, perClass, recruitOffer, sumMen, upgradeTargets } from '../data/units';
import { ERA_REQUIRED, MAX_ERA, TECH_BY_ID, TECHS, airGenFromTechs, gensFromTechs, techCost, techMods, type Mods } from '../data/tech';
import { AIR } from '../data/air';
import { BUILDING_BY_ID, RESOURCE_RULES } from '../data/buildings';
import { RESOURCE_ERA } from '../data/config';
import {
  UNIT_CLASSES, type Army, type Battle, type CountryState, type Forecast, type GameEvent, type MapData,
  type Construction, type DiploAction, type DiploPreview, type ProposalKind, type SaveGame, type Treaty, type Scenario, type Siege, type Snapshot, type Training, type UnitClass, type War,
  type Election, type Fleet, type ShipTraining, type AirWing, type AirTraining, type Corps, type CityFocus, type Deal, type Resource, type Conference, type DivTemplate,
} from '../data/types';
import { NAVAL, perShip, shipStats, type ShipClass } from '../data/ships';
import { RULER, type GovForm, type HeirFocus } from '../data/rulers';
import { battleRound, factors, forecast, rollLuck, totalMen, type SideBonus } from './battle';
import { findPath } from './path';
import { Rng } from './rng';
import { runAI } from './ai';
import * as diplo from './diplomacy';
import * as naval from './naval';
import * as air_ from './air';
import * as rulers from './rulers';
import * as cities from './cities';
import * as colonies from './colonies';
import * as command from './command';
import * as exhaustion from './exhaustion';
import * as governor from './governor';
import * as deals from './deals';
import * as conference from './conference';
import * as supply from './supply';
import * as templates from './templates';
import * as unrest from './unrest';
import { SUPPLY } from '../data/supply';
import { REBELS } from '../data/unrest';
import { CITY_LEVELS, citySlots } from '../data/cities';
import { COLONIZE, COLONY_INCOME } from '../data/colonies';

/** Параметры найма: наценка и корпус мобилизации (sim/command.ts), формируемая дивизия по шаблону (sim/templates.ts) */
type RecruitOpts = { costMul?: number; corps?: number; div?: number; template?: number };

/** Внутреннее состояние симуляции в сохранении */
/** Единица календаря: 1/CAL_UNIT календарного года */
const CAL_UNIT = 1536;
/** Единиц календаря за тик при скорости «1 календарный год за игровой год» (целое — без накопления ошибок) */
const CAL_PER_GAME_YEAR = CAL_UNIT / GAME_YEAR;

/** Все улучшения постройки по цепочке (library → university → institute) */
function upgradeChain(id: string): string[] {
  const out: string[] = [];
  let cur = BUILDING_BY_ID.get(id)?.upgradeOf;
  while (cur) { out.push(cur); cur = BUILDING_BY_ID.get(cur)?.upgradeOf; }
  return out;
}

export interface SimSaveData {
  fleets?: Fleet[]; fleetCounter?: [string, number][]; shipTraining?: ShipTraining[]; navalIds?: { fleet: number; ship: number };
  blockaded?: number[]; navalLosses?: [number, number][];
  airWings?: AirWing[]; airTraining?: AirTraining[]; airIds?: { wing: number; training: number }; airCounter?: [string, number][];
  airCover?: [string, number][]; bombed?: [number, number][]; fallout?: [number, [number, number]][]; elections?: Election[]; greatsUsed?: string[];
  // города и колонии (2026-11-19); в старых сохранениях нет — уровни выставляются по населению
  cityLevel?: [number, number][]; cityGrowth?: [number, number][]; founding?: cities.Founding[]; sacked?: [number, number][]; colonies?: number[];
  corps?: Corps[]; nextCorpsId?: number; corpsCounter?: [string, number][];
  // освоение без войск и возраст колоний (2026-11-20)
  colonyYears?: [number, number][]; settleQueue?: [string, number[]][]; settleProgress?: [number, number][];
  // очереди построек и губернаторы (2026-11-20)
  conference?: Conference | null; warScore?: [string, number][]; fog?: boolean; difficulty?: Difficulty; sandbox?: boolean;
  payments?: Simulation['payments']; leases?: Simulation['leases']; pendingDeals?: Deal[]; nextDealId?: number;
  buildQueue?: [number, { country: string; items: string[] }][]; govFocus?: [string, CityFocus][]; cityFocus?: [number, { country: string; focus: CityFocus }][];
  tick: number; speed: number; era: number; rng: number; calUnits?: number;
  owners: [number, string][]; controllers: [number, string][]; capitals: [string, number][];
  countries: CountryState[]; armies: Army[]; battles: Battle[]; sieges: Siege[]; wars: War[];
  training: Training[]; cities: number[]; pendingPeace: [string, { takeOccupied: boolean; vassal?: boolean; until?: number }][];
  ids: { army: number; battle: number; training: number }; armyCounter: [string, number][];
  buildings?: [number, string[]][]; construction?: Construction[];
  relBase?: [string, number][]; treaties?: Treaty[]; pendingProposals?: string[]; coalitions?: [string, string[]][]; giftUntil?: [string, number][];
  // перемирия (плейтест 4); в старых сохранениях нет — перемирий нет
  truces?: [string, number][];
  // ассимиляция, мятежи, шаблоны дивизий (2026-11-24); в старых сохранениях нет — всё ассимилировано, шаблонов нет
  assim?: [number, { country: string; value: number; from: string | null }][]; rebelHeld?: [number, number][];
  templates?: DivTemplate[]; nextTemplateId?: number; nextDivId?: number;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];

export class Simulation {
  tick = 0;
  speed = 2;
  paused = true;
  readonly startYear: number;
  era: number;
  rng = new Rng(264);
  owners = new Map<number, string>();
  /** кто контролирует провинцию, если не владелец (оккупация) */
  controllers = new Map<number, string>();
  countries = new Map<string, CountryState>();
  capitals = new Map<string, number>();
  armies = new Map<number, Army>();
  battles = new Map<number, Battle>();
  sieges = new Map<number, Siege>();
  wars: War[] = [];
  players = new Set<string>();
  training: Training[] = [];
  nextTrainingId = 1;
  /** провинции с городом (исторические места + все столицы) */
  cities = new Set<number>();
  /** округа: сельская провинция → город, к которому она тянется (внутри одной страны) */
  region = new Map<number, number>();
  private regionsDirty = true;
  // города (sim/cities.ts): уровень 1..5, накопленный рост 0..1, закладки новых городов, когда грабили
  cityLevel = new Map<number, number>();
  cityGrowth = new Map<number, number>();
  founding = new Map<number, cities.Founding>();
  sacked = new Map<number, number>();
  /** провинции-колонии (sim/colonies.ts): владение особого статуса на дальних землях */
  colonies = new Set<number>();
  /** сколько лет провинция уже колония (через N лет станет своей землёй) */
  colonyYears = new Map<number, number>();
  /** очереди освоения ничейных земель без войск: страна → провинции по порядку (2026-11-20) */
  settleQueue = new Map<string, number[]>();
  /** тиков освоения провинции уже пройдено */
  settleProgress = new Map<number, number>();
  /** почему освоение у страны стоит (не сохраняется — пересчитывается каждый тик) */
  settleNote = new Map<string, string>();
  // очереди построек и губернаторы (sim/governor.ts)
  buildQueue = new Map<number, { country: string; items: string[] }>();
  govFocus = new Map<string, CityFocus>();
  cityFocus = new Map<number, { country: string; focus: CityFocus }>();
  // гибкие сделки (sim/deals.ts): ежегодные выплаты, аренда ресурсов, сделки игрокам на ответе
  payments: { from: string; to: string; amount: number; until: number }[] = [];
  leases: { from: string; to: string; resource: Resource; until: number }[] = [];
  pendingDeals = new Map<number, Deal>();
  // мирная конференция (sim/conference.ts): идущая конференция и вклад в войны «победитель>проигравший»
  conference: Conference | null = null;
  /** туман войны (sim/fog.ts): настройка лобби; в старых сохранениях и тестах — выключен */
  fog = false;
  /** сложность (sim/difficulty.ts): меняет доход и поведение ИИ; в старых сохранениях — «Полководец» */
  difficulty: Difficulty = 'normal';
  /** песочница (sim/difficulty.ts): у людей всё открыто, казна бесконечна, их земли не взять */
  sandbox = false;
  warScore = new Map<string, number>();
  nextDealId = 1;
  // корпуса (sim/command.ts)
  corps = new Map<number, Corps>();
  nextCorpsId = 1;
  corpsCounter = new Map<string, number>();
  /** постройки в городах */
  buildings = new Map<number, string[]>();
  construction = new Map<number, Construction>();
  private modsCache = new Map<string, Mods>();
  // ---- дипломатия (см. diplomacy.ts) ----
  relBase = new Map<string, number>();
  treaties: Treaty[] = [];
  pendingProposals = new Set<string>();
  coalitions = new Map<string, Set<string>>();
  giftUntil = new Map<string, number>();
  /** перемирие после мира: ключ «a|b» (по алфавиту) → до какого тика нельзя объявить войну (плейтест 4) */
  truces = new Map<string, number>();
  /** ассимиляция захваченных провинций (sim/unrest.ts): провинция → чья, прогресс 0..1, у кого взята */
  assim = new Map<number, { country: string; value: number; from: string | null }>();
  /** с какого тика провинция в руках мятежников (через UNREST.breakawayTicks отпадает) */
  rebelHeld = new Map<number, number>();
  /** шаблоны дивизий (sim/templates.ts) */
  templates = new Map<number, DivTemplate>();
  nextTemplateId = 1;
  /** номер формируемой дивизии (отряды одного найма собираются в одну армию) */
  nextDivId = 1;
  /** уже отправленные игрокам напоминания «союзник воюет» (игрок>союзник>враг); не сохраняется — только для уведомлений */
  allyCalls = new Set<string>();
  /** Календарь: прошедшее время в 1/CAL_UNIT года. Год идёт медленнее, когда мир входит в новые эпохи (GDD: сжатие времени) */
  calUnits = 0;
  /** «Эпоха мира» для календаря: эпоха, которой достигли хотя бы 3 страны */
  worldEra = 1;
  // флот (sim/naval.ts)
  fleets = new Map<number, Fleet>();
  fleetCounter = new Map<string, number>();
  nextFleetId = 1;
  shipTraining: ShipTraining[] = [];
  nextShipTrainingId = 1;
  blockaded = new Set<number>();
  navalLosses = new Map<number, number>();
  // авиация (sim/air.ts)
  airWings = new Map<number, AirWing>();
  airTraining: AirTraining[] = [];
  airCounter = new Map<string, number>();
  nextAirId = 1;
  nextAirTrainingId = 1;
  /** прибавка к атаке от авиации в боях: «провинция>страна» → доля (пересчёт каждый тик — air.updateCover) */
  airCover = new Map<string, number>();
  /** бомбимые города: провинция → сила 0..1 */
  bombed = new Map<number, number>();
  /** заражение после ядерного удара (sim/nuclear.ts): провинция → [до какого тика, сила 0..1] */
  fallout = new Map<number, [number, number]>();
  // правители (sim/rulers.ts)
  elections: Election[] = [];
  greatsUsed = new Set<string>();
  /** предложения мира игрокам: ключ «от>кому» */
  /** предложения мира игроку: ключ «от>кому»; until — тик, после которого без ответа считается отказом */
  pendingPeace = new Map<string, { takeOccupied: boolean; vassal?: boolean; until?: number }>();
  events: GameEvent[] = [];
  mapChanged: Record<number, string | null> = {};
  mapDirty = false;
  nextArmyId = 1;
  nextBattleId = 1;
  armyCounter = new Map<string, number>();

  constructor(readonly map: MapData, scenario: Scenario) {
    this.startYear = scenario.year;
    this.era = scenario.era;
    this.worldEra = scenario.era;
    for (const [pid, cid] of Object.entries(scenario.owners)) this.owners.set(Number(pid), cid);
    // сценарии поздних эпох: стартовая казна растёт вместе с доходами эпохи
    const startMul = ECONOMY.eraYield[scenario.era] ?? 1;
    for (const c of scenario.countries) {
      this.capitals.set(c.id, c.capital);
      this.countries.set(c.id, {
        id: c.id, gold: Math.round(150 * startMul), production: Math.round(40 * startMul), science: 0, manpower: 5000,
        income: { gold: 0, production: 0, science: 0, manpower: 0 }, upkeep: 0, provinces: 0, alive: true,
        era: scenario.era, techs: [], research: null, resources: {}, gens: gensFromTechs([]), threat: 0, traded: [],
        shipGen: 1, airGen: 0, gov: 'none', ruler: null, heir: null, legitimacy: 50, legacy: { military: 0, economy: 0, science: 0 },
        exhaustion: 0, exhaustHigh: 0, mobilized: false,
      });
    }
    for (const p of map.provinces) if (p.city) this.cities.add(p.id);
    for (const cap of this.capitals.values()) this.cities.add(cap);
    for (const pid of Object.keys(scenario.places ?? {})) if (!this.prov(Number(pid))?.sea) this.cities.add(Number(pid));
    cities.initLevels(this);
    this.startTechs(scenario);
    diplo.initRelations(this, scenario);
    this.recomputeIncome();
    this.spawnStartingArmies();
    this.recomputeIncome();
  }

  isCity(pid: number) { return this.cities.has(pid); }

  /**
   * Старт сценария поздней эпохи: страны уже знают все технологии прошлых эпох (и доп. технологии сценария),
   * получают поколения войск/флота и форму правления. События этого шага не показываем — это «предыстория».
   */
  private startTechs(scenario: Scenario) {
    const before = this.events.length;
    for (const def of scenario.countries) {
      const c = this.countries.get(def.id)!;
      const want = TECHS.filter((t) => t.era < scenario.era).map((t) => t.id).concat(def.techs ?? []);
      for (const id of want) {
        const t = TECH_BY_ID.get(id);
        if (t && !c.techs.includes(id)) { c.techs.push(id); this.applyTechEffects(c, id); }
      }
      if (def.gov && c.techs.includes('constitution')) c.gov = def.gov;
      if (c.techs.length) rulers.updateGov(this, c);
      // первые выборы республики — через обычный срок, а не в первый же день
      if (c.gov === 'republic') c.nextElection = RULER.electionYears * this.ticksPerYear;
    }
    this.events.length = before;
  }

  /** Эффекты изученной технологии, кроме модификаторов (те считаются из списка techs) */
  private applyTechEffects(c: CountryState, id: string) {
    const t = TECH_BY_ID.get(id)!;
    if (t.unitGen || t.alsoGen) c.gens = gensFromTechs(c.techs); // поколения веток — по всем изученным технологиям
    if (t.shipGen) c.shipGen = Math.max(c.shipGen, t.shipGen);
    if (t.airGen) c.airGen = Math.max(c.airGen ?? 0, t.airGen);
  }

  /** Песочница: все технологии сразу (sim/difficulty.ts) */
  grantAllTechs(cid: string) {
    const c = this.countries.get(cid);
    if (!c) return;
    for (const t of TECHS) if (!c.techs.includes(t.id)) { c.techs.push(t.id); this.applyTechEffects(c, t.id); }
    c.research = null;
    rulers.updateGov(this, c);
    this.recomputeIncome();
  }

  /** Пары соседних провинций через реку (ключ min*8192+max), из map.rivers */
  private riverSet: Set<number> | null = null;
  /** Граница между соседними провинциями проходит через реку */
  riverBetween(a: number, b: number): boolean {
    if (!this.riverSet) {
      this.riverSet = new Set();
      const p = this.map.rivers?.pairs ?? [];
      for (let i = 0; i + 1 < p.length; i += 2) this.riverSet.add(Math.min(p[i], p[i + 1]) * 8192 + Math.max(p[i], p[i + 1]));
    }
    return this.riverSet.has(Math.min(a, b) * 8192 + Math.max(a, b));
  }
  markRegionsDirty() { this.regionsDirty = true; }

  /** Пересчитать округа городов: каждая сельская провинция тянется к ближайшему городу своей страны. */
  ensureRegions() {
    if (!this.regionsDirty) return;
    this.regionsDirty = false;
    this.region.clear();
    const dist = new Map<number, number>();
    let frontier: number[] = [];
    for (const c of this.cities) {
      if (!this.owners.has(c)) continue;
      this.region.set(c, c); dist.set(c, 0); frontier.push(c);
    }
    while (frontier.length) {
      const next: number[] = [];
      for (const p of frontier) {
        const own = this.owners.get(p);
        const pr = this.prov(p);
        for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) {
          if (dist.has(n) || this.owners.get(n) !== own) continue;
          dist.set(n, dist.get(p)! + 1);
          this.region.set(n, this.region.get(p)!);
          next.push(n);
        }
      }
      frontier = next;
    }
  }

  /** Размер округи каждого города (сельских провинций) — для интерфейса */
  regionSizes(): Record<number, number> {
    this.ensureRegions();
    const out: Record<number, number> = {};
    for (const [p, c] of this.region) if (p !== c) out[c] = (out[c] ?? 0) + 1;
    return out;
  }

  /** Сельские провинции округи города */
  regionOf(city: number): number[] {
    this.ensureRegions();
    const r: number[] = [];
    for (const [p, c] of this.region) if (c === city && p !== city) r.push(p);
    return r;
  }

  provinceIncome(pid: number): { gold: number; production: number; science: number; manpower: number } {
    const p = this.prov(pid);
    const cid = this.owners.get(pid);
    if (!p || p.sea || !cid) return { gold: 0, production: 0, science: 0, manpower: 0 };
    const pop = p.pop ?? 0;
    const city = this.isCity(pid);
    const md = this.mods(cid);
    const ey = ECONOMY.eraYield[this.countries.get(cid)?.era ?? 1] ?? 1;
    const lv = city ? CITY_LEVELS[cities.levelOf(this, pid)] : null; // размер города: доход и люди
    // колония: половина золота и производства, людей не даёт (sim/colonies.ts)
    const colony = this.colonies.has(pid) ? COLONY_INCOME : 1;
    const mul = ey * ECONOMY.terrainMul[p.terrain] * (lv ? lv.income : ECONOMY.ruralMul * (1 + md.rural)) * (this.capitals.get(cid) === pid ? ECONOMY.capitalBonus : 1) * colony;
    let bg = 0, bp = 0, bs = 0;
    for (const id of this.buildings.get(pid) ?? []) { const b = BUILDING_BY_ID.get(id); if (b) { bg += b.gold ?? 0; bp += b.production ?? 0; bs += b.science ?? 0; } }
    const coastal = city && p.coastal ? md.coastal : 0;
    // неассимилированная провинция (захвачена недавно) даёт меньше (sim/unrest.ts)
    const am = unrest.assimMul(this, pid);
    // бомбардировка (sim/air.ts): золото и производство города ниже
    const bomb = (this.bombed.size ? 1 - AIR.bombIncome * (this.bombed.get(pid) ?? 0) : 1) * (this.fallout.size ? nuclear.falloutMul(this, pid) : 1);
    return {
      gold: pop * ECONOMY.goldPerPop * mul * (1 + md.gold + coastal + bg) * (this.blockaded.has(pid) ? 1 - NAVAL.blockade : 1) * am.income * bomb,
      production: pop * ECONOMY.productionPerPop * mul * (1 + md.production + bp) * am.income * bomb,
      science: pop * ECONOMY.sciencePerPop * mul * (1 + md.science + bs) * am.income,
      // людские ресурсы от эпохи не растут; колонии людей не дают
      manpower: this.colonies.has(pid) ? 0 : pop * ECONOMY.manpowerPerPop * (lv ? lv.manpower : ECONOMY.ruralManpowerMul) * am.manpower * (this.fallout.size ? nuclear.falloutMul(this, pid) : 1),
    };
  }

  /** Игровой год (доходы, обучение, дипломатия) — постоянный, календарь отдельно */
  get ticksPerYear() { return GAME_YEAR; }

  /** Календарный год без поправки на нулевой год (для сравнений) */
  private get rawYear() { return this.startYear + Math.floor(this.calUnits / CAL_UNIT); }

  /**
   * Сколько календарных лет проходит за игровой год (вариант «б», решение 2026-11-19).
   * Скорость задаёт эпоха мира; если дата отстала от исторического начала эпохи — вдвое быстрее,
   * если уже обогнала начало следующей эпохи — вдвое медленнее. Так даты примерно идут за историей.
   */
  get calRate(): number {
    const base = CAL_RATE[this.worldEra] ?? 0.5;
    const start = ERA_START_YEAR[this.worldEra];
    const next = ERA_START_YEAR[this.worldEra + 1];
    if (start !== undefined && this.rawYear < start) return base * 2;
    if (next !== undefined && this.rawYear >= next) return base / 2;
    return base;
  }
  private updateWorldEra() {
    const eras = [...this.countries.values()].filter((c) => c.alive).map((c) => c.era).sort((a, b) => b - a);
    this.worldEra = Math.max(this.era, eras[Math.min(2, eras.length - 1)] ?? this.era);
  }
  prov(id: number) { return this.map.provinces[id - 1]; }
  controller(pid: number): string | null { return this.controllers.get(pid) ?? this.owners.get(pid) ?? null; }
  /** текущее поколение класса у страны */
  countryGen(country: string, c: UnitClass): number { return this.countries.get(country)?.gens[c] ?? 1; }
  /** Поколение, которое страна может нанять сейчас (с учётом ресурсов); 0 — никакое */
  recruitGen(country: string, c: UnitClass): number { return availGen(c, this.countryGen(country, c), this.countries.get(country)?.resources ?? {}); }
  genDef(country: string, c: UnitClass) { return GENERATIONS[c][Math.max(1, this.recruitGen(country, c)) - 1]; }

  /** Модификаторы страны: технологии + ресурсы */
  mods(country: string): Mods {
    const hit = this.modsCache.get(country);
    if (hit) return hit;
    const c = this.countries.get(country);
    const m: Mods = techMods(c?.techs ?? []);
    if (c) {
      const r = c.resources;
      if ((r.iron ?? 0) > 0) m.infAttack += RESOURCE_RULES.ironInfAttack;
      if ((r.horses ?? 0) >= 3) m.cavAttack += RESOURCE_RULES.horsesCavAttack;
      if ((r.saltpeter ?? 0) > 0) { m.infAttack += RESOURCE_RULES.saltpeterAttack; m.rangedAttack += RESOURCE_RULES.saltpeterAttack; }
      if ((r.coal ?? 0) > 0) m.production += RESOURCE_RULES.coalProduction;
      rulers.applyGovMods(m, c); // совет, правитель, наследие, смута
      exhaustion.applyMods(m, c); // мобилизация: обучение быстрее, людей больше
    }
    this.modsCache.set(country, m);
    return m;
  }

  /** Бонус стороны в бою в провинции */
  sideBonus(country: string, pid: number, defending: boolean): SideBonus {
    let fort = 0;
    if (defending && this.owners.get(pid) === country) {
      for (const b of this.buildings.get(pid) ?? []) fort += BUILDING_BY_ID.get(b)?.defense ?? 0;
    }
    const air = air_.airBonus(this, country, pid);
    return air > 0 ? { mods: this.mods(country), fort, air } : { mods: this.mods(country), fort };
  }

  hasTech(country: string, tech: string) { return !!this.countries.get(country)?.techs.includes(tech); }

  /** Пересчитать стратегические ресурсы стран */
  private recomputeResources() {
    for (const c of this.countries.values()) c.resources = {};
    for (const [pid, cid] of this.owners) {
      if (this.controllers.has(pid)) continue;
      const r = this.prov(pid)?.resource;
      const c = this.countries.get(cid);
      if (!r || !c || RESOURCE_ERA[r] > c.era) continue;
      c.resources[r] = (c.resources[r] ?? 0) + 1;
    }
    // торговля: недостающий ресурс партнёра доступен как 1
    const base = new Map([...this.countries].map(([id, c]) => [id, { ...c.resources }]));
    for (const c of this.countries.values()) c.traded = [];
    for (const t of this.treaties) {
      if (t.kind !== 'trade') continue;
      for (const [x, y] of [[t.a, t.b], [t.b, t.a]]) {
        const cx = this.countries.get(x), by = base.get(y);
        if (!cx || !by) continue;
        for (const [r, n] of Object.entries(by)) if (n > 0 && !(cx.resources[r] > 0)) { cx.resources[r] = 1; cx.traded.push(r); }
      }
    }
    deals.applyLeases(this, base); // аренда ресурсов по сделкам
    difficulty.sandboxResources(this);
  }

  atWar(a: string | null, b: string | null): boolean {
    if (!a || !b || a === b) return false;
    if (a === REBELS || b === REBELS) return true; // мятежники воюют со всеми (sim/unrest.ts)
    return this.wars.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
  }
  enemiesOf(c: string): string[] { return this.wars.filter((w) => w.a === c || w.b === c).map((w) => (w.a === c ? w.b : w.a)); }

  // ---------------- экономика ----------------
  recomputeIncome() {
    this.recomputeResources();
    this.modsCache.clear();
    for (const c of this.countries.values()) {
      c.income = { gold: 0, production: 0, science: 0, manpower: 0 };
      c.provinces = 0; c.upkeep = 0;
    }
    for (const [pid, cid] of this.owners) {
      const c = this.countries.get(cid);
      const p = this.prov(pid);
      if (!c || !p || p.sea) continue;
      c.provinces++;
      if (this.controllers.has(pid)) continue; // оккупированная не приносит дохода
      const inc = this.provinceIncome(pid);
      c.income.gold += inc.gold;
      c.income.production += inc.production;
      c.income.science += inc.science;
      c.income.manpower += inc.manpower;
    }
    // военная усталость (выше 40%) и мобилизация снижают золото и производство (sim/exhaustion.ts)
    for (const c of this.countries.values()) {
      const mul = exhaustion.incomeMul(c);
      if (mul !== 1) { c.income.gold *= mul; c.income.production *= mul; }
    }
    for (const a of this.armies.values()) {
      const c = this.countries.get(a.owner);
      if (!c) continue;
      const up = 1 + this.mods(a.owner).upkeep;
      for (const k of UNIT_CLASSES) c.upkeep += (a.men[k] / MEN_PER_UNIT) * genStats(k, a.gen[k]).upkeep * up;
    }
    if (this.fleets.size) {
      const armyUp = (a: Army) => UNIT_CLASSES.reduce((s, k) => s + (a.men[k] / MEN_PER_UNIT) * genStats(k, a.gen[k]).upkeep, 0);
      for (const c of this.countries.values()) c.upkeep += naval.fleetUpkeep(this, c.id, armyUp);
    }
    if (this.airWings.size) for (const c of this.countries.values()) c.upkeep += air_.airUpkeep(this, c.id);
    // торговля и дань вассалов — от «чистого» дохода провинций
    const gross = new Map([...this.countries].map(([id, c]) => [id, c.income.gold]));
    for (const c of this.countries.values()) {
      const n = Math.min(diplo.DIPLO.maxTrades, this.treaties.filter((t) => t.kind === 'trade' && (t.a === c.id || t.b === c.id)).length);
      c.income.gold += gross.get(c.id)! * diplo.DIPLO.tradeGold * n;
    }
    for (const t of this.treaties) {
      if (t.kind !== 'vassal') continue;
      const tribute = (gross.get(t.b) ?? 0) * diplo.DIPLO.tribute;
      const ov = this.countries.get(t.a), vs = this.countries.get(t.b);
      if (ov && vs) { ov.income.gold += tribute; vs.income.gold -= tribute; }
    }
    deals.applyPayments(this); // ежегодные выплаты по сделкам
    for (const c of this.countries.values()) c.income.gold -= c.upkeep;
    for (const c of this.countries.values()) c.income.manpower *= 1 + this.mods(c.id).manpower;
    difficulty.applyIncome(this);
  }

  // ---------------- армии ----------------
  armyName(owner: string): string {
    const n = (this.armyCounter.get(owner) ?? 0) + 1;
    this.armyCounter.set(owner, n);
    return owner === 'rome' ? `${ROMAN[n] ?? n} легион` : `${n}-я армия`;
  }

  createArmy(owner: string, province: number, men: Partial<Record<UnitClass, number>>): Army {
    const a: Army = {
      id: this.nextArmyId++, owner, province, men: fillClasses(men, 0),
      morale: 1, exp: 0, gen: perClass((c) => Math.max(1, this.recruitGen(owner, c))),
      path: [], progress: 0, stepTicks: 0, inBattle: 0, crossed: false, name: this.armyName(owner),
    };
    this.armies.set(a.id, a);
    return a;
  }

  private spawnStartingArmies() {
    for (const [cid, c] of this.countries) {
      const cap = this.capitals.get(cid)!;
      const n = c.provinces;
      const inf = Math.min(14, Math.max(2, Math.round(n * 0.45)));
      const cav = Math.min(5, Math.max(1, Math.round(n * 0.15)));
      const ranged = n >= 8 ? 1 : 0;
      if (n >= 30) {
        this.createArmy(cid, cap, { inf: Math.ceil(inf * 0.6) * 1000, cav: Math.ceil(cav * 0.6) * 1000, ranged: ranged * 1000 });
        // вторая армия — в самой дальней от столицы провинции страны
        const far = this.farthestOwned(cid, cap);
        this.createArmy(cid, far, { inf: Math.ceil(inf * 0.5) * 1000, cav: Math.ceil(cav * 0.5) * 1000 });
      } else {
        this.createArmy(cid, cap, { inf: inf * 1000, cav: cav * 1000, ranged: ranged * 1000 });
      }
    }
  }

  private farthestOwned(cid: string, from: number): number {
    const seen = new Set([from]); let frontier = [from]; let last = from;
    while (frontier.length) {
      const next: number[] = [];
      for (const p of frontier) for (const n of this.prov(p).neighbors) {
        if (!seen.has(n) && this.owners.get(n) === cid) { seen.add(n); next.push(n); last = n; }
      }
      frontier = next;
    }
    return last;
  }

  armiesAt(pid: number): Army[] { const r: Army[] = []; for (const a of this.armies.values()) if (a.province === pid) r.push(a); return r; }

  canEnter(country: string, pid: number): boolean {
    const p = this.prov(pid);
    if (!p || p.sea) return false;
    const ctrl = this.controller(pid), own = this.owners.get(pid) ?? null;
    if (ctrl === null) return true; // ничейные земли
    if (ctrl === country || own === country) return true;
    if ((own && diplo.friendly(this, country, own)) || diplo.friendly(this, country, ctrl)) return true;
    if (own && deals.access(this, country, own)) return true; // право прохода по сделке
    // земля, которую держат мятежники: подавлять бунт может хозяин (и его друзья — выше), чужим туда нельзя,
    // если они не воюют с хозяином (плейтест 5: «протестующие земли забрал кто-то левый»)
    if (ctrl === REBELS && own) return this.atWar(country, own);
    return this.atWar(country, ctrl) || this.atWar(country, own);
  }

  moveTicks(army: Army | null, from: number, to: number): number {
    const a = this.prov(from), b = this.prov(to);
    let dx = Math.abs(a.x - b.x); dx = Math.min(dx, this.map.width - dx);
    const d = Math.hypot(dx, a.y - b.y);
    let t = (d / 30) * MOVE.ticksPer30px * MOVE.terrainMul[b.terrain];
    if (!a.neighbors.includes(to)) t = t * MOVE.straitMul + MOVE.straitExtra; // переправа через пролив
    else if (this.riverBetween(from, to)) t += MOVE.riverExtra; // переправа через реку
    if (army) {
      const men = sumMen(army.men), mounted = sumMen(army.men, MOUNTED);
      const rough = MOVE.roughTerrain.includes(b.terrain);
      // горные войска: в холмах, горах и джунглях идут почти как по равнине
      if (men > 0 && MOUNTAIN.length && sumMen(army.men, MOUNTAIN) / men >= MOVE.mountainShare) {
        const mul = MOVE.terrainMul[b.terrain];
        if (mul > MOVE.mountainMaxMul) t *= MOVE.mountainMaxMul / mul;
      }
      // конница/броня (mounted): одна конница быстрее на открытой местности, а в горах и джунглях тормозит армию
      if (rough && men > 0 && mounted / men >= MOVE.cavRoughShare) t *= MOVE.cavRoughMul;
      else if (!rough && mounted > 0 && sumMen(army.men, NOT_MOUNTED) === 0) t *= MOVE.cavOnlyMul;
      t /= 1 + this.mods(army.owner).speed;
    }
    return Math.max(MOVE.minTicks, Math.round(t));
  }

  /**
   * @param safeOnly только в обход вражеских армий (так ходит ИИ)
   * @param limit предел поиска пути (провинций) — для близких целей ИИ, чтобы недостижимые не съедали время
   */
  orderMove(country: string, armyId: number, target: number, safeOnly = false, limit?: number): boolean {
    const a = this.armies.get(armyId);
    if (!a || a.owner !== country || a.inBattle) return false;
    if (target === a.province) { a.path = []; a.progress = 0; return true; }
    // сначала ищем путь в обход вражеских армий, если не вышло — напрямую.
    // Проверки кэшируются на время приказа: поиск пути трогает тысячи провинций.
    const hostileAt = new Set<number>();
    for (const o of this.armies.values()) if (this.atWar(o.owner, country)) hostileAt.add(o.province);
    const enter = new Map<number, boolean>();
    const can = (p: number) => { let v = enter.get(p); if (v === undefined) { v = this.canEnter(country, p); enter.set(p, v); } return v; };
    const cost = (f: number, t: number) => this.moveTicks(a, f, t);
    // ИИ (safeOnly) ищет ближе: его цели обычно рядом, а недостижимые не должны съедать время
    const max = limit ?? (safeOnly ? 1500 : 6000);
    const path = findPath(this.map, a.province, target, (p) => can(p) && !hostileAt.has(p), cost, undefined, undefined, max)
      ?? (safeOnly ? null : findPath(this.map, a.province, target, can, cost));
    if (!path) return false;
    const keep = a.path.length && path[0] === a.path[0];
    a.path = path;
    if (!keep) { a.progress = 0; a.stepTicks = this.moveTicks(a, a.province, path[0]); }
    return true;
  }

  /** Почему в провинции нельзя нанимать (null — можно) */
  recruitBlock(country: string, pid: number): string | null {
    if (this.owners.get(pid) !== country) return 'это не наша провинция';
    if (!this.isCity(pid)) return 'войска нанимаются только в городах';
    if (this.controllers.has(pid)) return 'провинция занята врагом';
    if (this.armiesAt(pid).some((o) => this.atWar(o.owner, country))) return 'в провинции вражеская армия';
    const as = unrest.recruitAssimBlock(this, pid);
    if (as) return as;
    const s = this.sieges.get(pid);
    if (s && s.country !== country) return 'провинция в осаде';
    return null;
  }

  /**
   * Заказать отряд: оплата сразу, отряд появится после обучения.
   * @param opts мобилизация: наценка costMul и корпус, куда пойдёт отряд (sim/command.ts)
   */
  recruit(country: string, pid: number, unit: UnitClass, count = 1, opts?: RecruitOpts): boolean {
    let ok = false;
    for (let i = 0; i < Math.max(1, Math.min(50, count)); i++) { if (!this.recruitOne(country, pid, unit, opts)) break; ok = true; }
    return ok;
  }

  private recruitOne(country: string, pid: number, unit: UnitClass, opts?: RecruitOpts): boolean {
    const c = this.countries.get(country);
    if (!c) return false;
    const block = this.recruitBlock(country, pid);
    if (block) { this.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
    const need = this.unitResourceNeed(country, unit);
    if (need) { this.events.push({ kind: 'cannotRecruit', owner: country, reason: need }); return false; }
    const g = this.genDef(country, unit);
    // мобилизация страны удешевляет найм (и мобилизацию корпусов: 1,25 × 0,8 = как обычный найм)
    const base = this.unitCost(country, unit), mul = (opts?.costMul ?? 1) * exhaustion.recruitCostMul(c);
    const cost = { gold: base.gold * mul, production: base.production * mul, manpower: base.manpower };
    const lack = c.gold < cost.gold ? 'золота' : c.production < cost.production ? 'производства' : c.manpower < cost.manpower ? 'людских ресурсов' : null;
    if (lack) { this.events.push({ kind: 'notEnough', owner: country, what: lack }); return false; }
    c.gold -= cost.gold; c.production -= cost.production; c.manpower -= cost.manpower;
    let speed = this.mods(country).trainSpeed, exp = 0;
    for (const b of this.buildings.get(pid) ?? []) { const d = BUILDING_BY_ID.get(b); speed += d?.trainSpeed ?? 0; exp += d?.recruitExp ?? 0; }
    const ticks = Math.max(3, Math.round(g.trainTicks / (1 + speed)));
    this.training.push({ id: this.nextTrainingId++, country, province: pid, unit, left: ticks, total: ticks, gen: this.recruitGen(country, unit), exp,
      ...(opts?.corps ? { corps: opts.corps } : {}), ...(opts?.div ? { div: opts.div, template: opts.template } : {}) });
    this.events.push({ kind: 'trainingStarted', owner: country, province: pid, unit, ticks });
    return true;
  }

  /** Чего не хватает для найма класса (null — можно нанять хотя бы старое поколение) */
  unitResourceNeed(country: string, unit: UnitClass): string | null {
    const c = this.countries.get(country);
    const block = c ? branchBlock(unit, c.gens) : null;
    if (block) return block;
    if (this.recruitGen(country, unit) > 0) return null;
    const need = GENERATIONS[unit][0].needs;
    return need === 'horses' ? 'для конницы нужны лошади — займите провинцию с лошадьми или договоритесь о торговле'
      : need === 'wood' ? 'нужно дерево — займите провинцию с лесом или договоритесь о торговле' : 'не хватает ресурсов';
  }

  unitCost(country: string, unit: UnitClass) {
    const c = this.countries.get(country);
    const o = recruitOffer(unit, this.countryGen(country, unit), c?.resources ?? {});
    return o ? o.cost : { ...GENERATIONS[unit][0].cost };
  }

  private runTraining() {
    if (!this.training.length) return;
    const keep: Training[] = [];
    let dirty = false; // доход пересчитывается один раз за тик, а не на каждый обученный отряд (обкатка: 40% времени тика)
    // размер города ограничивает, сколько отрядов обучается одновременно; остальные ждут очереди
    const active = new Map<number, number>();
    for (const t of this.training) {
      // провинцию заняли или осадили — новобранцы разбегаются
      if (this.owners.get(t.province) !== t.country || this.controllers.has(t.province)) {
        this.events.push({ kind: 'trainingLost', owner: t.country, province: t.province, unit: t.unit });
        continue;
      }
      // ждёт, пока враг уйдёт (колониальная пехота обучается в колонии без города — своя проверка)
      if (t.colonial ? colonies.colonialBlock(this, t.country, t.province) : this.recruitBlock(t.country, t.province)) { keep.push(t); continue; }
      const n = active.get(t.province) ?? 0;
      if (n >= cities.levelDef(this, t.province).training) { keep.push(t); continue; } // ждёт очереди
      active.set(t.province, n + 1);
      if (this.sandbox && difficulty.invulnerable(this, t.country)) t.left = 1; // песочница: найм мгновенно
      if (--t.left > 0) { keep.push(t); continue; }
      const men = t.colonial ? COLONIZE.colonialMen : PER_UNIT[t.unit];
      // дивизия по шаблону: отряды одного найма собираются в свою армию (sim/templates.ts)
      if (t.div) {
        const d = this.armiesAt(t.province).find((a) => a.owner === t.country && a.div === t.div && !a.inBattle);
        if (d) {
          const cls = d.men[t.unit];
          d.gen[t.unit] = cls + men > 0 ? (d.gen[t.unit] * cls + t.gen * men) / (cls + men) : t.gen;
          d.men[t.unit] += men;
        } else {
          const tp = t.template ? this.templates.get(t.template) : undefined;
          const a = this.createArmy(t.country, t.province, { [t.unit]: men });
          a.gen[t.unit] = t.gen; a.exp = t.exp; a.div = t.div;
          if (tp) { a.template = tp.id; a.name = `${this.armyName(t.country).replace(/ (армия|легион)$/, '')} · ${tp.name}`; }
          this.events.push({ kind: 'recruited', owner: t.country, province: t.province, unit: t.unit });
        }
        dirty = true;
        continue;
      }
      // отряд мобилизации идёт в свой корпус: вливается только в армию этого корпуса
      // (в формируемую дивизию обычные отряды не вливаются)
      const here = this.armiesAt(t.province).find((a) => a.owner === t.country && !a.inBattle && a.path.length === 0 && !a.div
        && (!t.corps || command.corpsOf(this, a.id)?.id === t.corps));
      if (t.corps && !here) {
        const a = this.createArmy(t.country, t.province, { [t.unit]: men });
        a.gen[t.unit] = t.gen; a.exp = t.exp;
        command.onMobilized(this, t.corps, a);
        dirty = true;
        continue;
      }
      if (here) {
        const before = totalMen(here), cls = here.men[t.unit];
        here.gen[t.unit] = cls + men > 0 ? (here.gen[t.unit] * cls + t.gen * men) / (cls + men) : t.gen;
        here.men[t.unit] += men;
        here.exp = (here.exp * before + t.exp * men) / (before + men); // новобранцы снижают средний опыт
      } else {
        const a = this.createArmy(t.country, t.province, { [t.unit]: men });
        a.gen[t.unit] = t.gen; a.exp = t.exp;
      }
      if (!t.corps) this.events.push({ kind: 'recruited', owner: t.country, province: t.province, unit: t.unit }); // мобилизация — без сообщений
      dirty = true;
    }
    this.training = keep;
    if (dirty) this.recomputeIncome();
  }

  /** Разделить армию: пополам или отделить один класс войск */
  split(country: string, armyId: number, mode: 'half' | UnitClass): Army | null {
    const a = this.armies.get(armyId);
    if (!a || a.owner !== country || a.inBattle) return null;
    const part = perClass(() => 0);
    if (mode === 'half') {
      for (const k of UNIT_CLASSES) part[k] = Math.floor(a.men[k] / 2 / 100) * 100;
    } else part[mode] = a.men[mode];
    const moved = sumMen(part);
    if (moved <= 0 || moved >= totalMen(a)) return null;
    for (const k of UNIT_CLASSES) a.men[k] -= part[k];
    const b = this.createArmy(country, a.province, part);
    b.exp = a.exp; b.morale = a.morale; b.gen = { ...a.gen };
    command.onSplit(this, a.id, b.id); // отделённая часть остаётся в том же корпусе
    return b;
  }

  /** Объединить свободные армии страны в провинции в одну */
  merge(country: string, pid: number): Army | null {
    return this.mergeList(this.armiesAt(pid).filter((a) => a.owner === country && !a.inBattle));
  }

  /** Слить армии (в одной провинции) в самую большую; корпус и правитель переходят к ней (sim/command.ts) */
  mergeList(list: Army[]): Army | null {
    if (list.length < 2) return list[0] ?? null;
    const main = list.reduce((m, a) => (totalMen(a) > totalMen(m) ? a : m));
    command.onMerged(this, main, list.filter((a) => a !== main).map((a) => a.id));
    let men = totalMen(main), expSum = main.exp * men, morSum = main.morale * men;
    for (const a of list) {
      if (a === main) continue;
      const m = totalMen(a);
      for (const k of UNIT_CLASSES) {
        const sum = main.men[k] + a.men[k];
        if (sum > 0) main.gen[k] = (main.gen[k] * main.men[k] + a.gen[k] * a.men[k]) / sum;
        main.men[k] += a.men[k];
      }
      expSum += a.exp * m; morSum += a.morale * m; men += m;
      this.armies.delete(a.id);
    }
    main.exp = expSum / men; main.morale = morSum / men; main.path = []; main.progress = 0;
    return main;
  }

  // ---------------- дипломатия ----------------
  declareWar(a: string, b: string): boolean {
    if (a === b || this.atWar(a, b) || !this.countries.get(b)?.alive) return false;
    const block = diplo.warBlock(this, a, b);
    if (block) { this.events.push({ kind: 'cannotRecruit', owner: a, reason: block }); return false; }
    this.wars.push({ a, b, since: this.tick, defender: b });
    this.events.push({ kind: 'war', a, b });
    diplo.onWar(this, a, b);
    // армии, уже стоящие на чужой земле, начинают бой/осаду в следующем тике
    return true;
  }

  /** Предложение мира. ИИ решает сам; ответ — событием. */
  offerPeace(from: string, to: string, takeOccupied: boolean, vassal = false): boolean {
    if (!this.atWar(from, to)) return false;
    const sep = diplo.separatePeaceBlock(this, from, to);
    if (sep) { if (this.players.has(from)) this.events.push({ kind: 'cannotRecruit', owner: from, reason: sep }); return false; }
    if (vassal && diplo.overlordOf(this, from)) { this.events.push({ kind: 'cannotRecruit', owner: from, reason: 'вассал не может брать вассалов' }); return false; }
    const theirs = [...this.owners].filter(([, c]) => c === to).map(([p]) => p);
    const occupied = theirs.filter((p) => this.controllers.get(p) === from);
    const ratio = theirs.length ? occupied.length / theirs.length : 0;
    const capTaken = this.controllers.get(this.capitals.get(to)!) === from;
    const menOf = (c: string) => [...this.armies.values()].filter((a) => a.owner === c).reduce((s, a) => s + totalMen(a), 0);
    const warTicks = this.tick - (this.wars.find((w) => (w.a === from && w.b === to) || (w.a === to && w.b === from))?.since ?? this.tick);
    const lostOurs = [...this.owners].filter(([p, c]) => c === from && this.controllers.get(p) === to).length;
    // проигравший воюет с несколькими и готов сдаться — вместо мира один на один мирная конференция (sim/conference.ts)
    if (!this.players.has(to) && this.enemiesOf(to).length >= 2 && conference.willCapitulate(this, to, false)) return conference.startConference(this, to);
    if (this.players.has(to)) {
      // другому игроку — он решает сам
      this.pendingPeace.set(`${from}>${to}`, { takeOccupied, vassal, until: this.tick + this.ticksPerYear });
      this.events.push({ kind: 'peaceOffer', from, to, takeOccupied, provinces: takeOccupied ? occupied.length : 0, vassal });
      return false;
    }
    if (vassal) {
      // вассалитет: занята половина страны или столица, и мы заметно сильнее
      const ok = (ratio >= 0.5 || capTaken) && diplo.power(this, from) > diplo.power(this, to) * 1.5 && !diplo.overlordOf(this, to);
      if (!ok) { this.events.push({ kind: 'peaceRejected', from, to }); return false; }
      this.makePeace(from, to, []);
      diplo.sign(this, 'vassal', from, to);
      diplo.addThreat(this, from, theirs.length * 0.8);
      return true;
    }
    let accept: boolean;
    // уставшая от войны страна (усталость ≥ 60%) соглашается отдать занятое и при малой доле (sim/exhaustion.ts)
    const tired = (this.countries.get(to)?.exhaustion ?? 0) >= 60;
    if (takeOccupied) accept = occupied.length > 0 && (ratio >= 0.25 || capTaken || menOf(to) < menOf(from) * 0.35 || (tired && ratio >= 0.1)) && lostOurs <= occupied.length;
    else accept = warTicks >= this.ticksPerYear / 2 || lostOurs > 0 || tired;
    if (!accept) { this.events.push({ kind: 'peaceRejected', from, to }); return false; }
    this.makePeace(from, to, takeOccupied ? occupied : []);
    return true;
  }

  /** Предложение мира без ответа год (или война уже кончилась) — снимается; отказ виден предложившему */
  private expirePeaceOffers() {
    for (const [key, o] of this.pendingPeace) {
      const [from, to] = key.split('>');
      if (!this.atWar(from, to)) { this.pendingPeace.delete(key); continue; }
      if (o.until === undefined) o.until = this.tick + this.ticksPerYear; // сохранения до 2026-12-08
      if (this.tick >= o.until) { this.pendingPeace.delete(key); this.events.push({ kind: 'peaceRejected', from, to }); }
    }
  }

  answerPeace(to: string, from: string, accept: boolean) {
    const key = `${from}>${to}`;
    const offer = this.pendingPeace.get(key);
    if (!offer) return;
    this.pendingPeace.delete(key);
    if (!this.atWar(from, to)) return;
    if (!accept) { this.events.push({ kind: 'peaceRejected', from, to }); return; }
    const occupied = [...this.owners].filter(([p, c]) => c === to && this.controllers.get(p) === from).map(([p]) => p);
    this.makePeace(from, to, offer.takeOccupied && !offer.vassal ? occupied : []);
    if (offer.vassal) diplo.sign(this, 'vassal', from, to);
  }

  makePeace(a: string, b: string, transferToA: number[]) {
    this.wars = this.wars.filter((w) => !((w.a === a && w.b === b) || (w.a === b && w.b === a)));
    conference.clearScore(this, a, b);
    for (const p of transferToA) this.setOwner(p, a);
    diplo.addThreat(this, a, transferToA.length * diplo.DIPLO.threatPerProvince);
    for (const [p, c] of [...this.controllers]) {
      const o = this.owners.get(p);
      if ((o === a && c === b) || (o === b && c === a)) this.setController(p, null);
    }
    // армии на чужой земле отходят в ближайшую свою (или союзную) провинцию, а не в столицу (плейтест 4)
    for (const army of this.armies.values()) {
      const other = army.owner === a ? b : army.owner === b ? a : null;
      if (!other) continue;
      if (this.owners.get(army.province) === other) this.withdraw(army);
    }
    // перемирие: какое-то время эта пара не может снова воевать
    this.truces.set(a < b ? `${a}|${b}` : `${b}|${a}`, this.tick + Math.round(diplo.DIPLO.truceYears * this.ticksPerYear));
    for (const s of [...this.sieges.values()]) if ((s.country === a && this.owners.get(s.province) === b) || (s.country === b && this.owners.get(s.province) === a)) this.sieges.delete(s.province);
    this.events.push({ kind: 'peace', a, b, provinces: transferToA.length });
    // плейтест 7: вассалы воюют вместе с сюзереном — и мир у них общий
    for (const v of diplo.vassalsOf(this, a)) if (this.atWar(v, b)) this.makePeace(v, b, []);
    for (const v of diplo.vassalsOf(this, b)) if (this.atWar(v, a)) this.makePeace(v, a, []);
    this.checkElimination(b, a);
    this.recomputeIncome();
  }

  /** Армия на земле, где ей больше нельзя стоять, отходит в ближайшую провинцию, куда можно войти (своя — в приоритете) */
  withdraw(army: Army) {
    const seen = new Set([army.province]);
    let frontier = [army.province];
    let fallback: number | null = null;
    for (let d = 0; d < 60 && frontier.length; d++) {
      const next: number[] = [];
      for (const p of frontier) {
        const pr = this.prov(p);
        for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) {
          if (seen.has(n) || n > this.map.landCount) continue;
          seen.add(n); next.push(n);
          if (this.controller(n) === army.owner && this.owners.get(n) === army.owner) { army.province = n; army.path = []; army.progress = 0; return; }
          if (fallback === null && this.owners.get(n) && this.canEnter(army.owner, n) && !this.atWar(army.owner, this.controller(n))) fallback = n;
        }
      }
      frontier = next.sort((x, y) => x - y);
    }
    army.province = fallback ?? this.capitals.get(army.owner)!; army.path = []; army.progress = 0;
  }

  /** Перемирие между странами ещё действует */
  truceWith(a: string, b: string): boolean {
    return (this.truces.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0) > this.tick;
  }

  /** Отменить отряды в обучении: возвращается доля цены за ещё не пройденное обучение */
  cancelTraining(country: string, ids: number[]) {
    const c = this.countries.get(country);
    if (!c) return;
    const drop = new Set(ids);
    this.training = this.training.filter((t) => {
      if (!drop.has(t.id) || t.country !== country) return true;
      const share = t.left / t.total;
      // колониальная пехота стоит половину обычной (sim/colonies.ts)
      const cost = this.unitCost(country, t.unit), mul = share * (t.colonial ? 0.5 : 1);
      c.gold += cost.gold * mul; c.production += cost.production * mul; c.manpower += cost.manpower * mul;
      return false;
    });
  }

  /** Отменить текущую стройку в городе: возвращается доля цены за непостроенное */
  cancelBuild(country: string, pid: number) {
    const k = this.construction.get(pid), c = this.countries.get(country);
    if (!k || !c || this.owners.get(pid) !== country) return;
    const b = BUILDING_BY_ID.get(k.building);
    const share = k.left / k.total;
    if (b) { c.gold += b.cost.gold * share; c.production += b.cost.production * share; }
    this.construction.delete(pid);
  }

  setOwner(pid: number, cid: string | null) {
    unrest.onOwnerChange(this, pid, this.owners.get(pid) ?? null, cid); // захват чужой земли — ассимиляция с нуля
    if (cid) this.owners.set(pid, cid); else this.owners.delete(pid);
    this.controllers.delete(pid);
    this.colonies.delete(pid); // завоёванная колония становится обычной землёй нового хозяина
    this.colonyYears.delete(pid);
    this.mapChanged[pid] = cid; this.mapDirty = true;
    this.regionsDirty = true;
  }
  setController(pid: number, cid: string | null) {
    if (!cid || cid === this.owners.get(pid)) this.controllers.delete(pid); else this.controllers.set(pid, cid);
    this.mapDirty = true;
  }

  checkElimination(victim: string, by: string) {
    const c = this.countries.get(victim);
    if (!c || !c.alive || by === REBELS) return; // мятежники страну не аннексируют — провинции отпадают (sim/unrest.ts)
    const theirs = [...this.owners].filter(([, o]) => o === victim).map(([p]) => p);
    if (theirs.length && !theirs.every((p) => this.controllers.get(p) === by)) {
      if (theirs.length) {
        // если пала столица — перенос в любую свободную провинцию
        const cap = this.capitals.get(victim)!;
        if (this.owners.get(cap) !== victim) this.capitals.set(victim, theirs.find((p) => !this.controllers.has(p)) ?? theirs[0]);
      }
      return;
    }
    // вся страна оккупирована одним врагом — аннексия
    for (const p of theirs) this.setOwner(p, by);
    diplo.addThreat(this, by, theirs.length * diplo.DIPLO.threatAnnex);
    this.eliminate(victim, by);
  }

  /**
   * Страна, потерявшая землю не завоеванием (отпала столица у мятежников, смута, сделки): без провинций — гибнет,
   * столица на чужой земле — переносится. Раз в 12 тиков (обкатка 2026-12-08, раунд 20: сарматы потеряли
   * последнюю провинцию — столицу — мятежникам и ~30 лет «жили» без земли).
   */
  private sweepLandless() {
    for (const c of this.countries.values()) {
      if (!c.alive || c.id === REBELS) continue;
      const cap = this.capitals.get(c.id);
      if (cap !== undefined && this.owners.get(cap) === c.id) continue;
      const theirs = [...this.owners].filter(([, o]) => o === c.id).map(([p]) => p);
      if (theirs.length) { this.capitals.set(c.id, theirs.find((p) => !this.controllers.has(p)) ?? theirs[0]); continue; }
      this.eliminate(c.id, (cap !== undefined ? this.owners.get(cap) : undefined) ?? REBELS);
    }
  }

  /** Страна перестаёт существовать: армии, флот, авиация, договоры, войны — снимаются */
  private eliminate(victim: string, by: string) {
    const c = this.countries.get(victim)!;
    this.treaties = this.treaties.filter((t) => t.a !== victim && t.b !== victim);
    c.alive = false;
    for (const a of [...this.armies.values()]) if (a.owner === victim) this.armies.delete(a.id);
    for (const f of [...this.fleets.values()]) if (f.owner === victim) this.fleets.delete(f.id);
    this.shipTraining = this.shipTraining.filter((t) => t.country !== victim);
    this.airTraining = this.airTraining.filter((t) => t.country !== victim);
    for (const w of [...this.airWings.values()]) if (w.owner === victim) this.airWings.delete(w.id);
    this.elections = this.elections.filter((e) => e.country !== victim);
    // корпуса и сделки погибшей страны — сразу, а не при следующей чистке (ночная проверка 2026-12-09)
    for (const k of [...this.corps.values()]) if (k.owner === victim) this.corps.delete(k.id);
    this.payments = this.payments.filter((p) => p.from !== victim && p.to !== victim);
    this.leases = this.leases.filter((l) => l.from !== victim && l.to !== victim);
    c.ruler = null; c.heir = null;
    this.wars = this.wars.filter((w) => w.a !== victim && w.b !== victim);
    for (const [p, ctl] of [...this.controllers]) if (ctl === victim) this.setController(p, null);
    this.events.push({ kind: 'eliminated', country: victim, by });
    this.recomputeIncome();
  }

  // ---------------- дипломатия игрока ----------------
  diplomacy(country: string, target: string, action: DiploAction) { diplo.act(this, country, target, action); }
  answerProposal(country: string, from: string, p: ProposalKind, accept: boolean) { diplo.answer(this, country, from, p, accept); }
  diploPreview(country: string, target: string): DiploPreview[] {
    return (['gift', 'pact', 'trade', 'alliance', 'vassalize'] as DiploAction[]).map((a) => diplo.evaluate(this, country, target, a));
  }

  // ---------------- флот и правители: команды ----------------
  /** Армия погибла (или разбита — destroyed=false): правитель во главе может погибнуть */
  onArmyLost(armyId: number, destroyed: boolean) { rulers.onArmyLost(this, armyId, destroyed); }
  buildShips(country: string, pid: number, count = 1, cls: ShipClass = 'line') { return naval.buildShips(this, country, pid, count, cls); }
  fleetMove(country: string, fleet: number, target: number) { return naval.orderFleet(this, country, fleet, target); }
  fleetStop(country: string, fleet: number) { const f = this.fleets.get(fleet); if (f && f.owner === country && !f.inBattle) { f.path = []; f.progress = 0; f.landAt = 0; } }
  embark(country: string, army: number, fleet: number) { return naval.embark(this, country, army, fleet); }
  unload(country: string, fleet: number) { return naval.unload(this, country, fleet); }
  leadArmy(country: string, army: number) { return rulers.leadArmy(this, country, army); }
  heirFocus(country: string, focus: HeirFocus) { rulers.setHeirFocus(this, country, focus); }
  setGov(country: string, gov: GovForm) { return rulers.setGov(this, country, gov); }
  bolster(country: string) { return rulers.bolster(this, country); }
  elect(country: string, index: number) { rulers.elect(this, country, index); }

  // ---------------- тик ----------------
  step() {
    this.tick++;
    this.calUnits += CAL_PER_GAME_YEAR * this.calRate;
    const k = 1 / this.ticksPerYear;
    for (const c of this.countries.values()) {
      if (!c.alive) continue;
      c.gold += c.income.gold * k;
      c.production += c.income.production * k;
      c.science += c.income.science * k;
      c.manpower += c.income.manpower * k;
    }
    difficulty.sandboxStep(this); // песочница: казна и технологии людей
    nuclear.nuclearStep(this); // боеголовки, заражение, ИИ в отчаянии
    command.commandStep(this); // корпуса раздают приказы, армии соединяются
    this.moveArmies();
    naval.navalStep(this);
    air_.airStep(this);
    rulers.rulersStep(this);
    this.startBattles();
    air_.updateCover(this); // авиация над боями — каждый тик (sim/air.ts)
    this.runBattles();
    this.runSieges();
    this.recoverMorale();
    this.runTraining();
    this.runResearch();
    this.runConstruction();
    if (this.tick % 4 === 0) governor.governorStep(this); // очереди построек и губернаторы
    cities.runFounding(this);
    colonies.settleStep(this); // освоение ничейных земель без войск
    if (this.tick % 12 === 0) { this.expirePeaceOffers(); this.sweepLandless(); }
    if (this.tick % 12 === 0) { exhaustion.exhaustionStep(this); diplo.vassalStep(this); conference.conferenceStep(this); } // усталость, вассалы, капитуляции
    if (this.tick % SUPPLY.every === 0) supply.supplyStep(this); // снабжение: потери армий сверх лимита провинции
    if (this.tick % 12 === 6) { unrest.unrestStep(this); templates.reinforceStep(this); } // ассимиляция и бунты; пополнение дивизий
    if (this.tick % this.ticksPerYear === 0) {
      diplo.yearly(this); rulers.rulersYearly(this); cities.citiesYearly(this); colonies.coloniesYearly(this); exhaustion.exhaustionYearly(this); deals.dealsYearly(this);
    }
    // ИИ выбрасывает десант (sim/airborne.ts) — только если десант вообще есть
    if (this.tick % 12 === 3 && this.hasPara()) for (const c of this.countries.values()) if (c.alive && !this.players.has(c.id)) airborne.aiAirborne(this, c.id);
    runAI(this);
  }

  /** Есть ли на карте десантные армии (чтобы не перебирать страны зря) */
  private hasPara(): boolean { for (const a of this.armies.values()) if (a.men.para > 0) return true; return false; }

  /**
   * ИИ не входит в провинцию, где враг больше чем вдвое сильнее (считая наши армии, идущие туда же из той же
   * провинции, идущие в неё как в цель откуда угодно, и уже стоящие там), — армия останавливается перед ней.
   * Группу, посланную корпусом, это не держит: первые дошедшие вступают в бой, остальные подходят (иначе
   * приказ повторялся каждые 4 тика, а армия годами стояла у границы). Обкатка 2026-12-08: четверть боёв ИИ
   * начинал с перевесом врага больше 2× и выигрывал из них 2% — враг подходил, пока армия шла по приказу,
   * отданному при другом раскладе (треть всех потерь нападающих). Игрок ходит, куда велел.
   */
  private aiBalks(a: Army, next: number): boolean {
    if (this.players.has(a.owner) || a.owner === REBELS) return false;
    const str = (x: Army) => totalMen(x) * (0.5 + 0.5 * x.morale);
    let foe = 0, ours = 0;
    for (const o of this.armies.values()) {
      if (o.province === next) { if (this.atWar(o.owner, a.owner)) foe += str(o); else if (o.owner === a.owner) ours += str(o); }
      else if (o.owner === a.owner && !o.inBattle && ((o.province === a.province && o.path[0] === next) || o.path[o.path.length - 1] === next)) ours += str(o);
    }
    return foe > 0 && foe > 2 * ours;
  }

  private moveArmies() {
    for (const a of this.armies.values()) {
      if (a.inBattle || !a.path.length) continue;
      const next = a.path[0];
      if (!this.canEnter(a.owner, next)) { a.path = []; a.progress = 0; continue; }
      a.progress += 1 / Math.max(1, a.stepTicks);
      if (a.progress >= 1 - 1e-9 && this.aiBalks(a, next)) { a.path = []; a.progress = 0; continue; }
      if (a.progress >= 1 - 1e-9) { // 6 × (1/6) = 0,9999… — без допуска переход откладывался на тик (обкатка 2026-12-08)
        a.crossed = !this.prov(a.province).neighbors.includes(next);
        if (this.riverBetween(a.province, next)) a.river = true; else delete a.river;
        a.province = next; a.path.shift(); a.progress = 0;
        if (a.path.length) a.stepTicks = this.moveTicks(a, a.province, a.path[0]);
        // вход во вражескую провинцию со вражеской армией — остановка, будет бой
        if (this.armiesAt(a.province).some((o) => this.atWar(o.owner, a.owner))) a.path = [];
      }
    }
  }

  private startBattles() {
    const byProv = new Map<number, Army[]>();
    for (const a of this.armies.values()) {
      if (a.inBattle) continue;
      if (!byProv.has(a.province)) byProv.set(a.province, []);
      byProv.get(a.province)!.push(a);
    }
    for (const [pid, list] of byProv) {
      const existing = [...this.battles.values()].find((b) => b.province === pid);
      for (const a of list) {
        if (existing) {
          // подкрепления вступают в идущий бой
          if (a.owner === existing.attackerCountry) { existing.attackers.push(a.id); a.inBattle = existing.id; a.path = []; }
          else if (a.owner === existing.defenderCountry) { existing.defenders.push(a.id); a.inBattle = existing.id; a.path = []; }
          continue;
        }
        const foes = [...this.armies.values()].filter((o) => o.province === pid && this.atWar(o.owner, a.owner) && !o.inBattle);
        if (!foes.length) continue;
        // защитник — тот, кто контролирует провинцию, иначе кто стоял на месте
        const ctrl = this.controller(pid);
        const enemy = foes[0].owner;
        const defCountry = ctrl === a.owner || ctrl === enemy ? ctrl! : (a.path.length === 0 && foes[0].path.length > 0 ? a.owner : enemy);
        const attCountry = defCountry === a.owner ? enemy : a.owner;
        const b: Battle = { id: this.nextBattleId++, province: pid, attackers: [], defenders: [], attackerCountry: attCountry, defenderCountry: defCountry, ticks: 0, luckA: rollLuck(this.rng), luckD: rollLuck(this.rng) };
        for (const x of [...this.armies.values()].filter((o) => o.province === pid && !o.inBattle)) {
          if (x.owner === attCountry) b.attackers.push(x.id); else if (x.owner === defCountry) b.defenders.push(x.id); else continue;
          x.inBattle = b.id; x.path = []; x.progress = 0;
        }
        this.battles.set(b.id, b);
        break;
      }
    }
  }

  private runBattles() {
    for (const b of [...this.battles.values()]) {
      const att = b.attackers.map((i) => this.armies.get(i)!).filter(Boolean);
      const def = b.defenders.map((i) => this.armies.get(i)!).filter(Boolean);
      const startA = att.reduce((s, a) => s + totalMen(a), 0), startD = def.reduce((s, a) => s + totalMen(a), 0);
      b.ticks++;
      // песочница: армии людей не теряют людей (запоминаем состав до раунда и возвращаем)
      const keep = this.sandbox ? [...att, ...def].filter((a) => difficulty.invulnerable(this, a.owner)).map((a) => [a, { ...a.men }, a.morale] as const) : [];
      const res = att.length && def.length ? battleRound(att, def, this.battleEra(b.attackerCountry, b.defenderCountry), this.prov(b.province).terrain, this.rng, b.ticks, b.luckA, b.luckD,
          this.sideBonus(b.attackerCountry, b.province, false), this.sideBonus(b.defenderCountry, b.province, true))
        : { done: true, attackerWon: att.length > 0, attLoss: 0, defLoss: 0 };
      for (const [a, men, morale] of keep) { a.men = men; a.morale = morale; }
      b.lossA = (b.lossA ?? 0) + res.attLoss; b.lossD = (b.lossD ?? 0) + res.defLoss;
      void startA; void startD;
      if (!res.done) continue;
      const winners = res.attackerWon ? att : def, losers = res.attackerWon ? def : att;
      const { pursuit, rout } = this.pursue(winners, losers, res.attackerWon ? b.lossD ?? 0 : b.lossA ?? 0);
      if (res.attackerWon) b.lossD = (b.lossD ?? 0) + pursuit; else b.lossA = (b.lossA ?? 0) + pursuit;
      for (const w of winners) { w.inBattle = 0; w.crossed = false; delete w.river; w.exp = Math.min(3, w.exp + 0.3); }
      // озарение: победа ускоряет военные исследования
      const wc = this.countries.get(res.attackerWon ? b.attackerCountry : b.defenderCountry);
      const loss = res.attackerWon ? b.lossD ?? 0 : b.lossA ?? 0;
      if (wc?.research && TECH_BY_ID.get(wc.research)?.branch === 'military') wc.science += Math.min(40, loss / 200);
      for (const l of losers) {
        l.inBattle = 0; l.crossed = false; delete l.river;
        if (rout && !difficulty.invulnerable(this, l.owner)) { this.destroyArmy(l); continue; } // разгром: бежать некому
        rulers.onArmyLost(this, l.id, false); this.retreat(l);
      }
      this.events.push({
        kind: 'battle', province: b.province,
        winner: res.attackerWon ? b.attackerCountry : b.defenderCountry,
        loser: res.attackerWon ? b.defenderCountry : b.attackerCountry,
        winnerLoss: Math.round(res.attackerWon ? b.lossA! : b.lossD!), loserLoss: Math.round(res.attackerWon ? b.lossD! : b.lossA!),
        pursuit: Math.round(pursuit), rout,
      });
      conference.onBattle(this, res.attackerWon ? b.attackerCountry : b.defenderCountry, res.attackerWon ? b.defenderCountry : b.attackerCountry, res.attackerWon ? b.lossD ?? 0 : b.lossA ?? 0);
      exhaustion.onBattle(this, res.attackerWon ? b.attackerCountry : b.defenderCountry, res.attackerWon ? b.defenderCountry : b.attackerCountry,
        res.attackerWon ? b.lossA ?? 0 : b.lossD ?? 0, res.attackerWon ? b.lossD ?? 0 : b.lossA ?? 0);
      this.battles.delete(b.id);
      this.recomputeIncome();
    }
  }

  /**
   * Преследование: победитель с моралью добивает отступающих (конница — сильнее). Сам почти без морали — даёт уйти.
   * Подавляющий перевес свежих победителей — разгром (проигравшие уничтожаются).
   * @param loserBattleLoss сколько проигравшие потеряли в самом бою — чтобы сравнить силы на начало боя
   */
  private pursue(winners: Army[], losers: Army[], loserBattleLoss: number): { pursuit: number; rout: boolean } {
    const wMen = winners.reduce((s, a) => s + totalMen(a), 0);
    const lMen = losers.reduce((s, a) => s + totalMen(a), 0);
    if (wMen <= 0 || lMen <= 0) return { pursuit: 0, rout: false };
    const wMor = winners.reduce((s, a) => s + a.morale * totalMen(a), 0) / wMen;
    if (wMor < PURSUIT.minMorale) return { pursuit: 0, rout: false };
    const cav = winners.reduce((s, a) => { for (const c of MOUNTED) s += a.men[c]; return s; }, 0) / wMen;
    // мало преследователей — мало и урона
    const frac = Math.min(PURSUIT.maxFrac, PURSUIT.base + PURSUIT.perMorale * (wMor - PURSUIT.minMorale) + PURSUIT.cav * cav) * Math.min(1, wMen / lMen);
    let pursuit = 0;
    for (const l of losers) for (const k of UNIT_CLASSES) { const d = l.men[k] * frac; l.men[k] -= d; pursuit += d; }
    // разгром — если на проигравших навалились многократно большими силами (по сути окружение)
    const loserStart = lMen + loserBattleLoss;
    return { pursuit, rout: wMor >= PURSUIT.routMorale && wMen >= loserStart * PURSUIT.routRatio };
  }

  /** Армия уничтожена (разгром, окружение, слишком мала) */
  destroyArmy(a: Army) {
    this.armies.delete(a.id);
    this.onArmyLost(a.id, true);
    this.events.push({ kind: 'armyDestroyed', owner: a.owner, province: a.province });
  }

  private retreat(a: Army) {
    if (totalMen(a) < 200) { this.destroyArmy(a); return; }
    const opts = this.prov(a.province).neighbors.filter((n) => n <= this.map.landCount && this.canEnter(a.owner, n)
      && !this.armiesAt(n).some((o) => this.atWar(o.owner, a.owner)));
    const score = (n: number) => (this.controller(n) === a.owner ? 0 : this.controller(n) === null ? 1 : 2);
    opts.sort((x, y) => score(x) - score(y));
    if (!opts.length) { this.destroyArmy(a); return; } // окружена — отступать некуда
    a.province = opts[0]; a.path = []; a.progress = 0; a.morale = Math.max(a.morale, 0.05);
  }

  /** Нужно ли стране осаждать / осваивать провинцию: враг её контролирует, она наша, но занята, или она ничейная */
  siegeNeeded(country: string, pid: number): boolean {
    const ctrl = this.controller(pid), own = this.owners.get(pid) ?? null;
    // мятежники ничейную землю не осваивают (sim/unrest.ts)
    return ctrl !== country && (ctrl === null ? country !== REBELS : this.atWar(country, ctrl) || own === country);
  }

  private runSieges() {
    // кто осаждает какую провинцию: первая свободная армия, которой это нужно
    const besiegers = new Map<number, string>();
    for (const a of this.armies.values()) {
      if (a.inBattle || a.path.length || besiegers.has(a.province)) continue;
      const pid = a.province;
      if (!this.siegeNeeded(a.owner, pid)) continue;
      if (this.armiesAt(pid).some((o) => this.atWar(o.owner, a.owner))) continue;
      // кто начал осаду первым, тот её и продолжает: пришедший союзник не забирает чужой прогресс
      const cur = this.sieges.get(pid);
      if (cur && cur.country !== a.owner && this.armiesAt(pid).some((x) => x.owner === cur.country && !x.inBattle && !x.path.length)) continue;
      besiegers.set(pid, a.owner);
    }
    // осада не сбрасывается, пока армия осаждающего стоит в провинции (например, отбивается от вылазки) —
    // но только пока она ему ещё нужна: мир, чужое освоение или захват союзником снимают её (обкатка 2026-12-08)
    for (const [pid, sg] of [...this.sieges]) {
      if (besiegers.has(pid)) continue;
      // держит осаду армия, которая стоит или бьётся в провинции; идущие мимо — нет (обкатка, раунд 20: через
      // провинцию шли новобранцы Византии, и замершая осада 0,9 держалась годами)
      if (!this.armiesAt(pid).some((x) => x.owner === sg.country && (x.inBattle || !x.path.length)) || !this.siegeNeeded(sg.country, pid)) this.sieges.delete(pid);
    }
    for (const [pid, country] of besiegers) {
      const ctrl = this.controller(pid), own = this.owners.get(pid) ?? null;
      let s = this.sieges.get(pid);
      if (!s || s.country !== country) { s = { province: pid, country, progress: 0 }; this.sieges.set(pid, s); }
      const p = this.prov(pid);
      // ничейная земля: армия закладывает только дальнюю колонию; соседние земли осваиваются без войск (sim/colonies.ts)
      if (ctrl === null) {
        s.note = colonies.colonizeBlock(this, country, pid) ?? undefined;
        if (s.note) continue; // стоим и ждём денег / недоступно
      }
      // песочница: землю людей не взять — осада не идёт
      if (ctrl !== null && (difficulty.invulnerable(this, own) || difficulty.invulnerable(this, ctrl))) { s.progress = 0; continue; }
      const base = ctrl === null ? colonies.colonizeTicks()
        : SIEGE.baseTicks * (own && this.capitals.get(own) === pid ? SIEGE.capitalMul : 1) * (this.isCity(pid) ? cities.levelDef(this, pid).siege : SIEGE.ruralMul);
      // отряды осадных веток (катапульты, пушки…) ускоряют осаду
      const ranged = this.armiesAt(pid).filter((x) => x.owner === country).reduce((t, x) => { for (const c of SIEGE_CLASSES) t += x.men[c] / PER_UNIT[c]; return t; }, 0);
      let walls = 1;
      for (const bid of this.buildings.get(pid) ?? []) walls *= BUILDING_BY_ID.get(bid)?.siege ?? 1;
      const bombing = this.bombed.size ? 1 + AIR.bombSiege * (this.bombed.get(pid) ?? 0) : 1; // авиация бомбит город
      s.progress += ((1 + SIEGE.rangedSpeedup * ranged) * (1 + this.mods(country).siegeSpeed) * bombing) / (base * SIEGE.terrainMul[p.terrain] * walls);
      if (s.progress < 1) continue;
      this.sieges.delete(pid);
      if (ctrl === null) colonies.finishColonize(this, country, pid);
      else if (own && own !== country && !this.atWar(country, own)) {
        // чужая (не воюющая с хозяином) страна выбила мятежников (плейтест 5) или общего врага (ночная проверка
        // 2026-12-09: союзник отбивал у врага нашу провинцию и держал её у себя навсегда — мира между ними не бывает)
        // — провинция и округа, которую держал тот же захватчик, возвращаются хозяину
        this.setController(pid, own);
        const region = this.isCity(pid) ? this.takeRegion(pid, own, own) : 0;
        this.events.push({ kind: 'occupied', province: pid, by: own, from: own, region, liberator: country });
      } else {
        this.setController(pid, country);
        // мятежники берут только саму провинцию, без округи (sim/unrest.ts)
        const region = this.isCity(pid) && own && country !== REBELS ? this.takeRegion(pid, own, country) : 0;
        this.events.push({ kind: 'occupied', province: pid, by: country, from: own, region });
        if (own && own !== country) exhaustion.onCapture(this, country);
        if (own && own !== country) this.checkElimination(own, country);
      }
      this.recomputeIncome();
    }
  }

  /**
   * Взят (или освобождён) город — его округа переходит под тот же контроль,
   * кроме провинций, где стоят армии прежнего хозяина.
   */
  private takeRegion(city: number, owner: string, by: string): number {
    let n = 0;
    const prevCtrl = (p: number) => this.controller(p);
    for (const p of this.regionOf(city)) {
      if (this.owners.get(p) !== owner) continue;
      const ctl = prevCtrl(p);
      if (by === owner) {
        // освобождение: возвращаем то, что держал тот же захватчик и где нет его армий
        if (ctl === owner || this.armiesAt(p).some((a) => a.owner === ctl)) continue;
      } else {
        if (ctl !== owner || this.armiesAt(p).some((a) => a.owner === owner)) continue;
      }
      this.setController(p, by);
      this.sieges.delete(p);
      n++;
    }
    return n;
  }

  /** Расформировать армию: часть людей возвращается в людские ресурсы */
  disband(country: string, armyId: number): boolean {
    const a = this.armies.get(armyId);
    if (!a || a.owner !== country || a.inBattle) return false;
    const c = this.countries.get(country);
    if (c) c.manpower += totalMen(a) * ECONOMY.disbandReturn;
    this.armies.delete(armyId);
    this.recomputeIncome();
    return true;
  }

  // ---------------- сохранение ----------------
  toSave(): SimSaveData {
    return {
      tick: this.tick, speed: this.speed, era: this.era, rng: this.rng.s, calUnits: this.calUnits,
      owners: [...this.owners], controllers: [...this.controllers], capitals: [...this.capitals],
      countries: [...this.countries.values()], armies: [...this.armies.values()], battles: [...this.battles.values()],
      sieges: [...this.sieges.values()], wars: this.wars, training: this.training, cities: [...this.cities],
      pendingPeace: [...this.pendingPeace], ids: { army: this.nextArmyId, battle: this.nextBattleId, training: this.nextTrainingId },
      armyCounter: [...this.armyCounter],
      buildings: [...this.buildings], construction: [...this.construction.values()],
      relBase: [...this.relBase], treaties: this.treaties, pendingProposals: [...this.pendingProposals],
      coalitions: [...this.coalitions].map(([k, v]) => [k, [...v]] as [string, string[]]), giftUntil: [...this.giftUntil],
      fleets: [...this.fleets.values()], fleetCounter: [...this.fleetCounter], shipTraining: this.shipTraining,
      navalIds: { fleet: this.nextFleetId, ship: this.nextShipTrainingId }, blockaded: [...this.blockaded], navalLosses: [...this.navalLosses],
      airWings: [...this.airWings.values()], airTraining: this.airTraining, airIds: { wing: this.nextAirId, training: this.nextAirTrainingId },
      airCounter: [...this.airCounter], airCover: [...this.airCover], bombed: [...this.bombed], fallout: [...this.fallout],
      elections: this.elections, greatsUsed: [...this.greatsUsed],
      cityLevel: [...this.cityLevel], cityGrowth: [...this.cityGrowth], founding: [...this.founding.values()], sacked: [...this.sacked],
      colonies: [...this.colonies],
      colonyYears: [...this.colonyYears], settleQueue: [...this.settleQueue].map(([k, v]) => [k, [...v]] as [string, number[]]), settleProgress: [...this.settleProgress],
      buildQueue: [...this.buildQueue].map(([p, e]) => [p, { country: e.country, items: [...e.items] }] as [number, { country: string; items: string[] }]),
      payments: this.payments.map((p) => ({ ...p })), leases: this.leases.map((l) => ({ ...l })),
      pendingDeals: [...this.pendingDeals.values()], nextDealId: this.nextDealId,
      conference: this.conference ? JSON.parse(JSON.stringify(this.conference)) : null, warScore: [...this.warScore], fog: this.fog, difficulty: this.difficulty, sandbox: this.sandbox,
      govFocus: [...this.govFocus], cityFocus: [...this.cityFocus].map(([p, f]) => [p, { ...f }] as [number, { country: string; focus: CityFocus }]),
      corps: [...this.corps.values()], nextCorpsId: this.nextCorpsId, corpsCounter: [...this.corpsCounter],
      truces: [...this.truces],
      assim: [...this.assim].map(([p, e]) => [p, { ...e }] as [number, { country: string; value: number; from: string | null }]), rebelHeld: [...this.rebelHeld],
      templates: [...this.templates.values()].map((t) => ({ ...t, units: { ...t.units } })), nextTemplateId: this.nextTemplateId, nextDivId: this.nextDivId,
    };
  }

  static fromSave(map: MapData, scenario: Scenario, save: SaveGame): Simulation {
    const sim = new Simulation(map, scenario);
    const d = save.sim as SimSaveData;
    sim.tick = d.tick; sim.speed = d.speed; sim.era = d.era; sim.rng = new Rng(d.rng); sim.paused = true;
    // старые сохранения без календаря: считаем по скорости эпохи сценария (отставание потом догонится ускорением)
    sim.calUnits = d.calUnits ?? d.tick * CAL_PER_GAME_YEAR * (CAL_RATE[d.era] ?? 1);
    sim.owners = new Map(d.owners); sim.controllers = new Map(d.controllers); sim.capitals = new Map(d.capitals);
    sim.countries = new Map(d.countries.map((c) => [c.id, c]));
    sim.armies = new Map(d.armies.map((a) => [a.id, a]));
    sim.battles = new Map(d.battles.map((b) => [b.id, b]));
    sim.sieges = new Map(d.sieges.map((x) => [x.province, x]));
    sim.wars = d.wars; sim.training = d.training; sim.cities = new Set(d.cities);
    sim.pendingPeace = new Map(d.pendingPeace);
    sim.nextArmyId = d.ids.army; sim.nextBattleId = d.ids.battle; sim.nextTrainingId = d.ids.training;
    sim.armyCounter = new Map(d.armyCounter);
    sim.buildings = new Map(d.buildings ?? []);
    sim.construction = new Map((d.construction ?? []).map((k) => [k.province, k]));
    if (d.relBase) sim.relBase = new Map(d.relBase);
    sim.treaties = d.treaties ?? [];
    sim.pendingProposals = new Set(d.pendingProposals ?? []);
    sim.coalitions = new Map((d.coalitions ?? []).map(([k, v]) => [k, new Set(v)]));
    sim.giftUntil = new Map(d.giftUntil ?? []);
    sim.fleets = new Map((d.fleets ?? []).map((f) => [f.id, f]));
    // флот до типов кораблей (фаза 4, 2026-12-07): число эскадр → линейные; если на борту армии — им хватает транспортов
    for (const f of sim.fleets.values()) {
      const old = f as unknown as { ships: number | Record<ShipClass, number>; gen: number | Record<ShipClass, number> };
      if (typeof old.ships === 'number') {
        const n = old.ships, g = typeof old.gen === 'number' ? old.gen : 1;
        f.ships = perShip((c) => (c === 'line' ? n : 0)); f.gen = perShip(() => g);
        const men = f.cargo.reduce((s, a) => s + sumMen(a.men), 0);
        if (men > 0) f.ships.transport = Math.ceil(men / shipStats(g, 'transport').capacity);
      } else { f.ships = perShip((c) => (old.ships as Record<ShipClass, number>)[c] ?? 0); f.gen = perShip((c) => (old.gen as Record<ShipClass, number>)[c] ?? 1); }
      for (const a of f.cargo) { a.men = fillClasses(a.men, 0); a.gen = fillClasses(a.gen, 1); }
    }
    sim.fleetCounter = new Map(d.fleetCounter ?? []);
    sim.shipTraining = d.shipTraining ?? [];
    for (const t of sim.shipTraining) t.cls ??= 'line'; // верфи до типов кораблей строили линейные
    sim.nextFleetId = d.navalIds?.fleet ?? 1; sim.nextShipTrainingId = d.navalIds?.ship ?? 1;
    sim.blockaded = new Set(d.blockaded ?? []);
    // авиация (фаза 5): старые сохранения — без неё
    sim.airWings = new Map((d.airWings ?? []).map((w) => [w.id, w]));
    sim.airTraining = d.airTraining ?? [];
    sim.nextAirId = d.airIds?.wing ?? 1;
    sim.nextAirTrainingId = d.airIds?.training ?? 1;
    sim.airCounter = new Map(d.airCounter ?? []);
    sim.airCover = new Map(d.airCover ?? []);
    sim.bombed = new Map(d.bombed ?? []);
    sim.fallout = new Map(d.fallout ?? []);
    sim.navalLosses = new Map(d.navalLosses ?? []);
    sim.elections = d.elections ?? [];
    sim.greatsUsed = new Set(d.greatsUsed ?? []);
    sim.cityLevel = new Map(d.cityLevel ?? []);
    cities.initLevels(sim); // миграция: городам без уровня — уровень по населению
    sim.cityGrowth = new Map(d.cityGrowth ?? []);
    sim.founding = new Map((d.founding ?? []).map((f) => [f.province, f]));
    sim.sacked = new Map(d.sacked ?? []);
    sim.colonies = new Set(d.colonies ?? []);
    // старые сохранения: колонии считаем только что основанными
    sim.colonyYears = new Map(d.colonyYears ?? [...sim.colonies].map((p) => [p, 0] as [number, number]));
    sim.settleQueue = new Map(d.settleQueue ?? []);
    sim.settleProgress = new Map(d.settleProgress ?? []);
    sim.buildQueue = new Map(d.buildQueue ?? []);
    sim.govFocus = new Map(d.govFocus ?? []);
    sim.payments = d.payments ?? []; sim.leases = d.leases ?? [];
    sim.fog = d.fog ?? false;
    sim.difficulty = difficulty.isDifficulty(d.difficulty) ? d.difficulty : 'normal';
    sim.sandbox = d.sandbox ?? false;
    sim.conference = d.conference ?? null; sim.warScore = new Map(d.warScore ?? []);
    sim.pendingDeals = new Map((d.pendingDeals ?? []).map((x) => [x.id!, x])); sim.nextDealId = d.nextDealId ?? 1;
    sim.cityFocus = new Map(d.cityFocus ?? []);
    sim.corps = new Map((d.corps ?? []).map((k) => [k.id, k]));
    sim.nextCorpsId = d.nextCorpsId ?? 1;
    sim.corpsCounter = new Map(d.corpsCounter ?? []);
    sim.truces = new Map(d.truces ?? []);
    sim.assim = new Map(d.assim ?? []); sim.rebelHeld = new Map(d.rebelHeld ?? []);
    sim.templates = new Map((d.templates ?? []).map((t) => [t.id, t]));
    sim.nextTemplateId = d.nextTemplateId ?? 1; sim.nextDivId = d.nextDivId ?? 1;
    // сохранения до этапа 3: дописываем новые поля
    for (const c of sim.countries.values()) {
      c.era ??= scenario.era; c.techs ??= []; c.research ??= null; c.resources ??= {}; c.threat ??= 0; c.traded ??= [];
      c.gens = { ...gensFromTechs(c.techs), ...c.gens }; // новые ветки (фаза 3) — по изученным технологиям
      c.airGen ??= airGenFromTechs(c.techs); // авиация (фаза 5)
      rulers.initCountry(c);
      exhaustion.initCountry(c); // сохранения до военной усталости (2026-11-20)
    }
    for (const a of sim.armies.values()) {
      // фундамент юнитов (2026-12-07): у армии есть все ветки — новые дописываются нулями
      a.men = fillClasses(a.men, 0); a.gen = fillClasses(a.gen, 1);
      if (a.lead && !sim.countries.get(a.owner)?.ruler) a.lead = 0; // вождь из старого сохранения больше не командует
    }
    for (const t of sim.training) { t.gen ??= 1; t.exp ??= 0; }
    for (const t of sim.templates.values()) t.units = fillClasses(t.units, 0);
    for (const k of sim.corps.values()) k.template = fillClasses(k.template, 0);
    // до 2026-12-09 союзник, отбивший у общего врага чужую провинцию, держал её у себя навсегда — возвращаем хозяевам
    for (const [p, ctl] of [...sim.controllers]) {
      const o = sim.owners.get(p);
      if (o && ctl !== REBELS && o !== REBELS && !sim.atWar(ctl, o)) sim.controllers.delete(p);
    }
    sim.updateWorldEra();
    sim.regionsDirty = true;
    // доход пересчитываем (миграции, кэши), но затем возвращаем сохранённый: во время боя содержание
    // обновляется только после боя, и «свежий» пересчёт сделал бы продолжение не таким, как без загрузки
    const saved = new Map(d.countries.filter((c) => c.income).map((c) => [c.id, { income: { ...c.income }, upkeep: c.upkeep }]));
    sim.recomputeIncome();
    for (const [id, s] of saved) { const c = sim.countries.get(id); if (c) { c.income = s.income; c.upkeep = s.upkeep; } }
    return sim;
  }

  // ---------------- наука ----------------
  /** Технологии, доступные стране для исследования */
  availableTechs(country: string): string[] {
    const c = this.countries.get(country);
    if (!c) return [];
    return TECHS.filter((t) => t.era <= c.era && !c.techs.includes(t.id) && (t.req ?? []).every((r) => c.techs.includes(r))).map((t) => t.id);
  }

  setResearch(country: string, tech: string | null) {
    const c = this.countries.get(country);
    if (!c) return;
    if (tech === null) { c.research = null; return; }
    if (this.availableTechs(country).includes(tech)) c.research = tech;
  }

  /**
   * Очередь исследований (просьба владельца 2026-12-12): технологии по порядку; изученные и чужих эпох пропускаются,
   * технология ждёт в очереди, пока не изучены её предпосылки (они обычно стоят в очереди раньше).
   */
  setResearchQueue(country: string, queue: string[]) {
    const c = this.countries.get(country);
    if (!c) return;
    const seen = new Set<string>();
    c.researchQueue = queue.filter((id) => TECH_BY_ID.has(id) && !c.techs.includes(id) && !seen.has(id) && !!seen.add(id)).slice(0, 30);
    if (!c.research) this.pullQueue(c);
  }
  /** Взять из очереди первую доступную технологию */
  private pullQueue(c: CountryState) {
    const q = c.researchQueue;
    if (!q?.length) return;
    c.researchQueue = q.filter((id) => !c.techs.includes(id) && id !== c.research);
    const avail = new Set(this.availableTechs(c.id));
    const next = c.researchQueue.find((id) => avail.has(id));
    if (!next) return;
    c.research = next;
    c.researchQueue = c.researchQueue.filter((id) => id !== next);
  }

  private runResearch() {
    for (const c of this.countries.values()) {
      if (c.alive && !c.research && c.researchQueue?.length && this.tick % 4 === 0) this.pullQueue(c);
      if (!c.alive || !c.research) continue;
      const t = TECH_BY_ID.get(c.research)!;
      const cost = techCost(t, c.provinces);
      if (c.science < cost) continue;
      c.science -= cost;
      c.techs.push(t.id);
      c.research = null;
      this.applyTechEffects(c, t.id);
      this.pullQueue(c);
      if (t.feature) rulers.updateGov(this, c);
      this.events.push({ kind: 'techDone', country: c.id, tech: t.id });
      // новая эпоха
      const need = ERA_REQUIRED[c.era];
      if (need && c.era < MAX_ERA && c.techs.filter((id) => TECH_BY_ID.get(id)?.era === c.era).length >= need) {
        c.era++;
        this.events.push({ kind: 'eraUp', country: c.id, era: c.era });
        this.updateWorldEra();
      }
      this.recomputeIncome();
    }
  }

  // ---------------- постройки ----------------
  slots(pid: number): number {
    const own = this.owners.get(pid);
    if (!own || !this.isCity(pid)) return 0;
    const m = this.mods(own); // кэш; та же формула, что citySlots() в интерфейсе
    return citySlots(cities.levelOf(this, pid), this.capitals.get(own) === pid, m.capitalSlots, m.citySlots);
  }

  /** Почему нельзя построить (null — можно) */
  buildBlock(country: string, pid: number, id: string): string | null {
    const b = BUILDING_BY_ID.get(id);
    if (!b) return 'нет такой постройки';
    if (this.owners.get(pid) !== country || this.controllers.has(pid)) return 'это не наш город';
    if (!this.isCity(pid)) return 'строить можно только в городах';
    const tech = TECHS.find((t) => t.building === id); // аэродром открывают две технологии — хватит любой
    if (tech && !TECHS.some((t) => t.building === id && this.hasTech(country, t.id))) return `нужна технология «${tech.name}»`;
    if (b.coastal && !this.prov(pid).coastal) return 'только в прибрежном городе';
    const have = this.buildings.get(pid) ?? [];
    if (have.includes(id) || have.some((h) => upgradeChain(h).includes(id))) return 'уже построено';
    if (this.construction.has(pid)) return 'в городе уже идёт стройка';
    if (b.upgradeOf) { if (!have.includes(b.upgradeOf)) return `сначала нужна постройка «${BUILDING_BY_ID.get(b.upgradeOf)?.name}»`; }
    else if (have.length >= this.slots(pid)) return 'нет свободных мест';
    const c = this.countries.get(country)!;
    if (c.gold < b.cost.gold) return 'не хватает золота';
    if (c.production < b.cost.production) return 'не хватает производства';
    return null;
  }

  build(country: string, pid: number, id: string): boolean {
    const block = this.buildBlock(country, pid, id);
    if (block) { this.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
    const b = BUILDING_BY_ID.get(id)!;
    const c = this.countries.get(country)!;
    c.gold -= b.cost.gold; c.production -= b.cost.production;
    this.construction.set(pid, { province: pid, building: id, left: b.ticks, total: b.ticks });
    return true;
  }

  private runConstruction() {
    let dirty = false;
    for (const [pid, k] of [...this.construction]) {
      const own = this.owners.get(pid);
      if (!own || this.controllers.has(pid)) continue; // стройка стоит, пока город занят
      if (this.sandbox && difficulty.invulnerable(this, own)) k.left = 1; // песочница: стройка мгновенно
      if (--k.left > 0) continue;
      this.construction.delete(pid);
      const list = this.buildings.get(pid) ?? [];
      const base = BUILDING_BY_ID.get(k.building)?.upgradeOf;
      const at = base ? list.indexOf(base) : -1;
      // город уменьшился, пока шла стройка (обкатка: постройки вставали сверх мест) — новое здание не встаёт
      if (at < 0 && list.length >= this.slots(pid)) {
        this.events.push({ kind: 'cannotRecruit', owner: own, reason: `${this.prov(pid).name}: стройка остановлена — в городе не осталось мест` });
        continue;
      }
      if (at >= 0) list[at] = k.building; else list.push(k.building);
      this.buildings.set(pid, list);
      this.events.push({ kind: 'built', country: own, province: pid, building: k.building });
      dirty = true;
    }
    if (dirty) this.recomputeIncome();
  }

  // ---------------- перевооружение ----------------
  /** Стоимость перевооружения армии до текущего поколения страны (null — нечего улучшать) */
  upgradeCost(country: string, armyId: number): { gold: number; production: number } | null {
    const a = this.armies.get(armyId);
    const c = this.countries.get(country);
    if (!a || !c || a.owner !== country) return null;
    return calcUpgradeCost(a, upgradeTargets(c.gens, c.resources));
  }

  upgradeBlock(country: string, armyId: number): string | null {
    const a = this.armies.get(armyId);
    if (!a || a.owner !== country) return 'нет армии';
    if (a.inBattle) return 'армия в бою';
    if (this.controller(a.province) !== country || this.owners.get(a.province) !== country) return 'перевооружаться можно только на своей земле';
    const cost = this.upgradeCost(country, armyId);
    if (!cost) return 'армия уже нового поколения';
    const c = this.countries.get(country)!;
    if (c.gold < cost.gold) return 'не хватает золота';
    if (c.production < cost.production) return 'не хватает производства';
    return null;
  }

  /** Перевооружить: новое поколение, но ветераны теряют часть опыта (GDD: «дилемма ветеранов») */
  upgrade(country: string, armyId: number): boolean {
    const block = this.upgradeBlock(country, armyId);
    if (block) { this.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return false; }
    const a = this.armies.get(armyId)!;
    const cost = this.upgradeCost(country, armyId)!;
    const c = this.countries.get(country)!;
    c.gold -= cost.gold; c.production -= cost.production;
    for (const k of UNIT_CLASSES) {
      if (a.men[k] <= 0) continue;
      // ветка ушла в другую (лучники → пехота): люди переходят туда новым поколением
      const m = BRANCHES[k].mergeInto;
      if (m && branchRetired(k, c.gens)) {
        const to = m.cls, g = Math.max(1, this.recruitGen(country, to)), men = a.men[k];
        a.gen[to] = a.men[to] + men > 0 ? Math.max(a.gen[to], g) : g;
        a.men[to] += men; a.men[k] = 0;
        continue;
      }
      a.gen[k] = Math.max(a.gen[k], this.recruitGen(country, k));
    }
    a.exp *= 0.6;
    this.events.push({ kind: 'upgraded', country, army: armyId });
    this.recomputeIncome();
    return true;
  }

  private recoverMorale() {
    const k = 4 / this.ticksPerYear;
    for (const a of this.armies.values()) {
      if (a.inBattle) continue;
      const c = this.countries.get(a.owner);
      const home = this.controller(a.province) === a.owner;
      const target = c && c.gold < 0 ? 0.5 : 1;
      if (a.morale < target) a.morale = Math.min(target, a.morale + k * (home ? 1.5 : 0.6) * (1 + this.mods(a.owner).morale));
    }
  }

  // ---------------- прогноз ----------------
  forecastAttack(country: string, armyId: number, target: number): Forecast | null {
    const a = this.armies.get(armyId);
    if (!a || a.owner !== country) return null;
    const foes = this.armiesAt(target).filter((o) => this.atWar(o.owner, country));
    const p = this.prov(target);
    if (!foes.length) return { winChance: 1, ourMen: totalMen(a), theirMen: 0, factors: [], target, enemyCountry: this.controller(target) };
    const viaStrait = !this.prov(a.province).neighbors.includes(target) && !!this.prov(a.province).straits?.includes(target);
    // в прогнозе — как будто армия уже перешла границу: пролив и река дают штраф
    const probe = { ...a, men: { ...a.men }, gen: { ...a.gen }, crossed: viaStrait, river: this.riverBetween(a.province, target) };
    const bA = this.sideBonus(country, target, false), bD = this.sideBonus(foes[0].owner, target, true);
    const era = this.battleEra(country, foes[0].owner);
    const res = forecast([probe], foes, era, p.terrain, new Rng(this.tick * 7919 + armyId), 60, bA, bD);
    return {
      winChance: res.winChance, ourMen: totalMen(a), theirMen: foes.reduce((s, f) => s + totalMen(f), 0),
      factors: factors([probe], foes, era, p.terrain, bA, bD), target, enemyCountry: foes[0].owner,
    };
  }

  /** Эпоха боя (для ширины фронта): более развитая из сторон */
  battleEra(a: string, b: string): number {
    return Math.max(this.countries.get(a)?.era ?? 1, this.countries.get(b)?.era ?? 1);
  }

  /** Мнение всех стран о каждом игроке (для окна дипломатии) — пересчёт раз в 12 тиков */
  private opinionCache: { tick: number; data: Record<string, Record<string, number>> } | null = null;
  invalidateOpinions() { this.opinionCache = null; }
  private playerOpinions(): Record<string, Record<string, number>> {
    if (this.opinionCache && this.tick - this.opinionCache.tick < 12 && this.tick >= this.opinionCache.tick) return this.opinionCache.data;
    const data: Record<string, Record<string, number>> = {};
    for (const p of this.players) {
      const row: Record<string, number> = {};
      for (const c of this.countries.keys()) if (c !== p && this.countries.get(c)!.alive) row[c] = diplo.opinion(this, c, p);
      data[p] = row;
    }
    this.opinionCache = { tick: this.tick, data };
    return data;
  }

  /** Сколько тиков армии осталось идти до конца пути (для интерфейса: «Марш → X, ≈ 2 мес.») */
  etaTicks(a: Army): number {
    if (!a.path.length) return 0;
    let t = (1 - a.progress) * a.stepTicks;
    for (let i = 1; i < a.path.length; i++) t += this.moveTicks(a, a.path[i - 1], a.path[i]);
    return Math.round(t);
  }

  snapshot(): Snapshot {
    let year = this.rawYear;
    if (this.startYear < 0 && year >= 0) year += 1; // нулевого года нет
    // сезоны идут по игровому году: календарь в ранних эпохах слишком быстрый (10+ лет за игровой год)
    const season = Math.floor(((this.tick % GAME_YEAR) / GAME_YEAR) * 4);
    const countries: Record<string, CountryState> = {};
    for (const [id, c] of this.countries) countries[id] = {
      ...c, income: { ...c.income }, techs: [...c.techs], resources: { ...c.resources }, gens: { ...c.gens }, traded: [...c.traded],
      ruler: c.ruler ? { ...c.ruler, traits: [...c.ruler.traits] } : null, heir: c.heir ? { ...c.heir, traits: [...c.heir.traits] } : null, legacy: { ...c.legacy },
    };
    return {
      tick: this.tick, year, season, speed: this.speed, paused: this.paused, countries, worldEra: this.worldEra, calRate: this.calRate,
      armies: [...this.armies.values()].map((a) => ({ ...a, men: { ...a.men }, gen: { ...a.gen }, path: [...a.path], eta: a.path.length ? this.etaTicks(a) : undefined })),
      battles: [...this.battles.values()].map((b) => ({ ...b })),
      sieges: [...this.sieges.values()].map((s) => ({ ...s })),
      wars: this.wars.map((w) => ({ ...w })),
      training: this.training.map((t) => ({ ...t })),
      cities: [...this.cities],
      capitals: Object.fromEntries(this.capitals),
      buildings: Object.fromEntries(this.buildings),
      construction: [...this.construction.values()].map((k) => ({ ...k })),
      treaties: this.treaties.map((t) => ({ ...t })),
      opinions: this.playerOpinions(),
      coalitions: Object.fromEntries([...this.coalitions].map(([k, v]) => [k, [...v]])),
      proposals: [...this.pendingProposals].map((k) => { const [from, to, proposal] = k.split('>'); return { from, to, proposal: proposal as ProposalKind }; }),
      fleets: [...this.fleets.values()].map((f) => ({ ...f, path: [...f.path], cargo: f.cargo.map((a) => ({ ...a, men: { ...a.men }, gen: { ...a.gen }, path: [] })) })),
      shipTraining: this.shipTraining.map((t) => ({ ...t })),
      blockaded: [...this.blockaded],
      airWings: [...this.airWings.values()].map((w) => ({ ...w })),
      airTraining: this.airTraining.map((t) => ({ ...t })),
      bombed: Object.fromEntries(this.bombed),
      fallout: Object.fromEntries([...this.fallout].filter(([, v]) => v[0] > this.tick).map(([p, v]) => [p, v[1]])),
      elections: this.elections.map((e) => ({ ...e, candidates: e.candidates.map((r) => ({ ...r, traits: [...r.traits] })) })),
      cityLevels: Object.fromEntries(this.cityLevel),
      regionSize: this.regionSizes(),
      cityGrowth: Object.fromEntries(this.cityGrowth),
      founding: [...this.founding.values()].map((f) => ({ ...f })),
      sacked: Object.fromEntries(this.sacked),
      colonies: [...this.colonies],
      colonyYears: Object.fromEntries(this.colonyYears),
      settleQueue: Object.fromEntries([...this.settleQueue].map(([k, v]) => [k, [...v]])),
      settleProgress: Object.fromEntries([...this.settleProgress].map(([p, t]) => [p, t / COLONIZE.ticks])),
      settleNote: Object.fromEntries(this.settleNote),
      // очередь и уклон прежнего хозяина до чистки (раз в 4 тика) новому хозяину не показываем
      buildQueue: Object.fromEntries([...this.buildQueue].filter(([p, e]) => this.owners.get(p) === e.country).map(([p, e]) => [p, [...e.items]])),
      govFocus: Object.fromEntries(this.govFocus),
      cityFocus: Object.fromEntries([...this.cityFocus].filter(([p, f]) => this.owners.get(p) === f.country).map(([p, f]) => [p, f.focus])),
      deals: [...this.pendingDeals.values()].map((x) => JSON.parse(JSON.stringify(x)) as Deal),
      payments: this.payments.map((p) => ({ ...p })), leases: this.leases.map((l) => ({ ...l })),
      conference: this.conference ? JSON.parse(JSON.stringify(this.conference)) as Conference : null,
      fog: this.fog,
      difficulty: this.difficulty, sandbox: this.sandbox,
      corps: [...this.corps.values()].map((k) => ({ ...k, armies: [...k.armies], template: { ...k.template }, order: cloneOrder(k.order), line: k.line ? [...k.line] : undefined, arrows: k.arrows?.map((a) => [...a]) })),
      truces: [...this.truces].filter(([, u]) => u > this.tick).map(([k, until]) => { const [a, b] = k.split('|'); return { a, b, until }; }),
      assim: Object.fromEntries([...this.assim].map(([p, e]) => [p, e.value])),
      templates: [...this.templates.values()].map((t) => ({ ...t, units: { ...t.units } })),
    };
  }
}

/** Копия приказа корпуса для снимка (в приказе обороны — массив провинций) */
function cloneOrder(o: Corps['order']): Corps['order'] {
  return o.kind === 'defend' ? { ...o, area: [...o.area] } : o.kind === 'front' && o.ends ? { ...o, ends: [o.ends[0], o.ends[1]] } : { ...o };
}
