// Онлайн-сервер игры: Bun + Hono. Комнаты по коду, в каждой своя партия (room.ts — та же логика, что в LAN).
// Запуск: `npm run build:online && bun server/online.ts` (переменные: PORT, HOST, DIST, MAX_ROOMS, MAX_PLAYERS, MAX_RSS_MB).
// На VDS статику (dist/) отдаёт Caddy, сюда идут только /lan (WebSocket) и /api; serveStatic — для запуска без Caddy.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Hono } from 'hono';
import { serveStatic, upgradeWebSocket, websocket } from 'hono/bun';
import { LAN_PATH, ROOM_API, ROOM_CODE_RE, type ServerMsg } from '../src/net/protocol';
import { Room, type Session } from './room';

const env = process.env;
const PORT = Number(env.PORT ?? 8787);
const HOST = env.HOST ?? '127.0.0.1';
const DIST = resolve(env.DIST ?? 'dist');
/** VDS: 1 ядро и ~0,5 ГБ свободной памяти. Замер 2026-12-08: партия 1914 на скорости 5 — ~55% ядра, ~30 МБ (на VDS run.sh ставит 3) */
const MAX_ROOMS = Number(env.MAX_ROOMS ?? 4);
const MAX_PLAYERS = Number(env.MAX_PLAYERS ?? 8);
/** память процесса, после которой новые комнаты не создаются */
const MAX_RSS_MB = Number(env.MAX_RSS_MB ?? 420);
/** пустое лобби живёт 10 минут, начатая партия без игроков — 3 часа (можно вернуться под своим именем) */
const LOBBY_TTL = 10 * 60_000;
const GAME_TTL = 3 * 3600_000;

const BUILD = readFileSync(join(DIST, 'build.txt'), 'utf8').trim();
const readText = (path: string) => readFileSync(join(DIST, path), 'utf8');

const rooms = new Map<string, Room>();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(5));
    const code = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
    if (!rooms.has(code)) return code;
  }
}

function sweep() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.onlineCount > 0) continue;
    if (now - room.lastSeen > (room.started ? GAME_TTL : LOBBY_TTL)) {
      room.dispose();
      rooms.delete(code);
      log('комната удалена', code, 'осталось', rooms.size);
    }
  }
}
setInterval(sweep, 60_000);

/** создание комнат с одного адреса: не больше 5 в 10 минут */
const created = new Map<string, number[]>();
function allowCreate(ip: string): boolean {
  const now = Date.now();
  const list = (created.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 5) { created.set(ip, list); return false; }
  list.push(now);
  created.set(ip, list);
  return true;
}
setInterval(() => { const now = Date.now(); for (const [ip, l] of created) if (l.every((t) => now - t > 10 * 60_000)) created.delete(ip); }, 10 * 60_000);

const app = new Hono();

app.post(ROOM_API, (c) => {
  sweep();
  const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (!allowCreate(ip)) return c.json({ error: 'Слишком много новых комнат — подождите несколько минут' }, 429);
  if (rooms.size >= MAX_ROOMS) return c.json({ error: `Сервер занят: идут ${rooms.size} партии — попробуйте позже` }, 503);
  const rss = process.memoryUsage().rss / 1048576;
  if (rss > MAX_RSS_MB) return c.json({ error: 'Сервер перегружен — попробуйте позже' }, 503);
  const code = newCode();
  rooms.set(code, new Room({ readText, build: BUILD, code, maxPlayers: MAX_PLAYERS }));
  log('комната создана', code, 'всего', rooms.size, `rss ${Math.round(rss)} МБ`);
  return c.json({ code });
});

app.get('/api/status', (c) => c.json({
  ok: true, build: BUILD, rooms: rooms.size, maxRooms: MAX_ROOMS,
  players: [...rooms.values()].reduce((s, r) => s + r.onlineCount, 0),
  rssMb: Math.round(process.memoryUsage().rss / 1048576),
}));

app.get(LAN_PATH, upgradeWebSocket((c) => {
  const code = (c.req.query('room') ?? '').toUpperCase();
  let session: Session | null = null;
  return {
    onOpen(_e, ws) {
      const room = ROOM_CODE_RE.test(code) ? rooms.get(code) : undefined;
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', text: `Комната ${code || '—'} не найдена: проверьте код или создайте новую` } satisfies ServerMsg));
        ws.close(4404, 'no room');
        return;
      }
      session = room.connect({ send: (d) => ws.send(d), get open() { return ws.readyState === 1; } });
    },
    onMessage(e) {
      if (!session) return;
      const d = e.data;
      session.message(typeof d === 'string' ? d : new TextDecoder().decode(d as ArrayBuffer));
    },
    onClose() { session?.close(); session = null; },
  };
}));

app.use('/*', serveStatic({ root: DIST }));
app.get('*', serveStatic({ root: DIST, path: 'index.html' }));

process.on('uncaughtException', (e) => log('ошибка', e));
process.on('unhandledRejection', (e) => log('ошибка (promise)', e));

Bun.serve({
  port: PORT,
  hostname: HOST,
  fetch: app.fetch,
  // сохранения партий бывают по нескольку мегабайт; снимки сжимаются (JSON жмётся в разы)
  websocket: { ...websocket, maxPayloadLength: 16 * 1024 * 1024, idleTimeout: 60, perMessageDeflate: true },
});
log(`World of War онлайн: http://${HOST}:${PORT} сборка ${BUILD}, комнат до ${MAX_ROOMS}, игроков до ${MAX_PLAYERS}`);
