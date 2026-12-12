// Протокол LAN-игры: сообщения между браузером игрока и хостом (сервер внутри `npm run dev`).
import type { FromSim, SaveGame, ToSim } from '../data/types';

export interface LobbyPlayer {
  id: number;
  name: string;
  country: string | null;
  host: boolean;
  online: boolean;
}

/**
 * Номер сборки: vite встраивает его в код при запуске `npm run dev` (vite.config.ts → VITE_BUILD).
 * Клиент шлёт его в hello; если не совпал с сервером хоста — у игрока старая вкладка/кэш, она перезагружается.
 * На сервере (Node) import.meta.env нет — там номер передаётся в attachLan параметром.
 */
export const CLIENT_BUILD: string = (import.meta as unknown as { env?: { VITE_BUILD?: string } }).env?.VITE_BUILD ?? 'unknown';

export type ServerMsg =
  | { type: 'welcome'; you: number }
  /** версия клиента устарела — перезагрузить страницу */
  | { type: 'outdated' }
  | { type: 'lobby'; players: LobbyPlayer[]; started: boolean; addresses: string[]; save: { name: string; year: number } | null; /** туман войны */ fog: boolean; /** сложность и песочница (sim/difficulty.ts) */ difficulty?: 'novice' | 'normal' | 'god'; sandbox?: boolean; /** сценарий партии */ scenario: string; /** код комнаты (онлайн-сервер) */ room?: string }
  | { type: 'saveData'; save: SaveGame }
  | { type: 'sim'; msg: FromSim }
  | { type: 'error'; text: string };

export type ClientMsg =
  | { type: 'hello'; name: string; build?: string }
  | { type: 'pick'; country: string | null }
  | { type: 'start' }
  | { type: 'reset' }
  | { type: 'save'; name: string }
  | { type: 'load'; save: SaveGame }
  /** хост: туман войны вкл/выкл (в лобби) */
  | { type: 'fog'; on: boolean }
  | { type: 'rules'; difficulty: 'novice' | 'normal' | 'god'; sandbox: boolean }
  /** хост: сценарий партии (в лобби) */
  | { type: 'scenario'; id: string }
  | { type: 'cmd'; cmd: ToSim };

export const LAN_PATH = '/lan';

/** Онлайн-сервер (Bun + Hono, server/online.ts): POST — создать комнату, ответ { code } или { error } */
export const ROOM_API = '/api/room';
/** Код комнаты: 5 букв/цифр без похожих (0/O, 1/I) */
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
/**
 * Онлайн-сборка (`npm run build:online`, VITE_ONLINE=1): вместо «Игры по сети (LAN)» — комнаты по коду.
 */
export const ONLINE: boolean = (import.meta as unknown as { env?: { VITE_ONLINE?: string } }).env?.VITE_ONLINE === '1';
