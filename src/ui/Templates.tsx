// Шаблоны дивизий (решение 2026-11-24, плейтест 4, по мотивам HOI4): окно-редактор, найм дивизии в городе,
// выбор шаблона пополнения у армии. Симуляция — sim/templates.ts.
import { useState } from 'preact/hooks';
import { askThen } from './Confirm';
import type { Game } from '../game/Game';
import { UNIT_CLASSES, type CountryState, type DivTemplate, type Snapshot, type UnitClass } from '../data/types';
import { BRANCHES, COMBAT, branchBlock, FRONT, GENERATIONS, MOUNTED, SUPPORT, UNIT_CLASS_RU, UNIT_ICON, fillClasses, genStats, hasTrait, recruitOffer, sumMen } from '../data/units';
import { PER_UNIT, TEMPLATE, TEMPLATE_PRESETS } from '../data/templates';
import { combatWidth } from '../sim/battle';
import { EXH } from '../sim/exhaustion';
import { Icon } from './Icons';

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

/** Цена дивизии и сводка (на стороне интерфейса — по ценам найма страны) */
export function divisionInfo(c: CountryState, units: Record<UnitClass, number>) {
  let gold = 0, production = 0, manpower = 0, upkeep = 0, attack = 0, defW = 0, men = 0, train = 0;
  for (const k of UNIT_CLASSES) {
    const n = units[k];
    if (!n) continue;
    const offer = recruitOffer(k, c.gens[k], c.resources);
    const def = offer?.def ?? GENERATIONS[k][0];
    const cost = offer?.cost ?? def.cost;
    const st = genStats(k, offer?.gen ?? 1);
    gold += cost.gold * n; production += cost.production * n; manpower += cost.manpower * n; upkeep += st.upkeep * n;
    const m = n * PER_UNIT[k];
    attack += m * st.attack * (hasTrait(k, 'mounted') ? 1 + COMBAT.cavOpenBonus / 2 : 1); defW += m * st.defense; men += m;
    train = Math.max(train, def.trainTicks);
  }
  const total = sumMen(units);
  const foot = FRONT.filter((k) => !MOUNTED.includes(k)).reduce((s, k) => s + units[k] * PER_UNIT[k], 0);
  const mixed = sumMen(units, MOUNTED) > 0 && sumMen(units, SUPPORT) > 0 && foot >= men * 0.5;
  return { gold, production, manpower, upkeep, attack: attack * (mixed ? 1 + COMBAT.mixedBonus : 1), defense: men ? defW / men : 0, men, train, total, mixed,
    front: FRONT.reduce((s, k) => s + units[k] * PER_UNIT[k], 0) };
}

/** Окно «Шаблоны дивизий» */
export function TemplatesWindow({ game, snap, me }: { game: Game; snap: Snapshot; me: string }) {
  const c = snap.countries[me];
  const mine = snap.templates.filter((t) => t.owner === me);
  const [sel, setSel] = useState<number | null>(mine[0]?.id ?? null);
  const cur = mine.find((t) => t.id === sel);
  const [draft, setDraft] = useState<{ id?: number; name: string; units: Record<UnitClass, number> }>(
    cur ? { id: cur.id, name: cur.name, units: { ...cur.units } } : { name: 'Новая дивизия', units: fillClasses({ inf: 6, cav: 2, ranged: 2 }, 0) });
  const pick = (t: DivTemplate | null) => {
    setSel(t?.id ?? null);
    setDraft(t ? { id: t.id, name: t.name, units: { ...t.units } } : { name: 'Новая дивизия', units: fillClasses({ inf: 6, cav: 2, ranged: 2 }, 0) });
  };
  const setUnits = (k: UnitClass, v: number) => setDraft({ ...draft, units: { ...draft.units, [k]: Math.max(0, Math.min(TEMPLATE.maxUnits, v)) } });
  const info = divisionInfo(c, draft.units);
  const width = combatWidth('plains', c.era);
  const save = () => {
    game.cmd((m) => ({ type: 'saveTemplate', country: m, template: draft }));
    if (!draft.id) setTimeout(() => { const t = game.store.get().snapshot?.templates.filter((x) => x.owner === me).at(-1); if (t) pick(t); }, 200);
  };
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide" onClick={(e) => e.stopPropagation()}>
        <div class="bar">
          <span class="h">Шаблоны дивизий</span>
          <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button>
        </div>
        <div class="body tpl">
          <div class="tpl-list">
            {mine.map((t) => (
              <button class={'tpl-item' + (t.id === sel ? ' on' : '')} onClick={() => pick(t)}>
                <b>{t.name}</b><span class="small k">{UNIT_CLASSES.map((k) => `${t.units[k]} ${BRANCHES[k].abbr}`).join(' · ')}</span>
              </button>
            ))}
            <button class={'tpl-item' + (sel === null ? ' on' : '')} onClick={() => pick(null)}><b>+ Новый шаблон</b></button>
            {mine.length === 0 && (
              <div class="col gap">
                <span class="k small">Или готовый:</span>
                {TEMPLATE_PRESETS.map((p) => <button class="mini" onClick={() => game.cmd((m) => ({ type: 'saveTemplate', country: m, template: p }))}>{p.name}</button>)}
              </div>
            )}
          </div>
          <div class="tpl-edit">
            <input class="inp" value={draft.name} maxLength={40} onInput={(e) => setDraft({ ...draft, name: (e.target as HTMLInputElement).value })} />
            {UNIT_CLASSES.filter((k) => !branchBlock(k, c.gens) || draft.units[k] > 0).map((k) => (
              <div class="row gap tpl-row" title={BRANCHES[k].hint + (branchBlock(k, c.gens) ? `\n${branchBlock(k, c.gens)}` : '')}>
                <Icon name={UNIT_ICON[k]} size={16} />
                <span class="grow">{UNIT_CLASS_RU[k]} <span class="k small">({PER_UNIT[k]} чел. в отряде)</span></span>
                <button class="mini" onClick={() => setUnits(k, draft.units[k] - 1)}>−</button>
                <b class="tpl-n">{draft.units[k]}</b>
                <button class="mini" onClick={() => setUnits(k, draft.units[k] + 1)}>+</button>
              </div>
            ))}
            <div class="tpl-sum small">
              <div>Людей: <b>{fmt(info.men)}</b> · первая линия {fmt(info.front)} (ширина боя на равнине сейчас ≈ {fmt(width)})</div>
              <div>Цена: <b>{fmt(info.gold)}</b> золота · {fmt(info.production)} производства · {fmt(info.manpower)} чел. · содержание {fmt(info.upkeep)}/год</div>
              <div>Сила: атака {fmt(info.attack / 1000)} · защита {info.defense.toFixed(2)} на человека{info.mixed ? ' · смешанная +10%' : ''}</div>
              {UNIT_CLASSES.filter((k) => draft.units[k] > 0 && (branchBlock(k, c.gens) || !recruitOffer(k, c.gens[k], c.resources))).map((k) => (
                <div class="neg">{UNIT_CLASS_RU[k]} сейчас не нанять: {branchBlock(k, c.gens) ?? 'нет нужного ресурса'} — такую дивизию не нанять, пока это не изменится</div>
              ))}
            </div>
            <div class="row gap">
              <button class="btn good" disabled={info.total === 0} onClick={save}>{draft.id ? 'Сохранить' : 'Создать шаблон'}</button>
              {draft.id && <button class="btn" onClick={() => { askThen(`Удалить шаблон «${draft.name}»? Армии перестанут по нему пополняться.`, () => { game.cmd((m) => ({ type: 'deleteTemplate', country: m, id: draft.id! })); pick(null); }, { ok: 'Удалить' }); }}>Удалить</button>}
            </div>
            <div class="tpl-help small k">
              <b>Как считается бой.</b> Одновременно сражается не больше <b>ширины боя</b> людей первой линии (пехота + конница): на равнине больше, в лесу, холмах и особенно в горах — меньше, с эпохой ширина растёт. Остальные — резерв: принимают потери и держат мораль, но урона не наносят. Поэтому одна огромная армия больше не давит всех — выгоднее несколько армий на разных направлениях.
              <br /><b>Пехота</b> — дешёвая основа, лучшая защита. <b>Конница</b> — сильная атака (+20% на равнине, в степи, пустыне) и <b>фланг</b>: если наша линия шире вражеской, конница бьёт ещё на 30% сильнее; защита слабая. <b>Дальний удар</b> стоит во второй линии (места не занимает, до половины ширины), несёт вдвое меньше потерь и ускоряет осады. Есть конница, вторая линия и пеших не меньше половины — <b>смешанная армия +10%</b> к атаке.
              <br /><b>Копья/ПТ</b> (противодействие) — против конницы, а позже танков: чем больше у врага подвижных войск, тем они сильнее, и натиск конницы о них ломается; против пехоты слабее пехоты. <b>Лучники</b> — дешёвая вторая линия древности и средневековья, в осаде не помогают; с порохом уходят (перевооружение переводит их в пехоту). <b>Горные войска</b> (технология) — сильнее в холмах и горах и не вязнут там на марше.
              <br /><b>Снабжение:</b> провинция кормит ограниченное число солдат; на чужой земле и вдали от своих меньше. Сверх лимита армия теряет людей и мораль — держите дивизии по провинциям, а не одной кучей.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Найм дивизии в панели города */
export function DivisionRecruit({ game, snap, pid, me }: { game: Game; snap: Snapshot; pid: number; me: string }) {
  const c = snap.countries[me];
  const mine = snap.templates.filter((t) => t.owner === me);
  const [sel, setSel] = useState<number>(0);
  const t = mine.find((x) => x.id === sel) ?? mine[0];
  if (!t) return (
    <div class="row gap"><span class="k small grow">Дивизии по шаблону (как в HOI4)</span><button class="mini" onClick={() => game.openModal({ kind: 'templates' })}>Шаблоны…</button></div>
  );
  const info = divisionInfo(c, t.units);
  // класс, который сейчас не нанять (нет ресурса или ветка ещё/уже недоступна): дивизия нанимается только целиком
  const noClass = UNIT_CLASSES.find((k) => t.units[k] > 0 && (branchBlock(k, c.gens) || !recruitOffer(k, c.gens[k], c.resources)));
  const mul = c.mobilized ? EXH.mob.costMul : 1;
  const ok = !noClass && c.gold >= info.gold * mul && c.production >= info.production * mul && c.manpower >= info.manpower;
  return (
    <div class="col gap div-recruit">
      <div class="row gap">
        <span class="k small">Дивизия:</span>
        <select class="sb-sel wide grow" value={t.id} onChange={(e) => setSel(Number((e.target as HTMLSelectElement).value))}>
          {mine.map((x) => <option value={x.id}>{x.name} ({UNIT_CLASSES.map((k) => x.units[k]).join('/')})</option>)}
        </select>
        <button class="mini" title="Редактор шаблонов" onClick={() => game.openModal({ kind: 'templates' })}>Шаблоны…</button>
      </div>
      <button class="unit-btn" disabled={!ok} title="Все отряды шаблона ставятся в обучение и соберутся в одну армию; потом она сама пополняется до шаблона"
        onClick={() => game.cmd((m) => ({ type: 'recruitDivision', country: m, province: pid, template: t.id }))}>
        <Icon name="sword" size={16} /><span>Нанять «{t.name}»</span>
        <span class={'cost' + (ok ? '' : ' neg')}>{fmt(info.gold * mul)}з · {fmt(info.production * mul)}п · {fmt(info.men)} чел.</span>
      </button>
      {noClass && <div class="small neg">{UNIT_CLASS_RU[noClass]}: {branchBlock(noClass, c.gens) ?? 'нет нужного ресурса'} — дивизия нанимается только целиком</div>}
    </div>
  );
}

/** Шаблон пополнения в панели армии */
export function ArmyTemplate({ game, snap, armyId, me }: { game: Game; snap: Snapshot; armyId: number; me: string }) {
  const a = snap.armies.find((x) => x.id === armyId);
  const mine = snap.templates.filter((t) => t.owner === me);
  if (!a || a.owner !== me || !mine.length) return null;
  const t = mine.find((x) => x.id === a.template);
  const missing = t ? UNIT_CLASSES.reduce((s, k) => s + Math.max(0, t.units[k] - a.men[k] / PER_UNIT[k]), 0) : 0;
  return (
    <div class="row gap small">
      <span class="k">Пополнять по шаблону:</span>
      <select class="sb-sel wide grow" value={a.template ?? ''} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; game.cmd((m) => ({ type: 'setArmyTemplate', country: m, army: armyId, template: v ? Number(v) : null })); }}>
        <option value="">— нет —</option>
        {mine.map((x) => <option value={x.id}>{x.name}</option>)}
      </select>
      {t && missing >= 0.1 && <span class="warn" title="Пополняется по отряду каждого класса раз в четверть года, пока стоит на своей земле или рядом">−{missing.toFixed(1)} отр.</span>}
    </div>
  );
}
