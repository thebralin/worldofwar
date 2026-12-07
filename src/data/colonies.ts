// Колонизация (решения владельца 2026-11-19 и 2026-11-20).
// Освоение — ничейная земля рядом со своими: без войск, через очередь, платится постепенно (2026-11-20).
// Колония — ничейная земля далеко от своих (например, за морем): закладывает армия, отдельный статус.
// Колония со временем становится своей землёй; в колониях можно нанимать колониальную пехоту.

/** Доля золота и производства колонии; людских ресурсов колония не даёт */
export const COLONY_INCOME = 0.5;

export const COLONIZE = {
  // ---- освоение без войск (очередь) ----
  /** тиков на освоение одной провинции */
  ticks: 24,
  /** цена освоения: золото = gold + goldPerProvince × число провинций страны; люди — manpower. Списывается по тикам */
  gold: 15,
  goldPerProvince: 0.5,
  manpower: 150,
  /** сколько провинций осваивается одновременно: 1 + технологии */
  slotTechs: ['guilds', 'colonization'] as string[],
  /** длина очереди освоения у страны */
  maxQueue: 30,
  // ---- колонии армией ----
  /** технология, открывающая колонии на дальних землях */
  colonyTech: 'colonization',
  colonyTicksMul: 2,
  /** цена колонии (−30% к прежней 120 + 1/пров., 800 чел.) */
  colonyGold: 84,
  colonyGoldPerProvince: 0.7,
  colonyManpower: 560,
  /** угроза за колонию меньше, чем за расширение */
  colonyThreat: 0.2,
  // ---- колония → своя земля ----
  /** лет до превращения колонии в свою землю при связи с метрополией по суше */
  integrateLinked: 30,
  /** лет без связи по суше (и нужна технология integrateTech) */
  integrateFar: 80,
  integrateTech: 'steamships',
  // ---- автопоселения ----
  /** освоенная провинция не ближе стольких шагов к своим городам получает поселение */
  settleDist: 3,
  /** тиков до появления поселения (как основание города, но бесплатно) */
  settleTicks: 144,
  // ---- колониальная пехота ----
  /** людей в одном колониальном отряде: сила ×0,6 от пехоты своего поколения */
  colonialMen: 600,
  /** доля цены обычной пехоты (золото и производство) */
  colonialCost: 0.5,
};

/** Цена освоения ничейной провинции страной с n провинциями (колония — дороже) */
export function colonizeCost(provinces: number, colony: boolean) {
  return colony
    ? { gold: Math.round(COLONIZE.colonyGold + COLONIZE.colonyGoldPerProvince * provinces), manpower: COLONIZE.colonyManpower }
    : { gold: Math.round(COLONIZE.gold + COLONIZE.goldPerProvince * provinces), manpower: COLONIZE.manpower };
}

/** Сколько провинций страна осваивает одновременно */
export function settleSlots(techs: string[]): number {
  return 1 + COLONIZE.slotTechs.filter((t) => techs.includes(t)).length;
}
