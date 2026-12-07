// Флот в интерфейсе: панель флота и верфь в прибрежном городе.
import type { Game } from '../game/Game';
import { SHIP_GENS, availShipGen, shipStats } from '../data/ships';
import { genName } from '../data/units';
import { UNIT_CLASSES, type Fleet, type Snapshot } from '../data/types';
import { Flag, Icon } from './Icons';
import { CollapseBtn, collapsedClass } from './Collapse';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');
const shipName = (gen: number) => SHIP_GENS[Math.min(SHIP_GENS.length, Math.max(1, Math.round(gen))) - 1].name;

export function FleetPanel({ game, f, snap, player }: { game: Game; f: Fleet; snap: Snapshot; player: string | null }) {
  const mine = f.owner === player;
  const zone = game.province(f.zone)!;
  const st = shipStats(f.gen);
  const cap = f.ships * st.capacity;
  const men = f.cargo.reduce((t, a) => t + a.men.inf + a.men.cav + a.men.ranged, 0);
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
        <div class="urow"><Icon name="anchor" size={15} /><span class="grow">{shipName(f.gen)}</span><b class="num">{f.ships.toFixed(f.ships < 10 ? 1 : 0).replace('.', ',')} эск.</b></div>
        <div class="stats small">
          <span class="k">Мораль</span><b class={f.morale < 0.35 ? 'neg' : ''}>{Math.round(f.morale * 100)}%</b>
          <span class="k ml">Опыт</span><b>{'★'.repeat(Math.floor(f.exp)) + '☆'.repeat(3 - Math.floor(f.exp))}</b>
          {mine && <><span class="k ml">Содерж.</span><b>{(f.ships * st.upkeep).toFixed(1)}/год</b></>}
        </div>
        <div class="small">На борту: <b>{fmt(men)}</b> из {fmt(cap)} чел.</div>
        {f.cargo.map((a) => (
          <div class="urow small"><span class="grow">{a.name}</span>
            <span class="k">{UNIT_CLASSES.filter((c) => a.men[c] > 0).map((c) => genName(c, a.gen[c])).join(', ')}</span><b class="num">{fmt(a.men.inf + a.men.cav + a.men.ranged)}</b></div>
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
              onClick={() => { if (confirm(`Расформировать «${f.name}»?`)) game.disbandFleet(f.id); }}>Расформировать флот</button>
          </div>
        )}
        {mine && <div class="k small hint">ПКМ: по морю — плыть; по своему порту — зайти; по чужому берегу — высадить армии с борта (−15% к атаке в первом бою).</div>}
      </div>
    </div>
  );
}

/** Верфь в панели своего прибрежного города */
export function Shipyard({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const gen = availShipGen(c.shipGen, c.resources);
  const queue = snap.shipTraining.filter((t) => t.province === pid);
  if (!gen) return <div class="recruit k small">Верфь: не хватает ресурсов для кораблей ({SHIP_GENS[c.shipGen - 1].name}).</div>;
  const g = SHIP_GENS[gen - 1];
  const top = SHIP_GENS[Math.min(SHIP_GENS.length, c.shipGen) - 1];
  const why = c.gold < g.cost.gold ? 'не хватает золота' : c.production < g.cost.production ? 'не хватает производства' : null;
  return (
    <div class="recruit">
      <div class="row gap">
        <span class="k small grow">Верфь</span>
        {[1, 5].map((n) => (
          <button class="unit-btn ship" disabled={!!why} title={`${g.name}: ${g.cost.gold} золота, ${g.cost.production} производства за эскадру. Перевозит ${fmt(g.capacity)} чел. Постройка ≈ ${game.ticksToText(g.trainTicks)} (гавань ускоряет).${gen < c.shipGen ? `\n${top.name}: не хватает ресурса` : ''}`}
            onClick={() => game.buildShips(pid, n)}>
            <Icon name="anchor" size={15} /><span>{g.name} ×{n}</span><span class={'cost' + (why ? ' neg' : '')}>{why ?? `${g.cost.gold * n}з · ${g.cost.production * n}п`}</span>
          </button>
        ))}
      </div>
      {queue.map((t) => (
        <div class="tr-row"><Icon name="anchor" size={13} /><span class="grow small">{shipName(t.gen)}</span>
          <div class="tr-bar"><div style={{ width: `${Math.round((1 - t.left / t.total) * 100)}%` }} /></div><span class="small k">{game.ticksToText(t.left)}</span></div>
      ))}
    </div>
  );
}
