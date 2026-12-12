import { fitScale, type Game } from '../game/Game';
import { DIFFICULTIES, DIFFICULTY, type Difficulty } from '../sim/difficulty';
import { askThen, ConfirmHost } from './Confirm';
import { useStore } from '../game/Store';
import { ERA_NAMES, RESOURCE_ERA, RESOURCE_RU, SEASONS, TERRAIN_RU } from '../data/config';
import { ERA_ROMAN } from '../data/tech';
import { BRANCHES, GENERATIONS, UNIT_CLASS_RU, UNIT_ICON, branchBlock, calcUpgradeCost, sumMen, genLabel, genName, genStats, recruitOffer, upgradeTargets } from '../data/units';
import { CityBuildings, EconomyWindow, ResearchChip, resourceHint, resourceNeed } from './Economy';
import { TechWindow } from './TechTree';
import { DiplomacyWindow } from './Diplomacy';
import { DealWindow } from './Deal';
import { ConferencePanel } from './Conference';
import { ArmyTemplate, DivisionRecruit, TemplatesWindow } from './Templates';
import { UNREST, assimIncome } from '../data/unrest';
import { RulerWindow } from './Rulers';
import { FleetPanel, Shipyard } from './Fleet';
import { Airfield } from './Air';
import { lastProvTab, onProvTab, setProvTab, type ProvTab } from './provTab';
import { GOV, ARCHETYPES, RULER, hasPerson } from '../data/rulers';
import { UNIT_CLASSES, type Army, type CountryState, type Snapshot, type Training } from '../data/types';
import { Flag, Icon } from './Icons';
import { CollapseBtn, collapsedClass, isCollapsed } from './Collapse';
import { CountryLands } from './Lands';
import { CityGrowth, ColonizeHint, ColonyInfo, FoundCity, SackCity } from './Cities';
import { ArmySidebar, ArmyWindow, CorpsBlock, MultiPanel } from './Command';
import { CITY_LEVELS } from '../data/cities';
import { EXH, penaltyShare } from '../sim/exhaustion';
import { MAP_MODES, RELATION_COLOR, RELATION_RU, RESOURCE_COLOR, TERRAIN_COLOR, type MapMode } from '../render/mapModes';
import { COMBAT, MOVE } from '../data/units';
import { deleteSave, downloadSave, listSaves, readSaveFile, saveTitle } from '../game/saves';
import { SCENARIOS } from '../data/scenarios';
import type { SaveGame } from '../data/types';
import { useEffect, useState } from 'preact/hooks';
import { ONLINE, ROOM_CODE_RE } from '../net/protocol';
import { AimBar, ControlsBlock, Minimap, TouchTools } from './Touch';
import { sound, type SoundSettings } from '../audio/Sound';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');
const fmtDelta = (n: number) => (n >= 0 ? '+' : '−') + Math.abs(n).toLocaleString('ru-RU', { maximumFractionDigits: Math.abs(n) < 10 ? 1 : 0 });
const yearText = (y: number) => (y < 0 ? `${-y} г. до н.э.` : `${y} г.`);

export function App({ game }: { game: Game }) {
  const s = useStore(game.store);
  if (s.phase === 'loading') return <div class="splash"><div class="title">WORLD OF WAR</div><div class="k">{s.loadingText}</div></div>;
  if (s.phase === 'error') return <div class="splash"><div class="title">WORLD OF WAR</div><div class="err">{s.error}</div></div>;

  const player = s.player;
  const snap = s.snapshot;
  const pc = player && snap ? snap.countries[player] : undefined;
  const army = s.selectedArmy && snap ? snap.armies.find((a) => a.id === s.selectedArmy) : undefined;
  const fleet = s.selectedFleet && snap ? snap.fleets.find((f) => f.id === s.selectedFleet) : undefined;
  const play = s.phase === 'play';
  // плейтест 5: панель конференции стоит справа на месте боковой «Армии»; пока идёт делёж (игра на паузе),
  // армейские панели скрыты — раньше конференция слева перекрывалась списком войн и панелью провинции
  const conf = !!(play && snap && player && snap.conference && (snap.conference.loser === player || snap.conference.parts.includes(player)));
  return (
    <>
      {s.phase === 'menu' && <Menu game={game} />}
      {s.phase === 'pick' && <PickCountry game={game} selected={s.selected} />}
      {s.phase === 'lobby' && <Lobby game={game} selected={s.selected} />}
      {play && player && pc && snap && <TopLeft game={game} cid={player} c={pc} snap={snap} />}
      {play && snap && <TimeControls game={game} snap={snap} />}
      {play && snap && player && s.sidebar && !conf && <ArmySidebar game={game} snap={snap} />}
      {conf && <ConferencePanel game={game} snap={snap!} me={player!} />}
      {play && snap && !conf && s.multi.length > 1 && <MultiPanel game={game} snap={snap} ids={s.multi} />}
      {play && army && snap && !conf && <ArmyPanel game={game} army={army} snap={snap} player={player} />}
      {play && fleet && snap && !conf && <FleetPanel game={game} f={fleet} snap={snap} player={player} />}
      {play && s.selected > 0 && !army && !fleet && snap && <ProvincePanel key={s.selected} game={game} id={s.selected} snap={snap} player={player} />}
      {play && s.orderMode && s.touch && <div class="p order-banner touch-banner">
        <span class="grow">{s.orderMode.kind === 'drawFront' ? 'Участок фронта: проведите пальцем вдоль своей границы (или коснитесь начала и конца)'
          : s.orderMode.kind === 'arrow' ? (s.drawPath.length ? `Стрелка: ведите пальцем дальше · ${s.drawPath.length} пров.` : 'Стрелка: коснитесь цели — путь от фронта построится сам (или ведите пальцем от фронта)')
          : s.orderMode.kind === 'frontPick' ? 'Фронт: коснитесь провинции страны-противника'
          : s.orderMode.kind === 'attack' ? 'Куда наступать? Коснитесь провинции' : s.orderMode.kind === 'siege' ? 'Какой город осадить? Коснитесь его' : 'Какую область оборонять? Коснитесь её'}
          <span class="k small"> · два пальца — двигать карту</span></span>
        {s.orderMode.kind === 'arrow' && <button class="mini" disabled={!s.drawPath.length} onClick={() => game.undoArrow()}>Стереть</button>}
        <button class="mini" onClick={() => game.cancel()}>Отменить</button>
        {s.orderMode.kind === 'arrow' && <button class="mini accent-btn" onClick={() => game.finishArrow()}>Готово</button>}
      </div>}
      {play && s.orderMode && !s.touch && <div class="p order-banner">
        {s.orderMode.kind === 'drawFront' ? (s.drawPath.length ? 'Участок фронта: теперь кликните второй конец участка · Esc — отмена' : 'Участок фронта: кликните начало и конец участка на нашей границе (или проведите мышью) · Esc — отмена')
          : s.orderMode.kind === 'frontPick' ? 'Фронт: кликните по любой провинции страны-противника — корпус встанет вдоль всей границы с ней · Esc — отмена'
          : s.orderMode.kind === 'arrow' ? (s.drawPath.length
            ? <>Стрелка: {s.drawPath.length} пров. — кликайте дальше или ведите мышью · ПКМ или Enter — готово · Esc — отмена <button class="mini ml" onClick={() => game.finishArrow()}>Готово</button></>
            : <>Стрелка наступления: кликните цель — путь от фронта построится сам · или ведите мышью с зажатой кнопкой · Esc — отмена</>)
          : <>{s.orderMode.kind === 'attack' ? 'Куда наступать?' : s.orderMode.kind === 'siege' ? 'Какой вражеский город осадить?' : 'Какую область оборонять?'} — ПКМ по карте · Esc — отмена</>}
      </div>}
      {play && s.targetMode && <div class={'p order-banner' + (s.targetMode.kind === 'nuke' ? ' nuke-banner' : '')}>
        <span class="grow">{s.targetMode.kind === 'drop'
          ? `Десант: ${s.touch ? 'коснитесь' : 'кликните по'} цели в голубом круге — армия выбросится туда сразу`
          : `☢ Ядерный удар: ${s.touch ? 'коснитесь' : 'кликните по'} провинции врага (будет подтверждение)`}</span>
        <button class="mini ml" onClick={() => game.cancel()}>{s.touch ? 'Отменить' : 'Отменить (Esc)'}</button>
      </div>}
      {play && s.dealPick && s.deal && <div class="p order-banner deal-banner">
        Сделка: клик по нашей провинции — отдать, по провинции {game.shortName(s.deal.to)} — попросить · выбрано {s.deal.give.filter((x) => x.kind === 'province').length} / {s.deal.take.filter((x) => x.kind === 'province').length}
        <button class="mini ml" onClick={() => game.openDeal(s.deal!.to)}>Готово</button>
      </div>}
      {play && s.settleMode && <div class="p order-banner">
        {s.touch ? 'Освоение: касание ничейной земли — в очередь / из очереди · «Рамка» — все в рамке' : 'Освоение: клик по ничейной земле — в очередь / из очереди · Shift+рамка — все в рамке'} · в очереди {game.settleQueue().length}{s.touch ? <button class="mini ml" onClick={() => game.cancel()}>Выход</button> : ' · Esc — выход'}
      </div>}
      {play && <BottomMenu game={game} mapMode={s.mapMode} />}
      {play && s.touch && !s.modal && <TouchTools game={game} />}
      {play && s.touch && s.minimap && !s.modal && <Minimap game={game} />}
      {play && snap && s.aim && <AimBar game={game} snap={snap} />}
      {s.hover > 0 && <HoverTip game={game} id={s.hover} />}
      {play && <Toasts game={game} toasts={s.toasts} />}
      {play && s.notices.length > 0 && <Notices game={game} />}
      {s.modal && snap && <ModalView game={game} snap={snap} />}
      <ConfirmHost />
    </>
  );
}

function TopLeft({ game, cid, c, snap }: { game: Game; cid: string; c: CountryState; snap: Snapshot }) {
  const era = c.era;
  const wars = snap.wars.filter((w) => w.a === cid || w.b === cid).map((w) => (w.a === cid ? w.b : w.a));
  return (
    <div class="topleft">
      <div class="col tl-col">
        {game.store.get().mode === 'lan' && <NetBadge game={game} />}
        <div class="p country">
          <Flag cid={cid} color={game.countryColors.get(cid)!} />
          <div>
            <div class="h">{game.countryNames.get(cid)}</div>
            <div class="k small">Эпоха {ERA_ROMAN[era]} · {ERA_NAMES[era]} · {c.provinces} пров.{snap.sandbox ? <b class="tag-sandbox" title="Песочница: всё открыто, казна бесконечна, ваши земли не взять"> · песочница</b> : snap.difficulty !== 'normal' ? <span title={DIFFICULTY[snap.difficulty]?.hint}> · {DIFFICULTY[snap.difficulty]?.name}</span> : null}</div>
            {c.ruler && hasPerson(c.gov) && (
              <button class="link small" title={`${GOV[c.gov].name} · легитимность ${Math.round(c.legitimacy)}`} onClick={() => game.openModal({ kind: 'ruler' })}>
                ♛ {c.ruler.name}, {c.ruler.age} · {ARCHETYPES[c.ruler.archetype].name}{c.legitimacy < 20 ? ' · смута!' : ''}
              </button>
            )}
            {(c.exhaustion >= 1 || c.mobilized || wars.length > 0) && <Exhaustion game={game} c={c} />}
          </div>
        </div>
        {/* плейтест 5: список войн стоит выше окон по слоям и закрывал их заголовки — пока открыто окно, прячем */}
        {wars.length > 0 && !game.store.get().modal && (
          <div class={'p wars' + collapsedClass(game, 'wars')}>
            <div class="wars-h row">
              <span class="grow">ВОЙНЫ · {wars.length}</span>
              <CollapseBtn game={game} k="wars" />
            </div>
            {!isCollapsed(game, 'wars') && wars.map((e) => {
              const occ = [...game.controllers].filter(([p, ctl]) => ctl === cid && game.owners.get(p) === e).length;
              const lost = [...game.controllers].filter(([p, ctl]) => ctl === e && game.owners.get(p) === cid).length;
              // плейтест 5: сколько городов врага ещё в его руках
              const theirCities = snap.cities.filter((p) => game.owners.get(p) === e && game.controller(p) === e).length;
              return (
                <div class="war-row">
                  <Flag cid={e} color={game.countryColors.get(e)!} w={18} h={12} />
                  <span class="grow ell">{game.shortName(e)}</span>
                  <span class="small k" title="Городов врага ещё в его руках (список земель — в «Мир»)">■{theirCities}</span>
                  <span class="small pos" title="Занято наших провинций у врага">+{occ}</span>
                  <span class="small neg" title="Враг занял наших провинций">−{lost}</span>
                  <button class="mini" onClick={() => game.openModal({ kind: 'peace', target: e })}>Мир</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div class="p resources">
        <Res icon="gold" color="#e7c25a" title="Золото (доход за вычетом содержания армий)" value={c.gold} delta={c.income.gold} />
        <Res icon="prod" color="#8cb4e8" title="Производство" value={c.production} delta={c.income.production} />
        <Res icon="flask" color="#b99cf0" title="Наука" value={c.science} delta={c.income.science} />
        <Res icon="men" color="#e8a09a" title="Людские ресурсы" value={c.manpower} delta={c.income.manpower} />
      </div>
      <ResearchChip game={game} c={c} />
    </div>
  );
}

/** Военная усталость и мобилизация (sim/exhaustion.ts): полоска, до 40% без штрафов */
function Exhaustion({ game, c }: { game: Game; c: CountryState }) {
  const e = Math.round(c.exhaustion);
  const pen = penaltyShare(c.exhaustion);
  const tip = `Военная усталость ${e}%. Растёт в войне (быстрее — от потерь и занятых врагом земель, в обороне — вдвое медленнее), `
    + `победы и захваты её снижают, в мире спадает.\nДо ${EXH.freeBelow}% штрафов нет. Сейчас: золото и производство −${Math.round(EXH.goldPenalty * pen * 100)}%, `
    + `легитимность −${(EXH.legitPerYear * pen).toFixed(1)}/год.${c.exhaustion >= EXH.danger ? `\nВыше ${EXH.danger}% больше ${EXH.unrestYears} лет — легитимность рушится, начинается смута.` : ''}`
    + `${c.mobilized ? `\nМобилизация: найм −${Math.round((1 - EXH.mob.costMul) * 100)}% и быстрее, людей +${EXH.mob.manpower * 100}%, доход −${EXH.mob.income * 100}%, усталость растёт быстрее.` : ''}`;
  return (
    <div class="exh small" title={tip}>
      <span class="k">Усталость</span>
      <span class="exh-bar"><span style={{ width: `${e}%` }} class={e >= EXH.danger ? 'bad' : e > EXH.freeBelow ? 'warn' : ''} /><i style={{ left: `${EXH.freeBelow}%` }} /></span>
      <b class={e >= EXH.danger ? 'neg' : ''}>{e}%</b>
      <button class={'mini detach' + (c.mobilized ? ' on' : '')} title={c.mobilized ? 'Демобилизация: доход вернётся, усталость перестанет расти быстрее' : 'Мобилизация: найм дешевле и быстрее, людей больше, но доход −15% и усталость растёт быстрее'}
        onClick={() => game.setMobilized(!c.mobilized)}>{c.mobilized ? 'МОБ' : 'моб.'}</button>
    </div>
  );
}

/** Короткая запись больших чисел для шапки: 195 854 → «196 тыс.», 12 400 000 → «12,4 млн» (точное — в подсказке) */
function fmtShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: a >= 1e7 ? 0 : 1 }) + ' млн';
  if (a >= 1e5) return Math.round(n / 1e3).toLocaleString('ru-RU') + ' тыс.';
  return fmt(n);
}
const fmtShortDelta = (n: number) => (Math.abs(n) >= 1e5 ? (n >= 0 ? '+' : '−') + fmtShort(Math.abs(n)) : fmtDelta(n));

function Res({ icon, color, title, value, delta }: { icon: string; color: string; title: string; value: number; delta: number }) {
  return (
    <div class="res" title={`${title}: ${fmt(value)} (${fmtDelta(delta)} в год)`}>
      <Icon name={icon} color={color} />
      <b class={value < 0 ? 'neg' : ''}>{fmtShort(value)}</b>
      <span class={delta >= 0 ? 'pos' : 'neg'}>{fmtShortDelta(delta)}</span>
    </div>
  );
}

function TimeControls({ game, snap }: { game: Game; snap: Snapshot }) {
  if (!game.isHost) {
    return (
      <div class="p time">
        <div class="date">
          <div class="h">{yearText(snap.year)}</div>
          <div class="k small">{SEASONS[snap.season]} · {snap.paused ? 'пауза' : `скорость ${snap.speed}`} · скоростью управляет хост</div>
        </div>
        {/* паузу может ставить любой игрок */}
        <button class={'sq accent' + (snap.paused ? ' blink' : '')} aria-label={snap.paused ? 'Продолжить' : 'Пауза'} title="Пауза (Пробел)" onClick={() => game.togglePause()}>
          <Icon name={snap.paused ? 'play' : 'pause'} size={14} width={2.4} color="#111" />
        </button>
        <button class="sq" aria-label="Меню игры" onClick={() => game.openModal({ kind: 'menu' })}><Icon name="menu" size={15} /></button>
      </div>
    );
  }
  return (
    <div class="p time">
      <div class="date">
        <div class="h">{yearText(snap.year)}</div>
        <div class="k small">{SEASONS[snap.season]} · {snap.paused ? 'пауза' : `скорость ${snap.speed}`}</div>
      </div>
      <div class="btns">
        <button class="sq" aria-label="Медленнее" title="Медленнее (1–5)" onClick={() => game.setSpeed(snap.speed - 1)}><Icon name="minus" size={14} /></button>
        <button class={'sq accent' + (snap.paused ? ' blink' : '')} aria-label={snap.paused ? 'Продолжить' : 'Пауза'} title="Пауза (Пробел)" onClick={() => game.togglePause()}>
          <Icon name={snap.paused ? 'play' : 'pause'} size={14} width={2.4} color="#111" />
        </button>
        <button class="sq" aria-label="Быстрее" title="Быстрее (1–5)" onClick={() => game.setSpeed(snap.speed + 1)}><Icon name="plus" size={14} /></button>
      </div>
      <div class="pips" aria-label={`Скорость ${snap.speed} из 5`}>
        {[1, 2, 3, 4, 5].map((i) => <span class={i <= snap.speed ? 'on' : ''} onClick={() => game.setSpeed(i)} />)}
      </div>
      <button class="sq" aria-label="Меню игры" title="Меню: сохранение, загрузка, размер интерфейса" onClick={() => game.openModal({ kind: 'menu' })}><Icon name="menu" size={15} /></button>
    </div>
  );
}

function ArmyPanel({ game, army, snap, player }: { game: Game; army: Army; snap: Snapshot; player: string | null }) {
  const s = game.store.get();
  const p = game.province(army.province)!;
  const mine = army.owner === player;
  const men = sumMen(army.men);
  const stars = '★'.repeat(Math.floor(army.exp)) + '☆'.repeat(3 - Math.floor(army.exp));
  const dest = army.path.length ? game.province(army.path[army.path.length - 1])?.name : null;
  const battle = army.inBattle ? snap.battles.find((b) => b.id === army.inBattle) : null;
  const pend = s.pending && s.pending.army === army.id ? s.pending : null;
  const upkeep = UNIT_CLASSES.reduce((t, c) => t + (army.men[c] / 1000) * genStats(c, army.gen[c]).upkeep, 0);
  const myC = player ? snap.countries[player] : undefined;
  const upCost = mine && myC ? calcUpgradeCost(army, upgradeTargets(myC.gens, myC.resources)) : null;
  // телефон: опасное «Расформировать» спрятано за «Ещё…», чтобы не нажать пальцем случайно (AI/MOBILE.md)
  const [more, setMore] = useState(false);
  const hideRare = s.touch && !more;
  return (
    <div class={'p side' + collapsedClass(game, 'army')}>
      <div class="bar">
        <span class="row ell"><Flag cid={army.owner} color={game.countryColors.get(army.owner)!} w={22} h={15} /><span class="h ell">{army.name}</span>
          {isCollapsed(game, 'army') && <span class="k small ell">&nbsp;· {fmt(men)}{dest ? ` → ${dest}` : ''}</span>}</span>
        <span class="row">
          <CollapseBtn game={game} k="army" />
          <button class="x" aria-label="Закрыть" onClick={() => game.select(0)}><Icon name="close" size={14} /></button>
        </span>
      </div>
      <div class="body">
        <div class="k small">{mine ? '' : game.countryNames.get(army.owner) + ' · '}{p.name} · {fmt(men)} чел.</div>
        {UNIT_CLASSES.map((c) => army.men[c] > 0 && (
          <div class="urow">
            <span title={`${UNIT_CLASS_RU[c]}: ${BRANCHES[c].hint}`}><Icon name={UNIT_ICON[c]} size={15} /></span>
            <span class="grow">{genName(c, army.gen[c])}</span>
            <span class="k" title="Поколение войск">пок. {genLabel(army.gen[c])}</span>
            <b class="num">{fmt(army.men[c])}</b>
            {mine && !battle && UNIT_CLASSES.filter((k) => army.men[k] > 0).length > 1 &&
              <button class="mini detach" title="Отделить эти войска в отдельную армию" onClick={() => game.split(army.id, c)}>отделить</button>}
          </div>
        ))}
        {mine && !battle && men >= 200 && (
          <div class="row gap">
            <button class="mini" title="Разделить армию на две равные части" onClick={() => game.split(army.id, 'half')}>Разделить пополам</button>
            {snap.armies.filter((x) => x.province === army.province && x.owner === army.owner && !x.inBattle).length > 1 &&
              <button class="mini" title="Объединить все свои армии в этой провинции" onClick={() => game.merge(army.province)}>Объединить здесь</button>}
            {upCost && <button class="mini accent-btn" title={`Перевооружить до нового поколения: ${upCost.gold} золота, ${upCost.production} производства. Только на своей земле. Ветераны теряют 40% опыта.`}
              onClick={() => game.upgrade(army.id)}>Перевооружить ({upCost.gold}з)</button>}
            {hideRare
              ? <button class="mini ml-auto" title="Редкие действия: расформировать армию" onClick={() => setMore(true)}>Ещё…</button>
              : <button class="mini red ml-auto" title="Распустить армию: половина людей вернётся в людские ресурсы, содержание перестанет списываться"
                onClick={() => { askThen(`Расформировать «${army.name}»?`, () => { game.disband(army.id); }, { ok: 'Расформировать' }); }}>Расформировать</button>}
          </div>
        )}
        {mine && army.men.para > 0 && (() => {
          // десант (sim/airborne.ts): выброска в радиусе авиации с аэродрома
          const why = game.dropReadyUI(army.id);
          return (
            <div class="row gap">
              <button class="mini accent-btn" disabled={!!why} title={why ?? 'Кликните цель на карте в круге — армия выбросится туда сразу (раз в год)'} onClick={() => game.startDrop(army.id)}>
                <Icon name="para" size={13} /> Выбросить десант…</button>
              {why && <span class="k small">{why}</span>}
              {army.men.para > 0 && army.men.para < sumMen(army.men) &&
                <button class="mini" title="Отделить десантников в отдельную армию — выбрасываться может только чистый десант" onClick={() => game.split(army.id, 'para')}>Отделить десант</button>}
            </div>
          );
        })()}
        <div class="stats small">
          <span class="k">Опыт</span><b title={`${army.exp.toFixed(1)} из 3`}>{stars}</b>
          <span class="k ml">Мораль</span><b class={army.morale < 0.35 ? 'neg' : ''}>{Math.round(army.morale * 100)}%</b>
          {mine && <><span class="k ml">Содерж.</span><b>{upkeep.toFixed(1)}/год</b></>}
        </div>
        {army.supply !== undefined && (() => {
          // снабжение (sim/supply.ts): нагрузка — все армии нашей стороны в провинции
          const load = snap.armies.filter((x) => x.province === army.province && (x.owner === army.owner || game.isFriendly(army.owner, x.owner))).reduce((t, x) => t + sumMen(x.men), 0);
          const over = army.supply > 0 && load > army.supply;
          return (
            <div class={'small ' + (over ? 'state bad' : 'k')} title="Сколько солдат прокормит эта провинция. На чужой земле и вдали от своих — меньше. Сверх лимита армия теряет людей (до 4% в четверть года) и мораль.">
              Снабжение: {fmt(load)} / {fmt(army.supply)}{over ? ` — перегруз ×${(load / Math.max(1, army.supply)).toFixed(1)}, армия тает` : ''}
            </div>
          );
        })()}
        {mine && <ArmyTemplate game={game} snap={snap} armyId={army.id} me={player!} />}
        {battle && <div class="state bad">Идёт бой · ход {battle.ticks}</div>}
        {!battle && dest && <div class="state">Марш → {dest} <span class="k">({army.path.length} пров.{army.eta ? `, ≈ ${game.ticksToText(army.eta)}` : ''})</span>
          {mine && <button class="mini ml" onClick={() => game.stopArmy(army.id)}>Стоп</button>}</div>}
        {!battle && !dest && (() => {
          const sg = snap.sieges.find((x) => x.province === army.province && x.country === army.owner);
          if (!sg) {
            // плейтест 7: «войска не захватывают землю» — объясняем, почему армия стоит и не занимает провинцию
            if (!mine) return null;
            const pid = army.province, ctl = game.controller(pid), own = game.owners.get(pid) ?? null;
            if (!ctl || ctl === army.owner) return null;
            const other = snap.sieges.find((x) => x.province === pid && x.country !== army.owner);
            const why = snap.armies.some((x) => x.province === pid && game.atWar(army.owner, x.owner)) ? 'в провинции армия врага — сначала бой'
              : other ? `провинцию уже занимает ${game.shortName(other.country)}`
              : game.isFriendly(army.owner, ctl) ? `провинцию держит ${game.shortName(ctl)} (союзник) — занимать нечего`
              : !game.atWar(army.owner, ctl) && own !== army.owner ? `с этой страной (${game.shortName(ctl)}) мы не воюем — провинцию не занять`
              : null;
            return why ? <div class="state bad">Не занимает: {why}</div> : null;
          }
          return sg.note
            ? <div class="state bad">Освоение стоит: {sg.note}</div>
            : <div class="state">Занимает провинцию: {Math.round(sg.progress * 100)}%</div>;
        })()}
        {mine && !battle && myC?.ruler && hasPerson(myC.gov) && (
          myC.ruler.army === army.id
            ? <div class="state">♛ Ведёт {myC.ruler.name} (+{Math.round((army.lead ?? 0) * 100)}% к атаке) <button class="mini ml" onClick={() => game.leadArmy(0)}>Вернуть в столицу</button></div>
            : <button class="mini" title="Правитель лично возглавит армию: бонус к атаке, но в проигранном бою он может погибнуть" onClick={() => game.leadArmy(army.id)}>♛ Возглавить ({myC.ruler.name})</button>
        )}
        {mine && !battle && !army.path.length && (() => {
          const fl = game.fleetFor(army);
          return fl ? <button class="mini" title={`Погрузить армию на «${fl.name}»`} onClick={() => game.embark(army.id, fl.id)}>⚓ На корабли «{fl.name}»</button> : null;
        })()}
        {!mine && army.lead ? <div class="k small">♛ армию ведёт правитель</div> : null}
        {mine && <CorpsBlock game={game} snap={snap} army={army} />}
        {mine && !pend && !battle && <div class="k small hint">{game.store.get().touch ? 'Коснитесь провинции — покажу цель и прогноз, второе касание — приказ; удержание — приказ сразу. Море со своим флотом — погрузиться.' : 'ПКМ по провинции — идти; по вражеской армии — сразу атаковать; по морской зоне со своим флотом — погрузиться. Shift+клик / Shift+рамка — выделить несколько армий.'}</div>}
      </div>
      {pend && <AttackForecast game={game} pend={pend} />}
    </div>
  );
}

function AttackForecast({ game, pend }: { game: Game; pend: NonNullable<ReturnType<Game['store']['get']>['pending']> }) {
  const f = pend.forecast;
  const target = game.province(pend.target)!;
  const enemy = f?.enemyCountry;
  const our = game.store.get().player!;
  const pct = f ? Math.round(f.winChance * 100) : null;
  return (
    <>
      <div class="sect">ПРОГНОЗ БОЯ · {target.name.toUpperCase()}</div>
      <div class="body">
        {!f && <div class="k small">Считаем прогноз…</div>}
        {f && (
          <>
            <div class="fc-row"><span>Прогноз</span><b style={{ color: pct! >= 50 ? 'var(--accent)' : 'var(--neg)' }}>{pct! >= 50 ? 'победа' : 'поражение'} {pct! >= 50 ? pct : 100 - pct!}%</b></div>
            <div class="fc-bar">
              <div style={{ width: `${pct}%`, background: game.countryColors.get(our) }} />
              <div style={{ width: `${100 - pct!}%`, background: enemy ? game.countryColors.get(enemy) : '#555' }} />
            </div>
            <div class="fc-row small k"><span>{game.shortName(our)} {fmt(f.ourMen)}</span><span>{enemy ? game.shortName(enemy) : ''} {fmt(f.theirMen)}</span></div>
            {f.factors.map((x) => (
              <div class="fc-row small"><span class="k">{x.label}</span><b class={x.value >= 0 ? 'pos' : 'neg'}>{x.value >= 0 ? '+' : '−'}{Math.abs(x.value)}%</b></div>
            ))}
          </>
        )}
        <div class="row gap">
          <span class="k small grow">Армия уже идёт в атаку</span>
          <button class="mini" title="Остановить армию" onClick={() => { game.stopArmy(pend.army); game.cancelAttack(); }}>Отменить приказ</button>
        </div>
      </div>
    </>
  );
}

function ProvincePanel({ game, id, snap, player }: { game: Game; id: number; snap: Snapshot; player: string | null }) {
  const [qty, setQty] = useState(1);
  const [tabState, setTabState] = useState<ProvTab>(lastProvTab);
  useEffect(() => onProvTab(setTabState), []);
  const p = game.province(id);
  if (!p) return null;
  const owner = game.owners.get(id) ?? null;
  const ctrl = game.controller(id);
  const myEra = player ? snap.countries[player]?.era ?? 1 : 1;
  const res = p.resource ? RESOURCE_RU[p.resource] + (RESOURCE_ERA[p.resource] > myEra ? ` (с эпохи ${ERA_ROMAN[RESOURCE_ERA[p.resource]]})` : '') : null;
  const mine = owner === player && ctrl === player;
  const armies = snap.armies.filter((a) => a.province === id);
  const canWar = player && owner && owner !== player && !game.atWar(player, owner) && snap.countries[owner]?.alive;
  const c = player ? snap.countries[player] : undefined;
  const isCity = snap.cities.includes(id);
  const isCapital = owner ? snap.capitals[owner] === id : false;
  const region = isCity ? 0 : game.regionCity(id);
  const inc = game.provinceIncome(id, isCity, isCapital, owner ? snap.countries[owner]?.era ?? 1 : 1);
  // Свой город — панель с вкладками (редизайн 2026-11-25): раньше постройки, верфь, найм и обучение шли
  // одной длинной лентой, и панель уезжала за экран. Остальные провинции — без вкладок, как раньше.
  const tabbed = !!(mine && c && isCity && player);
  const tab: ProvTab = tabbed ? tabState : 'info';
  const pickTab = (t: ProvTab) => { setProvTab(t); setTabState(t); };
  const myTraining = player ? snap.training.filter((t) => t.province === id && t.country === player).length : 0;
  const bInfo = tabbed ? (() => {
    const have = snap.buildings[id] ?? [];
    const busy = snap.construction.some((x) => x.province === id) || (snap.buildQueue[id]?.length ?? 0) > 0;
    return { have: have.length, busy };
  })() : null;
  return (
    <div class={'p province' + (tabbed ? ' tabbed' : '') + collapsedClass(game, 'province')}>
      <div class="bar">
        <span class="h ell">{p.name}</span>
        <span class="row">
          <CollapseBtn game={game} k="province" />
          <button class="x" aria-label="Закрыть" onClick={() => game.select(0)}><Icon name="close" size={14} /></button>
        </span>
      </div>
      <div class="owner">
        {/* плейтест 7: клик по стране на карте → её карточка в «Дипломатии» */}
        {owner ? (<><Flag cid={owner} color={game.countryColors.get(owner)!} w={24} h={16} />
          {owner !== player && player
            ? <button class="link grow ell" title={`${game.countryNames.get(owner)} — открыть в «Дипломатии»`} onClick={() => game.openModal({ kind: 'diplo', target: owner })}>{game.countryNames.get(owner)}</button>
            : <span class="grow ell" title={game.countryNames.get(owner)}>{game.countryNames.get(owner)}</span>}</>)
          : <span class="k grow">{p.sea ? 'Морская зона' : 'Ничейные земли'}</span>}
        {player && owner && game.atWar(player, owner) && <span class="small neg">война</span>}
      </div>
      {owner && player && owner !== player && (
        // кнопки — отдельной строкой: в одной строке с названием страны им не хватало места
        <div class="row gap owner-acts">
          <button class="mini grow" title="Отношения, договоры, вассалы и союзники этой страны" onClick={() => game.openModal({ kind: 'diplo', target: owner })}>Дипломатия</button>
          {canWar && <button class="mini red grow" onClick={() => game.openModal({ kind: 'war', target: owner })}>Объявить войну</button>}
        </div>
      )}
      {!owner && !p.sea && c && player && <ColonizeHint game={game} pid={id} snap={snap} me={player} />}
      {ctrl && ctrl !== owner && <div class="occ small">Оккупирована: {game.countryNames.get(ctrl)}</div>}
      {snap.blockaded.includes(id) && <div class="occ small">Блокада с моря: золото −50%</div>}
      {snap.assim[id] !== undefined && (() => {
        const v = snap.assim[id], m = assimIncome(v);
        return (
          <div class="occ small" title={`Захваченная земля привыкает к новой власти ~${UNREST.assimYears} лет: быстрее при высокой легитимности, медленнее в войну и при усталости. Пока не ассимилирована — возможны бунты (гарнизон снижает шанс втрое).`}>
            Ассимиляция {Math.round(v * 100)}% · доход ×{m.income.toFixed(2)} · люди ×{m.manpower.toFixed(2)}{v < UNREST.recruitAt ? ` · найм с ${Math.round(UNREST.recruitAt * 100)}%` : ''}
          </div>
        );
      })()}
      {!p.sea && (
        <div class="citybar small">
          {isCapital ? <span class="badge cap">★ Столица</span> : isCity ? <span class="badge city">■ {CITY_LEVELS[snap.cityLevels[id] ?? 1].name}</span> : <span class="k">Сельская округа{region ? ` · тянется к ${game.province(region)?.name}` : ''}</span>}
          {snap.colonies.includes(id) && <span class="badge city" title="Колония: половина золота и производства, людей не даёт">Колония</span>}
          {owner && <span class="ml-auto" title="Доход провинции в год">{fmtDelta(inc.gold)} <Icon name="gold" color="#e7c25a" size={12} /> {fmtDelta(inc.production)} <Icon name="prod" color="#8cb4e8" size={12} /></span>}
        </div>
      )}
      {tabbed && (
        <div class="tabs">
          <button class={tab === 'info' ? 'on' : ''} onClick={() => pickTab('info')} title="Население, рост города, армии в провинции">Обзор</button>
          <button class={tab === 'build' ? 'on' : ''} onClick={() => pickTab('build')} title="Постройки, очередь, губернатор">
            Постройки<span class={'tab-n' + (bInfo?.busy ? ' busy' : '')}>{bInfo?.have}</span>
          </button>
          <button class={tab === 'army' ? 'on' : ''} onClick={() => pickTab('army')} title="Найм войск, дивизии, верфь, обучение">
            Войска{myTraining > 0 && <span class="tab-n busy">{myTraining}</span>}
          </button>
        </div>
      )}
      {/* у вкладок панель постоянной высоты, листается только содержимое — полоса вкладок не прыгает */}
      <div class={tabbed ? 'tab-body' : 'tab-none'}>
      {tab === 'info' && <>
      {!p.sea && (
        <div class="grid3">
          <div><div class="k">Население</div><b>{fmt(p.pop ?? 0)} тыс.</b></div>
          <div><div class="k">Местность</div><b>{TERRAIN_RU[p.terrain]}</b></div>
          <div><div class="k">Ресурс</div><b>{res ?? '—'}</b></div>
        </div>
      )}
      {isCity && owner && <CityGrowth game={game} pid={id} snap={snap} />}
      {player && snap.colonies.includes(id) && <ColonyInfo game={game} pid={id} snap={snap} me={player} />}
      {mine && player && !isCity && !p.sea && <FoundCity game={game} pid={id} snap={snap} me={player} />}
      {player && isCity && <SackCity game={game} pid={id} snap={snap} me={player} />}
      {armies.length > 0 && (
        <div class="armies">
          {player && armies.filter((a) => a.owner === player && !a.inBattle).length > 1 &&
            <button class="mini" onClick={() => game.merge(id)}>Объединить</button>}
          {armies.map((a) => (
            <button class="army-chip" onClick={() => game.selectArmy(a.id)}>
              <Flag cid={a.owner} color={game.countryColors.get(a.owner)!} w={16} h={11} />
              <span>{a.name}</span><b>{fmt(sumMen(a.men))}</b>
            </button>
          ))}
        </div>
      )}
      {mine && c && !isCity && <div class="recruit k small">Войска нанимаются только в городах ■ и столице ★.</div>}
      </>}
      {tab === 'build' && player && <CityBuildings game={game} pid={id} snap={snap} me={player} />}
      {tab === 'army' && mine && c && isCity && (
        <div class="recruit">
          <div class="row gap">
            <span class="k small grow">Нанять — появятся после обучения</span>
            {[1, 5, 10].map((n) => <button class={'mini' + (qty === n ? ' on' : '')} onClick={() => setQty(n)}>×{n}</button>)}
          </div>
          <div class="row gap">
            {UNIT_CLASSES.filter((u) => !branchBlock(u, c.gens)).map((u) => {
              const offer = recruitOffer(u, c.gens[u], c.resources);
              const g = offer?.def ?? GENERATIONS[u][0];
              const cost = offer?.cost ?? g.cost;
              const need = resourceNeed(c, u);
              const hint = resourceHint(c, u);
              const ok = !need && c.gold >= cost.gold && c.production >= cost.production && c.manpower >= cost.manpower;
              const can = Math.min(qty, Math.floor(c.gold / cost.gold), Math.floor(c.production / cost.production), Math.floor(c.manpower / cost.manpower));
              return (
                <button class="unit-btn" disabled={!ok} title={`${g.name}${g.name.toLowerCase() === UNIT_CLASS_RU[u] ? '' : ` (${UNIT_CLASS_RU[u]})`}. ${BRANCHES[u].hint}\n${cost.gold} золота, ${cost.production} производства, ${cost.manpower} чел. Обучение ≈ ${game.ticksToText(g.trainTicks)}. Содержание ${g.upkeep}/год${need ? `\n${need}` : ''}${hint ? `\n${hint} — нанимаются старые` : ''}`}
                  onClick={() => game.recruit(id, u, qty)}>
                  <Icon name={UNIT_ICON[u]} size={16} />
                  <span>{g.name}</span>
                  <span class={'cost' + (need ? ' neg' : '')}>{need ?? `${cost.gold * qty}з · ${cost.production * qty}п · ${game.ticksToText(g.trainTicks)}`}</span>
                  {qty > 1 && can < qty && <span class="cost neg">хватит на {Math.max(0, can)}</span>}
                  {hint && !need && <span class="cost warn">{hint}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {tab === 'army' && player && !snap.assim[id] && <div class="recruit"><DivisionRecruit game={game} snap={snap} pid={id} me={player} /></div>}
      {(tab === 'army' || !tabbed) && player && <TrainingList game={game} snap={snap} pid={id} me={player} />}
      {tab === 'army' && p.coastal && player && <Shipyard game={game} pid={id} snap={snap} me={player} />}
      {tab === 'army' && player && <Airfield game={game} pid={id} snap={snap} me={player} />}
      </div>
    </div>
  );
}


/**
 * Обучение в городе (плейтест 4): под кнопками найма, одинаковые отряды — одной строкой «×N»,
 * список с прокруткой (раньше кнопки найма уезжали вниз). Кнопка × отменяет последний отряд строки
 * (возврат за неотученную часть), «Отменить всё» — всю очередь города.
 */
function TrainingList({ game, snap, pid, me }: { game: Game; snap: Snapshot; pid: number; me: string }) {
  const list = snap.training.filter((t) => t.province === pid && t.country === me);
  if (!list.length) return null;
  const groups = new Map<string, Training[]>();
  for (const t of list) {
    const k = `${t.unit}|${t.gen ?? 1}|${t.colonial ? 1 : 0}`;
    const g = groups.get(k) ?? []; g.push(t); groups.set(k, g);
  }
  const cancel = (ids: number[]) => game.cmd((c) => ({ type: 'cancelTraining', country: c, ids }));
  return (
    <div class="training">
      <div class="row gap"><span class="k small grow">Обучение · {list.length} отр.</span>
        <button class="mini" title="Отменить весь найм в этом городе (вернётся цена за неотученное)" onClick={() => cancel(list.map((t) => t.id))}>Отменить всё</button></div>
      <div class="tr-list">
        {[...groups.values()].map((g) => {
          // первый в строке — самый продвинутый: его прогресс и показываем
          const first = g.reduce((m, t) => (t.left / t.total < m.left / m.total ? t : m));
          const last = g.reduce((m, t) => (t.left / t.total > m.left / m.total || (t.left / t.total === m.left / m.total && t.id > m.id) ? t : m));
          return (
            <div class="tr-row">
              <Icon name={UNIT_ICON[first.unit]} size={13} />
              <span class="grow small">{genName(first.unit, first.gen ?? 1)}{g.length > 1 ? ` ×${g.length}` : ''}</span>
              <div class="tr-bar"><div style={{ width: `${Math.round((1 - first.left / first.total) * 100)}%` }} /></div>
              <span class="small k">{game.ticksToText(first.left)}</span>
              <button class="x" title="Отменить один отряд" aria-label="Отменить" onClick={() => cancel([last.id])}><Icon name="close" size={11} /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BottomMenu({ game, mapMode }: { game: Game; mapMode: MapMode }) {
  const s = game.store.get();
  // сколько предложений ждут ответа — число на кнопке «Дипломатия»
  const waiting = s.snapshot?.proposals.filter((p) => p.to === s.player).length ?? 0;
  // «!» на кнопке «Власть»: выборы ждут решения или смута (вместо окна, которое выскакивало само)
  const myC = s.player ? s.snapshot?.countries[s.player] : undefined;
  const govAlert = !myC ? '' : s.snapshot!.elections.some((e) => e.country === s.player) ? 'Выборы: выберите правителя'
    : hasPerson(myC.gov) && myC.legitimacy < RULER.unrest ? 'Смута: поднимите легитимность' : '';
  // кнопка открытого окна подсвечена; повторное нажатие закрывает окно (редизайн 2026-11-25)
  const open = s.modal?.kind;
  const toggle = (m: NonNullable<typeof s.modal>) => game.openModal(open === m.kind ? null : m);
  const cls = (k: string, extra = '') => (open === k ? 'active ' : '') + extra;
  return (
    <div class="p menu">
      <button class={cls('economy')} title="Доходы, ресурсы, города и постройки" onClick={() => toggle({ kind: 'economy' })}><Icon name="coins" color="#e7c25a" size={18} /><span>Экономика</span></button>
      <button class={cls('tech')} title="Дерево технологий" onClick={() => toggle({ kind: 'tech' })}><Icon name="flask" color="#b99cf0" size={18} /><span>Наука</span></button>
      <button class={cls('diplo', 'has-badge')} title={waiting ? `Ждут ответа предложений: ${waiting}` : 'Отношения, договоры, союзы'} onClick={() => toggle({ kind: 'diplo', target: null })}>
        <Icon name="hand" color="#8cb4e8" size={18} /><span>Дипломатия</span>{waiting > 0 && <b class="badge-n">{waiting}</b>}
      </button>
      <button class={s.sidebar ? 'active' : ''} title="Боковая панель: корпуса, армии и флот" onClick={() => game.toggleSidebar()}><Icon name="sword" color="#e8a09a" size={18} /><span>Армия</span></button>
      <button class={cls('ruler', 'has-badge')} title={govAlert || 'Правитель, наследник, форма правления'} onClick={() => toggle({ kind: 'ruler' })}><Icon name="crown" color="#e7c25a" size={18} /><span>Власть</span>{govAlert && <b class="badge-n">!</b>}</button>
      <MapModeButton game={game} mapMode={mapMode} />
    </div>
  );
}

/** Переключатель режимов карты (решение 2026-11-20): меню над кнопкой + легенда текущего режима */
function MapModeButton({ game, mapMode }: { game: Game; mapMode: MapMode }) {
  const [open, setOpen] = useState(false);
  const cur = MAP_MODES.find((m) => m.id === mapMode)!;
  return (
    <div class="mm-wrap">
      <button class={open ? 'active' : ''} title="Режимы карты (Shift+1…5)" onClick={() => setOpen(!open)}>
        <Icon name="map" color="#c9d1d9" size={18} /><span>{cur.name}</span>
      </button>
      {open && (
        <div class="p mm-pop">
          {MAP_MODES.map((m) => (
            <button class={'mm-item' + (m.id === mapMode ? ' on' : '')} onClick={() => { game.setMapMode(m.id); }}>
              <span class="grow">{m.name}</span>{!game.store.get().touch && <span class="k small">Shift+{m.key}</span>}
            </button>
          ))}
        </div>
      )}
      <MapLegend mapMode={mapMode} />
    </div>
  );
}

/** Легенда режима карты */
function MapLegend({ mapMode }: { mapMode: MapMode }) {
  let items: [string, string][] = [];
  if (mapMode === 'diplomacy') items = (Object.keys(RELATION_RU) as (keyof typeof RELATION_RU)[]).map((r) => [RELATION_COLOR[r], RELATION_RU[r]]);
  else if (mapMode === 'terrain') items = (Object.keys(TERRAIN_COLOR) as (keyof typeof TERRAIN_COLOR)[]).map((t) => [TERRAIN_COLOR[t], TERRAIN_RU[t]]);
  else if (mapMode === 'resources') items = (Object.keys(RESOURCE_COLOR) as (keyof typeof RESOURCE_COLOR)[]).map((r) => [RESOURCE_COLOR[r], `${RESOURCE_RU[r]} (эп. ${ERA_ROMAN[RESOURCE_ERA[r]]})`]);
  else return null;
  return (
    <div class="p mm-legend">
      {items.map(([c, t]) => <div class="row gap small"><span class="mm-sw" style={{ background: c }} /><span>{t}</span></div>)}
      {mapMode === 'terrain' && <div class="k small">Синие линии — реки: атака через реку −20%.</div>}
    </div>
  );
}


/** Сложность и песочница (sim/difficulty.ts): кнопки уровней + галочка песочницы */
function RulesPick({ difficulty, sandbox, onChange, disabled }: { difficulty: Difficulty; sandbox: boolean; onChange?: (d: Difficulty, sb: boolean) => void; disabled?: boolean }) {
  return (
    <div class="rules-pick">
      <div class="row gap center-row">
        {DIFFICULTIES.map((d) => (
          <button class={'mini' + (d === difficulty ? ' on' : '')} disabled={disabled} title={DIFFICULTY[d].hint} onClick={() => onChange?.(d, sandbox)}>{DIFFICULTY[d].name}</button>
        ))}
      </div>
      <div class="k small center-txt">{DIFFICULTY[difficulty].hint}</div>
      <label class="deal-t center-row" title="Для проверок: все технологии открыты, казна и люди бесконечны, найм и стройка мгновенно, ваши земли не взять и армии не теряют людей">
        <input type="checkbox" disabled={disabled} checked={sandbox} onChange={() => onChange?.(difficulty, !sandbox)} /><span>Песочница (бессмертие, всё открыто)</span>
      </label>
    </div>
  );
}

function PickCountry({ game, selected }: { game: Game; selected: number }) {
  const owner = game.owners.get(selected);
  const [fog, setFog] = useState(game.fogSingle);
  const [rules, setRules] = useState(game.rulesSingle);
  return (
    <div class="pick">
      <div class="p pickbar">
        <div class="h">{game.data.scenario.name}</div>
        <div class="k">Выберите страну — кликните по ней на карте</div>
        <label class="deal-t center-row" title="Чужие армии видны только у своих границ, у союзников и рядом с нашими армиями">
          <input type="checkbox" checked={fog} onChange={() => { game.fogSingle = !fog; setFog(!fog); }} /><span>Туман войны</span>
        </label>
        {!game.loadingSave && <RulesPick difficulty={rules.difficulty} sandbox={rules.sandbox} onChange={(difficulty, sandbox) => { game.rulesSingle = { difficulty, sandbox }; setRules(game.rulesSingle); }} />}
      </div>
      {owner && (
        <div class="p pickcard">
          <Flag cid={owner} color={game.countryColors.get(owner)!} />
          <div class="grow">
            <div class="h">{game.countryNames.get(owner)}</div>
            <div class="k small">провинций: {[...game.owners.values()].filter((c) => c === owner).length}</div>
          </div>
          <button class="play" onClick={() => game.choosePlayer(owner)}>Играть</button>
        </div>
      )}
    </div>
  );
}

function HoverTip({ game, id }: { game: Game; id: number }) {
  const p = game.province(id);
  if (!p) return null;
  const owner = game.owners.get(id);
  const mode = game.store.get().mapMode;
  // подсказка по режиму карты: местность — бонусы боя и движение, дипломатия — отношение, ресурсы — ресурс
  let extra = '';
  if (mode === 'terrain' && !p.sea) {
    const def = Math.round((COMBAT.terrainDefense[p.terrain] - 1) * 100);
    extra = ` · ${TERRAIN_RU[p.terrain]}: оборона ${def >= 0 ? '+' : ''}${def}%, движение ×${MOVE.terrainMul[p.terrain]}${COMBAT.openTerrain.includes(p.terrain) ? ', конница +' + Math.round(COMBAT.cavOpenBonus * 100) + '%' : ''}${MOVE.roughTerrain.includes(p.terrain) ? `, конница/броня ещё ×${MOVE.cavRoughMul}` : ''}`;
  } else if (mode === 'diplomacy' && owner) extra = ` · ${RELATION_RU[game.relationOf(owner)]}`;
  else if (mode === 'resources') extra = p.resource ? ` · ${RESOURCE_RU[p.resource]}` : ' · ресурса нет';
  return <div class="hovertip">{p.name}{owner ? ` · ${game.countryNames.get(owner)}` : ''}{extra}</div>;
}

/** Короткие сообщения справа внизу; у кого есть место на карте — клик показывает его (плейтест 5) */
function Toasts({ game, toasts }: { game: Game; toasts: { id: number; text: string; tone: string; province?: number; n?: number }[] }) {
  return (
    <div class="toasts">
      {toasts.map((t) => (
        <div key={t.id} class={'p toast ' + t.tone + (t.province ? ' click' : '')} title={t.province ? 'Показать на карте' : undefined}
          onClick={t.province ? () => game.showOnMap(t.province!) : undefined}>{t.text}{(t.n ?? 1) > 1 && <b class="toast-n"> ×{t.n}</b>}</div>
      ))}
    </div>
  );
}

/** Важные уведомления (война, вступление союзников, предложения) — висят под часами, пока их не закроют */
function Notices({ game }: { game: Game }) {
  const list = game.store.get().notices;
  const folded = isCollapsed(game, 'notices');
  return (
    <div class="notices">
      {/* заголовок: свернуть все уведомления в одну строку или закрыть разом (плейтест 5) */}
      <div class="p notice-head">
        <span class="grow small">Уведомления · {list.length}{folded ? ` · ${list[list.length - 1].title}` : ''}</span>
        {list.length > 1 && <button class="mini" onClick={() => { for (const n of list) game.closeNotice(n.id); }}>Закрыть все</button>}
        <CollapseBtn game={game} k="notices" />
      </div>
      {!folded && list.length > 3 && <div class="p notice-more small k">…и ещё {list.length - 3} раньше — «Закрыть все» или по одному</div>}
      {!folded && list.slice(-3).map((n) => (
        <div key={n.id} class={'p notice ' + n.tone}>
          {n.flag && <Flag cid={n.flag} color={game.countryColors.get(n.flag) ?? '#888'} w={24} h={16} />}
          {/* клик по тексту — показать место на карте (плейтест 5) */}
          <div class={'grow' + (n.province ? ' click' : '')} title={n.province ? 'Показать на карте' : undefined}
            onClick={n.province ? () => game.showOnMap(n.province!) : undefined}>
            <div class="nt-title">{n.title}{n.province ? <span class="k small"> · на карте</span> : null}</div>
            {n.text && <div class="small k">{n.text}</div>}
          </div>
          {n.action && <button class={n.tone === 'good' ? 'mini accent-btn' : 'mini red'} onClick={() => { game.closeNotice(n.id); n.action!(); }}>{n.actionText ?? 'Да'}</button>}
          {n.open && <button class="mini" onClick={() => { if (!n.key) game.closeNotice(n.id); game.openModal(n.open!); }}>{n.openText ?? 'Открыть'}</button>}
          <button class="x" aria-label="Закрыть" onClick={() => game.closeNotice(n.id)}><Icon name="close" size={12} /></button>
        </div>
      ))}
    </div>
  );
}

function ModalView({ game, snap }: { game: Game; snap: Snapshot }) {
  const m = game.store.get().modal!;
  const me = game.store.get().player!;
  if (m.kind === 'menu') return <GameMenu game={game} snap={snap} />;
  if (m.kind === 'ruler') return <RulerWindow game={game} snap={snap} />;
  if (m.kind === 'election') return <RulerWindow game={game} snap={snap} />; // выборы теперь внутри окна «Власть»
  if (m.kind === 'tech') return <TechWindow game={game} snap={snap} />;
  if (m.kind === 'economy') return <EconomyWindow game={game} snap={snap} />;
  if (m.kind === 'army') return <ArmyWindow game={game} snap={snap} corpsId={m.corps} />;
  if (m.kind === 'diplo') return <DiplomacyWindow game={game} snap={snap} target={m.target} />;
  if (m.kind === 'deal') return <DealWindow game={game} snap={snap} />;
  if (m.kind === 'templates') return <TemplatesWindow game={game} snap={snap} me={me} />;
  if (m.kind === 'peaceOffer') {
    const from = game.countryNames.get(m.from);
    return (
      <div class="modal-bg" onClick={() => game.openModal(null)}>
        <div class="p modal" onClick={(e) => e.stopPropagation()}>
          <div class="bar"><span class="row"><Flag cid={m.from} color={game.countryColors.get(m.from)!} w={24} h={16} /><span class="h">{from} предлагает мир</span></span>
            <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
          <div class="body">
            <div class="small">{m.takeOccupied && m.provinces > 0 ? `Условие: отдать занятые ими провинции (${m.provinces}).` : 'Белый мир: все остаются при своём, занятые земли возвращаются.'}</div>
            <div class="k small">Можно подумать: предложение ждёт ответа год (уведомление остаётся вверху), потом считается отказом.</div>
            <div class="row gap"><button class="btn-red grow" onClick={() => game.answerPeace(m.from, true)}>Принять</button><button class="btn" onClick={() => game.answerPeace(m.from, false)}>Отказать</button><button class="btn" onClick={() => game.openModal(null)}>Позже</button></div>
          </div>
        </div>
      </div>
    );
  }
  const name = game.countryNames.get(m.target);
  if (m.kind === 'war') {
    const their = snap.armies.filter((a) => a.owner === m.target).reduce((s, a) => s + sumMen(a.men), 0);
    const ours = snap.armies.filter((a) => a.owner === me).reduce((s, a) => s + sumMen(a.men), 0);
    const block = game.warBlock(me, m.target);
    return (
      <div class="modal-bg" onClick={() => game.openModal(null)}>
        <div class="p modal" onClick={(e) => e.stopPropagation()}>
          <div class="bar"><span class="row"><Flag cid={m.target} color={game.countryColors.get(m.target)!} w={24} h={16} /><span class="h">Объявить войну: {name}?</span></span></div>
          <div class="body">
            <div class="fc-row small"><span class="k">Наши армии</span><b>{fmt(ours)} чел.</b></div>
            <div class="fc-row small"><span class="k">Их армии</span><b>{fmt(their)} чел.</b></div>
            {(() => {
              const allies = snap.treaties.filter((t) => t.kind === 'alliance' && (t.a === m.target || t.b === m.target)).map((t) => (t.a === m.target ? t.b : t.a)).filter((x) => x !== me);
              const overlord = snap.treaties.find((t) => t.kind === 'vassal' && t.b === m.target)?.a;
              const vassals = snap.treaties.filter((t) => t.kind === 'vassal' && t.a === m.target).map((t) => t.b);
              // то же правило, что в симуляции (diplomacy.willJoinDefender): союзники, вассалы, сюзерен цели
              // и ИИ-коалиция против нас; страны с пактом с нами не вступаются (кроме вассала/сюзерена), игроки — только по союзу
              const has = (k: 'pact' | 'alliance', x: string) => snap.treaties.some((t) => t.kind === k && ((t.a === me && t.b === x) || (t.b === me && t.a === x)));
              const bound = (x: string) => x === overlord || vassals.includes(x);
              const ourSide = (x: string) => has('alliance', x) || snap.treaties.some((t) => t.kind === 'vassal' && ((t.a === me && t.b === x) || (t.b === me && t.a === x)));
              const coal = (snap.coalitions[me] ?? []).filter((x) => !game.isPlayerCountry(x));
              const join = [...allies, ...(overlord ? [overlord] : []), ...vassals, ...coal]
                .filter((x, i, a) => a.indexOf(x) === i && x !== me && x !== m.target && snap.countries[x]?.alive && !game.atWar(me, x)
                  && !ourSide(x) && (bound(x) || !has('pact', x)) && (bound(x) || !game.overlordOf(x))); // вассал — только за сюзерена
              const hasPact = snap.treaties.some((t) => t.kind === 'pact' && ((t.a === me && t.b === m.target) || (t.b === me && t.a === m.target)));
              return (<>
                {join.length > 0 && !block && <div class="occ small">За них вступятся: {join.map((x) => game.shortName(x)).join(', ')}</div>}
                {hasPact && <div class="occ small">У нас пакт о ненападении — нападение разорвёт его: угроза +10, все страны станут хуже к нам относиться.</div>}
              </>);
            })()}
            <div class="k small">Пока у вас мир, ваши армии не могут входить на их землю.</div>
            {/* плейтест 7: «нельзя объявить войну — странно» — причину показываем заранее, а не всплывающим сообщением после нажатия */}
            {block && <div class="state bad">Нельзя: {block}</div>}
            <div class="row gap">
              <button class="btn-red grow" disabled={!!block} onClick={() => game.declareWar(m.target)}>Объявить войну</button>
              <button class="btn" title="Открыть страну в «Дипломатии»" onClick={() => game.openModal({ kind: 'diplo', target: m.target })}>Дипломатия</button>
              <button class="btn" onClick={() => game.openModal(null)}>Отмена</button>
            </div>
          </div>
        </div>
      </div>
    );
  }
  const occ = [...game.controllers].filter(([p, c]) => c === me && game.owners.get(p) === m.target).length;
  const total = [...game.owners.values()].filter((c) => c === m.target).length;
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="row"><Flag cid={m.target} color={game.countryColors.get(m.target)!} w={24} h={16} /><span class="h">Мирные переговоры: {game.shortName(m.target)}</span></span></div>
        <div class="body">
          <div class="fc-row small"><span class="k">Мы занимаем их провинций</span><b>{occ} из {total}</b></div>
          <CountryLands game={game} snap={snap} cid={m.target} me={me} />
          <div class="k small">Враг согласится забрать земли, если мы заняли хотя бы четверть страны, её столицу или разбили почти всю армию.</div>
          <div class="row gap">
            <button class="btn-red grow" disabled={occ === 0} onClick={() => game.offerPeace(m.target, true)}>Забрать занятые ({occ})</button>
            <button class="btn grow" onClick={() => game.offerPeace(m.target, false)}>Белый мир</button>
          </div>
          <div class="row gap">
            <button class="btn grow" disabled={occ === 0} title="Страна станет вассалом: платит 25% золота и воюет за нас. Нужно занять половину страны или столицу и быть заметно сильнее."
              onClick={() => game.offerPeaceVassal(m.target)}>Сделать вассалом</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Список сценариев; onPick не задан — только просмотр (не хост в лобби) */
function ScenarioList({ game, onPick }: { game: Game; onPick?: (id: string) => void }) {
  const s = useStore(game.store);
  return (
    <div class="sc-list">
      {SCENARIOS.map((sc) => (
        <button class={'sc-row' + (sc.id === s.scenarioId ? ' on' : '')} disabled={!onPick || s.scenarioLoading}
          onClick={() => { if (sc.id !== s.scenarioId) onPick?.(sc.id); }}>
          <b>{sc.name}</b>
          <span class="k small">{sc.desc}</span>
        </button>
      ))}
    </div>
  );
}

function Menu({ game }: { game: Game }) {
  const s = useStore(game.store);
  let saved = '';
  try { saved = localStorage.getItem('wow.name') ?? ''; } catch { /* нет хранилища */ }
  const [name, setName] = useState(saved || 'Игрок');
  // онлайн: код из ссылки-приглашения (?room=XXXXX) подставляется сам
  const [code, setCode] = useState(() => { try { return (new URLSearchParams(location.search).get('room') ?? '').toUpperCase(); } catch { return ''; } });
  const codeOk = ROOM_CODE_RE.test(code);
  return (
    <div class="menu-screen">
      <div class="p menu-box">
        <div class="logo">WORLD OF WAR</div>
        <div class="k small">Сценарий</div>
        <ScenarioList game={game} onPick={(id) => game.pickScenario(id)} />
        <button class="btn-red big" disabled={s.scenarioLoading} onClick={() => game.startSingle()}>Одиночная игра</button>
        <SaveList game={game} mode="single" />
        <div class="sep" />
        <label class="k small" for="pname">Имя для сетевой игры</label>
        <input id="pname" class="inp" value={name} maxLength={24} onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && !ONLINE) game.startLan(name.trim()); }} />
        {!ONLINE && <button class="btn big" disabled={!name.trim()} onClick={() => game.startLan(name.trim())}>Игра по сети (LAN)</button>}
        {!ONLINE && <div class="k small">Хост запускает игру у себя (<code>npm run dev</code>), остальные открывают в браузере его адрес — он появится в лобби.</div>}
        {ONLINE && (
          <>
            <button class="btn big" disabled={!name.trim() || !!code} onClick={() => void game.createRoom(name.trim())}>Создать комнату</button>
            <div class="row gap join-row">
              <input class="inp grow" placeholder="Код комнаты" value={code} maxLength={5} autoCapitalize="characters" spellcheck={false}
                onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && codeOk) game.startLan(name.trim(), code); }} />
              <button class="btn" disabled={!name.trim() || !codeOk} onClick={() => game.startLan(name.trim(), code)}>Войти</button>
            </div>
            {s.netError && <div class="small neg">{s.netError}</div>}
            <div class="k small">Создайте комнату и отправьте друзьям код или ссылку из лобби. Страны без игроков ведёт ИИ; вышедшего игрока тоже — он может вернуться под тем же именем.</div>
          </>
        )}
      </div>
    </div>
  );
}

function Lobby({ game, selected }: { game: Game; selected: number }) {
  const s = useStore(game.store);
  const lobby = s.lobby;
  const owner = game.owners.get(selected);
  const me = lobby?.players.find((p) => p.id === lobby.you);
  const takenBy = owner ? lobby?.players.find((p) => p.country === owner && p.id !== lobby.you) : undefined;
  const allPicked = !!lobby && lobby.players.filter((p) => p.online).every((p) => p.country);
  return (
    <div class="pick">
      <div class="p lobby">
        <div class="bar"><span class="h">Сетевая игра · лобби</span>
          <span class={'small ' + (s.net === 'online' ? 'pos' : 'neg')}>{s.net === 'online' ? 'подключено' : s.net === 'connecting' ? 'подключение…' : 'нет связи'}</span></div>
        <div class="body">
          {!lobby && <div class="k small">{s.netError ?? 'Подключаемся к хосту…'}</div>}
          {lobby && lobby.players.map((p) => (
            <div class="lp-row">
              {p.country ? <Flag cid={p.country} color={game.countryColors.get(p.country)!} w={22} h={15} /> : <span class="noflag" />}
              <b class={p.id === lobby.you ? 'me' : ''}>{p.name}</b>
              {p.host && <span class="tag">хост</span>}
              <span class="grow k small">{p.country ? game.countryNames.get(p.country) : 'выбирает страну…'}</span>
              {!p.online && <span class="small neg">не в сети</span>}
            </div>
          ))}
          {lobby?.room && <RoomInvite code={lobby.room} />}
          {lobby && me?.host && lobby.addresses.length > 0 && (
            <div class="addr small">Второй игрок открывает в браузере:<br />{lobby.addresses.map((a) => <code>{a}</code>)}</div>
          )}
          {s.lobbySave && <div class="addr small">Загружено сохранение: <b>{s.lobbySave.name}</b> ({s.lobbySave.year < 0 ? `${-s.lobbySave.year} г. до н.э.` : `${s.lobbySave.year} г.`}) — игроки с прежними именами уже получили свои страны.</div>}
          {lobby && <div class="k small">Сценарий{me?.host ? '' : ' (выбирает хост)'}</div>}
          {lobby && <ScenarioList game={game} onPick={me?.host ? (id) => game.lanScenario(id) : undefined} />}
          {lobby && (
            <label class="deal-t" title="Чужие армии видны только у своих границ, у союзников и рядом с нашими армиями">
              <input type="checkbox" disabled={!me?.host} checked={lobby.fog} onChange={() => game.lanFog(!lobby.fog)} />
              <span>Туман войны{me?.host ? '' : ' (выбирает хост)'}</span>
            </label>
          )}
          {lobby && !s.lobbySave && <RulesPick difficulty={lobby.difficulty ?? 'normal'} sandbox={!!lobby.sandbox} disabled={!me?.host} onChange={(d, sb) => game.lanRules(d, sb)} />}
          {lobby && me?.host && <SaveList game={game} mode="lan" />}
          {lobby && me?.host && <button class="btn-red" disabled={!allPicked} onClick={() => game.lanStart()}>{allPicked ? (s.lobbySave ? 'Продолжить игру' : 'Начать игру') : 'Ждём выбора стран…'}</button>}
          {lobby && !me?.host && <div class="k small">Игру начнёт хост, когда все выберут страны.</div>}
          {ONLINE && <button class="mini" onClick={() => game.leaveRoom()}>Выйти из комнаты</button>}
        </div>
      </div>
      {lobby && owner && (
        <div class="p pickcard">
          <Flag cid={owner} color={game.countryColors.get(owner)!} />
          <div class="grow">
            <div class="h">{game.countryNames.get(owner)}</div>
            <div class="k small">{takenBy ? `уже выбрал ${takenBy.name}` : `провинций: ${[...game.owners.values()].filter((c) => c === owner).length}`}</div>
          </div>
          {me?.country === owner
            ? <button class="btn" onClick={() => game.lanPick(null)}>Отменить</button>
            : <button class="play" disabled={!!takenBy} onClick={() => game.lanPick(owner)}>Выбрать</button>}
        </div>
      )}
    </div>
  );
}

/** Онлайн: код комнаты и ссылка-приглашение */
function RoomInvite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/?room=${code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'World of War', text: `Комната ${code}`, url: link }); return; }
      await navigator.clipboard.writeText(link);
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    } catch { /* отменили или нет доступа к буферу */ }
  };
  return (
    <div class="addr small room-invite">
      Код комнаты: <b class="room-code">{code}</b>
      <div class="row gap"><code class="grow">{link}</code><button class="mini" onClick={() => void share()}>{copied ? 'Скопировано' : 'Пригласить'}</button></div>
    </div>
  );
}

function NetBadge({ game }: { game: Game }) {
  const s = useStore(game.store);
  const players = s.lobby?.players ?? [];
  return (
    <div class="p netbadge">
      <span class={'dot ' + (s.net === 'online' ? 'on' : 'off')} />
      <span class="small">{ONLINE ? 'Онлайн' : 'LAN'}</span>
      {players.map((p) => p.country && (
        <span class="np" title={`${p.name}${p.online ? '' : ' (не в сети — страну ведёт ИИ)'}`}>
          <Flag cid={p.country} color={game.countryColors.get(p.country)!} w={16} h={11} />
          <span class={'small ' + (p.online ? '' : 'k')}>{p.name}</span>
        </span>
      ))}
      {game.isHost && <button class="mini ml" title="Начать новую партию — все вернутся в лобби" onClick={() => { askThen('Начать новую партию? Текущая будет потеряна.', () => { game.lanReset(); }, { ok: 'Начать заново' }); }}>Новая игра</button>}
    </div>
  );
}

/** Список сохранений (главное меню — одиночная игра; лобби — загрузка для LAN) */
function SaveList({ game, mode }: { game: Game; mode: 'single' | 'lan' }) {
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);
  const saves = listSaves();
  const pick = (sv: SaveGame) => (mode === 'single' ? game.loadSingle(sv) : game.lanLoad(sv));
  const fromFile = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { pick(await readSaveFile(f)); } catch (err) { game.toast(String((err as Error).message ?? err), 'bad'); }
  };
  if (!open) return <button class="btn" onClick={() => setOpen(true)}>{mode === 'single' ? 'Загрузить игру' : 'Загрузить сохранение'}</button>;
  return (
    <div class="saves">
      {saves.length === 0 && <div class="k small">Сохранений в этом браузере пока нет.</div>}
      {saves.map((sl) => {
        const t = saveTitle(sl.save);
        return (
          <div class="save-row">
            <button class="save-load grow" onClick={() => pick(sl.save)} title="Загрузить">
              <b>{t.name}</b><span class="k small">{t.year} · {t.when}</span>
            </button>
            <button class="mini" title="Скачать файлом" onClick={() => downloadSave(sl.save)}>↓</button>
            <button class="mini" title="Удалить" onClick={() => { deleteSave(sl.id); force((x) => x + 1); }}>×</button>
          </div>
        );
      })}
      <label class="btn file">Из файла…<input type="file" accept=".json,application/json" onChange={fromFile} /></label>
    </div>
  );
}

/** Громкость: общая, эффекты, музыка; «Без звука» (клавиша M). Настройки хранятся в браузере. */
function SoundBlock() {
  const [st, setSt] = useState<SoundSettings>(sound.settings);
  const upd = (patch: Partial<SoundSettings>) => { sound.set(patch); setSt({ ...sound.settings }); if (patch.sfx !== undefined || patch.master !== undefined) sound.play('click'); };
  const slider = (label: string, key: 'master' | 'sfx' | 'music', hint?: string) => (
    <label class="row gap vol" title={hint}>
      <span class="k small vol-l">{label}</span>
      <input type="range" min={0} max={100} step={5} value={Math.round(st[key] * 100)} disabled={st.muted}
        onInput={(e) => upd({ [key]: Number((e.target as HTMLInputElement).value) / 100 })} />
      <span class="small num vol-v">{Math.round(st[key] * 100)}%</span>
    </label>
  );
  return (
    <>
      <div class="row gap"><span class="k small grow">Звук</span>
        <button class={'mini' + (st.muted ? ' on' : '')} title="Клавиша M" onClick={() => upd({ muted: !st.muted })}>{st.muted ? 'Звук выключен' : 'Без звука'}</button></div>
      {slider('Общая', 'master')}
      {slider('Эффекты', 'sfx')}
      {slider('Музыка', 'music', sound.tracks.length ? undefined : 'Музыки пока нет — она появится, когда будут готовы треки')}
      {sound.tracks.length > 0 && <MusicList off={st.musicOff ?? []} onToggle={(file) => {
        const off = new Set(st.musicOff ?? []);
        if (off.has(file)) off.delete(file); else off.add(file);
        upd({ musicOff: [...off] });
      }} />}
    </>
  );
}

const ERA_SHORT = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
/** Список треков (просьба 2026-12-12): прослушать и отключить ненужные — отключённые не играют в игре */
function MusicList({ off, onToggle }: { off: string[]; onToggle: (file: string) => void }) {
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => sound.music.onChange(() => tick((x) => x + 1)), []);
  const playing = sound.music.playing;
  const on = sound.tracks.length - sound.tracks.filter((t) => off.includes(t.file)).length;
  return (
    <div class="music-list">
      <button class="mini" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Треки · играют {on} из {sound.tracks.length}</button>
      {open && (
        <div class="music-rows">
          {sound.tracks.map((t) => {
            const isOn = !off.includes(t.file), now = playing === t.file;
            return (
              <div class={'music-row' + (isOn ? '' : ' off') + (now ? ' now' : '')}>
                <button class="mini music-play" title={now ? 'Остановить' : 'Прослушать'} aria-label={now ? 'Остановить' : 'Прослушать'}
                  onClick={() => (now ? sound.music.stopNow() : sound.music.preview(t.file))}>{now ? '■' : '▶'}</button>
                <span class="grow music-t">{t.title ?? t.file}</span>
                <span class="k small" title="Эпохи и настроение">{t.eras.map((e) => ERA_SHORT[e]).join(', ')} · {t.mood === 'war' ? 'война' : 'мир'}</span>
                <label class="music-on" title={isOn ? 'Играет в игре — снимите, чтобы отключить' : 'Отключён — не играет в игре'}>
                  <input type="checkbox" checked={isOn} onChange={() => onToggle(t.file)} />
                </label>
              </div>
            );
          })}
          {on === 0 && <div class="k small">Все треки отключены — музыки в игре не будет.</div>}
          {(sound.settings.muted || sound.settings.music <= 0) && <div class="k small">Музыка выключена ползунком или «Без звука» — прослушать не получится.</div>}
        </div>
      )}
    </div>
  );
}

/** Меню во время игры */
function GameMenu({ game, snap }: { game: Game; snap: Snapshot }) {
  const s = useStore(game.store);
  const canSave = s.mode === 'single' || game.isHost;
  const [name, setName] = useState(`${game.shortName(s.player ?? '')}, ${snap.year < 0 ? `${-snap.year} г. до н.э.` : `${snap.year} г.`}`);
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="h">Меню</span><button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <div class="k small">Сохранить игру</div>
          {canSave ? (
            <div class="row gap">
              <input class="inp grow" value={name} maxLength={40} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
              <button class="btn-red" onClick={() => game.saveGame(name.trim() || 'Сохранение')}>Сохранить</button>
            </div>
          ) : <div class="k small">Сохраняет хост.</div>}
          {s.lastSave && <button class="btn" onClick={() => downloadSave(s.lastSave!)}>Скачать последнее сохранение файлом</button>}
          {s.mode === 'single' && <SaveList game={game} mode="single" />}
          {s.mode === 'lan' && <div class="k small">Загрузить сохранение в сетевой игре: «Новая игра» → в лобби «Загрузить сохранение».</div>}
          <div class="sep" />
          <div class="k small">Размер интерфейса</div>
          <div class="row gap">
            {[1, 1.2, 1.4, 1.6].map((v) => <button class={'mini' + (Math.abs(s.uiScale - v) < 0.01 ? ' on' : '')} onClick={() => game.setUiScale(v)}>{Math.round(v * 100)}%</button>)}
          </div>
          {fitScale(s.uiScale) < s.uiScale && <div class="k small">Окно небольшое — сейчас {Math.round(fitScale(s.uiScale) * 100)}%, чтобы панели помещались.</div>}
          <div class="k small">Модели на карте</div>
          <div class="row gap">
            <button class={'mini' + (s.models ? ' on' : '')} onClick={() => game.setModels(true)}>Показывать</button>
            <button class={'mini' + (!s.models ? ' on' : '')} onClick={() => game.setModels(false)}>Только плашки</button>
          </div>
          <div class="sep" />
          <ControlsBlock game={game} />
          <div class="sep" />
          <SoundBlock />
          <div class="sep" />
          <button class="btn" onClick={() => { askThen('Выйти в главное меню? Несохранённый прогресс одиночной игры пропадёт.', () => { location.reload(); }, { ok: 'Выйти в меню' }); }}>В главное меню</button>
        </div>
      </div>
    </div>
  );
}
