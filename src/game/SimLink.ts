// Связь интерфейса с симуляцией: в одиночной игре — Web Worker, в сетевой — WebSocket к хосту.
import type { FromSim, ToSim } from '../data/types';
import { CLIENT_BUILD, LAN_PATH, type ClientMsg, type ServerMsg } from '../net/protocol';

export interface SimLink {
  send(m: ToSim): void;
  close(): void;
}

export class WorkerLink implements SimLink {
  private worker: Worker;
  constructor(onSim: (m: FromSim) => void) {
    this.worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromSim>) => onSim(e.data);
  }
  send(m: ToSim) { this.worker.postMessage(m); }
  close() { this.worker.terminate(); }
}

export type NetStatus = 'connecting' | 'online' | 'offline';

/** Подключение к LAN-серверу хоста. Сам переподключается при обрыве. */
export class NetLink implements SimLink {
  private ws: WebSocket | null = null;
  private closed = false;

  constructor(
    private name: string,
    private onServer: (m: ServerMsg) => void,
    private onStatus: (s: NetStatus) => void,
    /** код комнаты онлайн-сервера (в LAN — нет) */
    private room?: string,
  ) { this.connect(); }

  private connect() {
    this.onStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}${LAN_PATH}${this.room ? `?room=${encodeURIComponent(this.room)}` : ''}`);
    this.ws = ws;
    ws.onopen = () => { this.onStatus('online'); this.raw({ type: 'hello', name: this.name, build: CLIENT_BUILD }); };
    ws.onmessage = (e) => { try { this.onServer(JSON.parse(e.data)); } catch { /* битое сообщение — пропускаем */ } };
    ws.onclose = (e) => {
      this.ws = null;
      // 4404 — такой комнаты на сервере нет: переподключаться бессмысленно
      if (e.code === 4404) this.closed = true;
      if (this.closed) { this.onStatus('offline'); return; }
      this.onStatus('offline');
      setTimeout(() => !this.closed && this.connect(), 2000);
    };
  }

  raw(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  send(cmd: ToSim) { this.raw({ type: 'cmd', cmd }); }
  close() { this.closed = true; this.ws?.close(); }
}
