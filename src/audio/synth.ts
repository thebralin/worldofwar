// Синтезированные звуковые эффекты (Web Audio, без файлов): решение 2026-12-07.
// Каждый рецепт рисует звук из осцилляторов и шума. Если позже в public/audio/manifest.json появится
// CC0-сэмпл с тем же id — играет он, а рецепт остаётся запасным вариантом (см. Sound.ts).

export type SfxId =
  | 'click' | 'order' | 'attack'
  | 'battleAncient' | 'battleGunpowder' | 'battleModern' | 'naval'
  | 'victory' | 'defeat' | 'capture' | 'lost'
  | 'war' | 'peace' | 'tech' | 'era' | 'built' | 'recruit'
  | 'notice' | 'coins' | 'bad'
  | 'nuke' | 'drop';

/** Что нужно рецепту: контекст, выход (шина эффектов), отправка на реверб и буфер белого шума */
export interface SynthKit {
  ctx: AudioContext;
  out: AudioNode;
  verb: AudioNode;
  noise: AudioBuffer;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Частота ноты по MIDI-номеру (A4 = 69 = 440 Гц) */
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const N = { A3: 57, C4: 60, D4: 62, E4: 64, F3: 53, G4: 67, A4: 69, C5: 72, E5: 76, G5: 79, B5: 83, E6: 88 };

/** Огибающая: быстрая атака до peak и экспоненциальный спад (exponentialRamp не любит ноль — берём 0.0001) */
function envelope(g: GainNode, t: number, attack: number, peak: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/** Подключить узел к выходу и (по желанию) к реверберации */
function route(k: SynthKit, node: AudioNode, wet = 0) {
  node.connect(k.out);
  if (wet > 0) {
    const s = k.ctx.createGain();
    s.gain.value = wet;
    node.connect(s).connect(k.verb);
  }
}

interface ToneOpt { type?: OscillatorType; freq: number; freqEnd?: number; t: number; a?: number; d: number; peak: number; detune?: number; wet?: number }
function tone(k: SynthKit, o: ToneOpt) {
  const osc = k.ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, o.t);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, o.t + (o.a ?? 0.005) + o.d);
  if (o.detune) osc.detune.value = o.detune;
  const g = k.ctx.createGain();
  envelope(g, o.t, o.a ?? 0.005, o.peak, o.d);
  osc.connect(g);
  route(k, g, o.wet);
  osc.start(o.t);
  osc.stop(o.t + (o.a ?? 0.005) + o.d + 0.05);
}

interface NoiseOpt { t: number; a?: number; d: number; peak: number; filter: BiquadFilterType; freq: number; freqEnd?: number; q?: number; wet?: number }
function noise(k: SynthKit, o: NoiseOpt) {
  const src = k.ctx.createBufferSource();
  src.buffer = k.noise;
  if ((o.a ?? 0) + o.d > k.noise.duration - 0.2) src.loop = true; // длинный шум (ядерный взрыв) — по кругу
  // случайное место в буфере — чтобы одинаковые удары не звучали одинаково
  const offset = Math.random() * Math.max(0, k.noise.duration - o.d - 0.2);
  const f = k.ctx.createBiquadFilter();
  f.type = o.filter;
  f.frequency.setValueAtTime(o.freq, o.t);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, o.t + o.d);
  f.Q.value = o.q ?? 0.7;
  const g = k.ctx.createGain();
  envelope(g, o.t, o.a ?? 0.003, o.peak, o.d);
  src.connect(f).connect(g);
  route(k, g, o.wet);
  src.start(o.t, offset, (o.a ?? 0.003) + o.d + 0.05);
}

/** «Медь»: две расстроенные пилы через фильтр, который открывается на атаке — похоже на трубу/рог */
function brass(k: SynthKit, freq: number, t: number, d: number, peak: number, dark = false) {
  const f = k.ctx.createBiquadFilter();
  f.type = 'lowpass';
  const open = dark ? 1100 : 2600;
  f.frequency.setValueAtTime(350, t);
  f.frequency.linearRampToValueAtTime(open, t + 0.06);
  f.frequency.exponentialRampToValueAtTime(open * 0.45, t + d);
  f.Q.value = 1.2;
  const g = k.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.05);
  g.gain.setValueAtTime(peak, t + d * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  f.connect(g);
  route(k, g, 0.35);
  for (const det of [-7, 7]) {
    const o = k.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    o.detune.value = det;
    o.connect(f);
    o.start(t);
    o.stop(t + d + 0.05);
  }
}

/** Барабан: низкий тон с падением высоты + щелчок шума */
function drum(k: SynthKit, t: number, peak: number, low = 90) {
  tone(k, { freq: low, freqEnd: low * 0.5, t, d: 0.35, peak, wet: 0.25 });
  noise(k, { t, d: 0.07, peak: peak * 0.35, filter: 'bandpass', freq: 1100, q: 0.8 });
}

/** Металлический удар (меч о щит): негармонические обертоны с быстрым спадом */
function metal(k: SynthKit, t: number, base: number, peak: number) {
  const parts = [1, 2.32, 3.51, 5.09, 6.8];
  parts.forEach((r, i) => tone(k, { freq: base * r, t, d: rnd(0.18, 0.4) / (1 + i * 0.3), peak: peak / (1 + i * 0.6), wet: 0.3 }));
  noise(k, { t, d: 0.05, peak: peak * 1.6, filter: 'highpass', freq: 2500 });
}

/** Взрыв/выстрел орудия: низкий шум + падающий тон */
function boom(k: SynthKit, t: number, peak: number) {
  noise(k, { t, d: 1.5, peak, filter: 'lowpass', freq: 600, freqEnd: 120, wet: 0.4 });
  tone(k, { freq: 70, freqEnd: 30, t, d: 0.8, peak: peak * 0.9 });
  noise(k, { t, d: 0.04, peak: peak * 0.6, filter: 'bandpass', freq: 1800 });
}

/** Колокол: обертоны 1 / 2 / 2,76 / 5,4 */
function bell(k: SynthKit, t: number, freq: number, peak: number) {
  const parts: [number, number, number][] = [[1, 1.6, 1], [2, 1.0, 0.45], [2.76, 0.8, 0.35], [5.4, 0.35, 0.15]];
  for (const [r, d, p] of parts) tone(k, { freq: freq * r, t, d, peak: peak * p, wet: 0.4 });
}

/** Рецепты: t — момент старта по часам контекста */
export const SYNTH: Record<SfxId, (k: SynthKit, t: number) => void> = {
  click: (k, t) => {
    noise(k, { t, d: 0.02, peak: 0.12, filter: 'highpass', freq: 3500 });
    tone(k, { freq: 1500, freqEnd: 900, t, d: 0.035, peak: 0.05 });
  },
  order: (k, t) => {
    drum(k, t, 0.35, 140);
    drum(k, t + 0.11, 0.22, 140);
  },
  attack: (k, t) => {
    drum(k, t, 0.4, 120);
    drum(k, t + 0.09, 0.3, 120);
    drum(k, t + 0.18, 0.45, 110);
    brass(k, midi(N.A3), t + 0.2, 0.35, 0.12);
  },
  battleAncient: (k, t) => {
    noise(k, { t, a: 0.15, d: 1.2, peak: 0.1, filter: 'lowpass', freq: 500, wet: 0.3 }); // гул толпы
    for (let i = 0; i < 5; i++) metal(k, t + rnd(0, 0.8), rnd(480, 720), 0.09);
    drum(k, t, 0.3, 80);
  },
  battleGunpowder: (k, t) => {
    noise(k, { t: t + 0.1, a: 0.2, d: 1.4, peak: 0.12, filter: 'lowpass', freq: 350, wet: 0.4 }); // дымный гул
    const n = 12 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) noise(k, { t: t + rnd(0, 0.9), d: rnd(0.05, 0.12), peak: rnd(0.15, 0.3), filter: 'bandpass', freq: rnd(1300, 2600), q: 1, wet: 0.3 });
    tone(k, { freq: 75, freqEnd: 40, t: t + 0.05, d: 0.4, peak: 0.25 });
    boom(k, t + 0.55, 0.35);
  },
  battleModern: (k, t) => {
    boom(k, t, 0.55);
    boom(k, t + 0.7, 0.4);
    // пулемётная очередь
    for (let i = 0; i < 14; i++) noise(k, { t: t + 0.25 + i * 0.07, d: 0.04, peak: 0.2, filter: 'bandpass', freq: rnd(1600, 2100), q: 1.5, wet: 0.2 });
  },
  // ядерный взрыв: глухой удар, долгий нарастающий рокот и гул (просьба 2026-12-12)
  nuke: (k, t) => {
    boom(k, t + 0.05, 0.9);
    boom(k, t + 0.25, 0.7);
    noise(k, { t: t + 0.1, a: 0.6, d: 4.5, peak: 0.55, filter: 'lowpass', freq: 380, freqEnd: 60, wet: 0.5 });
    noise(k, { t: t + 0.3, a: 1.2, d: 3.5, peak: 0.25, filter: 'bandpass', freq: 220, freqEnd: 90, q: 0.7, wet: 0.6 });
  },
  // десант: гул моторов самолёта, нарастает и уходит
  drop: (k, t) => {
    noise(k, { t, a: 0.8, d: 1.6, peak: 0.18, filter: 'bandpass', freq: 140, freqEnd: 180, q: 2.5, wet: 0.3 });
    noise(k, { t: t + 0.1, a: 0.7, d: 1.5, peak: 0.1, filter: 'bandpass', freq: 300, freqEnd: 360, q: 3, wet: 0.3 });
  },
  naval: (k, t) => {
    boom(k, t, 0.45);
    noise(k, { t: t + 0.3, a: 0.05, d: 0.7, peak: 0.25, filter: 'lowpass', freq: 1200, freqEnd: 250, wet: 0.3 }); // всплеск
    boom(k, t + 0.6, 0.3);
  },
  victory: (k, t) => {
    brass(k, midi(N.C5), t, 0.18, 0.13);
    brass(k, midi(N.E5), t + 0.17, 0.18, 0.13);
    brass(k, midi(N.G5), t + 0.34, 0.7, 0.14);
    drum(k, t + 0.34, 0.35, 85);
  },
  defeat: (k, t) => {
    brass(k, midi(N.E4), t, 0.4, 0.12, true);
    brass(k, midi(N.C4), t + 0.38, 0.4, 0.12, true);
    brass(k, midi(N.A3), t + 0.76, 1.0, 0.13, true);
  },
  capture: (k, t) => {
    drum(k, t, 0.4, 90);
    brass(k, midi(N.C5), t + 0.05, 0.16, 0.1);
    brass(k, midi(N.G5), t + 0.2, 0.5, 0.11);
  },
  lost: (k, t) => {
    brass(k, midi(N.A3), t, 0.35, 0.1, true);
    brass(k, midi(N.F3), t + 0.33, 0.8, 0.11, true);
  },
  war: (k, t) => {
    drum(k, t, 0.6, 70);
    drum(k, t + 0.45, 0.6, 70);
    brass(k, midi(N.A3), t + 0.15, 1.2, 0.13, true);
    brass(k, midi(N.E4), t + 0.75, 1.1, 0.11, true);
  },
  peace: (k, t) => {
    [N.C4, N.E4, N.G4, N.C5].forEach((n, i) =>
      tone(k, { type: 'triangle', freq: midi(n), t: t + i * 0.08, a: 0.25, d: 2.0, peak: 0.07, wet: 0.5 }));
  },
  tech: (k, t) => {
    [N.E5, N.G5, N.B5, N.E6].forEach((n, i) => {
      tone(k, { freq: midi(n), t: t + i * 0.08, d: 0.8, peak: 0.08, wet: 0.45 });
      tone(k, { type: 'triangle', freq: midi(n) * 2, t: t + i * 0.08, d: 0.3, peak: 0.02 });
    });
  },
  era: (k, t) => {
    brass(k, midi(N.C4), t, 0.25, 0.12);
    brass(k, midi(N.G4), t + 0.22, 0.25, 0.12);
    brass(k, midi(N.C5), t + 0.44, 0.25, 0.12);
    for (const n of [N.C5, N.E5, N.G5]) brass(k, midi(n), t + 0.7, 1.4, 0.08);
    for (let i = 0; i < 6; i++) drum(k, t + 0.4 + i * 0.05, 0.12 + i * 0.04, 75);
  },
  built: (k, t) => {
    for (const dt of [0, 0.16]) {
      noise(k, { t: t + dt, d: 0.06, peak: 0.35, filter: 'bandpass', freq: 900, q: 3, wet: 0.2 });
      tone(k, { freq: 230, freqEnd: 170, t: t + dt, d: 0.08, peak: 0.2 });
    }
  },
  recruit: (k, t) => {
    for (let i = 0; i < 6; i++) noise(k, { t: t + i * 0.05, d: 0.04, peak: 0.06 + i * 0.03, filter: 'bandpass', freq: 2500, q: 1 });
    drum(k, t + 0.32, 0.4, 100);
  },
  notice: (k, t) => bell(k, t, 660, 0.12),
  coins: (k, t) => {
    for (const dt of [0, 0.07, 0.15]) {
      tone(k, { freq: rnd(2100, 2400), t: t + dt, d: 0.12, peak: 0.07, wet: 0.2 });
      tone(k, { freq: rnd(3200, 3500), t: t + dt, d: 0.08, peak: 0.045 });
    }
  },
  bad: (k, t) => {
    tone(k, { type: 'triangle', freq: midi(N.D4), t, d: 0.15, peak: 0.14 });
    tone(k, { type: 'triangle', freq: midi(N.A3), t: t + 0.13, d: 0.3, peak: 0.14 });
  },
};

/** Белый шум на 2 секунды (один на всю игру) */
export function makeNoise(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Импульс реверберации: затухающий стереошум (≈ небольшой зал) */
export function makeImpulse(ctx: AudioContext, seconds = 1.8): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}
