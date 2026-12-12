// Связывает всё вместе в основном потоке: загрузку, камеру, отрисовку, ввод и симуляцию.
import { loadGame, loadScenario, type LoadedMap } from '../data/load';
import { UNIT_CLASSES } from '../data/types';
import { ask } from '../ui/Confirm';
import { AIR_GENS } from '../data/air';
import { AIRBORNE } from '../sim/airborne';
import { Effects } from '../render/Effects';
import type { Difficulty } from '../sim/difficulty';
import { DEFAULT_SCENARIO, applyScenario, isScenarioId } from '../data/scenarios';
import type { Army, CityFocus, Corps, CorpsOrder, Deal, DealPreview, DiploAction, DiploPreview, Fleet, Forecast, FromSim, GameEvent, ProposalKind, ProvinceDef, SaveGame, Snapshot, ToSim, UnitClass } from '../data/types';
import type { ShipClass } from '../data/ships';
import type { AirMission } from '../data/air';
import { putSave } from './saves';
import { TECH_BY_ID } from '../data/tech';
import { BUILDING_BY_ID } from '../data/buildings';
import { UNIT_CLASS_RU } from '../data/units';
import { ECONOMY, ERA_NAMES, GAME_YEAR, SPEED_TPS } from '../data/config';
import { ArmyLayer } from '../render/ArmyLayer';
import { GOV, type GovForm, type HeirFocus } from '../data/rulers';
import { CITY_LEVELS } from '../data/cities';
import { COLONY_INCOME } from '../data/colonies';
import { CONF } from '../sim/conference';
import { REBELS, REBELS_COLOR, REBELS_NAME, assimIncome } from '../data/unrest';
import { MAP_MODES, NO_RESOURCE, RELATION_COLOR, RESOURCE_COLOR, TERRAIN_COLOR, type MapMode, type Relation } from '../render/mapModes';

const fmtN = (n: number) => Math.round(n).toLocaleString('ru-RU');
import { Camera } from '../render/Camera';
import { Labels } from '../render/Labels';
import { MapRenderer } from '../render/MapRenderer';
import { Store } from './Store';
import { sound } from '../audio/Sound';
import { battleSfx, eventSfx } from '../audio/events';
import { NetLink, WorkerLink, type NetStatus, type SimLink } from './SimLink';
import { ONLINE, ROOM_API, type LobbyPlayer, type ServerMsg } from '../net/protocol';

export type Phase = 'loading' | 'menu' | 'pick' | 'lobby' | 'play' | 'error';

/** province — где на карте событие (клик по тосту показывает его) */
export interface Toast { id: number; text: string; tone: 'good' | 'bad' | 'info'; province?: number; n?: number }
export type Modal = { kind: 'war'; target: string } | { kind: 'peace'; target: string } | { kind: 'menu' } | { kind: 'tech' } | { kind: 'economy' } | { kind: 'diplo'; target: string | null }
  | { kind: 'peaceOffer'; from: string; takeOccupied: boolean; provinces: number } | { kind: 'ruler' } | { kind: 'election' }
  | { kind: 'army'; corps?: number } | { kind: 'deal' } | { kind: 'templates' } | null;

/** Режим выбора цели для приказа корпусу: следующий ПКМ по карте задаёт цель */
/** frontPick — клик по стране противника: фронт по всей границе с ней (плейтест 4) */
export interface OrderMode { corps: number; kind: 'attack' | 'siege' | 'defend' | 'drawFront' | 'arrow' | 'frontPick' }

export interface LobbyState { players: LobbyPlayer[]; started: boolean; addresses: string[]; you: number; fog: boolean; /** код комнаты (онлайн) */ room?: string; difficulty?: Difficulty; sandbox?: boolean }
export interface PendingAttack { army: number; target: number; forecast: Forecast | null }

export interface UIState {
  phase: Phase;
  loadingText: string;
  error?: string;
  snapshot?: Snapshot;
  hover: number;
  selected: number;
  selectedArmy: number;
  /** выбранный флот */
  selectedFleet: number;
  player: string | null;
  /** режим карты (render/mapModes.ts) */
  mapMode: MapMode;
  toasts: Toast[];
  modal: Modal;
  pending: PendingAttack | null;
  mode: 'single' | 'lan';
  lobby: LobbyState | null;
  net: NetStatus | null;
  netError?: string;
  /** масштаб интерфейса */
  uiScale: number;
  /** LAN: сохранение, загруженное в лобби */
  lobbySave: { name: string; year: number } | null;
  /** последнее сохранение — для «Скачать файл» */
  lastSave: SaveGame | null;
  /** оценка дипломатических действий для выбранной страны */
  diploPreview: { target: string; previews: DiploPreview[] } | null;
  /** мульти-выделение своих армий (Shift+клик, Shift+рамка) */
  multi: number[];
  /** ждём ПКМ по карте — цель приказа корпусу */
  orderMode: OrderMode | null;
  /** рисуемый участок фронта или стрелка наступления (провинции по порядку) */
  drawPath: number[];
  /** важные уведомления (война, предложения) — висят, пока игрок их не закроет; окна сами не открываются */
  notices: Notice[];
  /** боковая панель «Армия» справа открыта (решение 2026-11-20) */
  sidebar: boolean;
  /** режим освоения: клик по ничейной земле ставит/убирает её в очереди, Shift+рамка — все ничейные в рамке */
  settleMode: boolean;
  /** выбор цели на карте: выброска десанта армией или ядерный удар (sim/airborne.ts, sim/nuclear.ts) */
  targetMode: { kind: 'drop'; army: number } | { kind: 'nuke' } | null;
  /** черновик сделки (sim/deals.ts) и её оценка; dealPick — выбираем провинции для сделки на карте */
  deal: Deal | null;
  dealPreview: DealPreview | null;
  dealPick: boolean;
  /** текущий сценарий (data/scenarios.ts); пока грузится другой — scenarioLoading */
  scenarioId: string;
  scenarioLoading: boolean;
  /** свёрнутые панели (плейтест 5): ключ панели → свёрнута; запоминается в браузере */
  collapsed: Record<string, boolean>;
  /** сенсорный режим (телефоны, 2026-12-08): крупные кнопки, приказ касанием, удержание вместо наведения */
  touch: boolean;
  /** настройка сенсорного режима: auto — по первому касанию/мыши */
  touchPref: TouchPref;
  /** приказ одним касанием, без подтверждения (настройка; по умолчанию — два касания) */
  oneTap: boolean;
  /** 3D-модели армий, флотов и столиц на карте (настройка, ночь на 12-е; по умолчанию — да) */
  models: boolean;
  /** цель приказа, показанная касанием и ждущая подтверждения */
  aim: Aim | null;
  /** касание по своей армии добавляет её в группу (замена Shift+клик) */
  multiAdd: boolean;
  /** следующее протягивание пальцем рисует рамку (замена Shift+перетаскивание) */
  boxMode: boolean;
  /** мини-карта открыта (телефон) */
  minimap: boolean;
}

export type TouchPref = 'auto' | 'on' | 'off';
/** имя автосохранения при сворачивании (телефон): хранится одно, заменяется */
/** 1 год, 2 года, 5 лет, 21 год */
export function yearsWord(n: number): string {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a >= 11 && a <= 14) return 'лет';
  return b === 1 ? 'год' : b >= 2 && b <= 4 ? 'года' : 'лет';
}

export const AUTO_HIDDEN = 'Автосохранение (свёрнуто)';
/** Цель приказа на телефоне: первое касание показывает, второе (или «✓») отдаёт приказ */
export interface Aim { target: number; forecast: Forecast | null; requestId: number }

/** Важное уведомление: заголовок, пояснение и необязательная кнопка действия */
export interface Notice { id: number; tone: 'bad' | 'good' | 'info'; title: string; text?: string; flag?: string; open?: Modal; openText?: string;
  /** где на карте событие: клик по тексту уведомления показывает это место */
  province?: number;
  /** кнопка-действие (например «Вступить в войну союзника») */
  action?: () => void; actionText?: string;
  /** ключ: новое уведомление с тем же ключом заменяет старое; по ключу его снимают, когда вопрос решён (выборы, предложение мира) */
  key?: string }

export class Game {
  readonly store = new Store<UIState>({
    phase: 'loading', loadingText: 'Запуск…', hover: 0, selected: 0, selectedArmy: 0, selectedFleet: 0, player: null, mapMode: 'political',
    toasts: [], modal: null, pending: null, mode: 'single', lobby: null, net: null,
    uiScale: loadScale(), lobbySave: null, lastSave: null, diploPreview: null, multi: [], orderMode: null, drawPath: [], notices: [],
    sidebar: loadSidebar(), settleMode: false, targetMode: null, deal: null, dealPreview: null, dealPick: false,
    scenarioId: DEFAULT_SCENARIO, scenarioLoading: false, collapsed: loadCollapsed(),
    touchPref: loadPref('wow.touch', 'auto') as TouchPref, touch: loadPref('wow.touch', 'auto') === 'on', oneTap: loadPref('wow.oneTap', '0') === '1', models: loadPref('wow.models', '1') === '1',
    aim: null, multiAdd: false, boxMode: false, minimap: false,
  });

  /** Свернуть/развернуть панель (только интерфейс, в симуляцию не уходит) */
  toggleCollapsed(key: string) {
    const collapsed = { ...this.store.get().collapsed, [key]: !this.store.get().collapsed[key] };
    this.store.set({ collapsed });
    try { localStorage.setItem('wow.collapsed', JSON.stringify(collapsed)); } catch { /* нет хранилища */ }
  }
  /** рамка выделения (экранные координаты), пока тянем Shift+мышью */
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** ждём, пока появится корпус, созданный из выделенных армий (стрелка для армий без корпуса) */
  private pendingCorps: { armies: number[]; run: (id: number) => void; until: number } | null = null;
  data!: LoadedMap;
  camera!: Camera;
  owners = new Map<number, string>();
  controllers = new Map<number, string>();
  countryNames = new Map<string, string>();
  countryColors = new Map<string, string>();
  countryIndex = new Map<string, number>();
  private renderer!: MapRenderer;
  private labels!: Labels;
  /** анимации поверх карты: десант, ядерный удар (render/Effects.ts) */
  private effects!: Effects;
  private armyLayer!: ArmyLayer;
  private link: SimLink | null = null;
  private dirty = true;
  /** когда пришёл последний снимок — для плавного движения армий между тиками */
  private snapAt = 0;
  private toastId = 1;
  private requestId = 1;

  constructor(private mapCanvas: HTMLCanvasElement, private labelCanvas: HTMLCanvasElement) {}

  async start() {
    // последний выбранный в меню сценарий
    let sid = DEFAULT_SCENARIO;
    try { const v = localStorage.getItem('wow.scenario'); if (isScenarioId(v)) sid = v; } catch { /* нет хранилища */ }
    try {
      this.data = await loadGame(sid, (t) => this.store.set({ loadingText: t }));
    } catch (e) {
      if (sid !== DEFAULT_SCENARIO) { try { localStorage.removeItem('wow.scenario'); } catch { /* нет хранилища */ } }
      this.store.set({ phase: 'error', error: 'Не удалось загрузить карту: ' + String(e) });
      return;
    }
    const { map } = this.data;
    this.useScenarioData();

    this.camera = new Camera(map.width, map.height);
    this.resize();
    try {
      this.renderer = new MapRenderer(this.mapCanvas, map.width, map.height, map.landCount, this.data.terrain, this.data.idPixels);
    } catch (e) {
      this.store.set({ phase: 'error', error: String(e) });
      return;
    }
    this.repaint();
    this.labels = new Labels(this.labelCanvas, map.provinces, map.width);
    this.effects = new Effects(map.width);
    this.labels.rebuild(this.owners, this.shortNames());
    this.armyLayer = new ArmyLayer(map.provinces, map.width);
    this.armyLayer.models.onReady = () => { this.dirty = true; };

    const focus = this.focusScenario();

    this.bindInput();
    applyTouchClass(this.store.get().touch);
    this.bindMobile();
    window.addEventListener('resize', () => { this.resize(); applyScale(this.store.get().uiScale); this.dirty = true; });
    this.store.set({ phase: 'menu', selected: focus });
    // автоматический вход в лобби после «Новой игры» у хоста
    try {
      if (sessionStorage.getItem('wow.autolan')) {
        sessionStorage.removeItem('wow.autolan');
        const name = localStorage.getItem('wow.name');
        const room = sessionStorage.getItem('wow.room') ?? undefined;
        if (name && (!ONLINE || room)) this.startLan(name, room);
      }
    } catch { /* нет хранилища */ }
    this.renderer.selected = focus;
    let lastDraw = 0;
    const frame = (t: number) => {
      // пока армии идут — перерисовываем каждый кадр, чтобы движение было плавным;
      // на телефоне (сенсорный режим) — не чаще 30 раз в секунду, ради батареи; жесты камеры — без ограничения
      const snap = this.store.get().snapshot;
      // с моделями — и пока идут бои (модели в бою дрожат)
      const moving = !!snap && !snap.paused && (snap.armies.some((a) => a.path.length) || snap.fleets.some((f) => f.path.length) || (this.store.get().models && snap.battles.length > 0));
      const fx = this.effects.active;
      if (this.dirty || fx || (moving && (!this.store.get().touch || t - lastDraw >= 32))) { lastDraw = t; this.draw(); }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private draw() {
    this.renderer.render(this.camera);
    this.labels.render(this.camera);
    this.drawRivers(this.labels.ctx);
    this.drawConference(this.labels.ctx);
    const s = this.store.get();
    if (s.snapshot) {
      const snap = s.snapshot;
      const elapsedTicks = snap.paused ? 0 : ((performance.now() - this.snapAt) / 1000) * SPEED_TPS[snap.speed];
      const me = s.player;
      this.armyLayer.draw(this.labels.ctx, this.camera, snap, {
        colors: this.countryColors, capitals: new Set(Object.values(snap.capitals)), selected: s.selectedArmy, selectedFleet: s.selectedFleet, player: me,
        pending: s.pending?.army ?? 0, elapsedTicks, scale: s.uiScale,
        relation: (owner) => (owner === me ? 'own' : this.atWar(me, owner) ? 'enemy' : 'other'),
        multi: new Set(s.multi),
        // свои корпуса и корпуса союзников (их стрелки видны — помогает договориться о плане в LAN)
        corps: snap.corps.filter((k) => k.owner === me || (me !== null && this.isFriendly(me, k.owner))),
        drawPath: s.orderMode?.kind === 'drawFront' || s.orderMode?.kind === 'arrow' ? { kind: s.orderMode.kind, path: s.drawPath } : null,
        controller: (pid) => this.controller(pid),
        settle: { queue: (me && snap.settleQueue[me]) || [], progress: snap.settleProgress },
        ghosts: [...this.ghosts.values()].filter((g) => g.until > performance.now()).map((g) => g.army),
        models: s.models,
        capitalOf: new Map(Object.entries(snap.capitals).map(([c, p]) => [p, c])),
      });
    }
    if (s.targetMode) this.drawTargetMode(this.labels.ctx);
    this.effects.draw(this.labels.ctx, this.camera, s.uiScale);
    if (s.aim) this.drawAim(this.labels.ctx, s.aim.target);
    // рамка мульти-выделения
    if (this.box) {
      const ctx = this.labels.ctx, b = this.box;
      ctx.save();
      ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.fillStyle = 'rgba(255,211,77,0.08)';
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
    this.dirty = false;
  }

  /** Страны, владельцы и цвета — из текущего сценария (при старте и смене сценария) */
  private useScenarioData() {
    const sc = this.data.scenario;
    this.countryNames.clear(); this.countryColors.clear(); this.countryIndex.clear();
    sc.countries.forEach((c, i) => {
      this.countryNames.set(c.id, c.name);
      this.countryColors.set(c.id, c.color);
      this.countryIndex.set(c.id, i);
    });
    // мятежники (sim/unrest.ts): не страна, но армии и занятые провинции надо как-то назвать и раскрасить
    this.countryNames.set(REBELS, REBELS_NAME);
    this.countryColors.set(REBELS, REBELS_COLOR);
    this.countryIndex.set(REBELS, sc.countries.length);
    this.owners = new Map(Object.entries(sc.owners).map(([p, c]) => [Number(p), c]));
    this.controllers = new Map();
    this.store.set({ scenarioId: sc.id });
  }

  /** Камера на «главную» страну сценария (в меню); возвращает её столицу */
  private focusScenario(): number {
    const sc = this.data.scenario;
    const cap = (sc.countries.find((c) => c.id === (sc.focus ?? 'rome')) ?? sc.countries[0])?.capital ?? 1;
    const p = this.data.map.provinces[cap - 1];
    // античность — вид на Средиземноморье (чуть правее и ниже Рима), как раньше
    if (sc.focus) this.camera.centerOn(p.x, p.y, 1.6); else this.camera.centerOn(p.x + 120, p.y + 40, 1.6);
    return cap;
  }

  /**
   * Сменить сценарий (меню, лобби LAN, загрузка сохранения другого сценария).
   * Карта не перезагружается: меняются только страны, владельцы и имена городов.
   */
  async setScenario(id: string): Promise<boolean> {
    if (!isScenarioId(id)) { this.toast(`Неизвестный сценарий: ${id}`, 'bad'); return false; }
    if (id === this.data.scenario.id) return true;
    this.store.set({ scenarioLoading: true });
    try {
      const sc = await loadScenario(id);
      applyScenario(this.data.map, sc, this.data.base);
      this.data.scenario = sc;
    } catch (e) {
      this.toast('Не удалось загрузить сценарий: ' + String(e), 'bad');
      this.store.set({ scenarioLoading: false });
      return false;
    }
    this.useScenarioData();
    this.labels.rebuild(this.owners, this.shortNames());
    const focus = this.focusScenario();
    this.renderer.selected = focus;
    this.store.set({ scenarioLoading: false, selected: focus });
    this.repaint();
    this.dirty = true;
    return true;
  }

  /** Выбор сценария в главном меню (запоминается) */
  async pickScenario(id: string) {
    if (await this.setScenario(id)) { try { localStorage.setItem('wow.scenario', id); } catch { /* нет хранилища */ } }
  }

  /** Короткие имена для подписей на карте */
  shortName(id: string) { return this.shortNames().get(id) ?? id; }
  private shortNames() {
    const m = new Map<string, string>();
    const strip = ['Римская республика:Рим', 'Египет Птолемеев:Египет', 'Держава Селевкидов:Селевкиды', 'Империя Маурьев:Маурьи'];
    const map = new Map(strip.map((s) => s.split(':') as [string, string]));
    const short = new Map(this.data.scenario.countries.filter((c) => c.short).map((c) => [c.id, c.short!]));
    for (const [id, n] of this.countryNames) m.set(id, short.get(id) ?? map.get(n) ?? n);
    return m;
  }

  send(m: ToSim) { this.link?.send(m); }

  // ---------- режимы ----------
  startSingle() {
    this.link = new WorkerLink((m) => this.onSim(m));
    this.send({ type: 'init', map: this.data.map, scenario: this.data.scenario });
    this.store.set({ mode: 'single', phase: 'pick' });
  }

  /** @param room код комнаты онлайн-сервера (в LAN не нужен) */
  startLan(name: string, room?: string) {
    try { localStorage.setItem('wow.name', name); if (room) sessionStorage.setItem('wow.room', room); } catch { /* хранилище недоступно */ }
    if (room) { try { history.replaceState(history.state, '', `?room=${room}`); } catch { /* не страшно */ } }
    this.store.set({ mode: 'lan', phase: 'lobby', net: 'connecting', netError: undefined });
    this.link = new NetLink(name, (m) => this.onServer(m), (st) => {
      this.store.set({ net: st });
      if (st === 'offline' && this.store.get().phase === 'play') this.toast(ONLINE ? 'Связь с сервером потеряна — переподключаемся…' : 'Связь с хостом потеряна — переподключаемся…', 'bad');
    }, room);
  }

  /** Онлайн: создать комнату на сервере и войти в неё хостом */
  async createRoom(name: string) {
    this.store.set({ netError: undefined });
    try {
      const r = await fetch(ROOM_API, { method: 'POST' });
      const j = await r.json() as { code?: string; error?: string };
      if (!j.code) { this.store.set({ netError: j.error ?? 'Не удалось создать комнату' }); return; }
      this.startLan(name, j.code);
    } catch {
      this.store.set({ netError: 'Сервер не отвечает — проверьте интернет' });
    }
  }

  /** Онлайн: выйти из лобби в меню */
  leaveRoom() {
    try { sessionStorage.removeItem('wow.room'); history.replaceState(history.state, '', location.pathname); } catch { /* не страшно */ }
    location.reload();
  }

  get isHost(): boolean {
    const s = this.store.get();
    if (s.mode === 'single') return true;
    return !!s.lobby?.players.find((p) => p.id === s.lobby!.you)?.host;
  }

  /** Страной управляет человек (в LAN — любой игрок лобби, в одиночной — только мы) */
  isPlayerCountry(cid: string): boolean {
    const s = this.store.get();
    if (s.mode === 'single') return s.player === cid;
    return !!s.lobby?.players.some((p) => p.country === cid);
  }

  /** LAN: выбрать страну в лобби */
  lanPick(country: string | null) { (this.link as NetLink | null)?.raw({ type: 'pick', country }); }
  lanStart() { (this.link as NetLink | null)?.raw({ type: 'start' }); }
  lanReset() { (this.link as NetLink | null)?.raw({ type: 'reset' }); }
  /** LAN, хост в лобби: туман войны вкл/выкл */
  lanFog(on: boolean) { (this.link as NetLink | null)?.raw({ type: 'fog', on }); }
  /** LAN, хост в лобби: сценарий партии (выбор стран сбрасывается) */
  lanScenario(id: string) { (this.link as NetLink | null)?.raw({ type: 'scenario', id }); }
  /** Одиночная игра: туман войны (выбирается перед началом) */
  fogSingle = true;
  /** Одиночная игра: сложность и песочница (sim/difficulty.ts) */
  rulesSingle: { difficulty: Difficulty; sandbox: boolean } = { difficulty: 'normal', sandbox: false };
  /** LAN/онлайн: сложность и песочница (выбирает хост в лобби) */
  lanRules(difficulty: Difficulty, sandbox: boolean) { (this.link as NetLink | null)?.raw({ type: 'rules', difficulty, sandbox }); }

  /** LAN: сообщения хоста, пришедшие, пока грузится сценарий, — обработаем после загрузки по порядку */
  private serverQueue: ServerMsg[] | null = null;
  private onServer(m: ServerMsg) {
    if (this.serverQueue) { this.serverQueue.push(m); return; }
    if (m.type === 'lobby' && m.scenario && m.scenario !== this.data.scenario.id) {
      // хост выбрал другой сценарий (или загрузил его сохранение)
      this.serverQueue = [m];
      void this.setScenario(m.scenario).then(() => {
        const q = this.serverQueue ?? [];
        this.serverQueue = null;
        for (const x of q) this.handleServer(x);
      });
      return;
    }
    this.handleServer(m);
  }

  private handleServer(m: ServerMsg) {
    const s = this.store.get();
    switch (m.type) {
      case 'welcome':
        try { sessionStorage.removeItem('wow.reloaded'); } catch { /* нет хранилища */ }
        this.store.set({ lobby: { players: [], started: false, addresses: [], you: m.you, fog: true }, netError: undefined });
        break;
      case 'outdated': {
        // у хоста новая версия игры: перезагружаемся с сервера (без кэша) и снова входим в лобби.
        // Один раз на версию — если не помогло, остаётся сообщение «обновите страницу».
        let tried = false;
        try { tried = sessionStorage.getItem('wow.reloaded') === '1'; sessionStorage.setItem('wow.reloaded', '1'); sessionStorage.setItem('wow.autolan', '1'); } catch { /* нет хранилища */ }
        if (!tried) { location.reload(); return; }
        break;
      }
      case 'error':
        this.store.set({ netError: m.text });
        this.toast(m.text, 'bad');
        break;
      case 'lobby': {
        const lobby: LobbyState = { players: m.players, started: m.started, addresses: m.addresses, you: s.lobby?.you ?? 0, fog: m.fog, room: m.room, difficulty: m.difficulty ?? 'normal', sandbox: !!m.sandbox };
        // хост начал новую партию — перезагружаемся в чистое состояние и сразу входим в лобби
        if (!m.started && s.phase === 'play') {
          try { sessionStorage.setItem('wow.autolan', '1'); } catch { /* нет хранилища */ }
          location.reload();
          return;
        }
        this.store.set({ lobby, lobbySave: m.save });
        const me = m.players.find((p) => p.id === lobby.you);
        if (m.started && me?.country && s.phase !== 'play') this.choosePlayer(me.country);
        break;
      }
      case 'sim':
        this.onSim(m.msg);
        break;
      case 'saveData':
        this.onSaved(m.save);
        break;
    }
  }

  private onSim(m: FromSim) {
    switch (m.type) {
      case 'snapshot': {
        const s = this.store.get();
        const patch: Partial<UIState> = { snapshot: m.snapshot };
        if (s.selectedArmy && !m.snapshot.armies.some((a) => a.id === s.selectedArmy)) patch.selectedArmy = 0;
        if (s.selectedFleet && !m.snapshot.fleets.some((f) => f.id === s.selectedFleet)) patch.selectedFleet = 0;
        // из группы выбывают погибшие и слитые армии
        if (s.multi.length) { const alive = s.multi.filter((id) => m.snapshot.armies.some((a) => a.id === id)); if (alive.length !== s.multi.length) patch.multi = alive; }
        // корпус 0 — «будущий корпус из выделенных армий» (стрелка для армий без корпуса), его в снимке ещё нет
        if (s.orderMode && s.orderMode.corps !== 0 && !m.snapshot.corps.some((k) => k.id === s.orderMode!.corps)) patch.orderMode = null;
        if (this.pendingCorps) {
          const pc = this.pendingCorps;
          const k = m.snapshot.corps.find((x) => x.owner === s.player && pc.armies.some((id) => x.armies.includes(id)));
          if (k) { this.pendingCorps = null; setTimeout(() => pc.run(k.id), 0); } else if (performance.now() > pc.until) this.pendingCorps = null;
        }
        // выборы прошли (игрок выбрал или истёк срок) — уведомление больше не нужно; окно само не открывается (2026-12-08: «как скример»)
        if (s.player && !m.snapshot.elections.some((e) => e.country === s.player) && s.notices.some((x) => x.key === 'election')) patch.notices = s.notices.filter((x) => x.key !== 'election');
        if (s.pending) {
          const pa = m.snapshot.armies.find((a) => a.id === s.pending!.army);
          // прогноз нужен, пока армия идёт к цели
          if (!pa || pa.inBattle || pa.province === s.pending.target || !pa.path.length) patch.pending = null;
        }
        // туман войны: чужая армия пропала из вида — бледный «последний известный» след на несколько секунд
        if (m.snapshot.fog && s.snapshot) {
          const now = performance.now(), ids = new Set(m.snapshot.armies.map((a) => a.id));
          for (const a of s.snapshot.armies) if (a.owner !== s.player && !ids.has(a.id) && !this.ghosts.has(a.id)) this.ghosts.set(a.id, { army: { ...a, path: [] }, until: now + 5000 });
          for (const [id, g] of this.ghosts) if (g.until < now || ids.has(id)) this.ghosts.delete(id);
        }
        this.snapAt = performance.now();
        this.snapSound(m.snapshot, s.player);
        this.store.set(patch);
        // режим «Дипломатия»: перекрасить, если изменились договоры, войны или коалиция против нас
        if (s.mapMode === 'diplomacy') {
          const sn = m.snapshot;
          const sig = JSON.stringify([sn.treaties.map((t) => t.kind + t.a + t.b), sn.wars.map((w) => w.a + w.b), s.player ? sn.coalitions[s.player] : null]);
          if (sig !== this.diploSig) { this.diploSig = sig; this.repaint(); }
        }
        {
          const cf = m.snapshot.conference;
          const sig = cf ? JSON.stringify(cf.taken) : '';
          if (sig !== this.confSig) { this.confSig = sig; this.repaint(); }
        }
        this.dirty = true;
        break;
      }
      case 'map':
        for (const [pid, cid] of Object.entries(m.owners)) {
          if (cid) this.owners.set(Number(pid), cid); else this.owners.delete(Number(pid));
        }
        this.controllers = new Map(Object.entries(m.controllers).map(([p, c]) => [Number(p), c]));
        this.repaint();
        this.labels.rebuild(this.owners, this.shortNames());
        this.dirty = true;
        break;
      case 'events': {
        // несколько одинаковых найма за раз — одно сообщение
        const groups = new Map<string, { e: GameEvent; n: number }>();
        const rest: GameEvent[] = [];
        for (const e of m.events) {
          if (e.kind === 'trainingStarted' || e.kind === 'recruited') {
            const k = `${e.kind}|${e.owner}|${e.province}|${e.unit}`;
            const g = groups.get(k); if (g) g.n++; else groups.set(k, { e, n: 1 });
          } else rest.push(e);
        }
        for (const { e, n } of groups.values()) this.onEvent(e, n);
        for (const e of rest) this.onEvent(e);
        break;
      }
      case 'saved': this.onSaved(m.save); break;
      case 'diploPreview': this.store.set({ diploPreview: { target: m.target, previews: m.previews } }); break;
      case 'dealPreview': this.store.set({ dealPreview: m.preview }); break;
      case 'forecast': {
        const p = this.store.get().pending;
        if (p && m.forecast && p.target === m.forecast.target) this.store.set({ pending: { ...p, forecast: m.forecast } });
        const aim = this.store.get().aim;
        if (aim && m.forecast && aim.requestId === m.requestId) this.store.set({ aim: { ...aim, forecast: m.forecast } });
        break;
      }
    }
  }

  /** id боёв с нашим участием, которые уже прозвучали */
  private heardBattles = new Set<number>();
  /** Звук по снимку: начало нашего боя (по эпохе) и фоновая музыка (эпоха, война/мир) */
  private snapSound(sn: Snapshot, me: string | null) {
    if (!me) return;
    const era = sn.countries[me]?.era ?? 1;
    const ours = sn.battles.filter((b) => b.attackerCountry === me || b.defenderCountry === me);
    if (ours.some((b) => !this.heardBattles.has(b.id))) sound.play(battleSfx(era));
    this.heardBattles = new Set(ours.map((b) => b.id));
    sound.music.update(era, sn.wars.some((w) => w.a === me || w.b === me));
  }

  /** Где на карте событие (плейтест 5: клик по уведомлению показывает место) — пока идёт onEvent */
  private evLoc: number | undefined;
  /** Провинция события, иначе столица другой стороны (не нашей) */
  private eventLocation(e: GameEvent): number | undefined {
    const r = e as unknown as Record<string, unknown>;
    if (typeof r.province === 'number' && r.province > 0) return r.province;
    const me = this.store.get().player, caps = this.store.get().snapshot?.capitals ?? {};
    for (const k of ['loser', 'from', 'enemy', 'a', 'b', 'ally', 'country', 'by', 'with', 'against', 'to', 'owner']) {
      const c = r[k];
      if (typeof c === 'string' && c !== me && caps[c]) return caps[c];
    }
    return undefined;
  }

  private onEvent(e: GameEvent, count = 1) {
    this.evLoc = this.eventLocation(e);
    try { this.handleEvent(e, count); } finally { this.evLoc = undefined; }
    const sfx = eventSfx(e, this.store.get().player);
    if (sfx) sound.play(sfx);
  }

  private handleEvent(e: GameEvent, count = 1) {
    const xn = count > 1 ? ` ×${count}` : '';
    const me = this.store.get().player;
    const n = (c: string | null) => (c ? this.countryNames.get(c) ?? c : 'ничейных земель');
    const pn = (id: number) => this.province(id)?.name ?? '?';
    switch (e.kind) {
      case 'battle': {
        // преследование и разгром — отдельной фразой
        const tail = e.rout ? ' Разгром — армия уничтожена!' : e.pursuit ? ` (из них при преследовании ${fmt(e.pursuit)})` : '';
        if (e.winner === me) this.toast(`Победа у ${pn(e.province)}: враг потерял ${fmt(e.loserLoss)}, мы — ${fmt(e.winnerLoss)}.${tail}`, 'good');
        else if (e.loser === me) this.toast(`Поражение у ${pn(e.province)}: мы потеряли ${fmt(e.loserLoss)}, враг — ${fmt(e.winnerLoss)}.${tail}`, 'bad');
        break;
      }
      case 'airDrop': {
        const from = this.province(e.from), to = this.province(e.to);
        if (from && to && (e.owner === me || !this.store.get().snapshot?.fog || this.controller(e.to) === me)) this.effects.drop([from.x, from.y], [to.x, to.y], this.countryColors.get(e.owner) ?? '#888');
        if (e.owner === me) this.toast(`Десант выброшен: ${pn(e.to)} (${fmt(e.men)} чел., потери при выброске ${fmt(e.lost)}${e.contested ? ' — небо за врагом' : ''})`, 'good');
        else if (this.owners.get(e.to) === me || this.controller(e.to) === me) this.toast(`Вражеский десант (${n(e.owner)}) высадился: ${pn(e.to)}!`, 'bad');
        break;
      }
      case 'nuke': {
        const at = this.province(e.province), from = this.province(e.from);
        if (at) this.effects.nuke(from && from.id !== at.id ? [from.x, from.y] : null, [at.x, at.y], 60);
        const who = e.by === me ? 'Мы нанесли' : `${n(e.by)} наносит`;
        this.toast(`☢ ${who} ядерный удар: ${pn(e.province)}. Погибло ${fmt(e.killed)}.`, e.by === me ? 'info' : 'bad');
        if (at && (e.victim === me || this.owners.get(e.province) === me)) this.focus(e.province);
        break;
      }
      case 'nukeReady':
        if (e.country === me) this.toast(`☢ Боеголовка готова — в запасе ${e.stock}`, 'info');
        break;
      case 'occupied':
        if (e.liberator) {
          const r = e.region ? ` и округу (${e.region})` : '';
          if (e.from === me) this.toast(`${n(e.liberator)} освобождает ${pn(e.province)}${r} — земля снова наша`, 'good');
          else if (e.liberator === me) this.toast(`Освободили ${pn(e.province)}${r} — земля возвращена хозяину: ${n(e.from ?? '')}`, 'good');
        } else if (e.by === me && e.from === me) this.toast(`Освободили ${pn(e.province)}${e.region ? ` и округу (${e.region})` : ''}`, 'good');
        else if (e.by === me) this.toast(`Заняли ${pn(e.province)}${e.region ? ` и округу (${e.region})` : ''}`, 'good');
        else if (e.from === me) this.toast(`Потеряна ${pn(e.province)}${e.region ? ` с округой (${e.region})` : ''} — её занял враг: ${n(e.by)}`, 'bad');
        break;
      case 'colonized':
        if (e.by === me) this.toast(e.colony ? `Основана колония: ${pn(e.province)}` : `Земли ${pn(e.province)} теперь наши`, 'good');
        break;
      case 'conference':
        if (e.loser === me) this.notice({ tone: 'bad', flag: e.loser, title: 'Мы капитулировали — мирная конференция', text: `Победители (${e.parts.map((x) => n(x)).join(', ')}) делят наши земли.` });
        else if (e.parts.includes(me ?? '')) this.notice({ tone: 'good', flag: e.loser, title: `Мирная конференция: ${n(e.loser)}`, text: 'Победители по очереди делят земли — панель справа.' });
        break;
      case 'conferenceEnd':
        if (e.loser === me) this.toast(`Конференция окончена: мы потеряли провинций — ${e.taken}`, 'bad');
        else this.toast(`Мирная конференция окончена (проигравший — ${n(e.loser)}): поделено провинций — ${e.taken}`, 'info');
        break;
      case 'dealOffer':
        if (e.to === me) this.notice({ tone: 'info', flag: e.from, title: `${n(e.from)} предлагает сделку`, open: { kind: 'diplo', target: e.from }, openText: 'Посмотреть' });
        break;
      case 'dealDone':
        if (e.from === me) this.toast(`${n(e.to)}: ${e.accepted ? 'сделка заключена' : 'от сделки отказались'}`, e.accepted ? 'good' : 'bad');
        else if (e.to === me && e.accepted) this.toast(`Сделка заключена: ${n(e.from)}`, 'good');
        if (e.from === me || e.to === me) this.refreshDiplo();
        break;
      case 'colonyIntegrated':
        if (e.country === me) this.toast(`Колония ${pn(e.province)} стала нашей землёй: полный доход и людские ресурсы`, 'good');
        break;
      case 'war':
        if (e.a === me) this.toast(`Мы объявили войну: ${n(e.b)}`, 'info');
        else if (e.b === me) {
          // почему напали: коалиция из-за нашей угрозы
          const coal = (this.store.get().snapshot?.coalitions[me] ?? []).includes(e.a);
          this.notice({ tone: 'bad', flag: e.a, title: `${n(e.a)} объявляет нам войну!`,
            text: coal ? 'Это коалиция против нас — её собирают из-за высокой угрозы (наши захваты). Участники коалиции вступят вместе с ней.' : undefined,
            open: { kind: 'peace', target: e.a }, openText: 'Переговоры' });
        }
        else this.toast(`${n(e.a)} объявляет войну: ${n(e.b)}`, 'info');
        break;
      case 'peace':
        if (e.a === me || e.b === me) this.closeNoticeKey(`peace:${e.a === me ? e.b : e.a}`); // мир заключён иначе — предложение уже не нужно
        if (e.a === me || e.b === me) this.toast(`Мир заключён: ${n(e.a === me ? e.b : e.a)}${e.provinces ? ` · получено провинций — ${e.provinces}` : ''}`, 'good');
        break;
      case 'peaceOffer':
        // не окно поверх всего, а уведомление: принять сразу или открыть условия; без ответа за год — отказ (2026-12-08)
        if (e.to === me) this.notice({ key: `peace:${e.from}`, tone: 'good', flag: e.from, title: `${n(e.from)} предлагает мир`,
          text: (e.takeOccupied && e.provinces > 0 ? `Условие: отдать занятые ими провинции (${e.provinces}).` : 'Белый мир: все остаются при своём.') + ' Ответ — в течение года, иначе отказ.',
          action: () => this.answerPeace(e.from, true), actionText: 'Принять', open: { kind: 'peaceOffer', from: e.from, takeOccupied: e.takeOccupied, provinces: e.provinces }, openText: 'Условия' });
        else if (e.from === me) this.toast(`Предложение мира отправлено: ${n(e.to)}`, 'info');
        break;
      case 'peaceRejected':
        if (e.from === me) this.toast(`${n(e.to)} отвергает мир`, 'bad');
        else if (e.to === me && this.closeNoticeKey(`peace:${e.from}`)) this.toast(`${n(e.from)}: предложение мира снято — не было ответа`, 'info');
        break;
      case 'eliminated':
        this.closeNoticeKey(`peace:${e.country}`);
        this.toast(`${n(e.country)} перестаёт существовать — земли достаются: ${n(e.by)}`, e.by === me ? 'good' : 'info');
        break;
      case 'armyDestroyed':
        if (e.owner === me) this.toast(`Наша армия уничтожена у ${pn(e.province)}`, 'bad');
        break;
      case 'recruited':
        if (e.owner === me) this.toast(`Отряд обучен: ${UNIT_CLASS_RU[e.unit]}${xn} (${pn(e.province)})`, 'good');
        break;
      case 'trainingStarted':
        if (e.owner === me) this.toast(`Начато обучение: ${UNIT_CLASS_RU[e.unit]}${xn} (${pn(e.province)}), ≈ ${this.ticksToText(e.ticks)}`, 'info');
        break;
      case 'trainingLost':
        if (e.owner === me) this.toast(`Обучение сорвано — ${pn(e.province)} занята врагом`, 'bad');
        break;
      case 'diplo': {
        const what: Record<string, string> = { pact: 'пакт о ненападении', trade: 'торговое соглашение', alliance: 'союз', vassalize: 'вассалитет', gift: 'подарок' };
        if (e.from === me && e.action === 'gift') this.toast(`Подарок отправлен: ${n(e.to)}`, 'good');
        else if (e.from === me) this.toast(`${n(e.to)}: ${e.accepted ? 'согласны' : 'отказ'} — ${what[e.action] ?? e.action}`, e.accepted ? 'good' : 'bad');
        else if (e.to === me && e.accepted) this.toast(`Заключено: ${what[e.action] ?? e.action} — ${n(e.from)}`, 'good');
        if (e.from === me || e.to === me) this.refreshDiplo();
        break;
      }
      case 'proposal':
        if (e.to === me) {
          const what: Record<string, string> = { pact: 'пакт о ненападении', trade: 'торговлю', alliance: 'союз', vassalize: 'стать их вассалом' };
          // окно не открываем само — раньше игрок случайно нажимал не ту кнопку
          this.notice({ tone: 'info', flag: e.from, title: `${n(e.from)} предлагает ${what[e.proposal]}`, open: { kind: 'diplo', target: e.from }, openText: 'Ответить' });
        }
        break;
      case 'allyJoined':
        // всегда пишем, кто, за кого и против кого
        if (e.ally === me) this.notice({ tone: 'bad', flag: e.enemy, title: `Мы вступили в войну: противник — ${n(e.enemy)}`, text: `По союзному договору (союзник — ${n(e.side)}).`, open: { kind: 'peace', target: e.enemy }, openText: 'Переговоры' });
        else if (e.side === me) this.toast(`${n(e.ally)} вступает в войну на нашей стороне (противник — ${n(e.enemy)})`, 'good');
        else if (e.enemy === me) this.notice({ tone: 'bad', flag: e.ally, title: `${n(e.ally)} вступает в войну против нас`, text: `На стороне ${n(e.side)}.`, open: { kind: 'peace', target: e.ally }, openText: 'Переговоры' });
        break;
      case 'revolt':
        if (e.country === me) this.notice({ tone: 'bad', title: `Бунт: ${pn(e.province)}`, text: `Мятежники (${fmtN(e.men)} чел.) поднялись в неассимилированной провинции. Разбейте их, иначе через год провинция отпадёт.` });
        break;
      case 'breakaway':
        if (e.country === me) this.notice({ tone: 'bad', title: `${pn(e.province)} отпала`, text: e.to ? `Мятежники вернули её прежнему хозяину: ${n(e.to)}.` : 'Мятежники удержали её — земля стала ничейной.' });
        else if (e.to === me) this.toast(`${pn(e.province)}: восстание — провинция вернулась к нам (была у: ${n(e.country)})`, 'good');
        break;
      case 'assimilated':
        if (e.country === me) this.toast(`${pn(e.province)} ассимилирована: полный доход и найм`, 'good');
        break;
      case 'allyAtWar': {
        // союзник воюет без нас — предлагаем вступиться (плейтест 4)
        if (e.to !== me) break;
        const { ally, enemy } = e;
        this.notice({ tone: 'info', flag: ally, title: `Союзник воюет: ${n(ally)} — ${n(enemy)}`, text: 'Мы пока не в этой войне. Вступиться за союзника?',
          action: () => this.cmd((c) => ({ type: 'joinWar', country: c, ally, enemy })), actionText: 'Вступить' });
        break;
      }
      case 'coalition':
        if (e.against === me) this.toast(`Против нас собирается коалиция: ${e.members.map((x) => n(x)).join(', ')}`, 'bad');
        else if (e.members.includes(me ?? '')) this.toast(`Мы в коалиции — её цель: ${n(e.against)}`, 'info');
        break;
      case 'treatyBroken':
        if (e.with === me) this.toast(`${n(e.by)} нарушает пакт о ненападении!`, 'bad');
        else if (e.by === me) this.toast(`Мы нарушили пакт (${n(e.with)}) — все стали хуже к нам относиться`, 'bad');
        break;
      case 'techDone':
        if (e.country === me) this.toast(`Изучено: ${TECH_BY_ID.get(e.tech)?.name}`, 'good');
        break;
      case 'eraUp':
        if (e.country === me) this.toast(`Новая эпоха — ${ERA_NAMES[e.era]}! Открыты новые технологии`, 'good');
        else this.toast(`${n(e.country)}: эпоха «${ERA_NAMES[e.era]}»`, 'info');
        break;
      case 'built':
        if (e.country === me) this.toast(`Построено: ${BUILDING_BY_ID.get(e.building)?.name} (${pn(e.province)})`, 'good');
        break;
      case 'upgraded':
        if (e.country === me) this.toast('Армия перевооружена', 'good');
        break;
      case 'cannotRecruit':
        if (e.owner === me) this.toast(`Нельзя: ${e.reason}`, 'bad');
        break;
      case 'shipsBuilt':
        if (e.owner === me) this.toast(`Корабли спущены на воду (${pn(e.province)})`, 'good');
        break;
      case 'airBuilt':
        if (e.owner === me) this.toast(`Эскадрилья готова (${pn(e.province)})`, 'good');
        break;
      case 'airLost':
        if (e.owner === me) this.toast(`Потеряна эскадрилья: ${e.name}`, 'bad');
        break;
      case 'bombed':
        if (e.owner === me) this.toast(`${n(e.by)} бомбит ${pn(e.province)}: доход города падает`, 'bad');
        break;
      case 'navalBattle':
        if (e.winner === me) this.toast(`Победа на море над ${n(e.loser)}: потоплено ${e.sunk.toLocaleString('ru-RU')} эск.`, 'good');
        else if (e.loser === me) this.toast(`Поражение на море (противник — ${n(e.winner)}): потеряно ${e.sunk.toLocaleString('ru-RU')} эск.`, 'bad');
        break;
      case 'fleetDestroyed':
        if (e.owner === me) this.toast(`Наш флот потоплен${e.men ? `, погибло ${fmtN(e.men)} солдат на борту` : ''}`, 'bad');
        break;
      case 'landed':
        if (e.owner === me) this.toast(`Высадка: ${fmtN(e.men)} чел. в ${pn(e.province)}`, 'good');
        break;
      case 'rulerDied':
        if (e.country === me) this.toast(`${e.cause === 'battle' ? 'Пал в бою' : 'Скончался'} наш правитель ${e.name} (${e.age} ${yearsWord(e.age)})`, 'bad');
        break;
      case 'newRuler':
        if (e.country === me) this.toast(`${e.great ? '★ Великий правитель! ' : ''}Новый правитель: ${e.name}`, e.great ? 'good' : 'info');
        else if (e.great) this.toast(`${n(e.country)}: к власти пришёл ${e.name}`, 'info');
        break;
      case 'election':
        if (e.country === me) this.notice({ key: 'election', tone: 'info', title: 'Выборы правителя', text: 'Выберите правителя на 8 лет из трёх кандидатов. Не выберете за год — победит первый.', open: { kind: 'ruler' }, openText: 'Выбрать' });
        break;
      case 'bolstered':
        if (e.country === me) this.toast(`Власть укреплена: легитимность +15 (−${fmtN(e.gold)} золота)`, 'good');
        break;
      case 'govChanged':
        if (e.country === me) this.toast(`Форма правления: ${GOV[e.gov].name}`, 'good');
        break;
      case 'unrest':
        if (e.country === me) this.toast(`Смута! ${pn(e.province)} отпала от страны — поднимите легитимность`, 'bad');
        break;
      case 'notEnough':
        if (e.owner === me) this.toast(`Не хватает ${e.what}`, 'bad');
        break;
      case 'cityGrew':
        if (e.country === me) this.toast(`${pn(e.province)} вырос: теперь ${CITY_LEVELS[e.level].name.toLowerCase()}`, 'good');
        break;
      case 'cityDeclined':
        if (e.country === me) this.toast(`${pn(e.province)} приходит в упадок: теперь ${CITY_LEVELS[e.level].name.toLowerCase()}`, 'bad');
        break;
      case 'corpsDone':
        if (e.country === me) this.toast(`${e.name}: ${e.text}`, 'info');
        break;
      case 'cityFounded':
        if (e.country === me) this.toast(`Основан новый город: ${pn(e.province)}`, 'good');
        break;
      case 'citySacked':
        if (e.by === me) this.toast(`${pn(e.province)} разграблен: +${fmtN(e.gold)} золота. Город потерял уровень, ${n(e.from)} нам этого не простит`, 'good');
        else if (e.from === me) this.toast(`${n(e.by)} разграбили наш город ${pn(e.province)}!`, 'bad');
        break;
    }
  }

  /**
   * Можно ли нашей армии войти в провинцию (как Simulation.canEnter): ничейная, своя, союзника/вассала/сюзерена,
   * по праву прохода или вражеская. Плейтест 4: по земле союзника раньше предлагалось объявить войну.
   */
  mayEnter(me: string, pid: number): boolean {
    const ctrl = this.controller(pid), own = this.owners.get(pid) ?? null;
    if (!ctrl || ctrl === me || own === me) return true;
    if (this.isFriendly(me, ctrl) || this.isFriendly(me, own)) return true;
    const snap = this.store.get().snapshot;
    if (own && snap?.treaties.some((t) => t.kind === 'access' && ((t.a === me && t.b === own) || (t.a === own && t.b === me)))) return true;
    if (ctrl === REBELS && own) return this.atWar(me, own); // как Simulation.canEnter: чужой мятеж подавляет хозяин
    return this.atWar(me, ctrl) || this.atWar(me, own);
  }

  /** С кем нужна война, чтобы войти в провинцию: с хозяином, если её держат мятежники, иначе — с тем, кто её держит */
  private warTargetFor(pid: number): string {
    const ctrl = this.controller(pid)!;
    return ctrl === REBELS ? this.owners.get(pid) ?? ctrl : ctrl;
  }

  /** Провинция под нашим контролем или у союзника/вассала/сюзерена — по ней можно вести фронт */
  ourSide(pid: number): boolean {
    const me = this.store.get().player, c = this.controller(pid);
    return !!me && !!c && (c === me || this.isFriendly(me, c));
  }

  /** Сюзерен страны (null — независима) */
  overlordOf(c: string): string | null {
    return this.store.get().snapshot?.treaties.find((t) => t.kind === 'vassal' && t.b === c)?.a ?? null;
  }
  /** Вассалы страны */
  vassalsOf(c: string): string[] {
    return this.store.get().snapshot?.treaties.filter((t) => t.kind === 'vassal' && t.a === c).map((t) => t.b) ?? [];
  }

  /** Почему нельзя объявить войну (null — можно); те же правила, что diplomacy.warBlock в симуляции */
  warBlock(me: string, target: string): string | null {
    const snap = this.store.get().snapshot;
    if (!snap) return null;
    if (target === me) return 'это мы';
    if (this.atWar(me, target)) return 'война уже идёт';
    if (!snap.countries[target]?.alive) return 'этой страны больше нет';
    if (snap.treaties.some((t) => t.kind === 'alliance' && ((t.a === me && t.b === target) || (t.a === target && t.b === me)))) return 'это наш союзник — сначала разорвите союз в «Дипломатии»';
    if (this.overlordOf(me)) return 'мы вассал — войны объявляет сюзерен';
    if (this.overlordOf(target) === me || this.overlordOf(me) === target) return 'нельзя воевать со своим вассалом/сюзереном';
    const t = snap.truces.find((x) => (x.a === me && x.b === target) || (x.a === target && x.b === me));
    if (t && t.until > snap.tick) return `перемирие после прошлой войны — ещё ≈ ${this.ticksToText(t.until - snap.tick)}`;
    return null;
  }

  isFriendly(a: string, b: string | null): boolean {
    const snap = this.store.get().snapshot;
    if (!b || !snap) return false;
    return snap.treaties.some((t) => (t.kind === 'alliance' || t.kind === 'vassal') && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
  }

  /** Важное уведомление (не исчезает само; старые вытесняются, если их больше 5) */
  notice(n: Omit<Notice, 'id'>) {
    let rest = n.key ? this.store.get().notices.filter((x) => x.key !== n.key) : this.store.get().notices;
    // не больше 5: вытесняются старые обычные; ждущие решения (выборы, предложение мира — с ключом) остаются
    while (rest.length > 4) { const i = rest.findIndex((x) => !x.key); rest = rest.filter((_, j) => j !== (i < 0 ? 0 : i)); }
    this.store.set({ notices: [...rest, { province: this.evLoc, ...n, id: this.toastId++ }] });
  }
  closeNotice(id: number) { this.store.set({ notices: this.store.get().notices.filter((x) => x.id !== id) }); }
  /** Снять уведомление по ключу; true — оно было */
  closeNoticeKey(key: string): boolean {
    const l = this.store.get().notices;
    if (!l.some((x) => x.key === key)) return false;
    this.store.set({ notices: l.filter((x) => x.key !== key) });
    return true;
  }

  /** Показать место события на карте (клик по уведомлению или тосту) */
  showOnMap(pid: number) { this.focus(pid); this.select(pid); }

  toast(text: string, tone: Toast['tone'] = 'info') {
    // разгрузка (2026-12-12): на экране не больше трёх; одинаковые склеиваются со счётчиком «×N»
    const list = this.store.get().toasts;
    const same = list.find((x) => x.text === text);
    const t: Toast = { id: this.toastId++, text, tone, province: this.evLoc, n: (same?.n ?? 1) + (same ? 1 : 0) };
    this.store.set({ toasts: [...list.filter((x) => x !== same).slice(-2), t] });
    setTimeout(() => this.store.set({ toasts: this.store.get().toasts.filter((x) => x.id !== t.id) }), 6000);
  }

  /** К какому городу тянется сельская провинция (по ближайшему городу той же страны) */
  regionCity(pid: number): number {
    const own = this.owners.get(pid);
    const snap = this.store.get().snapshot;
    if (!own || !snap) return 0;
    const cities = new Set(snap.cities);
    const seen = new Set([pid]); let frontier = [pid];
    while (frontier.length) {
      const next: number[] = [];
      for (const p of frontier) {
        if (cities.has(p) && this.owners.get(p) === own) return p;
        const pr = this.province(p)!;
        for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) if (!seen.has(n) && this.owners.get(n) === own) { seen.add(n); next.push(n); }
      }
      frontier = next;
    }
    return 0;
  }

  /** Уровень города (0 — не город) */
  cityLevel(pid: number): number {
    const snap = this.store.get().snapshot;
    if (!snap || !snap.cities.includes(pid)) return 0;
    return snap.cityLevels[pid] ?? 1;
  }

  /** Доход провинции в год — та же формула, что в симуляции (без построек и технологий) */
  provinceIncome(pid: number, isCity: boolean, isCapital: boolean, era = 1) {
    const p = this.province(pid);
    if (!p || p.sea) return { gold: 0, production: 0 };
    const lvl = isCity ? Math.max(1, this.cityLevel(pid)) : 0;
    const snap = this.store.get().snapshot;
    const colony = snap?.colonies.includes(pid) ? COLONY_INCOME : 1;
    const assim = snap?.assim[pid] !== undefined ? assimIncome(snap.assim[pid]).income : 1; // неассимилированная земля (sim/unrest.ts)
    const mul = (ECONOMY.eraYield[era] ?? 1) * ECONOMY.terrainMul[p.terrain] * (lvl ? CITY_LEVELS[lvl].income : ECONOMY.ruralMul) * (isCapital ? ECONOMY.capitalBonus : 1) * colony * assim;
    const pop = p.pop ?? 0;
    return { gold: pop * ECONOMY.goldPerPop * mul, production: pop * ECONOMY.productionPerPop * mul };
  }

  get mapWidth(): number { return this.data.map.width; }
  province(id: number): ProvinceDef | undefined { return id > 0 ? this.data.map.provinces[id - 1] : undefined; }
  controller(pid: number): string | null { return this.controllers.get(pid) ?? this.owners.get(pid) ?? null; }
  army(id: number): Army | undefined { return this.store.get().snapshot?.armies.find((a) => a.id === id); }
  atWar(a: string | null, b: string | null): boolean {
    if (!a || !b || a === b) return false;
    if (a === REBELS || b === REBELS) return true; // мятежники воюют со всеми
    return !!this.store.get().snapshot?.wars.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
  }

  // ---------- действия интерфейса ----------
  choosePlayer(cid: string) {
    this.store.set({ player: cid, phase: 'play' });
    if (this.store.get().mode === 'single') { this.send({ type: 'setPlayers', players: [cid] }); if (!this.loadingSave) { this.send({ type: 'setFog', on: this.fogSingle }); this.send({ type: 'setRules', ...this.rulesSingle }); } }
    const cap = this.data.scenario.countries.find((c) => c.id === cid)?.capital;
    const p = cap ? this.province(cap) : undefined;
    if (p) this.camera.centerOn(p.x, p.y, Math.max(this.camera.zoom, 1.4));
    this.dirty = true;
  }
  setPaused(paused: boolean) { this.send({ type: 'setPaused', paused }); }
  togglePause() { const s = this.store.get().snapshot; if (s) this.setPaused(!s.paused); }
  setSpeed(speed: number) { this.send({ type: 'setSpeed', speed }); }
  /** Режим карты: заливка провинций, границы стран, рельеф (решение 2026-11-20) */
  setMapMode(mode: MapMode) {
    this.renderer.mode = mode === 'relief' ? 1 : 0;
    this.renderer.countryBorders = mode === 'political' || mode === 'diplomacy';
    this.store.set({ mapMode: mode });
    this.repaint();
  }

  /** Отношение страны к игроку (режим «Дипломатия») */
  relationOf(cid: string): Relation {
    const s = this.store.get(), me = s.player, snap = s.snapshot;
    if (!me || !snap) return 'other';
    if (cid === me) return 'me';
    if (this.atWar(me, cid)) return 'enemy';
    const t = (k: string) => snap.treaties.some((x) => x.kind === k && ((x.a === me && x.b === cid) || (x.a === cid && x.b === me)));
    if (snap.treaties.some((x) => x.kind === 'vassal' && x.a === me && x.b === cid)) return 'vassal';
    if (snap.treaties.some((x) => x.kind === 'vassal' && x.a === cid && x.b === me)) return 'overlord';
    if (t('alliance')) return 'ally';
    if ((snap.coalitions[me] ?? []).includes(cid)) return 'coalition';
    if (t('pact')) return 'pact';
    if (t('trade')) return 'trade';
    return 'other';
  }

  /** Перекрасить карту по текущему режиму */
  repaint() {
    const mode = this.store.get().mapMode;
    const land = this.data.map.landCount;
    const paint = mode === 'diplomacy' ? { color: (p: number) => { const o = this.owners.get(p); return o ? RELATION_COLOR[this.relationOf(o)] : null; }, landCount: land, occupation: true }
      : mode === 'terrain' ? { color: (p: number) => { const t = this.province(p)!.terrain; return t === 'sea' ? null : TERRAIN_COLOR[t]; }, landCount: land, occupation: false }
      : mode === 'resources' ? { color: (p: number) => { const r = this.province(p)!.resource; return r ? RESOURCE_COLOR[r] : NO_RESOURCE; }, landCount: land, occupation: false }
      : undefined;
    // мирная конференция: взятые провинции уже показываем цветом взявшего (плейтест 4: «не видно, что уже забрал»)
    const conf = this.store.get().snapshot?.conference;
    let owners = this.owners, controllers = this.controllers;
    if (conf && Object.keys(conf.taken).length) {
      owners = new Map(this.owners); controllers = new Map(this.controllers);
      for (const [p, w] of Object.entries(conf.taken)) { owners.set(Number(p), w); controllers.delete(Number(p)); }
    }
    this.renderer.setOwners(owners, controllers, this.countryIndex, this.countryColors, paint);
    this.dirty = true;
  }
  /** подпись конференции: перекрашивать карту, когда взяли новую провинцию */
  private confSig = '';

  /** Цена провинции на конференции для нас (как conference.provinceCost) */
  confCost(pid: number): number {
    const s = this.store.get(), snap = s.snapshot, me = s.player, c = snap?.conference;
    if (!snap || !c || !me) return 0;
    const ctl = this.controllers.get(pid);
    return (ctl === me ? CONF.costOwn : !ctl ? CONF.costFree : CONF.costOther) + (snap.cities.includes(pid) ? CONF.cityExtra : 0) + (snap.capitals[c.loser] === pid ? 10 : 0);
  }

  /** Конференция, наш ход: клик по провинции проигравшего на карте — взять её */
  private conferenceClick(pid: number): boolean {
    const s = this.store.get(), c = s.snapshot?.conference, me = s.player;
    if (!c || !me || c.parts[c.turn] !== me) return false;
    if (this.owners.get(pid) !== c.loser) return false;
    if (c.taken[pid]) { this.toast(`${this.province(pid)?.name} уже взята: ${this.shortName(c.taken[pid])}`, 'info'); return true; }
    const cost = this.confCost(pid);
    if ((c.score[me] ?? 0) < cost) { this.toast(`${this.province(pid)?.name}: нужно ${cost} оч., у нас ${c.score[me] ?? 0}`, 'bad'); return true; }
    this.conferenceAct({ kind: 'take', province: pid });
    return true;
  }

  /** Конференция на карте: цены провинций проигравшего (в наш ход) и отметки взятого */
  private drawConference(ctx: CanvasRenderingContext2D) {
    const s = this.store.get(), c = s.snapshot?.conference, me = s.player;
    if (!c || !me) return;
    const cam = this.camera;
    if (cam.zoom < 0.6) return;
    const myTurn = c.parts[c.turn] === me, pts = c.score[me] ?? 0;
    ctx.save();
    ctx.font = `bold ${Math.round(Math.min(14, 9 + cam.zoom * 1.5))}px "Roboto Condensed", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [pid, o] of this.owners) {
      const taken = c.taken[pid];
      if (o !== c.loser && !taken) continue;
      const p = this.province(pid)!;
      const [x, y] = cam.mapToScreen(p.x, p.y);
      if (x < -40 || y < -40 || x > cam.screenW + 40 || y > cam.screenH + 40) continue;
      let text: string, fg: string;
      if (taken) { text = taken === me ? '✓' : '×'; fg = taken === me ? '#7ee787' : '#9aa4ae'; }
      else if (!myTurn) continue;
      else { const k = this.confCost(pid); text = String(k); fg = k <= pts ? '#ffd34d' : '#ff7b72'; }
      const w = ctx.measureText(text).width + 8;
      ctx.fillStyle = 'rgba(10,13,18,0.82)';
      ctx.fillRect(x - w / 2, y - 8, w, 16);
      ctx.fillStyle = fg;
      ctx.fillText(text, x, y + 0.5);
    }
    ctx.restore();
  }
  /** подпись дипломатии на карте: перекрашивать, когда меняются договоры и войны */
  private diploSig = '';
  /** следы армий, ушедших в туман (sim/fog.ts) */
  private ghosts = new Map<number, { army: Army; until: number }>();

  /** Реки поверх карты (map.rivers): синие линии, толще при приближении */
  private drawRivers(ctx: CanvasRenderingContext2D) {
    const lines = this.data.map.rivers?.lines;
    const cam = this.camera;
    if (!lines || cam.zoom < 0.35) return;
    ctx.save();
    ctx.strokeStyle = this.store.get().mapMode === 'terrain' ? '#1f5f9a' : 'rgba(70,140,205,0.85)';
    ctx.lineWidth = Math.max(1, Math.min(3, 0.8 + cam.zoom * 0.6));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const l of lines) {
      const [sx0, sy0] = cam.mapToScreen(l[0], l[1]);
      // грубая проверка видимости по первой точке и длине линии
      if (sx0 < -2000 || sx0 > cam.screenW + 2000 || sy0 < -2000 || sy0 > cam.screenH + 2000) continue;
      ctx.moveTo(sx0, sy0);
      for (let i = 2; i < l.length; i += 2) ctx.lineTo(sx0 + (l[i] - l[0]) * cam.zoom, sy0 + (l[i + 1] - l[1]) * cam.zoom);
    }
    ctx.stroke();
    ctx.restore();
  }
  select(id: number) {
    this.renderer.selected = id;
    this.store.set({ selected: id, selectedArmy: 0, selectedFleet: 0, pending: null, aim: null, multi: [] });
    this.dirty = true;
  }

  // ---------- мульти-выделение и корпуса (sim/command.ts) ----------
  /** Выделить группу своих армий (одна — обычный выбор армии) */
  setMulti(ids: number[]) {
    const me = this.store.get().player;
    const own = [...new Set(ids)].filter((id) => this.army(id)?.owner === me);
    if (own.length === 1) { this.selectArmy(own[0]); return; }
    this.renderer.selected = 0;
    this.store.set({ multi: own, selectedArmy: 0, selectedFleet: 0, selected: 0, pending: null, aim: null });
    this.dirty = true;
  }
  /** Shift+клик: добавить армию в группу или убрать из неё */
  toggleMulti(id: number) {
    const s = this.store.get();
    const cur = s.multi.length ? s.multi : s.selectedArmy ? [s.selectedArmy] : [];
    this.setMulti(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }
  moveMany(armies: number[], target: number) { this.cmd((me) => ({ type: 'moveMany', country: me, armies, target })); sound.play('order'); }
  stopMany(armies: number[]) { this.cmd((me) => ({ type: 'stopMany', country: me, armies })); }
  mergeArmies(armies: number[]) { this.cmd((me) => ({ type: 'mergeArmies', country: me, armies })); this.toast('Армии идут на соединение — сольются в одну по прибытии', 'info'); }
  createCorps(armies: number[]) {
    this.cmd((me) => ({ type: 'createCorps', country: me, armies }));
    this.toast('Корпус создан — приказы и автопополнение в окне корпуса', 'good');
    setTimeout(() => this.openModal({ kind: 'army' }), 150);
  }
  corpsAdd(corps: number, armies: number[]) { this.cmd((me) => ({ type: 'corpsAdd', country: me, corps, armies })); }
  corpsRemove(armies: number[]) { this.cmd((me) => ({ type: 'corpsRemove', country: me, armies })); }
  disbandCorps(corps: number) { this.cmd((me) => ({ type: 'disbandCorps', country: me, corps })); }
  corpsOrder(corps: number, order: CorpsOrder) { this.cmd((me) => ({ type: 'corpsOrder', country: me, corps, order })); }
  corpsTemplate(corps: number, template: Record<UnitClass, number>, mobilize: boolean) { this.cmd((me) => ({ type: 'corpsTemplate', country: me, corps, template, mobilize })); }
  renameCorps(corps: number, name: string) { this.cmd((me) => ({ type: 'renameCorps', country: me, corps, name })); }
  corps(id: number) { return this.store.get().snapshot?.corps.find((k) => k.id === id); }
  corpsOfArmy(armyId: number) { return this.store.get().snapshot?.corps.find((k) => k.armies.includes(armyId)); }
  /** Ждать ПКМ по карте — цель приказа корпусу */
  startOrderMode(corps: number, kind: OrderMode['kind']) {
    this.store.set({ orderMode: { corps, kind }, modal: null, drawPath: [] });
    if (kind === 'drawFront') return; // подсказка — в баннере сверху
    if (kind === 'frontPick') return;
    if (kind === 'arrow') return; // подсказка — в баннере сверху
    const what = kind === 'attack' ? 'куда наступать' : kind === 'siege' ? 'вражеский город — корпус осадит его и всю округу' : 'центр области обороны (своя провинция)';
    this.toast(`Правой кнопкой мыши выберите на карте ${what}. Esc — отмена`, 'info');
  }
  /** Выделить все армии корпуса на карте */
  selectCorps(id: number) {
    const k = this.corps(id);
    if (!k) return;
    const ids = k.armies.filter((a) => this.army(a));
    this.store.set({ modal: null });
    if (ids.length) { this.setMulti(ids); const a = this.army(ids[0]); if (a) this.focus(a.province); }
  }
  selectFleet(id: number) {
    this.renderer.selected = 0;
    this.store.set({ selectedFleet: id, selectedArmy: 0, selected: 0, pending: null, aim: null, multi: [] });
    this.dirty = true;
  }
  fleet(id: number) { return this.store.get().snapshot?.fleets.find((f) => f.id === id); }
  cmd(build: (me: string) => ToSim) { const me = this.store.get().player; if (me) this.send(build(me)); }
  buildShips(province: number, count = 1, cls: ShipClass = 'line') { this.cmd((me) => ({ type: 'buildShips', country: me, province, count, cls })); }
  fleetStop(fleet: number) { this.cmd((me) => ({ type: 'fleetStop', country: me, fleet })); }
  // авиация (фаза 5)
  buildAir(province: number, count = 1) { this.cmd((me) => ({ type: 'buildAir', country: me, province, count })); }
  airMission(wing: number, mission: AirMission, target: number | null = null) { this.cmd((me) => ({ type: 'airMission', country: me, wing, mission, target })); }
  airRebase(wing: number, base: number) { this.cmd((me) => ({ type: 'airRebase', country: me, wing, base })); }
  disbandAir(wing: number) { this.cmd((me) => ({ type: 'disbandAir', country: me, wing })); }
  embark(army: number, fleet: number) { this.cmd((me) => ({ type: 'embark', country: me, army, fleet })); }
  unload(fleet: number) { this.cmd((me) => ({ type: 'unload', country: me, fleet })); }
  leadArmy(army: number) { this.cmd((me) => ({ type: 'leadArmy', country: me, army })); }
  heirFocus(focus: HeirFocus) { this.cmd((me) => ({ type: 'heirFocus', country: me, focus })); }
  setGov(gov: GovForm) { this.cmd((me) => ({ type: 'setGov', country: me, gov })); }
  elect(index: number) { this.cmd((me) => ({ type: 'elect', country: me, index })); this.closeNoticeKey('election'); }
  bolster() { this.cmd((me) => ({ type: 'bolster', country: me })); }
  foundCity(province: number) { this.cmd((me) => ({ type: 'foundCity', country: me, province })); }
  // ---------- освоение и колонии (sim/colonies.ts) ----------
  settle(provinces: number[]) { if (provinces.length) this.cmd((me) => ({ type: 'settle', country: me, provinces })); }
  unsettle(provinces: number[]) { if (provinces.length) this.cmd((me) => ({ type: 'unsettle', country: me, provinces })); }
  // ---------- очередь построек и губернаторы (sim/governor.ts) ----------
  queueBuild(province: number, building: string) { this.cmd((me) => ({ type: 'queueBuild', country: me, province, building })); }
  unqueueBuild(province: number, index: number) { this.cmd((me) => ({ type: 'unqueueBuild', country: me, province, index })); }
  buildAll(building: string) { this.cmd((me) => ({ type: 'buildAll', country: me, building })); }
  setFocus(focus: CityFocus | null, province?: number) { this.cmd((me) => ({ type: 'setFocus', country: me, focus, province })); }
  // ---------- сделки (sim/deals.ts) ----------
  /** Открыть окно сделки со страной (черновик сохраняется, пока выбираем провинции на карте) */
  openDeal(target: string) {
    const s = this.store.get(); const me = s.player; if (!me) return;
    const deal = s.deal && s.deal.to === target ? s.deal : { from: me, to: target, give: [], take: [], treaties: [] };
    this.store.set({ deal, modal: { kind: 'deal' }, dealPick: false });
    this.requestDealPreview(deal);
  }
  updateDeal(deal: Deal) { this.store.set({ deal }); this.requestDealPreview(deal); }
  private requestDealPreview(deal: Deal) {
    this.store.set({ dealPreview: null });
    this.cmd((me) => ({ type: 'dealPreview', requestId: this.requestId++, country: me, deal }));
  }
  proposeDeal() {
    const d = this.store.get().deal; if (!d) return;
    this.cmd((me) => ({ type: 'proposeDeal', country: me, deal: d }));
    this.store.set({ deal: null, dealPreview: null, modal: null });
  }
  answerDeal(id: number, accept: boolean) { this.cmd((me) => ({ type: 'answerDeal', country: me, id, accept })); }
  /** Выбрать провинции для сделки на карте: свои — отдаём, их — просим */
  startDealPick() {
    this.store.set({ dealPick: true, modal: null });
    this.toast('Клик по нашей провинции — отдать, по их провинции — попросить. Esc или «Готово» — вернуться к сделке', 'info');
  }
  private dealPickClick(pid: number) {
    const s = this.store.get(), d = s.deal; if (!d) return;
    const own = this.owners.get(pid);
    const side = own === d.from ? 'give' : own === d.to ? 'take' : null;
    if (!side) { this.toast('Это провинция третьей страны', 'info'); return; }
    const list = d[side];
    const has = list.some((x) => x.kind === 'province' && x.province === pid);
    const next = has ? list.filter((x) => !(x.kind === 'province' && x.province === pid)) : [...list, { kind: 'province' as const, province: pid }];
    this.updateDeal({ ...d, [side]: next });
    this.dirty = true;
  }
  /** Ход на мирной конференции (sim/conference.ts) */
  conferenceAct(act: { kind: 'take'; province: number } | { kind: 'vassal' } | { kind: 'reparations' } | { kind: 'pass' }) {
    this.cmd((me) => ({ type: 'conferenceAct', country: me, act }));
  }
  setMobilized(on: boolean) { this.cmd((me) => ({ type: 'setMobilized', country: me, on })); }
  recruitColonial(province: number, count = 1) { this.cmd((me) => ({ type: 'recruitColonial', country: me, province, count })); }
  /** Очередь освоения игрока */
  settleQueue(): number[] { const s = this.store.get(); return (s.player && s.snapshot?.settleQueue[s.player]) || []; }
  setSettleMode(on: boolean) {
    this.store.set({ settleMode: on, modal: null });
    if (on) this.toast('Освоение: клик по ничейной земле — в очередь / из очереди, Shift+рамка — все ничейные в рамке. Esc — выход', 'info');
    this.dirty = true;
  }
  /** Клик в режиме освоения */
  private settleClick(pid: number) {
    const p = this.province(pid);
    if (!p || p.sea || this.owners.has(pid)) { this.select(pid); return; }
    if (this.settleQueue().includes(pid)) this.unsettle([pid]); else this.settle([pid]);
  }
  sack(province: number) { this.cmd((me) => ({ type: 'sack', country: me, province })); }
  /** Свой флот, на который может сесть армия: в порту с ней или в соседней морской зоне */
  fleetFor(army: Army): Fleet | undefined {
    const snap = this.store.get().snapshot; const p = this.province(army.province);
    if (!snap || !p) return undefined;
    return snap.fleets.find((f) => f.owner === army.owner && !f.inBattle && !f.path.length && (f.zone === army.province || (this.province(f.zone)?.sea && p.neighbors.includes(f.zone))));
  }
  selectArmy(id: number) {
    const a = this.army(id);
    this.renderer.selected = a ? a.province : 0;
    this.store.set({ selectedArmy: id, selectedFleet: 0, selected: a ? a.province : 0, pending: null, aim: null, multi: [] });
    this.dirty = true;
  }
  recruit(province: number, unit: UnitClass, count = 1) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'recruit', country: me, province, unit, count });
  }
  focus(pid: number) { const p = this.province(pid); if (p) { this.camera.centerOn(p.x, p.y); this.dirty = true; } }
  diplo(target: string, action: DiploAction) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'diplo', country: me, target, action });
    setTimeout(() => this.refreshDiplo(), 300);
  }
  answerProposal(from: string, proposal: ProposalKind, accept: boolean) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'answerProposal', country: me, from, proposal, accept });
  }
  requestDiplo(target: string) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'diploPreview', requestId: this.requestId++, country: me, target });
  }
  private refreshDiplo() {
    const m = this.store.get().modal;
    if (m?.kind === 'diplo' && m.target) this.requestDiplo(m.target);
  }
  offerPeaceVassal(target: string) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'offerPeace', country: me, target, takeOccupied: false, vassal: true });
    this.store.set({ modal: null });
  }
  research(tech: string | null) { const me = this.store.get().player; if (me) this.send({ type: 'research', country: me, tech }); }
  /** Очередь исследований целиком */
  setResearchQueue(queue: string[]) { const me = this.store.get().player; if (me) this.send({ type: 'researchQueue', country: me, queue }); }
  /**
   * В очередь: технология и все её неизученные предпосылки по порядку (клик по далёкой технологии строит путь к ней).
   * Ничего не изучается — первая сразу пойдёт в работу.
   */
  queueTech(id: string) {
    const me = this.store.get().player, c = me ? this.store.get().snapshot?.countries[me] : undefined;
    if (!c) return;
    const q = [...(c.researchQueue ?? [])];
    const skip = (x: string) => c.techs.includes(x) || c.research === x || q.includes(x);
    const add = (x: string, depth = 0) => {
      if (skip(x) || depth > 40) return;
      for (const r of TECH_BY_ID.get(x)?.req ?? []) add(r, depth + 1);
      if (!skip(x)) q.push(x);
    };
    add(id);
    this.setResearchQueue(q);
  }
  unqueueTech(id: string) {
    const me = this.store.get().player, c = me ? this.store.get().snapshot?.countries[me] : undefined;
    if (c) this.setResearchQueue((c.researchQueue ?? []).filter((x) => x !== id));
  }
  build(province: number, building: string) { const me = this.store.get().player; if (me) this.send({ type: 'build', country: me, province, building }); }
  upgrade(army: number) { const me = this.store.get().player; if (me) this.send({ type: 'upgrade', country: me, army }); }
  disband(army: number) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'disband', country: me, army });
    this.store.set({ selectedArmy: 0, pending: null, aim: null });
  }
  /** Расформировать сразу все выделенные армии */
  disbandMany(armies: number[]) {
    this.cmd((me) => ({ type: 'disbandMany', country: me, armies }));
    this.store.set({ multi: [], selectedArmy: 0, pending: null, aim: null, multiAdd: false });
  }
  disbandFleet(fleet: number) {
    this.cmd((me) => ({ type: 'disbandFleet', country: me, fleet }));
    this.store.set({ selectedFleet: 0 });
  }

  // ---------- сохранения ----------
  saveGame(name: string) {
    const s = this.store.get();
    if (s.mode === 'lan') { if (this.isHost) (this.link as NetLink | null)?.raw({ type: 'save', name }); return; }
    this.send({ type: 'save', requestId: this.requestId++, name });
  }
  private onSaved(save: SaveGame) {
    const s = this.store.get();
    if (s.mode === 'single' && s.player) save.players = { '': s.player };
    if (save.name === AUTO_HIDDEN) { putSave(save, true); this.store.set({ lastSave: save }); return; } // молча, без сообщения
    const ok = putSave(save);
    this.store.set({ lastSave: save });
    this.toast(ok ? `Игра сохранена: ${save.name}` : 'Не хватает места в браузере — скачайте сохранение файлом', ok ? 'good' : 'bad');
  }
  /** Одиночная игра из сохранения */
  async loadSingle(save: SaveGame) {
    const player = save.players[''] ?? Object.values(save.players)[0];
    if (!player) { this.toast('В сохранении нет страны игрока', 'bad'); return; }
    // сохранение другого сценария: сначала переключаем сценарий (старые сохранения — античность)
    const sid = save.scenarioId || DEFAULT_SCENARIO;
    if (sid !== this.data.scenario.id) {
      if (this.store.get().phase !== 'menu') { this.toast('Это сохранение другого сценария — загрузите его из главного меню', 'bad'); return; }
      if (!(await this.setScenario(sid))) return;
    }
    if (!this.link) this.startSingle();
    // карта вернётся к состоянию сохранения: сначала сбрасываем на сценарий
    this.useScenarioData();
    this.send({ type: 'load', save });
    this.loadingSave = true; // туман берётся из сохранения
    this.store.set({ modal: null, selectedArmy: 0, pending: null, aim: null });
    this.choosePlayer(player);
    this.loadingSave = false;
  }
  loadingSave = false;
  /** LAN: хост загружает сохранение в лобби */
  lanLoad(save: SaveGame) { (this.link as NetLink | null)?.raw({ type: 'load', save }); }

  /** Открыть/свернуть боковую панель «Армия» */
  toggleSidebar() {
    const v = !this.store.get().sidebar;
    try { localStorage.setItem('wow.sidebar', v ? '1' : '0'); } catch { /* нет хранилища */ }
    document.getElementById('ui')?.classList.toggle('sb-open', v);
    this.store.set({ sidebar: v });
  }

  setUiScale(v: number) {
    try { localStorage.setItem('wow.uiScale', String(v)); } catch { /* нет хранилища */ }
    applyScale(v);
    this.store.set({ uiScale: v });
    this.dirty = true;
  }
  declareWar(target: string) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'declareWar', country: me, target });
    this.store.set({ modal: null });
  }
  answerPeace(from: string, accept: boolean) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'answerPeace', country: me, from, accept });
    this.closeNoticeKey(`peace:${from}`);
    if (this.store.get().modal?.kind === 'peaceOffer') this.store.set({ modal: null });
  }
  offerPeace(target: string, takeOccupied: boolean) {
    const me = this.store.get().player; if (!me) return;
    this.send({ type: 'offerPeace', country: me, target, takeOccupied });
    this.store.set({ modal: null });
  }
  openModal(modal: Modal) {
    this.store.set({ modal });
    if (modal?.kind === 'diplo' && modal.target) this.requestDiplo(modal.target);
  }
  /** Esc, касание двумя пальцами, «✕»: снять по одному — приказ, режим, окно, цель, выбор */
  // ——— десант и ядерный удар: выбор цели на карте ———
  /** Выбросить десант: армия ждёт клика по цели в радиусе авиации */
  startDrop(army: number) {
    const why = this.dropReadyUI(army);
    if (why) { this.toast(`Десант: ${why}`, 'bad'); return; }
    this.store.set({ targetMode: { kind: 'drop', army }, modal: null });
    this.dirty = true;
  }
  /** Ядерный удар: ждём клика по цели */
  startNuke() {
    const me = this.store.get().player, c = me ? this.store.get().snapshot?.countries[me] : undefined;
    if (!c?.nukes) { this.toast('Нет боеголовок', 'bad'); return; }
    this.store.set({ targetMode: { kind: 'nuke' }, modal: null });
    this.dirty = true;
  }
  buildNuke() { this.cmd((me) => ({ type: 'buildNuke', country: me })); }
  /** Радиус выброски — радиус лучшего поколения авиации страны (как sim/airborne.ts) */
  dropRadius(): number {
    const me = this.store.get().player, g = me ? this.store.get().snapshot?.countries[me]?.airGen ?? 0 : 0;
    return g > 0 ? AIR_GENS[Math.min(g, AIR_GENS.length) - 1].radius : 0;
  }
  /** Почему армия не может выброситься (как sim/airborne.dropReady, по снимку); null — может */
  dropReadyUI(armyId: number): string | null {
    const s = this.store.get(), me = s.player, snap = s.snapshot, a = this.army(armyId);
    if (!me || !snap || !a || a.owner !== me) return 'это не наша армия';
    const men = UNIT_CLASSES.reduce((t, k) => t + a.men[k], 0);
    if (!(men > 0 && a.men.para / men >= AIRBORNE.share)) return a.men.para > 0 ? 'в армии есть не только десант — отделите остальных' : 'выбрасываться может только десант';
    if (a.inBattle) return 'армия в бою';
    if (a.path.length) return 'армия на марше';
    if (!(snap.buildings[a.province] ?? []).includes('airfield') || this.controller(a.province) !== me) return 'нужен свой город с аэродромом';
    if (!this.dropRadius()) return 'нет авиации';
    if ((a.dropUntil ?? 0) > snap.tick) return `самолёты будут готовы через ${this.ticksToText((a.dropUntil ?? 0) - snap.tick)}`;
    return null;
  }
  private mapDist(a: number, b: number): number {
    const p = this.province(a)!, q = this.province(b)!, W = this.data.map.width;
    let dx = Math.abs(p.x - q.x); dx = Math.min(dx, W - dx);
    return Math.hypot(dx, p.y - q.y);
  }
  /** Клик по карте в режиме цели */
  private targetClick(pid: number) {
    const s = this.store.get(), tm = s.targetMode, me = s.player;
    if (!tm || !me) return;
    const p = this.province(pid);
    if (!p || p.sea) { this.toast('Цель — провинция на суше', 'bad'); return; }
    if (tm.kind === 'drop') {
      const a = this.army(tm.army);
      if (!a) { this.store.set({ targetMode: null }); return; }
      if (this.mapDist(a.province, pid) > this.dropRadius()) { this.toast('Слишком далеко — вне радиуса авиации (круг на карте)', 'bad'); return; }
      if (!this.mayEnter(me, pid)) { this.toast('Туда нельзя — с хозяином земли нет войны', 'bad'); return; }
      this.store.set({ targetMode: null });
      this.send({ type: 'airDrop', country: me, army: tm.army, target: pid });
      this.dirty = true;
      return;
    }
    // ядерный удар — только после подтверждения
    const ctl = this.controller(pid);
    const enemyHere = (ctl && this.atWar(me, ctl)) || (s.snapshot?.armies.some((x) => x.province === pid && this.atWar(me, x.owner)) ?? false);
    if (!enemyHere) { this.toast('Удар — только по врагу: его земле или его армиям', 'bad'); return; }
    this.store.set({ targetMode: null });
    this.dirty = true;
    void ask(`Нанести ядерный удар по провинции «${p.name}»${ctl ? ` (${this.shortName(ctl)})` : ''}?\n\nАрмии в ней почти погибнут, у соседей — тяжёлые потери, город будет разрушен, земля заражена на 10 лет. Весь мир отвернётся от нас.`,
      { title: '☢ Ядерный удар', ok: 'Ударить' }).then((yes) => { if (yes) this.send({ type: 'nuke', country: me, target: pid }); });
  }
  /** Подсветка режима цели: круг радиуса десанта / прицел */
  private drawTargetMode(ctx: CanvasRenderingContext2D) {
    const s = this.store.get(), tm = s.targetMode, S = s.uiScale;
    if (!tm) return;
    ctx.save();
    if (tm.kind === 'drop') {
      const a = this.army(tm.army), p = a ? this.province(a.province) : undefined;
      if (p) {
        const [x, y] = this.camera.mapToScreen(p.x, p.y), r = this.dropRadius() * this.camera.zoom;
        ctx.fillStyle = 'rgba(140,211,255,0.08)'; ctx.strokeStyle = 'rgba(140,211,255,0.85)'; ctx.lineWidth = 2 * S; ctx.setLineDash([10 * S, 6 * S]);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    const h = s.hover ? this.province(s.hover) : undefined;
    if (h && !h.sea) {
      const [x, y] = this.camera.mapToScreen(h.x, h.y), r = 16 * S;
      ctx.setLineDash([]);
      ctx.strokeStyle = tm.kind === 'nuke' ? '#ff4d40' : '#8cd3ff'; ctx.lineWidth = 2.5 * S;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.moveTo(x - r * 1.5, y); ctx.lineTo(x - r * 0.5, y); ctx.moveTo(x + r * 0.5, y); ctx.lineTo(x + r * 1.5, y);
      ctx.moveTo(x, y - r * 1.5); ctx.lineTo(x, y - r * 0.5); ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r * 1.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  cancel() {
    const s = this.store.get();
    if (s.hover && s.touch) { this.setHover(0); return; }
    if (s.boxMode || s.multiAdd) { this.store.set({ boxMode: false, multiAdd: false }); return; }
    if (s.targetMode) { this.store.set({ targetMode: null }); this.dirty = true; return; }
    if (s.orderMode) { this.store.set({ orderMode: null, drawPath: [] }); this.toast('Приказ отменён', 'info'); this.dirty = true; }
    else if (s.settleMode) this.setSettleMode(false);
    else if (s.dealPick && s.deal) this.openDeal(s.deal.to);
    else if (s.modal) this.store.set({ modal: null });
    else if (s.aim) { this.store.set({ aim: null }); this.dirty = true; }
    else if (s.pending) this.cancelAttack(); else this.select(0);
  }

  // ——— телефон как приложение: «Назад», весь экран, автосохранение при сворачивании, экран не гаснет ———
  private fsTried = false;
  private wakeLock: { release(): Promise<void> } | null = null;
  private lastAutoHidden = 0;
  /** На весь экран и в альбомную ориентацию (Android; на iPhone полноэкранного режима у страниц нет) */
  enterFullscreen() {
    const el = document.documentElement as HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };
    if (document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => { /* не разрешено — играем в окне */ });
  }
  private bindMobile() {
    // «Назад» (кнопка Android, жест): закрывает окно, цель, режим, выбор — по одному, как Esc. Только в сенсорном режиме.
    let entry = false;
    const layered = () => {
      const s = this.store.get();
      return s.phase === 'play' && !!(s.modal || s.aim || s.orderMode || s.settleMode || s.dealPick || s.selected || s.selectedArmy || s.selectedFleet || s.multi.length || s.hover || s.boxMode || s.multiAdd);
    };
    this.store.subscribe(() => {
      if (!entry && this.store.get().touch && layered()) { history.pushState({ wow: 1 }, ''); entry = true; }
    });
    window.addEventListener('popstate', () => {
      entry = false;
      if (!this.store.get().touch || this.store.get().phase !== 'play') return;
      if (layered()) { this.cancel(); if (layered()) { history.pushState({ wow: 1 }, ''); entry = true; } }
    });
    document.addEventListener('visibilitychange', () => {
      const s = this.store.get();
      if (document.visibilityState === 'hidden') {
        // мобильный браузер может выгрузить свёрнутую вкладку — одиночную игру сохраняем (не чаще раза в минуту)
        if (s.touch && s.mode === 'single' && s.phase === 'play' && performance.now() - this.lastAutoHidden > 60_000) {
          this.lastAutoHidden = performance.now();
          this.saveGame(AUTO_HIDDEN);
        }
        this.wakeLock?.release().catch(() => {}); this.wakeLock = null;
      } else this.keepAwake();
    });
    this.store.subscribe(() => { if (this.store.get().phase === 'play' && this.store.get().touch && !this.wakeLock) this.keepAwake(); });
  }
  private wakeAsked = false;
  /** Экран не гаснет, пока идёт игра в сенсорном режиме */
  private keepAwake() {
    const s = this.store.get();
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl || !s.touch || s.phase !== 'play' || this.wakeLock || this.wakeAsked || document.visibilityState !== 'visible') return;
    this.wakeAsked = true;
    wl.request('screen').then((l) => { this.wakeLock = l; }).catch(() => {}).finally(() => { this.wakeAsked = false; });
  }

  // ——— сенсорный режим (телефоны, решение 2026-12-08, AI/MOBILE.md) ———
  /** Включить/выключить сенсорный режим: класс touch у корня меняет раскладку и размеры кнопок */
  setTouch(on: boolean) {
    if (this.store.get().touch === on) return;
    this.store.set({ touch: on, hover: 0 });
    applyTouchClass(on);
    applyScale(this.store.get().uiScale);
  }
  setTouchPref(v: TouchPref) {
    savePref('wow.touch', v);
    this.store.set({ touchPref: v });
    if (v !== 'auto') this.setTouch(v === 'on');
  }
  setModels(on: boolean) { savePref('wow.models', on ? '1' : '0'); this.store.set({ models: on }); this.dirty = true; }
  setOneTap(on: boolean) { savePref('wow.oneTap', on ? '1' : '0'); this.store.set({ oneTap: on, aim: null }); }
  private setHover(id: number) { this.renderer.hover = id; this.store.set({ hover: id }); this.dirty = true; }
  /** выбрано то, чему можно отдать приказ касанием */
  private orderable(): boolean {
    const s = this.store.get(), me = s.player;
    return !!me && (s.multi.length > 1 || this.army(s.selectedArmy)?.owner === me || this.fleet(s.selectedFleet)?.owner === me);
  }
  /**
   * Касание карты в сенсорном режиме, когда выбрана армия/группа/флот: первое касание провинции показывает цель
   * (подсветка, линия, прогноз), второе касание той же провинции или «✓» — приказ. Касание своей армии — выбрать её.
   * @returns true, если касание обработано
   */
  private touchTap(sx: number, sy: number, armyId: number): boolean {
    const s = this.store.get(), me = s.player;
    if (s.phase !== 'play' || !me || s.orderMode) return false;
    const own = armyId > 0 && this.army(armyId)?.owner === me;
    if (s.multiAdd && own) { this.toggleMulti(armyId); return true; }
    if (!this.orderable()) return false;
    if (own && !s.multi.includes(armyId)) return false;
    if (armyId < 0 && this.fleet(-armyId)?.owner === me && !s.selectedArmy && !s.multi.length) return false;
    const pid = this.pick(sx, sy);
    if (!pid) return false;
    if (s.oneTap) { this.order(pid); return true; }
    if (s.aim?.target === pid) { this.confirmAim(); return true; }
    this.setAim(pid);
    return true;
  }
  /** Показать цель приказа (без отправки) и запросить прогноз боя, если там враг */
  setAim(target: number) {
    const s = this.store.get(), me = s.player, a = this.army(s.selectedArmy);
    const requestId = this.requestId++;
    this.store.set({ aim: { target, forecast: null, requestId } });
    if (me && a && s.multi.length <= 1 && s.snapshot?.armies.some((x) => x.province === target && this.atWar(me, x.owner))) {
      this.send({ type: 'forecast', requestId, country: me, army: a.id, target });
    }
    sound.play('click');
    this.dirty = true;
  }
  confirmAim() {
    const aim = this.store.get().aim;
    if (!aim) return;
    this.store.set({ aim: null });
    this.order(aim.target);
    this.dirty = true;
  }
  /** Что произойдёт по приказу в эту провинцию — для полоски подтверждения */
  aimInfo(target: number): { verb: string; tone: 'go' | 'attack' | 'war' | 'no'; note?: string } {
    const s = this.store.get(), me = s.player, p = this.province(target);
    if (!me || !p) return { verb: 'Нельзя', tone: 'no' };
    const f = this.fleet(s.selectedFleet);
    if (f && f.owner === me) {
      if (!p.sea && !p.coastal) return { verb: 'Нельзя', tone: 'no', note: 'флот ходит по морю и заходит в прибрежные провинции' };
      if (!p.sea && this.controller(target) !== me && !this.isFriendly(me, this.controller(target))) return f.cargo.length ? { verb: 'Высадить', tone: 'attack' } : { verb: 'Нельзя', tone: 'no', note: 'высаживаться некому' };
      return { verb: p.sea ? 'Плыть' : 'Зайти в порт', tone: 'go' };
    }
    if (p.sea) {
      if (s.multi.length > 1) return { verb: 'Нельзя', tone: 'no', note: 'армии ходят по суше' };
      return s.snapshot?.fleets.some((x) => x.owner === me && x.zone === target) ? { verb: 'Погрузиться', tone: 'go' } : { verb: 'Нельзя', tone: 'no', note: 'нужен флот' };
    }
    if (!this.mayEnter(me, target)) return { verb: 'Объявить войну…', tone: 'war' };
    if (s.snapshot?.armies.some((x) => x.province === target && this.atWar(me, x.owner))) return { verb: 'Атаковать', tone: 'attack' };
    return { verb: 'Идти', tone: 'go' };
  }
  /** Мини-карта (телефон): провинции суши — точками цвета хозяина, рамка — то, что сейчас на экране */
  drawMinimap(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const map = this.data.map, kx = w / map.width, ky = h / map.height;
    ctx.fillStyle = '#13263a'; ctx.fillRect(0, 0, w, h);
    const r = Math.max(1.5, Math.sqrt((w * h) / Math.max(1, map.landCount)) * 0.75);
    for (const p of map.provinces) {
      if (p.sea) continue;
      const o = this.controller(p.id) ?? this.owners.get(p.id);
      ctx.fillStyle = o ? this.countryColors.get(o) ?? '#777' : '#4b4636';
      ctx.fillRect(p.x * kx - r / 2, p.y * ky - r / 2, r, r);
    }
    const [x0, y0] = this.camera.screenToMap(0, 0), [x1, y1] = this.camera.screenToMap(this.camera.screenW, this.camera.screenH);
    ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
    const W = map.width;
    const bx = ((x0 % W) + W) % W;
    ctx.strokeRect(bx * kx, y0 * ky, (x1 - x0) * kx, (y1 - y0) * ky);
    if (bx + (x1 - x0) > W) ctx.strokeRect((bx - W) * kx, y0 * ky, (x1 - x0) * kx, (y1 - y0) * ky); // карта замкнута по долготе
  }
  /** Перенести камеру в точку мини-карты (доли ширины и высоты) */
  centerMinimap(fx: number, fy: number) { this.camera.centerOn(fx * this.data.map.width, fy * this.data.map.height); this.dirty = true; }
  mapAspect() { return this.data.map.width / this.data.map.height; }

  toggleMultiAdd() { const s = this.store.get(); this.store.set({ multiAdd: !s.multiAdd, boxMode: false }); }
  toggleBoxMode() { const s = this.store.get(); this.store.set({ boxMode: !s.boxMode, multiAdd: false }); }
  /** Свои армии, чьи плашки сейчас на экране (свободные — только те, что стоят без дела и не в бою) */
  selectOnScreen(idleOnly: boolean) {
    const me = this.store.get().player, snap = this.store.get().snapshot;
    if (!me || !snap) return;
    const ids = this.armyLayer.hits.filter((r) => r.id > 0).map((r) => r.id).filter((id) => {
      const a = this.army(id);
      return a?.owner === me && (!idleOnly || (!a.path.length && !a.inBattle));
    });
    if (!ids.length) { this.toast(idleOnly ? 'На экране нет свободных армий' : 'На экране нет ваших армий', 'info'); return; }
    this.setMulti([...new Set(ids)]);
    this.dirty = true;
  }
  /** «Следующая свободная армия»: по кругу выбирает стоящие без дела армии и переносит к ним камеру */
  private idleCursor = 0;
  nextIdle() {
    const me = this.store.get().player, snap = this.store.get().snapshot;
    if (!me || !snap) return;
    const inCorps = new Set(snap.corps.filter((k) => k.owner === me).flatMap((k) => k.armies));
    const idle = snap.armies.filter((a) => a.owner === me && !a.path.length && !a.inBattle && !inCorps.has(a.id)).map((a) => a.id).sort((a, b) => a - b);
    if (!idle.length) { this.toast('Свободных армий нет — все в походе, в бою или в корпусах', 'info'); return; }
    const next = idle.find((id) => id > this.idleCursor) ?? idle[0];
    this.idleCursor = next;
    this.selectArmy(next);
    const a = this.army(next);
    if (a) this.focus(a.province);
  }

  confirmAttack() {
    const s = this.store.get();
    if (!s.pending || !s.player) return;
    this.send({ type: 'move', country: s.player, army: s.pending.army, target: s.pending.target });
    sound.play('attack');
    this.store.set({ pending: null });
  }
  cancelAttack() { this.store.set({ pending: null }); this.dirty = true; }
  merge(province: number) { const me = this.store.get().player; if (me) this.send({ type: 'merge', country: me, province }); }
  split(army: number, mode: 'half' | UnitClass) { const me = this.store.get().player; if (me) this.send({ type: 'split', country: me, army, mode }); }

  /** Тики → «3 мес.» по календарю (в ранних эпохах календарь быстрее, в поздних — медленнее) */
  ticksToText(ticks: number): string {
    const rate = this.store.get().snapshot?.calRate ?? 1;
    const days = (ticks / GAME_YEAR) * rate * 365;
    // срок, а не дата: «12 лет», а не «12 г.» — рядом с годом партии «≈ 258 г.» читалось как дата (ночная проверка 2026-12-09)
    if (days >= 360) { const y = Math.round(days / 365); return `${y} ${yearsWord(y)}`; }
    if (days >= 28) return `${Math.round(days / 30.4)} мес.`;
    if (days >= 7) return `${Math.round(days / 7)} нед.`;
    return `${Math.max(1, Math.round(days))} дн.`;
  }

  stopArmy(id: number) { const me = this.store.get().player; if (me) this.send({ type: 'stop', country: me, army: id }); }

  /** Соседи по суше (без проливов) */
  private landNb(pid: number) { return this.province(pid)!.neighbors.filter((n) => n <= this.data.map.landCount); }

  /** Участок фронта нарисован: концы — первая и последняя провинции; враг — чаще всего встречающийся сосед (сначала те, с кем война) */
  private finishFront() {
    const s = this.store.get(), mode = s.orderMode, path = s.drawPath, me = s.player;
    this.store.set({ orderMode: null, drawPath: [] });
    this.dirty = true;
    if (!mode || !me) return;
    const count = new Map<string, number>();
    for (const p of path) for (const n of this.landNb(p)) {
      const c = this.controller(n);
      if (c && c !== me && !this.isFriendly(me, c)) count.set(c, (count.get(c) ?? 0) + (this.atWar(me, c) ? 100 : 1));
    }
    const k = this.corps(mode.corps);
    // враг: сосед у концов участка; не нашли — тот, против кого корпус уже держит фронт
    const enemy = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? (k?.order.kind === 'front' ? k.order.enemy : undefined);
    if (path.length < 2 || !enemy) { this.toast('Кликните начало и конец участка — наши (или союзные) провинции у границы с противником', 'bad'); return; }
    const advance = k?.order.kind === 'front' && k.order.enemy === enemy ? k.order.advance : false;
    this.corpsOrder(mode.corps, { kind: 'front', enemy, advance, ends: [path[0], path[path.length - 1]] });
    this.toast(`Участок фронта задан (${this.shortName(enemy)}) — корпус держит линию между отмеченными концами`, 'good');
  }

  /**
   * Корпус, которым сейчас командуем с карты: корпус выбранной армии или общий корпус выделенных армий.
   */
  activeCorps(): number {
    const s = this.store.get();
    const ids = s.multi.length ? s.multi : s.selectedArmy ? [s.selectedArmy] : [];
    const ks = new Set(ids.map((id) => this.corpsOfArmy(id)?.id ?? 0));
    return ks.size === 1 ? [...ks][0] : 0;
  }

  /**
   * Ctrl+ПКМ по вражеской провинции (плейтест 4): стрелка наступления корпуса — от ближайшей точки линии фронта
   * (или от армий корпуса) кратчайшим путём к цели. Если фронта против этой страны нет — он ставится, и корпус наступает.
   */
  quickArrow(corpsId: number, target: number) {
    const me = this.store.get().player;
    const k = corpsId ? this.corps(corpsId) : this.selectionCorps();
    if (!k || !me) return;
    const enemy = this.controller(target);
    if (!enemy || enemy === me || this.isFriendly(me, enemy)) { this.toast('Стрелка — к провинции противника', 'bad'); return; }
    const front = k.order.kind === 'front' && k.order.enemy === enemy;
    const starts = new Set<number>(front && k.line?.length ? k.line : k.armies.map((id) => this.army(id)?.province ?? 0).filter((p) => p > 0));
    // обход от цели, пока не встретим точку старта; prev ведёт к цели
    const prev = new Map<number, number>([[target, 0]]);
    let frontier = [target], start = 0;
    for (let d = 0; d < 60 && frontier.length && !start; d++) {
      const next: number[] = [];
      for (const p of frontier) {
        for (const n of this.landNb(p)) {
          if (prev.has(n)) continue;
          prev.set(n, p);
          if (starts.has(n)) { start = n; break; }
          next.push(n);
        }
        if (start) break;
      }
      frontier = next;
    }
    if (!start) { this.toast('Не найден путь по суше от корпуса к цели', 'bad'); return; }
    const chain: number[] = [];
    for (let p = start; p; p = prev.get(p)!) chain.push(p);
    const setFront = !front || (k.order.kind === 'front' && !k.order.advance);
    const ends = front && k.order.kind === 'front' && k.order.ends ? { ends: k.order.ends } : {};
    this.withCorps(corpsId, (id) => {
      if (setFront) this.corpsOrder(id, { kind: 'front', enemy, advance: true, ...ends });
      this.cmd((m) => ({ type: 'corpsArrow', country: m, corps: id, chain }));
      const kk = this.corps(id);
      this.toast(`${kk?.name ?? 'Корпус'}: наступление на ${this.province(target)?.name} (${chain.length} пров.)${(kk?.arrows?.length ?? 0) >= 3 ? ' — самая старая стрелка убрана' : ''}`, 'good');
    });
    this.store.set({ orderMode: null, drawPath: [] });
    this.dirty = true;
  }

  /** Выделенные армии без корпуса — как «временный корпус» (для стрелки) */
  private selectionCorps(): Corps | undefined {
    const s = this.store.get(), me = s.player;
    const ids = (s.multi.length ? s.multi : s.selectedArmy ? [s.selectedArmy] : []).filter((id) => this.army(id)?.owner === me);
    if (!me || !ids.length) return undefined;
    return { id: 0, owner: me, name: 'Новый корпус', armies: ids, order: { kind: 'none' }, mobilize: false, template: {} as Corps['template'] };
  }

  /** Выполнить с корпусом: id ≠ 0 — сразу; 0 — сначала создать корпус из выделенных армий и дождаться его в снимке */
  private withCorps(corpsId: number, run: (id: number) => void) {
    if (corpsId) { run(corpsId); return; }
    const k = this.selectionCorps();
    if (!k) { this.toast('Выделите свои армии', 'bad'); return; }
    this.cmd((me) => ({ type: 'createCorps', country: me, armies: k.armies }));
    this.pendingCorps = { armies: k.armies, run, until: performance.now() + 6000 };
  }

  /**
   * Кнопка «Стрелка наступления» (просьба владельца 2026-12-12: «стрелка неудобная и спрятана»): у корпуса выделенных армий,
   * а у армий без корпуса — корпус создастся сам, когда стрелка будет готова.
   */
  startArrow() {
    const k = this.activeCorps();
    if (k) { this.startOrderMode(k, 'arrow'); return; }
    if (!this.selectionCorps()) { this.toast('Выделите армии — стрелка наступления для них', 'info'); return; }
    this.startOrderMode(0, 'arrow');
  }

  /**
   * Клик в режиме стрелки: первый клик по вражеской провинции — стрелка готова сразу (путь от фронта строится сам);
   * иначе — точка пути (дальше кликами или протяжкой, ПКМ/Enter — готово)
   */
  private arrowTap(pid: number) {
    const s = this.store.get(), me = s.player, mode = s.orderMode;
    if (!pid || pid > this.data.map.landCount || !mode) return;
    const ctl = this.controller(pid);
    if (!s.drawPath.length && me && ctl && ctl !== me && !this.isFriendly(me, ctl)) { this.quickArrow(mode.corps, pid); return; }
    this.arrowClick(pid);
  }

  /** Стрелка: клик добавляет провинцию, путь от предыдущей достраивается кратчайшим по суше */
  private arrowClick(pid: number) {
    if (!pid || pid > this.data.map.landCount) return;
    const path = this.store.get().drawPath;
    if (!path.length) { this.store.set({ drawPath: [pid] }); this.dirty = true; return; }
    const from = path[path.length - 1];
    if (from === pid) return;
    const prev = new Map<number, number>([[from, 0]]);
    let frontier = [from];
    for (let d = 0; d < 40 && frontier.length && !prev.has(pid); d++) {
      const next: number[] = [];
      for (const p of frontier) for (const n of this.landNb(p)) if (!prev.has(n)) { prev.set(n, p); next.push(n); }
      frontier = next;
    }
    if (!prev.has(pid)) { this.toast('Туда не дойти по суше', 'bad'); return; }
    const seg: number[] = [];
    for (let p = pid; p !== from; p = prev.get(p)!) seg.unshift(p);
    this.store.set({ drawPath: [...path, ...seg] });
    this.dirty = true;
  }

  /** Стрелка готова — отправить корпусу */
  finishArrow() {
    const s = this.store.get(), mode = s.orderMode, path = s.drawPath;
    this.store.set({ orderMode: null, drawPath: [] });
    this.dirty = true;
    if (!mode) return;
    if (path.length < 2) { this.toast('Стрелка — хотя бы две провинции (или просто кликните цель)', 'bad'); return; }
    const me = s.player;
    // враг — хозяин конца стрелки (или первой вражеской провинции на ней)
    const enemy = [...path].reverse().map((p) => this.controller(p)).find((c) => c && c !== me && !this.isFriendly(me!, c));
    this.withCorps(mode.corps, (id) => {
      const k = this.corps(id);
      // стрелка сразу в деле: фронт против врага на её конце и «наступать» (раньше стрелка ждала, пока фронт включат вручную)
      if (enemy && k && !(k.order.kind === 'front' && k.order.advance && k.order.enemy === enemy)) {
        const ends = k.order.kind === 'front' && k.order.enemy === enemy && k.order.ends ? { ends: k.order.ends } : {};
        this.corpsOrder(id, { kind: 'front', enemy, advance: true, ...ends });
      }
      this.cmd((m) => ({ type: 'corpsArrow', country: m, corps: id, chain: path }));
      this.toast(enemy ? `${k?.name ?? 'Корпус'}: наступление по стрелке (${this.shortName(enemy)})` : 'Стрелка задана — корпус пойдёт по ней при наступлении', 'good');
    });
  }
  /** Стереть последний отрезок рисуемой стрелки (кнопка «Стереть» на телефоне) */
  undoArrow() { const p = this.store.get().drawPath; this.store.set({ drawPath: p.slice(0, Math.max(0, p.length - 3)) }); this.dirty = true; }
  clearArrows(corps: number) { this.cmd((me) => ({ type: 'corpsArrow', country: me, corps, chain: null })); }

  /** Цель приказа корпусу выбрана на карте */
  private orderTarget(mode: OrderMode, target: number) {
    const p = this.province(target);
    this.store.set({ orderMode: null });
    if (!p || p.sea) { this.toast('Цель приказа — провинция на суше', 'bad'); return; }
    if (mode.kind === 'frontPick') {
      // фронт по всей границе со страной, по которой кликнули
      const me = this.store.get().player, enemy = this.controller(target) ?? this.owners.get(target);
      if (!me || !enemy || enemy === me || this.isFriendly(me, enemy)) { this.toast('Кликните по провинции другой страны (не союзника)', 'bad'); return; }
      const k = this.corps(mode.corps);
      this.corpsOrder(mode.corps, { kind: 'front', enemy, advance: k?.order.kind === 'front' ? k.order.advance : false });
      this.toast(`${k?.name ?? 'Корпус'}: фронт по всей границе (${this.shortName(enemy)})`, 'good');
      return;
    }
    if (mode.kind === 'attack') this.corpsOrder(mode.corps, { kind: 'attack', target });
    else if (mode.kind === 'siege') this.corpsOrder(mode.corps, { kind: 'siege', city: target });
    else this.corpsOrder(mode.corps, { kind: 'defend', center: target, area: [] });
  }

  /** Приказ выбранной армии (правая кнопка мыши); ctrl — стрелка наступления корпуса */
  private order(target: number, ctrl = false) {
    const s = this.store.get();
    const me = s.player;
    const p = this.province(target);
    if (s.targetMode) { this.targetClick(target); return; }
    if (s.orderMode?.kind === 'arrow') { this.finishArrow(); return; }
    if (s.orderMode?.kind === 'drawFront') return;
    if (s.orderMode) { this.orderTarget(s.orderMode, target); return; }
    if (ctrl && me && p && !p.sea) {
      const k = this.activeCorps();
      if (k) { this.quickArrow(k, target); return; }
      if (this.selectionCorps()) { this.quickArrow(0, target); return; }
    }
    // группа армий: все идут в провинцию (по морю — нельзя)
    if (me && s.multi.length > 1 && p) {
      if (p.sea) { this.toast('Армии ходят по суше — для моря нужен флот', 'info'); return; }
      if (!this.mayEnter(me, target)) { this.openModal({ kind: 'war', target: this.warTargetFor(target) }); return; }
      this.moveMany(s.multi, target);
      return;
    }
    const f = this.fleet(s.selectedFleet);
    if (me && f && f.owner === me && p) {
      // флот: море — плыть; свой порт — зайти (армии сойдут на берег); чужой берег — высадка
      if (!p.sea && !p.coastal) { this.toast('Флот ходит по морю и заходит в прибрежные провинции', 'info'); return; }
      if (!p.sea && f.cargo.length === 0 && this.controller(target) !== me && !this.isFriendly(me, this.controller(target))) {
        this.toast('Высаживаться некому — сначала погрузите армию', 'info'); return;
      }
      this.send({ type: 'fleetMove', country: me, fleet: f.id, target });
      sound.play('order');
      return;
    }
    const a = this.army(s.selectedArmy);
    if (!me || !a || a.owner !== me || !p) return;
    if (p.sea) {
      const fl = s.snapshot?.fleets.find((x) => x.owner === me && x.zone === target);
      if (fl) this.embark(a.id, fl.id);
      else this.toast('Армии ходят по суше. Чтобы переплыть море, нужен флот: постройте корабли в прибрежном городе', 'info');
      return;
    }
    if (!this.mayEnter(me, target)) { this.openModal({ kind: 'war', target: this.warTargetFor(target) }); return; }
    const hostile = s.snapshot?.armies.some((x) => x.province === target && this.atWar(me, x.owner));
    if (hostile) {
      // атака сразу; прогноз показывается справочно, пока армия идёт
      const requestId = this.requestId++;
      this.send({ type: 'forecast', requestId, country: me, army: a.id, target });
      this.store.set({ pending: { army: a.id, target, forecast: null } });
    } else if (s.pending?.army === a.id) this.store.set({ pending: null });
    this.send({ type: 'move', country: me, army: a.id, target });
    sound.play(hostile ? 'attack' : 'order');
  }

  /** Цель приказа касанием: линии от выбранных армий/флота к цели и рамка цели (цвет — атака/поход/нельзя) */
  private drawAim(ctx: CanvasRenderingContext2D, target: number) {
    const s = this.store.get(), p = this.province(target);
    if (!p) return;
    const tone = this.aimInfo(target).tone;
    const col = tone === 'attack' || tone === 'war' ? '#ff7b72' : tone === 'no' ? '#9aa4ae' : '#ffd34d';
    const from: number[] = s.multi.length > 1 ? s.multi.map((id) => this.army(id)?.province ?? 0)
      : s.selectedArmy ? [this.army(s.selectedArmy)?.province ?? 0] : s.selectedFleet ? [this.fleet(s.selectedFleet)?.zone ?? 0] : [];
    const [tx, ty] = this.camera.mapToScreen(p.x, p.y);
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.setLineDash([3, 8]); ctx.lineCap = 'round';
    for (const pid of new Set(from)) {
      const q = this.province(pid);
      if (!q || pid === target) continue;
      const [x, y] = this.camera.mapToScreen(q.x, q.y);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(tx, ty, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = col; ctx.globalAlpha = 0.18; ctx.fill();
    ctx.restore();
  }

  private resize() {
    this.camera?.resize(window.innerWidth, window.innerHeight);
  }

  private pick(sx: number, sy: number): number {
    const [mx, my] = this.camera.screenToMap(sx, sy);
    const W = this.data.map.width, H = this.data.map.height;
    if (my < 0 || my >= H) return 0;
    const x = ((Math.floor(mx) % W) + W) % W;
    return this.data.ids[Math.floor(my) * W + x];
  }

  private bindInput() {
    const c = this.mapCanvas;
    let down: { x: number; y: number; moved: boolean; button: number; shift: boolean; touch: boolean; rmbArrow?: boolean } | null = null;
    // сенсорный ввод (2026-12-08): пальцы на карте, жест двумя пальцами (щипок + сдвиг), удержание
    const pts = new Map<number, { x: number; y: number }>();
    let two: { d: number; mx: number; my: number; t0: number; moved: boolean } | null = null;
    let gestureLock = false; // после жеста двумя пальцами — ждём, пока поднимут все пальцы
    let hold = 0, held = false;
    const HOLD_MS = 450;
    const mid = () => { const v = [...pts.values()]; return { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2, d: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) }; };
    const drawing = () => { const k = this.store.get().orderMode?.kind; return k === 'drawFront' || k === 'arrow'; };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
      if (this.store.get().touchPref === 'auto') this.setTouch(touch);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { c.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
      if (pts.size === 2) {
        // второй палец: жест камеры; начатое одним пальцем отменяется (рисунок фронта/стрелки сохраняется)
        clearTimeout(hold); held = false;
        if (this.box) { this.box = null; this.dirty = true; }
        down = null; gestureLock = true;
        const m = mid();
        two = { d: m.d, mx: m.x, my: m.y, t0: performance.now(), moved: false };
        return;
      }
      if (pts.size > 2 || gestureLock) return;
      const s = this.store.get();
      if (touch && s.hover) this.setHover(0); // карточка удержания закрывается следующим касанием
      down = { x: e.clientX, y: e.clientY, moved: false, button: e.button, shift: e.shiftKey || (touch && s.boxMode), touch };
      // участок фронта: первый клик (или начало протяжки) — первый конец; второй клик добавится на отпускании
      if (e.button === 0 && s.orderMode?.kind === 'drawFront' && !s.drawPath.length) {
        const pid = this.pick(e.clientX, e.clientY);
        if (pid && pid <= this.data.map.landCount && this.ourSide(pid)) { this.store.set({ drawPath: [pid] }); this.dirty = true; }
      }
      // удержание пальцем: при выбранной армии — приказ сразу, иначе — сведения о провинции (замена наведения мыши)
      held = false;
      if (touch && s.phase === 'play' && !drawing() && !down.shift) {
        const x = e.clientX, y = e.clientY;
        hold = window.setTimeout(() => {
          if (!down || down.moved) return;
          held = true;
          navigator.vibrate?.(12);
          const st = this.store.get();
          const pid = this.pick(x, y);
          const own = this.armyLayer.hitTest(x, y);
          if (this.orderable() && !st.orderMode && !st.settleMode && !st.dealPick && pid && !(own > 0 && this.army(own)?.owner === st.player)) {
            this.store.set({ aim: null }); this.order(pid);
          } else if (pid) this.setHover(pid);
        }, HOLD_MS);
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (two && pts.size >= 2) {
        const m = mid();
        if (two.d > 0 && m.d > 0) this.camera.zoomAt(m.d / two.d, m.x, m.y);
        this.camera.pan(m.x - two.mx, m.y - two.my);
        if (Math.abs(m.d - two.d) + Math.abs(m.x - two.mx) + Math.abs(m.y - two.my) > 2) two.moved = true;
        two.d = m.d; two.mx = m.x; two.my = m.y;
        this.dirty = true;
        return;
      }
      if (gestureLock) return;
      if (down && down.touch && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 10) clearTimeout(hold);
      // рисуем участок фронта: левая кнопка зажата — собираем наши провинции под курсором, карта не двигается
      if (down && down.button === 0 && this.store.get().orderMode?.kind === 'drawFront') {
        if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) down.moved = true;
        if (!down.moved) return; // это клик, а не протяжка
        const pid = this.pick(e.clientX, e.clientY);
        const path = this.store.get().drawPath;
        if (pid && pid <= this.data.map.landCount && this.ourSide(pid) && !path.includes(pid)) { this.store.set({ drawPath: [...path, pid] }); this.dirty = true; }
        return;
      }
      // ПКМ с протяжкой при выделенных своих армиях — сразу рисуем стрелку наступления (как в стратегиях: «потянуть приказ»)
      if (down && !down.touch && down.button === 2 && !this.store.get().orderMode && this.store.get().phase === 'play'
        && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 14 && (this.activeCorps() || this.selectionCorps())) {
        const start = this.pick(down.x, down.y);
        this.store.set({ orderMode: { corps: this.activeCorps(), kind: 'arrow' }, drawPath: start && start <= this.data.map.landCount ? [start] : [] });
        down.moved = true; down.rmbArrow = true; this.dirty = true;
      }
      // стрелка: протяжка (пальцем, ЛКМ или ПКМ) добавляет провинции; карту двигают двумя пальцами / после отпускания
      if (down && (down.touch || down.button === 0 || down.rmbArrow) && this.store.get().orderMode?.kind === 'arrow') {
        if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) down.moved = true;
        if (!down.moved) return;
        const pid = this.pick(e.clientX, e.clientY);
        const path = this.store.get().drawPath;
        if (pid && pid <= this.data.map.landCount && pid !== path[path.length - 1]) this.arrowClick(pid);
        return;
      }
      // Shift + левая кнопка (или кнопка «Рамка» на телефоне) — рамка выделения армий вместо прокрутки карты
      if (down && down.shift && down.button === 0 && this.store.get().phase === 'play') {
        if (down.moved || Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 4) {
          down.moved = true;
          this.box = { x0: down.x, y0: down.y, x1: e.clientX, y1: e.clientY };
          this.dirty = true;
        }
        return;
      }
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (down.moved || Math.abs(dx) + Math.abs(dy) > (down.touch ? 8 : 4)) {
          down.moved = true;
          this.camera.pan(dx, dy);
          down.x = e.clientX; down.y = e.clientY;
          this.dirty = true;
        }
        return;
      }
      if (e.pointerType !== 'mouse') return; // наведение — только мышью
      const id = this.pick(e.clientX, e.clientY);
      if (id !== this.renderer.hover) { this.renderer.hover = id; this.store.set({ hover: id }); this.dirty = true; }
      c.style.cursor = this.store.get().orderMode ? 'crosshair' : this.armyLayer.hitTest(e.clientX, e.clientY) ? 'pointer' : 'default';
    });
    const lift = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      clearTimeout(hold);
      if (two) {
        // короткое касание двумя пальцами без движения — «отмена» (как Esc)
        if (!pts.size) { if (!two.moved && performance.now() - two.t0 < 350) this.cancel(); two = null; }
        return true;
      }
      if (gestureLock) { if (!pts.size) gestureLock = false; return true; }
      if (held) { held = false; down = null; return true; }
      return false;
    };
    c.addEventListener('pointerup', (e) => {
      // первое касание карты в игре — на весь экран (жест пользователя нужен браузеру)
      if (e.pointerType === 'touch' && !this.fsTried && this.store.get().phase === 'play') { this.fsTried = true; this.enterFullscreen(); }
      if (lift(e)) { if (!pts.size) gestureLock = false; return; }
      if (down && down.touch && this.store.get().orderMode?.kind === 'arrow' && down.moved) { down = null; return; }
      // мышью протянули стрелку — готово сразу при отпускании
      if (down && !down.touch && down.moved && this.store.get().orderMode?.kind === 'arrow') { down = null; this.finishArrow(); return; }
      if (down && down.button === 0 && this.store.get().orderMode?.kind === 'drawFront') {
        // протянули мышью — готово; кликнули — ждём второй клик (второй конец участка)
        const path = this.store.get().drawPath;
        if (!down.moved && path.length >= 1) {
          const pid = this.pick(e.clientX, e.clientY);
          if (path.length === 1 && pid !== path[0]) {
            if (!(pid && pid <= this.data.map.landCount && this.ourSide(pid))) { this.toast('Второй конец — тоже наша или союзная провинция у границы', 'bad'); down = null; return; }
            this.store.set({ drawPath: [path[0], pid] });
          } else if (path.length === 1) { down = null; return; } // первый клик — ждём второй
        }
        down = null; this.finishFront(); return;
      }
      if (down && !down.moved && down.button === 0 && this.store.get().orderMode?.kind === 'frontPick') { const m = this.store.get().orderMode!; down = null; this.orderTarget(m, this.pick(e.clientX, e.clientY)); return; }
      if (down && !down.moved && down.button === 0 && this.store.get().orderMode?.kind === 'arrow') { down = null; this.arrowTap(this.pick(e.clientX, e.clientY)); return; }
      // телефон: цель приказа корпусу (наступать/осадить/оборонять) — касанием, а не ПКМ
      if (down && down.touch && !down.moved && this.store.get().orderMode) { down = null; this.order(this.pick(e.clientX, e.clientY)); return; }
      if (this.box) {
        // рамка: выделить свои армии, чьи плашки попали в неё
        const b = this.box; this.box = null;
        if (down?.touch) this.store.set({ boxMode: false });
        const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
        const me = this.store.get().player;
        if (this.store.get().settleMode) {
          // режим освоения: все ничейные провинции суши, чей центр в рамке
          const ids: number[] = [];
          for (const p of this.data.map.provinces) {
            if (p.sea || this.owners.has(p.id)) continue;
            const [sx, sy] = this.camera.mapToScreen(p.x, p.y);
            if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) ids.push(p.id);
          }
          this.settle(ids);
          this.dirty = true; down = null;
          return;
        }
        const ids = this.armyLayer.hits.filter((r) => r.id > 0 && r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0).map((r) => r.id)
          .filter((id) => this.army(id)?.owner === me);
        const prev = e.shiftKey ? this.store.get().multi : [];
        if (ids.length || prev.length) this.setMulti([...prev, ...ids]);
        this.dirty = true;
        down = null;
        return;
      }
      if (down && !down.moved) {
        if (down.button === 2) {
          if (this.store.get().phase === 'play') this.order(this.pick(e.clientX, e.clientY), e.ctrlKey);
        } else {
          // палец ловит армию в радиусе ~28 px (плашка мала для пальца)
          const armyId = this.store.get().phase === 'play' ? this.armyLayer.hitTest(e.clientX, e.clientY, down.touch ? 14 : 0) : 0;
          if (this.store.get().phase === 'menu') { down = null; return; }
          // плейтест 7: «нельзя забрать некоторые земли» — в провинциях, где стоит наша армия, клик попадал в армию,
          // а не в провинцию. В наш ход на конференции клик по земле проигравшего берёт её, даже если там армия.
          if (this.store.get().targetMode) { this.targetClick(this.pick(e.clientX, e.clientY)); down = null; return; }
          if (this.conferenceClick(this.pick(e.clientX, e.clientY))) { down = null; return; }
          if (this.store.get().dealPick && armyId === 0) { this.dealPickClick(this.pick(e.clientX, e.clientY)); down = null; return; }
          if (this.store.get().settleMode && armyId === 0) { this.settleClick(this.pick(e.clientX, e.clientY)); down = null; return; }
          if (down.touch && this.store.get().touch && this.touchTap(e.clientX, e.clientY, armyId)) { down = null; return; }
          // Shift+клик по своей армии — добавить в группу / убрать из неё
          if (armyId > 0 && down.shift && this.army(armyId)?.owner === this.store.get().player) this.toggleMulti(armyId);
          else if (armyId > 0) this.selectArmy(armyId); else if (armyId < 0) this.selectFleet(-armyId); else this.select(this.pick(e.clientX, e.clientY));
        }
      }
      down = null;
    });
    c.addEventListener('pointercancel', (e) => { lift(e); if (!pts.size) { gestureLock = false; two = null; } down = null; if (this.box) { this.box = null; this.dirty = true; } });
    c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && this.renderer.hover) { this.renderer.hover = 0; this.store.set({ hover: 0 }); this.dirty = true; } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camera.zoomAt(Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY);
      this.dirty = true;
    }, { passive: false });

    const keys = new Set<string>();
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Space') { e.preventDefault(); if (this.store.get().phase === 'play') this.togglePause(); return; }
      // Shift+1…5 — режимы карты; 1…5 — скорость
      if (e.shiftKey && /^Digit[1-5]$/.test(e.code)) { if (this.store.get().phase === 'play') this.setMapMode(MAP_MODES[Number(e.code.slice(5)) - 1].id); return; }
      if (/^Digit[1-5]$/.test(e.code)) { this.setSpeed(Number(e.code.slice(5))); return; }
      if (e.code === 'Enter' && this.store.get().orderMode?.kind === 'arrow') { this.finishArrow(); return; }
      if (e.code === 'KeyM') { sound.set({ muted: !sound.settings.muted }); this.toast(sound.settings.muted ? 'Звук выключен (M)' : 'Звук включён (M)', 'info'); return; }
      if (e.code === 'Escape') { this.cancel(); return; }
      keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => keys.delete(e.code));
    let lastT = performance.now();
    const panLoop = (t: number) => {
      const dt = Math.min(50, t - lastT); lastT = t;
      let dx = 0, dy = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) dx += 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) dx -= 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) dy += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) dy -= 1;
      if (dx || dy) { this.camera.pan(dx * dt * 0.8, dy * dt * 0.8); this.dirty = true; }
      requestAnimationFrame(panLoop);
    };
    requestAnimationFrame(panLoop);
  }
}

function fmt(n: number) { return Math.round(n).toLocaleString('ru-RU'); }

/** Боковая панель армии: открыта по умолчанию; класс sb-open у #ui сдвигает панели выбора левее */
function loadSidebar(): boolean {
  let v = true;
  try { v = localStorage.getItem('wow.sidebar') !== '0'; } catch { /* нет хранилища */ }
  document.getElementById('ui')?.classList.toggle('sb-open', v);
  return v;
}

function loadPref(key: string, def: string): string {
  try { return localStorage.getItem(key) ?? def; } catch { return def; }
}
function savePref(key: string, v: string) { try { localStorage.setItem(key, v); } catch { /* нет хранилища */ } }
export { savePref };

function loadCollapsed(): Record<string, boolean> {
  try { const v = JSON.parse(localStorage.getItem('wow.collapsed') ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

function loadScale(): number {
  let v = 1.2;
  try { const x = Number(localStorage.getItem('wow.uiScale')); if (x >= 0.8 && x <= 2) v = x; } catch { /* нет хранилища */ }
  applyScale(v);
  return v;
}
/**
 * Масштаб интерфейса (редизайн 2026-11-25): выбранный в меню масштаб уменьшается, если окно мало —
 * интерфейс должен помещаться хотя бы в 1180×700 «логических» пикселей, иначе панели налезают друг на друга.
 * Ниже 80% не уменьшаем. Пересчитывается при изменении размера окна.
 */
export const UI_MIN_W = 1180, UI_MIN_H = 700;
export function fitScale(v: number): number {
  const fit = Math.min(window.innerWidth / UI_MIN_W, window.innerHeight / UI_MIN_H);
  return Math.round(Math.max(0.8, Math.min(v, fit)) * 100) / 100;
}
function applyTouchClass(on: boolean) {
  document.getElementById('ui')?.classList.toggle('touch', on);
  document.documentElement.classList.toggle('touch', on);
}

function applyScale(v: number) {
  const el = document.getElementById('ui');
  const z = fitScale(v);
  // --z нужен CSS: внутри zoom 100vh/100vw больше экрана, поэтому в стилях — --vh/--vw (= 100vh / --z)
  if (el) { (el.style as CSSStyleDeclaration & { zoom: string }).zoom = String(z); el.style.setProperty('--z', String(z)); }
}
