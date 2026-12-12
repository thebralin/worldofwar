// Окно «Власть» (переделано 2026-12-08): выборы внутри окна (раньше выскакивали отдельным окном посреди игры),
// легитимность с причинами изменения и кнопкой «Укрепить власть», правитель, наследник, что даёт власть,
// смена формы правления карточками.
import type { Game } from '../game/Game';
import { askThen } from './Confirm';
import { ARCHETYPES, FOCUS, GOV, RULER, TRAITS, bolsterCost, bolsterWait, deathChance, hasPerson, legitimacyTrend, type GovForm, type HeirFocus } from '../data/rulers';
import { MOD_COUNT, MOD_RU, type Mods } from '../data/tech';
import type { CountryState, Ruler, Snapshot } from '../data/types';
import { govMods } from '../sim/rulers';
import { Icon } from './Icons';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const sgn = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 10) / 10).toString().replace('.', ',');
const TPY = 48;
/** «1 год», «3 года», «42 года», «45 лет» */
const yrs = (n: number) => { const a = Math.abs(n) % 100, b = a % 10; return `${n} ${a > 10 && a < 20 ? 'лет' : b === 1 ? 'год' : b >= 2 && b <= 4 ? 'года' : 'лет'}`; };

function Traits({ traits }: { traits: string[] }) {
  return (
    <div class="b-have">
      {traits.map((t) => <span class={'b-chip' + (TRAITS[t]?.good ? '' : ' bad')} title={TRAITS[t]?.desc}>{TRAITS[t]?.name ?? t}</span>)}
    </div>
  );
}

/** «+20% науки», «−25% золота», «+1 мест в столице» */
function modLines(m: Partial<Mods>): { text: string; good: boolean }[] {
  const out: { text: string; good: boolean }[] = [];
  for (const [k, v] of Object.entries(m) as [keyof Mods, number][]) {
    if (!v || Math.abs(v) < 1e-6) continue;
    const good = k === 'upkeep' ? v < 0 : v > 0;
    out.push({ text: MOD_COUNT.includes(k) ? `${sgn(v)} ${MOD_RU[k]}` : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}% ${MOD_RU[k]}`, good });
  }
  return out;
}

export function RulerCard({ r, snap, game }: { r: Ruler; snap: Snapshot; game: Game }) {
  const years = Math.floor((snap.tick - r.since) / TPY);
  const army = r.army ? snap.armies.find((a) => a.id === r.army) ?? null : null;
  const death = deathChance(r);
  return (
    <div class="ruler-card">
      <div class="row gap"><Icon name="crown" color="#e7c25a" size={18} /><b class="h">{r.great ? '★ ' : ''}{r.name}</b>
        {r.dynasty && !r.great && <span class="k small">род {r.dynasty}</span>}<span class="k small ml-auto">{yrs(r.age)} · правит {yrs(years)}</span></div>
      <div class="small"><b>{ARCHETYPES[r.archetype].name}</b> — <span class="k">{ARCHETYPES[r.archetype].desc}</span></div>
      <Traits traits={r.traits} />
      <div class={'small' + (death >= 0.15 ? ' warn-t' : ' k')} title="Растёт с возрастом; черты «Крепкий» и «Болезненный» меняют риск">Риск умереть в этом году: {death < 0.01 ? 'меньше 1%' : pct(death)}</div>
      <div class="small">{army ? <>Лично ведёт армию «{army.name}» <button class="mini ml" onClick={() => game.leadArmy(0)}>Вернуть в столицу</button></>
        : <span class="k">В столице. Выберите армию и нажмите «Возглавить» — бонус к атаке, но правитель может погибнуть.</span>}</div>
    </div>
  );
}

/** Выборы в республике — внутри окна «Власть» */
function Election({ game, snap, me }: { game: Game; snap: Snapshot; me: string }) {
  const e = snap.elections.find((x) => x.country === me);
  if (!e) return null;
  const months = Math.max(0, Math.ceil((e.deadline - snap.tick) / (TPY / 12)));
  return (
    <div class="gov-sec election">
      <div class="row gap"><b>Выборы правителя на {RULER.electionYears} лет</b><span class="k small ml-auto">осталось {months} мес.</span></div>
      <div class="k small">Не выберете вовремя — победит первый кандидат.</div>
      {e.candidates.map((r, i) => (
        <div class="ruler-card">
          <div class="row gap"><b>{r.name}</b><span class="k small">{yrs(r.age)}</span>
            <button class="mini accent-btn ml-auto" onClick={() => game.elect(i)}>Избрать</button></div>
          <div class="small"><b>{ARCHETYPES[r.archetype].name}</b> — <span class="k">{ARCHETYPES[r.archetype].desc}</span></div>
          <Traits traits={r.traits} />
        </div>
      ))}
    </div>
  );
}

function Legitimacy({ game, snap, c }: { game: Game; snap: Snapshot; c: CountryState }) {
  const tr = legitimacyTrend(c, snap.tick, TPY);
  const L = c.legitimacy;
  const unrest = L < RULER.unrest;
  const cost = bolsterCost(c);
  const wait = bolsterWait(c, snap.tick, TPY);
  const why = L >= 100 ? 'легитимность и так полная' : wait > 0 ? `снова можно через ${yrs(Math.ceil(wait / TPY))}` : c.gold < cost ? `не хватает золота (есть ${Math.floor(c.gold)})` : '';
  return (
    <div class="gov-sec">
      <div class="legit">
        <span class="small">Легитимность</span>
        <span class="rc-bar grow"><span style={{ width: `${L}%`, background: unrest ? '#ff7b72' : L < 50 ? '#e7c25a' : '#7ee787' }} /></span>
        <b class={unrest ? 'neg' : ''}>{Math.round(L)}</b>
        <span class={'small ' + (tr.total > 0 ? 'pos' : tr.total < 0 ? 'neg' : 'k')} title="Изменение за год">{tr.total ? `${sgn(tr.total)}/год` : '±0/год'}</span>
      </div>
      {tr.parts.length > 0 && <div class="k small">{tr.parts.map((p, i) => <span>{i ? ' · ' : ''}{p.name} {sgn(p.v)}</span>)}</div>}
      {unrest
        ? <div class="state bad">Смута (ниже {RULER.unrest}): −25% золота и производства, −20% морали; раз в год может отпасть дальняя провинция</div>
        : L < 35 && <div class="small warn-t">Ниже {RULER.unrest} начнётся смута.</div>}
      <div class="row gap">
        <button class={'mini' + (unrest ? ' accent-btn' : '')} disabled={!!why} onClick={() => game.bolster()}
          title={`Дары знати и народу: +${RULER.bolster.legit} легитимности за ${cost} золота (30 + полгода дохода). Не чаще раза в ${RULER.bolster.years} лет.`}>
          Укрепить власть: +{RULER.bolster.legit} за {cost} золота
        </button>
        {why && <span class="k small">{why}</span>}
      </div>
    </div>
  );
}

function Heir({ game, c }: { game: Game; c: CountryState }) {
  const h = c.heir;
  if (!h) return <div class="k small">Наследника пока нет (появляется у правителя 18–60 лет). Если правитель умрёт без наследника, династия сменится, легитимность упадёт на {-RULER.successionNoHeir}.</div>;
  return (
    <div class="ruler-card">
      <div class="row gap"><b>Наследник: {h.name}</b><span class="k small ml-auto">{yrs(h.age)}</span></div>
      <div class="legit" title="От 70% — архетип по направлению воспитания, от 90% — ещё и хорошая черта">
        <span class="small">Воспитание</span>
        <span class="rc-bar grow"><span style={{ width: pct(h.education), background: h.education >= 0.9 ? '#7ee787' : h.education >= 0.7 ? '#e7c25a' : '#8cb4e8' }} /></span>
        <b>{pct(h.education)}</b>
      </div>
      <div class="row gap">
        {(Object.keys(FOCUS) as HeirFocus[]).map((f) => (
          <button class={'mini' + (h.focus === f ? ' on' : '')} title={`Воспитанный наследник станет: ${ARCHETYPES[FOCUS[f].archetype].name}, черта «${TRAITS[FOCUS[f].trait].name}»`}
            onClick={() => game.heirFocus(f)}>{FOCUS[f].name}</button>
        ))}
      </div>
      <div class="k small">От 70% — архетип «{ARCHETYPES[FOCUS[h.focus].archetype].name}», от 90% — ещё черта «{TRAITS[FOCUS[h.focus].trait].name}». Смена направления теряет 30% воспитания.</div>
      <Traits traits={h.traits} />
    </div>
  );
}

export function RulerWindow({ game, snap }: { game: Game; snap: Snapshot }) {
  const me = game.store.get().player!;
  const c = snap.countries[me];
  const g = GOV[c.gov];
  const person = hasPerson(c.gov);
  const canChoose: GovForm[] = c.techs.includes('constitution') ? (['monarchy', 'republic', 'dictatorship'] as GovForm[]).filter((x) => x !== c.gov && (x !== 'monarchy' || c.techs.includes('heredity'))) : [];
  const L = c.legacy;
  const effects = modLines(govMods(c));
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal gov" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="row gap"><Icon name="crown" color="#e7c25a" size={16} /><span class="h">Власть · {g.name}</span></span>
          <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <Election game={game} snap={snap} me={me} />
          <div class="k small">{g.desc}</div>
          {person && <Legitimacy game={game} snap={snap} c={c} />}
          {c.ruler && person && <RulerCard r={c.ruler} snap={snap} game={game} />}
          {c.gov === 'monarchy' && <Heir game={game} c={c} />}
          {c.gov === 'republic' && c.nextElection !== undefined && !snap.elections.some((e) => e.country === me) && <div class="k small">{c.nextElection - snap.tick < TPY ? 'Выборы — в этом году.' : `Следующие выборы через ${yrs(Math.ceil((c.nextElection - snap.tick) / TPY))}.`}</div>}
          {effects.length > 0 && (
            <div class="gov-sec">
              <b class="small">Что даёт власть сейчас</b>
              <div class="b-have">{effects.map((x) => <span class={'b-chip' + (x.good ? '' : ' bad')}>{x.text}</span>)}</div>
              {(L.military > 0 || L.economy > 0 || L.science > 0) && <div class="k small">В том числе наследие прошлых правителей: {[L.military > 0 && `атака +${pct(L.military)}`, L.economy > 0 && `золото и производство +${pct(L.economy)}`, L.science > 0 && `наука +${pct(L.science)}`].filter(Boolean).join(', ')}.</div>}
            </div>
          )}
          {person && <div class="k small">Наследие копится за правления: +10 провинций, +6 технологий или 25 лет при легитимности от 60 — по +2% (до 10%).</div>}
          {canChoose.length > 0 && (
            <div class="gov-sec">
              <b class="small">Сменить форму правления (легитимность −20)</b>
              {canChoose.map((x) => (
                <div class="gov-form">
                  <div class="grow"><b class="small">{GOV[x].name}</b><div class="k small">{GOV[x].desc}</div></div>
                  <button class="mini" onClick={() => { askThen(`Перейти к форме «${GOV[x].name}»? Легитимность −20${x === 'republic' ? ', сразу пройдут выборы' : ''}.`, () => { game.setGov(x); }, { ok: 'Перейти' }); }}>Перейти</button>
                </div>
              ))}
            </div>
          )}
          {!person && <div class="k small">Правитель появится с технологиями ветки «Государство»: Государственность → Единоначалие → Наследственная власть.</div>}
        </div>
      </div>
    </div>
  );
}
