// Старые сохранения (ночь 2026-12-09): сохранение партии, из которого по одному убраны поля, должно загружаться
// и играться — так выглядят сохранения версий до этого поля. Поля верхнего уровня и поля вложенных объектов
// (страна, армия, флот, авиакрыло, корпус, война, бой, осада, найм, шаблон, правитель).
// npx tsx tools/soak/oldsave.ts [сценарий] [лет до сохранения]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/Simulation';
import { SimRunner } from '../../src/sim/runner';
import { Rng } from '../../src/sim/rng';
import { filterSnapshot } from '../../src/sim/fog';
import { UNIT_CLASSES, type MapData, type SaveGame, type Scenario } from '../../src/data/types';

const [scenarioId = '1914', yearsArg = '25'] = process.argv.slice(2);
const root = join(import.meta.dirname, '../..');
const map = () => JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;

// партия: все страны под ИИ, плюс «игрок» с шаблоном и корпусом — чтобы в сохранении было всё
const base = new Simulation(map(), scenario);
base.players = new Set(['__none']);
base.rng = new Rng(4242);
base.paused = false;
for (let i = 0; i < +yearsArg * 48; i++) { base.step(); base.events = []; }
const full: SaveGame = { version: 1, name: 'old', savedAt: '', scenarioId, year: 0, players: {}, sim: JSON.parse(JSON.stringify(base.toSave())) };
const d = full.sim as Record<string, unknown>;
const count = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).length : d[k] == null ? 0 : 1);
console.log(`партия ${scenarioId}, ${yearsArg} лет: армий ${count('armies')}, флотов ${count('fleets')}, авиакрыльев ${count('airWings')}, корпусов ${count('corps')}, войн ${count('wars')}, боёв ${count('battles')}, осад ${count('sieges')}, сделок ${count('payments')}+${count('leases')}, шаблонов ${count('templates')}`);

// обязательные с первой версии (их нет смысла убирать); во вложенных — поля, которые у объекта были с его появления
// (проверено 2026-12-09: exp, zone, gen крыла, order корпуса, traits правителя; unit найма и focus наследника — с первой версии)
const CORE = new Set(['tick', 'speed', 'era', 'rng', 'owners', 'controllers', 'capitals', 'countries', 'armies', 'battles', 'sieges', 'wars', 'training', 'cities', 'pendingPeace', 'ids', 'armyCounter']);

let fails = 0, checks = 0;
function play(save: SaveGame, what: string) {
  checks++;
  try {
    const sim = Simulation.fromSave(map(), scenario, save);
    sim.players = new Set([[...sim.countries.values()].find((c) => c.alive && c.id !== 'rebels')!.id]);
    sim.paused = false;
    const runner = new SimRunner(() => {}, 0);
    runner.sim = sim;
    for (let i = 0; i < 96; i++) { sim.step(); sim.events = []; }
    const snap = sim.snapshot();
    filterSnapshot(sim, snap, [...sim.players][0]);
    runner.handle({ type: 'save', requestId: 0, name: 'x' });
    for (const c of sim.countries.values()) for (const k of ['gold', 'production', 'manpower', 'science', 'exhaustion'] as const) {
      const v = c[k] as number;
      if (v !== undefined && !Number.isFinite(v)) throw new Error(`NaN: ${c.id}.${k}=${v}`);
    }
    for (const a of sim.armies.values()) for (const k of UNIT_CLASSES) if (!Number.isFinite(a.men[k])) throw new Error(`NaN: армия ${a.name}.men.${k}`);
  } catch (e) {
    fails++;
    console.log(`  ОШИБКА без ${what}: ${(e as Error).message.split('\n')[0]} | ${(e as Error).stack?.split('\n').slice(1, 4).map((s) => s.trim()).join(' | ')}`);
  }
}

console.log('поля верхнего уровня');
for (const k of Object.keys(d).sort()) {
  if (CORE.has(k)) continue;
  const s = JSON.parse(JSON.stringify(full)) as SaveGame;
  delete (s.sim as Record<string, unknown>)[k];
  play(s, k);
}

// вложенные: [поле сохранения, имя, обязательные поля объекта]
const NESTED: [string, string, string[]][] = [
  ['countries', 'страна', ['id', 'name', 'color', 'alive', 'gold', 'manpower', 'techs', 'era', 'provinces', 'research', 'science', 'production']],
  ['armies', 'армия', ['id', 'owner', 'name', 'province', 'men', 'gen', 'path', 'progress', 'morale', 'exp']],
  ['fleets', 'флот', ['id', 'owner', 'name', 'province', 'ships', 'gen', 'path', 'progress', 'cargo', 'zone']],
  ['airWings', 'авиакрыло', ['id', 'owner', 'name', 'base', 'gen']],
  ['corps', 'корпус', ['id', 'owner', 'name', 'armies', 'order']],
  ['wars', 'война', ['a', 'b']],
  ['battles', 'бой', ['id', 'province', 'attackers', 'defenders']],
  ['sieges', 'осада', ['province', 'country', 'progress']],
  ['training', 'найм', ['id', 'country', 'province', 'unit']],
  ['templates', 'шаблон', ['id', 'owner', 'name', 'units']],
];
for (const [key, name, req] of NESTED) {
  const list = d[key] as Record<string, unknown>[] | undefined;
  if (!list?.length) { console.log(`${name}: нет в партии — пропуск`); continue; }
  const fields = new Set<string>();
  for (const o of list) for (const f of Object.keys(o)) fields.add(f);
  const opt = [...fields].filter((f) => !req.includes(f)).sort();
  console.log(`${name} (${list.length}): убираю по одному ${opt.length} полей`);
  for (const f of opt) {
    const s = JSON.parse(JSON.stringify(full)) as SaveGame;
    for (const o of (s.sim as Record<string, Record<string, unknown>[]>)[key]) delete o[f];
    play(s, `${name}.${f}`);
  }
}
// правитель и наследник внутри страны
for (const sub of ['ruler', 'heir'] as const) {
  const c = (d.countries as Record<string, unknown>[]).find((x) => x[sub]) as Record<string, Record<string, unknown>> | undefined;
  if (!c) continue;
  const fields = Object.keys(c[sub]).filter((f) => !['name', 'age', 'archetype', 'traits', 'focus'].includes(f));
  console.log(`${sub === 'ruler' ? 'правитель' : 'наследник'}: ${fields.length} полей`);
  for (const f of fields) {
    const s = JSON.parse(JSON.stringify(full)) as SaveGame;
    for (const x of (s.sim as Record<string, Record<string, Record<string, unknown>>[]>).countries) if (x[sub]) delete x[sub][f];
    play(s, `${sub}.${f}`);
  }
}
console.log(fails ? `ОШИБОК: ${fails} из ${checks}` : `oldsave: все ${checks} загрузок без ошибок`);
process.exit(fails ? 1 : 0);
