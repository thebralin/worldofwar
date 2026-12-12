// Дерево технологий (GDD §5): шесть эпох, 4 ветки, по 9–15 технологий на эпоху.
// Переход в следующую эпоху — после ERA_REQUIRED изученных технологий текущей.
import { UNIT_CLASSES, type UnitClass } from './types';
import { BRANCHES as UNIT_BRANCHES, perClass } from './units';

export type Branch = 'military' | 'economy' | 'society' | 'state';
export const BRANCH_RU: Record<Branch, string> = { military: 'Военное дело', economy: 'Экономика', society: 'Общество', state: 'Государство' };
export const BRANCHES: Branch[] = ['military', 'economy', 'society', 'state'];

/** Модификаторы страны: доли (0.1 = +10%), складываются от технологий и ресурсов */
export interface Mods {
  gold: number;
  production: number;
  science: number;
  manpower: number;
  rural: number;        // доход сельской округи
  coastal: number;      // золото прибрежных городов
  upkeep: number;       // содержание армий (−0.2 = −20%)
  infAttack: number;
  infDefense: number;
  cavAttack: number;
  rangedAttack: number;
  siegeSpeed: number;
  morale: number;       // восстановление морали
  trainSpeed: number;   // скорость обучения
  capitalSlots: number; // доп. слоты построек в столице
  defense: number;      // оборона всех войск
  speed: number;        // скорость армий
  citySlots: number;    // доп. слоты построек во всех городах
}
export const ZERO_MODS: Mods = {
  gold: 0, production: 0, science: 0, manpower: 0, rural: 0, coastal: 0, upkeep: 0, infAttack: 0, infDefense: 0,
  cavAttack: 0, rangedAttack: 0, siegeSpeed: 0, morale: 0, trainSpeed: 0, capitalSlots: 0, defense: 0,
  speed: 0, citySlots: 0,
};

export interface TechDef {
  id: string;
  era: number;
  branch: Branch;
  name: string;
  desc: string;
  cost: number; // науки
  req?: string[];
  mods?: Partial<Mods>;
  /** открывает постройку */
  building?: string;
  /** поднимает поколение класса войск */
  unitGen?: { cls: UnitClass; gen: number };
  /** ещё ветки, которые поднимает технология (фаза 3: противодействие, лучники, горные войска) */
  alsoGen?: { cls: UnitClass; gen: number; ifOpen?: boolean }[];
  /** поднимает поколение флота */
  shipGen?: number;
  /** поднимает поколение авиации (фаза 5, data/air.ts) */
  airGen?: number;
  /** открывает возможность (дипломатия, правитель — следующие этапы) */
  feature?: string;
}

export const ERA_REQUIRED: Record<number, number> = { 1: 8, 2: 7, 3: 7, 4: 7, 5: 7 };
export const MAX_ERA = 6;
/** Подстройка цен по эпохам (баланс темпа: ~50–60 игровых лет на эпоху у лидеров) */
export const ERA_COST_MUL: Record<number, number> = { 1: 1, 2: 0.8, 3: 0.5, 4: 0.38, 5: 0.32, 6: 0.3 };
export const ERA_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

export const TECHS: TechDef[] = [
  // ---------- Эпоха I: Античность ----------
  { id: 'phalanx', era: 1, branch: 'military', name: 'Сомкнутый строй', desc: '+10% защиты пехоты', cost: 240, mods: { infDefense: 0.1 } },
  { id: 'horsemanship', era: 1, branch: 'military', name: 'Верховая езда', desc: '+15% атаки конницы', cost: 320, mods: { cavAttack: 0.15 } },
  { id: 'siegecraft', era: 1, branch: 'military', name: 'Осадное дело', desc: 'Осада на 30% быстрее, +10% атаки катапульт', cost: 360, req: ['phalanx'], mods: { siegeSpeed: 0.3, rangedAttack: 0.1 } },
  { id: 'camps', era: 1, branch: 'military', name: 'Военные лагеря', desc: 'Мораль восстанавливается на 50% быстрее, открывает Казармы', cost: 440, req: ['phalanx'], mods: { morale: 0.5 }, building: 'barracks' },
  { id: 'coinage', era: 1, branch: 'economy', name: 'Чеканка монеты', desc: '+10% золота, открывает Рынок', cost: 240, mods: { gold: 0.1 }, building: 'market' },
  { id: 'crafts', era: 1, branch: 'economy', name: 'Ремёсла', desc: '+10% производства, открывает Мастерские', cost: 280, mods: { production: 0.1 }, building: 'workshop' },
  { id: 'city_planning', era: 1, branch: 'economy', name: 'Градостроительство', desc: 'Можно основывать новые города в своих провинциях', cost: 400, req: ['crafts'] },
  { id: 'irrigation', era: 1, branch: 'economy', name: 'Ирригация', desc: '+30% дохода сельской округи', cost: 360, req: ['crafts'], mods: { rural: 0.3 } },
  { id: 'trade', era: 1, branch: 'economy', name: 'Морская торговля', desc: '+20% золота прибрежных городов, открывает Гавань', cost: 440, req: ['coinage'], mods: { coastal: 0.2 }, building: 'harbor' },
  { id: 'writing', era: 1, branch: 'society', name: 'Письменность', desc: '+10% науки, открывает Библиотеку', cost: 240, mods: { science: 0.1 }, building: 'library' },
  { id: 'masonry', era: 1, branch: 'society', name: 'Каменное зодчество', desc: 'Открывает Стены', cost: 280, building: 'walls' },
  { id: 'philosophy', era: 1, branch: 'society', name: 'Философия', desc: '+20% науки', cost: 480, req: ['writing'], mods: { science: 0.2 } },
  { id: 'statehood', era: 1, branch: 'state', name: 'Государственность', desc: '+20% людских ресурсов, Совет старейшин (+5% золота и науки)', cost: 280, mods: { manpower: 0.2 }, feature: 'council' },
  { id: 'chiefdom', era: 1, branch: 'state', name: 'Единоначалие', desc: 'Власть вождей: +5% золота и науки, +10% людских ресурсов', cost: 360, req: ['statehood'], feature: 'chief' },
  { id: 'bureaucracy', era: 1, branch: 'state', name: 'Чиновничество', desc: '−20% содержания армий', cost: 400, req: ['statehood', 'writing'], mods: { upkeep: -0.2 } },
  { id: 'law', era: 1, branch: 'state', name: 'Право', desc: '+1 слот построек в столице, +5% золота', cost: 440, req: ['statehood'], mods: { capitalSlots: 1, gold: 0.05 } },
  { id: 'diplomacy', era: 1, branch: 'state', name: 'Дипломатия', desc: 'Союзы и вассалитет', cost: 360, req: ['writing'], feature: 'diplomacy' },

  // ---------- Эпоха II: Средневековье ----------
  { id: 'galleys', era: 2, branch: 'military', name: 'Корабельное дело', desc: 'Флот II: Галеры, Дромоны, Когги', cost: 1380, shipGen: 2 },
  { id: 'plate', era: 2, branch: 'military', name: 'Латы', desc: 'Пехота II поколения — Латники (нужно железо, без него — Легионеры); Пикинёры; Арбалетчики (нужно дерево)', cost: 1320, unitGen: { cls: 'inf', gen: 2 }, alsoGen: [{ cls: 'pike', gen: 2 }, { cls: 'archer', gen: 2 }] },
  { id: 'chivalry', era: 2, branch: 'military', name: 'Рыцарство', desc: 'Конница II поколения — Рыцари (нужны лошади)', cost: 1560, req: ['plate'], unitGen: { cls: 'cav', gen: 2 } },
  { id: 'trebuchet', era: 2, branch: 'military', name: 'Требушет', desc: 'Дальний удар II поколения — Требушеты (нужно дерево), осада +20%', cost: 1440, unitGen: { cls: 'ranged', gen: 2 }, mods: { siegeSpeed: 0.2 } },
  { id: 'guilds', era: 2, branch: 'economy', name: 'Гильдии', desc: '+20% производства, +1 провинция осваивается одновременно', cost: 1320, mods: { production: 0.2 } },
  { id: 'banking', era: 2, branch: 'economy', name: 'Банковское дело', desc: '+20% золота', cost: 1560, req: ['guilds'], mods: { gold: 0.2 } },
  { id: 'monasteries', era: 2, branch: 'society', name: 'Монастыри', desc: '+25% науки', cost: 1320, mods: { science: 0.25 } },
  { id: 'castles', era: 2, branch: 'society', name: 'Замки', desc: '+15% обороны всех войск', cost: 1500, mods: { defense: 0.15 } },
  { id: 'feudalism', era: 2, branch: 'state', name: 'Феодализм', desc: '+30% людских ресурсов, обучение на 25% быстрее', cost: 1440, mods: { manpower: 0.3, trainSpeed: 0.25 } },
  { id: 'heredity', era: 2, branch: 'state', name: 'Наследственная власть', desc: 'Наследственная монархия: наследник, воспитание, династия', cost: 1560, req: ['feudalism'], feature: 'ruler' },

  // ---------- Эпоха III: Порох ----------
  { id: 'gunpowder', era: 3, branch: 'military', name: 'Порох', desc: 'Пехота III — Мушкетёры: железо больше не нужно; Терции. Лучники устаревают — перевооружение переводит их в пехоту', cost: 3400, unitGen: { cls: 'inf', gen: 3 }, alsoGen: [{ cls: 'pike', gen: 3 }] },
  { id: 'cannons', era: 3, branch: 'military', name: 'Литьё пушек', desc: 'Дальний удар III — Пушки (нужно железо), осада +30%', cost: 3600, req: ['gunpowder'], unitGen: { cls: 'ranged', gen: 3 }, mods: { siegeSpeed: 0.3 } },
  { id: 'cuirassiers', era: 3, branch: 'military', name: 'Кирасиры', desc: 'Конница III — Кирасиры', cost: 3600, req: ['gunpowder'], unitGen: { cls: 'cav', gen: 3 } },
  { id: 'bastions', era: 3, branch: 'military', name: 'Бастионы', desc: '+10% обороны, Стены → Крепость', cost: 3400, mods: { defense: 0.1 }, building: 'fortress' },
  { id: 'manufactory', era: 3, branch: 'economy', name: 'Мануфактуры', desc: '+25% производства', cost: 3200, mods: { production: 0.25 } },
  { id: 'jointstock', era: 3, branch: 'economy', name: 'Акционерные компании', desc: '+20% золота, Рынок → Биржа', cost: 3600, req: ['manufactory'], mods: { gold: 0.2 }, building: 'exchange' },
  { id: 'printing', era: 3, branch: 'society', name: 'Книгопечатание', desc: '+25% науки, Библиотека → Университет', cost: 3200, mods: { science: 0.25 }, building: 'university' },
  { id: 'medicine', era: 3, branch: 'society', name: 'Медицина', desc: '+25% людских ресурсов, мораль восстанавливается на 25% быстрее', cost: 3400, mods: { manpower: 0.25, morale: 0.25 } },
  { id: 'absolutism', era: 3, branch: 'state', name: 'Абсолютизм', desc: '−15% содержания армий, +1 слот в столице', cost: 3400, mods: { upkeep: -0.15, capitalSlots: 1 } },
  { id: 'standing_army', era: 3, branch: 'state', name: 'Регулярная армия', desc: 'Обучение на 30% быстрее, Казармы → Военная академия', cost: 3600, req: ['absolutism'], mods: { trainSpeed: 0.3 }, building: 'academy' },

  { id: 'colonization', era: 3, branch: 'economy', name: 'Колонизация', desc: 'Колонии на дальних ничейных землях (армией): 50% золота и производства, без людских ресурсов; +1 провинция осваивается одновременно', cost: 3300 },
  { id: 'galleons', era: 3, branch: 'military', name: 'Галеоны', desc: 'Флот III: Галеоны и Фрегаты (нужно дерево), Флейты', cost: 3500, shipGen: 3 },

  // ---------- Эпоха IV: Индустриальная ----------
  { id: 'rifles', era: 4, branch: 'military', name: 'Нарезное оружие', desc: 'Пехота IV — Стрелки; Пулемётные команды против конницы', cost: 7600, unitGen: { cls: 'inf', gen: 4 }, alsoGen: [{ cls: 'pike', gen: 4 }] },
  { id: 'mountain_troops', era: 4, branch: 'military', name: 'Горные войска', desc: 'Горные стрелки: сильнее в холмах и горах, не вязнут там на марше', cost: 7600, req: ['rifles'], unitGen: { cls: 'mountain', gen: 1 } },
  { id: 'carbines', era: 4, branch: 'military', name: 'Кавалерийские карабины', desc: 'Конница IV — Драгуны', cost: 7800, req: ['rifles'], unitGen: { cls: 'cav', gen: 4 } },
  { id: 'rifled_artillery', era: 4, branch: 'military', name: 'Нарезная артиллерия', desc: 'Дальний удар IV — Артиллерия, осада +30%', cost: 8000, req: ['rifles'], unitGen: { cls: 'ranged', gen: 4 }, mods: { siegeSpeed: 0.3 } },
  { id: 'railways', era: 4, branch: 'military', name: 'Железные дороги', desc: 'Армии на 25% быстрее', cost: 7800, mods: { speed: 0.25 } },
  { id: 'steam', era: 4, branch: 'economy', name: 'Паровая машина', desc: '+30% производства, Мастерские → Фабрика', cost: 7400, mods: { production: 0.3 }, building: 'factory' },
  { id: 'steamships', era: 4, branch: 'economy', name: 'Пароходы', desc: '+30% золота прибрежных городов, Гавань → Морской порт', cost: 7600, req: ['steam'], mods: { coastal: 0.3 }, building: 'port' },
  { id: 'education', era: 4, branch: 'society', name: 'Всеобщее образование', desc: '+30% науки', cost: 7400, mods: { science: 0.3 } },
  { id: 'urbanization', era: 4, branch: 'society', name: 'Урбанизация', desc: '+1 слот построек во всех городах, +15% золота', cost: 8000, req: ['education'], mods: { citySlots: 1, gold: 0.15 } },
  { id: 'conscription', era: 4, branch: 'state', name: 'Всеобщая воинская повинность', desc: '+50% людских ресурсов', cost: 7400, mods: { manpower: 0.5 } },
  { id: 'nationalism', era: 4, branch: 'state', name: 'Национализм', desc: 'Мораль восстанавливается на 30% быстрее, +10% обороны', cost: 7800, req: ['conscription'], mods: { morale: 0.3, defense: 0.1 } },

  { id: 'balloons', era: 4, branch: 'military', name: 'Воздухоплавание', desc: 'Авиация I — Аэростаты: разведка и корректировка огня; открывает Аэродром', cost: 7400, airGen: 1, building: 'airfield' },
  { id: 'ironclads', era: 4, branch: 'military', name: 'Броненосцы', desc: 'Флот IV: Броненосцы и Крейсеры (нужно железо), Пароходы; первые подводные лодки', cost: 7800, req: ['steam'], shipGen: 4 },
  { id: 'constitution', era: 4, branch: 'state', name: 'Конституция', desc: 'Можно сменить форму правления: республика или диктатура', cost: 7600, req: ['nationalism'], feature: 'constitution' },

  // ---------- Эпоха V: Мировые войны ----------
  { id: 'machineguns', era: 5, branch: 'military', name: 'Пулемёты', desc: 'Пехота V — Пехота, +10% защиты пехоты; Противотанковые пушки (нужно железо); Горные егеря (если изучены горные войска)', cost: 16000, unitGen: { cls: 'inf', gen: 5 }, alsoGen: [{ cls: 'pike', gen: 5 }, { cls: 'mountain', gen: 2, ifOpen: true }], mods: { infDefense: 0.1 } },
  { id: 'tanks', era: 5, branch: 'military', name: 'Танки', desc: 'Броня V — Танки (нужна нефть, без неё — Драгуны)', cost: 17000, req: ['machineguns'], unitGen: { cls: 'cav', gen: 5 } },
  { id: 'aviation', era: 5, branch: 'military', name: 'Авиация', desc: 'Авиация II — Бипланы и бомбардировщики, открывает Аэродром; Дальний удар V — Тяжёлая артиллерия (нужна нефть, без неё — Артиллерия)', cost: 17000, unitGen: { cls: 'ranged', gen: 5 }, airGen: 2, building: 'airfield' },
  { id: 'nuclear', era: 5, branch: 'military', name: 'Ядерное оружие', desc: 'Боеголовки (600 зол. и 600 пр., год): удар по врагу — армии гибнут, город разрушен, земля заражена на 10 лет. Весь мир отвернётся', cost: 26000, req: ['aviation', 'research_inst'] },
  { id: 'airborne', era: 5, branch: 'military', name: 'Воздушно-десантные войска', desc: 'Десант I — Парашютисты: выброска с аэродрома в радиусе авиации', cost: 17500, req: ['aviation'], unitGen: { cls: 'para', gen: 1 } },
  { id: 'trenches', era: 5, branch: 'military', name: 'Окопная война', desc: '+15% обороны, Крепость → Укрепрайон', cost: 16000, mods: { defense: 0.15 }, building: 'fortline' },
  { id: 'assembly', era: 5, branch: 'economy', name: 'Конвейер', desc: '+30% производства', cost: 15500, mods: { production: 0.3 } },
  { id: 'electricity', era: 5, branch: 'economy', name: 'Электрификация', desc: '+20% золота, +10% науки', cost: 16500, req: ['assembly'], mods: { gold: 0.2, science: 0.1 } },
  { id: 'research_inst', era: 5, branch: 'society', name: 'Научные институты', desc: '+20% науки, Университет → НИИ', cost: 15500, mods: { science: 0.2 }, building: 'institute' },
  { id: 'radio', era: 5, branch: 'society', name: 'Радио', desc: 'Мораль восстанавливается на 30% быстрее, +10% золота', cost: 16000, mods: { morale: 0.3, gold: 0.1 } },
  { id: 'total_war', era: 5, branch: 'state', name: 'Тотальная мобилизация', desc: '+50% людских ресурсов, обучение на 30% быстрее', cost: 16000, mods: { manpower: 0.5, trainSpeed: 0.3 } },
  { id: 'motorization', era: 5, branch: 'state', name: 'Моторизация', desc: 'Армии на 25% быстрее', cost: 16500, req: ['total_war'], mods: { speed: 0.25 } },

  { id: 'dreadnoughts', era: 5, branch: 'military', name: 'Линкоры', desc: 'Флот V: Линкоры (нужна нефть), Эсминцы, Подлодки; Авианосцы (нужна нефть)', cost: 16500, shipGen: 5 },

  // ---------- Эпоха VI: Современность ----------
  { id: 'mechanized', era: 6, branch: 'military', name: 'Механизированные войска', desc: 'Пехота VI — Мотопехота (нужна нефть, без неё — Пехота); ПТРК; Горный спецназ и ВДВ (если открыты)', cost: 33000, unitGen: { cls: 'inf', gen: 6 }, alsoGen: [{ cls: 'pike', gen: 6 }, { cls: 'mountain', gen: 3, ifOpen: true }, { cls: 'para', gen: 2, ifOpen: true }] },
  { id: 'composite', era: 6, branch: 'military', name: 'Композитная броня', desc: 'Броня VI — Основные танки (нужна нефть)', cost: 35000, req: ['mechanized'], unitGen: { cls: 'cav', gen: 6 } },
  { id: 'missiles', era: 6, branch: 'military', name: 'Ракеты и реактивная авиация', desc: 'Дальний удар VI — РСЗО; Авиация III — Реактивные самолёты (нужна нефть)', cost: 35000, unitGen: { cls: 'ranged', gen: 6 }, airGen: 3 },
  { id: 'satellites', era: 6, branch: 'military', name: 'Спутниковая разведка', desc: '+10% атаки всех войск; Авиация IV — Ударные дроны', cost: 34000, req: ['missiles'], mods: { infAttack: 0.1, cavAttack: 0.1, rangedAttack: 0.1 }, airGen: 4 },
  { id: 'computers', era: 6, branch: 'economy', name: 'Компьютеры', desc: '+30% науки, +10% производства', cost: 32000, mods: { science: 0.3, production: 0.1 } },
  { id: 'globalization', era: 6, branch: 'economy', name: 'Глобализация', desc: '+30% золота, +1 слот построек во всех городах', cost: 35000, req: ['computers'], mods: { gold: 0.3, citySlots: 1 } },
  { id: 'healthcare', era: 6, branch: 'society', name: 'Современная медицина', desc: '+30% людских ресурсов, мораль восстанавливается на 30% быстрее', cost: 33000, mods: { manpower: 0.3, morale: 0.3 } },
  { id: 'missile_fleet', era: 6, branch: 'military', name: 'Ракетный флот', desc: 'Флот VI: Ракетные крейсеры (нужна нефть), Фрегаты УРО, Атомные подлодки и авианосцы', cost: 34000, shipGen: 6 },
  { id: 'professional', era: 6, branch: 'state', name: 'Профессиональная армия', desc: '−25% содержания армий, +10% обороны', cost: 34000, mods: { upkeep: -0.25, defense: 0.1 } },
];

export const TECH_BY_ID = new Map(TECHS.map((t) => [t.id, t]));

/** Цена технологии для страны: большим странам наука даётся дороже (как в Civilization) */
export function techCost(t: TechDef, provinces: number): number {
  return Math.round(t.cost * (ERA_COST_MUL[t.era] ?? 1) * (1 + 0.01 * provinces));
}

/** Сумма модификаторов изученных технологий (без ресурсов) — общая для симуляции и интерфейса */
export function techMods(techs: string[]): Mods {
  const m: Mods = { ...ZERO_MODS };
  for (const id of techs) {
    const t = TECH_BY_ID.get(id);
    if (t?.mods) for (const [k, v] of Object.entries(t.mods)) m[k as keyof Mods] += v as number;
  }
  return m;
}

/** Поколение авиации по изученным технологиям (фаза 5) */
export function airGenFromTechs(techs: string[]): number {
  let g = 0;
  for (const id of techs) g = Math.max(g, TECH_BY_ID.get(id)?.airGen ?? 0);
  return g;
}

/**
 * Поколения веток страны по изученным технологиям (фаза 3): стартовые + unitGen/alsoGen.
 * ifOpen — только если ветка уже открыта другой технологией (горные егеря — после «Горных войск»).
 */
export function gensFromTechs(techs: readonly string[]): Record<UnitClass, number> {
  const gens = perClass((c) => UNIT_BRANCHES[c].startGen);
  const known = techs.map((id) => TECH_BY_ID.get(id)).filter((t): t is TechDef => !!t);
  for (const t of known) {
    if (t.unitGen) gens[t.unitGen.cls] = Math.max(gens[t.unitGen.cls], t.unitGen.gen);
    for (const x of t.alsoGen ?? []) if (!x.ifOpen) gens[x.cls] = Math.max(gens[x.cls], x.gen);
  }
  for (const t of known) for (const x of t.alsoGen ?? []) if (x.ifOpen && gens[x.cls] >= 1) gens[x.cls] = Math.max(gens[x.cls], x.gen);
  for (const c of UNIT_CLASSES) gens[c] = Math.min(gens[c], UNIT_BRANCHES[c].gens.length);
  return gens;
}

/** Подписи модификаторов для интерфейса (окно «Власть» и др.): «+20% науки» */
export const MOD_RU: Record<keyof Mods, string> = {
  gold: 'золота', production: 'производства', science: 'науки', manpower: 'людских ресурсов', rural: 'дохода сельских округ',
  coastal: 'золота прибрежных городов', upkeep: 'содержания армий', infAttack: 'атаки пехоты', infDefense: 'обороны пехоты',
  cavAttack: 'атаки конницы', rangedAttack: 'атаки стрелков', siegeSpeed: 'скорости осады', morale: 'восстановления морали',
  trainSpeed: 'скорости обучения', capitalSlots: 'мест в столице', defense: 'обороны', speed: 'скорости армий', citySlots: 'мест в городах',
};
/** Счётные модификаторы (места построек) — не проценты */
export const MOD_COUNT: (keyof Mods)[] = ['capitalSlots', 'citySlots'];
