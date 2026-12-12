// Ветки войск и их поколения (GDD §6; фундамент юнитов — решение 2026-12-07): ветка = линия апгрейда,
// поколение = тип юнита эпохи. Новая ветка — строка BRANCHES (+ id в UNIT_CLASSES), без правок по коду.
import { UNIT_CLASSES, type Army, type Resource, type Terrain, type UnitClass } from './types';

export interface UnitGen {
  name: string;
  attack: number;
  defense: number;
  cost: { gold: number; production: number; manpower: number };
  upkeep: number; // золота в год за отряд (1000 человек)
  trainTicks: number; // время обучения (48 тиков = игровой год)
  /** стратегический ресурс, без которого это поколение не нанять (тогда нанимается предыдущее) */
  needs?: Resource;
}

/**
 * Особенности ветки (решение 2026-12-07, фундамент юнитов). Вместо проверок «это конница?» по коду.
 * mounted — бонус на открытой местности, фланг, быстрый марш без пехоты, вязнет в горах/джунглях, преследует;
 * siege — ускоряет осаду;
 * antiMounted — контрит конницу и броню: атака растёт с долей подвижных войск врага, а их натиск слабеет (COMBAT.anti*);
 * mountain — сильнее в холмах и горах и не вязнет там на марше (COMBAT.mountain*, MOVE.mountain*).
 */
export type UnitTrait = 'mounted' | 'siege' | 'antiMounted' | 'mountain' | 'airborne';

/** Ветка войск = линия апгрейда: поколения — типы юнитов по эпохам (Легионеры → … → Мотопехота) */
export interface BranchDef {
  id: UnitClass;
  /** «пехота», «кавалерия/броня» — в тексте */
  name: string;
  /** коротко, с заглавной — в кнопках и списках */
  short: string;
  /** сокращение в сводках шаблонов: «6 пех · 2 кон» */
  abbr: string;
  /** иконка ui/Icon и рисунок на карте */
  icon: string;
  /** линия боя: front — первая (занимает ширину боя), support — вторая (ограничена COMBAT.rangedWidth, несёт половину потерь) */
  line: 'front' | 'support';
  /** людей в одном отряде (найм, шаблоны, перевооружение) */
  menPerUnit: number;
  /** какой модификатор технологий усиливает атаку / защиту ветки */
  atkMod: 'infAttack' | 'cavAttack' | 'rangedAttack';
  defMod?: 'infDefense';
  traits: UnitTrait[];
  gens: UnitGen[];
  /** поколение в начале игры: 1, а 0 — ветка закрыта до технологии (горные войска) */
  startGen: number;
  /** ветка уходит в другую (лучники → пехота, когда у страны пехота поколения atGen): нанимать нельзя, перевооружение переводит людей туда */
  mergeInto?: { cls: UnitClass; atGen: number };
  /** доля в найме ИИ по эпохам (индекс = эпоха 1..6), относительные веса */
  ai: number[];
  /** одна строка для игрока: в чём смысл ветки */
  hint: string;
}

const g = (name: string, attack: number, defense: number, gold: number, production: number, upkeep: number, trainTicks: number, needs?: Resource, manpower = 1000): UnitGen =>
  ({ name, attack, defense, cost: { gold, production, manpower }, upkeep, trainTicks, needs });

/** Ветки войск. Разница в поколение ≈ +30% к силе (GDD: ≈ +25%). Порядок ключей = UNIT_CLASSES (важно для детерминизма сумм). */
export const BRANCHES: Record<UnitClass, BranchDef> = {
  inf: {
    id: 'inf', name: 'пехота', short: 'Пехота', abbr: 'пех', icon: 'shield', line: 'front', menPerUnit: 1000,
    atkMod: 'infAttack', defMod: 'infDefense', traits: [], startGen: 1, ai: [0, 0.45, 0.45, 0.55, 0.55, 0.55, 0.55],
    hint: 'Основа армии: дёшево, крепкая защита, держит линию.',
    gens: [
      g('Легионеры', 1.0, 1.2, 20, 10, 3, 12),
      g('Латники', 1.4, 1.7, 35, 20, 4.5, 16, 'iron'),
      g('Мушкетёры', 1.85, 2.2, 45, 30, 6, 16),
      g('Стрелки', 2.4, 2.9, 60, 45, 8, 18),
      g('Пехота', 3.1, 3.8, 80, 65, 10, 18),
      g('Мотопехота', 4.0, 4.9, 110, 90, 13, 20, 'oil'),
    ],
  },
  cav: {
    id: 'cav', name: 'кавалерия/броня', short: 'Конница', abbr: 'кон', icon: 'horse', line: 'front', menPerUnit: 1000,
    atkMod: 'cavAttack', traits: ['mounted'], startGen: 1, ai: [0, 0.22, 0.22, 0.22, 0.2, 0.2, 0.2],
    hint: 'Удар и манёвр: сильна на равнине, заходит с фланга, добивает бегущих. Боится копий и ПТ, вязнет в горах.',
    gens: [
      g('Конница', 1.6, 0.8, 40, 15, 6, 18, 'horses'),
      g('Рыцари', 2.3, 1.2, 70, 30, 9, 24, 'horses'),
      g('Кирасиры', 2.9, 1.6, 85, 40, 10, 24, 'horses'),
      g('Драгуны', 3.6, 2.2, 100, 55, 12, 24, 'horses'),
      g('Танки', 5.2, 4.0, 160, 120, 18, 30, 'oil'),
      g('Основные танки', 6.8, 5.4, 220, 170, 24, 36, 'oil'),
    ],
  },
  ranged: {
    id: 'ranged', name: 'дальний удар', short: 'Дал. удар', abbr: 'дал', icon: 'cat', line: 'support', menPerUnit: 500,
    atkMod: 'rangedAttack', traits: ['siege'], startGen: 1, ai: [0, 0.08, 0.1, 0.13, 0.13, 0.13, 0.13],
    hint: 'Вторая линия: бьёт из-за пехоты, несёт половину потерь, ускоряет осаду городов.',
    gens: [
      g('Катапульты', 1.3, 0.5, 30, 25, 4, 24, 'wood', 500),
      g('Требушеты', 1.9, 0.6, 50, 45, 6, 30, 'wood', 500),
      g('Пушки', 2.6, 0.8, 65, 60, 7, 30, 'iron', 500),
      g('Артиллерия', 3.5, 1.1, 85, 80, 9, 30, 'iron', 500),
      g('Тяжёлая артиллерия', 4.8, 1.4, 140, 130, 15, 36, 'oil', 500),
      g('РСЗО', 6.3, 1.8, 190, 180, 20, 36, 'oil', 500),
    ],
  },
  pike: {
    id: 'pike', name: 'противодействие', short: 'Копья/ПТ', abbr: 'коп', icon: 'spear', line: 'front', menPerUnit: 1000,
    atkMod: 'infAttack', defMod: 'infDefense', traits: ['antiMounted'], startGen: 1, ai: [0, 0.15, 0.15, 0.1, 0.12, 0.12, 0.12],
    hint: 'Против конницы, а позже танков: чем больше у врага подвижных войск, тем сильнее; натиск конницы о них ломается. Против пехоты слабее пехоты.',
    gens: [
      // обкатка 2026-12-08: при той же цене, что пехота (−10%), копья были сильнее её даже без конницы у врага —
      // теперь защита как у пехоты, атака ×0,75, цена ×0,9: против пехоты хуже, против конницы/брони лучше
      g('Копейщики', 0.75, 1.2, 18, 9, 2.7, 12),
      g('Пикинёры', 1.05, 1.7, 32, 18, 4, 14),
      g('Терции', 1.4, 2.2, 40, 27, 5.4, 16),
      g('Пулемётные команды', 1.8, 2.9, 54, 40, 7.2, 18),
      g('Противотанковые пушки', 2.3, 3.8, 72, 58, 9, 18, 'iron'),
      g('ПТРК', 3.0, 4.9, 100, 80, 11.7, 20),
    ],
  },
  archer: {
    id: 'archer', name: 'лучники', short: 'Лучники', abbr: 'луч', icon: 'bow', line: 'support', menPerUnit: 1000,
    atkMod: 'rangedAttack', traits: [], startGen: 1, mergeInto: { cls: 'inf', atGen: 3 }, ai: [0, 0.1, 0.08, 0, 0, 0, 0],
    hint: 'Вторая линия древности и средневековья: дешевле катапульт, но не помогают в осаде. С порохом (пехота III) уходят — перевооружение переводит их в пехоту.',
    gens: [
      g('Лучники', 1.1, 0.7, 20, 10, 3, 12),
      g('Арбалетчики', 1.55, 1.0, 35, 20, 4.5, 14, 'wood'),
    ],
  },
  mountain: {
    id: 'mountain', name: 'горные войска', short: 'Горные', abbr: 'гор', icon: 'peak', line: 'front', menPerUnit: 1000,
    atkMod: 'infAttack', defMod: 'infDefense', traits: ['mountain'], startGen: 0, ai: [0, 0, 0, 0, 0.04, 0.05, 0.05],
    hint: 'Особая пехота (технология «Горные войска»): сильнее в холмах и горах и не вязнет там на марше. Дороже обычной пехоты.',
    gens: [
      // обкатка 2026-12-08: были на треть дороже пехоты и проигрывали ей даже в горах — теперь дороже на ~10%
      g('Горные стрелки', 2.5, 3.1, 66, 50, 9, 20),
      g('Горные егеря', 3.3, 4.0, 88, 72, 11, 20),
      g('Горный спецназ', 4.3, 5.2, 120, 100, 14, 22),
    ],
  },
  para: {
    // десантные войска (просьба владельца 2026-12-12): армия только из десанта на аэродроме может выброситься
    // в радиусе авиации (sim/airborne.ts). На земле — лёгкая пехота: чуть слабее пехоты той же эпохи и дороже.
    id: 'para', name: 'десант', short: 'Десант', abbr: 'дес', icon: 'para', line: 'front', menPerUnit: 1000,
    atkMod: 'infAttack', defMod: 'infDefense', traits: ['airborne'], startGen: 0, ai: [0, 0, 0, 0, 0, 0.03, 0.04],
    hint: 'Воздушный десант (технология «Воздушно-десантные войска»): армия только из десанта, стоящая в городе с аэродромом, выбрасывается в любую провинцию в радиусе авиации — за линию фронта, на пустой город. Раз в год.',
    gens: [
      g('Парашютисты', 2.8, 3.2, 95, 70, 11, 20),
      g('ВДВ', 3.7, 4.3, 130, 100, 14, 22),
    ],
  },
};

/** Запись по всем веткам: perClass((c) => 0) */
export function perClass<T>(fn: (c: UnitClass) => T): Record<UnitClass, T> {
  const r = {} as Record<UnitClass, T>;
  for (const c of UNIT_CLASSES) r[c] = fn(c);
  return r;
}
/** Пустой состав армии / шаблона */
export const emptyMen = (): Record<UnitClass, number> => perClass(() => 0);
/** Дополнить запись недостающими ветками (миграция сохранений, частичный состав) */
export function fillClasses(r: Partial<Record<UnitClass, number>> | undefined, def: number): Record<UnitClass, number> {
  return perClass((c) => r?.[c] ?? def);
}

export const hasTrait = (c: UnitClass, t: UnitTrait) => BRANCHES[c].traits.includes(t);
/** Ветки с особенностью / линией — заранее, чтобы не фильтровать в горячем коде */
export const MOUNTED: UnitClass[] = UNIT_CLASSES.filter((c) => hasTrait(c, 'mounted'));
export const NOT_MOUNTED: UnitClass[] = UNIT_CLASSES.filter((c) => !hasTrait(c, 'mounted'));
export const ANTI_MOUNTED: UnitClass[] = UNIT_CLASSES.filter((c) => hasTrait(c, 'antiMounted'));
export const MOUNTAIN: UnitClass[] = UNIT_CLASSES.filter((c) => hasTrait(c, 'mountain'));
export const SIEGE_CLASSES: UnitClass[] = UNIT_CLASSES.filter((c) => hasTrait(c, 'siege'));
export const FRONT: UnitClass[] = UNIT_CLASSES.filter((c) => BRANCHES[c].line === 'front');
export const SUPPORT: UnitClass[] = UNIT_CLASSES.filter((c) => BRANCHES[c].line === 'support');
/** Людей в отряде ветки */
export const PER_UNIT: Record<UnitClass, number> = perClass((c) => BRANCHES[c].menPerUnit);

/** Сумма людей по веткам (по умолчанию — все). Порядок сложения фиксирован — детерминизм. */
export function sumMen(men: Record<UnitClass, number>, classes: readonly UnitClass[] = UNIT_CLASSES): number {
  let s = 0;
  for (const c of classes) s += men[c];
  return s;
}

export const UNIT_CLASS_RU: Record<UnitClass, string> = perClass((c) => BRANCHES[c].name);
export const UNIT_SHORT_RU: Record<UnitClass, string> = perClass((c) => BRANCHES[c].short);
export const UNIT_ICON: Record<UnitClass, string> = perClass((c) => BRANCHES[c].icon);

/** GENERATIONS[ветка][поколение-1] — короткий доступ к BRANCHES[ветка].gens */
export const GENERATIONS: Record<UnitClass, UnitGen[]> = perClass((c) => BRANCHES[c].gens);

export const MEN_PER_UNIT = 1000;
export const MAX_GEN = 6;
export const ROMAN_GEN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/**
 * Какое поколение класса страна реально может нанять: лучшее не выше изученного,
 * для которого есть нужный ресурс (без нефти — Драгуны вместо Танков). 0 — никакое.
 */
export function availGen(cls: UnitClass, gen: number, resources: Partial<Record<string, number>>): number {
  for (let k = Math.min(gen, GENERATIONS[cls].length); k >= 1; k--) {
    const need = GENERATIONS[cls][k - 1].needs;
    if (!need || (resources[need] ?? 0) > 0) return k;
  }
  return 0;
}

/** Чего не хватает до изученного поколения (null — всего хватает) */
export function missingFor(cls: UnitClass, gen: number, resources: Partial<Record<string, number>>): { gen: number; res: Resource } | null {
  const top = Math.min(gen, GENERATIONS[cls].length);
  if (top < 1) return null;
  const need = GENERATIONS[cls][top - 1].needs;
  if (need && !((resources[need] ?? 0) > 0)) return { gen: top, res: need };
  return null;
}

/** Ветка ушла в другую (лучники → пехота с порохом): нанимать нельзя */
export function branchRetired(cls: UnitClass, gens: Record<UnitClass, number>): boolean {
  const m = BRANCHES[cls].mergeInto;
  return !!m && (gens[m.cls] ?? 0) >= m.atGen;
}
/** Состав (в отрядах) с устаревшими ветками, перенесёнными в их преемников (шаблон с лучниками → пехота) */
export function foldRetired(r: Record<UnitClass, number>, gens: Record<UnitClass, number>): Record<UnitClass, number> {
  const out = { ...r };
  for (const c of UNIT_CLASSES) {
    const m = BRANCHES[c].mergeInto;
    if (m && out[c] && branchRetired(c, gens)) { out[m.cls] += out[c]; out[c] = 0; }
  }
  return out;
}
/** Почему ветку нельзя нанимать независимо от ресурсов (закрыта или устарела); null — можно */
export function branchBlock(cls: UnitClass, gens: Record<UnitClass, number>): string | null {
  const b = BRANCHES[cls];
  if (branchRetired(cls, gens)) return `${b.short} устарели — их место заняла ${BRANCHES[b.mergeInto!.cls].name}`;
  if ((gens[cls] ?? 0) < 1) return `${b.short}: нужна технология`;
  return null;
}

/** Что будет нанято и почём: поколение с учётом ресурсов и скидки (медь, каучук). null — нанять нельзя. Общая для симуляции и интерфейса. */
export function recruitOffer(cls: UnitClass, gen: number, resources: Partial<Record<string, number>>) {
  const k = availGen(cls, gen, resources);
  if (!k) return null;
  const def = GENERATIONS[cls][k - 1];
  let disc = 1;
  if (cls === 'inf' && (resources.copper ?? 0) > 0) disc -= 0.2;          // RESOURCE_RULES.copperInfDiscount
  if (cls !== 'inf' && k >= 5 && (resources.rubber ?? 0) > 0) disc -= 0.25; // RESOURCE_RULES.rubberDiscount
  return { gen: k, def, cost: { gold: Math.round(def.cost.gold * disc), production: def.cost.production, manpower: def.cost.manpower } };
}

/** Характеристики дробного поколения (смешанная армия «I–II»): линейная интерполяция */
export function genStats(cls: UnitClass, gen: number): { attack: number; defense: number; upkeep: number } {
  const list = GENERATIONS[cls];
  const gg = Math.max(1, Math.min(list.length, gen));
  const lo = list[Math.floor(gg) - 1], hi = list[Math.min(list.length, Math.ceil(gg)) - 1];
  const t = gg - Math.floor(gg);
  return { attack: lo.attack + (hi.attack - lo.attack) * t, defense: lo.defense + (hi.defense - lo.defense) * t, upkeep: lo.upkeep + (hi.upkeep - lo.upkeep) * t };
}
export function genName(cls: UnitClass, gen: number): string {
  const list = GENERATIONS[cls];
  return list[Math.min(list.length, Math.max(1, Math.round(gen))) - 1].name;
}
export function genLabel(gen: number): string {
  const lo = Math.floor(gen + 1e-6), hi = Math.ceil(gen - 1e-6);
  return lo === hi ? ROMAN_GEN[lo] : `${ROMAN_GEN[lo]}–${ROMAN_GEN[hi]}`;
}

export const COMBAT = {
  // ---- контры и особые войска (фаза 3, решение 2026-12-07) ----
  /** antiMounted: атака × (1 + это × доля конницы/брони у врага) */
  antiMountedBonus: 1.0,
  /** натиск конницы/брони слабеет: атака × (1 − это × min(1, доля antiMounted у врага × antiMountedShareMul)) */
  mountedBlunt: 0.35,
  antiMountedShareMul: 3,
  /** mountain: бонус атаки в этой местности */
  mountainAttack: 0.3,
  mountainTerrain: ['hills', 'mountains'] as Terrain[],
  /** доля урона за тик от «силы» */
  damagePerTick: 0.05,
  /** бонус смешанной армии (есть все три класса и пехоты не меньше половины) */
  mixedBonus: 0.1,
  /** защита в местности (для обороняющегося) */
  terrainDefense: { plains: 1, forest: 1.15, hills: 1.2, mountains: 1.4, desert: 1, tundra: 1.05, jungle: 1.2, steppe: 1, sea: 1 } as Record<Terrain, number>,
  /** бонус атаки кавалерии на открытой местности */
  cavOpenBonus: 0.2,
  openTerrain: ['plains', 'steppe', 'desert'] as Terrain[],
  expBonus: 0.1, // за звезду опыта
  maxTicks: 30,
  luckMin: 0.7,
  luckMax: 1.3,
  /** штраф атаки после переправы через пролив */
  straitPenalty: 0.15,
  /** атака через реку: −20% к силе атакующего (решение 2026-11-20; реки — map.rivers) */
  riverPenalty: 0.2,
  // ---- ширина боя (решение 2026-11-24, плейтест 4: огромная армия больше не давит линейно) ----
  /** людей первой линии (пехота + конница), сражающихся одновременно, по эпохам (индекс = эпоха) */
  widthByEra: [0, 20000, 24000, 30000, 38000, 46000, 56000],
  /** множитель ширины по местности: в горах и джунглях тесно */
  widthTerrain: { plains: 1, steppe: 1.1, desert: 1, forest: 0.75, hills: 0.8, mountains: 0.5, jungle: 0.6, tundra: 0.8, sea: 1 } as Record<Terrain, number>,
  /** дальний удар во второй линии: сражается не больше ширина × это */
  rangedWidth: 0.5,
  /** фланг: если наша сражающаяся линия шире вражеской в столько раз — конница получает бонус */
  flankRatio: 1.2,
  flankBonus: 0.3,
};

/**
 * Преследование после боя (решение 2026-11-19): победитель добивает отступающих, только если у него самого
 * ещё есть мораль; почти без морали — даёт уйти. Подавляющий перевес — разгром: проигравшая армия уничтожена.
 */
export const PURSUIT = {
  /** ниже этой морали победитель не преследует */
  minMorale: 0.25,
  /** доля оставшихся людей проигравшего, которую уносит преследование: base + perMorale × (мораль − minMorale) + cav × доля конницы */
  base: 0.08,
  perMorale: 0.25,
  cav: 0.15,
  maxFrac: 0.4,
  /** разгром: победителей после боя в routRatio раз больше, чем проигравших было в начале боя, и мораль не ниже routMorale */
  routRatio: 4,
  routMorale: 0.5,
};

/**
 * Мобилизация корпуса (решение 2026-11-19): корпус сам пополняется до шаблона в ближайших городах.
 * Дороже обычного найма; в будущем — привязка к недовольству граждан.
 */
export const MOBILIZE = {
  /** наценка на золото и производство */
  costMul: 1.25,
  /** не больше стольких отрядов одного класса за раз */
  perCycle: 3,
  /** как часто корпус проверяет нехватку (тиков) */
  every: 12,
};

/** Корпуса: как часто думают и как сравнивают силы */
export const CORPS = {
  /** корпус отдаёт приказы раз в столько тиков */
  thinkEvery: 4,
  /** радиус области обороны (шагов от центра) */
  defendRadius: 2,
  /** атаковать врага, если наши силы сильнее в столько раз */
  attackRatio: 1.1,
  /** при наступлении фронта: бить армию врага, если сильнее в столько раз */
  advanceRatio: 1.3,
  /** ручной приказ игрока: корпус не трогает армию столько тиков */
  manualTicks: 24,
  /** ниже этой морали армия корпуса не атакует и не наступает — только стоит и восстанавливается */
  minAttackMorale: 0.4,
  /** фронт/оборона: армия меньше этого — «мелочь», её сливают с ближайшей большой армией корпуса (плейтест 3) */
  minStack: 4000,
  /** «наступать»: корпус добивает армии врага и освобождает занятую им землю в этом радиусе от своих армий
   *  (единицы карты, ≈ 50 на шаг между соседними провинциями — то есть ~8 провинций; плейтест 5) */
  huntRange: 400,
  // ---- ИИ (sim/ai.ts) ----
  /** армии меньше этого сначала собираются у столицы, потом идут на фронт */
  aiMinArmy: 2500,
  /** ИИ наступает, если его сила не меньше силы врага × это (плейтест 4: ИИ был слишком пассивен, было 1,3) */
  aiAdvanceRatio: 0.9,
  /** ИИ при наступлении бьёт армию врага, если сильнее её в столько раз (у игрока — advanceRatio) */
  aiStrikeRatio: 1.1,
  /** ИИ, который держит линию, сам бьёт соседние вражеские армии, если сильнее их в столько раз */
  aiRaidRatio: 1.5,
  /** заняв такую долю провинций врага, ИИ перестаёт наступать и ждёт мира */
  aiWarGoal: 0.4,
};

export const MOVE = {
  /** тиков на 30 пикселей карты пути */
  ticksPer30px: 3,
  minTicks: 3,
  /** множитель времени перехода по местности провинции, куда идём (решение 2026-12-07: разница заметнее —
   *  по равнине и степи быстро, через горы и джунгли — в разы дольше) */
  terrainMul: { plains: 0.85, forest: 1.3, hills: 1.6, mountains: 2.6, desert: 1.4, tundra: 1.5, jungle: 2.1, steppe: 0.8, sea: 99 } as Record<Terrain, number>,
  /** армия из одной конницы быстрее — но только не в «тяжёлой» местности (roughTerrain) */
  cavOnlyMul: 0.7,
  /** горы и джунгли: коннице и броне там тяжело */
  roughTerrain: ['mountains', 'jungle'] as Terrain[],
  /** в тяжёлой местности армия, где конницы/брони не меньше cavRoughShare, идёт дольше в cavRoughMul раз */
  cavRoughShare: 0.25,
  cavRoughMul: 1.3,
  /** переправа через реку (граница соседних провинций по реке, map.rivers): +тиков к переходу (48 тиков = год) */
  riverExtra: 4,
  /** горные войска (mountain): если их не меньше mountainShare армии, тяжёлая местность стоит не больше mountainMaxMul */
  mountainShare: 0.5,
  mountainMaxMul: 1.3,
  /** переправа через пролив */
  straitMul: 1.5,
  straitExtra: 4,
};

export const SIEGE = {
  baseTicks: 14,
  capitalMul: 2,
  neutralTicks: 10,
  /** сельскую округу занять быстрее, чем город */
  ruralMul: 0.5,
  terrainMul: { plains: 1, forest: 1.1, hills: 1.3, mountains: 1.6, desert: 1, tundra: 1, jungle: 1.2, steppe: 1, sea: 1 } as Record<Terrain, number>,
  /** каждый отряд дальнего удара ускоряет осаду */
  rangedSpeedup: 0.4,
};

/** Поколения, до которых можно перевооружиться: изученные с учётом ресурсов */
export function upgradeTargets(gens: Record<UnitClass, number>, resources: Partial<Record<string, number>>): Record<UnitClass, number> {
  return perClass((c) => availGen(c, gens[c], resources));
}

/** Стоимость перевооружения армии до поколений targets (null — нечего улучшать). Общая для симуляции и интерфейса. */
export function calcUpgradeCost(a: Army, targets: Record<UnitClass, number>): { gold: number; production: number } | null {
  let gold = 0, production = 0;
  for (const k of UNIT_CLASSES) {
    // ветка ушла в другую (лучники → пехота): перевооружение переводит людей в неё
    const m = BRANCHES[k].mergeInto;
    if (m && a.men[k] > 0 && (targets[m.cls] ?? 0) >= m.atGen) {
      const tg = targets[m.cls], g = GENERATIONS[m.cls][tg - 1];
      const units = a.men[k] / PER_UNIT[k], steps = Math.max(1, tg - a.gen[k]);
      gold += units * g.cost.gold * 0.5 * steps;
      production += units * g.cost.production * 0.5 * steps;
      continue;
    }
    const target = targets[k] ?? 1;
    if (target < 1 || a.men[k] <= 0 || a.gen[k] >= target - 1e-6) continue;
    const g = GENERATIONS[k][target - 1];
    const units = a.men[k] / PER_UNIT[k];
    gold += units * g.cost.gold * 0.5 * (target - a.gen[k]);
    production += units * g.cost.production * 0.5 * (target - a.gen[k]);
  }
  return gold > 0 ? { gold: Math.ceil(gold), production: Math.ceil(production) } : null;
}
