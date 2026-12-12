// Мирная конференция (решение владельца 2026-11-20, тема 12) — когда одна страна воюет с несколькими.
// Запуск: проигравший капитулирует (см. CONF.cap*: занято 75% земли или усталость 100% при занятой трети;
// маленькая страна — только когда занята вся),
// или победитель предлагает мир стране, у которой несколько врагов, и та согласна сдаться.
// Победители получают очки вклада (бои, занятые провинции) и по очереди, от большего вклада, берут:
// провинцию (своя оккупация дешевле, занятая союзником — дороже), вассалитет, репарации — или пасуют.
// Без вето. Игра на паузе, пока идёт конференция с участием игроков; ИИ ходит сам.
// В конце — мир проигравшего со всеми победителями. Работает над Simulation (как diplomacy.ts).
import type { Conference } from '../data/types';
import type { Simulation } from './Simulation';
import * as diplo from './diplomacy';
import { REBELS } from '../data/unrest';

export const CONF = {
  /**
   * Очки (просьба владельца 2026-12-12: «слишком много очков — забрав две провинции, можно отхапать пол страны»).
   * Раньше «банк» был 1,3 цены всей страны и делился по вкладу — единственный воевавший получал почти всё.
   * Теперь основа — то, что победитель реально занял: очков ровно столько, чтобы забрать занятое им (по цене «своей
   * оккупации»), плюс очки за бои (не больше battleCap цены страны) и небольшой «банк» — potShare цены страны,
   * умноженный на долю занятой всеми победителями земли (заняли 10% — банк 2,5%, заняли всё — 25%).
   * Банк делится по вкладу. Без вклада (ни боёв, ни занятых провинций) — 0 очков и без участия.
   */
  potShare: 0.25,
  /** очки за бои — не больше этой доли цены страны (в 1914 г. потери идут на сотни тысяч — очков было бы на всю страну) */
  battleCap: 0.15,
  /** очков за занятую провинцию проигравшего */
  perOccupied: 4,
  /** очки за бои: за каждую 1000 убитых врагов */
  perThousand: 1,
  /** цена провинции: своя оккупация / ничья (никем не занята) / занятая другим победителем */
  costOwn: 4, costFree: 7, costOther: 10,
  /** город и столица дороже */
  cityExtra: 4, capitalExtra: 10,
  /** вассалитет: за каждую оставшуюся у проигравшего провинцию */
  vassalPerProvince: 1.2,
  /** репарации: 15% золота проигравшего на 10 лет */
  reparations: 12, reparationShare: 0.15, reparationYears: 10,
  /**
   * Капитуляция сама (плейтест 5: ИИ сдавался слишком охотно): усталость 100% и занята хотя бы треть страны,
   * либо занято 75% земли. Маленькая страна (≤ smallCountry провинций) сдаётся, только когда занята вся —
   * чтобы её можно было забрать целиком, а не делить остатки.
   */
  capExhaustion: 100, capExhaustionOccupied: 0.34, capOccupied: 0.75,
  /** при предложении мира победителем: проигравший согласен на конференцию (столица — только вместе с третью земли) */
  offerExhaustion: 90, offerOccupied: 0.5, offerCapitalOccupied: 0.3,
  /** маленькая страна: столько провинций и меньше */
  smallCountry: 8,
};

/** Вклад в войну: победы и потери врага (копится в Simulation.warScore по ключу «победитель>проигравший») */
export function onBattle(sim: Simulation, winner: string, loser: string, loserLoss: number) {
  const k = `${winner}>${loser}`;
  sim.warScore.set(k, (sim.warScore.get(k) ?? 0) + loserLoss / 1000 * CONF.perThousand);
}

/** Мир заключён — счёт вклада по этой паре больше не нужен */
export function clearScore(sim: Simulation, a: string, b: string) { sim.warScore.delete(`${a}>${b}`); sim.warScore.delete(`${b}>${a}`); }

/** Сколько провинций у страны и какая доля занята врагами (мятежники не в счёт) */
function occupation(sim: Simulation, c: string): { own: number; share: number } {
  let own = 0, occ = 0;
  for (const [p, o] of sim.owners) if (o === c) { own++; const ctl = sim.controllers.get(p); if (ctl && ctl !== REBELS) occ++; }
  return { own, share: own ? occ / own : 0 };
}

/** Готов ли проигравший к конференции (капитуляция — strict, согласие на предложенный мир — нет) */
export function willCapitulate(sim: Simulation, loser: string, strict: boolean): boolean {
  const c = sim.countries.get(loser);
  if (!c?.alive) return false;
  const { own, share } = occupation(sim, loser);
  // маленькая страна держится до последней провинции
  if (own <= CONF.smallCountry) return share >= 1;
  const capTaken = sim.controllers.has(sim.capitals.get(loser) ?? 0);
  if (strict) return (c.exhaustion >= CONF.capExhaustion && share >= CONF.capExhaustionOccupied) || share >= CONF.capOccupied;
  return c.exhaustion >= CONF.offerExhaustion || share >= CONF.offerOccupied || (capTaken && share >= CONF.offerCapitalOccupied);
}

/** Начать конференцию против loser (победители — все, кто с ним воюет) */
export function startConference(sim: Simulation, loser: string): boolean {
  if (sim.conference) return false;
  const winners = sim.enemiesOf(loser).filter((w) => sim.countries.get(w)?.alive);
  if (winners.length < 2) return false;
  // вклад: занятые провинции и потери врага в боях
  const raw: Record<string, number> = {};
  // полная цена земель проигравшего (как будто все ничьи) — основа «банка»
  let landValue = 0;
  for (const [p, o] of sim.owners) if (o === loser) landValue += CONF.costFree + (sim.isCity(p) ? CONF.cityExtra : 0) + (sim.capitals.get(loser) === p ? CONF.capitalExtra : 0);
  // занятое каждым победителем: число провинций и их цена «своей оккупации» (чтобы забрать всё занятое)
  const held: Record<string, number> = {};
  let ownTotal = 0, occTotal = 0;
  for (const w of winners) held[w] = 0;
  for (const [p, o] of sim.owners) {
    if (o !== loser) continue;
    ownTotal++;
    const ctl = sim.controllers.get(p);
    if (ctl && held[ctl] !== undefined) {
      occTotal++;
      held[ctl] += CONF.costOwn + (sim.isCity(p) ? CONF.cityExtra : 0) + (sim.capitals.get(loser) === p ? CONF.capitalExtra : 0);
    }
  }
  const battle: Record<string, number> = {};
  for (const w of winners) {
    let occ = 0;
    for (const [p, o] of sim.owners) if (o === loser && sim.controllers.get(p) === w) occ++;
    battle[w] = Math.min(sim.warScore.get(`${w}>${loser}`) ?? 0, landValue * CONF.battleCap);
    raw[w] = occ * CONF.perOccupied + battle[w];
  }
  let active = winners.filter((w) => raw[w] >= 0.5);
  if (!active.length) active = [...winners]; // никто толком не воевал — делят поровну
  const sum = active.reduce((s, w) => s + Math.max(raw[w], 1), 0);
  const pot = landValue * CONF.potShare * (ownTotal ? occTotal / ownTotal : 0);
  const score: Record<string, number> = {};
  for (const w of active) score[w] = Math.round(held[w] + battle[w] + pot * Math.max(raw[w], 1) / sum);
  const parts = [...active].sort((a, b) => score[b] - score[a] || (a < b ? -1 : 1));
  const others = winners.filter((w) => !active.includes(w));
  sim.conference = { loser, parts, score, turn: 0, taken: {}, passed: [], log: [], vassal: null, reparations: [], others };
  sim.events.push({ kind: 'conference', loser, parts });
  // с игроками — пауза (ходы по очереди); только ИИ — решается сразу
  if (involvesPlayer(sim)) sim.paused = true;
  proceed(sim);
  return true;
}

export const involvesPlayer = (sim: Simulation) => !!sim.conference && [sim.conference.loser, ...sim.conference.parts].some((c) => sim.players.has(c));

/** Цена провинции для участника */
export function provinceCost(sim: Simulation, conf: Conference, who: string, pid: number): number {
  const ctl = sim.controllers.get(pid);
  const base = ctl === who ? CONF.costOwn : !ctl ? CONF.costFree : CONF.costOther;
  return base + (sim.isCity(pid) ? CONF.cityExtra : 0) + (sim.capitals.get(conf.loser) === pid ? CONF.capitalExtra : 0);
}
export function vassalCost(sim: Simulation, conf: Conference): number {
  let left = 0;
  for (const [p, o] of sim.owners) if (o === conf.loser && !conf.taken[p]) left++;
  return Math.round(left * CONF.vassalPerProvince);
}

/** Чей сейчас ход (null — конференция закончилась) */
export function current(sim: Simulation): string | null {
  const c = sim.conference;
  return c ? c.parts[c.turn] ?? null : null;
}

type Act = { kind: 'take'; province: number } | { kind: 'vassal' } | { kind: 'reparations' } | { kind: 'pass' };

/** Почему действие недоступно (null — можно) */
export function actBlock(sim: Simulation, who: string, a: Act): string | null {
  const c = sim.conference;
  if (!c) return 'конференции нет';
  if (current(sim) !== who) return 'сейчас ходит другой участник';
  const pts = c.score[who] ?? 0;
  switch (a.kind) {
    case 'pass': return null;
    case 'take': {
      if (sim.owners.get(a.province) !== c.loser) return 'это не земля проигравшего';
      if (c.taken[a.province]) return 'провинцию уже взяли';
      const cost = provinceCost(sim, c, who, a.province);
      return pts < cost ? `нужно ${cost} очков` : null;
    }
    case 'vassal':
      if (c.vassal) return 'вассалитет уже взят';
      if (diplo.overlordOf(sim, who)) return 'вассал не может брать вассалов';
      if (diplo.overlordOf(sim, c.loser)) return 'они уже чей-то вассал';
      return pts < vassalCost(sim, c) ? `нужно ${vassalCost(sim, c)} очков` : null;
    case 'reparations':
      if (c.reparations.includes(who)) return 'репарации уже взяты';
      return pts < CONF.reparations ? `нужно ${CONF.reparations} очков` : null;
  }
}

/** Есть ли у участника хоть одно доступное действие, кроме паса */
export function canAffordAny(sim: Simulation, who: string): boolean {
  const c = sim.conference;
  if (!c || current(sim) !== who) return false;
  if (!actBlock(sim, who, { kind: 'vassal' }) || !actBlock(sim, who, { kind: 'reparations' })) return true;
  for (const [p, o] of sim.owners) if (o === c.loser && !c.taken[p] && provinceCost(sim, c, who, p) <= c.score[who]) return true;
  return false;
}

/** Ход участника */
export function act(sim: Simulation, who: string, a: Act) {
  const c = sim.conference;
  if (!c || actBlock(sim, who, a)) return;
  apply(sim, who, a);
  if (nextTurn(sim)) proceed(sim);
}

function apply(sim: Simulation, who: string, a: Act) {
  const c = sim.conference!;
  const name = (p: number) => sim.prov(p).name;
  switch (a.kind) {
    case 'take': c.score[who] -= provinceCost(sim, c, who, a.province); c.taken[a.province] = who; c.log.push(`${who}: ${name(a.province)}`); break;
    case 'vassal': c.score[who] -= vassalCost(sim, c); c.vassal = who; c.log.push(`${who}: вассалитет`); break;
    case 'reparations': c.score[who] -= CONF.reparations; c.reparations.push(who); c.log.push(`${who}: репарации`); break;
    case 'pass': if (!c.passed.includes(who)) c.passed.push(who); c.log.push(`${who}: пас`); break;
  }
}

/** Следующий ход: по кругу, пропуская спасовавших; все спасовали — конец (false) */
function nextTurn(sim: Simulation): boolean {
  const c = sim.conference!;
  for (let i = 1; i <= c.parts.length; i++) {
    const t = (c.turn + i) % c.parts.length;
    if (!c.passed.includes(c.parts[t])) { c.turn = t; return true; }
  }
  finish(sim);
  return false;
}

/**
 * Ходы без участия игрока: кому ничего не по карману — пасует сам (плейтест 4: «автопас»),
 * ИИ выбирает сам. Останавливается, когда ход дошёл до игрока, у которого есть выбор.
 */
function proceed(sim: Simulation) {
  for (let guard = 0; guard < 5000 && sim.conference; guard++) {
    const c = sim.conference;
    const who = c.parts[c.turn];
    if (!who) return;
    if (!canAffordAny(sim, who)) { apply(sim, who, { kind: 'pass' }); if (!nextTurn(sim)) return; continue; }
    if (sim.players.has(who)) return;
    apply(sim, who, aiChoice(sim, who));
    if (!nextTurn(sim)) return;
  }
}

/** Выбор ИИ: своя оккупация у своих границ → другие граничащие с нами → вассалитет/репарации → пас */
function aiChoice(sim: Simulation, who: string): Act {
  const c = sim.conference!;
  const pts = c.score[who];
  const mineNear = (p: number) => sim.prov(p).neighbors.some((n) => sim.owners.get(n) === who || c.taken[n] === who);
  const options: { p: number; score: number }[] = [];
  for (const [p, o] of sim.owners) {
    if (o !== c.loser || c.taken[p]) continue;
    const cost = provinceCost(sim, c, who, p);
    if (cost > pts) continue;
    const own = sim.controllers.get(p) === who;
    const near = mineNear(p);
    if (!own && !near) continue; // отрезанные земли ИИ не берёт
    options.push({ p, score: (own ? 100 : 0) + (near ? 50 : 0) + (sim.prov(p).pop ?? 0) / 10 + (sim.isCity(p) ? 20 : 0) - cost });
  }
  options.sort((a, b) => b.score - a.score || a.p - b.p);
  if (options.length) return { kind: 'take', province: options[0].p };
  if (vassalCost(sim, c) > 0 && !actBlock(sim, who, { kind: 'vassal' })) return { kind: 'vassal' };
  if (!actBlock(sim, who, { kind: 'reparations' })) return { kind: 'reparations' };
  return { kind: 'pass' };
}

/** Итог: передача земель, вассалитет, репарации, мир со всеми победителями */
function finish(sim: Simulation) {
  const c = sim.conference!;
  sim.conference = null;
  const loser = c.loser;
  // плейтест 5 («мир заключён, а у врага осталась земля»): что победитель занимает своей армией и не взял
  // за очки, всё равно отходит ему — занятое не возвращается проигравшему
  for (const [p, o] of [...sim.owners].sort((x, y) => x[0] - y[0])) {
    if (o !== loser || c.taken[p]) continue;
    const ctl = sim.controllers.get(p);
    if (ctl && c.parts.includes(ctl)) { c.taken[p] = ctl; c.log.push(`${ctl}: ${sim.prov(p).name} (занята)`); }
  }
  // сначала передаём земли, потом мир: иначе армии победителей в только что взятых провинциях
  // считались «на чужой земле» и улетали домой (плейтест 4)
  const byWinner = new Map<string, number>();
  for (const [p, w] of Object.entries(c.taken)) {
    const pid = Number(p);
    if (sim.owners.get(pid) !== loser) continue;
    sim.setOwner(pid, w);
    byWinner.set(w, (byWinner.get(w) ?? 0) + 1);
  }
  for (const w of [...c.parts, ...(c.others ?? [])]) if (sim.atWar(w, loser)) sim.makePeace(w, loser, []);
  // армии проигравшего в отданных провинциях и победителей там, где им больше нельзя стоять, — отходят к своим
  for (const a of sim.armies.values()) {
    if (a.inBattle) continue;
    const stuck = a.owner === loser ? !sim.canEnter(loser, a.province) : c.parts.includes(a.owner) && !sim.canEnter(a.owner, a.province);
    if (stuck) sim.withdraw(a);
  }
  for (const [w, n] of byWinner) diplo.addThreat(sim, w, n * diplo.DIPLO.threatPerProvince * 0.7);
  const lc = sim.countries.get(loser);
  if (lc?.alive) {
    // столица могла уйти — переносим
    if (sim.owners.get(sim.capitals.get(loser)!) !== loser) {
      const rest = [...sim.owners].filter(([, o]) => o === loser).map(([p]) => p);
      if (rest.length) sim.capitals.set(loser, rest[0]); else { sim.checkElimination(loser, c.parts[0]); }
    }
    if (c.vassal && lc.alive && !diplo.overlordOf(sim, loser)) diplo.sign(sim, 'vassal', c.vassal, loser);
    for (const w of c.reparations) {
      const amount = Math.max(1, Math.round(Math.max(0, lc.income.gold) * CONF.reparationShare));
      sim.payments.push({ from: loser, to: w, amount, until: sim.tick + CONF.reparationYears * sim.ticksPerYear });
    }
  }
  sim.markRegionsDirty();
  sim.recomputeIncome();
  sim.events.push({ kind: 'conferenceEnd', loser, taken: Object.keys(c.taken).length, log: c.log });
}

/** Раз в 12 тиков: капитуляция стран, воюющих с несколькими врагами */
export function conferenceStep(sim: Simulation) {
  if (sim.conference) return;
  for (const [cid, c] of sim.countries) {
    if (!c.alive || sim.enemiesOf(cid).length < 2) continue;
    if (willCapitulate(sim, cid, true)) { startConference(sim, cid); return; }
  }
}
