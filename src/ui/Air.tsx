// Авиация в интерфейсе (фаза 5): раздел «Аэродром» во вкладке войск своего города —
// постройка эскадрилий, миссии, цель бомбардировки, перебазирование.
import { useState } from 'preact/hooks';
import { askThen } from './Confirm';
import type { Game } from '../game/Game';
import { AIR_GENS, AIR_MISSION_HINT, AIR_MISSION_RU, airStats, availAirGen, type AirMission } from '../data/air';
import type { AirWing, Snapshot } from '../data/types';
import { Icon } from './Icons';

const MISSIONS: AirMission[] = ['idle', 'support', 'superiority', 'bomb'];
const SHORT: Record<AirMission, string> = { idle: 'База', support: 'Поддержка', superiority: 'Небо', bomb: 'Бомбить' };

function dist(game: Game, a: number, b: number): number {
  const p = game.province(a)!, q = game.province(b)!;
  let dx = Math.abs(p.x - q.x);
  dx = Math.min(dx, game.mapWidth - dx);
  return Math.hypot(dx, p.y - q.y);
}

/** Раздел аэродрома: показывается в своём городе с аэродромом */
export function Airfield({ game, pid, snap, me }: { game: Game; pid: number; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const [qty, setQty] = useState(1);
  if (!c?.airGen || !snap.buildings[pid]?.includes('airfield')) return null;
  const gen = availAirGen(c.airGen, c.resources);
  const g = gen ? AIR_GENS[gen - 1] : null;
  const top = AIR_GENS[Math.min(AIR_GENS.length, c.airGen) - 1];
  const why = !g ? `нужно: ${top.needs ?? 'ресурс'}` : c.gold < g.cost.gold * qty ? 'не хватает золота' : c.production < g.cost.production * qty ? 'не хватает производства' : c.manpower < g.cost.manpower * qty ? 'не хватает людей' : null;
  const queue = snap.airTraining.filter((t) => t.province === pid);
  const wings = snap.airWings.filter((w) => w.owner === me && w.base === pid);
  const total = snap.airWings.filter((w) => w.owner === me).length;
  return (
    <div class="recruit">
      <div class="row gap">
        <span class="k small grow">Аэродром — эскадрильи{total > wings.length ? ` (всего ${total})` : ''}</span>
        {[1, 3].map((n) => <button class={'mini' + (qty === n ? ' on' : '')} onClick={() => setQty(n)}>×{n}</button>)}
      </div>
      <div class="row gap">
        <button class="unit-btn" disabled={!g || !!why}
          title={g ? `${g.name}. Действует в радиусе ${g.radius} от аэродрома: поддержка наших боёв, борьба за небо, бомбардировка.\n${g.cost.gold} золота, ${g.cost.production} производства, ${g.cost.manpower} чел. Постройка ≈ ${game.ticksToText(g.trainTicks)}. Содержание ${g.upkeep}/год${gen < c.airGen ? `\n${top.name}: не хватает ресурса (${top.needs})` : ''}` : `${top.name}: нужен ресурс ${top.needs}`}
          onClick={() => game.buildAir(pid, qty)}>
          <Icon name="plane" size={16} /><span>{g?.name ?? top.name}</span>
          <span class={'cost' + (why ? ' neg' : '')}>{why ?? `${g!.cost.gold * qty}з · ${g!.cost.production * qty}п · ${game.ticksToText(g!.trainTicks)}`}</span>
        </button>
      </div>
      {queue.map((t) => (
        <div class="tr-row"><Icon name="plane" size={13} /><span class="grow small">{AIR_GENS[t.gen - 1]?.name}</span>
          <div class="tr-bar"><div style={{ width: `${Math.round((1 - t.left / t.total) * 100)}%` }} /></div><span class="small k">{game.ticksToText(t.left)}</span></div>
      ))}
      {wings.map((w) => <WingRow game={game} w={w} snap={snap} me={me} />)}
    </div>
  );
}

function WingRow({ game, w, snap, me }: { game: Game; w: AirWing; snap: Snapshot; me: string }) {
  const st = airStats(w.gen);
  const enemies = new Set(snap.wars.filter((x) => x.a === me || x.b === me).map((x) => (x.a === me ? x.b : x.a)));
  // цели бомбардировки: вражеские города в радиусе, ближние первыми
  const targets = snap.cities
    .filter((p) => { const o = game.controller(p); return o && enemies.has(o) && dist(game, w.base, p) <= st.radius; })
    .sort((a, b) => dist(game, w.base, a) - dist(game, w.base, b)).slice(0, 30);
  const fields = Object.entries(snap.buildings).filter(([p, l]) => l.includes('airfield') && game.controller(Number(p)) === me && Number(p) !== w.base).map(([p]) => Number(p));
  const pn = (p: number) => game.province(p)?.name ?? '?';
  return (
    <div class="wing" data-wing={w.id}>
      <div class="urow small" title={`Радиус ${st.radius}. Атака ${st.attack}, защита ${st.defense}. Содержание ${st.upkeep}/год`}>
        <Icon name="plane" size={14} /><span class="grow">{w.name} · {st.name}</span>
        <b class={'num' + (w.str < 0.4 ? ' neg' : '')}>{Math.round(w.str * 100)}%</b>
      </div>
      {w.transit > 0 ? <div class="k small">Перелёт на базу: {game.ticksToText(w.transit)}</div> : (
        <div class="row gap">
          {MISSIONS.map((m) => (
            <button class={'mini' + (w.mission === m ? ' on' : '')} title={`${AIR_MISSION_RU[m]}: ${AIR_MISSION_HINT[m]}`}
              disabled={m === 'bomb' && !targets.length}
              onClick={() => game.airMission(w.id, m, m === 'bomb' ? (w.target && targets.includes(w.target) ? w.target : targets[0]) : null)}>{SHORT[m]}</button>
          ))}
        </div>
      )}
      {w.mission === 'bomb' && w.target != null && (
        <div class="row gap small"><span class="k">Цель:</span>
          <select class="sb-sel grow" value={w.target} onChange={(e) => game.airMission(w.id, 'bomb', Number((e.target as HTMLSelectElement).value))}>
            {[w.target, ...targets.filter((p) => p !== w.target)].map((p) => <option value={p}>{pn(p)}{snap.bombed[p] ? ' (горит)' : ''}</option>)}
          </select>
        </div>
      )}
      <div class="row gap small">
        {fields.length > 0 && (
          <select class="sb-sel grow" value="" title="Перелететь на другой аэродром" onChange={(e) => { const v = Number((e.target as HTMLSelectElement).value); if (v) game.airRebase(w.id, v); }}>
            <option value="">Перебазировать…</option>
            {fields.map((p) => <option value={p}>{pn(p)}</option>)}
          </select>
        )}
        <button class="mini red ml-auto" onClick={() => { askThen(`Расформировать «${w.name}»?`, () => { game.disbandAir(w.id); }, { ok: 'Расформировать' }); }}>Расформировать</button>
      </div>
    </div>
  );
}
