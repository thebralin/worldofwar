// Окно «Власть»: форма правления, правитель, наследник, легитимность, наследие; окно выборов.
import type { Game } from '../game/Game';
import { ARCHETYPES, FOCUS, GOV, RULER, TRAITS, hasPerson, type GovForm, type HeirFocus } from '../data/rulers';
import type { Ruler, Snapshot } from '../data/types';
import { Icon } from './Icons';

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Traits({ traits }: { traits: string[] }) {
  return (
    <div class="b-have">
      {traits.map((t) => <span class={'b-chip' + (TRAITS[t]?.good ? '' : ' bad')} title={TRAITS[t]?.desc}>{TRAITS[t]?.name ?? t}</span>)}
    </div>
  );
}

export function RulerCard({ r, snap, game }: { r: Ruler; snap: Snapshot; game: Game }) {
  const years = Math.floor((snap.tick - r.since) / 48);
  const army = r.army ? snap.armies.find((a) => a.id === r.army) ?? null : null;
  return (
    <div class="ruler-card">
      <div class="row gap"><Icon name="crown" color="#e7c25a" size={18} /><b class="h">{r.great ? '★ ' : ''}{r.name}</b>
        {r.dynasty && !r.great && <span class="k small">род {r.dynasty}</span>}<span class="k small ml-auto">{r.age} лет · правит {years} г.</span></div>
      <div class="small"><b>{ARCHETYPES[r.archetype].name}</b> — <span class="k">{ARCHETYPES[r.archetype].desc}</span></div>
      <Traits traits={r.traits} />
      {(
        <div class="small">{army ? <>Лично ведёт армию «{army.name}» <button class="mini ml" onClick={() => game.leadArmy(0)}>Вернуть в столицу</button></>
          : <span class="k">В столице. Выберите армию и нажмите «Возглавить» — бонус к атаке, но правитель может погибнуть.</span>}</div>
      )}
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
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="h">Власть · {g.name}</span><button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <div class="k small">{g.desc}</div>
          {person && (
            <div class="legit">
              <span class="small">Легитимность</span>
              <span class="rc-bar grow"><span style={{ width: `${c.legitimacy}%`, background: c.legitimacy < RULER.unrest ? '#ff7b72' : c.legitimacy < 50 ? '#e7c25a' : '#7ee787' }} /></span>
              <b class={c.legitimacy < RULER.unrest ? 'neg' : ''}>{Math.round(c.legitimacy)}</b>
            </div>
          )}
          {person && c.legitimacy < RULER.unrest && <div class="state bad">Смута: −25% золота и производства, дальние провинции могут отпасть</div>}
          {c.ruler && person && <RulerCard r={c.ruler} snap={snap} game={game} />}
          {c.gov === 'monarchy' && (
            c.heir ? (
              <div class="ruler-card">
                <div class="row gap"><b>Наследник: {c.heir.name}</b><span class="k small ml-auto">{c.heir.age} лет · воспитание {pct(c.heir.education)}</span></div>
                <div class="row gap">
                  {(Object.keys(FOCUS) as HeirFocus[]).map((f) => (
                    <button class={'mini' + (c.heir!.focus === f ? ' on' : '')} title={`Воспитанный наследник станет: ${ARCHETYPES[FOCUS[f].archetype].name}, черта «${TRAITS[FOCUS[f].trait].name}»`}
                      onClick={() => game.heirFocus(f)}>{FOCUS[f].name}</button>
                  ))}
                </div>
                <div class="k small">Воспитание от 70% даёт архетип по направлению, от 90% — ещё и хорошую черту. Смена направления теряет часть воспитания.</div>
                <Traits traits={c.heir.traits} />
              </div>
            ) : <div class="k small">Наследника пока нет. Если правитель умрёт без наследника, династия сменится, легитимность упадёт.</div>
          )}
          {c.gov === 'republic' && c.nextElection !== undefined && <div class="k small">Следующие выборы через {Math.max(0, Math.ceil((c.nextElection - snap.tick) / 48))} г.</div>}
          {(L.military > 0 || L.economy > 0 || L.science > 0) && (
            <div class="small">Наследие: {L.military > 0 && <span>атака +{pct(L.military)} </span>}{L.economy > 0 && <span>золото и производство +{pct(L.economy)} </span>}{L.science > 0 && <span>наука +{pct(L.science)}</span>}</div>
          )}
          <div class="k small">Наследие копится за правления: +10 провинций, +6 технологий или 25 лет при высокой легитимности.</div>
          {canChoose.length > 0 && (
            <div class="row gap">
              <span class="small">Сменить форму правления (легитимность −20):</span>
              {canChoose.map((x) => <button class="mini" title={GOV[x].desc} onClick={() => { if (confirm(`Перейти к форме «${GOV[x].name}»?`)) game.setGov(x); }}>{GOV[x].name}</button>)}
            </div>
          )}
          {!person && <div class="k small">Правитель появится с технологиями ветки «Государство»: Государственность → Единоначалие → Наследственная власть.</div>}
        </div>
      </div>
    </div>
  );
}

export function ElectionWindow({ game, snap }: { game: Game; snap: Snapshot }) {
  const me = game.store.get().player!;
  const e = snap.elections.find((x) => x.country === me);
  if (!e) return null;
  return (
    <div class="modal-bg">
      <div class="p modal" onClick={(ev) => ev.stopPropagation()}>
        <div class="bar"><span class="h">Выборы</span><button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button></div>
        <div class="body">
          <div class="k small">Выберите правителя на 8 лет. Если не выбрать за год, победит первый кандидат.</div>
          {e.candidates.map((r, i) => (
            <div class="ruler-card">
              <div class="row gap"><b>{r.name}</b><span class="k small">{r.age} лет</span>
                <button class="mini accent-btn ml-auto" onClick={() => game.elect(i)}>Избрать</button></div>
              <div class="small"><b>{ARCHETYPES[r.archetype].name}</b> — <span class="k">{ARCHETYPES[r.archetype].desc}</span></div>
              <Traits traits={r.traits} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
