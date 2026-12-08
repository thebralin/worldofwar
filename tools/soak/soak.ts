// Обкатка: одна партия ботов (все страны под ИИ) — статистика по годам, проверки целостности, ошибки.
// npx tsx tools/soak/soak.ts <сценарий> <зерно> <лет> <файл.json>
// Запускает batch.mjs (по 3 партии одновременно); сводный отчёт — report.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/Simulation';
import { Rng } from '../../src/sim/rng';
import { filterSnapshot } from '../../src/sim/fog';
import { UNIT_CLASSES, type MapData, type SaveGame, type Scenario } from '../../src/data/types';
import { SHIP_CLASSES } from '../../src/data/ships';
import { BUILDING_BY_ID } from '../../src/data/buildings';
import { corpsOf } from '../../src/sim/command';
import * as conference from '../../src/sim/conference';
import { RULER, hasPerson } from '../../src/data/rulers';

const [scenarioId = '264bc', seedArg = '1', yearsArg = '300', out = 'soak.json'] = process.argv.slice(2);
const seed = +seedArg, years = +yearsArg;
const root = join(import.meta.dirname, '../..');
const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;

const sim = new Simulation(map, scenario);
// SOAK_PLAYER=rome — эта страна под «пассивным игроком»: ИИ за неё не думает, на предложения и окна никто не отвечает
const PLAYER = process.env.SOAK_PLAYER || '';
// SOAK_ACCEPT=1 — «игрок» только принимает предложения мира от ИИ (новичок, который жмёт «Принять» в окне)
const ACCEPT = process.env.SOAK_ACCEPT === '1';
sim.players = new Set([PLAYER || '__none']);
sim.rng = new Rng(seed * 7919 + 13);

// ---------------- сбор ----------------
const issues = new Map<string, { count: number; first: number; example: string }>();
function issue(kind: string, example: string) {
  const x = issues.get(kind);
  if (x) { x.count++; return; }
  issues.set(kind, { count: 1, first: sim.tick, example: example.slice(0, 300) });
  // первое появление проблемы — сохранение партии для разбора (tools/soak/inspect.ts)
  if (process.env.SOAK_SAVES !== '0') {
    try { writeFileSync(`${out}.${issues.size}.save.json`, JSON.stringify({ kind, example, tick: sim.tick, sim: sim.toSave() })); } catch { /* не важно */ }
  }
}
const bad = (v: unknown) => typeof v !== 'number' || !Number.isFinite(v);
const events: Record<string, number> = {};
const eventsByEra: Record<number, Record<string, number>> = {};
const yearly: Record<string, number | string>[] = [];
const firstEra: Record<number, number> = {};
const eliminated: { year: number; country: string; by: string }[] = [];
const tickMs: number[] = [];
let maxTickMs = 0, maxTickAt = 0;
// бои: состав сторон по веткам → победитель (для оценки баланса веток)
interface BattleRec { province: number; attC: string; era: number; terrain: string; att: Record<string, number>; def: Record<string, number>; attAir: number; defAir: number; attWon?: boolean; attMen: number; defMen: number; attLoss?: number; defLoss?: number }
const battleMix = new Map<number, BattleRec>();
const battles: BattleRec[] = [];
// застрявшие армии и осады
const armyStill = new Map<number, { prov: number; since: number }>();
// по тикам: последняя провинция, тик последнего перехода и боя каждой армии (проверка раз в 12 тиков иначе
// не видит армию, которая ходит туда-сюда ровно с этим периодом — обкатка, раунд 8)
const armyLast = new Map<number, { prov: number; movedAt: number; battleAt: number }>();
function trackArmies() {
  for (const a of sim.armies.values()) {
    const l = armyLast.get(a.id);
    if (!l) { armyLast.set(a.id, { prov: a.province, movedAt: sim.tick, battleAt: a.inBattle ? sim.tick : -1 }); continue; }
    if (l.prov !== a.province) { l.prov = a.province; l.movedAt = sim.tick; }
    if (a.inBattle) l.battleAt = sim.tick;
  }
}
const siegeStill = new Map<number, { progress: number; since: number }>();
const warLen: number[] = [];

const worldEraOf = () => sim.worldEra;

function mixOf(ids: number[]): { mix: Record<string, number>; men: number } {
  const mix: Record<string, number> = {};
  let men = 0;
  for (const id of ids) {
    const a = sim.armies.get(id);
    if (!a) continue;
    for (const c of UNIT_CLASSES) if (a.men[c] > 0) { mix[c] = (mix[c] ?? 0) + a.men[c]; men += a.men[c]; }
  }
  for (const k in mix) mix[k] = Math.round((mix[k] / Math.max(1, men)) * 100) / 100;
  return { mix, men };
}

function recordBattles() {
  for (const b of sim.battles.values()) {
    if (battleMix.has(b.id)) continue;
    const A = mixOf(b.attackers), D = mixOf(b.defenders);
    const p = sim.prov(b.province);
    battleMix.set(b.id, {
      province: b.province, attC: b.attackerCountry, era: sim.countries.get(b.attackerCountry)?.era ?? 0, terrain: p.terrain, att: A.mix, def: D.mix, attMen: A.men, defMen: D.men,
      attAir: sim.sideBonus(b.attackerCountry, b.province, false).air ?? 0, defAir: sim.sideBonus(b.defenderCountry, b.province, true).air ?? 0,
    });
  }
}

function checkInvariants() {
  for (const c of sim.countries.values()) {
    for (const k of ['gold', 'production', 'science', 'manpower', 'upkeep', 'threat', 'legitimacy', 'exhaustion'] as const) if (bad(c[k])) issue(`NaN в стране: ${k}`, `${c.id} ${k}=${c[k]}`);
    for (const k of ['gold', 'production', 'science', 'manpower'] as const) if (bad(c.income[k])) issue(`NaN в доходе: ${k}`, `${c.id}`);
    for (const k of UNIT_CLASSES) if (bad(c.gens[k])) issue('NaN в поколениях страны', `${c.id} ${k}`);
    if (c.alive && c.provinces === 0) issue('живая страна без провинций', c.id);
    if (!c.alive && c.provinces > 0) issue('мёртвая страна с провинциями', `${c.id} ${c.provinces}`);
    if (c.alive && c.gold < -5000) issue('огромный долг золота', `${c.id} ${Math.round(c.gold)}`);
    if (c.manpower < -1) issue('отрицательные людские ресурсы', `${c.id} ${Math.round(c.manpower)}`);
    if (c.production < -1) issue('отрицательное производство', `${c.id} ${Math.round(c.production)}`);
  }
  for (const a of sim.armies.values()) {
    let men = 0;
    for (const c of UNIT_CLASSES) {
      if (bad(a.men[c])) issue('NaN в армии (люди)', `${a.owner} ${a.name} ${c}`);
      else if (a.men[c] < -0.01) issue('отрицательные люди в армии', `${a.owner} ${a.name} ${c}=${a.men[c]}`);
      if (bad(a.gen[c])) issue('NaN в армии (поколение)', `${a.owner} ${a.name} ${c}`);
      men += a.men[c] || 0;
    }
    if (bad(a.morale) || a.morale < -0.001 || a.morale > 1.001) issue('мораль армии вне 0..1', `${a.owner} ${a.morale}`);
    if (bad(a.exp)) issue('NaN в опыте армии', a.owner);
    if (men < 1 && !a.inBattle) issue('пустая армия (0 человек)', `${a.owner} ${a.name}`);
    const p = sim.prov(a.province);
    if (!p) issue('армия в несуществующей провинции', `${a.owner} ${a.province}`);
    else if (p.sea) issue('армия в море вне флота', `${a.owner} ${a.name} ${p.name}`);
    if (!sim.countries.get(a.owner)?.alive && a.owner !== 'rebels') issue('армия мёртвой страны', `${a.owner}`);
    if (a.inBattle && !sim.battles.has(a.inBattle)) issue('армия в несуществующем бою', `${a.owner} бой ${a.inBattle}`);
  }
  for (const b of sim.battles.values()) {
    // страна только что пала (армии удалены) — бой закроется на следующем тике
    if (!sim.countries.get(b.attackerCountry)?.alive && b.attackerCountry !== 'rebels' || !sim.countries.get(b.defenderCountry)?.alive && b.defenderCountry !== 'rebels') continue;
    if (!b.attackers.some((id) => sim.armies.has(id)) || !b.defenders.some((id) => sim.armies.has(id))) issue('бой без армий одной из сторон', `бой ${b.id} в ${sim.prov(b.province)?.name}`);
  }
  for (const f of sim.fleets.values()) {
    for (const k of SHIP_CLASSES) { if (bad(f.ships[k]) || f.ships[k] < -0.01) issue('NaN/минус в кораблях', `${f.owner} ${k}`); if (bad(f.gen[k])) issue('NaN в поколении кораблей', `${f.owner} ${k}`); }
    if (bad(f.morale)) issue('NaN в морали флота', f.owner);
    if (SHIP_CLASSES.every((k) => f.ships[k] <= 0.01)) issue('флот без кораблей', `${f.owner} ${f.name}`);
    for (const a of f.cargo) if (sim.armies.has(a.id)) issue('армия одновременно на борту и на суше', `${a.owner} ${a.name}`);
  }
  for (const w of sim.airWings.values()) {
    if (bad(w.str) || bad(w.gen)) issue('NaN в эскадрилье', `${w.owner} ${w.name}`);
    if (!sim.countries.get(w.owner)?.alive) issue('эскадрилья мёртвой страны', w.owner);
  }
  for (const [pid, o] of sim.owners) if (o !== 'rebels' && !sim.countries.has(o)) issue('провинция у неизвестной страны', `${pid} ${o}`);
  for (const w of sim.wars) if (!sim.countries.get(w.a)?.alive && w.a !== 'rebels' || !sim.countries.get(w.b)?.alive && w.b !== 'rebels') issue('война с мёртвой страной', `${w.a}-${w.b}`);
  // застревание: армия с путём не сдвинулась за 2 года; осада без прогресса 2 года
  for (const a of sim.armies.values()) {
    const s = armyStill.get(a.id);
    const l = armyLast.get(a.id);
    // ИИ ждёт перед провинцией, где враг больше чем вдвое сильнее (Simulation.aiBalks), — это не застревание
    const blocked = a.path.length > 0 && sim.armiesAt(a.path[0]).some((o) => sim.atWar(o.owner, a.owner));
    if (!s || s.prov !== a.province || !a.path.length || a.inBattle || blocked || (l && l.battleAt > s.since)) armyStill.set(a.id, { prov: a.province, since: sim.tick });
    else if (sim.tick - s.since > 96) {
      // ходила и вернулась без единого боя — «туда-сюда» (сбивает осады); не ходила вовсе — стоит
      const kind = l && l.movedAt > s.since ? 'армия ходит туда-сюда 2+ года без боёв' : 'армия с маршрутом стоит 2+ года';
      issue(kind, `${a.owner} ${a.name} в ${sim.prov(a.province).name}, путь ${a.path.length}`); s.since = sim.tick;
    }
  }
  for (const id of armyStill.keys()) if (!sim.armies.has(id)) armyStill.delete(id);
  for (const id of armyLast.keys()) if (!sim.armies.has(id)) armyLast.delete(id);
  for (const [pid, sg] of sim.sieges) {
    const s = siegeStill.get(pid);
    if (!s || s.progress !== sg.progress) siegeStill.set(pid, { progress: sg.progress, since: sim.tick });
    // армия фронтового корпуса на ничейной земле — это держание линии, а не застревание
    // (отсчёт сбрасывается на каждой проверке, пока там армия корпуса: иначе после мира, когда корпус распущен,
    // проверка срабатывала по старой метке — армия уже уходила)
    else if (sg.note && sim.armiesAt(pid).some((a) => corpsOf(sim, a.id))) s.since = sim.tick;
    else if (sim.tick - s.since > 96) { issue('осада без прогресса 2+ года', `${sg.country} в ${sim.prov(pid).name}${sg.note ? ` (${sg.note})` : ''}`); s.since = sim.tick; }
  }
  for (const pid of siegeStill.keys()) if (!sim.sieges.has(pid)) siegeStill.delete(pid);
}

function yearSample(y: number) {
  const alive = [...sim.countries.values()].filter((c) => c.alive);
  const men: Record<string, number> = {};
  let total = 0;
  for (const a of sim.armies.values()) for (const c of UNIT_CLASSES) { men[c] = (men[c] ?? 0) + a.men[c]; total += a.men[c]; }
  const ships: Record<string, number> = {};
  for (const f of sim.fleets.values()) for (const k of SHIP_CLASSES) ships[k] = (ships[k] ?? 0) + f.ships[k];
  const eras: Record<number, number> = {};
  for (const c of alive) eras[c.era] = (eras[c.era] ?? 0) + 1;
  const gold = alive.map((c) => c.gold).sort((a, b) => a - b);
  const upk = alive.map((c) => c.upkeep / Math.max(1, c.income.gold + c.upkeep));
  const s: Record<string, number | string> = {
    y, date: sim.snapshot().year, worldEra: worldEraOf(), alive: alive.length, eras: JSON.stringify(eras),
    armies: sim.armies.size, men: Math.round(total), fleets: sim.fleets.size, wings: sim.airWings.size, wars: sim.wars.length,
    battles: sim.battles.size, sieges: sim.sieges.size, cities: sim.cities.size, colonies: sim.colonies.size,
    goldMed: Math.round(gold[gold.length >> 1] ?? 0), goldMin: Math.round(gold[0] ?? 0), inDebt: alive.filter((c) => c.gold < 0).length,
    upkeepShare: Math.round((upk.reduce((a, b) => a + b, 0) / Math.max(1, upk.length)) * 100) / 100,
    exhaustion: Math.round(alive.reduce((a, c) => a + c.exhaustion, 0) / Math.max(1, alive.length)),
    biggest: alive.reduce((m, c) => Math.max(m, c.provinces), 0),
    // власть: стран с живым правителем, из них в смуте и с легитимностью < 35 (2026-12-08)
    ruled: alive.filter((c) => hasPerson(c.gov)).length,
    smuta: alive.filter((c) => hasPerson(c.gov) && c.legitimacy < RULER.unrest).length,
    shaky: alive.filter((c) => hasPerson(c.gov) && c.legitimacy < 35).length,
    dictators: alive.filter((c) => c.gov === 'dictatorship').length,
  };
  for (const c of UNIT_CLASSES) s[`m_${c}`] = Math.round(((men[c] ?? 0) / Math.max(1, total)) * 1000) / 1000;
  for (const k of SHIP_CLASSES) s[`s_${k}`] = Math.round((ships[k] ?? 0) * 10) / 10;
  yearly.push(s);
}

/** JSON с ключами по алфавиту: порядок свойств объекта (поле undefined не попадает в сохранение) — не расхождение */
function stable(x: unknown): string {
  return JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
}
/** Сохранение → загрузка: копия должна идти точь-в-точь как оригинал (сравнение через 24 тика) */
let pending: { copy: Simulation; at: number } | null = null;
function startReloadCheck() {
  const save: SaveGame = { version: 1, name: 'soak', savedAt: '', scenarioId, year: 0, players: {}, sim: JSON.parse(JSON.stringify(sim.toSave())) };
  const copy = Simulation.fromSave(map, scenario, save);
  copy.players = new Set(sim.players); copy.paused = false;
  pending = { copy, at: sim.tick + 24 };
}

// ---------------- партия ----------------
const t0 = performance.now();
let crash: { tick: number; message: string; stack: string } | null = null;
let reloadFails = 0, reloadChecks = 0;
let fogErrors = 0;
const startEra = sim.worldEra;
const slotsBefore = new Map<number, number>();
const playerStart = PLAYER ? sim.countries.get(PLAYER)?.provinces ?? 0 : 0;
let playerWarYears = 0, playerPeaces = 0, playerLongestWar = 0;
/** Ход «игрока» после тика (и в копии для проверки сохранения — иначе она разошлась бы) */
function playerActs(s: Simulation, count: boolean) {
  if (!PLAYER) return;
  // пассивный игрок на мирной конференции пасует (в настоящей игре конференция ждёт его хода на паузе)
  if (s.conference && conference.current(s) === PLAYER) conference.act(s, PLAYER, { kind: 'pass' });
  if (ACCEPT) for (const key of [...s.pendingPeace.keys()]) if (key.endsWith('>' + PLAYER)) { s.answerPeace(PLAYER, key.split('>')[0], true); if (count) playerPeaces++; }
}
const playerWarSince = new Map<string, number>();
outer: for (let y = 0; y < years; y++) {
  const ty = performance.now();
  for (let i = 0; i < 48; i++) {
    try {
      recordBattles();
      // места в городах, где стройка завершится в этом тике (после стройки в том же тике город может уменьшиться)
      slotsBefore.clear();
      for (const [pid, k] of sim.construction) if (k.left <= 1) slotsBefore.set(pid, sim.slots(pid));
      const t1 = performance.now();
      sim.step();
      playerActs(sim, true);
      trackArmies();
      const dt = performance.now() - t1;
      if (dt > maxTickMs) { maxTickMs = dt; maxTickAt = sim.tick; }
      if (pending) {
        pending.copy.step(); playerActs(pending.copy, false); pending.copy.events = [];
        if (sim.tick >= pending.at) {
          reloadChecks++;
          if (stable(sim.toSave()) !== stable(pending.copy.toSave())) { reloadFails++; issue('сохранение → загрузка расходится', `тик ${sim.tick}`); }
          pending = null;
        }
      }
    } catch (e) {
      const err = e as Error;
      crash = { tick: sim.tick, message: err.message, stack: (err.stack ?? '').split('\n').slice(0, 8).join('\n') };
      break outer;
    }
    for (const e of sim.events) {
      events[e.kind] = (events[e.kind] ?? 0) + 1;
      const er = worldEraOf();
      (eventsByEra[er] ??= {})[e.kind] = (eventsByEra[er][e.kind] ?? 0) + 1;
      if (e.kind === 'eraUp' && firstEra[e.era] === undefined) firstEra[e.era] = y;
      if (e.kind === 'eliminated') eliminated.push({ year: y, country: e.country, by: e.by });
      // постройка встала сверх мест города (проверка в тот же тик — места могли уменьшиться позже: переезд столицы, упадок)
      if (e.kind === 'built' && !BUILDING_BY_ID.get(e.building)?.upgradeOf) {
        const list = sim.buildings.get(e.province) ?? [];
        const slots = slotsBefore.get(e.province) ?? sim.slots(e.province);
        if (list.length > slots) issue('построено сверх мест', `${sim.prov(e.province).name}: ${list.join(',')} при ${slots} местах`);
      }
      if (e.kind === 'battle') {
        for (const [id, rec] of battleMix) {
          if (sim.battles.has(id) || rec.province !== e.province) continue;
          rec.attWon = e.winner === rec.attC;
          rec.attLoss = Math.round(rec.attWon ? e.winnerLoss : e.loserLoss);
          rec.defLoss = Math.round(rec.attWon ? e.loserLoss : e.winnerLoss);
          battleMix.delete(id);
          battles.push(rec);
          break;
        }
      }
    }
    sim.events = [];
    if (sim.tick % 12 === 0) checkInvariants();
  }
  tickMs.push(performance.now() - ty);
  yearSample(y);
  yearly[yearly.length - 1].ms = Math.round(performance.now() - ty);
  for (const w of sim.wars) if ((sim.tick - w.since) / 48 > 60) issue('война длится 60+ лет', `${w.a}–${w.b} с ${Math.round(w.since / 48)} г.`);
  // туман и снимок для случайной живой страны — не должны падать
  if (y % 5 === 0) {
    try {
      const alive = [...sim.countries.values()].filter((c) => c.alive);
      const c = alive[(y * 31 + seed) % Math.max(1, alive.length)];
      if (c) { sim.fog = true; filterSnapshot(sim, sim.snapshot(), c.id); sim.fog = false; }
    } catch (e) { fogErrors++; issue('ошибка снимка/тумана', (e as Error).message); sim.fog = false; }
  }
  // сохранение → загрузка → одинаковое продолжение (две загрузки одного сохранения)
  if (y % 50 === 25) startReloadCheck();
  if (PLAYER && sim.enemiesOf(PLAYER).length) playerWarYears++;
  if (PLAYER) {
    const en = new Set(sim.enemiesOf(PLAYER));
    for (const e of en) if (!playerWarSince.has(e)) playerWarSince.set(e, y);
    for (const [e, y0] of playerWarSince) { if (!en.has(e)) playerWarSince.delete(e); else playerLongestWar = Math.max(playerLongestWar, y - y0 + 1); }
  }
  const alive = [...sim.countries.values()].filter((c) => c.alive).length;
  if (alive <= 1) break;
}
const wall = performance.now() - t0;

// войны в конце
for (const w of sim.wars) warLen.push(Math.round((sim.tick - w.since) / 48));
const alive = [...sim.countries.values()].filter((c) => c.alive);
const result = {
  scenario: scenarioId, seed, years, ranYears: yearly.length, wallMs: Math.round(wall), startEra,
  endWorldEra: sim.worldEra, endDate: sim.snapshot().year, crash,
  msPerYear: { avg: Math.round(tickMs.reduce((a, b) => a + b, 0) / Math.max(1, tickMs.length)), max: Math.round(Math.max(0, ...tickMs)), maxTickMs: Math.round(maxTickMs), maxTickAt },
  saveKB: Math.round(JSON.stringify(sim.toSave()).length / 1024),
  reloadChecks, reloadFails, fogErrors,
  issues: Object.fromEntries([...issues].sort((a, b) => b[1].count - a[1].count)),
  events, eventsByEra, firstEra, eliminated,
  alive: alive.length, top: alive.sort((a, b) => b.provinces - a.provinces).slice(0, 8).map((c) => ({ id: c.id, prov: c.provinces, era: c.era, gov: c.gov })),
  warsAtEnd: warLen,
  // пассивный игрок: жив ли, провинции на старте и в конце, сколько лет воевал
  player: PLAYER ? { id: PLAYER, alive: !!sim.countries.get(PLAYER)?.alive, startProv: playerStart, endProv: sim.countries.get(PLAYER)?.provinces ?? 0, warYears: playerWarYears, longestWar: playerLongestWar, peaces: playerPeaces, accept: ACCEPT, fellYear: eliminated.find((e) => e.country === PLAYER)?.year ?? null } : null,
  battles, yearly,
};
writeFileSync(out, JSON.stringify(result));
console.log(`${scenarioId} #${seed}: ${yearly.length} лет за ${(wall / 1000).toFixed(0)} с, эпоха ${sim.worldEra}, живых ${alive.length}, проблем ${issues.size}${crash ? ', ПАДЕНИЕ: ' + crash.message : ''}`);
