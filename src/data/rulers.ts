// Правители (GDD §7): формы правления, архетипы, черты, имена, «великие правители».
import type { Mods } from './tech';

/** Форма правления. none — правителя ещё нет (открывается технологиями ветки «Государство») */
export type GovForm = 'none' | 'council' | 'chief' | 'monarchy' | 'republic' | 'dictatorship';
export type Archetype = 'conqueror' | 'reformer' | 'merchant' | 'tyrant' | 'diplomat';
export type HeirFocus = 'military' | 'economy' | 'diplomacy' | 'science';

export const GOV: Record<GovForm, { name: string; desc: string; tech?: string }> = {
  none: { name: 'Племенной уклад', desc: 'Правителя нет. Изучите «Государственность».' },
  council: { name: 'Совет старейшин', desc: '+5% золота и науки. Личного правителя нет — изучите «Единоначалие».', tech: 'statehood' },
  chief: { name: 'Власть вождей', desc: '+5% золота и науки, +10% людских ресурсов. Вожди сменяют друг друга, личного правителя нет — изучите «Наследственную власть».', tech: 'chiefdom' },
  monarchy: { name: 'Наследственная монархия', desc: 'Наследник, его воспитание и династия. Долгое правление укрепляет легитимность.', tech: 'heredity' },
  republic: { name: 'Республика', desc: 'Выборы каждые 8 лет из трёх кандидатов. Легитимность устойчива, +10% золота.', tech: 'constitution' },
  dictatorship: { name: 'Диктатура', desc: 'Правитель до смерти, +15% людских ресурсов и обучения, но легитимность медленно падает (до 35).', tech: 'constitution' },
};

export const ARCHETYPES: Record<Archetype, { name: string; desc: string; mods: Partial<Mods>; opinion?: number; legitimacy?: number }> = {
  conqueror: { name: 'Завоеватель', desc: '+10% атаки всех войск, мораль восстанавливается на 20% быстрее', mods: { infAttack: 0.1, cavAttack: 0.1, rangedAttack: 0.1, morale: 0.2 } },
  reformer: { name: 'Реформатор', desc: '+20% науки', mods: { science: 0.2 } },
  merchant: { name: 'Купец', desc: '+20% золота', mods: { gold: 0.2 } },
  tyrant: { name: 'Тиран', desc: '+25% людских ресурсов, обучение на 20% быстрее; −10 к мнению других, легитимность −2 в год', mods: { manpower: 0.25, trainSpeed: 0.2 }, opinion: -10, legitimacy: -2 },
  diplomat: { name: 'Дипломат', desc: '+15 к мнению всех стран о нас', mods: {}, opinion: 15 },
};

export interface TraitDef {
  name: string;
  desc: string;
  good: boolean;
  mods?: Partial<Mods>;
  /** бонус армии, которой правитель командует лично */
  lead?: number;
  opinion?: number;
  legitimacy?: number; // в год
  /** множитель риска смерти */
  death?: number;
}

export const TRAITS: Record<string, TraitDef> = {
  brave: { name: 'Храбрый', desc: '+15% армии под личным командованием', good: true, lead: 0.15 },
  general: { name: 'Полководец', desc: '+25% армии под личным командованием', good: true, lead: 0.25 },
  wise: { name: 'Мудрый', desc: '+10% науки', good: true, mods: { science: 0.1 } },
  builder: { name: 'Строитель', desc: '+15% производства', good: true, mods: { production: 0.15 } },
  charismatic: { name: 'Харизматичный', desc: 'Легитимность +2 в год, +5 к мнению других', good: true, legitimacy: 2, opinion: 5 },
  just: { name: 'Справедливый', desc: 'Легитимность +1 в год, −10% содержания армий', good: true, legitimacy: 1, mods: { upkeep: -0.1 } },
  strong: { name: 'Крепкий', desc: 'Живёт дольше', good: true, death: 0.5 },
  greedy: { name: 'Жадный', desc: '+10% золота, −5 к мнению других', good: false, mods: { gold: 0.1 }, opinion: -5 },
  cruel: { name: 'Жестокий', desc: '+10% людских ресурсов, легитимность −1 в год', good: false, mods: { manpower: 0.1 }, legitimacy: -1 },
  coward: { name: 'Трусливый', desc: '−10% армии под личным командованием, мораль −10%', good: false, lead: -0.1, mods: { morale: -0.1 } },
  spendthrift: { name: 'Расточитель', desc: '−10% золота', good: false, mods: { gold: -0.1 } },
  lazy: { name: 'Ленивый', desc: '−10% науки и производства', good: false, mods: { science: -0.1, production: -0.1 } },
  sickly: { name: 'Болезненный', desc: 'Риск смерти выше', good: false, death: 2.5 },
};

/** Какой архетип даёт воспитание наследника */
export const FOCUS: Record<HeirFocus, { name: string; archetype: Archetype; trait: string }> = {
  military: { name: 'Военное дело', archetype: 'conqueror', trait: 'general' },
  economy: { name: 'Хозяйство', archetype: 'merchant', trait: 'builder' },
  diplomacy: { name: 'Дипломатия', archetype: 'diplomat', trait: 'charismatic' },
  science: { name: 'Науки', archetype: 'reformer', trait: 'wise' },
};

export const RULER = {
  /** базовая прибавка к атаке армии под личным командованием */
  leadBase: 0.1,
  /** шанс гибели правителя в проигранном бою / при разгроме армии */
  battleDeath: 0.15,
  destroyedDeath: 0.5,
  /** выборы в республике, игровых лет */
  electionYears: 8,
  /** ниже — смута: −25% дохода, раз в год может отпасть дальняя провинция */
  unrest: 20,
  /** легитимность при смене правителя */
  successionNoHeir: -25,
  successionHeir: 5,
  /** шанс «великого правителя» при смене */
  greatChance: 0.04,
  /** бонус совета старейшин */
  council: { gold: 0.05, science: 0.05 } as Partial<Mods>,
  /** «Власть вождей» — безликая, как совет (решение 2026-11-19: живые правители — с монархии) */
  chief: { gold: 0.05, science: 0.05, manpower: 0.1 } as Partial<Mods>,
  /** «Укрепить власть» (2026-12-08): дары знати и народу за золото — +легитимность, не чаще раза в N лет */
  bolster: { legit: 15, years: 5, base: 30, incomeShare: 0.5 },
  /** диктатура теряет легитимность, пока она выше этого уровня (раньше — бесконечно, и диктатуры навсегда уходили в смуту) */
  dictatorFloor: 35,
};

/** Цена «Укрепить власть»: 30 золота + полгода дохода */
export const bolsterCost = (c: { income: { gold: number } }) => Math.round(RULER.bolster.base + RULER.bolster.incomeShare * Math.max(0, c.income.gold));

/** Через сколько тиков снова можно «Укрепить власть» (0 — можно сейчас) */
export const bolsterWait = (c: { bolsterAt?: number }, tick: number, ticksPerYear: number) =>
  c.bolsterAt === undefined ? 0 : Math.max(0, c.bolsterAt + RULER.bolster.years * ticksPerYear - tick);

/** Годовое изменение легитимности по причинам — одна формула для симуляции и окна «Власть» */
export function legitimacyTrend(c: { gov: GovForm; legitimacy: number; ruler: { archetype: Archetype; traits: string[]; since: number } | null }, tick: number, ticksPerYear: number): { total: number; parts: { name: string; v: number }[] } {
  const parts: { name: string; v: number }[] = [];
  const r = c.ruler;
  if (!r || !hasPerson(c.gov)) return { total: 0, parts };
  const L = c.legitimacy;
  const arch = ARCHETYPES[r.archetype];
  if (arch.legitimacy) parts.push({ name: arch.name, v: arch.legitimacy });
  for (const t of r.traits) if (TRAITS[t]?.legitimacy) parts.push({ name: TRAITS[t].name, v: TRAITS[t].legitimacy! });
  const reign = (tick - r.since) / ticksPerYear;
  if (c.gov === 'monarchy') parts.push(reign > 10 ? { name: 'Долгое правление', v: 1.5 } : { name: 'Монархия', v: 0.5 });
  if (c.gov === 'republic' && L < 70) parts.push({ name: 'Республика: власть от выборов', v: 3 });
  if (c.gov === 'dictatorship' && L > RULER.dictatorFloor) parts.push({ name: 'Диктатура держится на силе', v: -1 });
  if (L < 50) parts.push({ name: 'Страсти утихают', v: 0.5 });
  if (L < RULER.unrest) parts.push({ name: 'Смута выдыхается', v: 1.5 });
  return { total: parts.reduce((s, p) => s + p.v, 0), parts };
}

/** Шанс смерти правителя в следующем году (старость, черты) */
export function deathChance(r: { age: number; traits: string[] }): number {
  const age = r.age + 1;
  const mul = r.traits.reduce((s, t) => s * (TRAITS[t]?.death ?? 1), 1);
  return Math.min(1, (age < 35 ? 0.004 : Math.min(0.6, 0.004 + ((age - 35) / 45) ** 2 * 0.35)) * mul);
}

/** Есть ли у формы правления живой правитель (возраст, черты, наследник). Совет и вожди — безликие. */
export const hasPerson = (g: GovForm) => g !== 'none' && g !== 'council' && g !== 'chief';

/** Культуры имён по странам */
const CULTURE: Record<string, string> = {
  rome: 'latin', carthage: 'punic', numidia: 'punic', macedon: 'greek', egypt: 'greek', seleucid: 'greek', pontus: 'greek',
  thrace: 'thracian', illyria: 'thracian', dacians: 'thracian', gauls: 'celtic', iberians: 'celtic', germans: 'germanic',
  armenia: 'persian', scythians: 'steppe', sarmatians: 'steppe', massagetae: 'steppe', xiongnu: 'steppe', yuezhi: 'steppe',
  kush: 'african', saba: 'african', maurya: 'indian', kalinga: 'indian', tamil: 'indian', lanka: 'indian',
  qin: 'chinese', chu: 'chinese', qi: 'chinese', zhao: 'chinese', yan: 'chinese', wei: 'chinese', gojoseon: 'chinese', dian: 'chinese',
  // сценарии 1100 и 1914 г. (tools/mapgen/scenarios.ts)
  byzantium: 'byzantine', greece: 'byzantine', hre: 'german', germany: 'german', austria: 'german', switzerland: 'german',
  papal: 'italian', sicily: 'italian', venice: 'italian', italy: 'italian',
  france: 'french', belgium: 'french', england: 'english', scotland: 'english', ireland: 'english', uk: 'english',
  usa: 'english', canada: 'english', australia: 'english', southafrica: 'english', liberia: 'english', jerusalem: 'french',
  castile: 'iberian', aragon: 'iberian', portugal: 'iberian', spain: 'iberian', mexico: 'iberian', brazil: 'iberian', argentina: 'iberian',
  chile: 'iberian', peru: 'iberian', colombia: 'iberian', venezuela: 'iberian', bolivia: 'iberian',
  denmark: 'nordic', norway: 'nordic', sweden: 'nordic', netherlands: 'nordic',
  rus: 'slavic', russia: 'slavic', poland: 'slavic', serbia: 'slavic', bulgaria: 'slavic', hungary: 'slavic', romania: 'slavic',
  almoravids: 'arabic', zirids: 'arabic', fatimids: 'arabic', nejd: 'arabic', oman: 'arabic',
  seljuks: 'turkic', rum: 'turkic', ottoman: 'turkic', ghaznavids: 'turkic', karakhanids: 'turkic', cumans: 'turkic', kipchaks: 'turkic', bulgars: 'turkic', uyghurs: 'turkic',
  persia: 'persian', afghanistan: 'persian', georgia: 'persian', mongols: 'steppe', mongolia: 'steppe', tibet: 'steppe',
  chola: 'indian', chalukya: 'indian', pala: 'indian', rajputs: 'indian', pagan: 'indian', khmer: 'indian', srivijaya: 'indian', siam: 'indian',
  song: 'chinese', liao: 'chinese', xia: 'chinese', dali: 'chinese', china: 'chinese', daiviet: 'chinese', goryeo: 'chinese',
  japan: 'japanese', ghana: 'african', kanem: 'african', makuria: 'african', zagwe: 'african', ethiopia: 'african',
  toltecs: 'american', maya: 'american', cahokia: 'american', chimu: 'american',
};

const NAMES: Record<string, { first: string[]; dyn: string[] }> = {
  latin: { first: ['Луций', 'Гай', 'Марк', 'Публий', 'Квинт', 'Тиберий', 'Гней', 'Секст', 'Авл', 'Децим', 'Тит', 'Сервий'], dyn: ['Корнелии', 'Клавдии', 'Юлии', 'Фабии', 'Валерии', 'Эмилии', 'Семпронии'] },
  punic: { first: ['Гамилькар', 'Ганнон', 'Гасдрубал', 'Магон', 'Бомилькар', 'Масинисса', 'Адгербал', 'Гиемпсал'], dyn: ['Баркиды', 'Магониды', 'Ганнониды'] },
  greek: { first: ['Антигон', 'Птолемей', 'Селевк', 'Деметрий', 'Филипп', 'Антиох', 'Митридат', 'Лисимах', 'Пердикка', 'Фарнак'], dyn: ['Антигониды', 'Птолемеи', 'Селевкиды', 'Митридатиды'] },
  thracian: { first: ['Котис', 'Севт', 'Буребиста', 'Агрон', 'Гентий', 'Дромихет', 'Реметалк'], dyn: ['Одрисы', 'Ардиеи'] },
  celtic: { first: ['Бренн', 'Амбиорикс', 'Дивициак', 'Луэрн', 'Битуит', 'Катамантолед', 'Индибил'], dyn: ['Арверны', 'Эдуи', 'Илергеты'] },
  germanic: { first: ['Ариовист', 'Бойорикс', 'Тевтобод', 'Маробод', 'Сегимер'], dyn: ['Херуски', 'Свевы'] },
  persian: { first: ['Арташес', 'Тигран', 'Арсам', 'Ерванд', 'Вагарш'], dyn: ['Арташесиды', 'Ервандиды'] },
  steppe: { first: ['Тоумань', 'Модэ', 'Иланг', 'Скилур', 'Палак', 'Атей', 'Гатал', 'Кидара'], dyn: ['Люаньди', 'Палакиды', 'Скилуриды'] },
  african: { first: ['Аркамани', 'Таниидамани', 'Карибаил', 'Яфаш', 'Аманиренас'], dyn: ['Мероиты', 'Хамданиды'] },
  indian: { first: ['Бимбисара', 'Дашаратха', 'Сампрати', 'Кхаравела', 'Девадатта', 'Элара', 'Пушьямитра', 'Чандра'], dyn: ['Маурьи', 'Шунги', 'Чеди', 'Чола'] },
  chinese: { first: ['Ин Чжэн', 'Сюн Хуай', 'Тянь Цзянь', 'Чжао Цзя', 'Цзи Си', 'Вэй Цзя', 'Чжуан Цяо', 'Лю Бан', 'Сян Юй'], dyn: ['Ин', 'Сюн', 'Тянь', 'Чжао', 'Цзи'] },
  byzantine: { first: ['Алексей', 'Иоанн', 'Мануил', 'Константин', 'Василий', 'Михаил', 'Никифор', 'Андроник', 'Георгий'], dyn: ['Комнины', 'Дуки', 'Ангелы', 'Палеологи', 'Ласкарисы'] },
  german: { first: ['Генрих', 'Фридрих', 'Оттон', 'Конрад', 'Лотарь', 'Вильгельм', 'Карл', 'Людвиг', 'Франц'], dyn: ['Салии', 'Гогенштауфены', 'Габсбурги', 'Гогенцоллерны', 'Виттельсбахи'] },
  italian: { first: ['Рожер', 'Джованни', 'Пьетро', 'Витторио', 'Умберто', 'Энрико', 'Доменико', 'Лоренцо', 'Паскаль'], dyn: ['Отвили', 'Савойские', 'Медичи', 'Дандоло'] },
  french: { first: ['Людовик', 'Филипп', 'Генрих', 'Карл', 'Гуго', 'Балдуин', 'Готфрид', 'Раймунд', 'Жан'], dyn: ['Капетинги', 'Валуа', 'Бурбоны', 'Бонапарты', 'Буйонские'] },
  english: { first: ['Вильгельм', 'Генрих', 'Эдуард', 'Ричард', 'Джон', 'Георг', 'Дэвид', 'Малкольм', 'Томас'], dyn: ['Нормандская', 'Плантагенеты', 'Тюдоры', 'Стюарты', 'Виндзоры'] },
  iberian: { first: ['Альфонсо', 'Фердинанд', 'Санчо', 'Педру', 'Хуан', 'Мануэл', 'Диего', 'Хосе', 'Энрике'], dyn: ['Хименесы', 'Бургундская', 'Трастамара', 'Браганса', 'Бурбоны'] },
  nordic: { first: ['Эрик', 'Олаф', 'Кнут', 'Харальд', 'Магнус', 'Густав', 'Кристиан', 'Хокон', 'Вильгельм'], dyn: ['Эстридсены', 'Инглинги', 'Ваза', 'Ольденбурги', 'Оранские'] },
  slavic: { first: ['Владимир', 'Святослав', 'Ярослав', 'Мстислав', 'Болеслав', 'Александр', 'Николай', 'Пётр', 'Иван'], dyn: ['Рюриковичи', 'Пясты', 'Романовы', 'Арпады', 'Карагеоргиевичи'] },
  arabic: { first: ['Юсуф', 'Али', 'Тамим', 'Мустали', 'Абдалла', 'Хасан', 'Мухаммед', 'Фейсал', 'Саид'], dyn: ['Альморавиды', 'Зириды', 'Фатимиды', 'Сауды', 'Аль Саид'] },
  turkic: { first: ['Малик-шах', 'Кылыч-Арслан', 'Санджар', 'Махмуд', 'Мехмед', 'Сулейман', 'Абдул-Хамид', 'Боняк', 'Кончак'], dyn: ['Сельджукиды', 'Газневиды', 'Караханиды', 'Османы', 'Шаруканиды'] },
  japanese: { first: ['Хорикава', 'Тоба', 'Сиракава', 'Ёсихито', 'Мацухито', 'Киёмори', 'Ёритомо', 'Иэясу'], dyn: ['Ямато', 'Фудзивара', 'Тайра', 'Минамото', 'Токугава'] },
  american: { first: ['Топильцин', 'Кецалькоатль', 'Кукулькан', 'Такаинамо', 'Минчанкаман', 'Уэмак'], dyn: ['Тольтеки', 'Ица', 'Кокомы'] },
};

/** «Великие правители» — отсылки к историческим фигурам (не обязательно достоверно) */
export const GREATS: Record<string, { name: string; archetype: Archetype; traits: string[]; eras?: [number, number] }[]> = {
  rome: [{ name: 'Сципион Африканский', archetype: 'conqueror', traits: ['general', 'charismatic'] }, { name: 'Гай Юлий Цезарь', archetype: 'conqueror', traits: ['general', 'charismatic', 'brave'] }, { name: 'Октавиан Август', archetype: 'reformer', traits: ['wise', 'just', 'builder'] }],
  carthage: [{ name: 'Ганнибал Барка', archetype: 'conqueror', traits: ['general', 'brave'] }],
  macedon: [{ name: 'Филипп V', archetype: 'conqueror', traits: ['general', 'cruel'] }],
  egypt: [{ name: 'Клеопатра VII', archetype: 'diplomat', traits: ['charismatic', 'wise'] }],
  seleucid: [{ name: 'Антиох III Великий', archetype: 'conqueror', traits: ['general', 'charismatic'] }],
  pontus: [{ name: 'Митридат VI Евпатор', archetype: 'conqueror', traits: ['general', 'strong', 'cruel'] }],
  numidia: [{ name: 'Масинисса', archetype: 'conqueror', traits: ['general', 'strong'] }],
  gauls: [{ name: 'Верцингеториг', archetype: 'conqueror', traits: ['general', 'charismatic'] }],
  dacians: [{ name: 'Буребиста', archetype: 'reformer', traits: ['charismatic', 'builder'] }],
  armenia: [{ name: 'Тигран Великий', archetype: 'conqueror', traits: ['general', 'builder'] }],
  maurya: [{ name: 'Ашока', archetype: 'diplomat', traits: ['just', 'wise', 'charismatic'] }],
  kalinga: [{ name: 'Кхаравела', archetype: 'conqueror', traits: ['general', 'builder'] }],
  qin: [{ name: 'Цинь Шихуанди', archetype: 'tyrant', traits: ['builder', 'cruel', 'general'] }],
  xiongnu: [{ name: 'Модэ-шаньюй', archetype: 'conqueror', traits: ['general', 'cruel', 'brave'] }],
  chu: [{ name: 'Сян Юй', archetype: 'conqueror', traits: ['brave', 'general', 'cruel'] }],
  // 1100 и 1914 г. (eras — в какие эпохи страны правитель может появиться)
  byzantium: [{ name: 'Алексей I Комнин', archetype: 'diplomat', traits: ['wise', 'general'], eras: [2, 3] }],
  hre: [{ name: 'Фридрих Барбаросса', archetype: 'conqueror', traits: ['general', 'brave', 'charismatic'], eras: [2, 3] }],
  england: [{ name: 'Генрих II Плантагенет', archetype: 'reformer', traits: ['just', 'builder'], eras: [2, 3] }],
  seljuks: [{ name: 'Санджар', archetype: 'conqueror', traits: ['general', 'strong'], eras: [2, 3] }],
  song: [{ name: 'Хуэй-цзун', archetype: 'reformer', traits: ['wise', 'builder'], eras: [2, 3] }],
  rus: [{ name: 'Владимир Мономах', archetype: 'diplomat', traits: ['wise', 'just', 'brave'], eras: [2, 3] }],
  germany: [{ name: 'Отто фон Бисмарк', archetype: 'diplomat', traits: ['wise', 'charismatic'], eras: [4, 6] }],
  uk: [{ name: 'Уинстон Черчилль', archetype: 'conqueror', traits: ['charismatic', 'brave'], eras: [5, 6] }],
  usa: [{ name: 'Теодор Рузвельт', archetype: 'reformer', traits: ['charismatic', 'brave', 'builder'], eras: [4, 6] }],
  france: [{ name: 'Жорж Клемансо', archetype: 'conqueror', traits: ['strong', 'charismatic'], eras: [5, 6] }],
};

export function cultureOf(country: string): { first: string[]; dyn: string[] } {
  return NAMES[CULTURE[country] ?? 'latin'] ?? NAMES.latin;
}

/** Суммарный эффект правителя: архетип + черты */
export function rulerMods(archetype: Archetype | null, traits: string[]): Partial<Mods> {
  const out: Partial<Mods> = {};
  const add = (m?: Partial<Mods>) => { for (const [k, v] of Object.entries(m ?? {})) out[k as keyof Mods] = (out[k as keyof Mods] ?? 0) + (v as number); };
  if (archetype) add(ARCHETYPES[archetype].mods);
  for (const t of traits) add(TRAITS[t]?.mods);
  return out;
}
