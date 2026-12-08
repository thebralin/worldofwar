// Общее для тестов симуляции: загрузка карты и сценария. Запускать из корня проекта: npx tsx tools/tests/<файл>.ts
// Сценарий — переменная окружения SCENARIO (по умолчанию 264bc), например: $env:SCENARIO='1914'; npm run test:world
import { readFileSync } from 'fs';
import { join } from 'path';
import { Simulation } from '../../src/sim/Simulation';
import type { MapData, SaveGame, Scenario } from '../../src/data/types';
import { applyScenario } from '../../src/data/scenarios';

const root = process.cwd();
const scenarioId = process.env.SCENARIO || '264bc';
export const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
export const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;
applyScenario(map, scenario);

/** Новая игра; players — страны людей (их ИИ не ведёт). '__none' — все страны под ИИ */
export function newSim(players: string[] = ['__none']): Simulation {
  const sim = new Simulation(map, scenario);
  sim.players = new Set(players);
  return sim;
}

/** Прогнать n игровых лет (48 тиков), события передать в onEvent */
export function runYears(sim: Simulation, years: number, onEvent?: (e: Simulation['events'][number], year: number) => void) {
  for (let y = 0; y < years; y++) for (let i = 0; i < 48; i++) {
    sim.step();
    if (onEvent) for (const e of sim.events) onEvent(e, y);
    sim.events = [];
  }
}

/** Сохранить и загрузить: вернуть копию симуляции */
export function reload(sim: Simulation): Simulation {
  const save: SaveGame = { version: 1, name: 'test', savedAt: '', scenarioId, year: 0, players: {}, sim: JSON.parse(JSON.stringify(sim.toSave())) };
  const b = Simulation.fromSave(map, scenario, save);
  b.players = new Set(sim.players); b.paused = false;
  return b;
}

/** Проверка детерминизма: оригинал и загруженная копия должны идти одинаково */
export function sameAfterReload(sim: Simulation, ticks = 48 * 10): boolean {
  const b = reload(sim);
  for (let i = 0; i < ticks; i++) { sim.step(); b.step(); sim.events = []; b.events = []; }
  return stable(sim.toSave()) === stable(b.toSave());
}

/** JSON без учёта порядка ключей и полей undefined: порядок ключей объекта в сохранении ни на что не влияет
 *  (обкатка 2026-12-08: у армии `joinTo` и `river` ставились в разном порядке — тест падал, состояние то же) */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}
