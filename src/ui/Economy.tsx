// Окна этапа 3: дерево технологий, экономика, постройки города.
import type { Game } from '../game/Game';
import { askThen } from './Confirm';
import { TECHS, TECH_BY_ID, techCost } from '../data/tech';
import { BUILDINGS, BUILDING_BY_ID, slotsFor } from '../data/buildings';
import { GENERATIONS, availGen, branchBlock, missingFor } from '../data/units';
import { RESOURCE_ERA, RESOURCE_RU } from '../data/config';
import { CITY_LEVELS } from '../data/cities';
import type { CityFocus, CountryState, Resource, Snapshot, UnitClass } from '../data/types';
import { FOCUS_ORDER, FOCUS_RU, QUEUE_MAX } from '../sim/governor';
import { Icon } from './Icons';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');

/** Мини-индикатор исследования в верхней панели */
export function ResearchChip({ game, c }: { game: Game; c: CountryState }) {
  const t = c.research ? TECH_BY_ID.get(c.research) : null;
  const cost = t ? techCost(t, c.provinces) : 0;
  const pct = t ? Math.min(100, Math.round((c.science / cost) * 100)) : 0;
  return (
    <button class={'p research-chip' + (t ? '' : ' idle')} onClick={() => game.openModal({ kind: 'tech' })} title={t ? `Исследуется: ${t.name} — ${pct}%. Открыть дерево технологий` : 'Открыть дерево технологий'}>
      <Icon name="flask" color="#b99cf0" size={16} />
      {t ? (
        <span class="rc-body"><span class="small">{t.name}</span><span class="rc-bar"><span style={{ width: `${pct}%` }} /></span></span>
      ) : <span class="small">Выберите исследование</span>}
    </button>
  );
}

const RES_INFO: Record<Resource, string> = {
  horses: 'конница I–IV; 3+ провинции — +10% атаки конницы',
  wood: 'катапульты и требушеты',
  iron: '+10% атаки пехоты; латники, пушки и артиллерия',
  copper: 'пехота дешевле на 20% золота',
  saltpeter: 'порох: +15% атаки пехоты и дальнего удара',
  coal: '+20% производства',
  oil: 'танки, авиация, ракеты, мотопехота',
  rubber: 'танки и авиация на 25% дешевле',
};
const RES_ORDER: Resource[] = ['horses', 'wood', 'iron', 'copper', 'saltpeter', 'coal', 'oil', 'rubber'];

export function EconomyWindow({ game, snap }: { game: Game; snap: Snapshot }) {
  const me = game.store.get().player!;
  const c = snap.countries[me];
  // столица первой, дальше — по размеру и названию (раньше — в порядке номеров провинций, вперемешку)
  const cities = snap.cities.filter((p) => game.owners.get(p) === me).sort((a, b) =>
    Number(snap.capitals[me] === b) - Number(snap.capitals[me] === a) || (snap.cityLevels[b] ?? 1) - (snap.cityLevels[a] ?? 1)
    || (game.province(a)?.name ?? '').localeCompare(game.province(b)?.name ?? '', 'ru'));
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="h">Экономика</span><button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <div class="eco-top">
            <div class="eco-box">
              <div class="k small">Доход в год</div>
              <div class="fc-row"><span>Золото (до содержания)</span><b class="pos">+{(c.income.gold + c.upkeep).toFixed(1)}</b></div>
              <div class="fc-row"><span>Содержание армий</span><b class="neg">−{c.upkeep.toFixed(1)}</b></div>
              <div class="fc-row"><span>Итого золота</span><b class={c.income.gold >= 0 ? 'pos' : 'neg'}>{c.income.gold >= 0 ? '+' : '−'}{Math.abs(c.income.gold).toFixed(1)}</b></div>
              <div class="fc-row"><span>Производство</span><b>+{c.income.production.toFixed(1)}</b></div>
              <div class="fc-row"><span>Наука</span><b>+{c.income.science.toFixed(1)}</b></div>
              <div class="fc-row"><span>Людские ресурсы</span><b>+{fmt(c.income.manpower)}</b></div>
            </div>
            <div class="eco-box">
              <div class="k small">Стратегические ресурсы</div>
              {RES_ORDER.filter((r) => RESOURCE_ERA[r] <= c.era).map((r) => (
                <div class="res-row">
                  <b class={(c.resources[r] ?? 0) > 0 ? '' : 'neg'}>{RESOURCE_RU[r]}: {c.resources[r] ?? 0}{c.traded.includes(r) ? ' (торговля)' : ''}</b>
                  <span class="k small">{RES_INFO[r]}</span>
                </div>
              ))}
              <div class="k small">Ресурсы дают провинции на карте (видно в панели провинции). Занятые врагом не считаются. {(() => { const later = (Object.keys(RESOURCE_ERA) as Resource[]).filter((r) => RESOURCE_ERA[r] > c.era).map((r) => RESOURCE_RU[r]); return later.length ? `С новыми эпохами станут нужны: ${later.join(', ')}.` : ''; })()}</div>
            </div>
          </div>
          <GovernorBox game={game} snap={snap} me={me} />
          <div class="k small">Города ({cities.length}) — нажмите, чтобы открыть</div>
          <div class="city-list">
            {cities.map((pid) => {
              const p = game.province(pid)!;
              const isCap = snap.capitals[me] === pid;
              const inc = game.provinceIncome(pid, true, isCap, c.era);
              const b = snap.buildings[pid] ?? [];
              const k = snap.construction.find((x) => x.province === pid);
              return (
                <button class="city-row" onClick={() => { game.select(pid); game.openModal(null); game.focus(pid); }}>
                  <span class="cr-name">{isCap ? '★ ' : '■ '}{p.name}</span>
                  <span class="small k">{CITY_LEVELS[snap.cityLevels[pid] ?? 1].name} · {b.map((x) => BUILDING_BY_ID.get(x)?.name).join(', ') || 'без построек'}{k ? ` · строится ${BUILDING_BY_ID.get(k.building)?.name}` : ''}{snap.buildQueue[pid]?.length ? ` · в очереди ${snap.buildQueue[pid].length}` : ''}{snap.cityFocus[pid] ? ` · уклон: ${FOCUS_RU[snap.cityFocus[pid]]}` : ''}</span>
                  <span class="small ml-auto">{b.length}/{slotsFor(snap.cityLevels[pid] ?? 1, isCap, c.techs)} · +{inc.gold.toFixed(1)} з</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Цепочка «ниже» постройки (university → library) */
const chainBelow = (id: string) => { const out: string[] = []; for (let x = BUILDING_BY_ID.get(id)?.upgradeOf; x; x = BUILDING_BY_ID.get(x)?.upgradeOf) out.push(x); return out; };

/**
 * Постройки в панели своего города: построено, стройка, очередь до 5 (решение 2026-11-20),
 * выбор постройки (ставит в очередь — начнётся сразу, если город свободен и хватает денег), уклон губернатора.
 */
export function CityBuildings({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const have = snap.buildings[pid] ?? [];
  const isCap = snap.capitals[me] === pid;
  const slots = slotsFor(snap.cityLevels[pid] ?? 1, isCap, c.techs);
  const k = snap.construction.find((x) => x.province === pid);
  const queue = snap.buildQueue[pid] ?? [];
  const p = game.province(pid)!;
  const techOk = (id: string) => { const ts = TECHS.filter((x) => x.building === id); return !ts.length || ts.some((t) => c.techs.includes(t.id)); };
  // запланировано: построено + стройка + очередь (та же проверка, что governor.queueBlock)
  const planned = [...have, ...(k ? [k.building] : []), ...queue];
  const done = (id: string) => planned.includes(id) || planned.some((h) => chainBelow(h).includes(id));
  const usedSlots = planned.filter((x) => !BUILDING_BY_ID.get(x)?.upgradeOf).length;
  const fits = (b: typeof BUILDINGS[number]) => !done(b.id) && !(b.coastal && !p.coastal) && (b.upgradeOf ? planned.includes(b.upgradeOf) : true);
  const upgrades = BUILDINGS.filter((b) => b.upgradeOf && fits(b) && techOk(b.id));
  const options = BUILDINGS.filter((b) => !b.upgradeOf && fits(b) && techOk(b.id));
  const locked = BUILDINGS.filter((b) => !b.upgradeOf && !done(b.id) && !techOk(b.id)).length;
  const full = queue.length >= QUEUE_MAX;
  const why = (id: string): string | null => {
    const b = BUILDING_BY_ID.get(id)!;
    if (full) return `в очереди уже ${QUEUE_MAX}`;
    if (!b.upgradeOf && usedSlots >= slots) return 'нет свободных мест';
    return null;
  };
  // подпись цены: если город свободен и денег нет — честно говорим, что встанет в очередь
  const costText = (b: typeof BUILDINGS[number]) => `${b.cost.gold}з · ${b.cost.production}п`;
  const willWait = (b: typeof BUILDINGS[number]) => !!k || queue.length > 0 || c.gold < b.cost.gold || c.production < b.cost.production;
  const own = snap.cityFocus[pid];
  const general = snap.govFocus[me] ?? 'manual';
  return (
    <div class="buildings">
      <div class="k small">Постройки {have.length}/{slots}</div>
      <div class="row gap">
        <span class="k small">Губернатор</span>
        <select class="sb-sel wide grow" value={own ?? ''} title="Уклон губернатора: при пустой очереди город сам строит по уклону (тратит не больше 30% казны)"
          onChange={(e) => { const v = (e.target as HTMLSelectElement).value; game.setFocus(v ? (v as CityFocus) : null, pid); }}>
          <option value="">как у страны ({FOCUS_RU[general]})</option>
          {(Object.keys(FOCUS_RU) as CityFocus[]).map((f) => <option value={f}>{FOCUS_RU[f]}</option>)}
        </select>
      </div>
      <div class="b-have">
        {have.map((id) => <span class="b-chip" title={BUILDING_BY_ID.get(id)?.desc}>{BUILDING_BY_ID.get(id)?.name}</span>)}
        {k && (
          <button class="b-chip building" title="Строится. Нажмите, чтобы отменить стройку (вернётся цена за непостроенную часть)"
            onClick={() => { askThen(`Отменить стройку «${BUILDING_BY_ID.get(k.building)?.name}»?`, () => { game.cmd((c) => ({ type: 'cancelBuild', country: c, province: pid })); }, { ok: 'Отменить стройку' }); }}>
            {BUILDING_BY_ID.get(k.building)?.name} · {game.ticksToText(k.left)} ×
          </button>
        )}
      </div>
      {queue.length > 0 && (
        <div class="b-have">
          <span class="k small">Очередь:</span>
          {queue.map((id, i) => (
            <button class="b-chip queued" title="Убрать из очереди (вместе с её улучшениями дальше в очереди)" onClick={() => game.unqueueBuild(pid, i)}>
              {i + 1}. {BUILDING_BY_ID.get(id)?.name} ×
            </button>
          ))}
        </div>
      )}
      {upgrades.length > 0 && (
        <div class="b-opts">
          {upgrades.map((b) => {
            const w = why(b.id);
            return (
              <button class="b-opt up" disabled={!!w} title={`Улучшение «${BUILDING_BY_ID.get(b.upgradeOf!)?.name}» — место не занимает. ${b.desc}. ${b.cost.gold} золота, ${b.cost.production} производства, ≈ ${game.ticksToText(b.ticks)}${willWait(b) ? '\nВстанет в очередь' : ''}${w ? `\n${w}` : ''}`}
                onClick={() => game.queueBuild(pid, b.id)}>
                <b>↑ {b.name}</b><span class="cost">{w ?? (willWait(b) ? `+ в очередь · ${costText(b)}` : costText(b))}</span>
              </button>
            );
          })}
        </div>
      )}
      {usedSlots >= slots && options.length > 0 && <div class="k small">Свободных мест нет — доступны только улучшения.</div>}
      {usedSlots < slots && options.length === 0 && <div class="k small">{locked > 0 ? 'Постройки открываются технологиями — откройте «Науку».' : 'Все доступные постройки уже есть или в очереди.'}</div>}
      {usedSlots < slots && options.length > 0 && (
        <div class="b-opts">
          {options.map((b) => {
            const w = why(b.id);
            return (
              <button class="b-opt" disabled={!!w} title={`${b.desc}. ${b.cost.gold} золота, ${b.cost.production} производства, ≈ ${game.ticksToText(b.ticks)}${willWait(b) ? '\nВстанет в очередь' : ''}${w ? `\n${w}` : ''}`}
                onClick={() => game.queueBuild(pid, b.id)}>
                <b>{b.name}</b><span class="cost">{w ?? (willWait(b) ? `+ в очередь · ${costText(b)}` : costText(b))}</span>
              </button>
            );
          })}
        </div>
      )}
      {usedSlots < slots && options.length > 0 && locked > 0 && <div class="k small">Ещё {locked} откроются технологиями.</div>}
    </div>
  );
}

/** Окно «Экономика»: общий уклон губернаторов и «Построить во всех городах» */
function GovernorBox({ game, snap, me }: { game: Game; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const general = snap.govFocus[me] ?? 'manual';
  const techOk = (id: string) => { const ts = TECHS.filter((x) => x.building === id); return !ts.length || ts.some((t) => c.techs.includes(t.id)); };
  const avail = BUILDINGS.filter((b) => techOk(b.id));
  return (
    <div class="eco-box">
      <div class="k small">Губернаторы городов</div>
      <div class="row gap wrap">
        {(Object.keys(FOCUS_RU) as CityFocus[]).map((f) => (
          <button class={'mini' + (general === f ? ' on' : '')} title={f === 'manual' ? 'Города строят только то, что вы поставили в очередь' : `Когда очередь пуста, город сам строит: ${FOCUS_ORDER[f].map((id) => BUILDING_BY_ID.get(id)?.name).join(', ')}`}
            onClick={() => game.setFocus(f)}>{FOCUS_RU[f]}</button>
        ))}
      </div>
      <div class="k small">Общий уклон для всех городов (новые и автопоселения — тоже). В городе можно задать свой. Губернатор тратит на постройку не больше 30% казны.</div>
      <div class="row gap wrap">
        <span class="k small">Построить во всех городах:</span>
        <select class="sb-sel wide" value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) game.buildAll(v); (e.target as HTMLSelectElement).value = ''; }}>
          <option value="">— выбрать постройку —</option>
          {avail.map((b) => <option value={b.id}>{b.upgradeOf ? '↑ ' : ''}{b.name} ({b.cost.gold}з)</option>)}
        </select>
      </div>
    </div>
  );
}

const NEED_RU: Partial<Record<Resource, string>> = { horses: 'нужны лошади', wood: 'нужно дерево', iron: 'нужно железо', oil: 'нужна нефть' };

/** Почему класс нельзя нанять вовсе (null — можно) */
export const resourceNeed = (c: CountryState, unit: UnitClass): string | null => {
  const block = branchBlock(unit, c.gens);
  if (block) return block;
  if (availGen(unit, c.gens[unit], c.resources) > 0) return null;
  const r = GENERATIONS[unit][0].needs;
  return r ? NEED_RU[r] ?? `нужно: ${RESOURCE_RU[r]}` : 'нельзя';
};

/** Подсказка: изучено лучшее поколение, но не хватает ресурса (нанимается старое) */
export const resourceHint = (c: CountryState, unit: UnitClass): string | null => {
  const m = missingFor(unit, c.gens[unit], c.resources);
  if (!m) return null;
  return `${GENERATIONS[unit][m.gen - 1].name}: ${NEED_RU[m.res] ?? `нужно: ${RESOURCE_RU[m.res]}`}`;
};
