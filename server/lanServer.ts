// LAN-сервер: работает внутри dev-сервера Vite на компьютере хоста.
// Симуляция идёт здесь (хост считает), браузеры игроков шлют команды и получают изменения.
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { FromSim, MapData, SaveGame, Scenario, ToSim } from '../src/data/types';
import { LAN_PATH, type ClientMsg, type LobbyPlayer, type ServerMsg } from '../src/net/protocol';
import { SimRunner } from '../src/sim/runner';
import { filterSnapshot } from '../src/sim/fog';
import { DEFAULT_SCENARIO, applyScenario, isScenarioId } from '../src/data/scenarios';

interface Player extends LobbyPlayer { socket: WebSocket | null }

const PLAYER_CMDS = new Set<ToSim['type']>(['move', 'stop', 'merge', 'split', 'disband', 'disbandMany', 'disbandFleet','research', 'build', 'upgrade', 'diplo', 'answerProposal', 'diploPreview', 'recruit', 'declareWar', 'offerPeace', 'answerPeace', 'forecast',
  'buildShips', 'fleetMove', 'fleetStop', 'buildAir', 'airMission', 'airRebase', 'disbandAir', 'embark', 'unload', 'leadArmy', 'heirFocus', 'setGov', 'elect',
  'foundCity', 'sack', 'moveMany', 'stopMany', 'mergeArmies', 'createCorps', 'corpsAdd', 'corpsRemove', 'disbandCorps',
  'corpsOrder', 'corpsTemplate', 'renameCorps', 'settle', 'unsettle', 'recruitColonial', 'setMobilized', 'queueBuild', 'unqueueBuild', 'buildAll', 'setFocus', 'proposeDeal', 'answerDeal', 'dealPreview', 'conferenceAct', 'corpsArrow',
  'cancelTraining', 'cancelBuild', 'joinWar', 'saveTemplate', 'deleteTemplate', 'recruitDivision', 'setArmyTemplate']);
// скорость меняет только хост; паузу (и снятие с паузы) может ставить любой игрок
const HOST_CMDS = new Set<ToSim['type']>(['setSpeed']);
const ANY_CMDS = new Set<ToSim['type']>(['setPaused']);

/** @param build номер сборки (тот же, что vite подставляет клиенту) — клиенты другой версии не допускаются */
export function attachLan(http: HttpServer | null | undefined, root: string, build?: string) {
  if (!http) return;
  const wss = new WebSocketServer({ noServer: true });
  const players: Player[] = [];
  let nextId = 1;
  let started = false;
  let map: MapData | null = null;
  let scenario: Scenario | null = null;
  /** сохранение, загруженное хостом в лобби */
  let pendingSave: SaveGame | null = null;

  const send = (ws: WebSocket | null, m: ServerMsg) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
  const online = () => players.filter((p) => p.socket);
  const broadcastSim = (msg: FromSim) => { const data = JSON.stringify({ type: 'sim', msg } satisfies ServerMsg); for (const p of online()) if (p.socket!.readyState === WebSocket.OPEN) p.socket!.send(data); };
  /** туман войны: настройка лобби (хост), по умолчанию включён (решение 2026-11-20) */
  let fogSetting = true;
  // снимки не чаще 10 раз в секунду; с туманом — каждому игроку свой (видит только своё, sim/fog.ts)
  const runner = new SimRunner(broadcastSim, 100, (sim, snap) => {
    for (const p of online()) {
      if (p.socket!.readyState !== WebSocket.OPEN) continue;
      const s = p.country ? filterSnapshot(sim, snap, p.country) : snap;
      p.socket!.send(JSON.stringify({ type: 'sim', msg: { type: 'snapshot', snapshot: s } } satisfies ServerMsg));
    }
  });

  const addresses = () => {
    const addr = http.address();
    const port = typeof addr === 'object' && addr ? addr.port : 5173;
    const out: string[] = [];
    for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
      if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${port}`);
    }
    return out;
  };
  const lobby = () => {
    const m: ServerMsg = { type: 'lobby', started, fog: fogSetting, scenario: scenarioId, addresses: addresses(), save: pendingSave ? { name: pendingSave.name, year: pendingSave.year } : null,
      players: players.map(({ id, name, country, host, online: o }) => ({ id, name, country, host, online: o })) };
    for (const p of online()) send(p.socket, m);
  };
  const updatePlayers = () => {
    // отключившихся игроков ведёт ИИ
    runner.handle({ type: 'setPlayers', players: players.filter((p) => p.online && p.country).map((p) => p.country!) });
    if (started && !players.some((p) => p.online)) runner.handle({ type: 'setPaused', paused: true });
  };
  /** сценарий партии: выбирает хост в лобби (или его задаёт загруженное сохранение) */
  let scenarioId = DEFAULT_SCENARIO;
  const loadData = () => {
    if (map && scenario && scenario.id === scenarioId) return;
    // карта читается заново: имена городов у каждого сценария свои
    map = JSON.parse(readFileSync(join(root, 'public/map/map.json'), 'utf8')) as MapData;
    scenario = JSON.parse(readFileSync(join(root, `public/map/scenarios/${scenarioId}.json`), 'utf8')) as Scenario;
    applyScenario(map, scenario);
  };

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    let me: Player | null = null;

    ws.on('message', (raw) => {
      let m: ClientMsg;
      try { m = JSON.parse(String(raw)); } catch { return; }

      if (m.type === 'hello') {
        // старая вкладка или кэш браузера: другая версия игры — не пускаем, просим перезагрузиться
        // (новые клиенты перезагрузятся сами по 'outdated', старые покажут текст ошибки)
        if (build && m.build !== build) {
          send(ws, { type: 'outdated' });
          send(ws, { type: 'error', text: 'У вас устаревшая версия игры — обновите страницу (Ctrl+F5)' });
          return;
        }
        const name = String(m.name || 'Игрок').trim().slice(0, 24) || 'Игрок';
        const existing = players.find((p) => p.name.toLowerCase() === name.toLowerCase());
        if (existing && existing.socket && existing.socket !== ws) { send(ws, { type: 'error', text: `Имя «${name}» уже занято` }); return; }
        if (!existing && started) { send(ws, { type: 'error', text: 'Игра уже идёт — новые игроки могут войти только под своим прежним именем' }); return; }
        me = existing ?? { id: nextId++, name, country: null, host: false, online: true, socket: ws };
        me.socket = ws; me.online = true;
        if (!existing) players.push(me);
        if (!started && pendingSave && !me.country) me.country = pendingSave.players[me.name] ?? null;
        // хост — игрок с этого же компьютера, иначе первый вошедший
        if (local && !players.some((p) => p.host && p !== me && p.online)) { for (const p of players) p.host = false; me.host = true; }
        if (!players.some((p) => p.host)) me.host = true;
        send(ws, { type: 'welcome', you: me.id });
        lobby();
        if (started) {
          const full = runner.fullMap();
          if (full) send(ws, { type: 'sim', msg: full });
          updatePlayers();
          runner.flush(true);
        }
        return;
      }
      if (!me) return;

      if (m.type === 'pick') {
        if (started) return;
        loadData();
        if (m.country && (!scenario!.countries.some((c) => c.id === m.country) || players.some((p) => p !== me && p.country === m.country))) {
          send(ws, { type: 'error', text: 'Эту страну уже выбрал другой игрок' }); return;
        }
        me.country = m.country;
        lobby();
        return;
      }
      if (m.type === 'start') {
        if (!me.host || started) return;
        if (online().some((p) => !p.country)) { send(ws, { type: 'error', text: 'Не все игроки выбрали страну' }); return; }
        loadData();
        started = true;
        runner.init(map!, scenario!, pendingSave ?? undefined);
        runner.handle({ type: 'setFog', on: fogSetting });
        pendingSave = null;
        updatePlayers();
        lobby();
        return;
      }
      if (m.type === 'fog') {
        if (!me.host || started) return;
        fogSetting = !!m.on;
        lobby();
        return;
      }
      if (m.type === 'scenario') {
        // смена сценария сбрасывает выбор стран и загруженное сохранение
        if (!me.host || started || !isScenarioId(m.id) || m.id === scenarioId) return;
        scenarioId = m.id;
        pendingSave = null;
        for (const p of players) p.country = null;
        lobby();
        return;
      }
      if (m.type === 'save') {
        if (!me.host || !started) return;
        const reply = runner.handle({ type: 'save', requestId: 0, name: String(m.name || 'Сохранение').slice(0, 40) });
        if (reply && reply.type === 'saved') {
          const save = reply.save;
          for (const p of players) if (p.country) save.players[p.name] = p.country;
          send(ws, { type: 'saveData', save });
        }
        return;
      }
      if (m.type === 'load') {
        if (!me.host || started || !m.save || m.save.version !== 1) return;
        const sid = m.save.scenarioId || DEFAULT_SCENARIO;
        if (!isScenarioId(sid)) { send(ws, { type: 'error', text: `Неизвестный сценарий сохранения: ${sid}` }); return; }
        scenarioId = sid; // сохранение продолжает свой сценарий
        pendingSave = m.save;
        // игроки с теми же именами сразу получают свои страны из сохранения
        for (const p of players) p.country = pendingSave.players[p.name] ?? null;
        lobby();
        return;
      }
      if (m.type === 'reset') {
        // хост начинает новую партию: все возвращаются в лобби
        if (!me.host) return;
        runner.stop();
        runner.sim = null;
        started = false;
        pendingSave = null;
        for (let i = players.length - 1; i >= 0; i--) { if (!players[i].online) players.splice(i, 1); else players[i].country = null; }
        lobby();
        return;
      }
      if (m.type === 'cmd' && started) {
        const cmd = m.cmd;
        if (HOST_CMDS.has(cmd.type)) { if (me.host) runner.handle(cmd); return; }
        if (ANY_CMDS.has(cmd.type)) { runner.handle(cmd); return; }
        if (!PLAYER_CMDS.has(cmd.type) || !me.country) return;
        // страна команды — всегда страна этого игрока, а не то, что прислал клиент
        const reply = runner.handle({ ...cmd, country: me.country } as ToSim);
        if (reply) send(ws, { type: 'sim', msg: reply });
      }
    });

    ws.on('close', () => {
      if (!me) return;
      me.socket = null; me.online = false;
      if (!started) { players.splice(players.indexOf(me), 1); if (me.host && players.length) players[0].host = true; }
      updatePlayers();
      lobby();
    });
  });

  http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!req.url?.startsWith(LAN_PATH)) return; // остальное (горячая перезагрузка Vite) не трогаем
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
}
