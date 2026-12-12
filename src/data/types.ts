import type { Archetype, GovForm, HeirFocus } from './rulers';
import type { ShipClass } from './ships';
import type { AirMission } from './air';
// Общие типы данных игры. Используются и в основном потоке, и в симуляции (Web Worker).

export type Terrain =
  | 'plains' | 'forest' | 'hills' | 'mountains' | 'desert'
  | 'tundra' | 'jungle' | 'steppe' | 'sea';

export type Resource =
  | 'iron' | 'horses' | 'wood' | 'copper' | 'coal' | 'oil' | 'rubber' | 'saltpeter';

/** Ветки сухопутных войск (data/units.ts → BRANCHES; флот — отдельно). Порядок важен для детерминизма сумм. */
export type UnitClass = 'inf' | 'cav' | 'ranged' | 'pike' | 'archer' | 'mountain' | 'para';
export const UNIT_CLASSES: UnitClass[] = ['inf', 'cav', 'ranged', 'pike', 'archer', 'mountain', 'para'];

/** Статические данные провинции (из public/map/map.json). */
export interface ProvinceDef {
  id: number;
  name: string;
  sea: boolean;
  terrain: Terrain;
  /** Центр в пикселях текстуры карты */
  x: number;
  y: number;
  area: number;
  lon: number;
  lat: number;
  neighbors: number[];
  /** переправы через узкие проливы (армии могут переходить) */
  straits?: number[];
  pop?: number; // тыс. человек
  coastal?: boolean;
  resource?: Resource;
  /** в провинции есть город (исторические места) */
  city?: boolean;
}

export interface MapData {
  width: number;
  height: number;
  projection: 'miller';
  latTop: number;
  latBottom: number;
  landCount: number;
  provinces: ProvinceDef[];
  /** реки (tools/mapgen/rivers.ts): pairs — пары соседних провинций через реку подряд [a,b,a,b,…]; lines — линии рек в пикселях карты */
  rivers?: { pairs: number[]; lines: number[][] };
}

export interface CountryDef {
  id: string;
  name: string;
  color: string;
  capital: number;
  /** короткое имя для подписей на карте («Византия» вместо «Византийская империя») */
  short?: string;
  /** технологии сверх стандартного набора сценария (например, «Наследственная власть» в 1100 г.) */
  techs?: string[];
  /** форма правления на старте (республика, если есть «Конституция») */
  gov?: 'republic' | 'dictatorship';
}

export interface Scenario {
  id: string;
  name: string;
  year: number;
  /** эпоха старта: все технологии прошлых эпох уже изучены */
  era: number;
  countries: CountryDef[];
  /** номер провинции → id страны */
  owners: Record<string, string>;
  /** города сценария: номер провинции → имя (поверх имён карты; провинция становится городом) */
  places?: Record<string, string>;
  /** стартовые отношения [a, b, значение]; без поля — исторические соперники античности */
  relations?: [string, string, number][];
  /** стартовые договоры: союзы, вассалы (a — сюзерен), пакты */
  treaties?: { kind: TreatyKind; a: string; b: string }[];
  /** страна, на которую смотрит камера в меню */
  focus?: string;
}

/** Изменяемое состояние страны в симуляции. */
export interface CountryState {
  id: string;
  gold: number;
  production: number;
  science: number;
  manpower: number;
  /** доход за игровой год (для интерфейса); gold — уже за вычетом содержания армий */
  income: { gold: number; production: number; science: number; manpower: number };
  upkeep: number;
  provinces: number;
  alive: boolean;
  /** эпоха страны (у каждой своя) */
  era: number;
  techs: string[];
  /** что сейчас исследуется */
  research: string | null;
  /** очередь исследований игрока (просьба 2026-12-12): после текущего — следующая доступная из очереди */
  researchQueue?: string[];
  /** число провинций с каждым стратегическим ресурсом */
  resources: Record<string, number>;
  /** текущее поколение войск по классам */
  gens: Record<UnitClass, number>;
  /** «угроза» — растёт от захватов, соседи объединяются против опасных стран */
  threat: number;
  /** ресурсы, полученные через торговлю (не свои) */
  traded: string[];
  /** поколение флота (изученное) */
  shipGen: number;
  /** поколение авиации (0 — нет; data/air.ts) */
  airGen: number;
  /** правление (src/sim/rulers.ts) */
  gov: GovForm;
  ruler: Ruler | null;
  heir: Heir | null;
  /** 0..100; ниже 20 — смута */
  legitimacy: number;
  /** наследие прошлых правителей: постоянные бонусы (доли) */
  legacy: { military: number; economy: number; science: number };
  /** республика: тик следующих выборов */
  nextElection?: number;
  /** тик последнего «Укрепить власть» (sim/rulers.ts; нет — ещё не было) */
  bolsterAt?: number;
  /** военная усталость 0..100 (sim/exhaustion.ts): до 40 без штрафов */
  exhaustion: number;
  /** ядерные боеголовки в запасе и сколько тиков до готовности следующей (sim/nuclear.ts) */
  nukes?: number;
  nukeBuild?: number;
  /** сколько игровых лет подряд усталость выше 80 — смута только при долгом перегибе */
  exhaustHigh: number;
  /** режим мобилизации: найм быстрее и дешевле, больше людей, но доход ниже и усталость растёт быстрее */
  mobilized: boolean;
}

/** Правитель (или кандидат на выборах) */
export interface Ruler {
  name: string;
  dynasty: string | null;
  archetype: Archetype;
  traits: string[];
  age: number;
  /** тик начала правления */
  since: number;
  great: boolean;
  /** армия под личным командованием (0 — нет) */
  army: number;
  /** итоги правления для наследия: провинций и технологий в начале */
  startProvinces: number;
  startTechs: number;
}

export interface Heir {
  name: string;
  age: number;
  focus: HeirFocus;
  /** 0..1 — воспитание; полное даёт архетип по направлению и хорошую черту */
  education: number;
  traits: string[];
}

/** Флот: эскадры кораблей. zone — морская зона или прибрежная провинция (порт) */
export interface Fleet {
  id: number;
  owner: string;
  zone: number;
  /** эскадр по типам (дробное после потерь) — фаза 4, data/ships.ts → SHIP_TYPES */
  ships: Record<ShipClass, number>;
  /** поколение каждого типа (дробное у смешанной эскадры) */
  gen: Record<ShipClass, number>;
  morale: number;
  exp: number;
  path: number[];
  progress: number;
  stepTicks: number;
  inBattle: boolean;
  name: string;
  /** армии на борту (на это время их нет в списке армий симуляции) */
  cargo: Army[];
  /** куда высадить армии по прибытии (провинция суши, 0 — никуда) */
  landAt: number;
}

/** Эскадрилья авиации (фаза 5, sim/air.ts): базируется на аэродроме, действует в радиусе от него */
export interface AirWing {
  id: number;
  owner: string;
  /** город с аэродромом */
  base: number;
  /** поколение (дробное после пополнений) */
  gen: number;
  /** боеспособность 0..1 (потери; на аэродроме восстанавливается) */
  str: number;
  mission: AirMission;
  /** цель бомбардировки (провинция) */
  target: number | null;
  name: string;
  /** перелёт на новую базу: тиков осталось (0 — на месте) */
  transit: number;
}
/** Эскадрилья в постройке */
export interface AirTraining { id: number; country: string; province: number; left: number; total: number; gen: number }

/** Эскадра на верфи */
export interface ShipTraining { id: number; country: string; province: number; left: number; total: number; gen: number; cls: ShipClass }

/** Выборы в республике игрока: ждут выбора кандидата */
export interface Election { country: string; candidates: Ruler[]; deadline: number }

export type TreatyKind = 'pact' | 'alliance' | 'trade' | 'vassal' | 'access';

// ---- гибкие сделки (sim/deals.ts) ----
/** Общие договоры в сделке (действуют для обеих сторон); access — право прохода войск */
export type DealTreaty = 'pact' | 'trade' | 'alliance' | 'access';
export type DealItem =
  | { kind: 'gold'; amount: number }
  | { kind: 'goldYearly'; amount: number; years: number }
  | { kind: 'province'; province: number }
  | { kind: 'resource'; resource: Resource; years: number };
/** Сделка: give — что from отдаёт to, take — что from просит у to */
export interface Deal { id?: number; from: string; to: string; give: DealItem[]; take: DealItem[]; treaties: DealTreaty[] }
/** Оценка сделки получателем: value — итог в золоте (−999 — невозможно), verdict — согласится / на грани / откажет */
export interface DealPreview { value: number; verdict: 'yes' | 'maybe' | 'no'; reasons: { text: string; value: number }[] }
/** Договор. Для vassal: a — сюзерен, b — вассал */
export interface Treaty { kind: TreatyKind; a: string; b: string; since: number }

/** Действия дипломатии игрока */
export type DiploAction = 'gift' | 'pact' | 'alliance' | 'trade' | 'vassalize' | 'cancelPact' | 'cancelAlliance' | 'cancelTrade' | 'cancelAccess' | 'releaseVassal';
export type ProposalKind = 'pact' | 'alliance' | 'trade' | 'vassalize';
export interface DiploPreview { action: DiploAction; accept: boolean; reasons: { text: string; value: number }[] }

/** Мирная конференция (sim/conference.ts): победители по очереди делят земли проигравшего */
export interface Conference {
  loser: string;
  /** победители в порядке хода (от большего вклада) */
  parts: string[];
  /** оставшиеся очки участников */
  score: Record<string, number>;
  /** чей ход — индекс в parts */
  turn: number;
  /** взятые провинции: провинция → кто взял */
  taken: Record<number, string>;
  /** кто спасовал — больше не ходит; когда спасовали все, конференция заканчивается */
  passed: string[];
  log: string[];
  vassal: string | null;
  reparations: string[];
  /** воевавшие без вклада (ни боёв, ни занятых провинций): в дележе не участвуют, но мир заключают (плейтест 4) */
  others?: string[];
}

/** Уклон губернатора города (sim/governor.ts) */
export type CityFocus = 'manual' | 'income' | 'science' | 'army' | 'balanced';

export interface Construction {
  province: number;
  building: string;
  left: number;
  total: number;
}

export interface Army {
  id: number;
  owner: string;
  province: number;
  /** численность по классам, человек (1 отряд = 1000) */
  men: Record<UnitClass, number>;
  morale: number; // 0..1
  exp: number; // 0..3 (звёзды)
  /** поколение по классам; дробное — если в армии смешаны старые и новые отряды */
  gen: Record<UnitClass, number>;
  /** путь: следующие провинции по порядку */
  path: number[];
  /** прогресс перехода в path[0], 0..1 */
  progress: number;
  /** тиков на текущий переход */
  stepTicks: number;
  inBattle: number; // id боя или 0
  /** последний переход был через пролив или высадка с моря — штраф в бою */
  crossed: boolean;
  /** последний переход был через реку — в атаке штраф (COMBAT.riverPenalty) */
  river?: boolean;
  /** только в снимке для интерфейса: тиков до конца пути (Simulation.etaTicks) */
  eta?: number;
  name: string;
  /** бонус атаки от правителя, ведущего армию лично */
  lead?: number;
  /** идёт на соединение с этой армией — сольётся с ней по прибытии (sim/command.ts) */
  joinTo?: number;
  /** игрок отдал ручной приказ: корпус не трогает армию до этого тика */
  manualUntil?: number;
  /** десант: следующая выброска не раньше этого тика (sim/airborne.ts) */
  dropUntil?: number;
  /** лимит снабжения провинции, где стоит армия (пересчёт раз в SUPPLY.every тиков, sim/supply.ts) */
  supply?: number;
  /** шаблон дивизии: армия сама пополняется до него (sim/templates.ts) */
  template?: number;
  /** номер дивизии при формировании: новые отряды того же найма вливаются в неё */
  div?: number;
}

/** Приказ корпусу (sim/command.ts) */
export type CorpsOrder =
  | { kind: 'none' }
  /** оборонять область: провинции вокруг центра; бить вошедших врагов, освобождать занятое */
  | { kind: 'defend'; center: number; area: number[] }
  /** наступать на провинцию (обычно город) — всем корпусом */
  | { kind: 'attack'; target: number }
  /** осаждать всё в регионе: город и его округу */
  | { kind: 'siege'; city: number }
  /** фронт против страны (как в HOI4): держать границу или наступать */
  | { kind: 'front'; enemy: string; advance: boolean; /** нарисованный участок: концы на линии фронта (сдвигаются вместе с границей) */ ends?: [number, number] };

/** Корпус: группа армий с общим приказом и шаблоном мобилизации */
export interface Corps {
  id: number;
  owner: string;
  name: string;
  armies: number[];
  order: CorpsOrder;
  /** шаблон: сколько отрядов каждого класса должно быть в корпусе (отряд = 1000, дальний удар — 500 чел.) */
  template: Record<UnitClass, number>;
  /** мобилизация: корпус сам пополняется до шаблона (дороже обычного найма) */
  mobilize: boolean;
  /** линия фронта (свои провинции на границе) — для отрисовки, пересчитывается корпусом */
  line?: number[];
  /** почему мобилизация стоит (нет денег, нет городов) */
  note?: string;
  /** почему приказ не выполняется (нет пути к цели) */
  stuck?: string;
  /** стрелки наступления: цепочки провинций от фронта к цели (sim/command.ts, решение 2026-11-20) */
  arrows?: number[][];
}

export interface Battle {
  id: number;
  province: number;
  attackers: number[];
  defenders: number[];
  attackerCountry: string;
  defenderCountry: string;
  ticks: number;
  lossA?: number;
  lossD?: number;
  luckA: number;
  luckD: number;
}

export interface Siege {
  province: number;
  country: string;
  progress: number; // 0..1
  /** почему освоение ничейной земли стоит (нет денег, далеко) */
  note?: string;
}

/** Шаблон дивизии (как в HOI4, решение 2026-11-24): сколько отрядов каждого класса (отряд = 1000, дальний удар — 500 чел.) */
export interface DivTemplate {
  id: number;
  owner: string;
  name: string;
  units: Record<UnitClass, number>;
}

/** Отряд в обучении: появится в провинции через left тиков */
export interface Training {
  id: number;
  country: string;
  province: number;
  unit: UnitClass;
  left: number;
  total: number;
  gen: number;
  exp: number;
  /** мобилизация: отряд пойдёт в этот корпус */
  corps?: number;
  /** колониальная пехота: отряд 600 чел. (sim/colonies.ts) */
  colonial?: boolean;
  /** формируемая дивизия: отряды одного найма собираются в одну армию с шаблоном template (sim/templates.ts) */
  div?: number;
  template?: number;
}

export interface War {
  a: string;
  b: string;
  since: number; // тик начала
  /** кто в этой войне обороняется (нет — b, старые сохранения): оборонительная война утомляет медленнее */
  defender?: string;
}

export interface ForecastFactor { label: string; value: number }

export interface Forecast {
  winChance: number; // 0..1
  ourMen: number;
  theirMen: number;
  factors: ForecastFactor[];
  target: number;
  enemyCountry: string | null;
}

export type GameEvent =
  | { kind: 'nuke'; by: string; province: number; victim: string | null; killed: number; from: number }
  | { kind: 'nukeReady'; country: string; stock: number }
  | { kind: 'airDrop'; owner: string; from: number; to: number; men: number; lost: number; contested: boolean }
  | { kind: 'battle'; province: number; winner: string; loser: string; winnerLoss: number; loserLoss: number; pursuit?: number; rout?: boolean }
  | { kind: 'occupied'; province: number; by: string; from: string | null; region?: number; liberator?: string }
  | { kind: 'colonized'; province: number; by: string; colony?: boolean }
  | { kind: 'colonyIntegrated'; country: string; province: number }
  | { kind: 'dealOffer'; id: number; from: string; to: string }
  | { kind: 'dealDone'; from: string; to: string; accepted: boolean }
  | { kind: 'conference'; loser: string; parts: string[] }
  | { kind: 'conferenceEnd'; loser: string; taken: number; log: string[] }
  | { kind: 'war'; a: string; b: string }
  | { kind: 'peace'; a: string; b: string; provinces: number }
  | { kind: 'peaceRejected'; from: string; to: string }
  | { kind: 'peaceOffer'; from: string; to: string; takeOccupied: boolean; provinces: number; vassal?: boolean }
  | { kind: 'diplo'; from: string; to: string; action: DiploAction; accepted: boolean }
  | { kind: 'proposal'; from: string; to: string; proposal: ProposalKind }
  | { kind: 'allyJoined'; ally: string; side: string; enemy: string }
  /** союзник игрока воюет, а игрок — нет: можно вступиться (плейтест 4) */
  | { kind: 'allyAtWar'; ally: string; enemy: string; to: string }
  /** бунт в неассимилированной провинции (sim/unrest.ts) */
  | { kind: 'revolt'; country: string; province: number; men: number }
  /** мятежники удержали провинцию — она отпала (к from или стала ничейной) */
  | { kind: 'breakaway'; country: string; province: number; to: string | null }
  /** провинция ассимилирована */
  | { kind: 'assimilated'; country: string; province: number }
  | { kind: 'coalition'; against: string; members: string[] }
  | { kind: 'treatyBroken'; by: string; with: string; treaty: TreatyKind }
  | { kind: 'eliminated'; country: string; by: string }
  | { kind: 'armyDestroyed'; owner: string; province: number }
  | { kind: 'recruited'; owner: string; province: number; unit: UnitClass }
  | { kind: 'trainingStarted'; owner: string; province: number; unit: UnitClass; ticks: number }
  | { kind: 'trainingLost'; owner: string; province: number; unit: UnitClass }
  | { kind: 'cannotRecruit'; owner: string; reason: string }
  | { kind: 'techDone'; country: string; tech: string }
  | { kind: 'eraUp'; country: string; era: number }
  | { kind: 'built'; country: string; province: number; building: string }
  | { kind: 'upgraded'; country: string; army: number }
  | { kind: 'notEnough'; owner: string; what: string }
  | { kind: 'bolstered'; country: string; gold: number }
  | { kind: 'navalBattle'; zone: number; winner: string; loser: string; sunk: number }
  | { kind: 'fleetDestroyed'; owner: string; zone: number; men: number }
  | { kind: 'shipsBuilt'; owner: string; province: number }
  | { kind: 'airBuilt'; owner: string; province: number }
  | { kind: 'airLost'; owner: string; name: string; province: number }
  | { kind: 'bombed'; owner: string; by: string; province: number }
  | { kind: 'landed'; owner: string; province: number; men: number }
  | { kind: 'rulerDied'; country: string; name: string; age: number; cause: 'age' | 'battle' }
  | { kind: 'newRuler'; country: string; name: string; great: boolean; how: 'heir' | 'chosen' | 'elected' | 'first' }
  | { kind: 'election'; country: string }
  | { kind: 'unrest'; country: string; province: number }
  | { kind: 'govChanged'; country: string; gov: GovForm }
  | { kind: 'cityGrew'; country: string; province: number; level: number }
  | { kind: 'cityDeclined'; country: string; province: number; level: number }
  | { kind: 'cityFounded'; country: string; province: number }
  | { kind: 'citySacked'; by: string; from: string; province: number; gold: number }
  | { kind: 'corpsDone'; country: string; corps: number; name: string; text: string };

/** Снимок, который симуляция присылает интерфейсу. */
export interface Snapshot {
  tick: number;
  year: number;
  season: number; // 0..3
  /** эпоха мира (для календаря) */
  worldEra: number;
  /** календарных лет за игровой год (для длительностей в интерфейсе) */
  calRate: number;
  speed: number; // 1..5
  paused: boolean;
  countries: Record<string, CountryState>;
  armies: Army[];
  battles: Battle[];
  sieges: Siege[];
  wars: War[];
  training: Training[];
  cities: number[];
  capitals: Record<string, number>;
  buildings: Record<number, string[]>;
  construction: Construction[];
  treaties: Treaty[];
  /** мнение других стран об игроках: opinions[игрок][страна] = что страна думает об игроке */
  opinions: Record<string, Record<string, number>>;
  /** коалиции: против кого → участники */
  coalitions: Record<string, string[]>;
  /** предложения игрокам, ждущие ответа */
  proposals: { from: string; to: string; proposal: ProposalKind }[];
  fleets: Fleet[];
  shipTraining: ShipTraining[];
  /** блокированные прибрежные провинции */
  blockaded: number[];
  /** авиация (фаза 5) */
  airWings: AirWing[];
  airTraining: AirTraining[];
  /** бомбимые города: провинция → сила 0..1 */
  bombed: Record<number, number>;
  /** заражённые ядерным ударом провинции: сила 0..1 (sim/nuclear.ts) */
  fallout?: Record<number, number>;
  elections: Election[];
  /** уровень города 1..5 (data/cities.ts) */
  cityLevels: Record<number, number>;
  /** сельских провинций в округе города */
  regionSize: Record<number, number>;
  /** накопленный рост города до следующего уровня 0..1 */
  cityGrowth: Record<number, number>;
  /** закладки новых городов */
  founding: { province: number; country: string; left: number; total: number }[];
  /** когда город последний раз грабили (тик) */
  sacked: Record<number, number>;
  /** провинции-колонии */
  colonies: number[];
  /** сколько лет провинция уже колония */
  colonyYears: Record<number, number>;
  /** очереди освоения ничейных земель: страна → провинции по порядку */
  settleQueue: Record<string, number[]>;
  /** прогресс освоения провинции 0..1 */
  settleProgress: Record<number, number>;
  /** почему освоение у страны стоит */
  settleNote: Record<string, string>;
  /** очереди построек в городах (sim/governor.ts) */
  buildQueue: Record<number, string[]>;
  /** общий уклон губернаторов страны */
  govFocus: Record<string, CityFocus>;
  /** уклон, переопределённый в городе */
  cityFocus: Record<number, CityFocus>;
  /** сделки игрокам, ждущие ответа (sim/deals.ts) */
  deals: Deal[];
  /** ежегодные выплаты по сделкам */
  payments: { from: string; to: string; amount: number; until: number }[];
  /** аренда ресурсов по сделкам */
  leases: { from: string; to: string; resource: Resource; until: number }[];
  /** идущая мирная конференция (sim/conference.ts) */
  conference: Conference | null;
  /** туман войны включён (sim/fog.ts) — снимок уже отфильтрован под игрока */
  fog: boolean;
  /** сложность (sim/difficulty.ts) */
  difficulty: 'novice' | 'normal' | 'god';
  /** песочница: у людей всё открыто, казна бесконечна, их земли не взять */
  sandbox: boolean;
  /** корпуса всех стран */
  corps: Corps[];
  /** перемирия после мира: до какого тика пара не может воевать (плейтест 4) */
  truces: { a: string; b: string; until: number }[];
  /** ассимиляция захваченных провинций 0..1 (нет записи — своя земля) */
  assim: Record<number, number>;
  /** шаблоны дивизий всех стран */
  templates: DivTemplate[];
}

/** Сообщения интерфейс → симуляция. Команды игрока несут country — для сетевой игры. */
export type ToSim =
  | { type: 'init'; map: MapData; scenario: Scenario }
  | { type: 'setSpeed'; speed: number }
  | { type: 'setPaused'; paused: boolean }
  | { type: 'setPlayers'; players: string[] }
  /** туман войны вкл/выкл (настройка перед началом игры) */
  | { type: 'setFog'; on: boolean }
  /** сложность и песочница (sim/difficulty.ts) */
  | { type: 'setRules'; difficulty: 'novice' | 'normal' | 'god'; sandbox: boolean }
  | { type: 'move'; country: string; army: number; target: number }
  | { type: 'stop'; country: string; army: number }
  | { type: 'merge'; country: string; province: number }
  | { type: 'split'; country: string; army: number; mode: 'half' | UnitClass }
  | { type: 'disband'; country: string; army: number }
  | { type: 'disbandMany'; country: string; armies: number[] }
  | { type: 'disbandFleet'; country: string; fleet: number }
  | { type: 'research'; country: string; tech: string | null }
  | { type: 'researchQueue'; country: string; queue: string[] }
  | { type: 'airDrop'; country: string; army: number; target: number }
  | { type: 'buildNuke'; country: string }
  | { type: 'nuke'; country: string; target: number }
  | { type: 'build'; country: string; province: number; building: string }
  | { type: 'upgrade'; country: string; army: number }
  | { type: 'save'; requestId: number; name: string }
  | { type: 'load'; save: SaveGame }
  | { type: 'recruit'; country: string; province: number; unit: UnitClass; count?: number }
  /** отменить отряды в обучении (возврат за неотученную часть) и текущую стройку в городе */
  | { type: 'cancelTraining'; country: string; ids: number[] }
  | { type: 'cancelBuild'; country: string; province: number }
  /** вступить в войну союзника против enemy */
  | { type: 'joinWar'; country: string; ally: string; enemy: string }
  // шаблоны дивизий (sim/templates.ts): id нет — новый шаблон
  | { type: 'saveTemplate'; country: string; template: { id?: number; name: string; units: Record<UnitClass, number> } }
  | { type: 'deleteTemplate'; country: string; id: number }
  | { type: 'recruitDivision'; country: string; province: number; template: number; count?: number }
  | { type: 'setArmyTemplate'; country: string; army: number; template: number | null }
  | { type: 'declareWar'; country: string; target: string }
  | { type: 'offerPeace'; country: string; target: string; takeOccupied: boolean; vassal?: boolean }
  | { type: 'diplo'; country: string; target: string; action: DiploAction }
  | { type: 'answerProposal'; country: string; from: string; proposal: ProposalKind; accept: boolean }
  | { type: 'diploPreview'; requestId: number; country: string; target: string }
  | { type: 'answerPeace'; country: string; from: string; accept: boolean }
  | { type: 'forecast'; requestId: number; country: string; army: number; target: number }
  | { type: 'buildShips'; country: string; province: number; count?: number; cls?: ShipClass }
  | { type: 'fleetMove'; country: string; fleet: number; target: number }
  | { type: 'buildAir'; country: string; province: number; count?: number }
  | { type: 'airMission'; country: string; wing: number; mission: AirMission; target?: number | null }
  | { type: 'airRebase'; country: string; wing: number; base: number }
  | { type: 'disbandAir'; country: string; wing: number }
  | { type: 'fleetStop'; country: string; fleet: number }
  | { type: 'embark'; country: string; army: number; fleet: number }
  | { type: 'unload'; country: string; fleet: number }
  | { type: 'leadArmy'; country: string; army: number }
  | { type: 'heirFocus'; country: string; focus: HeirFocus }
  | { type: 'setGov'; country: string; gov: GovForm }
  | { type: 'bolster'; country: string }
  | { type: 'elect'; country: string; index: number }
  | { type: 'foundCity'; country: string; province: number }
  | { type: 'sack'; country: string; province: number }
  // освоение и колонии (sim/colonies.ts)
  | { type: 'settle'; country: string; provinces: number[] }
  | { type: 'unsettle'; country: string; provinces: number[] }
  | { type: 'recruitColonial'; country: string; province: number; count?: number }
  // мобилизация страны (sim/exhaustion.ts)
  | { type: 'setMobilized'; country: string; on: boolean }
  // очередь построек и губернаторы (sim/governor.ts); province не задан — общий уклон страны, focus null — как у страны
  | { type: 'queueBuild'; country: string; province: number; building: string }
  | { type: 'unqueueBuild'; country: string; province: number; index: number }
  | { type: 'buildAll'; country: string; building: string }
  | { type: 'setFocus'; country: string; focus: CityFocus | null; province?: number }
  // гибкие сделки (sim/deals.ts): deal.from подставляется страной игрока
  | { type: 'proposeDeal'; country: string; deal: Deal }
  | { type: 'answerDeal'; country: string; id: number; accept: boolean }
  | { type: 'dealPreview'; requestId: number; country: string; deal: Deal }
  // мирная конференция (sim/conference.ts): ход участника
  | { type: 'conferenceAct'; country: string; act: { kind: 'take'; province: number } | { kind: 'vassal' } | { kind: 'reparations' } | { kind: 'pass' } }
  // мульти-выделение и корпуса (sim/command.ts)
  | { type: 'moveMany'; country: string; armies: number[]; target: number }
  | { type: 'stopMany'; country: string; armies: number[] }
  | { type: 'mergeArmies'; country: string; armies: number[] }
  | { type: 'createCorps'; country: string; armies: number[] }
  | { type: 'corpsAdd'; country: string; corps: number; armies: number[] }
  | { type: 'corpsRemove'; country: string; armies: number[] }
  | { type: 'disbandCorps'; country: string; corps: number }
  | { type: 'corpsOrder'; country: string; corps: number; order: CorpsOrder }
  | { type: 'corpsTemplate'; country: string; corps: number; template: Record<UnitClass, number>; mobilize: boolean }
  | { type: 'renameCorps'; country: string; corps: number; name: string }
  /** стрелка наступления корпуса (chain — цепочка провинций); clear — убрать все стрелки */
  | { type: 'corpsArrow'; country: string; corps: number; chain: number[] | null };

/** Сообщения симуляция → интерфейс */
export type FromSim =
  | { type: 'ready' }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'map'; owners: Record<number, string | null>; controllers: Record<number, string> }
  | { type: 'events'; events: GameEvent[] }
  | { type: 'forecast'; requestId: number; forecast: Forecast | null }
  | { type: 'saved'; requestId: number; save: SaveGame }
  | { type: 'diploPreview'; requestId: number; target: string; previews: DiploPreview[] }
  | { type: 'dealPreview'; requestId: number; preview: DealPreview };

/** Сохранённая игра. sim — внутреннее состояние симуляции (см. Simulation.toSave). */
export interface SaveGame {
  version: 1;
  name: string;
  savedAt: string;
  scenarioId: string;
  year: number;
  /** LAN: имя игрока → страна; в одиночной игре — { "": страна } */
  players: Record<string, string>;
  sim: unknown;
}
