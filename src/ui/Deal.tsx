// Окно «Сделка» (решение 2026-11-20, тема 11): слева даём мы, справа — они, договоры — общие.
// Оценка приходит из симуляции (sim/deals.ts → previewDeal): «согласится / на грани / откажет» и разбор по пунктам.
import { useState } from 'preact/hooks';
import { yearsWord, type Game } from '../game/Game';
import { useStore } from '../game/Store';
import { RESOURCE_ERA, RESOURCE_RU } from '../data/config';
import type { Deal, DealItem, DealTreaty, Resource, Snapshot } from '../data/types';
import { Flag, Icon } from './Icons';

const TREATY_RU: Record<DealTreaty, string> = { pact: 'Пакт о ненападении', trade: 'Торговое соглашение', alliance: 'Союз', access: 'Право прохода войск' };
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

/** Подпись предмета сделки */
export function itemText(game: Game, it: DealItem): string {
  switch (it.kind) {
    case 'gold': return `${fmt(it.amount)} золота`;
    case 'goldYearly': return `${fmt(it.amount)} золота в год, ${it.years} ${yearsWord(it.years)}`;
    case 'province': return game.province(it.province)?.name ?? '?';
    case 'resource': return `${RESOURCE_RU[it.resource]} на ${it.years} ${yearsWord(it.years)}`;
  }
}

/** Одна сторона сделки: что отдаёт страна cid */
function Side({ game, snap, deal, side }: { game: Game; snap: Snapshot; deal: Deal; side: 'give' | 'take' }) {
  const cid = side === 'give' ? deal.from : deal.to, other = side === 'give' ? deal.to : deal.from;
  const c = snap.countries[cid], oc = snap.countries[other];
  const list = deal[side];
  const [gold, setGold] = useState(100);
  const [yearly, setYearly] = useState(20);
  const [years, setYears] = useState(10);
  const set = (next: DealItem[]) => game.updateDeal({ ...deal, [side]: next });
  const add = (it: DealItem) => set([...list.filter((x) => x.kind !== it.kind || it.kind === 'province' || it.kind === 'resource'), it]);
  // ресурсы: свои (не через торговлю), которых нет у другой стороны и которые ей уже нужны по эпохе
  const res = (Object.keys(c.resources) as Resource[]).filter((r) => c.resources[r] > 0 && !c.traded.includes(r) && !(oc.resources[r] > 0) && RESOURCE_ERA[r] <= oc.era
    && !list.some((x) => x.kind === 'resource' && x.resource === r));
  return (
    <div class="deal-side">
      <div class="row gap"><Flag cid={cid} color={game.countryColors.get(cid)!} w={22} h={15} /><b>{side === 'give' ? 'Мы даём' : 'Они дают'}</b>
        <span class="k small ml-auto">золото {fmt(c.gold)}</span></div>
      <div class="deal-items">
        {list.length === 0 && <div class="k small">ничего</div>}
        {list.map((it, i) => (
          <button class="b-chip queued" title="Убрать" onClick={() => set(list.filter((_, j) => j !== i))}>{itemText(game, it)} ×</button>
        ))}
      </div>
      <div class="row gap">
        <input class="inp sm" type="number" min={1} value={gold} onInput={(e) => setGold(Number((e.target as HTMLInputElement).value))} />
        <button class="mini" onClick={() => add({ kind: 'gold', amount: Math.max(1, gold) })}>+ золото разово</button>
      </div>
      <div class="row gap">
        <input class="inp sm" type="number" min={1} value={yearly} onInput={(e) => setYearly(Number((e.target as HTMLInputElement).value))} />
        <span class="k small">в год, лет:</span>
        <input class="inp sm" type="number" min={1} max={30} value={years} onInput={(e) => setYears(Number((e.target as HTMLInputElement).value))} />
        <button class="mini" onClick={() => add({ kind: 'goldYearly', amount: Math.max(1, yearly), years: Math.max(1, Math.min(30, years)) })}>+ ежегодно</button>
      </div>
      {res.length > 0 && (
        <div class="row gap wrap">
          <span class="k small">Ресурс на {Math.max(1, Math.min(30, years))} {yearsWord(Math.max(1, Math.min(30, years)))}:</span>
          {res.map((r) => <button class="mini" onClick={() => add({ kind: 'resource', resource: r, years: Math.max(1, Math.min(30, years)) })}>{RESOURCE_RU[r]}</button>)}
        </div>
      )}
    </div>
  );
}

export function DealWindow({ game, snap }: { game: Game; snap: Snapshot }) {
  const s = useStore(game.store);
  // телефон: три колонки не помещаются — шаги «Мы даём → Договоры → Они дают», оценка видна на каждом шаге
  const [step, setStep] = useState(0);
  const deal = s.deal;
  if (!deal) return null;
  const pv = s.dealPreview;
  const toggle = (t: DealTreaty) => game.updateDeal({ ...deal, treaties: deal.treaties.includes(t) ? deal.treaties.filter((x) => x !== t) : [...deal.treaties, t] });
  const has = (k: string) => snap.treaties.some((x) => x.kind === k && ((x.a === deal.from && x.b === deal.to) || (x.a === deal.to && x.b === deal.from)));
  const human = game.isPlayerCountry(deal.to);
  const verdict = !pv ? 'оценка…' : pv.value === -999 ? pv.reasons[0].text : human ? 'решает другой игрок' : pv.verdict === 'yes' ? 'согласятся' : pv.verdict === 'maybe' ? 'на грани — откажут, но немного не хватает' : 'откажут';
  const tone = !pv ? 'k' : pv.value === -999 || pv.verdict === 'no' ? 'neg' : pv.verdict === 'maybe' ? 'warn-t' : 'pos';
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide" onClick={(e) => e.stopPropagation()}>
        <div class="bar">
          <span class="row"><Flag cid={deal.to} color={game.countryColors.get(deal.to)!} w={24} h={16} /><span class="h">Сделка: {game.countryNames.get(deal.to)}</span></span>
          <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button>
        </div>
        <div class="body">
          {s.touch && (
            <div class="row gap deal-steps">
              {['1 · Мы даём', '2 · Договоры', '3 · Они дают'].map((t, i) => <button class={'mini' + (step === i ? ' on' : '')} onClick={() => setStep(i)}>{t}</button>)}
              {step < 2 && <button class="mini ml-auto" onClick={() => setStep(step + 1)}>Далее ›</button>}
            </div>
          )}
          <div class={'deal-grid' + (s.touch ? ` step step-${step}` : '')}>
            <Side game={game} snap={snap} deal={deal} side="give" />
            <div class="deal-mid">
              <div class="k small">Договоры (для обеих сторон)</div>
              {(['pact', 'trade', 'alliance', 'access'] as DealTreaty[]).map((t) => (
                <label class={'deal-t' + (has(t) ? ' dis' : '')}>
                  <input type="checkbox" disabled={has(t)} checked={deal.treaties.includes(t)} onChange={() => toggle(t)} />
                  <span>{TREATY_RU[t]}{has(t) ? ' — уже есть' : ''}</span>
                </label>
              ))}
              <button class="mini" title={s.touch ? 'Касание нашей провинции — отдать, их — попросить' : 'Клик по нашей провинции — отдать, по их — попросить'} onClick={() => game.startDealPick()}>Провинции на карте…</button>
            </div>
            <Side game={game} snap={snap} deal={deal} side="take" />
          </div>
          <div class="deal-verdict">
            <b class={tone}>{verdict}</b>
            {pv && pv.value !== -999 && !human && <span class="k small"> · итог {pv.value > 0 ? '+' : ''}{fmt(pv.value)}</span>}
          </div>
          {pv && pv.value !== -999 && (
            <div class="small">
              {pv.reasons.map((r) => <span class="k">{r.text} <span style={{ color: r.value > 0 ? 'var(--pos)' : r.value < 0 ? 'var(--neg)' : 'var(--muted)' }}>{r.value > 0 ? '+' : ''}{fmt(r.value)}</span> · </span>)}
            </div>
          )}
          <div class="row gap">
            <button class="btn-red grow" disabled={!pv || pv.value === -999} onClick={() => game.proposeDeal()}>Предложить</button>
            <button class="btn" onClick={() => game.updateDeal({ ...deal, give: [], take: [], treaties: [] })}>Очистить</button>
          </div>
          <div class="k small">Отдать можно только свою провинцию, не столицу. Ежегодные выплаты и аренда ресурса прекращаются при войне между сторонами. Право прохода — армии ходят по земле друг друга.</div>
        </div>
      </div>
    </div>
  );
}

/** Сделки, ждущие нашего ответа (от другого игрока или ИИ) — в окне дипломатии */
export function IncomingDeals({ game, snap, me }: { game: Game; snap: Snapshot; me: string }) {
  const list = snap.deals.filter((d) => d.to === me);
  if (!list.length) return null;
  return (
    <div class="incoming">
      {list.map((d) => (
        <div class="col">
          <div class="row gap">
            <Flag cid={d.from} color={game.countryColors.get(d.from)!} w={22} h={15} />
            <span class="grow">{game.countryNames.get(d.from)} предлагает сделку</span>
            <button class="mini accent-btn" onClick={() => game.answerDeal(d.id!, true)}>Принять</button>
            <button class="mini" onClick={() => game.answerDeal(d.id!, false)}>Отказать</button>
          </div>
          <div class="small k">
            Они дают: {d.give.map((x) => itemText(game, x)).join(', ') || 'ничего'} · просят: {d.take.map((x) => itemText(game, x)).join(', ') || 'ничего'}
            {d.treaties.length ? ` · договоры: ${d.treaties.map((t) => TREATY_RU[t].toLowerCase()).join(', ')}` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}
