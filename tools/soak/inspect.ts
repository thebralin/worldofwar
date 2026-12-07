// Разбор сохранения, снятого обкаткой при первой проблеме: загрузить и прогнать n тиков с выводом.
// npx tsx tools/soak/inspect.ts <файл.save.json> <сценарий> [тиков=0]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/Simulation';
import type { MapData, Scenario } from '../../src/data/types';

export function load(file: string, scenarioId: string): { sim: Simulation; kind: string; example: string } {
  const root = join(import.meta.dirname, '../..');
  const map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
  const scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const sim = Simulation.fromSave(map, scenario, { version: 1, name: 'x', savedAt: '', scenarioId, year: 0, players: {}, sim: d.sim });
  sim.players = new Set(['__none']); sim.paused = false;
  (globalThis as Record<string, unknown>).__scenario = scenario;
  return { sim, kind: d.kind, example: d.example };
}
