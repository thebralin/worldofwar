// Режимы карты (решение владельца 2026-11-20, тема 6): Политика / Дипломатия / Местность / Ресурсы / Рельеф.
// Режим задаёт заливку каждой провинции суши; шейдер рисует её поверх рельефа (render/shaders.ts).
import type { Resource, Terrain } from '../data/types';

export type MapMode = 'political' | 'diplomacy' | 'terrain' | 'resources' | 'relief';
export const MAP_MODES: { id: MapMode; name: string; key: string }[] = [
  { id: 'political', name: 'Политика', key: '1' },
  { id: 'diplomacy', name: 'Дипломатия', key: '2' },
  { id: 'terrain', name: 'Местность', key: '3' },
  { id: 'resources', name: 'Ресурсы', key: '4' },
  { id: 'relief', name: 'Рельеф', key: '5' },
];

/** Отношение страны к игроку для режима «Дипломатия» */
export type Relation = 'me' | 'ally' | 'vassal' | 'overlord' | 'pact' | 'trade' | 'enemy' | 'coalition' | 'other';
export const RELATION_COLOR: Record<Relation, string> = {
  me: '#e7c25a', ally: '#3f86d0', vassal: '#86b8e8', overlord: '#2f5f9a', pact: '#5fa86b', trade: '#9cc7a2',
  enemy: '#d0463c', coalition: '#e08a3c', other: '#5d646c',
};
export const RELATION_RU: Record<Relation, string> = {
  me: 'Мы', ally: 'Союзники', vassal: 'Наши вассалы', overlord: 'Наш сюзерен', pact: 'Пакт о ненападении', trade: 'Торговля',
  enemy: 'Враги (война)', coalition: 'Коалиция против нас', other: 'Остальные',
};

export const TERRAIN_COLOR: Record<Exclude<Terrain, 'sea'>, string> = {
  plains: '#a9c46c', steppe: '#cfc47c', forest: '#3f7d3c', jungle: '#25653a', hills: '#b0905a',
  mountains: '#8d8178', desert: '#e3c98c', tundra: '#bcc9d1',
};

export const RESOURCE_COLOR: Record<Resource, string> = {
  iron: '#a3adb7', horses: '#c4875a', wood: '#5f9e4f', copper: '#d07a3a', saltpeter: '#ece4c8',
  coal: '#4a4a4a', oil: '#7a4fa0', rubber: '#4fbfa0',
};
/** провинции без ресурса в режиме «Ресурсы» */
export const NO_RESOURCE = '#2c3138';
