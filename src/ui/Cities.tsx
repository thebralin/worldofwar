// Город в панели провинции: уровень и рост, основание нового города, разграбление (решение 2026-11-19).
import type { Game } from '../game/Game';
import { askThen } from './Confirm';
import { CITY, CITY_LEVELS, MAX_CITY_LEVEL, foundCostFor, plunderGold, yearsPerLevel } from '../data/cities';
import { ECONOMY } from '../data/config';
import type { Snapshot } from '../data/types';
import { COLONIZE, colonizeCost, settleSlots } from '../data/colonies';
import { GENERATIONS, recruitOffer } from '../data/units';
import { slotsFor } from '../data/buildings';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');

/** Уровень, полоска роста и срок до следующего уровня */
export function CityGrowth({ game, pid, snap }: { game: Game; pid: number; snap: Snapshot }) {
  const owner = game.owners.get(pid);
  const lvl = snap.cityLevels[pid] ?? 1;
  const g = snap.cityGrowth[pid] ?? 0;
  const era = owner ? snap.countries[owner]?.era ?? 1 : 1;
  const max = CITY.maxLevelByEra[era] ?? MAX_CITY_LEVEL;
  const region = snap.regionSize[pid] ?? 0;
  const occupied = game.controller(pid) !== owner;
  const besieged = snap.sieges.some((s) => s.province === pid);
  const years = Math.ceil(yearsPerLevel(lvl, region, era) * (1 - g));
  const def = CITY_LEVELS[lvl];
  // места — с бонусом столицы и технологий, как в «Экономике» и вкладке «Постройки» (ночная проверка 2026-12-09: было базовое число уровня)
  const slots = owner && snap.countries[owner] ? slotsFor(lvl, snap.capitals[owner] === pid, snap.countries[owner].techs) : def.slots;
  let state: string;
  if (occupied) state = 'под оккупацией — город приходит в упадок';
  else if (besieged) state = 'в осаде — рост остановлен';
  else if (lvl >= max) state = lvl >= MAX_CITY_LEVEL ? 'наибольший размер' : 'предел размера в эту эпоху';
  // срок в сотни лет выглядел как ошибка («следующий уровень ≈ 2004 г.» в 264 г. до н.э.) — пишем, почему город почти не растёт
  else if (years * (snap.calRate ?? 1) > 150) state = region ? `растёт очень медленно (больше ${Math.floor(years * (snap.calRate ?? 1) / 50) * 50} лет) · округа ${region} пров.` : 'почти не растёт: у города нет сельской округи (соседние провинции тянутся к другим городам)';
  else state = `следующий уровень ≈ ${game.ticksToText(years * 48)} · округа ${region} пров.`;
  return (
    <div class="city-growth">
      <div class="row gap small">
        <b>{def.name}</b><span class="k">ур. {lvl}/{MAX_CITY_LEVEL}</span>
        <span class="k ml-auto" title="Доход города, места под постройки, людские ресурсы, сколько отрядов обучается одновременно">
          доход ×{def.income} · мест {slots} · обучение {def.training} отр.
        </span>
      </div>
      <div class="rc-bar"><span style={{ width: `${Math.round((lvl >= max ? 1 : g) * 100)}%` }} /></div>
      <div class="k small">{state}</div>
    </div>
  );
}

/** Есть ли город или закладка ближе CITY.foundMinDist шагов: 0..minDist−1 (та же проверка, что в симуляции) */
function cityNear(game: Game, snap: Snapshot, pid: number): boolean {
  const busy = (p: number) => snap.cities.includes(p) || snap.founding.some((f) => f.province === p);
  const land = game.data.map.landCount;
  const seen = new Set([pid]); let frontier = [pid];
  for (let d = 0; d < CITY.foundMinDist; d++) {
    const next: number[] = [];
    for (const p of frontier) {
      if (busy(p)) return true;
      for (const n of game.province(p)!.neighbors) if (n <= land && !seen.has(n)) { seen.add(n); next.push(n); }
    }
    frontier = next;
  }
  return false;
}

/** Своя сельская провинция: основать город или следить за стройкой */
export function FoundCity({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const f = snap.founding.find((x) => x.province === pid);
  if (f) {
    return (
      <div class="city-growth">
        <div class="k small">Строится новый город — {game.ticksToText(f.left)}</div>
        <div class="rc-bar"><span style={{ width: `${Math.round((1 - f.left / f.total) * 100)}%` }} /></div>
      </div>
    );
  }
  const own = snap.cities.filter((p) => game.owners.get(p) === me).length;
  const cost = foundCostFor(own);
  const why = !c.techs.includes(CITY.foundTech) ? 'нужна технология «Градостроительство»'
    : snap.colonies.includes(pid) ? 'в колонии город не основать'
    : cityNear(game, snap, pid) ? `слишком близко к другому городу (нужно не меньше ${CITY.foundMinDist} переходов)`
    : c.gold < cost.gold ? 'не хватает золота' : c.production < cost.production ? 'не хватает производства'
    : c.manpower < cost.manpower ? 'не хватает людских ресурсов' : null;
  return (
    <div class="row gap">
      <button class="mini" disabled={!!why} title={`Новый город появится Поселением через ≈ ${game.ticksToText(CITY.foundTicks)}. Округа пересчитается — ближние провинции перейдут к нему.${why ? `\n${why}` : ''}`}
        onClick={() => game.foundCity(pid)}>■ Основать город</button>
      <span class={'small ' + (why ? 'neg' : 'k')}>{why ?? `${cost.gold}з · ${cost.production}п · ${fmt(cost.manpower)} чел.`}</span>
    </div>
  );
}

/**
 * Ничейная земля: освоение без войск через очередь (решение 2026-11-20) или дальняя колония армией.
 * Та же логика, что sim/colonies.ts (colonizeKind / settleBlock).
 */
export function ColonizeHint({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const p = game.province(pid)!;
  const queue = snap.settleQueue[me] ?? [];
  const links = p.straits ? p.neighbors.concat(p.straits) : p.neighbors;
  const near = links.filter((n) => game.owners.get(n) === me);
  const viaQueue = links.some((n) => queue.includes(n));
  const kind = near.some((n) => !snap.colonies.includes(n)) ? 'expand' : near.length ? 'colony' : viaQueue ? 'later' : c.techs.includes(COLONIZE.colonyTech) ? 'far' : null;
  const at = queue.indexOf(pid);
  const cost = colonizeCost(c.provinces, false);
  const slots = settleSlots(c.techs);
  const mode = game.store.get().settleMode;
  const modeBtn = <button class={'mini' + (mode ? ' on' : '')} title="Режим освоения: клик по ничейной земле — в очередь / из очереди, Shift+рамка — все ничейные в рамке"
    onClick={() => game.setSettleMode(!mode)}>{mode ? 'Готово' : 'Осваивать несколько…'}</button>;
  if (at >= 0) {
    const prog = snap.settleProgress[pid];
    const note = snap.settleNote[me];
    return (
      <div class="city-growth">
        <div class="row gap small">
          <b>Осваивается</b><span class="k">в очереди №{at + 1} · одновременно {slots}</span>
          <button class="mini ml-auto" onClick={() => game.unsettle([pid])}>Убрать</button>
        </div>
        <div class="rc-bar"><span style={{ width: `${Math.round((prog ?? 0) * 100)}%` }} /></div>
        <div class={'small ' + (note && prog !== undefined ? 'neg' : 'k')}>
          {prog !== undefined ? (note ? `стоит: ${note}` : `≈ ${game.ticksToText(Math.ceil((1 - prog) * COLONIZE.ticks))}`) : at >= slots ? 'ждёт очереди' : 'ждёт, пока освоят соседнюю провинцию'}
        </div>
        <div class="row gap">{modeBtn}</div>
      </div>
    );
  }
  if (kind === 'far') {
    const cc = colonizeCost(c.provinces, true);
    return <div class="small k">Дальняя колония: приведите армию (по морю — на кораблях) — ≈ {game.ticksToText(COLONIZE.ticks * COLONIZE.colonyTicksMul)}, {cc.gold} золота и {fmt(cc.manpower)} чел. Колония даёт половину золота и производства, людей не даёт; через {COLONIZE.integrateLinked}–{COLONIZE.integrateFar} лет станет своей землёй.</div>;
  }
  if (!kind) return <div class="k small">Далеко от наших земель. Осваивать можно ничейные провинции рядом со своими; дальние — колониями после технологии «Колонизация».</div>;
  return (
    <div class="city-growth">
      <div class="row gap">
        <button class="mini accent-btn" disabled={queue.length >= COLONIZE.maxQueue} onClick={() => game.settle([pid])}>Осваивать</button>
        {modeBtn}
      </div>
      <div class="small k">
        Без войск: ≈ {game.ticksToText(COLONIZE.ticks)}, {cost.gold} золота и {fmt(cost.manpower)} чел. (списывается постепенно).
        {kind === 'colony' ? ' Рядом только наши колонии — станет колонией.' : kind === 'later' ? ' Начнётся после соседней провинции из очереди.' : ''}
      </div>
    </div>
  );
}

/** Своя колония: сколько лет до превращения в свою землю и найм колониальной пехоты */
export function ColonyInfo({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const years = snap.colonyYears[pid] ?? 0;
  const tech = c.techs.includes(COLONIZE.integrateTech);
  const owner = game.owners.get(pid);
  if (owner !== me) return null;
  // связь с метрополией по суше (тот же обход, что coloniesYearly)
  const linked = (() => {
    const seen = new Set([pid]); let frontier = [pid];
    while (frontier.length) {
      const next: number[] = [];
      for (const p of frontier) for (const n of game.province(p)!.neighbors) {
        if (seen.has(n) || game.owners.get(n) !== me) continue;
        if (!snap.colonies.includes(n)) return true;
        seen.add(n); next.push(n);
      }
      frontier = next;
    }
    return false;
  })();
  const left = (linked ? COLONIZE.integrateLinked : COLONIZE.integrateFar) - years;
  const text = linked ? `связана с метрополией по суше — станет своей землёй через ≈ ${Math.max(0, left)} игр. лет`
    : tech ? `без связи по суше — станет своей землёй через ≈ ${Math.max(0, left)} игр. лет`
    : `без связи по суше — станет своей землёй через ${COLONIZE.integrateFar} лет после технологии «Пароходы»`;
  const base = recruitOffer('inf', c.gens.inf, c.resources);
  const g = base?.cost ?? GENERATIONS.inf[0].cost;
  const cost = { gold: Math.round(g.gold * COLONIZE.colonialCost), production: Math.round(g.production * COLONIZE.colonialCost), manpower: COLONIZE.colonialMen };
  const ok = c.gold >= cost.gold && c.production >= cost.production && c.manpower >= cost.manpower && game.controller(pid) === me;
  return (
    <div class="city-growth">
      <div class="k small">Колония ({years} игр. лет): {text}.</div>
      <div class="row gap">
        <button class="mini" disabled={!ok} title={`Колониальная пехота: отряд ${COLONIZE.colonialMen} чел. (сила ×0,6 от пехоты), обучается на месте вдвое быстрее. ${cost.gold} золота, ${cost.production} производства`}
          onClick={() => game.recruitColonial(pid, 1)}>Колониальная пехота</button>
        <span class="small k">{cost.gold}з · {cost.production}п · {COLONIZE.colonialMen} чел.</span>
      </div>
    </div>
  );
}

/** Занятый нами вражеский город: разграбить */
export function SackCity({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const owner = game.owners.get(pid);
  if (!owner || owner === me || game.controller(pid) !== me) return null;
  const last = snap.sacked[pid];
  const cooldown = last !== undefined && snap.tick - last < CITY.sackCooldownYears * 48;
  const army = snap.armies.some((a) => a.province === pid && a.owner === me && !a.inBattle);
  const era = snap.countries[owner]?.era ?? 1;
  const gold = plunderGold(game.province(pid)?.pop ?? 0, snap.cityLevels[pid] ?? 1, ECONOMY.goldPerPop, ECONOMY.eraYield[era] ?? 1);
  const why = cooldown ? 'недавно разграблен — грабить нечего' : !army ? 'в городе должна стоять наша армия' : null;
  return (
    <div class="row gap">
      <button class="mini red" disabled={!!why}
        title={`Разграбить: ≈ ${fmt(gold)} золота сразу. Город теряет уровень и одну постройку, хозяин сильно обидится (−30 к отношениям), угроза +3.${why ? `\n${why}` : ''}`}
        onClick={() => { askThen(`Разграбить ${game.province(pid)?.name}? Город потеряет уровень.`, () => { game.sack(pid); }, { ok: 'Разграбить' }); }}>Разграбить</button>
      <span class={'small ' + (why ? 'k' : 'pos')}>{why ?? `≈ +${fmt(gold)} золота`}</span>
    </div>
  );
}
