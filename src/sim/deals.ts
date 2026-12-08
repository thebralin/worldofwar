// Гибкие сделки (решение владельца 2026-11-20, тема 11). Окно «Сделка»: слева даём мы, справа — они.
// Предметы: золото разово, золото ежегодно на N лет, провинции, ресурс на время; договоры (пакт, торговля, союз,
// право прохода — новый) общие для обеих сторон. ИИ оценивает сделку в «золотом эквиваленте» и заранее
// показывает реакцию: согласится / на грани / откажет. Другому игроку (LAN) сделка уходит предложением.
// Работает над состоянием Simulation (как diplomacy.ts), чтобы ядро не разрасталось.
import type { Deal, DealItem, DealPreview, DealTreaty, Resource } from '../data/types';
import { RESOURCE_ERA } from '../data/config';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';

export const DEAL = {
  /** «на грани» — от −margin до 0; согласие — от 0 */
  margin: 40,
  maxYears: 30,
  /** провинция стоит столько лет её дохода (+ база) */
  provYears: 10,
  provBase: 40,
  /** отдать свою провинцию жалко сильнее, чем получить чужую */
  provLossMul: 1.6,
  /** ежегодные выплаты дисконтируются: будущее золото ценнее для получателя меньше */
  yearlyDiscount: 0.7,
  /** ценность ресурса в год, если его нет */
  resourcePerYear: 12,
  /** золото за пункт мнения (отношения влияют на любую сделку) */
  opinionGold: 1.2,
  /** ИИ сам предлагает сделки игрокам: шанс в год на соседа-игрока */
  aiOfferChance: 0.08,
};

const TREATY_RU: Record<DealTreaty, string> = { pact: 'пакт о ненападении', trade: 'торговое соглашение', alliance: 'союз', access: 'право прохода войск' };

/** Право прохода войск (договор access): армии могут ходить по земле друг друга */
export const access = (sim: Simulation, a: string, b: string) => !!diplo.findTreaty(sim, 'access', a, b);

/** Сколько лет осталось у срочного обязательства */
const yearsOf = (sim: Simulation, n: number) => Math.max(1, Math.min(DEAL.maxYears, Math.round(n)));
const yearsTxt = (n: number) => { const d = n % 10, h = n % 100; return `${n} ${d === 1 && h !== 11 ? 'год' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'года' : 'лет'}`; };

/** Ценность провинции для страны в золоте (доход за несколько лет + город + ресурс) */
function provinceValue(sim: Simulation, pid: number): number {
  const inc = sim.provinceIncome(pid);
  let v = DEAL.provBase + (inc.gold + inc.production * 0.5) * DEAL.provYears;
  if (sim.isCity(pid)) v += 60 * Math.max(1, sim.cityLevel.get(pid) ?? 1);
  if (sim.prov(pid).resource) v += 60;
  return v;
}

/** Расстояние в шагах по суше от провинции до столицы (до 4; дальше — 5) */
function stepsToCapital(sim: Simulation, country: string, pid: number): number {
  const cap = sim.capitals.get(country);
  if (!cap) return 5;
  const seen = new Set([pid]); let frontier = [pid];
  for (let d = 0; d <= 4; d++) {
    if (frontier.includes(cap)) return d;
    const next: number[] = [];
    for (const p of frontier) for (const n of sim.prov(p).neighbors) if (n <= sim.map.landCount && !seen.has(n)) { seen.add(n); next.push(n); }
    frontier = next;
  }
  return 5;
}

/** Почему предмет нельзя включить в сделку (null — можно). side — кто его отдаёт */
function itemBlock(sim: Simulation, side: string, other: string, it: DealItem): string | null {
  const c = sim.countries.get(side)!;
  switch (it.kind) {
    case 'gold': return it.amount <= 0 ? 'сумма должна быть больше нуля' : c.gold < it.amount ? `нет ${Math.round(it.amount)} золота` : null;
    case 'goldYearly': return it.amount <= 0 ? 'сумма должна быть больше нуля' : null;
    case 'province':
      if (sim.owners.get(it.province) !== side) return `${sim.prov(it.province).name} — не их провинция`;
      if (sim.capitals.get(side) === it.province) return 'столицу не отдают';
      if (sim.controllers.has(it.province)) return `${sim.prov(it.province).name} занята врагом`;
      return null;
    case 'resource':
      if (!(c.resources[it.resource] > 0) || c.traded.includes(it.resource)) return 'у этой стороны нет своего такого ресурса';
      if (RESOURCE_ERA[it.resource] > (sim.countries.get(other)?.era ?? 1)) return 'получателю этот ресурс ещё не нужен (не та эпоха)';
      return null;
  }
}

/** Ценность предмета для получателя (to) и потеря для отдающего (from) — в золоте, с точки зрения judge */
function itemValue(sim: Simulation, judge: string, giver: string, it: DealItem): number {
  const gets = giver !== judge; // judge получает предмет
  const sign = gets ? 1 : -1;
  switch (it.kind) {
    case 'gold': return sign * it.amount;
    case 'goldYearly': return sign * it.amount * yearsOf(sim, it.years) * DEAL.yearlyDiscount;
    case 'province': {
      const v = provinceValue(sim, it.province);
      if (gets) {
        // своя граница рядом — ценнее; отрезанная от наших земель — вдвое дешевле
        const adj = sim.prov(it.province).neighbors.some((n) => sim.owners.get(n) === judge);
        return v * (adj ? 1 : 0.5);
      }
      const near = stepsToCapital(sim, judge, it.province);
      return -v * DEAL.provLossMul * (near <= 2 ? 2 : near <= 4 ? 1.4 : 1);
    }
    case 'resource': {
      const years = yearsOf(sim, it.years);
      const jc = sim.countries.get(judge)!;
      if (gets) return (jc.resources[it.resource] > 0 ? 0.15 : 1) * DEAL.resourcePerYear * years;
      return -DEAL.resourcePerYear * years * 0.3; // делиться ресурсом не жалко: свой не теряем
    }
  }
}

/** Ценность общих договоров для judge (без учёта отношений — они считаются отдельно) */
function treatyValue(sim: Simulation, judge: string, other: string, t: DealTreaty): { value: number; veto?: string } {
  if (t === 'access') {
    if (access(sim, judge, other)) return { value: 0, veto: 'право прохода уже есть' };
    const common = sim.enemiesOf(judge).some((e) => sim.atWar(other, e));
    return { value: common ? 40 : -30 };
  }
  const ev = diplo.evaluate(sim, other, judge, t);
  const veto = ev.reasons.find((r) => r.value === -999);
  if (veto) return { value: 0, veto: veto.text };
  const s = ev.reasons.filter((r) => r.text !== 'отношения').reduce((x, r) => x + r.value, 0);
  return { value: s * 4 + (t === 'alliance' ? -60 : 0) };
}

/** Оценка сделки получателем (deal.to): итог в золоте и разбор по пунктам */
export function previewDeal(sim: Simulation, d: Deal): DealPreview {
  const reasons: { text: string; value: number }[] = [];
  const veto = (text: string): DealPreview => ({ value: -999, verdict: 'no', reasons: [{ text, value: -999 }] });
  const fc = sim.countries.get(d.from), tc = sim.countries.get(d.to);
  if (!fc?.alive || !tc?.alive || d.from === d.to) return veto('страна недоступна');
  if (sim.atWar(d.from, d.to)) return veto('идёт война — сначала мир');
  if (!d.give.length && !d.take.length && !d.treaties.length) return veto('сделка пустая');
  for (const it of d.give) { const b = itemBlock(sim, d.from, d.to, it); if (b) return veto(`мы: ${b}`); }
  for (const it of d.take) { const b = itemBlock(sim, d.to, d.from, it); if (b) return veto(`они: ${b}`); }
  const name = (it: DealItem) => it.kind === 'gold' ? `${Math.round(it.amount)} золота` : it.kind === 'goldYearly' ? `${Math.round(it.amount)} золота в год, ${yearsTxt(yearsOf(sim, it.years))}`
    : it.kind === 'province' ? sim.prov(it.province).name : `ресурс на ${yearsTxt(yearsOf(sim, it.years))}`;
  for (const it of d.give) reasons.push({ text: `получают: ${name(it)}`, value: Math.round(itemValue(sim, d.to, d.from, it)) });
  for (const it of d.take) reasons.push({ text: `отдают: ${name(it)}`, value: Math.round(itemValue(sim, d.to, d.to, it)) });
  for (const t of d.treaties) {
    const tv = treatyValue(sim, d.to, d.from, t);
    if (tv.veto) return veto(`${TREATY_RU[t]}: ${tv.veto}`);
    reasons.push({ text: TREATY_RU[t], value: Math.round(tv.value) });
  }
  const op = diplo.opinion(sim, d.to, d.from);
  reasons.push({ text: `отношения (${op})`, value: Math.round(op * DEAL.opinionGold) });
  if (sim.players.has(d.to)) reasons.push({ text: 'решает другой игрок', value: 0 });
  const value = reasons.reduce((s, r) => s + r.value, 0);
  return { value, verdict: value >= 0 ? 'yes' : value >= -DEAL.margin ? 'maybe' : 'no', reasons };
}

/** Исполнить сделку */
function execute(sim: Simulation, d: Deal) {
  const fc = sim.countries.get(d.from)!, tc = sim.countries.get(d.to)!;
  const run = (giver: string, getter: string, it: DealItem) => {
    const g = sim.countries.get(giver)!, r = sim.countries.get(getter)!;
    switch (it.kind) {
      case 'gold': g.gold -= it.amount; r.gold += it.amount; break;
      case 'goldYearly': sim.payments.push({ from: giver, to: getter, amount: it.amount, until: sim.tick + yearsOf(sim, it.years) * sim.ticksPerYear }); break;
      case 'province':
        sim.setOwner(it.province, getter);
        // армии отдающего уходят домой
        for (const a of sim.armies.values()) if (a.owner === giver && a.province === it.province) { a.province = sim.capitals.get(giver)!; a.path = []; a.progress = 0; }
        break;
      case 'resource': sim.leases.push({ from: giver, to: getter, resource: it.resource, until: sim.tick + yearsOf(sim, it.years) * sim.ticksPerYear }); break;
    }
  };
  for (const it of d.give) run(d.from, d.to, it);
  for (const it of d.take) run(d.to, d.from, it);
  for (const t of d.treaties) if (!diplo.findTreaty(sim, t, d.from, d.to)) diplo.sign(sim, t, d.from, d.to);
  diplo.addRel(sim, d.from, d.to, 5);
  void fc; void tc;
  sim.recomputeIncome();
}

/** Предложить сделку: ИИ решает сразу, игроку уходит предложение */
export function proposeDeal(sim: Simulation, d: Deal): boolean {
  const pv = previewDeal(sim, d);
  if (pv.value === -999) { sim.events.push({ kind: 'cannotRecruit', owner: d.from, reason: pv.reasons[0].text }); return false; }
  if (sim.players.has(d.to)) {
    const id = sim.nextDealId++;
    sim.pendingDeals.set(id, { ...d, id });
    sim.events.push({ kind: 'dealOffer', id, from: d.from, to: d.to });
    return true;
  }
  const ok = pv.verdict === 'yes';
  if (ok) execute(sim, d); else diplo.addRel(sim, d.from, d.to, -2);
  sim.events.push({ kind: 'dealDone', from: d.from, to: d.to, accepted: ok });
  return ok;
}

/** Ответ игрока на сделку */
export function answerDeal(sim: Simulation, country: string, id: number, accept: boolean) {
  const d = sim.pendingDeals.get(id);
  if (!d || d.to !== country) return;
  sim.pendingDeals.delete(id);
  // проверяем заново: за время ожидания могло что-то измениться
  const pv = previewDeal(sim, d);
  const ok = accept && pv.value !== -999;
  if (ok) execute(sim, d);
  sim.events.push({ kind: 'dealDone', from: d.from, to: d.to, accepted: ok });
}

/** Каждый игровой год: истёкшие выплаты и аренды ресурсов; невыплата — договор разрывается */
export function dealsYearly(sim: Simulation) {
  const before = sim.payments.length + sim.leases.length;
  sim.payments = sim.payments.filter((p) => p.until > sim.tick && sim.countries.get(p.from)?.alive && sim.countries.get(p.to)?.alive && !sim.atWar(p.from, p.to));
  sim.leases = sim.leases.filter((l) => l.until > sim.tick && sim.countries.get(l.from)?.alive && sim.countries.get(l.to)?.alive && !sim.atWar(l.from, l.to));
  if (sim.payments.length + sim.leases.length !== before) sim.recomputeIncome();
}

/** Арендованные ресурсы: получатель пользуется ресурсом, пока он есть у дающего (вызывается из recomputeResources) */
export function applyLeases(sim: Simulation, base: Map<string, Record<string, number>>) {
  for (const l of sim.leases) {
    const to = sim.countries.get(l.to), have = base.get(l.from);
    // погибшая страна или война между сторонами — аренда не действует уже сейчас (снимается в dealsYearly)
    if (!to?.alive || !sim.countries.get(l.from)?.alive || sim.atWar(l.from, l.to)) continue;
    if (!have || !(have[l.resource] > 0) || to.resources[l.resource] > 0) continue;
    to.resources[l.resource] = 1; to.traded.push(l.resource);
  }
}

/** Ежегодные выплаты — в доход (вызывается из recomputeIncome) */
export function applyPayments(sim: Simulation) {
  for (const p of sim.payments) {
    const a = sim.countries.get(p.from), b = sim.countries.get(p.to);
    // мёртвой стране и врагу не платим уже сейчас, а не с конца года (ночная проверка 2026-12-09)
    if (a?.alive && b?.alive && !sim.atWar(p.from, p.to)) { a.income.gold -= p.amount; b.income.gold += p.amount; }
  }
}

// ---------------- ИИ ----------------
/** Раз в год ИИ иногда предлагает игроку-соседу аренду ресурса за золото (ресурс, которого у игрока нет) */
export function aiDeals(sim: Simulation, cid: string) {
  const c = sim.countries.get(cid)!;
  for (const p of [...diplo.neighborsOf(sim, cid)].sort()) {
    if (!sim.players.has(p) || sim.atWar(cid, p) || !sim.rng.chance(DEAL.aiOfferChance)) continue;
    const pc = sim.countries.get(p)!;
    const res = (Object.keys(c.resources) as Resource[]).filter((r) => c.resources[r] > 0 && !c.traded.includes(r) && !(pc.resources[r] > 0) && RESOURCE_ERA[r] <= pc.era).sort();
    if (!res.length) continue;
    if ([...sim.pendingDeals.values()].some((d) => d.from === cid && d.to === p)) continue;
    const r = res[0], years = 10;
    const price = Math.round(DEAL.resourcePerYear * years * 0.8);
    proposeDeal(sim, { from: cid, to: p, give: [{ kind: 'resource', resource: r, years }], take: [{ kind: 'gold', amount: price }], treaties: [] });
  }
}
