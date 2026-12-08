// Онлайн-сервер (Bun + Hono): два игрока в комнате — вход, выбор стран, старт, снимки, команды, чужая команда, переподключение.
// Запуск: `npm run build:online && npm run test:online` (нужен bun). Сервер поднимается сам на свободном порту.
import { readFileSync } from 'node:fs';
import type { ServerMsg } from '../../src/net/protocol';

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const server = Bun.spawn(['bun', 'server/online.ts'], { env: { ...process.env, PORT: String(PORT), MAX_ROOMS: '2' }, stdout: 'inherit', stderr: 'inherit' });
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(ok ? '  ок ' : '  ОШИБКА ', what); if (!ok) fails++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Client {
  ws!: WebSocket;
  msgs: ServerMsg[] = [];
  bytes = 0;
  closeCode = 0;
  constructor(public name: string, public room: string) {}
  open(): Promise<void> {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/lan?room=${this.room}`);
    this.ws.onmessage = (e) => { const d = String(e.data); this.bytes += d.length; this.msgs.push(JSON.parse(d)); };
    this.ws.onclose = (e) => { this.closeCode = e.code; };
    return new Promise((res) => { this.ws.onopen = () => res(); this.ws.onerror = () => res(); });
  }
  send(m: unknown) { this.ws.send(JSON.stringify(m)); }
  last<T extends ServerMsg['type']>(t: T) { return [...this.msgs].reverse().find((m) => m.type === t) as Extract<ServerMsg, { type: T }> | undefined; }
  snaps() { return this.msgs.filter((m) => m.type === 'sim' && m.msg.type === 'snapshot').length; }
}

try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/api/status`)).ok) break; } catch { /* ещё стартует */ } await sleep(100); }
  const build = readFileSync('dist/build.txt', 'utf8').trim();

  console.log('комнаты');
  const r1 = await (await fetch(`${BASE}/api/room`, { method: 'POST' })).json() as { code: string };
  check(/^[A-Z2-9]{5}$/.test(r1.code), `код комнаты ${r1.code}`);
  const r2 = await (await fetch(`${BASE}/api/room`, { method: 'POST' })).json() as { code?: string };
  const r3 = await fetch(`${BASE}/api/room`, { method: 'POST' });
  check(!!r2.code && r3.status === 503, 'третья комната при MAX_ROOMS=2 — отказ 503');

  const ghost = new Client('Чужой', 'ZZZZZ');
  await ghost.open(); await sleep(300);
  check(ghost.closeCode === 4404 && ghost.last('error')?.text.includes('не найдена') === true, 'несуществующая комната — ошибка и закрытие 4404');

  console.log('лобби');
  const a = new Client('Анна', r1.code), b = new Client('Борис', r1.code);
  await a.open(); a.send({ type: 'hello', name: a.name, build });
  await sleep(150);
  await b.open(); b.send({ type: 'hello', name: b.name, build });
  await sleep(300);
  const lob = b.last('lobby');
  check(lob?.players.length === 2 && lob.room === r1.code, 'оба в лобби, код комнаты в лобби');
  check(!!lob?.players.find((p) => p.name === 'Анна')?.host && !lob?.players.find((p) => p.name === 'Борис')?.host, 'хост — создатель (первый вошедший)');

  const old = new Client('Старый', r1.code);
  await old.open(); old.send({ type: 'hello', name: 'Старый', build: 'old' }); await sleep(200);
  check(old.msgs.some((m) => m.type === 'outdated'), 'другая сборка — outdated');
  old.ws.close();

  const twin = new Client('анна', r1.code);
  await twin.open(); twin.send({ type: 'hello', name: 'анна', build }); await sleep(200);
  check(twin.last('error')?.text.includes('занято') === true, 'занятое имя — отказ');
  twin.ws.close();

  a.send({ type: 'pick', country: 'rome' }); b.send({ type: 'pick', country: 'rome' }); await sleep(300);
  check(b.last('error')?.text.includes('уже выбрал') === true, 'одну страну двоим не дают');
  b.send({ type: 'pick', country: 'carthage' });
  b.send({ type: 'start' }); await sleep(200);
  check(!b.last('lobby')?.started, 'не хост не может начать');
  a.send({ type: 'start' }); await sleep(1500);
  check(a.last('lobby')?.started === true, 'хост начал партию');
  check(a.snaps() > 0 && b.snaps() > 0, `снимки идут обоим (${a.snaps()} / ${b.snaps()})`);

  console.log('игра');
  // скорость — только хост; паузу снимает любой
  b.send({ type: 'cmd', cmd: { type: 'setSpeed', speed: 5 } });
  b.send({ type: 'cmd', cmd: { type: 'setPaused', paused: false } });
  let before = b.snaps(); await sleep(2000);
  const slow = (b.snaps() - before) / 2;
  check(slow > 0 && slow <= 4, `скорость от не хоста не меняется, пауза снята: ${slow.toFixed(1)} снимка/с`);
  a.send({ type: 'cmd', cmd: { type: 'setSpeed', speed: 5 } });
  await sleep(300);
  b.bytes = 0; before = b.snaps(); await sleep(3000);
  const per = (b.snaps() - before) / 3;
  check(per >= 7 && per <= 11, `скорость 5 от хоста: снимков в секунду ${per.toFixed(1)} (не чаще 10)`);
  console.log(`  трафик игроку: ${(b.bytes / 3 / 1024).toFixed(0)} КБ/с без сжатия`);
  // команда с чужой страной: сервер подставит страну игрока
  b.send({ type: 'cmd', cmd: { type: 'forecast', country: 'rome', requestId: 7, army: 1, target: 1 } });
  b.send({ type: 'cmd', cmd: { type: 'nonsense' } });
  b.send('не json' as unknown);
  await sleep(300);
  const st = await (await fetch(`${BASE}/api/status`)).json() as { players: number; rssMb: number };
  check(st.players === 2, `сервер жив после мусора, игроков ${st.players}, память ${st.rssMb} МБ`);

  console.log('переподключение');
  b.ws.close(); await sleep(300);
  check(a.last('lobby')?.players.find((p) => p.name === 'Борис')?.online === false, 'вышедший — «не в сети» (страну ведёт ИИ)');
  const b2 = new Client('Борис', r1.code);
  await b2.open(); b2.send({ type: 'hello', name: 'Борис', build }); await sleep(800);
  check(b2.msgs.some((m) => m.type === 'sim' && m.msg.type === 'map') || b2.snaps() > 0, 'вернулся под тем же именем — получил карту и снимки');
  const newcomer = new Client('Вера', r1.code);
  await newcomer.open(); newcomer.send({ type: 'hello', name: 'Вера', build }); await sleep(200);
  check(newcomer.last('error')?.text.includes('уже идёт') === true, 'в начатую партию новых не пускают');

  a.ws.close(); b2.ws.close(); newcomer.ws.close(); await sleep(300);
} finally {
  server.kill();
}
console.log(fails ? `ОШИБОК: ${fails}` : 'online: всё в порядке');
process.exit(fails ? 1 : 0);
