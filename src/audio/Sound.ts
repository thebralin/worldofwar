// Звук игры (решение 2026-12-07): эффекты и музыка. Работает только в браузере (интерфейс),
// симуляция о звуке ничего не знает — звуки запускаются по событиям и снимкам в Game.ts.
//
// public/audio/manifest.json (необязателен) — какие файлы есть:
//   { "sfx": { "<SfxId>": "sfx/имя.ogg" },
//     "music": [ { "file": "music/имя.ogg", "eras": [1, 2], "mood": "peace" | "war", "title": "…" } ] }
// Сэмпл из sfx заменяет синтезированный звук; без манифеста играют рецепты из synth.ts, музыки нет.
import { SYNTH, makeImpulse, makeNoise, type SfxId, type SynthKit } from './synth';

export type { SfxId };

export interface SoundSettings {
  /** общая громкость 0..1 */
  master: number;
  sfx: number;
  music: number;
  muted: boolean;
  /** отключённые треки (файлы) — просьба 2026-12-12: «в настройках прослушать музыку и отключить те, что не нравятся» */
  musicOff?: string[];
}

export interface MusicTrack { file: string; eras: number[]; mood: 'peace' | 'war'; title?: string }
interface Manifest { sfx?: Partial<Record<SfxId, string>>; music?: MusicTrack[] }

const STORAGE_KEY = 'wow.sound';
const DEFAULTS: SoundSettings = { master: 0.8, sfx: 0.8, music: 0.5, muted: false };

/** Не чаще раза в столько мс — чтобы 20 событий за тик не слились в грохот */
const MIN_GAP: Partial<Record<SfxId, number>> = {
  click: 40, order: 150, attack: 300,
  battleAncient: 1500, battleGunpowder: 1500, battleModern: 1500, naval: 1500,
  victory: 900, defeat: 900, capture: 700, lost: 900, recruit: 600, built: 500, coins: 400, bad: 400, notice: 500,
};
const DEFAULT_GAP = 250;

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* нет хранилища или мусор */ }
  return { ...DEFAULTS };
}

/** Путь к файлу из public/ с учётом base сборки */
const asset = (p: string) => `${import.meta.env.BASE_URL}audio/${p}`;

export class SoundEngine {
  settings: SoundSettings = loadSettings();
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private kit!: SynthKit;
  private manifest: Manifest = {};
  private samples = new Map<SfxId, AudioBuffer>();
  private last = new Map<SfxId, number>();
  readonly music = new MusicPlayer(this);

  /** Браузер разрешает звук только после действия пользователя — вызывается на первый клик/клавишу */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    // мягкий лимитер на выходе: несколько одновременных взрывов не «рвут» динамики
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.master.connect(comp).connect(ctx.destination);
    const verb = ctx.createConvolver();
    verb.buffer = makeImpulse(ctx);
    verb.connect(this.sfxBus);
    this.kit = { ctx, out: this.sfxBus, verb, noise: makeNoise(ctx) };
    this.applyGains();
    void this.loadManifest();
  }

  /**
   * Подключить к странице: первый клик/клавиша включает звук (так требуют браузеры),
   * нажатие любой кнопки интерфейса — тихий щелчок.
   */
  attach() {
    const onDown = (e: Event) => {
      this.unlock();
      const el = e.target as HTMLElement | null;
      if (e.type === 'pointerdown' && el?.closest?.('button:not([disabled])')) this.play('click', 0.7);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('keydown', onDown, { capture: true });
  }

  get context(): AudioContext | null { return this.ctx; }
  get musicOut(): GainNode | null { return this.ctx ? this.musicBus : null; }
  get tracks(): MusicTrack[] { return this.manifest.music ?? []; }

  private async loadManifest() {
    try {
      const r = await fetch(asset('manifest.json'), { cache: 'no-cache' });
      if (!r.ok) return;
      this.manifest = (await r.json()) as Manifest;
    } catch { return; }
    // сэмплы эффектов грузим сразу — они маленькие
    for (const [id, file] of Object.entries(this.manifest.sfx ?? {}) as [SfxId, string][]) {
      try {
        const data = await (await fetch(asset(file))).arrayBuffer();
        this.samples.set(id, await this.ctx!.decodeAudioData(data));
      } catch { /* нет файла — останется синтез */ }
    }
    this.music.refresh();
  }

  /** Сыграть эффект. volume — множитель (например, тише для далёких событий) */
  play(id: SfxId, volume = 1) {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.sfx <= 0 || ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last.get(id) ?? -1e9) < (MIN_GAP[id] ?? DEFAULT_GAP)) return;
    this.last.set(id, now);
    let out: AudioNode = this.sfxBus;
    if (volume !== 1) { const g = ctx.createGain(); g.gain.value = volume; g.connect(this.sfxBus); out = g; }
    const t = ctx.currentTime + 0.01;
    const sample = this.samples.get(id);
    if (sample) {
      const src = ctx.createBufferSource();
      src.buffer = sample;
      src.connect(out);
      src.start(t);
    } else SYNTH[id]({ ...this.kit, out }, t);
  }

  set(patch: Partial<SoundSettings>) {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings)); } catch { /* нет хранилища */ }
    this.applyGains();
    this.music.refresh();
  }

  private applyGains() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.settings;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    // кривая громкости ближе к слуху: ползунок 50% ≈ −12 дБ, а не −6
    this.sfxBus.gain.setTargetAtTime(s.sfx * s.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music * s.music, t, 0.05);
  }
}

/**
 * Фоновая музыка: треки из манифеста по эпохе страны игрока и настроению (война/мир).
 * Смена настроения — плавный переход; между треками — пауза в несколько секунд.
 */
class MusicPlayer {
  private era = 0;
  private mood: 'peace' | 'war' = 'peace';
  private cur: { el: HTMLAudioElement; gain: GainNode; track: MusicTrack } | null = null;
  private recent: string[] = [];
  private gapTimer = 0;

  constructor(private engine: SoundEngine) {}

  /** Вызывается со снимками: эпоха игрока и идёт ли у него война. 0 — не в игре (тишина) */
  update(era: number, atWar: boolean) {
    const mood = atWar ? 'war' : 'peace';
    if (era === this.era && mood === this.mood) return;
    const changed = this.era !== 0;
    this.era = era; this.mood = mood;
    // трек ещё подходит (у него и эта эпоха, и это настроение) — не прерываем
    if (this.cur && this.fits(this.cur.track)) return;
    if (changed || !this.cur) this.next(3);
  }

  /** Изменились настройки или загрузился манифест */
  refresh() {
    const s = this.engine.settings;
    const off = s.muted || s.music <= 0;
    if (off) { this.stop(1); this.changed(); return; }
    // играющий трек отключили в настройках — плавно на другой
    if (this.cur && (s.musicOff ?? []).includes(this.cur.track.file)) { this.next(2); return; }
    if (!this.cur && !this.gapTimer && this.era) this.next(2);
  }

  private fits(t: MusicTrack) { return t.eras.includes(this.era) && t.mood === this.mood; }

  /** Что играет сейчас (для списка в настройках) */
  get playing(): string | null { return this.cur?.track.file ?? null; }
  private listeners = new Set<() => void>();
  onChange(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  private changed() { for (const f of this.listeners) f(); }

  /** Прослушать трек из настроек (плавно сменяет текущий; дальше музыка идёт как обычно) */
  preview(file: string) {
    const t = this.engine.tracks.find((x) => x.file === file);
    if (!t) return;
    this.engine.unlock();
    this.next(1, t);
  }
  /** Остановить (кнопка «■» в настройках): тишина до следующего трека */
  stopNow() {
    this.stop(1);
    clearTimeout(this.gapTimer);
    this.gapTimer = window.setTimeout(() => { this.gapTimer = 0; this.next(2); }, 20000);
    this.changed();
  }

  /** Подобрать трек: эпоха + настроение → эпоха → ближайшая эпоха; недавние — в конец очереди */
  private pick(): MusicTrack | null {
    const off = new Set(this.engine.settings.musicOff ?? []);
    const all = this.engine.tracks.filter((t) => !off.has(t.file));
    if (!all.length || !this.era) return null;
    let pool = all.filter((t) => this.fits(t));
    if (!pool.length) pool = all.filter((t) => t.eras.includes(this.era));
    if (!pool.length) {
      const dist = (t: MusicTrack) => Math.min(...t.eras.map((e) => Math.abs(e - this.era)));
      const best = Math.min(...all.map(dist));
      pool = all.filter((t) => dist(t) === best);
    }
    const fresh = pool.filter((t) => !this.recent.includes(t.file));
    const list = fresh.length ? fresh : pool;
    return list[Math.floor(Math.random() * list.length)];
  }

  private next(fade: number, forced?: MusicTrack) {
    clearTimeout(this.gapTimer); this.gapTimer = 0;
    const s = this.engine.settings;
    const ctx = this.engine.context, bus = this.engine.musicOut;
    if (!ctx || !bus || s.muted || s.music <= 0) return;
    const track = forced ?? this.pick();
    this.stop(fade);
    if (!track) { this.changed(); return; }
    const el = new Audio(asset(track.file));
    el.crossOrigin = 'anonymous';
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(1, ctx.currentTime + fade);
    ctx.createMediaElementSource(el).connect(gain).connect(bus);
    const cur = { el, gain, track };
    this.cur = cur;
    this.recent = [track.file, ...this.recent.filter((f) => f !== track.file)].slice(0, 3);
    el.addEventListener('ended', () => {
      if (this.cur !== cur) return;
      this.cur = null;
      this.changed();
      // пауза между треками 5–15 с
      this.gapTimer = window.setTimeout(() => { this.gapTimer = 0; this.next(2); }, 5000 + Math.random() * 10000);
    });
    el.addEventListener('error', () => { if (this.cur === cur) this.cur = null; });
    void el.play().catch(() => { if (this.cur === cur) this.cur = null; this.changed(); });
    this.changed();
  }

  private stop(fade: number) {
    const c = this.cur, ctx = this.engine.context;
    this.cur = null;
    if (!c || !ctx) return;
    c.gain.gain.cancelScheduledValues(ctx.currentTime);
    c.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, fade / 4);
    setTimeout(() => { c.el.pause(); c.el.src = ''; }, fade * 1000 + 200);
  }
}

/** Один звуковой движок на всю вкладку */
export const sound = new SoundEngine();
