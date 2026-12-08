// Сводный отчёт по партиям обкатки (папка с JSON от soak.ts) → markdown.
// npx tsx tools/soak/report.ts <папка> [файл.md]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, outFile] = process.argv.slice(2);
type Rec = { era: number; terrain: string; att: Record<string, number>; def: Record<string, number>; attAir: number; defAir: number; attWon?: boolean; attMen: number; defMen: number; attLoss?: number; defLoss?: number };
type Game = {
  scenario: string; seed: number; years: number; ranYears: number; wallMs: number; startEra: number; endWorldEra: number; endDate: number;
  crash: { tick: number; message: string; stack: string } | null; msPerYear: { avg: number; max: number; maxTickMs: number }; saveKB: number;
  reloadChecks: number; reloadFails: number; fogErrors: number; issues: Record<string, { count: number; first: number; example: string }>;
  events: Record<string, number>; eventsByEra: Record<string, Record<string, number>>; firstEra: Record<string, number>; eliminated: { year: number; country: string; by: string }[];
  alive: number; top: { id: string; prov: number; era: number; gov: string }[]; warsAtEnd: number[]; battles: Rec[]; yearly: Record<string, number | string>[];
  player?: { id: string; alive: boolean; startProv: number; endProv: number; warYears: number; longestWar?: number; peaces?: number; accept?: boolean; fellYear: number | null } | null;
};
const games: Game[] = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.save.json') && !f.startsWith('fz-')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
games.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.seed - b.seed);
const L: string[] = [];
const r1 = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const BR = ['inf', 'cav', 'ranged', 'pike', 'archer', 'mountain'];
const BR_RU: Record<string, string> = { inf: 'пехота', cav: 'конница/броня', ranged: 'дальний удар', pike: 'противодействие', archer: 'лучники', mountain: 'горные' };
const SH = ['line', 'light', 'transport', 'sub', 'carrier'];

L.push(`# Обкатка ботами — ${dir.split('/').pop()}`, '', `Партий: ${games.length}, игровых лет всего: ${games.reduce((s, g) => s + g.ranYears, 0)}, машинного времени: ${r1(games.reduce((s, g) => s + g.wallMs, 0) / 60000)} мин.`, '');

// ---- партии ----
L.push('## Партии', '', '| сценарий | зерно | лет | время | эпоха мира (конец) | дата | живых | крупнейшая | падение | проблем | загрузка ≠ | мс/год ср/макс | сохр. КБ |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const g of games) {
  const nIss = Object.values(g.issues).reduce((s, x) => s + x.count, 0);
  L.push(`| ${g.scenario} | ${g.seed} | ${g.ranYears} | ${r1(g.wallMs / 1000)} с | ${g.startEra}→${g.endWorldEra} | ${g.endDate} | ${g.alive} | ${g.top[0] ? `${g.top[0].id} ${g.top[0].prov}п` : '—'} | ${g.crash ? '**да**' : '—'} | ${nIss} | ${g.reloadFails}/${g.reloadChecks} | ${g.msPerYear.avg}/${g.msPerYear.max} | ${g.saveKB} |`);
}
L.push('');

// ---- падения ----
const crashes = games.filter((g) => g.crash);
L.push('## Падения', '');
if (!crashes.length) L.push('Нет.', '');
for (const g of crashes) L.push(`- **${g.scenario}#${g.seed}**, тик ${g.crash!.tick}: ${g.crash!.message}`, '```', g.crash!.stack, '```');

// ---- проблемы ----
const iss = new Map<string, { count: number; games: number; examples: string[] }>();
for (const g of games) for (const [k, v] of Object.entries(g.issues)) {
  const x = iss.get(k) ?? { count: 0, games: 0, examples: [] };
  x.count += v.count; x.games++; if (x.examples.length < 3) x.examples.push(`${g.scenario}#${g.seed}: ${v.example}`);
  iss.set(k, x);
}
L.push('## Проблемы (проверки целостности)', '');
if (!iss.size) L.push('Нет.', '');
else {
  L.push('| проблема | раз | в партиях | примеры |', '|---|---|---|---|');
  for (const [k, v] of [...iss].sort((a, b) => b[1].games - a[1].games || b[1].count - a[1].count)) L.push(`| ${k} | ${v.count} | ${v.games}/${games.length} | ${v.examples.join('<br>').replace(/\|/g, '/')} |`);
  L.push('');
}

// ---- темп эпох ----
L.push('## Темп эпох (игровой год, когда первая страна вошла в эпоху)', '');
for (const sc of [...new Set(games.map((g) => g.scenario))]) {
  const gs = games.filter((g) => g.scenario === sc);
  const row = [2, 3, 4, 5, 6].map((e) => { const v = gs.map((g) => g.firstEra[e]).filter((x) => x !== undefined); return v.length ? `э${e}: ${Math.round(avg(v))} (${v.length}/${gs.length})` : null; }).filter(Boolean);
  L.push(`- **${sc}**: ${row.join(', ') || '—'}; эпоха мира в конце: ${gs.map((g) => g.endWorldEra).join(', ')}; дата в конце: ${gs.map((g) => g.endDate).join(', ')}`);
}
L.push('');

// ---- по эпохам мира ----
const byEra = new Map<number, Record<string, number | string>[]>();
for (const g of games) for (const y of g.yearly) { const e = Number(y.worldEra); if (!byEra.has(e)) byEra.set(e, []); byEra.get(e)!.push(y); }
const eras = [...byEra.keys()].sort();
L.push('## Армии, флот, авиация, экономика по эпохам мира (среднее по годам)', '');
L.push(`| эпоха | лет | ${BR.map((b) => BR_RU[b]).join(' | ')} | людей в армиях | ${SH.join(' | ')} | эскадрилий | войн | в долгу | содержание/доход | усталость | мс/год |`);
L.push(`|---|---|${BR.map(() => '---').join('|')}|---|${SH.map(() => '---').join('|')}|---|---|---|---|---|---|`);
for (const e of eras) {
  const ys = byEra.get(e)!;
  const m = (k: string) => avg(ys.map((y) => Number(y[k] ?? 0)));
  const alive = m('alive');
  L.push(`| ${e} | ${ys.length} | ${BR.map((b) => pct(m(`m_${b}`))).join(' | ')} | ${Math.round(m('men') / 1000)} тыс. | ${SH.map((s) => r1(m(`s_${s}`))).join(' | ')} | ${r1(m('wings'))} | ${r1(m('wars'))} | ${pct(m('inDebt') / Math.max(1, alive))} | ${pct(m('upkeepShare'))} | ${Math.round(m('exhaustion'))} | ${ys[0].ms !== undefined ? Math.round(m('ms')) : '—'} |`);
}
L.push('');
// ---- власть по эпохам (2026-12-08) ----
if (eras.some((e) => byEra.get(e)!.some((y) => y.ruled !== undefined))) {
  L.push('## Власть по эпохам мира', '', '| эпоха | стран с правителем | в смуте | легитимность < 35 | диктатур |', '|---|---|---|---|---|');
  for (const e of eras) {
    const ys = byEra.get(e)!.filter((y) => y.ruled !== undefined);
    if (!ys.length) continue;
    const m = (k: string) => avg(ys.map((y) => Number(y[k] ?? 0)));
    L.push(`| ${e} | ${r1(m('ruled'))} | ${pct(m('smuta') / Math.max(1, m('ruled')))} | ${pct(m('shaky') / Math.max(1, m('ruled')))} | ${r1(m('dictators'))} |`);
  }
  L.push('');
}

// ---- события по эпохам ----
const evKinds = ['battle', 'war', 'peace', 'unrest', 'bolstered', 'rulerDied', 'election', 'eliminated', 'revolt', 'breakaway', 'occupied', 'navalBattle', 'landed', 'bombed', 'airLost', 'airBuilt', 'shipsBuilt', 'recruited', 'built', 'colonized', 'cityFounded', 'coalition', 'upgraded', 'citySacked', 'armyDestroyed'];
const evEra = new Map<number, Record<string, number>>();
const yearsEra = new Map<number, number>();
for (const e of eras) yearsEra.set(e, byEra.get(e)!.length);
for (const g of games) for (const [e, ev] of Object.entries(g.eventsByEra)) { const x = evEra.get(+e) ?? {}; for (const [k, v] of Object.entries(ev)) x[k] = (x[k] ?? 0) + v; evEra.set(+e, x); }
L.push('## События на 100 лет мира (по эпохам)', '', `| эпоха | ${evKinds.join(' | ')} |`, `|---|${evKinds.map(() => '---').join('|')}|`);
for (const e of eras) { const ev = evEra.get(e) ?? {}; const n = yearsEra.get(e)! / 100; L.push(`| ${e} | ${evKinds.map((k) => Math.round((ev[k] ?? 0) / n)).join(' | ')} |`); }
L.push('');

// ---- бои: ветки ----
const all = games.flatMap((g) => g.battles).filter((b) => b.attWon !== undefined && b.attLoss !== undefined);
L.push(`## Бои (${all.length} с известным исходом)`, '');
const attWin = avg(all.map((b) => (b.attWon ? 1 : 0)));
L.push(`Нападающий побеждает в ${pct(attWin)} боёв. Средний перевес нападающего по людям: ×${r1(avg(all.map((b) => b.attMen / Math.max(1, b.defMen))))}.`, '');
// по местности
const terr = [...new Set(all.map((b) => b.terrain))];
L.push('| местность | боёв | победы нападающего |', '|---|---|---|');
for (const t of terr) { const bs = all.filter((b) => b.terrain === t); L.push(`| ${t} | ${bs.length} | ${pct(avg(bs.map((b) => (b.attWon ? 1 : 0))))} |`); }
L.push('');
// ветки: сторона с долей ветки ≥ 25% — победы и «размен» (потери врага / свои потери), с учётом перевеса по людям
L.push('### Ветки в бою (сторона, где ветки ≥ 25% людей)', '', 'Размен — потери врага на 1 своего; «ожидаемо» — средний размен сторон с тем же перевесом по людям (чтобы отделить силу ветки от численности).', '');
type Side = { mix: Record<string, number>; won: boolean; men: number; foeMen: number; loss: number; foeLoss: number; era: number; air: number; foeAir: number };
const sides: Side[] = [];
for (const b of all) {
  sides.push({ mix: b.att, won: !!b.attWon, men: b.attMen, foeMen: b.defMen, loss: b.attLoss!, foeLoss: b.defLoss!, era: b.era, air: b.attAir, foeAir: b.defAir });
  sides.push({ mix: b.def, won: !b.attWon, men: b.defMen, foeMen: b.attMen, loss: b.defLoss!, foeLoss: b.attLoss!, era: b.era, air: b.defAir, foeAir: b.attAir });
}
const bucket = (s: Side) => Math.max(-3, Math.min(3, Math.round(Math.log2(Math.max(0.01, s.men / Math.max(1, s.foeMen))))));
const exp = new Map<number, number[]>();
for (const s of sides) { const k = bucket(s); if (!exp.has(k)) exp.set(k, []); exp.get(k)!.push(Math.log((s.foeLoss + 50) / (s.loss + 50))); }
const expOf = (s: Side) => avg(exp.get(bucket(s))!);
L.push('| эпоха | ветка | сторон | победы | размен | ожидаемо | сила ветки |', '|---|---|---|---|---|---|---|');
for (const e of [...new Set(sides.map((s) => s.era))].sort()) {
  for (const br of BR) {
    const ss = sides.filter((s) => s.era === e && (s.mix[br] ?? 0) >= 0.25);
    if (ss.length < 15) continue;
    const ex = avg(ss.map((s) => Math.log((s.foeLoss + 50) / (s.loss + 50))));
    const ee = avg(ss.map(expOf));
    L.push(`| ${e} | ${BR_RU[br]} | ${ss.length} | ${pct(avg(ss.map((s) => (s.won ? 1 : 0))))} | ${r1(Math.exp(ex))} | ${r1(Math.exp(ee))} | ${(Math.round(Math.exp(ex - ee) * 100) / 100).toString().replace(".", ",")}× |`);
  }
}
L.push('');
// авиация
const withAir = sides.filter((s) => s.air > 0), noAir = sides.filter((s) => s.air === 0 && s.era >= 4);
if (withAir.length) {
  const ex = avg(withAir.map((s) => Math.log((s.foeLoss + 50) / (s.loss + 50)))), ee = avg(withAir.map(expOf));
  L.push(`Авиация: сторон с поддержкой ${withAir.length} (средняя прибавка ${pct(avg(withAir.map((s) => s.air)))}), победы ${pct(avg(withAir.map((s) => (s.won ? 1 : 0))))} против ${pct(avg(noAir.map((s) => (s.won ? 1 : 0))))} без неё (эпоха IV+), сила ×${r1(Math.exp(ex - ee))} к ожидаемому.`, '');
} else L.push('Авиация в боях не участвовала.', '');

// ---- итоги партий ----
L.push('## Кто побеждает', '');
for (const g of games) L.push(`- ${g.scenario}#${g.seed}: ${g.top.slice(0, 5).map((t) => `${t.id} ${t.prov}п э${t.era} ${t.gov}`).join(', ')}; пало стран: ${g.eliminated.length}; войн в конце: ${g.warsAtEnd.length}${g.warsAtEnd.length ? ` (дольше всех ${Math.max(...g.warsAtEnd)} лет)` : ''}`);
L.push('');

// ---- пассивный игрок (SOAK_PLAYER): ИИ за него не думает, на предложения никто не отвечает ----
const withPlayer = games.filter((g) => g.player);
if (withPlayer.length) {
  L.push('## Пассивный игрок', '', '«Принимает мир» — игрок только жмёт «Принять» в окнах мира от ИИ.', '', '| партия | страна | принимает мир | миров с ИИ | жив | провинций: старт → конец | лет в войне | самая долгая война | пал в год |', '|---|---|---|---|---|---|---|---|---|');
  for (const g of withPlayer) { const p = g.player!; L.push(`| ${g.scenario}#${g.seed} | ${p.id} | ${p.accept ? 'да' : 'нет'} | ${p.peaces ?? '—'} | ${p.alive ? 'да' : '**нет**'} | ${p.startProv} → ${p.endProv} | ${p.warYears} из ${g.ranYears} | ${p.longestWar ?? '—'} | ${p.fellYear ?? '—'} |`); }
  L.push('');
}

const md = L.join('\n');
if (outFile) writeFileSync(outFile, md);
console.log(md);
