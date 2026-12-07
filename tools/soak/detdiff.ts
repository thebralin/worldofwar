// Поиск расхождения «сохранение → загрузка»: из сохранения обкатки идём вперёд, периодически клонируем
// через save/load и сравниваем по тикам; печатаем первое отличающееся поле.
// npx tsx tools/soak/detdiff.ts <файл.save.json> <сценарий> [тиков=960] [шаг=24]
import { load } from './inspect';
import { Simulation } from '../../src/sim/Simulation';

const [file, sc, ticksArg = '960', stepArg = '24'] = process.argv.slice(2);
const { sim } = load(file, sc);
const map = sim.map;
const scenario = JSON.parse(JSON.stringify({ year: sim.startYear, era: sim.era }));
void scenario;
function clone(s: Simulation): Simulation {
  const save = { version: 1, name: 'x', savedAt: '', scenarioId: sc, year: 0, players: {}, sim: JSON.parse(JSON.stringify(s.toSave())) };
  // fromSave нужен сценарий — берём тот же, что у загрузки
  const c = Simulation.fromSave(map, (load as unknown as { scenario?: never }).scenario ?? (globalThis as any).__scenario, save as never);
  c.players = new Set(s.players); c.paused = false;
  return c;
}
const stable = (x: unknown) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
function firstDiff(a: unknown, b: unknown, path = ''): string | null {
  if (stable(a) === stable(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a as object), ...Object.keys(b as object)])) {
      const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') return `${path}: порядок ключей ${Object.keys(a as object).join(',')} ≠ ${Object.keys(b as object).join(',')}`;
  return `${path}: ${JSON.stringify(a)?.slice(0, 200)} ≠ ${JSON.stringify(b)?.slice(0, 200)}`;
}
const total = +ticksArg, every = +stepArg;
for (let t = 0; t < total; t += every) {
  const copy = clone(sim);
  for (let i = 0; i < every; i++) {
    sim.step(); copy.step(); sim.events = []; copy.events = [];
    const d = firstDiff(sim.toSave(), copy.toSave());
    if (d) { console.log(`РАСХОЖДЕНИЕ: клон на тике ${sim.tick - i - 1}, разошлись через ${i + 1} тик(а): ${d}`); process.exit(1); }
  }
}
console.log('расхождений нет за', total, 'тиков');
