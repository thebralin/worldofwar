import type { MapData, Scenario } from './types';
import { applyScenario, mapBase, type MapBase } from './scenarios';

export interface LoadedMap {
  map: MapData;
  /** исходные имена провинций (до сценария) — для смены сценария */
  base: MapBase;
  scenario: Scenario;
  terrain: ImageBitmap;
  /** RGBA-пиксели текстуры провинций (id = R + G*256) */
  idPixels: Uint8Array;
  /** id провинции для каждого пикселя карты */
  ids: Uint16Array;
}

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const blob = await (await fetch(url)).blob();
  // без цветовой коррекции — иначе номера провинций в PNG исказятся
  return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

const base = () => import.meta.env.BASE_URL + 'map/';

/** Загрузить файл сценария (public/map/scenarios/<id>.json) */
export async function loadScenario(id: string): Promise<Scenario> {
  const r = await fetch(base() + `scenarios/${id}.json`);
  if (!r.ok) throw new Error(`нет сценария ${id}`);
  return (await r.json()) as Scenario;
}

export async function loadGame(scenarioId: string, onProgress: (text: string) => void): Promise<LoadedMap> {
  onProgress('Загрузка данных карты…');
  const [map, scenario] = await Promise.all([
    fetch(base() + 'map.json').then((r) => r.json() as Promise<MapData>),
    loadScenario(scenarioId),
  ]);
  const mb = mapBase(map);
  applyScenario(map, scenario);
  onProgress('Загрузка текстур…');
  const [terrain, idBitmap] = await Promise.all([loadBitmap(base() + 'terrain.jpg'), loadBitmap(base() + 'provinces.png')]);

  onProgress('Подготовка провинций…');
  const canvas = new OffscreenCanvas(idBitmap.width, idBitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  ctx.drawImage(idBitmap, 0, 0);
  const data = ctx.getImageData(0, 0, idBitmap.width, idBitmap.height).data;
  const idPixels = new Uint8Array(data.buffer.slice(0));
  const ids = new Uint16Array(idBitmap.width * idBitmap.height);
  for (let i = 0, j = 0; i < ids.length; i++, j += 4) ids[i] = data[j] | (data[j + 1] << 8);
  idBitmap.close();
  return { map, base: mb, scenario, terrain, idPixels, ids };
}
