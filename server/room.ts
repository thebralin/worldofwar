// Комната сетевой игры: лобби, игроки, симуляция. Не знает, откуда соединения:
// LAN-сервер (Node + ws внутри Vite, lanServer.ts) и онлайн-сервер (Bun + Hono, online.ts) подают ей Conn.
import type { FromSim, MapData, SaveGame, Scenario, ToSim } from '../src/data/types';
import { isDifficulty } from '../src/sim/difficulty';
import type { ClientMsg, LobbyPlayer, ServerMsg } from '../src/net/protocol';
import { SimRunner } from '../src/sim/runner';
import { filterSnapshot } from '../src/sim/fog';
import { DEFAULT_SCENARIO, applyScenario, isScenarioId } from '../src/data/scenarios';

/** Соединение игрока: всё, что комнате нужно от сокета */
export interface Conn {
  send(data: string): void;
  readonly open: boolean;
}

export interface RoomOptions {
  /** прочитать файл данных карты: 'map/map.json', 'map/scenarios/<id>.json' */
  readText: (path: string) => string;
  /** номер сборки — клиенты другой версии не допускаются */
  build?: string;
  /** адреса для входа (LAN: адреса хоста в сети) */
  addresses?: () => string[];
  /** код комнаты (онлайн) */
  code?: string;
  /** сколько игроков пускать */
  maxPlayers?: number;
}

/** Обработчики одного соединения */
export interface Session {
  message(raw: string): void;
  close(): void;
}

interface Player extends LobbyPlayer { conn: Conn | null }

const PLAYER_CMDS = new Set<ToSim['type']>(['move', 'stop', 'merge', 'split', 'disband', 'disbandMany', 'disbandFleet', 'research', 'build', 'upgrade', 'diplo', 'answerProposal', 'diploPreview', 'recruit', 'declareWar', 'offerPeace', 'answerPeace', 'forecast',
  'buildShips', 'fleetMove', 'fleetStop', 'buildAir', 'airMission', 'airRebase', 'disbandAir', 'embark', 'unload', 'leadArmy', 'heirFocus', 'setGov', 'elect',
  'foundCity', 'sack', 'moveMany', 'stopMany', 'mergeArmies', 'createCorps', 'corpsAdd', 'corpsRemove', 'disbandCorps',
  'corpsOrder', 'corpsTemplate', 'renameCorps', 'settle', 'unsettle', 'recruitColonial', 'setMobilized', 'queueBuild', 'unqueueBuild', 'buildAll', 'setFocus', 'proposeDeal', 'answerDeal', 'dealPreview', 'conferenceAct', 'corpsArrow',
  'cancelTraining', 'cancelBuild', 'joinWar', 'saveTemplate', 'deleteTemplate', 'recruitDivision', 'setArmyTemplate']);
// скорость меняет только хост; паузу (и снятие с паузы) может ставить любой игрок
const HOST_CMDS = new Set<ToSim['type']>(['setSpeed']);
const ANY_CMDS = new Set<ToSim['type']>(['setPaused']);

export class Room {
  private players: Player[] = [];
  private nextId = 1;
  started = false;
  private map: MapData | null = null;
  private scenario: Scenario | null = null;
  /** сохранение, загруженное хостом в лобби */
  private pendingSave: SaveGame | null = null;
  /** туман войны: настройка лобби (хост), по умолчанию включён (решение 2026-11-20) */
  private fogSetting = true;
  private rules: { difficulty: 'novice' | 'normal' | 'god'; sandbox: boolean } = { difficulty: 'normal', sandbox: false };
  /** сценарий партии: выбирает хост в лобби (или его задаёт загруженное сохранение) */
  private scenarioId = DEFAULT_SCENARIO;
  private runner: SimRunner;
  /** когда в комнате последний раз был кто-то в сети (для уборки пустых комнат) */
  lastSeen = Date.now();

  constructor(private opts: RoomOptions) {
    // снимки не чаще 10 раз в секунду; с туманом — каждому игроку свой (видит только своё, sim/fog.ts)
    this.runner = new SimRunner((m) => this.broadcastSim(m), 100, (sim, snap) => {
      for (const p of this.online()) {
        const s = p.country ? filterSnapshot(sim, snap, p.country) : snap;
        this.sendTo(p.conn, { type: 'sim', msg: { type: 'snapshot', snapshot: s } });
      }
    });
  }

  get onlineCount() { return this.online().length; }
  get playerCount() { return this.players.length; }

  /** остановить симуляцию (комната удаляется) */
  dispose() { this.runner.stop(); this.runner.sim = null; for (const p of this.players) p.conn = null; }

  private online() { return this.players.filter((p) => p.conn && p.conn.open); }
  private sendTo(c: Conn | null, m: ServerMsg) { if (c && c.open) c.send(JSON.stringify(m)); }
  private broadcastSim(msg: FromSim) {
    const data = JSON.stringify({ type: 'sim', msg } satisfies ServerMsg);
    for (const p of this.online()) p.conn!.send(data);
  }
  private lobby() {
    const m: ServerMsg = {
      type: 'lobby', started: this.started, fog: this.fogSetting, difficulty: this.rules.difficulty, sandbox: this.rules.sandbox, scenario: this.scenarioId, addresses: this.opts.addresses?.() ?? [], room: this.opts.code,
      save: this.pendingSave ? { name: this.pendingSave.name, year: this.pendingSave.year } : null,
      players: this.players.map(({ id, name, country, host, online: o }) => ({ id, name, country, host, online: o })),
    };
    for (const p of this.online()) this.sendTo(p.conn, m);
  }
  private updatePlayers() {
    // отключившихся игроков ведёт ИИ
    this.runner.handle({ type: 'setPlayers', players: this.players.filter((p) => p.online && p.country).map((p) => p.country!) });
    if (this.started && !this.players.some((p) => p.online)) this.runner.handle({ type: 'setPaused', paused: true });
  }
  private loadData() {
    if (this.map && this.scenario && this.scenario.id === this.scenarioId) return;
    // карта читается заново: имена городов у каждого сценария свои
    this.map = JSON.parse(this.opts.readText('map/map.json')) as MapData;
    this.scenario = JSON.parse(this.opts.readText(`map/scenarios/${this.scenarioId}.json`)) as Scenario;
    applyScenario(this.map, this.scenario);
  }

  /**
   * Новое соединение.
   * @param local игрок с компьютера хоста (LAN) — он становится хостом
   */
  connect(conn: Conn, local = false): Session {
    let me: Player | null = null;
    return {
      message: (raw) => {
        let m: ClientMsg;
        try { m = JSON.parse(raw); } catch { return; }
        if (!m || typeof m !== 'object') return;
        me = this.onMessage(conn, me, m, local);
      },
      close: () => {
        if (!me || me.conn !== conn) return;
        me.conn = null; me.online = false;
        if (!this.started) { this.players.splice(this.players.indexOf(me), 1); if (me.host && this.players.length) this.players[0].host = true; }
        this.lastSeen = Date.now();
        this.updatePlayers();
        this.lobby();
      },
    };
  }

  private onMessage(conn: Conn, me: Player | null, m: ClientMsg, local: boolean): Player | null {
    const { players, runner } = this;
    if (m.type === 'hello') {
      // старая вкладка или кэш браузера: другая версия игры — не пускаем, просим перезагрузиться
      // (новые клиенты перезагрузятся сами по 'outdated', старые покажут текст ошибки)
      if (this.opts.build && m.build !== this.opts.build) {
        this.sendTo(conn, { type: 'outdated' });
        this.sendTo(conn, { type: 'error', text: 'У вас устаревшая версия игры — обновите страницу (Ctrl+F5)' });
        return me;
      }
      const name = String(m.name || 'Игрок').trim().slice(0, 24) || 'Игрок';
      const existing = players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (existing && existing.conn && existing.conn.open && existing.conn !== conn) { this.sendTo(conn, { type: 'error', text: `Имя «${name}» уже занято` }); return me; }
      if (!existing && this.started) { this.sendTo(conn, { type: 'error', text: 'Игра уже идёт — новые игроки могут войти только под своим прежним именем' }); return me; }
      if (!existing && this.opts.maxPlayers && players.length >= this.opts.maxPlayers) { this.sendTo(conn, { type: 'error', text: `Комната заполнена (не больше ${this.opts.maxPlayers} игроков)` }); return me; }
      me = existing ?? { id: this.nextId++, name, country: null, host: false, online: true, conn };
      me.conn = conn; me.online = true;
      if (!existing) players.push(me);
      this.lastSeen = Date.now();
      if (!this.started && this.pendingSave && !me.country) me.country = this.pendingSave.players[me.name] ?? null;
      // хост — игрок с этого же компьютера, иначе первый вошедший
      if (local && !players.some((p) => p.host && p !== me && p.online)) { for (const p of players) p.host = false; me.host = true; }
      if (!players.some((p) => p.host)) me.host = true;
      this.sendTo(conn, { type: 'welcome', you: me.id });
      this.lobby();
      if (this.started) {
        const full = runner.fullMap();
        if (full) this.sendTo(conn, { type: 'sim', msg: full });
        this.updatePlayers();
        runner.flush(true);
      }
      return me;
    }
    if (!me) return me;

    switch (m.type) {
      case 'pick': {
        if (this.started) break;
        this.loadData();
        if (m.country && (!this.scenario!.countries.some((c) => c.id === m.country) || players.some((p) => p !== me && p.country === m.country))) {
          this.sendTo(conn, { type: 'error', text: 'Эту страну уже выбрал другой игрок' }); break;
        }
        me.country = m.country;
        this.lobby();
        break;
      }
      case 'start': {
        if (!me.host || this.started) break;
        if (this.online().some((p) => !p.country)) { this.sendTo(conn, { type: 'error', text: 'Не все игроки выбрали страну' }); break; }
        this.loadData();
        this.started = true;
        runner.init(this.map!, this.scenario!, this.pendingSave ?? undefined);
        runner.handle({ type: 'setFog', on: this.fogSetting });
        // правила — только для новой партии; у сохранения свои (они в нём записаны)
        if (!this.pendingSave) runner.handle({ type: 'setRules', ...this.rules });
        this.pendingSave = null;
        this.updatePlayers();
        this.lobby();
        break;
      }
      case 'fog':
        if (!me.host || this.started) break;
        this.fogSetting = !!m.on;
        this.lobby();
        break;
      case 'rules':
        if (!me.host || this.started || !isDifficulty(m.difficulty)) break;
        this.rules = { difficulty: m.difficulty, sandbox: !!m.sandbox };
        this.lobby();
        break;
      case 'scenario':
        // смена сценария сбрасывает выбор стран и загруженное сохранение
        if (!me.host || this.started || !isScenarioId(m.id) || m.id === this.scenarioId) break;
        this.scenarioId = m.id;
        this.pendingSave = null;
        for (const p of players) p.country = null;
        this.lobby();
        break;
      case 'save': {
        if (!me.host || !this.started) break;
        const reply = runner.handle({ type: 'save', requestId: 0, name: String(m.name || 'Сохранение').slice(0, 40) });
        if (reply && reply.type === 'saved') {
          const save = reply.save;
          for (const p of players) if (p.country) save.players[p.name] = p.country;
          this.sendTo(conn, { type: 'saveData', save });
        }
        break;
      }
      case 'load': {
        if (!me.host || this.started || !m.save || m.save.version !== 1) break;
        const sid = m.save.scenarioId || DEFAULT_SCENARIO;
        if (!isScenarioId(sid)) { this.sendTo(conn, { type: 'error', text: `Неизвестный сценарий сохранения: ${sid}` }); break; }
        this.scenarioId = sid; // сохранение продолжает свой сценарий
        this.pendingSave = m.save;
        // игроки с теми же именами сразу получают свои страны из сохранения
        for (const p of players) p.country = this.pendingSave.players[p.name] ?? null;
        this.lobby();
        break;
      }
      case 'reset':
        // хост начинает новую партию: все возвращаются в лобби
        if (!me.host) break;
        runner.stop();
        runner.sim = null;
        this.started = false;
        this.pendingSave = null;
        for (let i = players.length - 1; i >= 0; i--) { if (!players[i].online) players.splice(i, 1); else players[i].country = null; }
        this.lobby();
        break;
      case 'cmd': {
        if (!this.started || !m.cmd || typeof m.cmd !== 'object') break;
        const cmd = m.cmd;
        if (HOST_CMDS.has(cmd.type)) { if (me.host) runner.handle(cmd); break; }
        if (ANY_CMDS.has(cmd.type)) { runner.handle(cmd); break; }
        if (!PLAYER_CMDS.has(cmd.type) || !me.country) break;
        // страна команды — всегда страна этого игрока, а не то, что прислал клиент
        try {
          const reply = runner.handle({ ...cmd, country: me.country } as ToSim);
          if (reply) this.sendTo(conn, { type: 'sim', msg: reply });
        } catch (e) {
          // кривая команда не должна ронять сервер со всеми комнатами
          console.error('команда', cmd.type, e);
        }
        break;
      }
    }
    return me;
  }
}
