// Простой ИИ стран (этап 2): оборона, контратака, наём, освоение ничейных земель.
// Полноценный ИИ (объявление войн, дипломатия) — этап 4.
import { UNIT_CLASSES, type Army, type Corps, type UnitClass } from '../data/types';
import { aiGrace, warScoreMul } from './difficulty';
import { ECONOMY } from '../data/config';
import { BRANCHES, CORPS, MOUNTED, hasTrait, sumMen } from '../data/units';
import { corpsOf, createCorps, frontLine } from './command';
import { totalMen } from './battle';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';
import { aiNaval } from './naval';
import { aiLanding } from './landingAI';
import { aiAir } from './air';
import { aiCities } from './cities';
import { aiSettle, colonizeBlock, colonizeKind, queueSettle } from './colonies';
import { aiMobilize, setMobilized } from './exhaustion';
import { aiDeals } from './deals';
import { sees } from './fog';
import { REBELS } from '../data/unrest';
import { supplyLimit } from './supply';

/** Через сколько лет после старта ИИ начинает сам объявлять войны */
const WAR_GRACE_YEARS = 3;
/** Пакт о ненападении между двумя ИИ истекает через столько лет (обкатка: к поздним эпохам пакты закрывали почти все границы и войны прекращались) */
const AI_PACT_YEARS = 25;

const THINK_EVERY = 6;

/** «Удалённость 0» для любой провинции — лимит снабжения как на своей земле, без обхода карты */
const ZERO_DEPTH = { get: () => 0 } as unknown as Map<number, number>;

function strength(armies: Army[]): number {
  return armies.reduce((s, a) => s + totalMen(a) * (0.5 + 0.5 * a.morale) * (1 + 0.1 * a.exp), 0);
}

/** Провинции в пределах n шагов по суше */
function nearby(sim: Simulation, from: number, steps: number): number[] {
  const seen = new Set([from]); let frontier = [from];
  for (let i = 0; i < steps; i++) {
    const next: number[] = [];
    for (const p of frontier) for (const n of sim.prov(p).neighbors.concat(sim.prov(p).straits ?? [])) {
      if (n > sim.map.landCount || seen.has(n)) continue;
      seen.add(n); next.push(n);
    }
    frontier = next;
  }
  return [...seen];
}

export function runAI(sim: Simulation) {
  let i = 0;
  const tpy = sim.ticksPerYear;
  for (const [cid, c] of sim.countries) {
    i++;
    if (!c.alive || sim.players.has(cid)) continue;
    // раз в год (у каждой страны в свой тик) — дипломатия
    if ((sim.tick + i * 7) % tpy === 0) { yearlyDiplomacy(sim, cid); aiCities(sim, cid); aiDeals(sim, cid); }
    if ((sim.tick + i * 3) % 12 === 0) { aiPeace(sim, cid); aiSettle(sim, cid); }
    if ((sim.tick + i) % THINK_EVERY !== 0) continue;
    think(sim, cid);
    // десант (sim/landingAI.ts): порт сбора — флоты с транспортами там ждут армию
    const port = (sim.tick + i) % (THINK_EVERY * 2) === 0 ? aiLanding(sim, cid) : null;
    if ((sim.tick + i) % (THINK_EVERY * 4) === 0) aiNaval(sim, cid, port);
    if ((sim.tick + i) % (THINK_EVERY * 2) === 0) aiAir(sim, cid);
  }
}

/** Наука и стройка ИИ */
function develop(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  if (!c.research) {
    const av = sim.availableTechs(cid);
    // ступени правления ИИ берёт охотнее (иначе правители у ИИ появляются слишком поздно)
    const gov = av.filter((t) => t === 'statehood' || t === 'chiefdom' || t === 'heredity' || t === 'city_planning');
    if (av.length) sim.setResearch(cid, gov.length && sim.rng.chance(0.5) ? gov[0] : sim.rng.pick(av));
  }
  // стройка: раз в несколько раздумий, если есть лишние деньги
  if (c.gold > 180 && c.production > 80 && sim.rng.chance(0.3)) {
    // сначала улучшения (не занимают места), потом новые постройки
    const prefer = ['institute', 'university', 'factory', 'exchange', 'port', 'academy', 'fortline', 'fortress', 'market', 'workshop', 'library', 'barracks', 'harbor', 'walls'];
    for (const [pid, own] of sim.owners) {
      if (own !== cid || !sim.isCity(pid)) continue;
      const id = prefer.find((b) => !sim.buildBlock(cid, pid, b));
      if (id) { sim.build(cid, pid, id); break; }
    }
  }
}

function think(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  develop(sim, cid);
  const enemies = sim.enemiesOf(cid);
  // мятежники на нашей земле — тоже враг (sim/unrest.ts)
  if ([...sim.armies.values()].some((a) => a.owner === REBELS && sim.owners.get(a.province) === cid)
    || [...sim.controllers].some(([p, c]) => c === REBELS && sim.owners.get(p) === cid)) enemies.push(REBELS);
  const atWar = enemies.length > 0;
  const mine = [...sim.armies.values()].filter((a) => a.owner === cid);
  const myMen = mine.reduce((s, a) => s + totalMen(a), 0);
  // точка сбора: столица, а если она занята врагом — самая населённая своя свободная провинция
  let cap = sim.capitals.get(cid)!;
  if (sim.controller(cap) !== cid || sim.armiesAt(cap).some((o) => enemies.includes(o.owner))) {
    let best = -1;
    for (const [p, o] of sim.owners) {
      if (o !== cid || sim.controller(p) !== cid || sim.armiesAt(p).some((x) => enemies.includes(x.owner))) continue;
      const pop = sim.prov(p).pop ?? 0;
      if (pop > best) { best = pop; cap = p; }
    }
  }

  // ---- долги (обкатка 2026-12-08: ИИ уходил в −5000 золота) ----
  // содержание съедает доход, а казна в минусе — распускаем самую маленькую армию не в бою;
  // на войне — не чаще раза в полгода (ревью 2026-12-08: раз в 6 тиков ИИ мог за год распустить всю оборону)
  if (c.gold < 0 && c.income.gold < 0 && (!atWar || sim.tick % (sim.ticksPerYear / 2) < THINK_EVERY)) {
    const weakest = mine.filter((a) => !a.inBattle && sim.armies.has(a.id)).sort((x, y) => totalMen(x) - totalMen(y) || x.id - y.id)[0];
    if (weakest && mine.length > 1) sim.disband(cid, weakest.id);
    // одна огромная армия на маленькую страну (обкатка: долг −5000 при одной армии в 20–30 тыс.) — распускаем половину
    else if (weakest && totalMen(weakest) >= 1000) { const half = sim.split(cid, weakest.id, 'half'); if (half) sim.disband(cid, half.id); }
  }

  // ---- наём ----
  // армия растёт вместе с экономикой эпохи; новая армия не должна загонять доход в минус
  const desired = Math.max(3000, c.provinces * (atWar ? 900 : 450) * (ECONOMY.eraYield[c.era] ?? 1));
  const queued = sim.training.filter((t) => t.country === cid).length * 1000;
  if (myMen + queued < desired && c.manpower > 1500 && (c.income.gold > 0 || c.gold > 400 * (ECONOMY.eraYield[c.era] ?? 1))) {
    // нанимаем в столице, а если она в осаде — в самой населённой свободной провинции
    let where: number | null = sim.recruitBlock(cid, cap) ? null : cap;
    if (where === null) {
      let best = -1;
      for (const [p, o] of sim.owners) {
        if (o !== cid || sim.recruitBlock(cid, p)) continue;
        const pop = sim.prov(p).pop ?? 0;
        if (pop > best) { best = pop; where = p; }
      }
    }
    if (where !== null) {
      // ветка — по весам эпохи (BRANCHES[…].ai); против конных врагов больше копий/ПТ (фаза 3)
      let foeMen = 0, foeMounted = 0;
      for (const x of sim.armies.values()) if (enemies.includes(x.owner)) { foeMen += totalMen(x); foeMounted += sumMen(x.men, MOUNTED); }
      const foeShare = foeMen > 0 ? foeMounted / foeMen : 0;
      const weights = UNIT_CLASSES.map((k) => sim.unitResourceNeed(cid, k) ? 0
        : (BRANCHES[k].ai[c.era] ?? 0) * (hasTrait(k, 'antiMounted') ? 1 + 2 * foeShare : 1));
      const sum = weights.reduce((s, w) => s + w, 0);
      let roll = sim.rng.next() * sum, unit: UnitClass = 'inf';
      for (let i = 0; i < UNIT_CLASSES.length; i++) { roll -= weights[i]; if (weights[i] > 0 && roll < 0) { unit = UNIT_CLASSES[i]; break; } }
      const cost = sim.unitCost(cid, unit);
      if (c.gold >= cost.gold && c.production >= cost.production) sim.recruit(cid, where, unit);
    }
  }
  sim.events = sim.events.filter((e) => !(('owner' in e) && e.owner === cid && (e.kind === 'recruited' || e.kind === 'notEnough' || e.kind === 'trainingStarted' || e.kind === 'cannotRecruit' || e.kind === 'trainingLost')));

  // собрать армии, стоящие вместе (армии фронта — только в тылу: на линии корпус расставляет их сам)
  const spots = new Set(mine.filter((a) => !a.inBattle && !a.path.length && (!corpsOf(sim, a.id) || a.province === cap)).map((a) => a.province));
  // сливаем, только если провинция прокормит общую армию (снабжение, sim/supply.ts) — иначе огромный стек тает
  for (const p of spots) {
    // только стоящие: армия, идущая мимо (или на соединение), иначе теряла путь и шла заново (обкатка 2026-12-08)
    const here = sim.armiesAt(p).filter((a) => a.owner === cid && !a.inBattle && !a.path.length);
    // лимит уже посчитан у армий (sim/supply.ts, раз в 12 тиков); у новой армии — считаем как для своей земли
    const limit = here.find((a) => a.supply !== undefined)?.supply ?? (sim.owners.get(p) === cid ? supplyLimit(sim, cid, p, ZERO_DEPTH) : 0);
    if (here.reduce((s, a) => s + totalMen(a), 0) <= limit * 1.2) sim.mergeList(here);
  }
  // слишком большая армия для своей провинции — делится пополам (половины разойдутся по фронту/провинциям)
  for (const a of [...sim.armies.values()]) {
    if (a.owner !== cid || a.inBattle || a.path.length || totalMen(a) < 2 * CORPS.minStack) continue;
    if (totalMen(a) > (a.supply ?? Infinity) * 1.5) sim.split(cid, a.id, 'half');
  }
  // мятежники на нашей земле — сразу посылаем ближайшую армию, которая сильнее их (вне корпусов)
  if (enemies.includes(REBELS)) huntRebels(sim, cid);
  // фронты: армии войны ведут корпуса (sim/command.ts)
  aiFronts(sim, cid, enemies.filter((e) => e !== REBELS));
  const armies = [...sim.armies.values()].filter((a) => a.owner === cid);

  for (const a of armies) {
    if (a.inBattle || a.path.length) continue;
    if (atWar && corpsOf(sim, a.id)) continue; // этой армией командует фронт
    // отбиваем у мятежников свою провинцию — стоим до конца осады
    if (sim.owners.get(a.province) === cid && sim.controller(a.province) === REBELS) continue;
    if (!atWar && c.gold > 250 && !sim.upgradeBlock(cid, a.id)) sim.upgrade(cid, a.id);
    // маленькие отряды сначала собираются у столицы
    if (atWar && totalMen(a) < 2500 && armies.length > 1) {
      // goHome: нет безопасного пути — прямой, нет никакого — распуск (обкатка: отряд годами стоял в Сахаре)
      if (a.province !== cap) goHome(sim, cid, a, cap);
      continue;
    }
    if (a.morale < 0.45) { if (a.province !== cap) goHome(sim, cid, a, cap); continue; }

    if (atWar) {
      const area = nearby(sim, a.province, 6);
      // 1) враги на нашей земле или рядом — бить, если мы сильнее
      let best: { p: number; score: number } | null = null;
      for (const p of area) {
        // туман войны: ИИ видит только армии в своём поле зрения (sim/fog.ts)
        if (!sees(sim, cid, p)) continue;
        const foes = sim.armiesAt(p).filter((o) => enemies.includes(o.owner));
        if (!foes.length) continue;
        // атака через реку слабее — ИИ учитывает это только для соседних провинций (дальше путь неизвестен)
        const river = sim.prov(a.province).neighbors.includes(p) && sim.riverBetween(a.province, p);
        const ratio = strength([a]) * (river ? 0.8 : 1) / Math.max(1, strength(foes));
        const homeBonus = sim.owners.get(p) === cid ? 1.5 : 1;
        if (ratio >= 0.9) {
          const score = ratio * homeBonus / (1 + sim.prov(p).neighbors.length * 0);
          if (!best || score > best.score) best = { p, score };
        } else if (sim.owners.get(p) === cid && ratio < 0.6 && a.province !== cap) {
          // враг сильнее и на нашей земле — отступаем к столице
          best = null;
          sim.orderMove(cid, a.id, cap, true);
          break;
        }
      }
      if (a.path.length) continue;
      if (best && sim.orderMove(cid, a.id, best.p, true)) continue;
      // 2) освободить свою оккупированную землю
      const lost = area.filter((p) => sim.owners.get(p) === cid && sim.controllers.has(p) && !sim.armiesAt(p).some((o) => enemies.includes(o.owner)));
      if (lost.length) { sim.orderMove(cid, a.id, lost[0], true); continue; }
      // стоим на вражеской провинции — идёт осада, не бросаем её ради соседней (обкатка: армии ходили туда-сюда между двумя целями)
      const here = sim.controller(a.province);
      if (here !== null && enemies.includes(here)) continue;
      // 3) занять вражескую провинцию без защиты
      const targets = area.filter((p) => {
        const ctrl = sim.controller(p);
        return ctrl !== null && enemies.includes(ctrl) && !(sees(sim, cid, p) && sim.armiesAt(p).some((o) => enemies.includes(o.owner)));
      });
      if (targets.length) {
        targets.sort((x, y) => sim.moveTicks(null, a.province, x) - sim.moveTicks(null, a.province, y));
        // цели в пределах 6 шагов — длинный обходной поиск не нужен
        for (const t of targets.slice(0, 4)) if (sim.orderMove(cid, a.id, t, true, 250)) break;
      }
      // делать рядом нечего, а стоим на ничейной/вставшей осаде — домой (обкатка: армии годами стояли на неосваиваемой земле)
      if (!a.path.length && a.province !== cap && (sim.controller(a.province) === null || sim.sieges.get(a.province)?.note)) goHome(sim, cid, a, cap);
      continue;
    }

    // мирное время: соседние земли осваиваются очередью (aiSettle); армия изредка идёт закладывать дальнюю колонию
    if (c.gold > 0 && sim.rng.chance(0.015)) {
      const area = nearby(sim, a.province, 3).filter((p) => sim.controller(p) === null && !sim.prov(p).sea && !colonizeBlock(sim, cid, p));
      if (area.length) sim.orderMove(cid, a.id, sim.rng.pick(area), true);
    } else if (a.province !== cap && sim.sieges.get(a.province)?.country === cid && sim.sieges.get(a.province)?.note) {
      // освоение встало (нет денег, нужна технология, земля стала «соседней») — сразу домой, а не стоять годами (обкатка 2026-12-08)
      const kind = colonizeKind(sim, cid, a.province);
      if (kind === 'expand' || kind === 'colony') queueSettle(sim, cid, [a.province]);
      goHome(sim, cid, a, cap);
    } else if (a.province !== cap && sim.controller(a.province) === cid && sim.rng.chance(0.02)) {
      // своя земля — домой
      sim.orderMove(cid, a.id, cap, true);
    }
  }
}

/**
 * Армия возвращается к столице. Если дороги домой нет совсем (проход закрыли чужие границы),
 * а стоит она не на своей земле — распускается: иначе годами висит на чужбине и ест содержание (обкатка 2026-12-08).
 */
function goHome(sim: Simulation, cid: string, a: Army, cap: number) {
  if (sim.orderMove(cid, a.id, cap, true) || sim.orderMove(cid, a.id, cap, false)) return;
  if (!a.inBattle && sim.owners.get(a.province) !== cid) sim.disband(cid, a.id);
}

/** Армия подавляет мятеж: стоит на своей провинции, занятой мятежниками, или идёт к ней (корпуса её не забирают) */
function onRebelDuty(sim: Simulation, cid: string, a: Army): boolean {
  const p = a.path.length ? a.path[a.path.length - 1] : a.province;
  return sim.owners.get(p) === cid && (sim.controller(p) === REBELS || sim.armiesAt(p).some((o) => o.owner === REBELS));
}

/** Подавление бунтов: на каждую армию мятежников (и занятую ими провинцию) — ближайшая наша армия, сильнее их в 1,3 раза */
function huntRebels(sim: Simulation, cid: string) {
  const targets: { p: number; s: number }[] = [];
  for (const a of sim.armies.values()) if (a.owner === REBELS && sim.owners.get(a.province) === cid) targets.push({ p: a.province, s: strength([a]) });
  for (const [p, c] of sim.controllers) if (c === REBELS && sim.owners.get(p) === cid && !targets.some((t) => t.p === p)) targets.push({ p, s: 0 });
  targets.sort((x, y) => y.s - x.s || x.p - y.p);
  // армии, уже занятые подавлением (стоят на цели или идут к ней), не перебрасываются — иначе пинг-понг между двумя
  // занятыми мятежниками провинциями, и ни одну не отбивают (обкатка 2026-12-08)
  const tp = new Set(targets.map((t) => t.p));
  const used = new Set<number>();
  for (const a of sim.armies.values()) if (a.owner === cid && (tp.has(a.province) || tp.has(a.path[a.path.length - 1]))) used.add(a.id);
  for (const t of targets) {
    // уже кто-то идёт туда
    if ([...sim.armies.values()].some((a) => a.owner === cid && (a.province === t.p || a.path[a.path.length - 1] === t.p))) continue;
    let best: Army | null = null, bd = Infinity;
    for (const a of sim.armies.values()) {
      if (a.owner !== cid || a.inBattle || used.has(a.id) || strength([a]) < t.s * 1.3 + 500) continue;
      const d = sim.moveTicks(null, a.province, t.p);
      if (d < bd) { bd = d; best = a; }
    }
    if (!best) continue;
    used.add(best.id);
    const k = corpsOf(sim, best.id);
    if (k) k.armies = k.armies.filter((id) => id !== best!.id); // из корпуса — на подавление
    best.joinTo = undefined; // и без «идти на соединение» — иначе по прибытии уведут обратно
    sim.orderMove(cid, best.id, t.p, false, 400);
  }
}

/**
 * Фронты ИИ (по мотивам HOI4, как у игрока — sim/command.ts): на каждого врага с сухопутной границей — корпус
 * с приказом «фронт». Армии (кроме мелких — они сначала собираются у столицы) идут на ближайший фронт.
 * Наступает, если не слабее врага, иначе держит линию. Мира нет — корпуса распускаются.
 */
function aiFronts(sim: Simulation, cid: string, enemies: string[]) {
  const mine = [...sim.corps.values()].filter((k) => k.owner === cid);
  if (!enemies.length) {
    for (const k of mine) sim.corps.delete(k.id);
    if (sim.countries.get(cid)?.mobilized) setMobilized(sim, cid, false); // мир — демобилизация
    return;
  }
  const lines = new Map<string, number[]>();
  for (const e of [...enemies].sort()) { const l = frontLine(sim, cid, e); if (l.length) lines.set(e, l); }
  // корпус против врага, с которым больше нет общей линии, — распустить (армии вернутся под обычный ИИ)
  const byEnemy = new Map<string, Corps>();
  for (const k of mine) {
    if (k.order.kind === 'front' && lines.has(k.order.enemy) && !byEnemy.has(k.order.enemy)) byEnemy.set(k.order.enemy, k);
    else sim.corps.delete(k.id);
  }
  if (!lines.size) return;
  const myPower = diplo.power(sim, cid);
  // мобилизация: если враги в сумме сопоставимы с нами (sim/exhaustion.ts)
  let foes = 0;
  for (const e of enemies) foes += diplo.power(sim, e);
  aiMobilize(sim, cid, myPower, foes);
  // ближайший фронт для армии: минимальное расстояние до провинции линии
  const nearestFront = (pid: number) => {
    let best = '', bd = Infinity;
    for (const [e, l] of lines) for (const p of l) {
      const a = sim.prov(pid), b = sim.prov(p);
      let dx = Math.abs(a.x - b.x); dx = Math.min(dx, sim.map.width - dx);
      const d = Math.hypot(dx, a.y - b.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  for (const a of [...sim.armies.values()]) {
    if (a.owner !== cid || totalMen(a) < CORPS.aiMinArmy || corpsOf(sim, a.id) || onRebelDuty(sim, cid, a)) continue;
    const e = nearestFront(a.province);
    if (!e) continue;
    let k = byEnemy.get(e);
    if (!k) { k = createCorps(sim, cid, [a.id]) ?? undefined; if (!k) continue; byEnemy.set(e, k); }
    else k.armies.push(a.id);
  }
  // приказ: наступать, если мы не слабее (с учётом союзников врага в этой войне)
  for (const [e, k] of byEnemy) {
    let theirs = diplo.power(sim, e);
    for (const al of diplo.alliesOf(sim, e)) if (sim.atWar(cid, al)) theirs += diplo.power(sim, al) * 0.5;
    // цель войны достигнута (заняли заметную часть страны) — держим линию и ждём мира, а не добиваем до аннексии
    let owned = 0, taken = 0;
    for (const [p, o] of sim.owners) if (o === e) { owned++; if (sim.controllers.get(p) === cid) taken++; }
    const satisfied = owned > 0 && taken / owned >= CORPS.aiWarGoal;
    const advance = !satisfied && myPower >= theirs * CORPS.aiAdvanceRatio;
    if (k.order.kind !== 'front' || k.order.enemy !== e || k.order.advance !== advance) k.order = { kind: 'front', enemy: e, advance };
  }
}

/** Годовая дипломатия ИИ: договоры, предложения игрокам, объявление войн */
function yearlyDiplomacy(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  const nbs = diplo.neighborsOf(sim, cid);
  const myPower = diplo.power(sim, cid);
  // истечение старых пактов между ИИ (договоры с игроком-человеком не трогаем)
  const pactEnd = sim.tick - AI_PACT_YEARS * sim.ticksPerYear;
  if (sim.treaties.some((t) => t.kind === 'pact' && t.since <= pactEnd && (t.a === cid || t.b === cid))) {
    sim.treaties = sim.treaties.filter((t) => !(t.kind === 'pact' && t.since <= pactEnd && (t.a === cid || t.b === cid) && !sim.players.has(t.a) && !sim.players.has(t.b)));
  }
  for (const n of nbs) {
    if (!sim.countries.get(n)?.alive || sim.atWar(cid, n)) continue;
    const op = diplo.opinion(sim, cid, n, nbs);
    const human = sim.players.has(n);
    // торговля, пакт, союз — ИИ с ИИ сразу, игроку изредка предлагает
    const tryAct = (action: 'trade' | 'pact' | 'alliance') => {
      const ev = diplo.evaluate(sim, cid, n, action);
      if (!ev.accept) return false;
      if (human) { if (sim.rng.chance(0.25)) diplo.act(sim, cid, n, action); return true; }
      // встречное согласие ИИ: проверяем и с другой стороны
      if (!diplo.evaluate(sim, n, cid, action).accept) return false;
      // сильный сосед не обещает ненападения тому, кого сам присматривает как добычу
      if (action === 'pact' && diplo.power(sim, n) >= myPower * 1.7 && sim.rng.chance(0.7)) return false;
      diplo.act(sim, cid, n, action);
      return true;
    };
    if (op >= 10 && sim.hasTech(cid, 'coinage') && !diplo.trading(sim, cid, n) && sim.rng.chance(0.3) && tryAct('trade')) continue;
    if (op >= 0 && !diplo.pact(sim, cid, n) && diplo.power(sim, n) > myPower * 1.2 && sim.rng.chance(0.3) && tryAct('pact')) continue;
    // союзы реже и только при хороших отношениях (плейтест 3: «союзы рандомные и слишком большие»)
    if (op >= 45 && sim.hasTech(cid, 'diplomacy') && !diplo.allied(sim, cid, n) && sim.rng.chance(0.1)) tryAct('alliance');
  }

  // объявление войны: не вассал, не воюет, есть заметно более слабый сосед
  if (sim.tick < sim.ticksPerYear * WAR_GRACE_YEARS || diplo.overlordOf(sim, cid) || sim.enemiesOf(cid).length) return;
  if (c.gold < 0 || c.exhaustion >= 30 || !sim.rng.chance(0.18)) return; // уставшие не начинают новых войн
  let best: { t: string; score: number } | null = null;
  for (const n of nbs) {
    const nc = sim.countries.get(n);
    if (!nc?.alive || diplo.warBlock(sim, cid, n) || diplo.pact(sim, cid, n) || diplo.trading(sim, cid, n)) continue;
    const op = diplo.opinion(sim, cid, n, nbs);
    if (op > 15) continue;
    // сила цели с её союзниками и сюзереном
    let theirs = diplo.power(sim, n);
    for (const a of diplo.alliesOf(sim, n)) theirs += diplo.power(sim, a) * 0.7;
    const ov = diplo.overlordOf(sim, n); if (ov) theirs += diplo.power(sim, ov) * 0.8;
    if (aiGrace(sim, n)) continue; // «Новичок»: первые годы на людей не нападают (sim/difficulty.ts)
    const score = (myPower / Math.max(1, theirs) - op / 100) * warScoreMul(sim, n);
    if (score >= 1.7 && (!best || score > best.score)) best = { t: n, score };
  }
  if (best) sim.declareWar(cid, best.t);
}

/** Мир между ИИ: проигрывающий отдаёт занятое, затяжная война заканчивается белым миром */
function aiPeace(sim: Simulation, cid: string) {
  for (const e of sim.enemiesOf(cid)) {
    const w = sim.wars.find((x) => (x.a === cid && x.b === e) || (x.a === e && x.b === cid));
    if (!w) continue;
    const years = (sim.tick - w.since) / sim.ticksPerYear;
    if (years < 1) continue;
    const occ = [...sim.controllers].filter(([p, ctl]) => ctl === cid && sim.owners.get(p) === e).length;
    const lost = [...sim.controllers].filter(([p, ctl]) => ctl === e && sim.owners.get(p) === cid).length;
    if (sim.players.has(e)) {
      // игроку — окно «Принять / Отказать»: после 5 лет войны, примерно раз в 4 года, пока не ответил на прежнее.
      // Победитель просит занятое, иначе белый мир (обкатка: с игроком, который не знал про мир, войны шли 60–140 лет)
      if (years >= 5 && !sim.pendingPeace.has(`${cid}>${e}`) && sim.rng.chance(0.06)) sim.offerPeace(cid, e, occ > lost);
      continue;
    }
    if (occ > lost && occ > 0 && sim.rng.chance(0.3)) { sim.offerPeace(cid, e, true); continue; }
    if (years > 3 && occ === 0 && lost === 0 && sim.rng.chance(0.2)) { sim.offerPeace(cid, e, false); continue; }
    // устали от войны — ищем белый мир (sim/exhaustion.ts)
    if ((sim.countries.get(cid)?.exhaustion ?? 0) >= 60 && sim.rng.chance(0.25)) sim.offerPeace(cid, e, false);
  }
}
