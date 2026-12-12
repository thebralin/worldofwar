// Окно «Наука» — дерево технологий в духе Civilization: эпохи слева направо, ветки — горизонтальные полосы,
// у каждой технологии иконка, связи «требуется» — линии-уголки. Стиль D: квадратные узлы, без свечений.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Game } from '../game/Game';
import { BRANCHES, BRANCH_RU, ERA_REQUIRED, ERA_ROMAN, MAX_ERA, TECHS, TECH_BY_ID, techCost, type Branch, type TechDef } from '../data/tech';
import { ERA_NAMES } from '../data/config';
import type { CountryState, Snapshot } from '../data/types';
import { Icon } from './Icons';

const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');

// ---- размеры раскладки (px) ----
const NODE_W = 188, NODE_H = 58;
const COL_GAP = 40;          // между колонками (здесь идут линии связей)
const ROW_GAP = 8;
const LANE_ROWS = 2;         // рядов узлов в полосе ветки; лишние уходят в следующую колонку
const LANE_PAD = 10;
const ERA_GAP = 24;          // доп. промежуток между эпохами
const HEAD_H = 46;           // заголовки эпох
const LABEL_W = 34;          // слева — подписи веток (вертикально)
const LANE_H = LANE_ROWS * (NODE_H + ROW_GAP) - ROW_GAP + LANE_PAD * 2;

/** Цвет ветки (палитра ART_DIRECTION: люди, золото, наука, производство) */
export const BRANCH_COLOR: Record<Branch, string> = { military: '#e8a09a', economy: '#e7c25a', society: '#b99cf0', state: '#8cb4e8' };
const BRANCH_ICON: Record<Branch, string> = { military: 'sword', economy: 'coins', society: 'book', state: 'crown' };

/** Иконка технологии (нет в списке — иконка ветки) */
const TECH_ICON: Record<string, string> = {
  phalanx: 'shield', horsemanship: 'horse', siegecraft: 'cat', camps: 'tent', coinage: 'gold', crafts: 'hammer', city_planning: 'city',
  irrigation: 'drop', trade: 'anchor', writing: 'book', masonry: 'wall', philosophy: 'temple', statehood: 'men', chiefdom: 'crown',
  bureaucracy: 'scroll', law: 'scales', diplomacy: 'hand',
  galleys: 'ship', plate: 'helmet', chivalry: 'horse', trebuchet: 'cat', guilds: 'gear', banking: 'coins', monasteries: 'book',
  castles: 'castle', feudalism: 'banner', heredity: 'crown',
  gunpowder: 'flame', cannons: 'cannon', cuirassiers: 'horse', bastions: 'star', manufactory: 'prod', jointstock: 'chart',
  printing: 'book', medicine: 'cross', absolutism: 'crown', standing_army: 'sword', colonization: 'banner', galleons: 'ship',
  rifles: 'rifle', carbines: 'horse', rifled_artillery: 'cannon', railways: 'train', steam: 'factory', steamships: 'ship',
  education: 'cap', urbanization: 'city', conscription: 'men', nationalism: 'banner', ironclads: 'ship', constitution: 'scroll',
  machineguns: 'rifle', tanks: 'tank', aviation: 'plane', trenches: 'wall', assembly: 'gear', electricity: 'bolt',
  research_inst: 'flask', radio: 'radio', total_war: 'men', motorization: 'truck', dreadnoughts: 'ship',
  mechanized: 'truck', composite: 'tank', missiles: 'rocket', satellites: 'satellite', computers: 'monitor', globalization: 'globe',
  healthcare: 'cross', missile_fleet: 'ship', professional: 'shield', airborne: 'para', nuclear: 'atom',
};

type State = 'done' | 'current' | 'available' | 'locked' | 'future';
function techState(c: CountryState, t: TechDef): State {
  if (c.techs.includes(t.id)) return 'done';
  if (c.research === t.id) return 'current';
  if (t.era > c.era) return 'future';
  return (t.req ?? []).every((r) => c.techs.includes(r)) ? 'available' : 'locked';
}

interface Layout {
  pos: Map<string, { x: number; y: number }>;
  eras: { era: number; x: number; w: number }[];
  width: number;
  height: number;
}

/**
 * Раскладка: внутри эпохи технология встаёт в колонку правее своих требований; в полосе ветки — до LANE_ROWS рядов,
 * если ряды заняты — в следующую колонку. Считается один раз (дерево не меняется).
 */
function buildLayout(): Layout {
  const pos = new Map<string, { x: number; y: number }>();
  const eras: Layout['eras'] = [];
  const laneTop = (b: Branch) => HEAD_H + BRANCHES.indexOf(b) * LANE_H + LANE_PAD;
  let x0 = LABEL_W + 12;
  for (let e = 1; e <= MAX_ERA; e++) {
    const techs = TECHS.filter((t) => t.era === e);
    const col = new Map<string, number>();
    const used = new Set<string>(); // «ветка:колонка:ряд»
    let maxCol = 0;
    // по порядку зависимостей: сначала те, чьи требования уже расставлены
    const left = [...techs];
    for (let guard = 0; left.length && guard < 500; guard++) {
      const i = left.findIndex((t) => (t.req ?? []).every((r) => TECH_BY_ID.get(r)?.era !== e || col.has(r)));
      const t = left.splice(i < 0 ? 0 : i, 1)[0];
      let c = Math.max(0, ...(t.req ?? []).filter((r) => col.has(r)).map((r) => col.get(r)! + 1));
      for (;;) {
        const row = [...Array(LANE_ROWS).keys()].find((r) => !used.has(`${t.branch}:${c}:${r}`));
        if (row !== undefined) {
          used.add(`${t.branch}:${c}:${row}`);
          col.set(t.id, c);
          maxCol = Math.max(maxCol, c);
          pos.set(t.id, { x: x0 + c * (NODE_W + COL_GAP), y: laneTop(t.branch) + row * (NODE_H + ROW_GAP) });
          break;
        }
        c++;
      }
    }
    const w = (maxCol + 1) * (NODE_W + COL_GAP) - COL_GAP;
    eras.push({ era: e, x: x0, w });
    x0 += w + COL_GAP + ERA_GAP;
  }
  return { pos, eras, width: x0, height: HEAD_H + BRANCHES.length * LANE_H };
}
const LAYOUT = buildLayout();

export function TechWindow({ game, snap }: { game: Game; snap: Snapshot }) {
  const me = game.store.get().player!;
  const c = snap.countries[me];
  const scroller = useRef<HTMLDivElement>(null);
  // «Доступно сейчас» — короткий список вместо поиска по дереву; на телефоне открывается первым (AI/MOBILE.md)
  const [view, setView] = useState<'tree' | 'list'>(game.store.get().touch ? 'list' : 'tree');
  const avail = TECHS.filter((t) => techState(c, t) === 'available').sort((a, b) => techCost(a, c.provinces) - techCost(b, c.provinces));
  const cur = c.research ? TECH_BY_ID.get(c.research) : null;
  const curCost = cur ? techCost(cur, c.provinces) : 0;
  const doneThisEra = c.techs.filter((id) => TECH_BY_ID.get(id)?.era === c.era).length;
  const need = ERA_REQUIRED[c.era];
  const scrollToEra = (e: number) => {
    const el = scroller.current, er = LAYOUT.eras.find((x) => x.era === e);
    if (el && er) el.scrollLeft = Math.max(0, er.x - LABEL_W - 20);
  };
  // при открытии — к текущей эпохе
  useEffect(() => { if (view === 'tree') scrollToEra(c.era); }, [view]);
  const years = cur && c.income.science > 0 ? Math.max(0, (curCost - c.science) / c.income.science) : null;
  // очередь исследований (просьба 2026-12-12): клик — в очередь (с предпосылками), Shift+клик — изучать сразу
  const queue = c.researchQueue ?? [];
  const qIndex = new Map(queue.map((id, i) => [id, i + 1]));
  const pick = (t: TechDef, now: boolean) => {
    if (qIndex.has(t.id)) { game.unqueueTech(t.id); return; }
    if (now || (!c.research && techState(c, t) === 'available')) game.research(t.id); else game.queueTech(t.id);
  };
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide tech-modal" onClick={(e) => e.stopPropagation()}>
        <div class="bar">
          <span class="h">Наука · эпоха {ERA_ROMAN[c.era]}: {ERA_NAMES[c.era]}</span>
          <span class="row gap">
            <span class="small k">{fmt(c.science)} науки · +{c.income.science.toFixed(1)} в год</span>
            <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button>
          </span>
        </div>
        <div class="tech-top">
          {cur ? (
            <div class="tech-cur">
              <span class="tn-icon" style={{ borderColor: BRANCH_COLOR[cur.branch] }}><Icon name={TECH_ICON[cur.id] ?? BRANCH_ICON[cur.branch]} color={BRANCH_COLOR[cur.branch]} size={22} /></span>
              <div class="grow">
                <div class="row gap"><b>{cur.name}</b><span class="k small">{cur.desc}</span></div>
                <div class="tech-curbar"><span style={{ width: `${Math.min(100, (c.science / curCost) * 100)}%` }} /></div>
                <div class="k small">{fmt(Math.min(c.science, curCost))} / {fmt(curCost)}{years !== null ? ` · ≈ ${game.ticksToText(Math.ceil(years * 48))}` : ''}</div>
              </div>
              <button class="mini" onClick={() => game.research(null)}>Отменить</button>
            </div>
          ) : <div class="tech-cur idle"><Icon name="flask" color="#b99cf0" size={20} /><span>{queue.length ? 'Следующее из очереди начнётся, как только станет доступно.' : 'Выберите исследование — нажмите на доступную технологию.'}</span></div>}
          <div class="tech-queue">
            <span class="k small">Очередь{queue.length ? ` · ${queue.length}` : ''}:</span>
            {queue.length === 0 && <span class="k small">пусто — {game.store.get().touch ? 'нажмите' : 'кликните'} на технологию, чтобы добавить её (и всё, что нужно до неё){game.store.get().touch ? '' : '; Shift+клик — изучать сразу'}</span>}
            {queue.map((id, i) => {
              const t = TECH_BY_ID.get(id);
              if (!t) return null;
              const wait = t.era > c.era ? ` (эпоха ${ERA_ROMAN[t.era]})` : '';
              return (
                <span class="tq-chip" style={{ borderColor: BRANCH_COLOR[t.branch] }} title={t.desc + (wait ? `\nЖдёт эпохи «${ERA_NAMES[t.era]}»` : '')}>
                  <b>{i + 1}</b> {t.name}{wait}
                  {i > 0 && <button class="tq-btn" aria-label="Раньше" title="Раньше" onClick={() => { const q = [...queue]; [q[i - 1], q[i]] = [q[i], q[i - 1]]; game.setResearchQueue(q); }}>‹</button>}
                  <button class="tq-btn" aria-label="Убрать" title="Убрать из очереди" onClick={() => game.unqueueTech(id)}>×</button>
                </span>
              );
            })}
            {queue.length > 1 && <button class="mini" onClick={() => game.setResearchQueue([])}>Очистить</button>}
          </div>
          <div class="tech-eras">
            <button class={'mini' + (view === 'list' ? ' on' : '')} onClick={() => setView('list')}>Доступно сейчас · {avail.length}</button>
            <button class={'mini' + (view === 'tree' ? ' on' : '')} onClick={() => setView('tree')}>Дерево</button>
            <span class="tech-sep" />
            {view === 'tree' && LAYOUT.eras.map((er) => (
              <button class={'mini' + (er.era === c.era ? ' on' : '') + (er.era > c.era ? ' future' : '')} onClick={() => scrollToEra(er.era)}>{ERA_ROMAN[er.era]} · {ERA_NAMES[er.era]}</button>
            ))}
            <span class="k small ml-auto">{need && c.era < MAX_ERA ? `До эпохи «${ERA_NAMES[c.era + 1]}»: ${doneThisEra} из ${need}` : 'Последняя эпоха'}</span>
          </div>
        </div>
        {view === 'list' && (
          <div class="tech-list">
            {avail.length === 0 && <div class="k small">Сейчас изучать нечего: всё доступное изучено или идёт. Следующие технологии откроются с новой эпохой.</div>}
            {avail.map((t) => {
              const cost = techCost(t, c.provinces), color = BRANCH_COLOR[t.branch];
              const yrs = c.income.science > 0 ? Math.max(0, (cost - c.science) / c.income.science) : null;
              return (
                <div class="tech-row">
                  <span class="tn-icon" style={{ borderColor: color }}><Icon name={TECH_ICON[t.id] ?? BRANCH_ICON[t.branch]} color={color} size={20} /></span>
                  <div class="grow">
                    <div class="row gap"><b>{t.name}</b><span class="small" style={{ color }}>{BRANCH_RU[t.branch]}</span></div>
                    <div class="k small">{t.desc}</div>
                  </div>
                  <span class="k small tech-row-cost">{fmt(cost)} науки{yrs !== null ? ` · ≈ ${game.ticksToText(Math.ceil(yrs * 48))}` : ''}</span>
                  <button class="mini" disabled={qIndex.has(t.id)} onClick={() => game.queueTech(t.id)}>{qIndex.has(t.id) ? `В очереди: ${qIndex.get(t.id)}` : 'В очередь'}</button>
                  <button class="mini accent-btn" onClick={() => game.research(t.id)}>Изучать</button>
                </div>
              );
            })}
          </div>
        )}
        <div class="tech-scroll" ref={scroller} style={view === 'list' ? { display: 'none' } : undefined}>
          <div class="tech-canvas" style={{ width: `${LAYOUT.width}px`, height: `${LAYOUT.height}px` }}>
            {/* фон эпох и заголовки */}
            {LAYOUT.eras.map((er) => {
              const n = c.techs.filter((id) => TECH_BY_ID.get(id)?.era === er.era).length;
              const total = TECHS.filter((t) => t.era === er.era).length;
              return (
                <div class={'tech-era' + (er.era > c.era ? ' future' : '') + (er.era === c.era ? ' now' : '')}
                  style={{ left: `${er.x - COL_GAP / 2}px`, width: `${er.w + COL_GAP}px`, height: `${LAYOUT.height}px` }}>
                  <div class="tech-era-h"><b>{ERA_ROMAN[er.era]} · {ERA_NAMES[er.era].toUpperCase()}</b><span class="k small">{n}/{total}</span></div>
                </div>
              );
            })}
            {/* полосы веток */}
            {BRANCHES.map((b, i) => (
              <div class="tech-lane" style={{ top: `${HEAD_H + i * LANE_H}px`, height: `${LANE_H}px`, width: `${LAYOUT.width}px` }}>
                <div class="tech-lane-label" style={{ color: BRANCH_COLOR[b], width: `${LABEL_W}px`, height: `${LANE_H}px` }}><span>{BRANCH_RU[b].toUpperCase()}</span></div>
              </div>
            ))}
            {/* связи «требуется» */}
            <svg class="tech-links" width={LAYOUT.width} height={LAYOUT.height}>
              {TECHS.flatMap((t) => (t.req ?? []).map((r) => {
                const a = LAYOUT.pos.get(r), b = LAYOUT.pos.get(t.id);
                if (!a || !b) return null;
                const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2, mx = x2 - COL_GAP / 2;
                const have = c.techs.includes(r);
                const col = have && c.techs.includes(t.id) ? 'rgba(126,231,135,0.55)' : have ? 'rgba(255,211,77,0.8)' : 'rgba(255,255,255,0.18)';
                return <path d={`M${x1} ${y1}H${mx}V${y2}H${x2}`} fill="none" stroke={col} stroke-width={have ? 2 : 1.5} />;
              }))}
            </svg>
            {/* узлы */}
            {TECHS.map((t) => {
              const p = LAYOUT.pos.get(t.id)!;
              const st = techState(c, t);
              const cost = techCost(t, c.provinces);
              const reqs = (t.req ?? []).filter((r) => !c.techs.includes(r)).map((r) => TECH_BY_ID.get(r)?.name).join(', ');
              const qn = qIndex.get(t.id);
              const click = st === 'current' ? () => game.research(null) : st === 'done' ? undefined : (e: MouseEvent) => pick(t, e.shiftKey && st === 'available');
              const color = BRANCH_COLOR[t.branch];
              const tip = `${t.name}\n${t.desc}\n${st === 'done' ? 'Изучено' : `${fmt(cost)} науки`}${st === 'locked' ? `\nСначала: ${reqs}` : ''}${st === 'future' ? `\nОткроется в эпоху «${ERA_NAMES[t.era]}»` : ''}${st === 'current' ? '\nНажмите, чтобы отменить' : qn ? `\nВ очереди: ${qn} — нажмите, чтобы убрать` : st !== 'done' ? (st === 'available' && !c.research ? '\nНажмите — изучать' : '\nНажмите — в очередь (с тем, что нужно до неё); Shift+клик — изучать сразу') : ''}`;
              return (
                <button class={'tn ' + st + (qn ? ' queued' : '')} style={{ left: `${p.x}px`, top: `${p.y}px`, width: `${NODE_W}px`, height: `${NODE_H}px` }}
                  disabled={!click} onClick={click} title={tip}>
                  <span class="tn-icon" style={{ borderColor: st === 'done' || st === 'current' || st === 'available' ? color : 'rgba(255,255,255,0.2)' }}>
                    <Icon name={TECH_ICON[t.id] ?? BRANCH_ICON[t.branch]} color={st === 'locked' || st === 'future' ? '#6b7580' : color} size={22} />
                    {st === 'done' && <span class="tn-badge ok"><Icon name="check" size={10} width={3} color="#111" /></span>}
                    {(st === 'locked' || st === 'future') && <span class="tn-badge"><Icon name="lock" size={10} width={2.4} color="#9aa4ae" /></span>}
                  </span>
                  <span class="tn-text">
                    <span class="tn-name">{t.name}</span>
                    <span class="tn-desc">{t.desc}</span>
                  </span>
                  {st !== 'done' && <span class="tn-cost">{fmt(cost)}</span>}
                  {qn && <span class="tn-q">{qn}</span>}
                  {st === 'current' && <span class="tn-bar"><span style={{ width: `${Math.min(100, (c.science / cost) * 100)}%` }} /></span>}
                </button>
              );
            })}
          </div>
        </div>
        <div class="k small tech-foot-note">Наука копится всегда; изучение завершается, когда накоплено достаточно. Победы в боях ускоряют военные технологии. Большим странам наука даётся дороже. {game.store.get().touch ? 'Удержание на технологии — подробности.' : 'Наведите на технологию — подробности.'}</div>
      </div>
    </div>
  );
}
