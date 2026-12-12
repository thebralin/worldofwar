// Игровой цикл симуляции. Общий для Web Worker (одиночная игра) и LAN-сервера (хост).
import { SPEED_TPS } from '../data/config';
import * as nuclear from './nuclear';
import * as airborne from './airborne';
import { isDifficulty } from './difficulty';
import type { FromSim, MapData, SaveGame, Scenario, Snapshot, ToSim } from '../data/types';
import * as fog from './fog';
import * as air from './air';
import { Simulation } from './Simulation';
import * as cities from './cities';
import * as command from './command';
import * as colonies from './colonies';
import * as exhaustion from './exhaustion';
import * as governor from './governor';
import * as deals from './deals';
import * as conference from './conference';
import * as naval from './naval';
import * as diplo from './diplomacy';
import * as templates from './templates';

export class SimRunner {
  sim: Simulation | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private acc = 0;
  private lastSnapshot = 0;
  private map: MapData | null = null;
  private scenario: Scenario | null = null;

  /**
   * @param post куда отправлять сообщения (всем)
   * @param minSnapshotMs не чаще одного снимка за столько миллисекунд (для сети)
   */
  /**
   * @param perPlayer туман войны в LAN: разослать каждому игроку свой отфильтрованный снимок (sim/fog.ts)
   */
  constructor(private post: (m: FromSim) => void, private minSnapshotMs = 0, private perPlayer?: (sim: Simulation, snap: Snapshot) => void) {}

  init(map: MapData, scenario: Scenario, save?: SaveGame) {
    this.map = map; this.scenario = scenario;
    this.sim = save ? Simulation.fromSave(map, scenario, save) : new Simulation(map, scenario);
    this.last = performance.now();
    this.acc = 0;
    if (this.timer) clearTimeout(this.timer);
    this.loop();
    this.post({ type: 'ready' });
    if (save) { const full = this.fullMap(); if (full) this.post(full); }
    this.flush(true);
  }

  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }

  /** Полное состояние карты — для игрока, подключившегося посреди игры */
  fullMap(): FromSim | null {
    if (!this.sim) return null;
    const owners: Record<number, string | null> = {};
    for (const [p, c] of this.sim.owners) owners[p] = c;
    const controllers: Record<number, string> = {};
    for (const [p, c] of this.sim.controllers) controllers[p] = c;
    return { type: 'map', owners, controllers };
  }

  flush(force = false) {
    const sim = this.sim;
    if (!sim) return;
    if (sim.mapDirty) {
      const controllers: Record<number, string> = {};
      for (const [p, c] of sim.controllers) controllers[p] = c;
      this.post({ type: 'map', owners: sim.mapChanged, controllers });
      sim.mapChanged = {};
      sim.mapDirty = false;
    }
    if (sim.events.length) { this.post({ type: 'events', events: sim.events }); sim.events = []; }
    const now = performance.now();
    if (force || now - this.lastSnapshot >= this.minSnapshotMs) {
      this.lastSnapshot = now;
      const snap = sim.snapshot();
      // туман войны: в LAN — свой снимок каждому, в одиночной игре — под единственного игрока
      if (sim.fog && this.perPlayer) this.perPlayer(sim, snap);
      else if (sim.fog && sim.players.size === 1) this.post({ type: 'snapshot', snapshot: fog.filterSnapshot(sim, snap, [...sim.players][0]) });
      else this.post({ type: 'snapshot', snapshot: snap });
    }
  }

  private loop = () => {
    const sim = this.sim;
    if (!sim) return;
    const now = performance.now();
    const dt = Math.min(1000, now - this.last);
    this.last = now;
    if (!sim.paused) {
      this.acc += dt;
      const interval = 1000 / SPEED_TPS[sim.speed];
      let steps = 0;
      while (this.acc >= interval && steps < 20) { sim.step(); this.acc -= interval; steps++; }
      if (steps > 0) this.flush();
    }
    this.timer = setTimeout(this.loop, 16);
  };

  /** Выполнить команду. Ответ на прогноз возвращается, а не рассылается. */
  handle(m: ToSim): FromSim | null {
    if (m.type === 'init') { this.init(m.map, m.scenario); return null; }
    const sim = this.sim;
    if (!sim) return null;
    switch (m.type) {
      case 'setSpeed': sim.speed = Math.max(1, Math.min(5, m.speed)); break;
      // во время мирной конференции с игроками игра стоит (sim/conference.ts)
      case 'setPaused': if (m.paused || !conference.involvesPlayer(sim)) { sim.paused = m.paused; this.acc = 0; } break;
      case 'setPlayers': sim.players = new Set(m.players); sim.invalidateOpinions(); break;
      case 'setFog': sim.fog = m.on; break;
      case 'setRules': sim.difficulty = isDifficulty(m.difficulty) ? m.difficulty : 'normal'; sim.sandbox = !!m.sandbox; sim.recomputeIncome(); break;
      // ручной приказ игрока: корпус какое-то время не перебивает его (sim/command.ts)
      case 'move': if (sim.armies.get(m.army)?.owner === m.country && sim.orderMove(m.country, m.army, m.target)) command.markManual(sim, m.army); break;
      case 'stop': { const a = sim.armies.get(m.army); if (a && a.owner === m.country && !a.inBattle) { a.path = []; a.progress = 0; command.markManual(sim, m.army); } break; }
      case 'merge': sim.merge(m.country, m.province); break;
      case 'split': sim.split(m.country, m.army, m.mode); break;
      case 'recruit': sim.recruit(m.country, m.province, m.unit, m.count ?? 1); break;
      case 'cancelTraining': sim.cancelTraining(m.country, m.ids); break;
      case 'cancelBuild': sim.cancelBuild(m.country, m.province); break;
      case 'joinWar': diplo.joinWar(sim, m.country, m.ally, m.enemy); break;
      case 'saveTemplate': templates.saveTemplate(sim, m.country, m.template); break;
      case 'deleteTemplate': templates.deleteTemplate(sim, m.country, m.id); break;
      case 'recruitDivision': templates.recruitDivision(sim, m.country, m.province, m.template, m.count ?? 1); break;
      case 'setArmyTemplate': templates.setArmyTemplate(sim, m.country, m.army, m.template); break;
      case 'disband': sim.disband(m.country, m.army); break;
      case 'disbandMany': for (const id of m.armies) sim.disband(m.country, id); break;
      case 'disbandFleet': naval.disbandFleet(sim, m.country, m.fleet); break;
      case 'research': sim.setResearch(m.country, m.tech); break;
      case 'researchQueue': sim.setResearchQueue(m.country, m.queue); break;
      case 'build': sim.build(m.country, m.province, m.building); break;
      case 'upgrade': sim.upgrade(m.country, m.army); break;
      case 'save': {
        const snap = sim.snapshot();
        const save: SaveGame = { version: 1, name: m.name, savedAt: new Date().toISOString(), scenarioId: this.scenario?.id ?? '264bc', year: snap.year, players: {}, sim: sim.toSave() };
        return { type: 'saved', requestId: m.requestId, save };
      }
      case 'load':
        if (this.map && this.scenario) this.init(this.map, this.scenario, m.save);
        return null;
      case 'declareWar': sim.declareWar(m.country, m.target); break;
      case 'offerPeace': sim.offerPeace(m.country, m.target, m.takeOccupied, m.vassal); break;
      case 'diplo': sim.diplomacy(m.country, m.target, m.action); break;
      case 'answerProposal': sim.answerProposal(m.country, m.from, m.proposal, m.accept); break;
      case 'diploPreview': return { type: 'diploPreview', requestId: m.requestId, target: m.target, previews: sim.diploPreview(m.country, m.target) };
      case 'answerPeace': sim.answerPeace(m.country, m.from, m.accept); break;
      case 'forecast': return { type: 'forecast', requestId: m.requestId, forecast: sim.forecastAttack(m.country, m.army, m.target) };
      case 'buildShips': sim.buildShips(m.country, m.province, m.count ?? 1, m.cls ?? 'line'); break;
      case 'fleetMove': sim.fleetMove(m.country, m.fleet, m.target); break;
      case 'buildNuke': nuclear.buildNuke(sim, m.country); break;
      case 'nuke': nuclear.strike(sim, m.country, m.target); break;
      case 'airDrop': if (airborne.airDrop(sim, m.country, m.army, m.target)) command.markManual(sim, m.army); break;
      case 'fleetStop': sim.fleetStop(m.country, m.fleet); break;
      case 'buildAir': air.buildAir(sim, m.country, m.province, m.count ?? 1); break;
      case 'airMission': air.setMission(sim, m.country, m.wing, m.mission, m.target ?? null); break;
      case 'airRebase': air.rebase(sim, m.country, m.wing, m.base); break;
      case 'disbandAir': air.disband(sim, m.country, m.wing); break;
      case 'embark': sim.embark(m.country, m.army, m.fleet); break;
      case 'unload': sim.unload(m.country, m.fleet); break;
      case 'leadArmy': sim.leadArmy(m.country, m.army); break;
      case 'heirFocus': sim.heirFocus(m.country, m.focus); break;
      case 'setGov': sim.setGov(m.country, m.gov); break;
      case 'bolster': sim.bolster(m.country); break;
      case 'elect': sim.elect(m.country, m.index); break;
      case 'foundCity': cities.foundCity(sim, m.country, m.province); break;
      case 'sack': cities.sack(sim, m.country, m.province); break;
      case 'settle': colonies.queueSettle(sim, m.country, m.provinces); break;
      case 'unsettle': colonies.unqueueSettle(sim, m.country, m.provinces); break;
      case 'recruitColonial': colonies.recruitColonial(sim, m.country, m.province, m.count ?? 1); break;
      case 'setMobilized': exhaustion.setMobilized(sim, m.country, m.on); break;
      case 'queueBuild': governor.queueBuild(sim, m.country, m.province, m.building); break;
      case 'unqueueBuild': governor.unqueueBuild(sim, m.country, m.province, m.index); break;
      case 'buildAll': governor.buildAll(sim, m.country, m.building); break;
      case 'setFocus':
        if (m.province !== undefined && m.focus === null) governor.clearCityFocus(sim, m.country, m.province);
        else governor.setFocus(sim, m.country, m.focus ?? 'manual', m.province);
        break;
      case 'proposeDeal': deals.proposeDeal(sim, { ...m.deal, from: m.country }); break;
      case 'answerDeal': deals.answerDeal(sim, m.country, m.id, m.accept); break;
      case 'conferenceAct': conference.act(sim, m.country, m.act); break;
      case 'dealPreview': return { type: 'dealPreview', requestId: m.requestId, preview: deals.previewDeal(sim, { ...m.deal, from: m.country }) };
      case 'moveMany': command.moveMany(sim, m.country, m.armies, m.target); break;
      case 'stopMany': command.stopMany(sim, m.country, m.armies); break;
      case 'mergeArmies': command.mergeArmies(sim, m.country, m.armies); break;
      case 'createCorps': command.createCorps(sim, m.country, m.armies); break;
      case 'corpsAdd': command.corpsAdd(sim, m.country, m.corps, m.armies); break;
      case 'corpsRemove': command.corpsRemove(sim, m.country, m.armies); break;
      case 'disbandCorps': command.disbandCorps(sim, m.country, m.corps); break;
      case 'corpsOrder': command.setOrder(sim, m.country, m.corps, m.order); break;
      case 'corpsTemplate': command.setTemplate(sim, m.country, m.corps, m.template, m.mobilize); break;
      case 'renameCorps': command.renameCorps(sim, m.country, m.corps, m.name); break;
      case 'corpsArrow': command.setArrow(sim, m.country, m.corps, m.chain); break;
    }
    this.flush(true);
    return null;
  }
}
