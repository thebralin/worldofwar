// Командование (решение 2026-11-19): панель группы армий (мульти-выделение), блок корпуса в панели армии,
// окно «Армия» — корпуса, приказы, фронты, шаблон и мобилизация.
import { useState } from 'preact/hooks';
import { NUKE } from '../sim/nuclear';
import { askThen } from './Confirm';
import type { Game } from '../game/Game';
import { BRANCHES, GENERATIONS, MOBILIZE, PER_UNIT, branchBlock, UNIT_CLASS_RU, UNIT_ICON, emptyMen, recruitOffer, sumMen } from '../data/units';
import { UNIT_CLASSES, type Army, type Corps, type Snapshot, type UnitClass } from '../data/types';
import { Flag, Icon } from './Icons';
import { sumShips } from '../data/ships';
import { AIR_GENS, AIR_MISSION_RU } from '../data/air';
import { setProvTab } from './provTab';

const WING_SHORT = { idle: 'на базе', support: 'поддержка', superiority: 'небо', bomb: 'бомбит' } as const;
import { CollapseBtn, collapsedClass } from './Collapse';
import { corpsColor } from '../render/ArmyLayer';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');
const men = (a: Army) => sumMen(a.men);

/** Краткое описание приказа корпуса */
export function orderText(game: Game, k: Corps): string {
  const o = k.order;
  const pn = (id: number) => game.province(id)?.name ?? '?';
  switch (o.kind) {
    case 'none': return 'без приказа — армии стоят, где поставлены';
    case 'defend': return `оборона области у ${pn(o.center)}`;
    case 'attack': return `наступление на ${pn(o.target)}`;
    case 'siege': return `осада ${pn(o.city)} и округи`;
    case 'front': return `фронт: ${game.shortName(o.enemy)} · ${o.advance ? 'наступать' : 'держать'}`;
  }
}

// ---------------- панель группы ----------------
export function MultiPanel({ game, snap, ids }: { game: Game; snap: Snapshot; ids: number[] }) {
  const list = ids.map((id) => snap.armies.find((a) => a.id === id)).filter((a): a is Army => !!a);
  const me = game.store.get().player!;
  const total = list.reduce((s, a) => s + men(a), 0);
  const corpsList = snap.corps.filter((k) => k.owner === me);
  const inCorps = list.filter((a) => corpsList.some((k) => k.armies.includes(a.id)));
  return (
    <div class={'p side' + collapsedClass(game, 'multi')}>
      <div class="bar">
        <span class="row"><Flag cid={me} color={game.countryColors.get(me)!} w={22} h={15} /><span class="h">Армий выделено: {list.length}</span></span>
        <span class="row">
          <CollapseBtn game={game} k="multi" />
          <button class="x" aria-label="Снять выделение" onClick={() => game.select(0)}><Icon name="close" size={14} /></button>
        </span>
      </div>
      <div class="body">
        <div class="k small">Всего {fmt(total)} чел. · {game.store.get().touch ? 'коснитесь провинции — идут все' : 'ПКМ по провинции — идут все'}</div>
        <div class="multi-list">
          {list.map((a) => {
            const k = corpsList.find((x) => x.armies.includes(a.id));
            return (
              <button class="multi-row" onClick={() => game.selectArmy(a.id)} title="Выбрать только эту армию">
                <span class="grow">{a.name}</span>
                {k && <span class="k small">{k.name}</span>}
                <b class="num">{fmt(men(a))}</b>
              </button>
            );
          })}
        </div>
        <div class="row gap wrap">
          <button class="mini" title="Армии в одной провинции сольются сразу, остальные пойдут к самой большой и сольются с ней" onClick={() => game.mergeArmies(ids)}>Объединить в одну</button>
          <button class="mini accent-btn" title="Корпус — группа армий с общим приказом и автопополнением" onClick={() => game.createCorps(ids)}>Создать корпус</button>
          <button class="mini" title="Стрелка наступления: кликните цель — путь от фронта построится сам (или проведите мышью/пальцем). Армии сразу наступают по ней. Корпус из выделенных армий создастся сам" onClick={() => game.startArrow()}>➚ Стрелка</button>
          <button class="mini" onClick={() => game.stopMany(ids)}>Стоп</button>
          <button class="mini red ml-auto" title="Распустить все выделенные армии: половина людей вернётся в людские ресурсы (армии в бою не распускаются)"
            onClick={() => { askThen(`Расформировать выделенные армии (${list.length})?`, () => { game.disbandMany(ids); }, { ok: 'Расформировать' }); }}>Расформировать</button>
        </div>
        {corpsList.length > 0 && (
          <div class="row gap wrap">
            <span class="k small">В корпус:</span>
            {corpsList.map((k) => <button class="mini" onClick={() => game.corpsAdd(k.id, ids)}>{k.name}</button>)}
            {inCorps.length > 0 && <button class="mini" title="Вывести выделенные армии из корпусов" onClick={() => game.corpsRemove(ids)}>Вывести из корпуса</button>}
          </div>
        )}
        <div class="k small hint">{game.store.get().touch ? '«+ в группу» — касанием добавлять и убирать армии, «Рамка» — обвести пальцем.' : 'Shift+клик — добавить/убрать армию, Shift+рамка — выделить несколько.'}</div>
      </div>
    </div>
  );
}

// ---------------- блок корпуса в панели армии ----------------
export function CorpsBlock({ game, snap, army }: { game: Game; snap: Snapshot; army: Army }) {
  const k = snap.corps.find((x) => x.armies.includes(army.id));
  if (!k) {
    // плейтест 3: одиночную армию нельзя было добавить в уже существующий корпус — только создать новый
    const mine = snap.corps.filter((x) => x.owner === army.owner);
    return (
      <div class="col">
        {mine.length > 0 && (
          <div class="row gap wrap">
            <span class="k small">В корпус:</span>
            {mine.map((c) => <button class="mini" title={`Добавить армию в «${c.name}»`} onClick={() => game.corpsAdd(c.id, [army.id])}>{c.name}</button>)}
          </div>
        )}
        <div class="row gap wrap">
          <button class="mini" title="Корпус — группа армий с общим приказом (фронт, оборона, наступление) и автопополнением" onClick={() => game.createCorps([army.id])}>Новый корпус</button>
          <button class="mini" title="Стрелка наступления: кликните цель — путь от фронта построится сам (или проведите мышью/пальцем). Армии сразу наступают по ней. Корпус из этой армии создастся сам" onClick={() => { game.selectArmy(army.id); game.startArrow(); }}>➚ Стрелка наступления</button>
        </div>
      </div>
    );
  }
  return (
    <div class="corps-chip">
      <div class="row gap">
        <b class="nowrap">{k.name}</b><span class="k small nowrap">{k.armies.length} арм.</span>
        <button class="mini ml-auto" title="Стрелка наступления: кликните цель — путь от фронта построится сам (или проведите мышью/пальцем). Армии сразу наступают по ней" onClick={() => game.startOrderMode(k.id, 'arrow')}>➚ Стрелка</button>
        <button class="mini" onClick={() => game.openModal({ kind: 'army', corps: k.id })}>Корпус…</button>
      </div>
      <div class="k small">{orderText(game, k)}{k.mobilize ? ' · автопополнение' : ''}</div>
      {k.stuck && <div class="small neg">{k.stuck}</div>}
      {army.manualUntil && army.manualUntil > snap.tick && k.order.kind !== 'none' && <div class="k small">Ручной приказ — корпус не вмешивается ≈ {game.ticksToText(army.manualUntil - snap.tick)}</div>}
    </div>
  );
}

// ---------------- боковая панель «Армия» (решение 2026-11-20, тема 9) ----------------
/** Короткий статус армии для списка */
function armyState(snap: Snapshot, a: Army): string {
  if (a.inBattle) return 'бой';
  if (a.joinTo) return 'соединение';
  if (a.path.length) return 'в пути';
  if (snap.sieges.some((s) => s.province === a.province && s.country === a.owner)) return 'осада';
  return '';
}

/** Короткий приказ корпуса для списка */
function orderShort(game: Game, k: Corps): string {
  const o = k.order;
  switch (o.kind) {
    case 'none': return 'без приказа';
    case 'defend': return 'оборона';
    case 'attack': return `→ ${game.province(o.target)?.name ?? '?'}`;
    case 'siege': return `осада ${game.province(o.city)?.name ?? '?'}`;
    case 'front': return `фронт: ${game.shortName(o.enemy)}${o.advance ? ' ▶' : ''}`;
  }
}

function ArmyRow({ game, snap, a, sel, corpsList }: { game: Game; snap: Snapshot; a: Army; sel: boolean; corpsList?: Corps[] }) {
  const st = armyState(snap, a);
  return (
    <div class={'sb-army' + (sel ? ' on' : '')} title="Клик — выбрать, двойной клик — показать на карте"
      onClick={() => game.selectArmy(a.id)} onDblClick={() => { game.selectArmy(a.id); game.focus(a.province); }}>
      <span class="grow sb-name">{a.name}</span>
      {st && <span class={'small ' + (st === 'бой' ? 'neg' : 'k')}>{st}</span>}
      <span class="sb-morale" title={`Мораль ${Math.round(a.morale * 100)}%`}><span style={{ width: `${Math.round(a.morale * 100)}%` }} class={a.morale < 0.35 ? 'low' : ''} /></span>
      <b class="num small">{fmt(men(a))}</b>
      {corpsList && corpsList.length > 0 && (
        <select class="sb-sel" title="Добавить в корпус" value="" onClick={(e) => e.stopPropagation()}
          onChange={(e) => { const v = Number((e.target as HTMLSelectElement).value); if (v) game.corpsAdd(v, [a.id]); }}>
          <option value="">+ корпус</option>
          {corpsList.map((k) => <option value={k.id}>{k.name}</option>)}
        </select>
      )}
    </div>
  );
}

/**
 * Быстрые приказы корпусу в боковой панели (плейтест 4: окно корпуса было неудобным).
 * Фронт — клик по стране противника; держать/наступать; участок — два клика; стрелки; оборона.
 */
function CorpsQuick({ game, k }: { game: Game; k: Corps }) {
  const o = k.order;
  const front = o.kind === 'front';
  return (
    <div class="sb-quick">
      <button class={'mini' + (front ? ' on' : '')} title="Кликните по стране-противнику на карте: корпус встанет вдоль всей границы с ней" onClick={() => game.startOrderMode(k.id, 'frontPick')}>Фронт…</button>
      {front && <button class={'mini' + (o.advance ? ' accent-btn' : '')} title={o.advance ? 'Сейчас наступает — нажмите, чтобы держать линию' : 'Сейчас держит линию — нажмите, чтобы наступать'}
        onClick={() => game.corpsOrder(k.id, { ...o, advance: !o.advance })}>{o.advance ? '▶ Наступает' : '■ Держит'}</button>}
      {front && <button class={'mini' + (o.ends ? ' on' : '')} title="Только участок границы: кликните его начало и конец" onClick={() => game.startOrderMode(k.id, 'drawFront')}>Участок…</button>}
      {front && o.ends && <button class="mini" title="Снова вся граница" onClick={() => game.corpsOrder(k.id, { kind: 'front', enemy: o.enemy, advance: o.advance })}>Вся граница</button>}
      <button class="mini" title="Стрелка наступления: кликните цель — путь от фронта построится сам (или проведите мышью/пальцем). Армии сразу наступают по ней" onClick={() => game.startOrderMode(k.id, 'arrow')}>➚ Стрелка</button>
      {(k.arrows?.length ?? 0) > 0 && <button class="mini" title="Убрать стрелки наступления" onClick={() => game.clearArrows(k.id)}>Стрелки ×{k.arrows!.length} ✕</button>}
      <button class={'mini' + (o.kind === 'defend' ? ' on' : '')} title="ПКМ по своей провинции — корпус обороняет область вокруг неё" onClick={() => game.startOrderMode(k.id, 'defend')}>Оборона…</button>
    </div>
  );
}

/** Ядерное оружие (sim/nuclear.ts): запас, производство, удар */
function NukeBlock({ game, snap }: { game: Game; snap: Snapshot }) {
  const me = game.store.get().player!, c = snap.countries[me];
  const stock = c.nukes ?? 0, build = c.nukeBuild ?? 0;
  const yr = 48, full = stock >= NUKE.maxStock;
  const cant = build > 0 ? 'уже производится' : full ? 'запас полон' : c.gold < NUKE.cost.gold ? 'не хватает золота' : c.production < NUKE.cost.production ? 'не хватает производства' : null;
  return (
    <div class="sb-nuke">
      <span class="nuke-ic" title="Ядерное оружие"><Icon name="atom" size={16} color="#ffd34d" /></span>
      <span class="grow small">Боеголовок: <b>{stock}</b>{build > 0 ? ` · следующая через ${game.ticksToText(build)}` : ''}</span>
      <button class="mini" disabled={!!cant} title={cant ?? `Произвести боеголовку: ${NUKE.cost.gold} золота и ${NUKE.cost.production} производства, ${NUKE.buildYears * yr / yr} год`} onClick={() => game.buildNuke()}>+1</button>
      <button class="mini red" disabled={!stock} title={stock ? 'Ядерный удар по провинции врага' : 'Нет боеголовок'} onClick={() => game.startNuke()}>☢ Удар…</button>
    </div>
  );
}

export function ArmySidebar({ game, snap }: { game: Game; snap: Snapshot }) {
  const s = game.store.get();
  const me = s.player!;
  const [closed, setClosed] = useState<Record<number, boolean>>({});
  const corpsList = snap.corps.filter((k) => k.owner === me);
  const byId = new Map(snap.armies.map((a) => [a.id, a]));
  const loose = snap.armies.filter((a) => a.owner === me && !corpsList.some((k) => k.armies.includes(a.id)));
  const fleets = snap.fleets.filter((f) => f.owner === me);
  const wings = snap.airWings.filter((w) => w.owner === me);
  const selSet = new Set(s.multi.length ? s.multi : [s.selectedArmy]);
  return (
    <div class={'p sidebar' + collapsedClass(game, 'sidebar')}>
      <div class="bar">
        <span class="h">Армия</span>
        <span class="row gap">
          <button class="mini" title="Шаблоны дивизий: состав, цена, найм одной кнопкой и пополнение" onClick={() => game.openModal({ kind: 'templates' })}>Шаблоны</button>
          <button class="mini" title="Окно корпусов: приказы, фронты, шаблоны и автопополнение" onClick={() => game.openModal({ kind: 'army' })}>Корпуса</button>
          <CollapseBtn game={game} k="sidebar" />
          <button class="x" aria-label="Скрыть панель" title="Скрыть (вернуть — кнопка «Армия» внизу)" onClick={() => game.toggleSidebar()}><Icon name="close" size={14} /></button>
        </span>
      </div>
      <div class="sb-body">
        {snap.countries[me]?.techs.includes('nuclear') && <NukeBlock game={game} snap={snap} />}
        <button class="sb-idle" title="По очереди выбирает армии без дела (не в корпусе) и показывает их на карте" onClick={() => game.nextIdle()}>Следующая свободная армия ›</button>
        {/* разгрузка (2026-12-12): подсказка про корпуса — только когда армий уже много */}
        {corpsList.length === 0 && loose.length >= 3 && <div class="k small sb-pad">Много армий? Объедините в корпус: {game.store.get().touch ? '«Рамка»' : 'Shift+рамка'} → «Создать корпус».</div>}
        {corpsList.map((k) => {
          const list = k.armies.map((id) => byId.get(id)).filter((a): a is Army => !!a);
          const total = list.reduce((t, a) => t + men(a), 0);
          const open = !closed[k.id];
          return (
            <div class="sb-corps">
              <div class="sb-head" title="Клик — выделить все армии корпуса">
                <button class="sb-tog" aria-label={open ? 'Свернуть' : 'Развернуть'} onClick={() => setClosed({ ...closed, [k.id]: open })}>{open ? '▾' : '▸'}</button>
                <button class="sb-title grow" onClick={() => game.selectCorps(k.id)}>
                  <span class="corps-sw" style={{ background: corpsColor(snap.corps, k) }} title="Этим цветом на карте — маршруты армий корпуса и его цель" />
                  <b>{k.name}</b> <span class="k small">{orderShort(game, k)}{k.mobilize ? ' · попол.' : ''}</span>
                </button>
                <b class="num small">{fmt(total)}</b>
                <button class="mini detach" title="Приказы корпуса" onClick={() => game.openModal({ kind: 'army', corps: k.id })}>…</button>
              </div>
              {k.stuck && <div class="small neg sb-pad">{k.stuck}</div>}
              {open && <CorpsQuick game={game} k={k} />}
              {open && list.map((a) => <ArmyRow game={game} snap={snap} a={a} sel={selSet.has(a.id)} />)}
            </div>
          );
        })}
        {corpsList.length > 0 && <div class="k small sb-pad">{game.store.get().touch ? 'Стрелка наступления — «➚ Стрелка» и касание цели.' : 'Стрелка наступления — «➚ Стрелка» и клик по цели, или протяните ПКМ от армий к цели.'}</div>}
        {loose.length > 0 && (
          <div class="sb-corps">
            <div class="sb-head"><span class="sb-title grow k small">БЕЗ КОРПУСА · {loose.length}</span>
              {loose.length > 1 && <button class="mini detach" title="Выделить все армии без корпуса" onClick={() => game.setMulti(loose.map((a) => a.id))}>все</button>}
            </div>
            {loose.map((a) => <ArmyRow game={game} snap={snap} a={a} sel={selSet.has(a.id)} corpsList={corpsList} />)}
          </div>
        )}
        {fleets.length > 0 && (
          <div class="sb-corps">
            <div class="sb-head"><span class="sb-title grow k small">ФЛОТ · {fleets.length}</span></div>
            {fleets.map((f) => (
              <div class={'sb-army' + (s.selectedFleet === f.id ? ' on' : '')} onClick={() => game.selectFleet(f.id)}
                onDblClick={() => { game.selectFleet(f.id); game.focus(f.zone); }}>
                <span class="grow sb-name">⚓ {f.name}</span>
                {f.inBattle ? <span class="small neg">бой</span> : f.path.length ? <span class="small k">в пути</span> : null}
                {f.cargo.length > 0 && <span class="small k" title="Армий на борту">⛟{f.cargo.length}</span>}
                <b class="num small">{sumShips(f.ships).toFixed(1).replace('.0', '')} эск.</b>
              </div>
            ))}
          </div>
        )}
        {wings.length > 0 && (
          // авиакрылья управляются в своём городе (вкладка «Войска»), но список нужен здесь: иначе не найти, где они
          <div class="sb-corps">
            <div class="sb-head"><span class="sb-title grow k small">АВИАЦИЯ · {wings.length}</span></div>
            {wings.map((w) => (
              <div class="sb-army" title={`${AIR_GENS[Math.round(w.gen) - 1]?.name ?? ''}: ${AIR_MISSION_RU[w.mission]}. Нажмите — аэродром ${game.province(w.base)?.name ?? ''}, вкладка «Войска»`}
                onClick={() => { setProvTab('army'); game.select(w.base); game.focus(w.base); setTimeout(() => document.querySelector(`[data-wing="${w.id}"]`)?.scrollIntoView({ block: 'nearest' }), 120); }}>
                <span class="grow sb-name">✈ {w.name}</span>
                <span class="small k nowrap">{w.transit > 0 ? 'перелёт' : WING_SHORT[w.mission]}</span>
                <b class={'num small' + (w.str < 0.35 ? ' neg' : '')}>{Math.round(w.str * 100)}%</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- окно «Армия» ----------------
export function ArmyWindow({ game, snap, corpsId }: { game: Game; snap: Snapshot; corpsId?: number }) {
  const me = game.store.get().player!;
  const corpsList = snap.corps.filter((k) => k.owner === me);
  const [sel, setSel] = useState<number | null>(corpsId ?? null);
  const k = corpsList.find((x) => x.id === sel) ?? corpsList.find((x) => x.id === corpsId) ?? corpsList[corpsList.length - 1];
  const loose = snap.armies.filter((a) => a.owner === me && !corpsList.some((c) => c.armies.includes(a.id)));
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="h">Армия · корпуса и приказы</span><button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <div class="army-grid">
            <div class="army-col">
              <div class="k small">Корпуса</div>
              {corpsList.length === 0 && <div class="k small">Корпусов нет. Выделите армии ({game.store.get().touch ? '«Рамка» или «+ в группу»' : 'Shift+рамка'}) и нажмите «Создать корпус».</div>}
              {corpsList.map((c) => {
                const total = c.armies.reduce((s, id) => s + (snap.armies.find((a) => a.id === id) ? men(snap.armies.find((a) => a.id === id)!) : 0), 0);
                return (
                  <button class={'city-row' + (c.id === k?.id ? ' on' : '')} onClick={() => setSel(c.id)}>
                    <span class="cr-name">{c.name}</span>
                    <span class="small k">{orderText(game, c)}</span>
                    <span class="small ml-auto">{fmt(total)}</span>
                  </button>
                );
              })}
              <div class="k small">Армии без корпуса ({loose.length})</div>
              <div class="multi-list">
                {loose.map((a) => (
                  <button class="multi-row" onClick={() => { game.selectArmy(a.id); game.focus(a.province); game.openModal(null); }}>
                    <span class="grow">{a.name}</span><span class="k small">{game.province(a.province)?.name}</span><b class="num">{fmt(men(a))}</b>
                  </button>
                ))}
              </div>
              {loose.length > 1 && <button class="mini" onClick={() => game.createCorps(loose.map((a) => a.id))}>Все армии без корпуса — в новый корпус</button>}
            </div>
            <div class="army-col">{k ? <CorpsDetail game={game} snap={snap} k={k} /> : <div class="k small">Выберите корпус слева.</div>}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CorpsDetail({ game, snap, k }: { game: Game; snap: Snapshot; k: Corps }) {
  const me = game.store.get().player!;
  const c = snap.countries[me];
  const [name, setName] = useState(k.name);
  const armies = k.armies.map((id) => snap.armies.find((a) => a.id === id)).filter((a): a is Army => !!a);
  const have = emptyMen();
  for (const a of armies) for (const u of UNIT_CLASSES) have[u] += a.men[u] / PER_UNIT[u];
  const queued = snap.training.filter((t) => t.corps === k.id).length;
  // против кого фронт: сначала враги, потом соседи по карте
  const wars = snap.wars.filter((w) => w.a === me || w.b === me).map((w) => (w.a === me ? w.b : w.a));
  const neighbors = new Set<string>();
  for (const [p, o] of game.owners) {
    if (o !== me) continue;
    for (const n of game.province(p)!.neighbors) { const on = game.owners.get(n); if (on && on !== me) neighbors.add(on); }
  }
  const enemies = [...new Set([...wars, ...neighbors])].filter((x) => snap.countries[x]?.alive);
  const o = k.order;
  const setT = (u: UnitClass, d: number) => game.corpsTemplate(k.id, { ...k.template, [u]: Math.max(0, k.template[u] + d) }, k.mobilize);
  // примерная цена мобилизации одного отряда
  const price = (u: UnitClass) => { const off = recruitOffer(u, c.gens[u], c.resources); const g = off?.cost ?? GENERATIONS[u][0].cost; return Math.round(g.gold * MOBILIZE.costMul); };
  return (
    <div class="corps-detail">
      <div class="row gap">
        <input class="inp grow" value={name} maxLength={32} onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={() => { if (name.trim() && name !== k.name) game.renameCorps(k.id, name); }} />
        <button class="mini" title="Выделить армии корпуса на карте" onClick={() => game.selectCorps(k.id)}>На карте</button>
        <button class="mini red" title="Расформировать корпус (армии останутся)" onClick={() => { askThen(`Расформировать «${k.name}»? Армии останутся.`, () => { game.disbandCorps(k.id); }, { ok: 'Расформировать' }); }}>Расформировать</button>
      </div>

      <div class="sect">ПРИКАЗ</div>
      <div class="small"><b>{orderText(game, k)}</b></div>
      {k.stuck && <div class="state bad">{k.stuck}</div>}
      <div class="row gap wrap">
        <button class={'mini' + (o.kind === 'none' ? ' on' : '')} onClick={() => game.corpsOrder(k.id, { kind: 'none' })}>Без приказа</button>
        <button class={'mini' + (o.kind === 'defend' ? ' on' : '')} title="Корпус держит область вокруг выбранной провинции: бьёт вошедших врагов, освобождает занятое, стоит на краю области и в городах"
          onClick={() => game.startOrderMode(k.id, 'defend')}>Оборонять…</button>
        <button class={'mini' + (o.kind === 'attack' ? ' on' : '')} title="Все армии корпуса идут на выбранную провинцию; взяв её — переходят к обороне"
          onClick={() => game.startOrderMode(k.id, 'attack')}>Наступать на…</button>
        <button class={'mini' + (o.kind === 'siege' ? ' on' : '')} title="Самая большая армия осаждает город, остальные занимают его округу"
          onClick={() => game.startOrderMode(k.id, 'siege')}>Осадить регион…</button>
      </div>
      <div class="row gap wrap">
        <span class="k small">Фронт против:</span>
        {enemies.length === 0 && <span class="k small">соседей нет</span>}
        {enemies.map((e) => (
          <button class={'mini' + (o.kind === 'front' && o.enemy === e ? ' on' : '')} title={wars.includes(e) ? 'Мы воюем' : 'Мира нет — армии просто встанут на границе'}
            onClick={() => game.corpsOrder(k.id, { kind: 'front', enemy: e, advance: o.kind === 'front' ? o.advance : false })}>
            {wars.includes(e) ? '⚔ ' : ''}{game.shortName(e)}
          </button>
        ))}
      </div>
      <div class="row gap wrap">
        <button class="mini" title="Кликните по стране-противнику на карте — фронт по всей границе с ней" onClick={() => game.startOrderMode(k.id, 'frontPick')}>Фронт: выбрать на карте…</button>
        <button class={'mini' + (o.kind === 'front' && o.ends ? ' on' : '')} title="Кликните начало и конец участка на нашей (или союзной) границе — корпус будет держать только его. При смене границы участок сдвигается, сохраняя концы"
          onClick={() => game.startOrderMode(k.id, 'drawFront')}>Участок фронта (2 клика)…</button>
        {o.kind === 'front' && o.ends && <button class="mini" title="Снова вся граница с этой страной" onClick={() => game.corpsOrder(k.id, { kind: 'front', enemy: o.enemy, advance: o.advance })}>Вся граница</button>}
      </div>
      {o.kind === 'front' && (
        <div class="row gap">
          <button class={'mini' + (!o.advance ? ' on' : '')} title="Армии встают на линии фронта и отбивают прорывы" onClick={() => game.corpsOrder(k.id, { ...o, advance: false })}>Держать линию</button>
          <button class={'mini' + (o.advance ? ' on' : '')} title="Армии занимают соседние вражеские провинции и бьют армии слабее себя — линия сдвигается вперёд. Со стрелками — идут вдоль стрелок, фланги держат" onClick={() => game.corpsOrder(k.id, { ...o, advance: true })}>Наступать</button>
          <span class="k small">{o.ends ? 'участок' : 'линия'}: {k.line?.length ?? 0} пров.</span>
        </div>
      )}
      {(
        <div class="row gap wrap">
          <button class="mini" disabled={(k.arrows?.length ?? 0) >= 3} title="Стрелка наступления: клик по цели — путь от фронта построится сам (или ведите мышью). Корпус сразу наступает: до 60% армий идут вдоль стрелок, остальные держат линию. До 3 стрелок (клещи)"
            onClick={() => game.startOrderMode(k.id, 'arrow')}>➚ Стрелка наступления…</button>
          {(k.arrows?.length ?? 0) > 0 && <button class="mini" onClick={() => game.clearArrows(k.id)}>Убрать стрелки ({k.arrows!.length})</button>}
          {(k.arrows?.length ?? 0) > 0 && !(o.kind === 'front' && o.advance) && <span class="small neg">стрелки работают при «Наступать»</span>}
        </div>
      )}

      <div class="sect">АРМИИ КОРПУСА ({armies.length})</div>
      <div class="multi-list">
        {armies.map((a) => (
          <div class="multi-row">
            <button class="link grow" onClick={() => { game.selectArmy(a.id); game.focus(a.province); game.openModal(null); }}>{a.name}</button>
            <span class="k small">{game.province(a.province)?.name}{a.inBattle ? ' · бой' : a.path.length ? ' · в пути' : ''}</span>
            <b class="num">{fmt(men(a))}</b>
            <button class="mini detach" title="Вывести из корпуса" onClick={() => game.corpsRemove([a.id])}>×</button>
          </div>
        ))}
      </div>
      {(() => {
        // армии без корпуса — добавить в этот корпус (плейтест 3: раньше это было неудобно)
        const loose = snap.armies.filter((a) => a.owner === me && !snap.corps.some((c) => c.armies.includes(a.id)));
        if (!loose.length) return null;
        return (
          <>
            <div class="k small">Добавить армии без корпуса:</div>
            <div class="multi-list">
              {loose.map((a) => (
                <div class="multi-row">
                  <span class="grow">{a.name}</span>
                  <span class="k small">{game.province(a.province)?.name}</span>
                  <b class="num">{fmt(men(a))}</b>
                  <button class="mini detach" title={`Добавить в «${k.name}»`} onClick={() => game.corpsAdd(k.id, [a.id])}>+</button>
                </div>
              ))}
            </div>
            {loose.length > 1 && <button class="mini" onClick={() => game.corpsAdd(k.id, loose.map((a) => a.id))}>Добавить все ({loose.length})</button>}
          </>
        );
      })()}

      <div class="sect">ШАБЛОН И АВТОПОПОЛНЕНИЕ</div>
      <div class="k small">Сколько отрядов должно быть в корпусе. С автопополнением корпус сам нанимает недостающих в ближайшем городе — на {Math.round((MOBILIZE.costMul - 1) * 100)}% дороже обычного (при мобилизации страны — по обычной цене).</div>
      {UNIT_CLASSES.filter((u) => !branchBlock(u, c.gens) || k.template[u] > 0 || have[u] > 0).map((u) => (
        <div class="urow" title={BRANCHES[u].hint}>
          <Icon name={UNIT_ICON[u]} size={15} />
          <span class="grow">{UNIT_CLASS_RU[u]}</span>
          <span class="k small">есть {have[u].toFixed(1).replace('.0', '')}</span>
          <button class="mini" onClick={() => setT(u, -1)}>−</button>
          <b class="num">{k.template[u]}</b>
          <button class="mini" onClick={() => setT(u, +1)}>+</button>
          <span class="k small" title="Цена одного отряда при автопополнении">{price(u)}з</span>
        </div>
      ))}
      <div class="row gap">
        <button class={'mini' + (k.mobilize ? ' accent-btn' : '')} onClick={() => game.corpsTemplate(k.id, k.template, !k.mobilize)}>
          {k.mobilize ? 'Автопополнение включено' : 'Включить автопополнение'}
        </button>
        {queued > 0 && <span class="k small">в обучении: {queued}</span>}
        {k.mobilize && k.note && <span class="small neg">{k.note}</span>}
      </div>
    </div>
  );
}
