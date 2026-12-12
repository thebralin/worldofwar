// Флот в интерфейсе: панель флота и верфь в прибрежном городе.
import { useState } from 'preact/hooks';
import { askThen } from './Confirm';
import type { Game } from '../game/Game';
import { SHIP_CLASSES, SHIP_TYPES, availShipGen, shipGenDef, shipStats, type ShipClass } from '../data/ships';
import { genName, sumMen } from '../data/units';
import { UNIT_CLASSES, type Fleet, type Snapshot } from '../data/types';
import { Flag, Icon } from './Icons';
import { CollapseBtn, collapsedClass } from './Collapse';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');
const shipName = (cls: ShipClass, gen: number) => shipGenDef(cls, gen)?.name ?? SHIP_TYPES[cls].short;
const shipsText = (n: number) => n.toFixed(n < 10 ? 1 : 0).replace('.0', '').replace('.', ',');

export function FleetPanel({ game, f, snap, player }: { game: Game; f: Fleet; snap: Snapshot; player: string | null }) {
  const mine = f.owner === player;
  const zone = game.province(f.zone)!;
  const cap = f.ships.transport * shipStats(f.gen.transport, 'transport').capacity;
  const upkeep = SHIP_CLASSES.reduce((s, c) => s + (f.ships[c] > 0 ? f.ships[c] * shipStats(f.gen[c], c).upkeep : 0), 0);
  const men = f.cargo.reduce((t, a) => t + sumMen(a.men), 0);
  const dest = f.landAt ? game.province(f.landAt)?.name : f.path.length ? game.province(f.path[f.path.length - 1])?.name : null;
  // армии рядом, которые могут сесть
  const near = mine ? snap.armies.filter((a) => a.owner === f.owner && !a.inBattle && !a.path.length && (a.province === f.zone || (zone.sea && zone.neighbors.includes(a.province)))) : [];
  return (
    <div class={'p side' + collapsedClass(game, 'fleet')}>
      <div class="bar">
        <span class="row ell"><Flag cid={f.owner} color={game.countryColors.get(f.owner)!} w={22} h={15} /><span class="h ell">{f.name}</span></span>
        <span class="row">
          <CollapseBtn game={game} k="fleet" />
          <button class="x" aria-label="Закрыть" onClick={() => game.select(0)}><Icon name="close" size={14} /></button>
        </span>
      </div>
      <div class="body">
        <div class="k small">{mine ? '' : game.countryNames.get(f.owner) + ' · '}{zone.sea ? zone.name : `порт ${zone.name}`}</div>
        {SHIP_CLASSES.filter((c) => f.ships[c] > 0.01).map((c) => (
          <div class="urow" title={`${SHIP_TYPES[c].name}: ${SHIP_TYPES[c].hint}`}><Icon name={SHIP_TYPES[c].icon} size={15} /><span class="grow">{shipName(c, f.gen[c])}</span><b class="num">{shipsText(f.ships[c])} эск.</b></div>
        ))}
        <div class="stats small">
          <span class="k">Мораль</span><b class={f.morale < 0.35 ? 'neg' : ''}>{Math.round(f.morale * 100)}%</b>
          <span class="k ml">Опыт</span><b>{'★'.repeat(Math.floor(f.exp)) + '☆'.repeat(3 - Math.floor(f.exp))}</b>
          {mine && <><span class="k ml">Содерж.</span><b>{upkeep.toFixed(1)}/год</b></>}
        </div>
        {cap > 0 ? <div class="small">На борту: <b>{fmt(men)}</b> из {fmt(cap)} чел.</div> : mine && <div class="k small">Армии везут только транспорты — без них флот не берёт войска.</div>}
        {f.cargo.map((a) => (
          <div class="urow small"><span class="grow">{a.name}</span>
            <span class="k">{UNIT_CLASSES.filter((c) => a.men[c] > 0).map((c) => genName(c, a.gen[c])).join(', ')}</span><b class="num">{fmt(sumMen(a.men))}</b></div>
        ))}
        {f.inBattle && <div class="state bad">Морской бой</div>}
        {!f.inBattle && dest && <div class="state">{f.landAt ? 'Высадка' : 'Курс'} → {dest} {mine && <button class="mini ml" onClick={() => game.fleetStop(f.id)}>Стоп</button>}</div>}
        {mine && !f.inBattle && !f.path.length && (
          <div class="row gap">
            {near.map((a) => <button class="mini" title={`Погрузить «${a.name}» на корабли`} onClick={() => game.embark(a.id, f.id)}>Погрузить: {a.name}</button>)}
            {!zone.sea && f.cargo.length > 0 && <button class="mini accent-btn" onClick={() => game.unload(f.id)}>Высадить в порту</button>}
          </div>
        )}
        {mine && !f.inBattle && (
          <div class="row gap">
            <button class="mini red ml-auto" disabled={f.cargo.length > 0} title={f.cargo.length ? 'Сначала высадите армии с борта' : 'Списать корабли: содержание перестанет списываться'}
              onClick={() => { askThen(`Расформировать «${f.name}»?`, () => { game.disbandFleet(f.id); }, { ok: 'Расформировать' }); }}>Расформировать флот</button>
          </div>
        )}
        {mine && <div class="k small hint">{game.store.get().touch ? 'Касание' : 'ПКМ'}: по морю — плыть; по своему порту — зайти; по чужому берегу — высадить армии с борта (−15% к атаке в первом бою).</div>}
      </div>
    </div>
  );
}

/** Верфь в панели своего прибрежного города: эскадра любого открытого типа */
export function Shipyard({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const [qty, setQty] = useState(1);
  const queue = snap.shipTraining.filter((t) => t.province === pid);
  const open = SHIP_CLASSES.filter((k) => SHIP_TYPES[k].gens.slice(0, c.shipGen).some((g) => g));
  return (
    <div class="recruit">
      <div class="row gap">
        <span class="k small grow">Верфь — эскадры</span>
        {[1, 5].map((n) => <button class={'mini' + (qty === n ? ' on' : '')} onClick={() => setQty(n)}>×{n}</button>)}
      </div>
      <div class="row gap">
        {open.map((k) => {
          const gen = availShipGen(c.shipGen, c.resources, k);
          const g = gen ? SHIP_TYPES[k].gens[gen - 1]! : null;
          const top = SHIP_TYPES[k].gens[Math.min(6, c.shipGen) - 1];
          const why = !g ? `нужно: ${top?.needs ?? 'ресурс'}` : c.gold < g.cost.gold * qty ? 'не хватает золота' : c.production < g.cost.production * qty ? 'не хватает производства' : null;
          return (
            <button class="unit-btn ship" disabled={!g || !!why}
              title={g ? `${g.name} (${SHIP_TYPES[k].name}). ${SHIP_TYPES[k].hint}\n${g.cost.gold} золота, ${g.cost.production} производства за эскадру${g.capacity ? `, перевозит ${fmt(g.capacity)} чел.` : ''}. Постройка ≈ ${game.ticksToText(g.trainTicks)} (гавань ускоряет).${top && gen < c.shipGen ? `\n${top.name}: не хватает ресурса` : ''}` : SHIP_TYPES[k].hint}
              onClick={() => game.buildShips(pid, qty, k)}>
              <Icon name={SHIP_TYPES[k].icon} size={15} /><span>{g?.name ?? SHIP_TYPES[k].short}</span>
              <span class={'cost' + (why ? ' neg' : '')}>{why ?? `${g!.cost.gold * qty}з · ${g!.cost.production * qty}п`}</span>
            </button>
          );
        })}
      </div>
      {queue.map((t) => (
        <div class="tr-row"><Icon name={SHIP_TYPES[t.cls ?? 'line'].icon} size={13} /><span class="grow small">{shipName(t.cls ?? 'line', t.gen)}</span>
          <div class="tr-bar"><div style={{ width: `${Math.round((1 - t.left / t.total) * 100)}%` }} /></div><span class="small k">{game.ticksToText(t.left)}</span></div>
      ))}
    </div>
  );
}
