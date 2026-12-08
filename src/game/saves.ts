// Сохранения в браузере (localStorage) и в файлах.
import type { SaveGame } from '../data/types';
import { DEFAULT_SCENARIO, SCENARIOS } from '../data/scenarios';

const KEY = 'wow.saves';
const MAX = 10;

export interface SaveSlot { id: string; save: SaveGame }

export function listSaves(): SaveSlot[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as SaveSlot[]; } catch { return []; }
}

/** Сохранить в браузер. Возвращает false, если место закончилось. replace — заменить прежнее сохранение с тем же именем (автосохранение) */
export function putSave(save: SaveGame, replace = false): boolean {
  const list = replace ? listSaves().filter((x) => x.save.name !== save.name) : listSaves();
  list.unshift({ id: `${Date.now()}`, save });
  while (list.length > MAX) list.pop();
  for (;;) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch {
      if (list.length <= 1) return false;
      list.pop(); // места не хватает — убираем самое старое
    }
  }
}

export function deleteSave(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify(listSaves().filter((s) => s.id !== id))); } catch { /* нет хранилища */ }
}

export function downloadSave(save: SaveGame) {
  const blob = new Blob([JSON.stringify(save)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const safe = save.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'save';
  a.download = `world-of-war — ${safe}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function readSaveFile(file: File): Promise<SaveGame> {
  const data = JSON.parse(await file.text()) as SaveGame;
  if (data?.version !== 1 || !data.sim) throw new Error('Это не файл сохранения World of War');
  return data;
}

export function saveTitle(s: SaveGame) {
  // в подписи — с какого сценария начата партия
  const sc = SCENARIOS.find((x) => x.id === (s.scenarioId || DEFAULT_SCENARIO));
  const y = (s.year < 0 ? `${-s.year} г. до н.э.` : `${s.year} г.`) + (sc ? ` · ${sc.name.split(' · ')[0]}` : '');
  const d = new Date(s.savedAt);
  return { name: s.name, year: y, when: d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) };
}
