// Дипломатия: отношения, угроза, договоры, вступление союзников в войны, коалиции.
// Функции работают над состоянием Simulation (как ai.ts) — так ядро симуляции не разрастается.
import { sumMen } from '../data/units';
import { UNIT_CLASSES, type DiploAction, type DiploPreview, type ProposalKind, type Scenario, type Treaty, type TreatyKind } from '../data/types';
import { totalMen } from './battle';
import type { Simulation } from './Simulation';
import { rulerOpinion } from './rulers';

export const DIPLO = {
  giftGold: 50,
  giftRel: 15,
  giftCooldownYears: 1,
  tradeGold: 0.08,       // +8% «чистого» золота за каждое торговое соглашение (до 3)
  maxTrades: 3,
  maxAlliances: 2,       // союзов у страны (плейтест 3: блоки ИИ были слишком большими)
  tribute: 0.25,         // вассал отдаёт четверть золота
  pactBreakThreat: 10,
  threatPerProvince: 3,  // за провинцию, отнятую по миру
  threatAnnex: 2,        // за провинцию при аннексии
  threatColonize: 0.4,
  threatDecay: 0.85,     // в год
  coalitionThreat: 25,
  coalitionWarThreat: 45,
  /** перемирие после мира, игровых лет (плейтест 4: «мир можно оборвать сразу») */
  truceYears: 5,
  /** сколько участников коалиции реально вступает в войну (плейтест 4: «вступились 23 государства») */
  coalitionJoinMax: 3,
  /**
   * Коалиция (просьба владельца 2026-12-12: «боты со всем миром делают коалиции» — в 1914 г. было по 17–23 страны из 30):
   * только соседи цели, которые её всерьёз боятся (мнение < coalitionOpinion), не больше coalitionMax самых напуганных,
   * и каждая страна — не больше чем в одной коалиции (против самого опасного соседа).
   */
  coalitionMax: 5,
  coalitionOpinion: -25,
};

/** Исторические соперники: стартовые отношения */
const RIVALS: [string, string, number][] = [
  ['rome', 'carthage', -35], ['egypt', 'seleucid', -40], ['macedon', 'egypt', -20], ['macedon', 'thrace', -15],
  ['qin', 'zhao', -35], ['qin', 'chu', -30], ['qi', 'yan', -20], ['zhao', 'yan', -15], ['xiongnu', 'yan', -25],
  ['xiongnu', 'zhao', -25], ['maurya', 'kalinga', -40], ['rome', 'gauls', -20], ['carthage', 'numidia', -10],
  ['seleucid', 'pontus', -10], ['scythians', 'sarmatians', -20], ['rome', 'illyria', -10],
];

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Стартовые отношения и договоры. Сценарий может задать свои; иначе — соперники античности (264 г. до н.э.) */
export function initRelations(sim: Simulation, sc?: Scenario) {
  for (const [a, b, v] of sc?.relations ?? RIVALS) {
    if (sim.countries.has(a) && sim.countries.has(b)) sim.relBase.set(key(a, b), Math.max(-100, Math.min(100, v)));
  }
  for (const t of sc?.treaties ?? []) {
    if (!sim.countries.has(t.a) || !sim.countries.has(t.b) || t.a === t.b || findTreaty(sim, t.kind, t.a, t.b)) continue;
    // союзов не больше, чем разрешено правилами
    if (t.kind === 'alliance' && (alliesOf(sim, t.a).length >= DIPLO.maxAlliances || alliesOf(sim, t.b).length >= DIPLO.maxAlliances)) continue;
    if (t.kind === 'vassal' && overlordOf(sim, t.b)) continue;
    sim.treaties.push({ kind: t.kind, a: t.a, b: t.b, since: 0 });
  }
}

export function addRel(sim: Simulation, a: string, b: string, d: number) {
  const k = key(a, b);
  sim.relBase.set(k, Math.max(-100, Math.min(100, (sim.relBase.get(k) ?? 0) + d)));
}

export function findTreaty(sim: Simulation, kind: TreatyKind, a: string, b: string): Treaty | undefined {
  return sim.treaties.find((t) => t.kind === kind && ((t.a === a && t.b === b) || (kind !== 'vassal' && t.a === b && t.b === a)));
}
export const allied = (sim: Simulation, a: string, b: string) => !!findTreaty(sim, 'alliance', a, b);
export const pact = (sim: Simulation, a: string, b: string) => !!findTreaty(sim, 'pact', a, b);
export const trading = (sim: Simulation, a: string, b: string) => !!findTreaty(sim, 'trade', a, b);
export const overlordOf = (sim: Simulation, c: string) => sim.treaties.find((t) => t.kind === 'vassal' && t.b === c)?.a ?? null;
export const vassalsOf = (sim: Simulation, c: string) => sim.treaties.filter((t) => t.kind === 'vassal' && t.a === c).map((t) => t.b);
export const alliesOf = (sim: Simulation, c: string) => sim.treaties.filter((t) => t.kind === 'alliance' && (t.a === c || t.b === c)).map((t) => (t.a === c ? t.b : t.a));

/** Свободный проход войск: союзники, сюзерен и вассалы */
export function friendly(sim: Simulation, a: string, b: string): boolean {
  if (a === b) return true;
  return allied(sim, a, b) || overlordOf(sim, a) === b || overlordOf(sim, b) === a;
}

/** Соседи по суше и проливам */
export function neighborsOf(sim: Simulation, c: string): Set<string> {
  const out = new Set<string>();
  for (const [p, o] of sim.owners) {
    if (o !== c) continue;
    const pr = sim.prov(p);
    for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) {
      const on = sim.owners.get(n);
      if (on && on !== c) out.add(on);
    }
  }
  return out;
}

/** Военная сила страны (с учётом поколений через численность и опыт) */
export function power(sim: Simulation, c: string): number {
  let p = 0;
  for (const a of sim.armies.values()) if (a.owner === c) p += totalMen(a) * (0.6 + 0.4 * a.morale) * (1 + 0.1 * a.exp) * (1 + 0.3 * (sumMen(a.gen) / UNIT_CLASSES.length - 1));
  return p + (sim.countries.get(c)?.provinces ?? 0) * 150; // ополчение/потенциал
}

/** Что страна from думает о стране about */
export function opinion(sim: Simulation, from: string, about: string, nb?: Set<string>): number {
  if (from === about) return 100;
  let v = sim.relBase.get(key(from, about)) ?? 0;
  if (sim.atWar(from, about)) v -= 100;
  if (allied(sim, from, about)) v += 30;
  if (pact(sim, from, about)) v += 10;
  if (trading(sim, from, about)) v += 10;
  if (overlordOf(sim, about) === from || overlordOf(sim, from) === about) v += 20;
  const threat = sim.countries.get(about)?.threat ?? 0;
  const isNb = (nb ?? neighborsOf(sim, from)).has(about);
  v -= threat * (isNb ? 1 : 0.35);
  if (sim.coalitions.get(about)?.has(from)) v -= 25;
  v += rulerOpinion(sim.countries.get(about)); // правитель: Дипломат +15, Тиран −10, черты
  // общий враг сближает
  if (sim.enemiesOf(from).some((e) => sim.atWar(about, e))) v += 20;
  return Math.round(Math.max(-200, Math.min(200, v)));
}

export function addThreat(sim: Simulation, c: string, amount: number) {
  const s = sim.countries.get(c);
  if (s) s.threat = Math.min(100, s.threat + amount);
}

// ---------------- предложения ----------------
function needTech(sim: Simulation, c: string, action: DiploAction): string | null {
  if ((action === 'alliance' || action === 'vassalize') && !sim.hasTech(c, 'diplomacy')) return 'нужна технология «Дипломатия»';
  if (action === 'trade' && !sim.hasTech(c, 'coinage')) return 'нужна технология «Чеканка монеты»';
  return null;
}

/** Оценка: согласится ли to на действие from, и почему */
export function evaluate(sim: Simulation, from: string, to: string, action: DiploAction): DiploPreview {
  const reasons: { text: string; value: number }[] = [];
  const no = (text: string): DiploPreview => ({ action, accept: false, reasons: [{ text, value: -999 }] });
  const tc = sim.countries.get(to), fc = sim.countries.get(from);
  if (!tc?.alive || !fc?.alive || from === to) return no('страна недоступна');
  const tech = needTech(sim, from, action);
  if (tech) return no(tech);
  const atWar = sim.atWar(from, to);
  const op = opinion(sim, to, from);
  const pf = power(sim, from), pt = power(sim, to);
  switch (action) {
    case 'gift': {
      if (fc.gold < DIPLO.giftGold) return no(`нужно ${DIPLO.giftGold} золота`);
      if ((sim.giftUntil.get(`${from}>${to}`) ?? 0) > sim.tick) return no('подарок уже был недавно');
      return { action, accept: true, reasons: [{ text: `+${DIPLO.giftRel} к отношениям за ${DIPLO.giftGold} золота`, value: DIPLO.giftRel }] };
    }
    case 'cancelPact': case 'cancelAlliance': case 'cancelTrade': case 'cancelAccess': case 'releaseVassal':
      return { action, accept: true, reasons: [{ text: 'разрыв договора ухудшит отношения', value: -20 }] };
    case 'pact': {
      if (atWar) return no('идёт война — сначала мир');
      if (pact(sim, from, to)) return no('пакт уже заключён');
      reasons.push({ text: 'отношения', value: op });
      if (pf > pt * 1.3) reasons.push({ text: 'вы сильнее — они опасаются войны', value: 20 });
      if (sim.enemiesOf(to).length) reasons.push({ text: 'они воюют и хотят спокойного тыла', value: 15 });
      reasons.push({ text: 'базовая готовность', value: 10 });
      break;
    }
    case 'trade': {
      if (atWar) return no('идёт война');
      if (trading(sim, from, to)) return no('торговля уже идёт');
      if (sim.treaties.filter((t) => t.kind === 'trade' && (t.a === to || t.b === to)).length >= DIPLO.maxTrades) return no('у них уже много торговых партнёров');
      reasons.push({ text: 'отношения', value: op });
      reasons.push({ text: 'торговля выгодна обоим', value: 15 });
      if (!sim.hasTech(to, 'coinage')) reasons.push({ text: 'у них нет «Чеканки монеты»', value: -10 });
      break;
    }
    case 'alliance': {
      if (atWar) return no('идёт война');
      if (allied(sim, from, to)) return no('союз уже заключён');
      if (overlordOf(sim, to)) return no('они вассал другой страны');
      // плейтест 7: вассал воюет только вместе с сюзереном — своих союзов у него нет
      if (overlordOf(sim, from)) return no('вассал не заключает союзов — за него решает сюзерен');
      // блоки не разрастаются: у каждой страны не больше DIPLO.maxAlliances союзов
      if (alliesOf(sim, to).length >= DIPLO.maxAlliances) return no(`у них уже ${DIPLO.maxAlliances} союза — больше не берут`);
      if (alliesOf(sim, from).length >= DIPLO.maxAlliances && !sim.players.has(from)) return no('у нас уже слишком много союзов');
      reasons.push({ text: 'отношения', value: op - 30 });
      const common = sim.enemiesOf(from).filter((e) => sim.atWar(to, e)).length > 0;
      if (common) reasons.push({ text: 'общий враг', value: 25 });
      const sharedThreat = [...sim.coalitions.entries()].some(([, m]) => m.has(to) && m.has(from));
      if (sharedThreat) reasons.push({ text: 'общая угроза (коалиция)', value: 20 });
      if (sim.enemiesOf(from).length && !common) reasons.push({ text: 'не хотят втягиваться в ваши войны', value: -20 });
      if (pf < pt * 0.3) reasons.push({ text: 'вы слишком слабы как союзник', value: -15 });
      break;
    }
    case 'vassalize': {
      if (atWar) return no('идёт война — вассалитет можно потребовать в мирном договоре');
      if (overlordOf(sim, from)) return no('вассал не может брать вассалов');
      if (overlordOf(sim, to)) return no('они уже вассал');
      if (sim.players.has(to)) reasons.push({ text: 'решает другой игрок', value: 0 });
      const ratio = pt > 0 ? pf / pt : 9;
      reasons.push({ text: `соотношение сил ×${ratio.toFixed(1)}`, value: Math.round((ratio - 4) * 12) });
      reasons.push({ text: 'отношения', value: Math.round(op / 2) });
      if (tc.provinces > 12) reasons.push({ text: 'слишком большая страна, чтобы подчиниться', value: -40 });
      break;
    }
  }
  const sum = reasons.reduce((s, r) => s + r.value, 0);
  return { action, accept: sum >= 0, reasons };
}

/** Применить договор */
export function sign(sim: Simulation, kind: TreatyKind, a: string, b: string) {
  if (kind === 'vassal') {
    // вассал не держит своих вассалов (плейтест 4): подчинённый уходит к верховному сюзерену
    for (let ov = overlordOf(sim, a); ov; ov = overlordOf(sim, a)) a = ov;
    if (a === b || overlordOf(sim, b)) return;
  }
  // новый вассал теряет все свои союзы (плейтест 7: «вассал сам вступил в войну против моего союзника»)
  if (kind === 'vassal') sim.treaties = sim.treaties.filter((t) => !(t.kind === 'alliance' && (t.a === b || t.b === b)));
  sim.treaties.push({ kind, a, b, since: sim.tick });
  if (kind === 'vassal') syncVassals(sim);
  sim.recomputeIncome();
}

function cancel(sim: Simulation, kind: TreatyKind, a: string, b: string) {
  const before = sim.treaties.length;
  sim.treaties = sim.treaties.filter((t) => !(t.kind === kind && ((t.a === a && t.b === b) || (kind !== 'vassal' && t.a === b && t.b === a))));
  if (sim.treaties.length !== before) { addRel(sim, a, b, -20); sim.recomputeIncome(); }
}

const ACTION_TREATY: Partial<Record<DiploAction, TreatyKind>> = { pact: 'pact', alliance: 'alliance', trade: 'trade' };

/** Действие страны from в адрес to. Игроку-человеку уходит предложение, ИИ решает сразу. */
export function act(sim: Simulation, from: string, to: string, action: DiploAction): boolean {
  const ev = evaluate(sim, from, to, action);
  const veto = ev.reasons.some((r) => r.value === -999);
  if (veto) { sim.events.push({ kind: 'cannotRecruit', owner: from, reason: ev.reasons[0].text }); return false; }
  switch (action) {
    case 'gift':
      sim.countries.get(from)!.gold -= DIPLO.giftGold;
      addRel(sim, from, to, DIPLO.giftRel);
      sim.giftUntil.set(`${from}>${to}`, sim.tick + sim.ticksPerYear * DIPLO.giftCooldownYears);
      sim.events.push({ kind: 'diplo', from, to, action, accepted: true });
      return true;
    case 'cancelPact': cancel(sim, 'pact', from, to); return true;
    case 'cancelAlliance': cancel(sim, 'alliance', from, to); return true;
    case 'cancelTrade': cancel(sim, 'trade', from, to); return true;
    case 'cancelAccess': cancel(sim, 'access', from, to); return true;
    case 'releaseVassal': cancel(sim, 'vassal', from, to); addRel(sim, from, to, 40); return true;
  }
  const proposal = action as ProposalKind;
  if (sim.players.has(to)) {
    sim.pendingProposals.add(`${from}>${to}>${proposal}`);
    sim.events.push({ kind: 'proposal', from, to, proposal });
    return true;
  }
  if (ev.accept) apply(sim, from, to, proposal);
  else addRel(sim, from, to, -3); // отказ немного охлаждает
  sim.events.push({ kind: 'diplo', from, to, action, accepted: ev.accept });
  return ev.accept;
}

function apply(sim: Simulation, from: string, to: string, p: ProposalKind) {
  if (p === 'vassalize') sign(sim, 'vassal', from, to);
  else sign(sim, ACTION_TREATY[p]!, from, to);
}

/** Ответ игрока на предложение */
export function answer(sim: Simulation, to: string, from: string, p: ProposalKind, accept: boolean) {
  const k = `${from}>${to}>${p}`;
  if (!sim.pendingProposals.has(k)) return;
  sim.pendingProposals.delete(k);
  if (accept) apply(sim, from, to, p);
  sim.events.push({ kind: 'diplo', from, to, action: p, accepted: accept });
}

// ---------------- войны ----------------
/** Можно ли объявить войну (null — можно) */
export function warBlock(sim: Simulation, a: string, b: string): string | null {
  if (allied(sim, a, b)) return 'это ваш союзник — сначала разорвите союз';
  if (overlordOf(sim, a)) return 'вассал не может объявлять войны';
  if (overlordOf(sim, b) === a || overlordOf(sim, a) === b) return 'нельзя воевать со своим вассалом/сюзереном';
  const until = sim.truces.get(key(a, b)) ?? 0;
  if (until > sim.tick) return `перемирие — ещё ${Math.max(1, Math.ceil((until - sim.tick) / sim.ticksPerYear))} г.`;
  return null;
}

/**
 * Кто из коалиции против target реально вступает в войну: только ИИ, граничащие с target,
 * и не больше DIPLO.coalitionJoinMax самых сильных (раньше вступали все соседи соседей — десятки стран).
 */
export function coalitionJoiners(sim: Simulation, target: string): string[] {
  const coal = sim.coalitions.get(target);
  if (!coal) return [];
  const nb = neighborsOf(sim, target);
  // вассалы в коалициях не воюют — они воюют только за сюзерена (плейтест 7)
  return [...coal].filter((m) => !sim.players.has(m) && nb.has(m) && sim.countries.get(m)?.alive && !overlordOf(sim, m))
    .sort((x, y) => power(sim, y) - power(sim, x) || (x < y ? -1 : 1))
    .slice(0, DIPLO.coalitionJoinMax);
}

/**
 * Кто вступится за defender, если attacker на него нападёт (без проверки пактов и уже идущих войн —
 * их проверяет join в onWar). Игрок-человек вступается только по своему союзу/вассалитету, но не по коалиции.
 */
export function defenderSide(sim: Simulation, attacker: string, defender: string): string[] {
  const out = new Set<string>();
  for (const al of alliesOf(sim, defender)) out.add(al);
  for (const v of vassalsOf(sim, defender)) out.add(v);
  const ov = overlordOf(sim, defender); if (ov) out.add(ov);
  for (const m of coalitionJoiners(sim, attacker)) out.add(m);
  out.delete(attacker); out.delete(defender);
  return [...out];
}

/** То же, но с теми проверками, что реально применятся (для предупреждения в окне объявления войны) */
export function willJoinDefender(sim: Simulation, attacker: string, defender: string): string[] {
  return defenderSide(sim, attacker, defender).filter((x) => {
    if (!sim.countries.get(x)?.alive || friendly(sim, x, attacker)) return false;
    const bound = vassalsOf(sim, defender).includes(x) || overlordOf(sim, defender) === x;
    if (!vassalMayJoin(sim, x, attacker, bound)) return false;
    return bound || !pact(sim, x, attacker);
  });
}

/**
 * Вассал воюет только вместе с сюзереном (плейтест 7): не вступает в чужие войны по союзу или коалиции
 * и никогда не воюет против сюзерена, его союзников и других его вассалов.
 */
function vassalMayJoin(sim: Simulation, country: string, enemy: string, bound: boolean): boolean {
  const ov = overlordOf(sim, country);
  if (!ov) return true;
  if (!bound) return false;
  return ov !== enemy && !friendly(sim, ov, enemy);
}

/** После объявления войны: разрыв пакта, союзники и вассалы вступают в войну */
export function onWar(sim: Simulation, attacker: string, defender: string) {
  if (pact(sim, attacker, defender)) {
    sim.treaties = sim.treaties.filter((t) => !(t.kind === 'pact' && ((t.a === attacker && t.b === defender) || (t.a === defender && t.b === attacker))));
    addThreat(sim, attacker, DIPLO.pactBreakThreat);
    for (const c of sim.countries.keys()) if (c !== attacker) addRel(sim, c, attacker, -5);
    sim.events.push({ kind: 'treatyBroken', by: attacker, with: defender, treaty: 'pact' });
  }
  addRel(sim, attacker, defender, -30);
  const join = (ally: string, enemy: string, side: string, bound = false) => {
    if (ally === enemy || sim.atWar(ally, enemy) || !sim.countries.get(ally)?.alive) return;
    if (friendly(sim, ally, enemy)) return; // союзник обеих сторон остаётся в стороне
    if (!vassalMayJoin(sim, ally, enemy, bound)) return; // вассал — только за своего сюзерена
    // пакт о ненападении соблюдается: не вступаем в войну против партнёра по пакту
    // (кроме вассалов и сюзерена — они обязаны воевать вместе)
    if (!bound && pact(sim, ally, enemy)) return;
    if (!bound && sim.truceWith(ally, enemy)) return; // перемирие соблюдается
    // кто в этой войне обороняется: союзник обороняющегося — он сам, союзник нападающего — его враг (для военной усталости)
    sim.wars.push({ a: ally, b: enemy, since: sim.tick, defender: side === defender ? ally : enemy });
    sim.events.push({ kind: 'allyJoined', ally, side, enemy });
  };
  // за обороняющегося: все союзники, сюзерен, вассалы, коалиция против агрессора
  for (const x of defenderSide(sim, attacker, defender)) {
    const bound = vassalsOf(sim, defender).includes(x) || overlordOf(sim, defender) === x;
    join(x, attacker, defender, bound);
  }
  // за нападающего: вассалы всегда, союзники-ИИ — если не плохо к нему относятся (плейтест 4: «не все войны общие»)
  for (const v of vassalsOf(sim, attacker)) join(v, defender, attacker, true);
  for (const al of alliesOf(sim, attacker)) if (!sim.players.has(al) && opinion(sim, al, attacker) > 0) join(al, defender, attacker);
  // нападение коалиции: присоединяются соседи цели из коалиции (не больше DIPLO.coalitionJoinMax)
  if (sim.coalitions.get(defender)?.has(attacker)) for (const m of coalitionJoiners(sim, defender)) join(m, defender, attacker);
  syncVassals(sim); // вассалы вступивших союзников тоже воюют
  notifyAllies(sim);
}

/**
 * Вассал воюет во всех войнах сюзерена (плейтест 7: «вассал не присоединился к моим войнам» — раньше он вступал,
 * только когда сюзерен сам объявлял войну или на него нападали, но не когда сюзерен вступался за союзника).
 * Вызывается после каждого изменения войн и раз в 12 тиков (Simulation.step).
 */
export function syncVassals(sim: Simulation) {
  for (const t of [...sim.treaties]) {
    if (t.kind !== 'vassal') continue;
    const v = t.b, ov = t.a;
    if (!sim.countries.get(v)?.alive || !sim.countries.get(ov)?.alive) continue;
    for (const w of sim.wars.filter((x) => x.a === ov || x.b === ov)) {
      const enemy = w.a === ov ? w.b : w.a;
      if (enemy === v || sim.atWar(v, enemy) || friendly(sim, v, enemy) || !sim.countries.get(enemy)?.alive) continue;
      // обороняется сюзерен — обороняется и вассал (для военной усталости)
      const ovDefends = (w.defender ?? w.b) === ov;
      sim.wars.push({ a: v, b: enemy, since: sim.tick, defender: ovDefends ? v : enemy });
      sim.events.push({ kind: 'allyJoined', ally: v, side: ov, enemy });
    }
  }
}

/**
 * Раз в 12 тиков: порядок у вассалов (чинит и старые сохранения) — союзов у вассала нет,
 * войны против сюзерена и его союзников/вассалов заканчиваются белым миром, войны сюзерена — общие.
 */
export function vassalStep(sim: Simulation) {
  const vassals = new Set(sim.treaties.filter((t) => t.kind === 'vassal').map((t) => t.b));
  if (!vassals.size) return;
  const before = sim.treaties.length;
  sim.treaties = sim.treaties.filter((t) => !(t.kind === 'alliance' && (vassals.has(t.a) || vassals.has(t.b))));
  if (sim.treaties.length !== before) sim.invalidateOpinions();
  for (const v of [...vassals].sort()) {
    const ov = overlordOf(sim, v);
    if (!ov) continue;
    for (const e of sim.enemiesOf(v)) if (e === ov || friendly(sim, ov, e)) sim.makePeace(v, e, []);
  }
  syncVassals(sim);
}

/** Вассал не заключает отдельный мир, пока его сюзерен воюет с этой страной (мир заключает сюзерен) */
export function separatePeaceBlock(sim: Simulation, a: string, b: string): string | null {
  for (const [x, y] of [[a, b], [b, a]]) {
    const ov = overlordOf(sim, x);
    if (ov && sim.atWar(ov, y)) return `${x === a ? 'мы' : 'они'} вассал — мир заключает сюзерен`;
  }
  return null;
}

/**
 * Союзник игрока воюет, а игрок — нет (союзник напал сам, или вступил за своего союзника):
 * игроку приходит предложение вступиться (кнопка «Вступить» → joinWar). Раз на пару «союзник—враг».
 */
function notifyAllies(sim: Simulation) {
  for (const p of sim.players) {
    if (!sim.countries.get(p)?.alive) continue;
    for (const al of [...alliesOf(sim, p), ...vassalsOf(sim, p)]) {
      for (const e of sim.enemiesOf(al)) {
        if (e === p || sim.atWar(p, e) || friendly(sim, p, e)) continue;
        const k = `${p}>${al}>${e}`;
        if (sim.allyCalls.has(k)) continue;
        sim.allyCalls.add(k);
        sim.events.push({ kind: 'allyAtWar', to: p, ally: al, enemy: e });
      }
    }
  }
}

/** Почему нельзя вступить в войну союзника (null — можно) */
export function joinBlock(sim: Simulation, country: string, ally: string, enemy: string): string | null {
  if (!friendly(sim, country, ally) || country === ally) return 'это не наш союзник';
  if (!sim.atWar(ally, enemy)) return 'союзник уже не воюет с ними';
  if (sim.atWar(country, enemy)) return 'мы уже воюем с ними';
  if (friendly(sim, country, enemy)) return 'они тоже наши союзники';
  if (overlordOf(sim, country) && overlordOf(sim, country) !== ally) return 'вассал воюет только за сюзерена';
  if (sim.truceWith(country, enemy)) return 'с ними перемирие';
  return null;
}

/** Вступить в войну союзника: мы на его стороне (оборона, если обороняется он) */
export function joinWar(sim: Simulation, country: string, ally: string, enemy: string) {
  const block = joinBlock(sim, country, ally, enemy);
  if (block) { sim.events.push({ kind: 'cannotRecruit', owner: country, reason: block }); return; }
  if (pact(sim, country, enemy)) {
    sim.treaties = sim.treaties.filter((t) => !(t.kind === 'pact' && ((t.a === country && t.b === enemy) || (t.a === enemy && t.b === country))));
    sim.events.push({ kind: 'treatyBroken', by: country, with: enemy, treaty: 'pact' });
  }
  const w = sim.wars.find((x) => (x.a === ally && x.b === enemy) || (x.a === enemy && x.b === ally));
  const allyDefends = (w?.defender ?? w?.b) === ally;
  sim.wars.push({ a: country, b: enemy, since: sim.tick, defender: allyDefends ? country : enemy });
  addRel(sim, country, enemy, -20);
  sim.events.push({ kind: 'allyJoined', ally: country, side: ally, enemy });
  syncVassals(sim); // наши вассалы вступают вместе с нами
}

// ---------------- раз в год ----------------
export function yearly(sim: Simulation) {
  for (const [k, v] of sim.relBase) sim.relBase.set(k, v > 0 ? Math.max(0, v - 2) : Math.min(0, v + 2));
  for (const c of sim.countries.values()) c.threat *= DIPLO.threatDecay;
  for (const [k, until] of [...sim.truces]) if (until <= sim.tick) sim.truces.delete(k);
  // вассал не держит своих вассалов (плейтест 4; чинит и старые сохранения): подчинённые уходят к его сюзерену
  for (const t of sim.treaties) if (t.kind === 'vassal') { const top = overlordOf(sim, t.a); if (top && top !== t.b) t.a = top; }
  // напоминания «союзник воюет»: забываем закончившиеся войны, проверяем новые союзы
  for (const k of [...sim.allyCalls]) { const [, al, e] = k.split('>'); if (!sim.atWar(al, e)) sim.allyCalls.delete(k); }
  notifyAllies(sim);
  updateCoalitions(sim);
}

function updateCoalitions(sim: Simulation) {
  // самые опасные — первыми: страна вступает только в одну коалицию
  const targets = [...sim.countries].filter(([, c]) => c.alive).sort((a, b) => b[1].threat - a[1].threat || (a[0] < b[0] ? -1 : 1));
  const busy = new Set<string>();
  for (const [target] of sim.countries) if (!sim.countries.get(target)!.alive) sim.coalitions.delete(target);
  for (const [target, c] of targets) {
    if (c.threat < DIPLO.coalitionThreat * 0.6) { sim.coalitions.delete(target); continue; }
    const prev = sim.coalitions.get(target);
    if (c.threat < DIPLO.coalitionThreat && !prev) continue;
    // кандидаты: только соседи цели (раньше — и соседи соседей: в коалицию попадал весь мир)
    // игроки-люди в коалиции не записываются (воевать за них решают они сами), страны с пактом о ненападении с целью — тоже,
    // вассалы в коалиции не входят — воюют только за сюзерена (плейтест 7)
    const cand = [...neighborsOf(sim, target)].filter((m) => sim.countries.get(m)?.alive && !busy.has(m) && !sim.players.has(m) && !overlordOf(sim, m)
      && !friendly(sim, m, target) && !pact(sim, m, target))
      .map((m) => ({ m, op: opinion(sim, m, target) }))
      // уже состоящие держатся, пока мнение не выше половины порога (без «мигания» состава)
      .filter((x) => x.op < (prev?.has(x.m) ? DIPLO.coalitionOpinion / 2 : DIPLO.coalitionOpinion))
      .sort((a, b) => Number(!!prev?.has(b.m)) - Number(!!prev?.has(a.m)) || a.op - b.op || (a.m < b.m ? -1 : 1))
      .slice(0, DIPLO.coalitionMax);
    const members = cand.map((x) => x.m).sort();
    if (members.length < 2) { sim.coalitions.delete(target); continue; }
    for (const m of members) busy.add(m);
    sim.coalitions.set(target, new Set(members));
    // событие — только когда коалиция складывается (раньше — при каждом новом участнике: спам уведомлений)
    if (!prev) sim.events.push({ kind: 'coalition', against: target, members });
    // очень опасный агрессор — коалиция нападает сама (только ИИ)
    if (c.threat >= DIPLO.coalitionWarThreat && !members.some((m) => sim.atWar(m, target))) {
      const ai = members.filter((m) => !sim.players.has(m) && !pact(sim, m, target));
      const pw = ai.reduce((s, m) => s + power(sim, m), 0);
      if (ai.length && pw > power(sim, target) * 1.2) {
        const lead = ai.sort((x, y) => power(sim, y) - power(sim, x))[0];
        if (!warBlock(sim, lead, target)) sim.declareWar(lead, target);
      }
    }
  }
}
