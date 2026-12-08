// Командование (решение 2026-11-19, по мотивам HOI4): мульти-выделение, корпуса, приказы, фронты, мобилизация.
// Корпус — группа армий с общим приказом. Приказ выполняется автоматически: корпус раз в несколько тиков
// раздаёт своим свободным армиям обычные приказы движения (те же, что даёт игрок), бои и осады идут как обычно.
// Работает над состоянием Simulation (как diplomacy.ts / naval.ts), чтобы ядро не разрасталось.
import { COMBAT, CORPS, MOBILIZE, PER_UNIT, emptyMen, foldRetired, perClass } from '../data/units';
import { UNIT_CLASSES, type Army, type Corps, type CorpsOrder, type UnitClass } from '../data/types';
import { totalMen } from './battle';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';
import { REBELS } from '../data/unrest';

/**
 * «Наша сторона»: мы и те, по чьей земле ходим свободно (союзники, вассалы, сюзерен).
 * Плейтест 4: фронт и стрелки можно вести и с земли союзника.
 */
function sideOf(sim: Simulation, owner: string): Set<string> {
  const out = new Set([owner, ...diplo.alliesOf(sim, owner), ...diplo.vassalsOf(sim, owner)]);
  const ov = diplo.overlordOf(sim, owner); if (ov) out.add(ov);
  return out;
}

/** Людей в одном отряде класса */
// людей в одном отряде ветки — PER_UNIT из data/units

// ---------------- вспомогательное ----------------
/** Армия существует (на суше или на борту флота) */
function armyExists(sim: Simulation, id: number): boolean {
  if (sim.armies.has(id)) return true;
  for (const f of sim.fleets.values()) if (f.cargo.some((a) => a.id === id)) return true;
  return false;
}

/** Корпус, в котором армия */
export function corpsOf(sim: Simulation, armyId: number): Corps | undefined {
  for (const k of sim.corps.values()) if (k.armies.includes(armyId)) return k;
  return undefined;
}

/** Сила армий: численность × мораль × опыт (как у ИИ) */
const strength = (list: Army[]) => list.reduce((s, a) => s + totalMen(a) * (0.5 + 0.5 * a.morale) * (1 + 0.1 * a.exp), 0);

/** Расстояние между провинциями на карте (с переходом через край карты) */
function dist(sim: Simulation, a: number, b: number): number {
  const p = sim.prov(a), q = sim.prov(b);
  let dx = Math.abs(p.x - q.x); dx = Math.min(dx, sim.map.width - dx);
  return Math.hypot(dx, p.y - q.y);
}

/**
 * Достижимость по суше для страны — те же правила, что у поиска пути армии без учёта вражеских армий
 * (`orderMove` → `findPath`): заливка проходимых провинций от места армии, своя на каждый вызов приказа.
 * Недостижимая цель заставляет поиск пути обойти до 6000 провинций; зачистка корпуса повторяла это сотни раз
 * за тик (обкатка: 1914, год 112 — тики по 300–700 мс). Отсеиваются только заведомо неудачные приказы,
 * ход игры не меняется.
 */
function reach(sim: Simulation, owner: string): (from: number, to: number) => boolean {
  const enter = new Map<number, boolean>();
  const can = (p: number) => { let v = enter.get(p); if (v === undefined) { v = sim.canEnter(owner, p); enter.set(p, v); } return v; };
  const floods = new Map<number, Set<number>>();
  return (from, to) => {
    if (from === to) return true;
    if (!can(to)) return false;
    let seen = floods.get(from);
    if (!seen) {
      seen = new Set([from]);
      const stack = [from];
      while (stack.length) for (const n of links(sim, stack.pop()!)) if (!seen.has(n) && can(n)) { seen.add(n); stack.push(n); }
      floods.set(from, seen);
    }
    return seen.has(to);
  };
}

const links = (sim: Simulation, pid: number) => { const p = sim.prov(pid); return (p.straits ? p.neighbors.concat(p.straits) : p.neighbors).filter((n) => n <= sim.map.landCount); };
/** Соседи только по суше, без проливов: линия фронта и наступление фронтом (решение 2026-11-20 — через пролив только ручным приказом) */
const landLinks = (sim: Simulation, pid: number) => sim.prov(pid).neighbors.filter((n) => n <= sim.map.landCount);

/** Свободна ли армия для приказов корпуса: не в бою, стоит, не идёт на соединение, нет свежего ручного приказа */
const free = (sim: Simulation, a: Army) => !a.inBattle && !a.path.length && !a.joinTo && !((a.manualUntil ?? 0) > sim.tick);

/** Запомнить значения функции провинции на время одного приказа: «угроза» точки линии считалась заново при
 *  каждом сравнении сортировки и каждый раз перебирала все армии мира (обкатка: поздние тики по 100+ мс) */
const memo = (f: (p: number) => number) => { const m = new Map<number, number>(); return (p: number) => { let v = m.get(p); if (v === undefined) { v = f(p); m.set(p, v); } return v; }; };
const hostileArmies = (sim: Simulation, country: string, pid: number) => sim.armiesAt(pid).filter((o) => sim.atWar(o.owner, country));

/** Своих армий страны: проверка, что все id — её армии на суше */
function ownArmies(sim: Simulation, country: string, ids: number[]): Army[] {
  const out: Army[] = [];
  for (const id of [...new Set(ids)]) { const a = sim.armies.get(id); if (a && a.owner === country) out.push(a); }
  return out;
}

function fail(sim: Simulation, country: string, reason: string) {
  sim.events.push({ kind: 'cannotRecruit', owner: country, reason });
  return false;
}

// ---------------- мульти-выделение ----------------
/** Ручной приказ группе армий: идти в провинцию (корпус не перебивает его CORPS.manualTicks тиков) */
export function moveMany(sim: Simulation, country: string, ids: number[], target: number) {
  for (const a of ownArmies(sim, country, ids)) {
    a.joinTo = undefined;
    if (sim.orderMove(country, a.id, target)) a.manualUntil = sim.tick + CORPS.manualTicks;
  }
}

export function stopMany(sim: Simulation, country: string, ids: number[]) {
  for (const a of ownArmies(sim, country, ids)) {
    if (a.inBattle) continue;
    a.path = []; a.progress = 0; a.joinTo = undefined; a.manualUntil = sim.tick + CORPS.manualTicks;
  }
}

/** Отметить ручной приказ одной армии (команды move/stop игрока) */
export function markManual(sim: Simulation, armyId: number) {
  const a = sim.armies.get(armyId);
  if (a) { a.manualUntil = sim.tick + CORPS.manualTicks; a.joinTo = undefined; }
}

/**
 * Объединить армии в одну: стоящие вместе сливаются сразу, остальные идут к самой большой
 * и сливаются с ней по прибытии (joinTo).
 */
export function mergeArmies(sim: Simulation, country: string, ids: number[]): boolean {
  const list = ownArmies(sim, country, ids).filter((a) => !a.inBattle);
  if (list.length < 2) return fail(sim, country, 'выберите хотя бы две свободные армии');
  const main = list.reduce((m, a) => (totalMen(a) > totalMen(m) ? a : m));
  main.path = []; main.progress = 0; main.joinTo = undefined;
  const here = list.filter((a) => a.province === main.province);
  const merged = sim.mergeList(here) ?? main;
  for (const a of list) {
    if (a.province === main.province) continue;
    a.joinTo = merged.id;
    if (!sim.orderMove(country, a.id, merged.province)) a.joinTo = undefined;
  }
  return true;
}

/** Ядро слило армии: корпус и правитель-командующий переходят к главной */
export function onMerged(sim: Simulation, main: Army, removed: number[]) {
  let target = corpsOf(sim, main.id);
  for (const id of removed) {
    const k = corpsOf(sim, id);
    if (!k) continue;
    k.armies = k.armies.filter((x) => x !== id);
    if (!target) { target = k; k.armies.push(main.id); }
  }
  for (const a of sim.armies.values()) if (a.joinTo && removed.includes(a.joinTo)) a.joinTo = main.id;
  for (const c of sim.countries.values()) if (c.ruler && removed.includes(c.ruler.army)) c.ruler.army = main.id;
}

/** Армию разделили: отделённая часть остаётся в корпусе */
export function onSplit(sim: Simulation, fromId: number, newId: number) {
  const k = corpsOf(sim, fromId);
  if (k) k.armies.push(newId);
}

// ---------------- корпуса: команды ----------------
function corpsName(sim: Simulation, owner: string): string {
  const n = (sim.corpsCounter.get(owner) ?? 0) + 1;
  sim.corpsCounter.set(owner, n);
  return `${n}-й корпус`;
}

/** Состав армий в отрядах (для шаблона) */
function unitsOf(list: Army[]): Record<UnitClass, number> {
  const u = emptyMen();
  for (const a of list) for (const c of UNIT_CLASSES) u[c] += a.men[c] / PER_UNIT[c];
  return u;
}

function detach(sim: Simulation, ids: number[]) {
  for (const k of sim.corps.values()) k.armies = k.armies.filter((x) => !ids.includes(x));
}

export function createCorps(sim: Simulation, country: string, ids: number[]): Corps | null {
  const list = ownArmies(sim, country, ids);
  if (!list.length) { fail(sim, country, 'выберите свои армии'); return null; }
  detach(sim, list.map((a) => a.id));
  const u = unitsOf(list);
  const k: Corps = {
    id: sim.nextCorpsId++, owner: country, name: corpsName(sim, country), armies: list.map((a) => a.id),
    order: { kind: 'none' }, mobilize: false,
    template: perClass((c) => Math.round(u[c])),
  };
  sim.corps.set(k.id, k);
  return k;
}

function myCorps(sim: Simulation, country: string, id: number): Corps | null {
  const k = sim.corps.get(id);
  return k && k.owner === country ? k : null;
}

export function corpsAdd(sim: Simulation, country: string, id: number, ids: number[]) {
  const k = myCorps(sim, country, id);
  if (!k) return;
  const list = ownArmies(sim, country, ids).map((a) => a.id);
  detach(sim, list);
  k.armies.push(...list);
}

export function corpsRemove(sim: Simulation, country: string, ids: number[]) {
  detach(sim, ownArmies(sim, country, ids).map((a) => a.id));
}

export function disbandCorps(sim: Simulation, country: string, id: number) {
  if (myCorps(sim, country, id)) sim.corps.delete(id);
}

export function renameCorps(sim: Simulation, country: string, id: number, name: string) {
  const k = myCorps(sim, country, id);
  if (k && name.trim()) k.name = name.trim().slice(0, 32);
}

export function setTemplate(sim: Simulation, country: string, id: number, template: Record<UnitClass, number>, mobilize: boolean) {
  const k = myCorps(sim, country, id);
  if (!k) return;
  for (const c of UNIT_CLASSES) k.template[c] = Math.max(0, Math.min(200, Math.round(template[c] ?? 0)));
  k.mobilize = mobilize;
  k.note = undefined;
}

/** Своя (или подконтрольная) земля в радиусе r шагов от центра */
function areaAround(sim: Simulation, country: string, center: number, r: number): number[] {
  const seen = new Set([center]); let frontier = [center];
  for (let d = 0; d < r; d++) {
    const next: number[] = [];
    for (const p of frontier) for (const n of links(sim, p)) {
      if (seen.has(n) || sim.controller(n) !== country) continue;
      seen.add(n); next.push(n);
    }
    frontier = next;
  }
  return [...seen].sort((a, b) => a - b);
}

export function setOrder(sim: Simulation, country: string, id: number, order: CorpsOrder): boolean {
  const k = myCorps(sim, country, id);
  if (!k) return false;
  const land = (p: number) => p > 0 && p <= sim.map.landCount;
  switch (order.kind) {
    case 'none': k.order = { kind: 'none' }; k.line = undefined; return true;
    case 'defend':
      if (!land(order.center) || sim.controller(order.center) !== country) return fail(sim, country, 'оборонять можно только свою землю');
      k.order = { kind: 'defend', center: order.center, area: areaAround(sim, country, order.center, CORPS.defendRadius) };
      k.line = undefined;
      return true;
    case 'attack':
      if (!land(order.target)) return fail(sim, country, 'цель наступления — провинция на суше');
      if (!sim.canEnter(country, order.target)) return fail(sim, country, 'туда нельзя войти: мы не воюем с хозяином провинции');
      k.order = { kind: 'attack', target: order.target }; k.line = undefined;
      return true;
    case 'siege': {
      if (!sim.isCity(order.city)) return fail(sim, country, 'осадить регион — выберите вражеский город');
      const ctl = sim.controller(order.city);
      if (ctl === country || !ctl || !sim.atWar(country, ctl)) return fail(sim, country, 'осадить можно город страны, с которой мы воюем');
      k.order = { kind: 'siege', city: order.city }; k.line = undefined;
      return true;
    }
    case 'front': {
      if (order.enemy === country || !sim.countries.get(order.enemy)?.alive) return fail(sim, country, 'фронт — против другой страны');
      // нарисованный участок: концы — провинции суши (решение 2026-11-20, тема 7)
      const ends = order.ends && land(order.ends[0]) && land(order.ends[1]) ? [order.ends[0], order.ends[1]] as [number, number] : undefined;
      // смена врага — стрелки прежнего фронта больше не нужны
      if (k.order.kind !== 'front' || k.order.enemy !== order.enemy) k.arrows = undefined;
      k.order = { kind: 'front', enemy: order.enemy, advance: !!order.advance, ...(ends ? { ends } : {}) };
      return true;
    }
  }
  return false;
}

// ---------------- каждый тик ----------------
export function commandStep(sim: Simulation) {
  joinArmies(sim);
  if (sim.tick % CORPS.thinkEvery) return;
  for (const k of [...sim.corps.values()]) {
    // погибшие армии выбывают; армии на борту флота остаются в корпусе
    k.armies = k.armies.filter((id) => armyExists(sim, id) && (sim.armies.get(id)?.owner ?? k.owner) === k.owner);
    if (!sim.countries.get(k.owner)?.alive) { sim.corps.delete(k.id); continue; }
    if (!k.armies.length && !k.mobilize) { sim.corps.delete(k.id); continue; }
    runOrder(sim, k);
    if (k.mobilize && sim.tick % MOBILIZE.every === 0) mobilize(sim, k);
  }
}

/** Армии, идущие на соединение: дошли — слились, цель ушла — догоняем */
function joinArmies(sim: Simulation) {
  for (const a of [...sim.armies.values()]) {
    if (!a.joinTo || !sim.armies.has(a.id)) continue;
    // цель сама идёт на соединение — идём сразу к концу цепочки; по кругу (A→B→A) — меньший id стоит и ждёт.
    // Обкатка 2026-12-08: армии менялись местами каждые 3 тика и годами не сливались
    const seen = new Set<number>([a.id]);
    let root = sim.armies.get(a.joinTo);
    while (root?.joinTo && !seen.has(root.id)) { seen.add(root.id); root = sim.armies.get(root.joinTo); }
    if (root && seen.has(root.id)) {
      const stay = sim.armies.get(Math.min(...seen))!;
      stay.joinTo = undefined;
      if (stay === a) continue;
      root = stay;
    }
    if (root && root.owner === a.owner && root.id !== a.id) a.joinTo = root.id;
    const t = sim.armies.get(a.joinTo);
    if (!t || t.owner !== a.owner || t.id === a.id) { a.joinTo = undefined; continue; }
    if (a.inBattle || t.inBattle || a.path.length) continue;
    if (a.province === t.province) {
      if (!t.path.length) { a.joinTo = undefined; sim.mergeList([t, a]); }
    } else if (!sim.orderMove(a.owner, a.id, t.province)) a.joinTo = undefined;
  }
}

/**
 * Мобилизованный отряд готов — он в корпусе. Плейтест 5 («бегают войска по 1к»): отряд не уходит сразу,
 * а ждёт в городе остальные отряды того же корпуса (они вливаются в него), пока идёт обучение (mustering);
 * потом весь сбор одной армией идёт к крупной армии корпуса (consolidate).
 */
export function onMobilized(sim: Simulation, corpsId: number, a: Army) {
  const k = sim.corps.get(corpsId);
  if (!k || k.owner !== a.owner) return;
  k.armies.push(a.id);
}

/** Сбор пополнения: маленькая армия корпуса в городе, где ещё обучаются отряды этого корпуса, — ждёт их */
function mustering(sim: Simulation, k: Corps, a: Army): boolean {
  return totalMen(a) < CORPS.minStack && !a.path.length && sim.training.some((t) => t.corps === k.id && t.province === a.province);
}

function done(sim: Simulation, k: Corps, text: string, next: CorpsOrder) {
  sim.events.push({ kind: 'corpsDone', country: k.owner, corps: k.id, name: k.name, text });
  k.order = next;
  k.stuck = undefined;
  if (next.kind === 'defend') next.area = areaAround(sim, k.owner, next.center, CORPS.defendRadius);
}

const NO_PATH = 'нет пути к цели: дорогу преграждают земли стран, с которыми мы не воюем и не в союзе (или нужен флот)';

/** Отметить, дошёл ли корпус: никто не может двинуться к цели — сообщить игроку один раз */
function setStuck(sim: Simulation, k: Corps, stuck: boolean) {
  if (stuck && !k.stuck) sim.events.push({ kind: 'corpsDone', country: k.owner, corps: k.id, name: k.name, text: NO_PATH });
  k.stuck = stuck ? NO_PATH : undefined;
}

function runOrder(sim: Simulation, k: Corps) {
  // собирающееся пополнение в приказах не участвует, пока не соберётся
  const armies = k.armies.map((id) => sim.armies.get(id)).filter((a): a is Army => !!a && !mustering(sim, k, a));
  // надпись «нет пути» относится только к наступлению и осаде — при других приказах её не оставляем (плейтест 5)
  if (k.order.kind !== 'attack' && k.order.kind !== 'siege') k.stuck = undefined;
  // с хозяином цели наступления заключён мир — приказ снимаем, а не стоим с вечным «нет пути»
  if (k.order.kind === 'attack' && !sim.canEnter(k.owner, k.order.target)) {
    done(sim, k, `наступление на ${sim.prov(k.order.target).name} снято — с её хозяином мир`, { kind: 'none' });
    return;
  }
  if (!armies.length) return;
  const o = k.order;
  // наступление и осада тоже сначала сливают мелочь с крупными армиями корпуса (раньше каждая шла к цели сама)
  if (o.kind === 'attack') attackOrder(sim, k, consolidate(sim, k, armies), o.target);
  else if (o.kind === 'siege') siegeOrder(sim, k, consolidate(sim, k, armies), o.city);
  else if (o.kind === 'defend') defendOrder(sim, k, armies, o.area, o.center);
  else if (o.kind === 'front') frontOrder(sim, k, armies, o.enemy, o.advance, o);
}

/** Наступать на провинцию всем корпусом. Взята — переходим к обороне вокруг неё. */
function attackOrder(sim: Simulation, k: Corps, armies: Army[], target: number) {
  if (sim.controller(target) === k.owner && !hostileArmies(sim, k.owner, target).length) {
    // плейтест 5: корпус вставал в оборону, хотя война шла дальше. Цель была землёй врага, с которым ещё война, —
    // переходим в «фронт: наступать» против него (дальше занимает его землю, бьёт армии, освобождает нашу)
    const enemy = sim.owners.get(target);
    if (enemy && enemy !== k.owner && sim.countries.get(enemy)?.alive && sim.atWar(k.owner, enemy)) {
      done(sim, k, `цель взята — ${sim.prov(target).name}, корпус наступает дальше фронтом против её хозяина`, { kind: 'front', enemy, advance: true });
      return;
    }
    done(sim, k, `цель взята — ${sim.prov(target).name}, корпус её обороняет`, { kind: 'defend', center: target, area: [] });
    return;
  }
  let tried = 0, moved = 0;
  for (const a of armies) {
    if (a.province === target || a.path.length) { moved++; continue; }
    if (!free(sim, a)) continue;
    tried++;
    if (sim.orderMove(k.owner, a.id, target)) moved++;
  }
  setStuck(sim, k, tried > 0 && moved === 0);
}

/** Осадить город и всю его округу: самая большая армия — на город, остальные — по провинциям округи */
function siegeOrder(sim: Simulation, k: Corps, armies: Army[], city: number) {
  const mine = (p: number) => sim.controller(p) === k.owner;
  const enemyHeld = (p: number) => { const c = sim.controller(p); return !!c && c !== k.owner && sim.atWar(k.owner, c); };
  const targets = [city, ...sim.regionOf(city)].filter(enemyHeld);
  if (!targets.length) {
    if (mine(city)) done(sim, k, `${sim.prov(city).name} и округа взяты`, { kind: 'defend', center: city, area: [] });
    else { done(sim, k, `осада ${sim.prov(city).name} прекращена — с хозяином нет войны`, { kind: 'none' }); }
    return;
  }
  // кто уже стоит или идёт на цель
  const taken = new Set<number>();
  for (const a of armies) { const end = a.path.length ? a.path[a.path.length - 1] : a.province; if (targets.includes(end)) taken.add(end); }
  const list = armies.filter((a) => free(sim, a) && !targets.includes(a.province)).sort((x, y) => totalMen(y) - totalMen(x) || x.id - y.id);
  let moved = 0;
  for (const a of list) {
    let t = targets.includes(city) && !taken.has(city) ? city : 0;
    if (!t) {
      let best = Infinity;
      for (const p of targets) if (!taken.has(p)) { const d = dist(sim, a.province, p); if (d < best) { best = d; t = p; } }
    }
    if (!t) t = targets[0]; // целей меньше, чем армий — помогаем на главной
    if (sim.orderMove(k.owner, a.id, t)) { taken.add(t); moved++; }
  }
  // никто не стоит у цели, не идёт к ней и не смог выйти — пути нет
  const busy = armies.some((a) => targets.includes(a.province) || a.path.length || a.inBattle);
  setStuck(sim, k, list.length > 0 && moved === 0 && !busy);
}

/**
 * Расставить свободные армии: кто уже стоит на допустимой позиции (holdable) один — остаётся (без беготни);
 * остальные идут к ближайшей незанятой точке из points (важные точки), затем — к ближайшей незанятой позиции;
 * если всё занято — стоят, где стоят (внутри), или идут к запасной точке.
 */
function station(sim: Simulation, k: Corps, armies: Army[], points: number[], holdable: Set<number>, fallback: number) {
  const taken = new Set<number>(), r = reach(sim, k.owner);
  for (const a of armies) if (a.path.length) taken.add(a.path[a.path.length - 1]);
  const stay = new Set<number>();
  for (const a of armies) if (!a.path.length && holdable.has(a.province) && !taken.has(a.province)) { taken.add(a.province); stay.add(a.id); }
  const nearest = (from: number, list: Iterable<number>) => {
    let t = 0, best = Infinity;
    for (const p of list) if (!taken.has(p)) { const d = dist(sim, from, p); if (d < best || (d === best && p < t)) { best = d; t = p; } }
    return t;
  };
  for (const a of armies) {
    if (!free(sim, a) || stay.has(a.id)) continue;
    let t = nearest(a.province, points) || nearest(a.province, [...holdable].sort((x, y) => x - y));
    if (!t) { if (holdable.has(a.province)) continue; t = fallback; }
    if (t === a.province) continue;
    if (r(a.province, t) && sim.orderMove(k.owner, a.id, t)) taken.add(t);
  }
}

/** Ударить по вражеским армиям в зоне, если наших сил хватает; вернуть true, если кого-то послали */
function strike(sim: Simulation, k: Corps, armies: Army[], zone: number[], ratio: number): boolean {
  let sent = false;
  const r = reach(sim, k.owner);
  const targets = zone.map((p) => ({ p, foes: hostileArmies(sim, k.owner, p) })).filter((x) => x.foes.length)
    .sort((x, y) => strength(x.foes) - strength(y.foes) || x.p - y.p);
  // армия, которая сама осаждает провинцию, где стоит, осаду не бросает (обкатка, раунд 8: перехват уводил её
  // с почти взятой осады, зачистка возвращала, осада сбрасывалась каждые 12 тиков — годами)
  const avail = armies.filter((a) => free(sim, a) && fit(a) && sim.sieges.get(a.province)?.country !== k.owner);
  for (const t of targets) {
    if (!avail.length) break;
    // ближайшие армии, пока сил не хватит с запасом
    avail.sort((x, y) => dist(sim, x.province, t.p) - dist(sim, y.province, t.p) || x.id - y.id);
    const need = strength(t.foes) * ratio, group: Army[] = [];
    let s = 0;
    for (const a of avail) { if (s >= need) break; group.push(a); s += strength([a]); }
    if (s < need) continue; // не хватает — не лезем
    for (const a of group) { if (r(a.province, t.p) && sim.orderMove(k.owner, a.id, t.p)) sent = true; avail.splice(avail.indexOf(a), 1); }
  }
  return sent;
}

/** Оборонять область: бить вошедших врагов, освобождать занятое, иначе стоять на границе области и в городах */
function defendOrder(sim: Simulation, k: Corps, armies: Army[], area: number[], center: number) {
  if (!area.length) { (k.order as { area: number[] }).area = area = areaAround(sim, k.owner, center, CORPS.defendRadius); }
  armies = consolidate(sim, k, armies);
  const inside = new Set(area);
  strike(sim, k, armies, area, CORPS.attackRatio);
  // занятые врагом провинции области без его армий — освободить
  const lost = area.filter((p) => sim.owners.get(p) === k.owner && sim.controllers.has(p) && !hostileArmies(sim, k.owner, p).length);
  for (const p of lost) {
    if (armies.some((a) => a.province === p || a.path[a.path.length - 1] === p)) continue;
    const a = armies.filter((x) => free(sim, x)).sort((x, y) => dist(sim, x.province, p) - dist(sim, y.province, p) || x.id - y.id)[0];
    if (a) sim.orderMove(k.owner, a.id, p);
  }
  // точки обороны: города области и провинции на её краю у чужой земли; стоять можно в любой провинции области
  const edge = area.filter((p) => sim.isCity(p) || links(sim, p).some((n) => sim.controller(n) !== k.owner));
  station(sim, k, armies, edge.length ? edge : [center], inside, center);
}

/**
 * Фронт против страны: линия — наши провинции, граничащие с её землёй.
 * Держать — армии стоят на линии (сначала там, где враг сильнее, и в городах).
 * Наступать — армии на линии занимают соседние вражеские провинции и бьют армии слабее себя; линия сама сдвигается вперёд.
 */
/** Линия фронта: провинции под нашим контролем или у союзников (свои и занятые), граничащие с землёй под контролем врага */
export function frontLine(sim: Simulation, owner: string, enemy: string): number[] {
  const enemyLand = (p: number) => sim.controller(p) === enemy;
  const side = sideOf(sim, owner);
  side.delete(enemy);
  const line: number[] = [];
  for (const [p] of sim.owners) { const c = sim.controller(p); if (c && side.has(c) && landLinks(sim, p).some(enemyLand)) line.push(p); }
  for (const [p, c] of sim.controllers) if (c === owner && sim.owners.get(p) !== owner && landLinks(sim, p).some(enemyLand) && !line.includes(p)) line.push(p);
  return line.sort((a, b) => a - b);
}

/**
 * Зачистка при «наступать» (плейтест 5): армии врага, стоящие не на его земле (у нас, на занятой нами его
 * земле), и наши провинции, занятые им, — в радиусе CORPS.huntRange от армий корпуса.
 * all — земля врага кончилась: охотимся за всеми его армиями в радиусе. Возвращает отправленные армии.
 */
function mopUp(sim: Simulation, k: Corps, armies: Army[], enemy: string, all: boolean): Set<number> {
  const sent = new Set<number>(), r = reach(sim, k.owner);
  const side = sideOf(sim, k.owner);
  const near = (p: number) => armies.some((a) => dist(sim, a.province, p) <= CORPS.huntRange);
  const avail = armies.filter((a) => free(sim, a) && fit(a) && sim.sieges.get(a.province)?.country !== k.owner);
  // 1) армии врага
  const foesAt = new Map<number, Army[]>();
  for (const e of sim.armies.values()) {
    if (e.owner !== enemy || e.province > sim.map.landCount) continue;
    if (!all && sim.controller(e.province) === enemy) continue; // на своей земле — их бьёт обычное наступление
    const l = foesAt.get(e.province) ?? []; l.push(e); foesAt.set(e.province, l);
  }
  const targets = [...foesAt].filter(([p]) => near(p)).sort((x, y) => strength(x[1]) - strength(y[1]) || x[0] - y[0]);
  for (const [p, foes] of targets) {
    if (!avail.length) break;
    avail.sort((x, y) => dist(sim, x.province, p) - dist(sim, y.province, p) || x.id - y.id);
    const need = strength(foes) * CORPS.advanceRatio, group: Army[] = [];
    let s = 0;
    for (const a of avail) { if (s >= need) break; group.push(a); s += strength([a]); }
    if (s < need) continue;
    for (const a of group) { if (r(a.province, p) && sim.orderMove(k.owner, a.id, p)) sent.add(a.id); avail.splice(avail.indexOf(a), 1); }
  }
  // 2) наша (и союзная) земля, занятая врагом, без его армий — освободить ближайшей армией
  for (const [p, ctl] of [...sim.controllers].sort((x, y) => x[0] - y[0])) {
    if (!avail.length) break;
    // армии любого врага в провинции (не только врага этого фронта) — освобождать не идём (обкатка: армию в 3000
    // слали «освобождать» провинцию, где стояли 45 тыс. другого врага, — раз в 4 тика, годами)
    if (ctl !== enemy || !side.has(sim.owners.get(p) ?? '') || foesAt.has(p) || !near(p) || hostileArmies(sim, k.owner, p).length) continue;
    if (armies.some((a) => a.province === p || a.path[a.path.length - 1] === p)) continue;
    avail.sort((x, y) => dist(sim, x.province, p) - dist(sim, y.province, p) || x.id - y.id);
    const a = avail[0];
    if (r(a.province, p) && sim.orderMove(k.owner, a.id, p)) { sent.add(a.id); avail.splice(0, 1); }
  }
  return sent;
}

/** Армия в силах атаковать (после разгрома мораль низкая — только стоять) */
const fit = (a: Army) => a.morale >= CORPS.minAttackMorale;

/**
 * Сбор «мелочи» (плейтест 3: на фронте стояли кучи армий по 1000 и не объединялись).
 * 1) Свободные армии корпуса в одной провинции сливаются сразу.
 * 2) Если армий больше, чем «полноценных» стеков (всего людей / CORPS.minStack), мелкие армии
 *    идут на соединение с ближайшей крупной армией корпуса.
 * Возвращает армии, которые остаются для расстановки (без идущих на соединение).
 */
function consolidate(sim: Simulation, k: Corps, armies: Army[]): Army[] {
  const byProv = new Map<number, Army[]>();
  for (const a of armies) if (free(sim, a)) { const l = byProv.get(a.province) ?? []; l.push(a); byProv.set(a.province, l); }
  // не сливать то, что ИИ тут же разделит обратно (ai.ts: армия больше снабжения ×1,5 делится пополам) —
  // обкатка: 45 тыс. в провинции со снабжением 9 тыс. делились и сливались каждые несколько тиков
  const tooBig = (l: Army[]) => { const men = l.reduce((t, a) => t + totalMen(a), 0); const sup = l.find((a) => a.supply !== undefined)?.supply; return sup !== undefined && men >= 2 * CORPS.minStack && men > sup * 1.5; };
  for (const [, l] of [...byProv].sort((x, y) => x[0] - y[0])) if (l.length > 1 && !tooBig(l)) sim.mergeList(l);
  // после слияния — заново все живые армии корпуса, кроме собирающегося пополнения
  armies = k.armies.map((id) => sim.armies.get(id)).filter((a): a is Army => !!a && !mustering(sim, k, a));
  // плейтест 5: якоря — армии от CORPS.minStack (нет таких — самая большая); всё мельче идёт к ближайшему якорю
  const sorted = [...armies].sort((x, y) => totalMen(y) - totalMen(x) || x.id - y.id);
  let anchors = sorted.filter((a) => totalMen(a) >= CORPS.minStack);
  if (!anchors.length) anchors = sorted.slice(0, 1);
  // якорь стоит: старый приказ «идти на соединение» к армии своего корпуса снимается — иначе якорь и мелкая армия
  // шли друг к другу, менялись местами каждые 12 тиков и сбрасывали осады (обкатка, раунд 7)
  for (const a of anchors) if (a.joinTo && k.armies.includes(a.joinTo)) a.joinTo = undefined;
  const joining = new Set<number>();
  for (const a of sorted) {
    if (anchors.includes(a)) continue;
    if (a.joinTo) { joining.add(a.id); continue; }
    if (!free(sim, a)) continue;
    const t = anchors.reduce((m, x) => (dist(sim, a.province, x.province) < dist(sim, a.province, m.province) ? x : m));
    a.joinTo = t.id;
    if (a.province === t.province || sim.orderMove(k.owner, a.id, t.province)) joining.add(a.id);
    else a.joinTo = undefined;
  }
  return armies.filter((a) => !joining.has(a.id));
}

/**
 * Нарисованный участок фронта (тема 7): из всей линии берём путь по провинциям линии между концами.
 * Концы — ближайшие к прежним концам провинции текущей линии, поэтому участок сдвигается вместе с границей.
 */
function segmentOf(sim: Simulation, full: number[], ends: [number, number]): { line: number[]; ends: [number, number] } {
  const nearest = (to: number) => full.reduce((m, p) => (dist(sim, p, to) < dist(sim, m, to) || (dist(sim, p, to) === dist(sim, m, to) && p < m) ? p : m));
  const a = nearest(ends[0]), b = nearest(ends[1]);
  const inLine = new Set(full);
  // обход в ширину по соседним провинциям линии (по суше)
  const prev = new Map<number, number>([[a, 0]]);
  let frontier = [a];
  while (frontier.length && !prev.has(b)) {
    const next: number[] = [];
    for (const p of frontier) for (const n of landLinks(sim, p)) if (inLine.has(n) && !prev.has(n)) { prev.set(n, p); next.push(n); }
    frontier = next.sort((x, y) => x - y);
  }
  if (!prev.has(b)) {
    // линия разорвана — берём провинции линии не дальше от отрезка между концами, чем половина его длины
    const half = dist(sim, a, b) / 2 + 40;
    const line = full.filter((p) => dist(sim, p, a) + dist(sim, p, b) <= 2 * half);
    return { line: line.length ? line : [a, b], ends: [a, b] };
  }
  const line: number[] = [];
  for (let p = b; p; p = prev.get(p)!) line.push(p);
  return { line: line.sort((x, y) => x - y), ends: [a, b] };
}

/**
 * Стрелки наступления (тема 8): армии корпуса (до 60%) поровну делятся между стрелками и идут вдоль них
 * к цели — к первой ещё не нашей провинции цепочки; остальные держат линию (фланги не наступают).
 * Стрелка дошла (вся цепочка наша) — убираем её; стрелок не осталось — корпус держит новую линию.
 * Возвращает армии, занятые стрелками.
 */
function arrowsStep(sim: Simulation, k: Corps, armies: Army[]): Set<number> {
  const busy = new Set<number>();
  if (!k.arrows?.length) return busy;
  const side = sideOf(sim, k.owner);
  const mine = (p: number) => side.has(sim.controller(p) ?? '');
  // дошедшие стрелки убираем
  const before = k.arrows.length;
  k.arrows = k.arrows.filter((ch) => ch.some((p) => !mine(p)));
  if (k.arrows.length < before) sim.events.push({ kind: 'corpsDone', country: k.owner, corps: k.id, name: k.name, text: 'стрелка наступления выполнена — цель взята' });
  if (!k.arrows.length) {
    k.arrows = undefined;
    if (k.order.kind === 'front' && k.order.advance) done(sim, k, 'все стрелки выполнены — корпус держит новую линию', { ...k.order, advance: false });
    return busy;
  }
  const n = k.arrows.length;
  const take = Math.max(n, Math.ceil(armies.length * 0.6));
  // распределение: армии по очереди (по id) к ближайшему началу стрелки, пока у стрелки не набралось поровну
  const per = Math.ceil(take / n);
  const count = new Array(n).fill(0);
  const sorted = [...armies].filter((a) => fit(a)).sort((x, y) => x.id - y.id);
  for (const a of sorted) {
    if (busy.size >= take) break;
    // цель стрелки — первая ещё не наша провинция цепочки
    let best = -1, bd = Infinity;
    k.arrows.forEach((ch, i) => {
      if (count[i] >= per) return;
      const target = ch.find((p) => !mine(p))!;
      const d = dist(sim, a.province, target);
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) break;
    count[best]++;
    busy.add(a.id);
    if (!free(sim, a)) continue;
    const sg = sim.sieges.get(a.province);
    if (sg && sg.country === k.owner) continue; // идёт занятие — не уходим
    const target = k.arrows[best].find((p) => !mine(p))!;
    if (a.province !== target) sim.orderMove(k.owner, a.id, target);
  }
  return busy;
}

/** Стрелка наступления: добавить цепочку (до 3 стрелок) или убрать все (chain = null) */
export function setArrow(sim: Simulation, country: string, id: number, chain: number[] | null) {
  const k = myCorps(sim, country, id);
  if (!k) return;
  if (!chain) { k.arrows = undefined; return; }
  const ch = chain.filter((p, i) => p > 0 && p <= sim.map.landCount && chain.indexOf(p) === i).slice(0, 40);
  if (ch.length < 2) { fail(sim, country, 'стрелка — хотя бы две провинции'); return; }
  if (k.order.kind !== 'front') { fail(sim, country, 'стрелки — для корпуса с приказом «фронт»'); return; }
  k.arrows = [...(k.arrows ?? []), ch].slice(-3);
}

function frontOrder(sim: Simulation, k: Corps, armies: Army[], enemy: string, advance: boolean, o?: Extract<CorpsOrder, { kind: 'front' }>) {
  if (enemy !== REBELS && !sim.countries.get(enemy)?.alive) { done(sim, k, 'противник больше не существует — фронт снят', { kind: 'none' }); k.line = undefined; k.arrows = undefined; return; }
  armies = consolidate(sim, k, armies);
  const war = sim.atWar(k.owner, enemy);
  const enemyLand = (p: number) => sim.controller(p) === enemy;
  const side = sideOf(sim, k.owner);
  const ours = (p: number) => side.has(sim.controller(p) ?? ''); // своя или союзная земля
  let line = frontLine(sim, k.owner, enemy);
  if (o?.ends && line.length) { const seg = segmentOf(sim, line, o.ends); line = seg.line; o.ends = seg.ends; }
  k.line = line;
  // плейтест 5: земля врага кончилась (или до неё не дойти), а его армии и занятые им наши провинции остались —
  // при «наступать» корпус их добивает, а не стоит
  if (war && advance) armies = armies.filter((a) => !mopUp(sim, k, armies, enemy, !line.length).has(a.id));
  if (!line.length) return;
  // стрелки: часть армий идёт вдоль стрелок, остальные — обычная расстановка на линии без общего наступления
  if (war && advance && k.arrows?.length) {
    const busy = arrowsStep(sim, k, armies);
    if (k.arrows?.length) {
      const rest = armies.filter((a) => !busy.has(a.id));
      strike(sim, k, rest, [...line].sort((a, b) => a - b), CORPS.attackRatio);
      const threat = memo((p: number) => landLinks(sim, p).reduce((s, n) => s + (enemyLand(n) ? strength(hostileArmies(sim, k.owner, n)) + 1 : 0), 0) + (sim.isCity(p) ? 5000 : 0));
      const points = [...line].sort((a, b) => threat(b) - threat(a) || a - b).slice(0, Math.max(1, rest.length));
      station(sim, k, rest.filter((a) => ours(a.province)), points, new Set(line), points[0]);
      return;
    }
  }
  if (war) {
    // враг прорвался на нашу сторону (в провинцию линии или рядом) — бить, если хватает сил
    const behind = new Set<number>();
    for (const p of line) { behind.add(p); for (const n of landLinks(sim, p)) if (ours(n)) behind.add(n); }
    strike(sim, k, armies, [...behind].sort((a, b) => a - b), CORPS.attackRatio);
    const ai = !sim.players.has(k.owner);
    // ИИ не стоит на месте, даже когда держит линию: бьёт явно более слабые армии за границей (плейтест 4)
    if (ai && !advance) {
      const across = new Set<number>();
      for (const p of line) for (const n of landLinks(sim, p)) if (enemyLand(n)) across.add(n);
      strike(sim, k, armies, [...across].sort((a, b) => a - b), CORPS.aiRaidRatio);
    }
    const ratio = ai ? CORPS.aiStrikeRatio : CORPS.advanceRatio;
    if (advance) {
      for (const a of armies) {
        if (!free(sim, a) || !fit(a)) continue;
        // идёт осада/занятие там, где стоим, — не уходим
        const sg = sim.sieges.get(a.province);
        if (sg && sg.country === k.owner) continue;
        // через реку атакующий слабее (COMBAT.riverPenalty): там нужен больший перевес, и такие цели — в последнюю очередь
        const opts = landLinks(sim, a.province).filter(enemyLand).map((p) => ({ p, foes: hostileArmies(sim, k.owner, p), river: sim.riverBetween(a.province, p) }))
          .filter((x) => !x.foes.length || strength([a]) * (x.river ? 1 - COMBAT.riverPenalty : 1) >= strength(x.foes) * ratio)
          .sort((x, y) => strength(x.foes) - strength(y.foes) || Number(x.river) - Number(y.river) || Number(sim.isCity(y.p)) - Number(sim.isCity(x.p)) || x.p - y.p);
        if (opts.length) sim.orderMove(k.owner, a.id, opts[0].p);
      }
    }
  }
  // расстановка по линии: важнее точки, где у врага больше сил рядом, и города.
  // При наступлении армии на вражеской земле (идёт занятие) в расстановке не участвуют.
  const threat = memo((p: number) => landLinks(sim, p).reduce((s, n) => s + (enemyLand(n) ? strength(hostileArmies(sim, k.owner, n)) + 1 : 0), 0) + (sim.isCity(p) ? 5000 : 0));
  // ИИ держит армии кучнее (по две на точку): иначе тонкую линию разбивают поодиночке
  const spread = sim.players.has(k.owner) ? armies.length : Math.ceil(armies.length / 2);
  const points = [...line].sort((a, b) => threat(b) - threat(a) || a - b).slice(0, Math.max(1, spread));
  const onLine = armies.filter((a) => !(war && advance && !ours(a.province)));
  station(sim, k, onLine, points, new Set(line), points[0]);
}

/** Мобилизация: дополнить корпус до шаблона наймом в ближайшем городе (дороже обычного) */
function mobilize(sim: Simulation, k: Corps) {
  const have = emptyMen();
  for (const id of k.armies) { const a = sim.armies.get(id); if (a) for (const c of UNIT_CLASSES) have[c] += a.men[c] / PER_UNIT[c]; }
  for (const t of sim.training) if (t.corps === k.id) have[t.unit] += 1;
  const anchor = k.armies.map((id) => sim.armies.get(id)?.province).find((p): p is number => !!p) ?? sim.capitals.get(k.owner)!;
  // ближайший свой город, где можно нанимать
  let city = 0, best = Infinity;
  for (const p of sim.cities) {
    if (sim.owners.get(p) !== k.owner || sim.recruitBlock(k.owner, p)) continue;
    const d = dist(sim, anchor, p);
    if (d < best) { best = d; city = p; }
  }
  k.note = undefined;
  if (!city) { k.note = 'нет свободного города для найма'; return; }
  const mark = sim.events.length;
  const gens = sim.countries.get(k.owner)?.gens;
  const want = gens ? foldRetired(k.template, gens) : k.template, got = gens ? foldRetired(have, gens) : have;
  for (const c of UNIT_CLASSES) {
    const n = Math.min(MOBILIZE.perCycle, Math.floor(want[c] - got[c] + 0.5));
    if (n <= 0) continue;
    if (!sim.recruit(k.owner, city, c, n, { costMul: MOBILIZE.costMul, corps: k.id })) {
      const why = sim.events.slice(mark).find((e) => e.kind === 'notEnough' || e.kind === 'cannotRecruit');
      k.note = why ? (why.kind === 'notEnough' ? `не хватает ${why.what}` : why.reason) : 'нанять не удалось';
    }
  }
  // сообщения о найме мобилизации не нужны — состояние видно в корпусе
  sim.events.splice(mark);
}
