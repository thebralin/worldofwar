// LAN-сервер: работает внутри dev-сервера Vite на компьютере хоста.
// Симуляция идёт здесь (хост считает), браузеры игроков шлют команды и получают изменения.
// Сама игра (лобби, симуляция) — в room.ts, общая с онлайн-сервером (online.ts).
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import { LAN_PATH } from '../src/net/protocol';
import { Room } from './room';

/** @param build номер сборки (тот же, что vite подставляет клиенту) — клиенты другой версии не допускаются */
export function attachLan(http: HttpServer | null | undefined, root: string, build?: string) {
  if (!http) return;
  const wss = new WebSocketServer({ noServer: true });

  const addresses = () => {
    const addr = http.address();
    const port = typeof addr === 'object' && addr ? addr.port : 5173;
    const out: string[] = [];
    for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
      if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${port}`);
    }
    return out;
  };
  const room = new Room({ build, addresses, readText: (path) => readFileSync(join(root, 'public', path), 'utf8') });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    const session = room.connect({ send: (d) => ws.send(d), get open() { return ws.readyState === WebSocket.OPEN; } }, local);
    ws.on('message', (raw) => session.message(String(raw)));
    ws.on('close', () => session.close());
  });

  http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!req.url?.startsWith(LAN_PATH)) return; // остальное (горячая перезагрузка Vite) не трогаем
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
}
